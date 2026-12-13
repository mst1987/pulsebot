// linkWatch (#537): a channel or tracked message deleted in Discord — links to
// it go at once, the overviews redraw, a deleted signup message is posted anew.
// The stores run for real on an in-memory disk; the redraws are mocks.
jest.mock("fs", () => require("../../helpers/memoryFs").memoryFs());
jest.mock("../../../src/services/talk/talkOverview", () => ({ scheduleOverviewSync: jest.fn() }));
jest.mock("../../../src/services/events/eventMessage", () => ({ redrawEventMessage: jest.fn(async () => null) }));
jest.mock("../../../src/services/orgaHub/orgaHub", () => ({ onHubMessageDeleted: jest.fn((id) => id === "hub-msg") }));
jest.mock("../../../src/services/signups/raidHubPanel", () => ({ onHubMessageDeleted: jest.fn((id) => (id === "raidhub-msg" ? "h0123456789ab" : "")) }));
jest.mock("../../../src/services/events/overview/raidOverview", () => ({ onOverviewMessageDeleted: jest.fn((id) => id === "ov-msg") }));
jest.mock("../../../src/services/addons/addonCenter", () => ({ onCenterMessageDeleted: jest.fn((id) => id === "center-msg") }));
jest.mock("../../../src/stores/settings/settingsStore", () => ({ getConfig: jest.fn(() => ({ discordServers: { servers: [{ guildId: "g1" }], links: [{ from: "g1", to: "g1", channelId: "ov" }] } })) }));

const fs = require("fs");
const { EventEmitter } = require("events");
const eventStore = require("../../../src/stores/events/eventStore");
const rosterStore = require("../../../src/stores/roster/rosterStore");
const { setOverviewState } = require("../../../src/stores/discord/talkOverviewStore");
const { scheduleOverviewSync } = require("../../../src/services/talk/talkOverview");
const { redrawEventMessage } = require("../../../src/services/events/eventMessage");
const linkWatch = require("../../../src/services/discord/linkWatch");
const { knownChannels, linkCheck } = require("../../helpers/linkCheck");

const START = Math.floor(Date.now() / 1000) + 3 * 86400;

function seed(over = {}) {
    return eventStore.createEvent({
        guildId: "g1", channelId: "c1", channelName: "mi-kara", categoryId: "cat", categoryName: "Raids",
        title: "Karazhan", startTime: START, instanceIds: ["kara"], size: 10, ...over,
    }).event;
}

beforeEach(() => {
    fs.__store.clear();
    jest.clearAllMocks();
    knownChannels("c1", "c2");
});

