// Log intake (Log-Eingang, intake: true): the channel a Warcraft-Logs webhook posts
// every new guild report into. A link there becomes a log whose buttons go into the
// matching log channel (raid category, raid size, else the WCL guild's fallback
// channel only in the later re-sort), never twice. logChannelSettings, wclGuildSettings, wclGuildPost and
// logVersion are the real modules; the stores, Discord, WCL and the raid match are
// stand-ins.
let mockConfig;
let mockLogs;
jest.mock("../../../src/stores/settings/settingsStore", () => ({ getConfig: jest.fn(() => mockConfig) }));
jest.mock("../../../src/stores/loot/logStore", () => ({
    getLog: jest.fn(),
    getByReportId: jest.fn(),
    saveLog: jest.fn(),
    setButtonMessage: jest.fn(),
    setPostPending: jest.fn(),
    setLogTitle: jest.fn(),
    setReportStart: jest.fn(),
    setLogRaids: jest.fn(),
    evaluatedSections: jest.fn(() => []),
}));
jest.mock("../../../src/services/discord/discord", () => ({
    getClient: jest.fn(),
    isOnline: jest.fn(() => true),
    isGuildAvailable: jest.fn(() => true),
    getChannelCategoryMap: jest.fn(() => ({})),
    logButtonExists: jest.fn(async () => true),
    logButtonPayload: jest.fn((o) => ({ content: o.title, logId: o.logId })),
    postPayload: jest.fn(async (channelId) => ({ channelId, messageId: `m-${channelId}` })),
    postLogButton: jest.fn(async (message) => ({ channelId: message.channelId, messageId: "reply1" })),
    finishLogButton: jest.fn(async () => true),
}));
jest.mock("../../../src/utils/logcheck/report.js", () => {
    class ReportError extends Error {}
    return { buildReport: jest.fn(), ReportError };
});
const mockGetFights = jest.fn();
jest.mock("../../../src/classes/warcraftlogs.js", () =>
    jest.fn().mockImplementation(() => ({ getFights: mockGetFights })));
jest.mock("../../../src/services/logcheck/logAutoLink", () => ({ autoLinkLogs: jest.fn(async () => ({})) }));
jest.mock("../../../src/services/logcheck/matchableEvents", () => ({ loadMatchableEvents: jest.fn(async () => ({ events: [] })) }));
jest.mock("../../../src/stores/events/raidTemplateStore", () => ({ getRaidTemplate: jest.fn(() => null) }));

const logStore = require("../../../src/stores/loot/logStore");
const discord = require("../../../src/services/discord/discord");
const { autoLinkLogs } = require("../../../src/services/logcheck/logAutoLink");
const { loadMatchableEvents } = require("../../../src/services/logcheck/matchableEvents");
const { handleLogMessage } = require("../../../src/services/logcheck/logChannel");
const postLock = require("../../../src/services/logcheck/logPostLock");
const { postGuildLogs } = require("../../../src/services/logcheck/wclGuildPost");
const { RAIDS_LIVE_WINDOW_MS } = require("../../../src/services/logcheck/logTitles");

const CLIENT = { user: { id: "botself" } };
const LINK = "https://fresh.warcraftlogs.com/reports/RPT1";

function msg(over = {}) {
    return {
        author: { id: "webhook1" },
        guildId: "g1",
        channelId: "intake",
        id: "m1",
        createdTimestamp: 111000,
        content: LINK,
        embeds: [],
        components: [],
        ...over,
    };
}

// the intake plus two log channels in the categories "10er Raids" and "25er Raids"
function setup({ intakeVersion = "tbc", fallback = "", extra = {} } = {}) {
    mockConfig = {
        serverSettings: {
            g1: {
                logChannels: [
                    { channelId: "intake", versionId: intakeVersion, intake: true },
                    { channelId: "c10", versionId: "tbc" },
                    { channelId: "c25", versionId: "" },
                ],
                wclGuilds: fallback
                    ? [{ versionId: "tbc", guildName: "Pulse", realm: "thunderstrike", region: "EU", fallbackChannelId: fallback }]
                    : [],
                ...extra,
            },
        },
    };
    discord.getChannelCategoryMap.mockReturnValue({
        intake: { name: "log-eingang", categoryId: "kx", categoryName: "Orga" },
        c10: { name: "logs", categoryId: "k10", categoryName: "10er Raids" },
        c25: { name: "logs", categoryId: "k25", categoryName: "25er Raids" },
    });
}

