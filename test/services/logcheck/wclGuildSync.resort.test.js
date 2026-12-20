// The way of a log intake's report the webhook posted before its first boss: no
// raid link (two raids of different sizes at the time), no size in the title,
// no fights yet, so no channel and nothing in the intake. The 10-minute sweep
// reads its fight list again (logTitles: a pending log with empty raids is not
// done) and, once the first boss names the instance, the re-sort posts it into
// the channel of that size, once. The real wclGuildSync, wclGuildPost,
// logTitles, raidProgress, logChannelSettings and post lock; the stores,
// Discord and the WCL client are stand-ins (no network).
let mockConfig;
const mockLogs = new Map();
jest.mock("../../../src/stores/settings/settingsStore", () => ({ getConfig: jest.fn(() => mockConfig), saveConfig: jest.fn() }));
jest.mock("../../../src/stores/loot/logStore", () => ({
    listLogs: jest.fn(() => [...mockLogs.values()].map((l) => ({ ...l }))),
    getLog: jest.fn((id) => (mockLogs.has(id) ? { ...mockLogs.get(id) } : null)),
    evaluatedSections: jest.fn(() => []),
    setLogTitle: jest.fn((id, title) => { mockLogs.get(id).title = title; }),
    setLogRaids: jest.fn((id, raids) => { Object.assign(mockLogs.get(id), { raids, raidsAt: mockNow() }); }),
    setButtonMessage: jest.fn((id, m) => { Object.assign(mockLogs.get(id), m); }),
    setPostPending: jest.fn((id, pending) => {
        const l = mockLogs.get(id);
        if (pending) l.postPending = true;
        else delete l.postPending;
    }),
}));
jest.mock("../../../src/services/discord/discord", () => ({
    isOnline: jest.fn(() => true),
    isGuildAvailable: jest.fn(() => true),
    getChannelCategoryMap: jest.fn(() => ({
        c10: { name: "logs", categoryId: "k10", categoryName: "10er Raids" },
        c25: { name: "logs", categoryId: "k25", categoryName: "25er Raids" },
        in1: { name: "log-eingang", categoryId: "kIn", categoryName: "Logs" },
    })),
    logButtonPayload: jest.fn((o) => ({ content: o.title, logId: o.logId })),
    postPayload: jest.fn(async (channelId) => ({ channelId, messageId: `m-${channelId}` })),
}));
jest.mock("../../../src/services/logcheck/matchableEvents", () => ({ loadMatchableEvents: jest.fn(async () => ({ events: mockEvents })) }));
jest.mock("../../../src/stores/events/raidTemplateStore", () => ({ getRaidTemplate: jest.fn(() => null) }));
const mockGetFights = jest.fn();
jest.mock("../../../src/services/logcheck/logVersion", () => ({
    ...jest.requireActual("../../../src/services/logcheck/logVersion"),
    wclApiSite: jest.fn(() => "https://fresh.warcraftlogs.com"),
    wclClientFor: jest.fn(() => ({ getFights: mockGetFights })),
}));

const discord = require("../../../src/services/discord/discord");
const postLock = require("../../../src/services/logcheck/logPostLock");
const { backfillAllLogTitles, _resetBackfillForTests } = require("../../../src/services/logcheck/logTitles");
const { resortPendingLogs } = require("../../../src/services/logcheck/wclGuildSync");

const MIN = 60 * 1000;
const T0 = Date.UTC(2026, 11, 20, 13, 49);
let now = T0;
const mockNow = () => now;
// two raids of the time in different categories: neither the raid nor its category decides
let mockEvents = [];