describe("services/discord/linkWatch", () => {
    it("marks a deleted channel missing, logs it on its events and redraws the overviews", () => {
        const event = seed();
        seed({ channelId: "c2", title: "Gruul" });
        expect(linkCheck.channelLink("g1", "c1")).not.toBe("");
        const hit = linkWatch.onChannelDelete({ id: "c1" });
        expect(hit).toEqual([event.id]);
        expect(linkCheck.channelState("g1", "c1")).toBe("missing");
        expect(linkCheck.channelLink("g1", "c1")).toBe("");
        expect(eventStore.getEvent(event.id).log.at(-1)).toMatchObject({ action: "channelGone", byName: "Discord", detail: "#mi-kara" });
        expect(scheduleOverviewSync).toHaveBeenCalledWith({ delayMs: linkWatch.REDRAW_DELAY_MS });
    });

    it("notes a deleted raid category (#744) and nothing for any other category", () => {
        const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
        const settingsStore = require("../../../src/stores/settings/settingsStore");
        settingsStore.getConfig.mockReturnValue({ categoryIds: ["cat"], discordServers: { servers: [{ guildId: "g1" }], links: [{ from: "g1", to: "g1", channelId: "ov" }] } });
        try {
            expect(linkWatch.onChannelDelete({ id: "cat", type: 4, guildId: "g1", name: "TBC Montag" })).toEqual([]);
            expect(linkWatch.onChannelDelete({ id: "other", type: 4, guildId: "g1", name: "Off-Topic" })).toEqual([]);
            expect(linkWatch.onChannelDelete({ id: "cat", type: 0, guildId: "g1" })).toEqual([]);
            // #926: a server missing from the server list never reads as a deleted raid category
            expect(linkWatch.onChannelDelete({ id: "cat", type: 4, guildId: "other-guild", name: "TBC Montag" })).toEqual([]);
            expect(linkWatch.onChannelDelete({ id: "cat", type: 4, name: "TBC Montag" })).toEqual([]);
            expect(warn).toHaveBeenCalledTimes(1);
            expect(warn.mock.calls[0].join(" ")).toContain("TBC Montag");
        } finally {
            warn.mockRestore();
            settingsStore.getConfig.mockReturnValue({ discordServers: { servers: [{ guildId: "g1" }], links: [{ from: "g1", to: "g1", channelId: "ov" }] } });
        }
    });

    it("ignores a delete without an id", () => {
        expect(linkWatch.onChannelDelete(null)).toEqual([]);
        expect(scheduleOverviewSync).not.toHaveBeenCalled();
    });

    it("posts a deleted signup message anew and forgets a deleted setup post", () => {
        const event = seed();
        eventStore.setEventMessage(event.id, { channelId: "c1", messageId: "m1", hash: "h" });
        eventStore.setEventSetupPost(event.id, { channelId: "c1", messageId: "m2", version: 1 });
        const signup = linkWatch.onMessageDelete({ channelId: "c1", messageId: "m1" });
        expect(signup.redrawn).toEqual([event.id]);
        expect(eventStore.getEvent(event.id).message).toBeNull();
        expect(redrawEventMessage).toHaveBeenCalledWith(event.id);
        expect(linkCheck.messageLink("g1", "c1", "m1")).toBe("");
        const setup = linkWatch.onMessageDelete({ channelId: "c1", messageId: "m2" });
        expect(setup.setupCleared).toEqual([event.id]);
        expect(eventStore.getEvent(event.id).setupPost.messageId).toBe("");
    });

    it("knows a raid list message by its link's key (#892)", () => {
        setOverviewState("g1:g1", { channelId: "ov", messageId: "m7" });
        expect(linkWatch.onMessageDelete({ channelId: "ov", messageId: "m7" })).toMatchObject({ overview: true });
    });

    it("redraws the overviews when their own message is deleted, and nothing for a stranger's", () => {
        // stored before #892 under the source alone: still recognised (and moved to "g1:g1")
        setOverviewState("g1", { channelId: "ov", messageId: "m9" });
        expect(linkWatch.onMessageDelete({ channelId: "ov", messageId: "m9" })).toMatchObject({ overview: true });
        expect(scheduleOverviewSync).toHaveBeenCalledTimes(1);
        expect(linkWatch.onMessageDelete({ channelId: "x", messageId: "m-other" })).toMatchObject({ overview: false, redrawn: [] });
        expect(scheduleOverviewSync).toHaveBeenCalledTimes(1);
        expect(linkWatch.onMessageDelete({ channelId: "x", messageId: "" })).toEqual({ redrawn: [], setupCleared: [], overview: false });
    });

    it("hands a deleted Orga-Zentrale message to its redraw", () => {
        const { onHubMessageDeleted } = require("../../../src/services/orgaHub/orgaHub");
        expect(linkWatch.onMessageDelete({ channelId: "o", messageId: "hub-msg" })).toMatchObject({ orgaHub: true });
        expect(onHubMessageDeleted).toHaveBeenCalledWith("hub-msg", { delayMs: linkWatch.REDRAW_DELAY_MS });
        expect(linkWatch.onMessageDelete({ channelId: "o", messageId: "m-other" })).toMatchObject({ orgaHub: false });
    });

    it("hands a deleted addon download centre to its redraw", () => {
        const { onCenterMessageDeleted } = require("../../../src/services/addons/addonCenter");
        expect(linkWatch.onMessageDelete({ channelId: "o", messageId: "center-msg" })).toMatchObject({ addonCenter: true });
        expect(onCenterMessageDeleted).toHaveBeenCalledWith("center-msg", { delayMs: linkWatch.REDRAW_DELAY_MS });
        expect(linkWatch.onMessageDelete({ channelId: "o", messageId: "m-other" })).toMatchObject({ addonCenter: false });
    });

    it("forgets a deleted category overview message", () => {
        const { onOverviewMessageDeleted } = require("../../../src/services/events/overview/raidOverview");
        expect(linkWatch.onMessageDelete({ channelId: "o", messageId: "ov-msg" })).toMatchObject({ raidOverview: true });
        expect(onOverviewMessageDeleted).toHaveBeenCalledWith("ov-msg");
        expect(linkWatch.onMessageDelete({ channelId: "o", messageId: "m-other" })).toMatchObject({ raidOverview: false });
    });

    it("forgets a deleted shared raid hub message", () => {
        expect(linkWatch.onMessageDelete({ channelId: "o", messageId: "raidhub-msg" })).toMatchObject({ raidHub: "h0123456789ab" });
        expect(linkWatch.onMessageDelete({ channelId: "o", messageId: "m-other" })).toMatchObject({ raidHub: "" });
    });

    it("forgets a roster picture whose message or channel was deleted, without posting it again", () => {
        const post = { guildId: "g1", channelId: "c1", messageId: "pic-1", hash: "h" };
        const a = rosterStore.createRoster({ name: "A", guildId: "g1" });
        const b = rosterStore.createRoster({ name: "B", guildId: "g1" });
        rosterStore.setImagePost(a.id, post);
        rosterStore.setImagePost(b.id, { ...post, messageId: "pic-2" });
        expect(linkWatch.onMessageDelete({ channelId: "c1", messageId: "m-other" })).toMatchObject({ rosterImage: [] });
        expect(rosterStore.getRoster(a.id).imagePost).not.toBeNull();
        expect(linkWatch.onMessageDelete({ channelId: "c1", messageId: "pic-1" })).toMatchObject({ rosterImage: [a.id], redrawn: [] });
        expect(rosterStore.getRoster(a.id).imagePost).toBeNull();
        expect(rosterStore.getRoster(b.id).imagePost).not.toBeNull();
        linkWatch.onChannelDelete({ id: "c1" });
        expect(rosterStore.getRoster(b.id).imagePost).toBeNull();
    });

    it("hooks channelDelete and the raw MESSAGE_DELETE(_BULK) packets into the client", () => {
        const event = seed();
        eventStore.setEventMessage(event.id, { channelId: "c1", messageId: "m1" });
        const client = new EventEmitter();
        linkWatch.attach(client);
        client.emit("raw", { t: "MESSAGE_DELETE", d: { id: "m1", channel_id: "c1" } });
        expect(redrawEventMessage).toHaveBeenCalledWith(event.id);
        client.emit("raw", { t: "MESSAGE_DELETE_BULK", d: { ids: ["b1", "b2"], channel_id: "c1" } });
        expect(linkCheck.messageLink("g1", "c1", "b2")).toBe("");
        client.emit("raw", { t: "GUILD_CREATE", d: {} });
        client.emit("raw", null);
        client.emit("channelDelete", { id: "c1" });
        expect(linkCheck.channelLink("g1", "c1")).toBe("");
    });
});
