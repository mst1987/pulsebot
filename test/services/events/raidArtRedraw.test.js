// What a changed raid picture redraws (services/events/raidArtRedraw.js): signup messages, overviews,
// the raid lists of the links and the covers of the coming raids whose cover changes. Discord is mocked away.
jest.mock("../../../src/services/events/eventMessage", () => ({ sweepEventMessages: jest.fn() }));
jest.mock("../../../src/services/events/overview/raidOverview", () => ({ scheduleRefresh: jest.fn() }));
jest.mock("../../../src/services/talk/talkOverview", () => ({ syncOverview: jest.fn() }));
jest.mock("../../../src/services/discord/discordEvent", () => ({ syncForEvent: jest.fn() }));
jest.mock("../../../src/services/discord/discordEventCover", () => ({ coverUrlFor: jest.fn(), coverEnabled: jest.fn() }));
jest.mock("../../../src/stores/settings/settingsStore", () => ({ getConfig: () => ({}) }));
jest.mock("../../../src/stores/events/eventStore", () => ({ listEvents: jest.fn() }));

const eventMessage = require("../../../src/services/events/eventMessage");
const raidOverview = require("../../../src/services/events/overview/raidOverview");
const talkOverview = require("../../../src/services/talk/talkOverview");
const discordEvent = require("../../../src/services/discord/discordEvent");
const cover = require("../../../src/services/discord/discordEventCover");
const eventStore = require("../../../src/stores/events/eventStore");
const { afterRaidArtChange, raidsWithCover } = require("../../../src/services/events/raidArtRedraw");

const NOW = Date.UTC(2026, 11, 11, 12, 0, 0);
const SEC = NOW / 1000;
const NEW = "https://www.pulse-ts.site/raid-art/forever-ony?v=2";
const raid = (id, over = {}) => ({ id, guildId: "g1", startTime: SEC + 3600, instanceIds: ["forever-ony"], discordEvent: { id: `d-${id}`, coverKey: "https://www.pulse-ts.site/raid-art/forever-ony?v=1" }, ...over });
const ROWS = [
    raid("ony"),
    raid("hyjal", { instanceIds: ["forever-hyjal"] }),
    raid("noEvent", { discordEvent: null }),
    raid("cancelled", { status: "cancelled" }),
    raid("past", { startTime: SEC - 3600 }),
    raid("noInstances", { instanceIds: undefined }),
    raid("ony2", { instanceIds: ["forever-ony", "forever-hyjal"] }),
    raid("ownImage"),
    raid("alreadyNew", { discordEvent: { id: "d-new", coverKey: NEW } }),
    raid("coverOff", { guildId: "off" }),
];
const deps = () => ({ coverUrlFor: cover.coverUrlFor, coverEnabled: cover.coverEnabled, config: {} });

beforeEach(() => {
    jest.clearAllMocks();
    // the store's own filtering: start bound, then the caller's predicate
    eventStore.listEvents.mockImplementation((_guild, { sinceSeconds = 0, where } = {}) => ROWS.filter((e) => e.startTime >= sinceSeconds && (!where || where(e))));
    cover.coverUrlFor.mockImplementation((e) => (e.id === "ownImage" ? "https://cdn.example/own.png" : NEW));
    cover.coverEnabled.mockImplementation((_cfg, guildId) => guildId !== "off");
    eventMessage.sweepEventMessages.mockResolvedValue({ checked: 4, redrawn: 2 });
    raidOverview.scheduleRefresh.mockReturnValue({});
    talkOverview.syncOverview.mockResolvedValue({ edited: 1 });
    discordEvent.syncForEvent.mockResolvedValue({ id: "x" });
});

describe("services/events/raidArtRedraw", () => {
    it("picks the coming, not cancelled raids of the instance with a Discord event whose cover changes", () => {
        // ownImage: its cover changes too (another address than the stored one) - it is synced, coverToSend decides the rest
        expect(raidsWithCover("forever-ony", NOW, deps()).map((e) => e.id)).toEqual(["ony", "ony2", "ownImage"]);
        expect(eventStore.listEvents).toHaveBeenCalledWith("", expect.objectContaining({ sinceSeconds: SEC, siblings: true }));
    });

    it("leaves a raid alone whose cover is already the new one, is switched off or has none", () => {
        cover.coverUrlFor.mockImplementation((e) => (e.id === "ony" ? "" : NEW));
        const ids = raidsWithCover("forever-ony", NOW, deps()).map((e) => e.id);
        expect(ids).not.toContain("ony");
        expect(ids).not.toContain("alreadyNew");
        expect(ids).not.toContain("coverOff");
    });

    it("redraws signup messages, overviews, link lists and the covers that change", async () => {
        const out = await afterRaidArtChange("forever-ony", { now: NOW });
        expect(eventMessage.sweepEventMessages).toHaveBeenCalledWith(NOW);
        expect(raidOverview.scheduleRefresh).toHaveBeenCalledWith({ delayMs: 0 });
        expect(talkOverview.syncOverview).toHaveBeenCalled();
        expect(discordEvent.syncForEvent.mock.calls.map((c) => c[0])).toEqual(["ony", "ony2", "ownImage"]);
        expect(out).toEqual({
            eventMessages: { checked: 4, redrawn: 2 },
            overviews: { scheduled: true },
            talkOverview: { edited: 1 },
            covers: { checked: 3, failed: 0 },
        });
    });

    it("never rejects: a failing step is reported and the others still run", async () => {
        eventMessage.sweepEventMessages.mockRejectedValue(new Error("discord down"));
        raidOverview.scheduleRefresh.mockImplementation(() => { throw new Error("no store"); });
        discordEvent.syncForEvent.mockResolvedValueOnce({ warning: "Fehlende Rechte" }).mockRejectedValueOnce(new Error("boom"));
        const out = await afterRaidArtChange("forever-ony", { now: NOW });
        expect(out.eventMessages).toEqual({ error: "discord down" });
        expect(out.overviews).toEqual({ error: "no store" });
        expect(talkOverview.syncOverview).toHaveBeenCalled();
        expect(out.covers).toEqual({ checked: 3, failed: 2 });
    });

    it("runs one change after the other: the second waits until the first is done", async () => {
        const order = [];
        let release;
        eventMessage.sweepEventMessages.mockImplementationOnce(() => new Promise((resolve) => {
            order.push("first:start");
            release = () => { order.push("first:end"); resolve({}); };
        })).mockImplementationOnce(async () => { order.push("second:start"); return {}; });
        const first = afterRaidArtChange("forever-ony", { now: NOW });
        const second = afterRaidArtChange("forever-ony", { now: NOW });
        await new Promise((r) => setImmediate(r));
        expect(order).toEqual(["first:start"]);
        release();
        await Promise.all([first, second]);
        expect(order).toEqual(["first:start", "first:end", "second:start"]);
    });

    it("touches no cover for an instance without coming raids", async () => {
        const out = await afterRaidArtChange("bt", { now: NOW });
        expect(discordEvent.syncForEvent).not.toHaveBeenCalled();
        expect(out.covers).toEqual({ checked: 0, failed: 0 });
    });
});