beforeEach(() => {
    jest.clearAllMocks();
    mockLogs.clear();
    _resetBackfillForTests();
    now = T0;
    mockConfig = { serverSettings: { g1: { logChannels: [
        { channelId: "in1", versionId: "tbc", intake: true },
        { channelId: "c10", versionId: "tbc" },
        { channelId: "c25", versionId: "tbc" },
    ] } } };
    mockEvents = [
        { id: "e10", startTime: Math.floor((T0 + 11 * MIN) / 1000), categoryId: "k10" },
        { id: "e25", startTime: Math.floor((T0 + 71 * MIN) / 1000), categoryId: "k25" },
    ];
    mockLogs.set("L1", {
        id: "L1", reportId: "R1", title: "Rehazentrum West", link: "https://fresh.warcraftlogs.com/reports/R1",
        source: "listener", guildId: "g1", postGuildId: "g1", channelId: "in1", channelVersionId: "tbc", versionId: "tbc",
        postedAt: T0, raids: [], raidsAt: T0, buttonMessageId: "", postPending: true,
    });
});

// one turn of logAutoLink's 10-minute run: fight lists, then the re-sort
async function sweep() {
    await backfillAllLogTitles({ now });
    return resortPendingLogs("g1", now);
}

describe("services/logcheck/wclGuildSync: re-sort of an intake log after its first boss", () => {
    it("waits without a target, then posts into the channel of the instance's size, once", async () => {
        mockGetFights.mockResolvedValue({ title: "Rehazentrum West", fights: [] });
        now = T0 + 10 * MIN;
        await expect(sweep()).resolves.toEqual({ posted: 0, skipped: 1 });
        expect(mockGetFights).toHaveBeenCalledTimes(1);
        expect(discord.postPayload).not.toHaveBeenCalled();
        expect(mockLogs.get("L1").postPending).toBe(true);

        // the first boss of Karazhan is down: 10 players
        mockGetFights.mockResolvedValue({ title: "Rehazentrum West", fights: [{ id: 1, boss: 652, name: "Attumen the Huntsman", kill: true }] });
        now = T0 + 20 * MIN;
        await expect(sweep()).resolves.toEqual({ posted: 1, skipped: 0 });
        expect(mockLogs.get("L1").raids[0]).toMatchObject({ contentId: "kara" });
        expect(discord.postPayload).toHaveBeenCalledTimes(1);
        expect(discord.postPayload).toHaveBeenCalledWith("c10", expect.anything(), { guildId: "g1" });
        expect(mockLogs.get("L1")).toMatchObject({ buttonMessageId: "m-c10" });
        expect(mockLogs.get("L1").postPending).toBeUndefined();

        // the next turn: posted already, nothing again (and no further fight read for it)
        now = T0 + 30 * MIN;
        await sweep();
        expect(discord.postPayload).toHaveBeenCalledTimes(1);
        expect(mockLogs.get("L1").buttonMessageId).toBe("m-c10");
    });

    it("never into the intake, and not while the intake holds the report's post lock", async () => {
        mockGetFights.mockResolvedValue({ title: "Rehazentrum West", fights: [{ id: 1, boss: 652, name: "Attumen the Huntsman", kill: true }] });
        now = T0 + 10 * MIN;
        expect(postLock.tryLock("R1")).toBe(true);
        try {
            await expect(sweep()).resolves.toEqual({ posted: 0, skipped: 1 });
        } finally {
            postLock.unlock("R1");
        }
        expect(discord.postPayload).not.toHaveBeenCalled();
        expect(mockLogs.get("L1").postPending).toBe(true);
        await expect(resortPendingLogs("g1", now)).resolves.toEqual({ posted: 1, skipped: 0 });
        expect(discord.postPayload.mock.calls.map((c) => c[0])).toEqual(["c10"]);
    });

    it("both raids of the time in one category: posted there even before the first boss", async () => {
        mockEvents = mockEvents.map((e) => ({ ...e, categoryId: "k25" }));
        mockGetFights.mockResolvedValue({ title: "Rehazentrum West", fights: [] });
        now = T0 + 10 * MIN;
        await expect(sweep()).resolves.toEqual({ posted: 1, skipped: 0 });
        expect(discord.postPayload.mock.calls.map((c) => c[0])).toEqual(["c25"]);
    });
});