beforeEach(() => {
    jest.clearAllMocks();
    mockLogs = new Map();
    discord.getClient.mockReturnValue(CLIENT);
    logStore.getLog.mockImplementation((id) => mockLogs.get(id) || null);
    logStore.getByReportId.mockImplementation((rid) => [...mockLogs.values()].find((l) => l.reportId === rid) || null);
    logStore.saveLog.mockImplementation((d) => {
        const existing = logStore.getByReportId(d.reportId);
        const log = { id: existing ? existing.id : `L-${d.reportId}`, ...(existing || {}), ...d, source: d.source || (existing && existing.source) || "" };
        mockLogs.set(log.id, log);
        return log;
    });
    logStore.setLogTitle.mockImplementation((id, title) => { mockLogs.get(id).title = title; });
    logStore.setReportStart.mockImplementation((id, ms) => { mockLogs.get(id).reportStart = ms; });
    logStore.setLogRaids.mockImplementation((id, raids) => { mockLogs.get(id).raids = raids; });
    logStore.setButtonMessage.mockImplementation((id, b) => Object.assign(mockLogs.get(id), b));
    logStore.setPostPending.mockImplementation((id, p) => {
        if (p) mockLogs.get(id).postPending = true;
        else delete mockLogs.get(id).postPending;
    });
    discord.isOnline.mockReturnValue(true);
    discord.isGuildAvailable.mockReturnValue(true);
    mockGetFights.mockResolvedValue({ title: "Karazhan", start: 1791000000000 });
    discord.logButtonExists.mockResolvedValue(true);
    autoLinkLogs.mockImplementation(async () => ({}));
    loadMatchableEvents.mockResolvedValue({ events: [] });
});

