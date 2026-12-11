// What a changed raid picture redraws (services/events/raidArtRedraw.js): signup messages, overviews,
// the raid lists of the links and the covers of the coming raids of that instance. Discord is mocked away.
jest.mock("../../../src/services/events/eventMessage", () => ({ sweepEventMessages: jest.fn() }));
jest.mock("../../../src/services/events/overview/raidOverview", () => ({ refreshOverviews: jest.fn() }));
jest.mock("../../../src/services/talk/talkOverview", () => ({ syncOverview: jest.fn() }));
jest.mock("../../../src/services/discord/discordEvent", () => ({ syncForEvent: jest.fn() }));
jest.mock("../../../src/stores/events/eventStore", () => ({ listEvents: jest.fn() }));

const eventMessage = require("../../../src/services/events/eventMessage");
const raidOverview = require("../../../src/services/events/overview/raidOverview");
const talkOverview = require("../../../src/services/talk/talkOverview");
const discordEvent = require("../../../src/services/discord/discordEvent");
const eventStore = require("../../../src/stores/events/eventStore");
const { afterRaidArtChange, raidsWithCover } = require("../../../src/services/events/raidArtRedraw");

const NOW = Date.UTC(2026, 11, 11, 12, 0, 0);
const SEC = NOW / 1000;
const raid = (id, over = {}) => ({ id, startTime: SEC + 3600, instanceIds: ["forever-ony"], discordEvent: { id: `d-${id}` }, ...over });
const ROWS = [
    raid("ony"),
    raid("hyjal", { instanceIds: ["forever-hyjal"] }),
    raid("noCover", { discordEvent: null }),
    raid("cancelled", { status: "cancelled" }),
    raid("past", { startTime: SEC - 3600 }),
    raid("noInstances", { instanceIds: undefined }),
    raid("ony2", { instanceIds: ["forever-ony", "forever-hyjal"] }),
];

beforeEach(() => {
    jest.clearAllMocks();
    // the store's own filtering: start bound, then the caller's predicate
    eventStore.listEvents.mockImplementation((_guild, { sinceSeconds = 0, where } = {}) => ROWS.filter((e) => e.startTime >= sinceSeconds && (!where || where(e))));
    eventMessage.sweepEventMessages.mockResolvedValue({ checked: 4, redrawn: 2 });
    raidOverview.refreshOverviews.mockResolvedValue({ edited: 1, removed: 0, failed: 0, unchanged: 3 });
    talkOverview.syncOverview.mockResolvedValue({ edited: 1 });
    discordEvent.syncForEvent.mockResolvedValue({ id: "x" });
});

describe("services/events/raidArtRedraw", () => {
    it("finds the coming, not cancelled raids of the instance that have a Discord event, raid group siblings included", () => {
        expect(raidsWithCover("forever-ony", NOW).map((e) => e.id)).toEqual(["ony", "ony2"]);
        expect(eventStore.listEvents).toHaveBeenCalledWith("", expect.objectContaining({ sinceSeconds: SEC, siblings: true }));
    });

    it("redraws signup messages, overviews, link lists and the covers of that instance's raids", async () => {
        const out = await afterRaidArtChange("forever-ony", { now: NOW });
        expect(eventMessage.sweepEventMessages).toHaveBeenCalledWith(NOW);
        expect(raidOverview.refreshOverviews).toHaveBeenCalledWith({ now: NOW });
        expect(talkOverview.syncOverview).toHaveBeenCalled();
        expect(discordEvent.syncForEvent.mock.calls.map((c) => c[0])).toEqual(["ony", "ony2"]);
        expect(out).toEqual({
            eventMessages: { checked: 4, redrawn: 2 },
            overviews: { edited: 1, removed: 0, failed: 0, unchanged: 3 },
            talkOverview: { edited: 1 },
            covers: { checked: 2, failed: 0 },
        });
    });

    it("never throws: a failing step is reported and the others still run", async () => {
        eventMessage.sweepEventMessages.mockRejectedValue(new Error("discord down"));
        discordEvent.syncForEvent.mockResolvedValueOnce({ warning: "Fehlende Rechte" }).mockRejectedValueOnce(new Error("boom"));
        const out = await afterRaidArtChange("forever-ony", { now: NOW });
        expect(out.eventMessages).toEqual({ error: "discord down" });
        expect(raidOverview.refreshOverviews).toHaveBeenCalled();
        expect(out.covers).toEqual({ checked: 2, failed: 2 });
    });

    it("touches no cover for an instance without coming raids", async () => {
        const out = await afterRaidArtChange("bt", { now: NOW });
        expect(discordEvent.syncForEvent).not.toHaveBeenCalled();
        expect(out.covers).toEqual({ checked: 0, failed: 0 });
    });
});