describe("services/logcheck/logChannel - log intake", () => {
    it("reads the title first and posts the buttons into the channel of the raid size, not into the intake", async () => {
        setup();
        await handleLogMessage(msg());
        expect(mockGetFights).toHaveBeenCalledWith("RPT1");
        expect(autoLinkLogs).toHaveBeenCalledWith("g1");
        expect(discord.postPayload).toHaveBeenCalledTimes(1);
        expect(discord.postPayload.mock.calls[0][0]).toBe("c10");
        expect(discord.postLogButton).not.toHaveBeenCalled();
        const log = mockLogs.get("L-RPT1");
        expect(log).toMatchObject({ guildId: "g1", channelId: "intake", source: "listener", title: "Karazhan", buttonChannelId: "c10", buttonMessageId: "m-c10" });
    });

    it("posts into the channel of the raid's category when the log matched a raid", async () => {
        setup();
        mockGetFights.mockResolvedValue({ title: "Mittwoch", start: 1791000000000 });
        autoLinkLogs.mockImplementation(async () => { mockLogs.get("L-RPT1").eventId = "ev1"; });
        loadMatchableEvents.mockResolvedValue({ events: [{ id: "ev1", categoryId: "k25" }] });
        await handleLogMessage(msg());
        expect(discord.postPayload.mock.calls[0][0]).toBe("c25");
    });

    it("never answers in the intake: no target and no fallback channel marks the log postPending", async () => {
        setup();
        mockGetFights.mockResolvedValue({ title: "Mittwoch", start: 1791000000000 });
        await handleLogMessage(msg());
        expect(discord.postPayload).not.toHaveBeenCalled();
        expect(discord.postLogButton).not.toHaveBeenCalled();
        expect(mockLogs.get("L-RPT1").postPending).toBe(true);
        expect(mockLogs.get("L-RPT1").buttonMessageId).toBeUndefined();
        expect(postLock.isLocked("RPT1")).toBe(false);
    });

    it("an unlinked log goes to the category both raids of the time share (two raids, no link)", async () => {
        setup();
        mockGetFights.mockResolvedValue({ title: "Rehazentrum West", start: 1791000000000 });
        // webhook at 111 s, raids 11 and 71 minutes later in the 25er category
        loadMatchableEvents.mockResolvedValue({ events: [
            { id: "a", categoryId: "k25", startTime: 111 + 11 * 60 },
            { id: "b", categoryId: "k25", startTime: 111 + 71 * 60 },
        ] });
        await handleLogMessage(msg());
        expect(loadMatchableEvents).toHaveBeenCalledWith("g1");
        expect(discord.postPayload.mock.calls[0][0]).toBe("c25");
        expect(discord.postLogButton).not.toHaveBeenCalled();
    });

    it("raids that do not load leave the size to decide", async () => {
        setup();
        loadMatchableEvents.mockRejectedValue(new Error("down"));
        const spy = jest.spyOn(console, "error").mockImplementation(() => {});
        await handleLogMessage(msg());
        spy.mockRestore();
        expect(discord.postPayload.mock.calls[0][0]).toBe("c10");
    });

    it("never uses the Ausweichkanal: without raid, category or size the log waits (postPending)", async () => {
        setup({ fallback: "999999" });
        mockGetFights.mockResolvedValue({ title: "Mittwoch", start: 1791000000000, fights: [] });
        await handleLogMessage(msg());
        expect(discord.postPayload).not.toHaveBeenCalled();
        expect(discord.postLogButton).not.toHaveBeenCalled();
        expect(mockLogs.get("L-RPT1")).toMatchObject({ postPending: true, raids: [] });
        expect(mockLogs.get("L-RPT1").buttonMessageId).toBeUndefined();
    });

    it("an intake without a version waits as well (the link host names the version)", async () => {
        setup({ intakeVersion: "", fallback: "999999" });
        mockGetFights.mockResolvedValue({ title: "Mittwoch", start: 1791000000000 });
        await handleLogMessage(msg());
        expect(discord.postPayload).not.toHaveBeenCalled();
        expect(mockLogs.get("L-RPT1")).toMatchObject({ postPending: true });
    });

    describe("the re-sort after the intake (wclGuildPost with the guild's Ausweichkanal)", () => {
        const fb = { versionId: "tbc", fallbackChannelId: "999999" };
        const boss = (name) => ({ id: 1, boss: 1, name, kill: true });

        it("the first boss sorts the waiting log into its size channel", async () => {
            setup({ fallback: "999999" });
            mockGetFights.mockResolvedValue({ title: "Mittwoch", start: 1791000000000, fights: [] });
            await handleLogMessage(msg());
            expect(discord.postPayload).not.toHaveBeenCalled();
            // the re-sort read the fights again: Attumen, so Karazhan
            logStore.setLogRaids("L-RPT1", [{ contentId: "kara" }]);
            await expect(postGuildLogs("g1", fb, [mockLogs.get("L-RPT1")])).resolves.toMatchObject({ posted: 1 });
            expect(discord.postPayload.mock.calls[0][0]).toBe("c10");
        });

        it("a report uploaded after the raid carries its fights: the intake sorts it at once", async () => {
            setup({ fallback: "999999" });
            mockGetFights.mockResolvedValue({ title: "Mittwoch", start: 1791000000000, fights: [boss("Gruul the Dragonkiller")] });
            await handleLogMessage(msg());
            expect(mockGetFights).toHaveBeenCalledTimes(1);
            expect(mockLogs.get("L-RPT1").raids.map((r) => r.contentId)).toEqual(["gruul"]);
            expect(discord.postPayload.mock.calls[0][0]).toBe("c25");
        });

        it("fights without a fitting size: the intake waits, the re-sort takes the Ausweichkanal", async () => {
            setup({ fallback: "999999" });
            mockGetFights.mockResolvedValue({ title: "Mittwoch", start: 1791000000000, fights: [boss("Attumen the Huntsman"), boss("Gruul the Dragonkiller")] });
            await handleLogMessage(msg());
            expect(discord.postPayload).not.toHaveBeenCalled();
            await expect(postGuildLogs("g1", fb, [mockLogs.get("L-RPT1")])).resolves.toMatchObject({ posted: 1 });
            expect(discord.postPayload.mock.calls[0][0]).toBe("999999");
        });

        it("no boss within the read window: the Ausweichkanal once the window is over", async () => {
            setup({ fallback: "999999" });
            mockGetFights.mockResolvedValue({ title: "Mittwoch", start: 1791000000000, fights: [] });
            await handleLogMessage(msg());
            const log = mockLogs.get("L-RPT1");
            const since = Number(log.postedAt || log.detectedAt);
            await expect(postGuildLogs("g1", fb, [log], { now: since + 60 * 1000 })).resolves.toMatchObject({ posted: 0 });
            await expect(postGuildLogs("g1", fb, [log], { now: since + RAIDS_LIVE_WINDOW_MS })).resolves.toMatchObject({ posted: 1 });
            expect(discord.postPayload.mock.calls[0][0]).toBe("999999");
        });
    });

    it("finds the link in the webhook's embed", async () => {
        setup();
        await handleLogMessage(msg({ content: "", embeds: [{ title: "Neuer Report", url: "https://fresh.warcraftlogs.com/reports/EMB2" }] }));
        expect(mockLogs.get("L-EMB2")).toMatchObject({ reportId: "EMB2", buttonChannelId: "c10" });
    });

    it("posts nothing when the guild fetch already posted the log, and clears its postPending mark", async () => {
        setup();
        mockLogs.set("L-RPT1", { id: "L-RPT1", reportId: "RPT1", link: LINK, source: "guild", title: "Karazhan", reportStart: 1, buttonChannelId: "c10", buttonMessageId: "old", postPending: true });
        await handleLogMessage(msg());
        expect(discord.postPayload).not.toHaveBeenCalled();
        expect(discord.postLogButton).not.toHaveBeenCalled();
        expect(logStore.saveLog).not.toHaveBeenCalled();
        expect(mockLogs.get("L-RPT1").postPending).toBeUndefined();
    });

    it("posts a log of the guild fetch whose message is gone, keeps its source and clears postPending", async () => {
        setup();
        mockLogs.set("L-RPT1", { id: "L-RPT1", reportId: "RPT1", link: LINK, source: "guild", title: "Karazhan", reportStart: 1, raids: [], postPending: true });
        await handleLogMessage(msg());
        expect(mockGetFights).not.toHaveBeenCalled();
        expect(discord.postPayload.mock.calls[0][0]).toBe("c10");
        expect(mockLogs.get("L-RPT1")).toMatchObject({ source: "guild", buttonChannelId: "c10" });
        expect(mockLogs.get("L-RPT1").postPending).toBeUndefined();
    });

    it("a failed post into the target marks the log postPending and posts nothing in the intake", async () => {
        setup();
        discord.postPayload.mockRejectedValueOnce(new Error("Missing Access"));
        const spy = jest.spyOn(console, "error").mockImplementation(() => {});
        await handleLogMessage(msg());
        spy.mockRestore();
        expect(discord.postLogButton).not.toHaveBeenCalled();
        expect(mockLogs.get("L-RPT1").postPending).toBe(true);
        expect(mockLogs.get("L-RPT1").buttonMessageId).toBeUndefined();
        expect(postLock.isLocked("RPT1")).toBe(false);
    });

    it("counts a stored message only in a channel of this server", async () => {
        setup();
        mockLogs.set("L-RPT1", { id: "L-RPT1", reportId: "RPT1", link: LINK, title: "Karazhan", reportStart: 1, buttonChannelId: "elsewhere", buttonMessageId: "old" });
        discord.logButtonExists.mockImplementation(async (ch, m, opts) => ch !== "elsewhere" || opts.guildId !== "g1");
        await handleLogMessage(msg());
        expect(discord.logButtonExists).toHaveBeenCalledWith("elsewhere", "old", { guildId: "g1" });
        expect(discord.postPayload.mock.calls[0][0]).toBe("c10");
        expect(mockLogs.get("L-RPT1")).toMatchObject({ buttonChannelId: "c10", buttonMessageId: "m-c10" });
    });

    it("the same link twice in quick succession posts once", async () => {
        setup();
        let release;
        mockGetFights.mockImplementationOnce(() => new Promise((resolve) => { release = () => resolve({ title: "Karazhan", start: 1791000000000 }); }));
        const first = handleLogMessage(msg());
        await new Promise((r) => setImmediate(r));
        // the second message arrives while the first still waits for Warcraft Logs
        await handleLogMessage(msg({ id: "m2" }));
        release();
        await first;
        expect(discord.postPayload).toHaveBeenCalledTimes(1);
        expect(discord.postLogButton).not.toHaveBeenCalled();
        expect(mockGetFights).toHaveBeenCalledTimes(1);
        expect(postLock.isLocked("RPT1")).toBe(false);
    });

    it("skips a report the guild fetch is posting right now; the fetch's post stands", async () => {
        setup();
        mockLogs.set("L-RPT1", { id: "L-RPT1", reportId: "RPT1", link: LINK, source: "guild", title: "Karazhan", reportStart: 1, channelVersionId: "tbc", postPending: true });
        let release;
        discord.postPayload.mockImplementationOnce((channelId) => new Promise((resolve) => { release = () => resolve({ channelId, messageId: "m-guild" }); }));
        const { postGuildLogs } = require("../../../src/services/logcheck/wclGuildPost");
        const fetching = postGuildLogs("g1", { versionId: "tbc", fallbackChannelId: "" }, [{ id: "L-RPT1" }]);
        await new Promise((r) => setImmediate(r));
        expect(discord.postPayload).toHaveBeenCalledTimes(1);
        // the webhook message arrives while the fetch awaits Discord
        await handleLogMessage(msg());
        expect(discord.postPayload).toHaveBeenCalledTimes(1);
        expect(discord.postLogButton).not.toHaveBeenCalled();
        release();
        await expect(fetching).resolves.toMatchObject({ posted: 1 });
        expect(mockLogs.get("L-RPT1")).toMatchObject({ buttonChannelId: "c10", buttonMessageId: "m-guild" });
        expect(mockLogs.get("L-RPT1").postPending).toBeUndefined();
        expect(postLock.isLocked("RPT1")).toBe(false);
    });

    it("the guild fetch skips a report the intake is posting and leaves its mark", async () => {
        setup();
        let release;
        discord.postPayload.mockImplementationOnce((channelId) => new Promise((resolve) => { release = () => resolve({ channelId, messageId: "m-intake" }); }));
        const intake = handleLogMessage(msg());
        while (!release) await new Promise((r) => setImmediate(r));
        mockLogs.get("L-RPT1").postPending = true;
        const { postGuildLogs } = require("../../../src/services/logcheck/wclGuildPost");
        await expect(postGuildLogs("g1", { versionId: "tbc", fallbackChannelId: "" }, [{ id: "L-RPT1", reportId: "RPT1" }]))
            .resolves.toMatchObject({ posted: 0, skipped: 1 });
        release();
        await intake;
        expect(discord.postPayload).toHaveBeenCalledTimes(1);
        expect(mockLogs.get("L-RPT1")).toMatchObject({ buttonMessageId: "m-intake" });
        expect(mockLogs.get("L-RPT1").postPending).toBeUndefined();
    });

    it("skips a log whose both halves already ran", async () => {
        setup();
        mockLogs.set("L-RPT1", { id: "L-RPT1", reportId: "RPT1", link: LINK });
        logStore.evaluatedSections.mockReturnValueOnce(["cla", "rpb"]);
        await handleLogMessage(msg());
        expect(logStore.saveLog).not.toHaveBeenCalled();
        expect(autoLinkLogs).not.toHaveBeenCalled();
    });

    it("leaves a normal log channel as it was: the buttons answer under the link", async () => {
        setup();
        const m = msg({ channelId: "c10" });
        await handleLogMessage(m);
        expect(discord.postLogButton).toHaveBeenCalledWith(m, expect.objectContaining({ logId: "L-RPT1" }));
        expect(discord.postPayload).not.toHaveBeenCalled();
    });

    it("never offers the intake itself as a target of the guild fetch", () => {
        setup();
        const { candidatesFor } = require("../../../src/services/logcheck/wclGuildPost");
        expect(candidatesFor("g1", "tbc", { config: mockConfig }).map((c) => c.channelId)).toEqual(["c10", "c25"]);
    });
});
