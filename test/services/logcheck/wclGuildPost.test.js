// Posting the logs of the WCL guild fetch into the matching log channel: raid
// category first, then the raid size (title against the category's template or
// name), then the entry's fallback channel; never twice, per server, errors only
// noted. raidContent and gameVersions are the real data; Discord and the stores
// are stand-ins.
let mockConfig;
let mockLogs;
jest.mock("../../../src/stores/settings/settingsStore", () => ({ getConfig: jest.fn(() => mockConfig) }));
jest.mock("../../../src/stores/loot/logStore", () => ({
    getLog: jest.fn(() => null),
    evaluatedSections: jest.fn(() => ["consumes"]),
    setButtonMessage: jest.fn(),
    setPostPending: jest.fn(),
}));
jest.mock("../../../src/services/discord/discord", () => ({
    isOnline: jest.fn(() => true),
    isGuildAvailable: jest.fn(() => true),
    getChannelCategoryMap: jest.fn(() => ({})),
    logButtonPayload: jest.fn((o) => ({ content: o.title, logId: o.logId })),
    postPayload: jest.fn(async (channelId) => ({ guildId: "g1", channelId, messageId: `m-${channelId}`, url: "u" })),
}));
jest.mock("../../../src/services/logcheck/logChannelSettings", () => ({ logChannelsOf: jest.fn(() => []) }));
jest.mock("../../../src/services/logcheck/matchableEvents", () => ({ loadMatchableEvents: jest.fn(async () => ({ events: [] })) }));
jest.mock("../../../src/stores/events/raidTemplateStore", () => ({ getRaidTemplate: jest.fn(() => null) }));

const logStore = require("../../../src/stores/loot/logStore");
const discord = require("../../../src/services/discord/discord");
const { logChannelsOf } = require("../../../src/services/logcheck/logChannelSettings");
const { loadMatchableEvents } = require("../../../src/services/logcheck/matchableEvents");
const raidTemplateStore = require("../../../src/stores/events/raidTemplateStore");
const post = require("../../../src/services/logcheck/wclGuildPost");

const entry = (over = {}) => ({ versionId: "tbc", guildName: "Pulse", fallbackChannelId: "", ...over });
const log = (over = {}) => ({ id: "L1", reportId: "R1", title: "Karazhan", link: "https://fresh.warcraftlogs.com/reports/R1", reportStart: 1000, ...over });
// a log as the store holds it (postGuildLogs reads every log again before it posts)
const stored = (over = {}) => {
    const l = log(over);
    mockLogs.set(l.id, l);
    return l;
};
// two log channels in the categories "10er Raids" and "25er Raids"
const channels = (map = {}) => {
    logChannelsOf.mockReturnValue([{ channelId: "c10", versionId: "tbc" }, { channelId: "c25", versionId: "" }]);
    discord.getChannelCategoryMap.mockReturnValue({
        c10: { name: "logs", categoryId: "k10", categoryName: "10er Raids" },
        c25: { name: "logs", categoryId: "k25", categoryName: "25er Raids" },
        ...map,
    });
};

beforeEach(() => {
    jest.clearAllMocks();
    mockConfig = { serverSettings: {} };
    mockLogs = new Map();
    logStore.getLog.mockImplementation((id) => mockLogs.get(id) || null);
    discord.isOnline.mockReturnValue(true);
    discord.isGuildAvailable.mockReturnValue(true);
    logChannelsOf.mockReturnValue([]);
    discord.getChannelCategoryMap.mockReturnValue({});
    loadMatchableEvents.mockResolvedValue({ events: [] });
    raidTemplateStore.getRaidTemplate.mockReturnValue(null);
});

describe("services/logcheck/wclGuildPost", () => {
    describe("sizeOfText", () => {
        it.each([
            ["Karazhan", "tbc", 10],
            ["Gruul's Lair + Magtheridon", "tbc", 25],
            ["Kara + Gruul", "tbc", 0],
            ["25er Raids", "tbc", 25],
            ["10-man", "tbc", 10],
            ["40 man", "classic", 40],
            ["Barrow Deeps", "forever", 10],
            ["Hyjal", "forever", 20],
            ["Onyxia's Lair", "forever", 40],
            ["Pulse Mittwoch", "tbc", 0],
            ["", "tbc", 0],
        ])("%s (%s) -> %i", (text, versionId, size) => {
            expect(post.sizeOfText(text, versionId)).toBe(size);
        });

        it("a channel number like 2025 is no size", () => {
            expect(post.sizeOfText("logs-2025", "tbc")).toBe(0);
        });
    });

    describe("channelSize", () => {
        it("the category's default raid template wins over the names", () => {
            raidTemplateStore.getRaidTemplate.mockReturnValue({ size: 25 });
            const config = { categoryRaidTemplate: { k10: "tpl-1" } };
            expect(post.channelSize("g1", { categoryId: "k10", categoryName: "10er Raids", name: "logs" }, "tbc", config)).toBe(25);
            expect(raidTemplateStore.getRaidTemplate).toHaveBeenCalledWith("g1", "tpl-1");
        });

        it("else the category name, else the channel name", () => {
            expect(post.channelSize("g1", { categoryId: "k", categoryName: "10er Raids", name: "logs" }, "tbc", {})).toBe(10);
            expect(post.channelSize("g1", { categoryId: "k", categoryName: "Raids", name: "logs-25er" }, "tbc", {})).toBe(25);
            expect(post.channelSize("g1", { categoryId: "", categoryName: "", name: "logs" }, "tbc", {})).toBe(0);
        });
    });

    describe("targetFor", () => {
        const cands = [
            { channelId: "c10", categoryId: "k10", categoryName: "10er Raids", name: "logs" },
            { channelId: "c25", categoryId: "k25", categoryName: "25er Raids", name: "logs" },
        ];
        const ctx = (over = {}) => ({ guildId: "g1", entry: entry(), candidates: cands, events: [], config: {}, ...over });

        it("1. the raid: the channel in the linked raid's category, even against the title's size", () => {
            const events = [{ id: "ev1", categoryId: "k25" }];
            expect(post.targetFor(log({ eventId: "ev1", title: "Karazhan" }), ctx({ events }))).toEqual({ channelId: "c25", why: "raid" });
        });

        it("2. the size when the raid's category has no log channel", () => {
            const events = [{ id: "ev1", categoryId: "other" }];
            expect(post.targetFor(log({ eventId: "ev1", title: "Karazhan" }), ctx({ events }))).toEqual({ channelId: "c10", why: "size" });
            expect(post.targetFor(log({ title: "Gruul + Mag" }), ctx())).toEqual({ channelId: "c25", why: "size" });
        });

        it("two channels in the raid's category are no raid match", () => {
            const two = [...cands, { channelId: "c25b", categoryId: "k25", categoryName: "25er Raids", name: "logs-2" }];
            const events = [{ id: "ev1", categoryId: "k25" }];
            expect(post.targetFor(log({ eventId: "ev1", title: "Karazhan" }), ctx({ candidates: two, events }))).toEqual({ channelId: "c10", why: "size" });
        });

        it("3. the fallback when the fights are read and the size is not unique or two channels share it", () => {
            const fb = entry({ fallbackChannelId: "999999999999" });
            const both = [{ contentId: "kara" }, { contentId: "gruul" }];
            expect(post.targetFor(log({ title: "Pulse", raids: both }), ctx({ entry: fb }))).toEqual({ channelId: "999999999999", why: "fallback" });
            const same = cands.map((c) => ({ ...c, categoryName: "10er Raids" }));
            expect(post.targetFor(log({ title: "Karazhan", raids: [{ contentId: "kara" }] }), ctx({ entry: fb, candidates: same })))
                .toEqual({ channelId: "999999999999", why: "fallback" });
        });

        describe("the fallback only once the fights tell (fallbackAllowed)", () => {
            const H = 60 * 60 * 1000;
            const now = Date.UTC(2026, 11, 20, 20, 0);
            const fb = entry({ fallbackChannelId: "999999999999" });

            it("fights not read yet: never, however old the log is", () => {
                expect(post.fallbackAllowed(log({ postedAt: now - 48 * H }), now)).toBe(false);
                expect(post.targetFor(log({ title: "Kara + Gruul", postedAt: now - 48 * H }), ctx({ entry: fb, now }))).toBeNull();
                expect(post.fallbackAllowed(null, now)).toBe(false);
            });

            it("a boss is known: at once", () => {
                expect(post.fallbackAllowed(log({ raids: [{ contentId: "kara" }], postedAt: now }), now)).toBe(true);
            });

            it("read without a boss: only when the read window is over", () => {
                expect(post.fallbackAllowed(log({ raids: [], postedAt: now - H }), now)).toBe(false);
                expect(post.fallbackAllowed(log({ raids: [], postedAt: now - 12 * H }), now)).toBe(true);
                expect(post.fallbackAllowed(log({ raids: [], detectedAt: now - 13 * H }), now)).toBe(true);
                expect(post.fallbackAllowed(log({ raids: [] }), now)).toBe(false);
                expect(post.targetFor(log({ title: "Pulse", raids: [], postedAt: now - H }), ctx({ entry: fb, now }))).toBeNull();
                expect(post.targetFor(log({ title: "Pulse", raids: [], postedAt: now - 13 * H }), ctx({ entry: fb, now })))
                    .toEqual({ channelId: "999999999999", why: "fallback" });
            });
        });

        it("null without a match and without a fallback channel", () => {
            expect(post.targetFor(log({ title: "Pulse Mittwoch" }), ctx())).toBeNull();
        });

        describe("raid category of an unlinked log (two raids, no link)", () => {
            const H = 60 * 60 * 1000;
            const posted = Date.UTC(2026, 11, 20, 13, 49);
            // the prod case: webhook at 13:49, raids at 14:00 and 15:00 of one category
            const raid = (id, categoryId, startMs) => ({ id, categoryId, startTime: startMs / 1000 });

            it("both raids in one category: that category's channel", () => {
                const events = [raid("a", "k25", posted + 11 * 60 * 1000), raid("b", "k25", posted + 71 * 60 * 1000)];
                const l = log({ title: "Rehazentrum West", postedAt: posted });
                expect(post.raidCategoryOf(l, events)).toBe("k25");
                expect(post.targetFor(l, ctx({ events }))).toEqual({ channelId: "c25", why: "raidCategory" });
            });

            it("the raids in two categories: no category, the size decides or nothing", () => {
                const events = [raid("a", "k10", posted + 11 * 60 * 1000), raid("b", "k25", posted + 71 * 60 * 1000)];
                const l = log({ title: "Rehazentrum West", postedAt: posted });
                expect(post.raidCategoryOf(l, events)).toBe("");
                expect(post.targetFor(l, ctx({ events }))).toBeNull();
                expect(post.targetFor({ ...l, raids: [{ contentId: "kara" }] }, ctx({ events }))).toEqual({ channelId: "c10", why: "size" });
            });

            it("a raid far behind the best one does not count against it", () => {
                const events = [raid("a", "k25", posted + 11 * 60 * 1000), raid("b", "k10", posted + 5 * H)];
                expect(post.raidCategoryOf(log({ postedAt: posted }), events)).toBe("k25");
            });

            it("no raid in the window, no events, or a raid without a category: none", () => {
                const l = log({ postedAt: posted });
                expect(post.raidCategoryOf(l, [raid("a", "k25", posted + 30 * H)])).toBe("");
                expect(post.raidCategoryOf(l, [])).toBe("");
                expect(post.raidCategoryOf(l, null)).toBe("");
                expect(post.raidCategoryOf(l, [raid("a", "", posted)])).toBe("");
            });

            it("the category with two log channels gives no target there", () => {
                const two = [...cands, { channelId: "c25b", categoryId: "k25", categoryName: "25er Raids", name: "logs-2" }];
                const events = [raid("a", "k25", posted + 11 * 60 * 1000)];
                expect(post.targetFor(log({ title: "Pulse", postedAt: posted }), ctx({ candidates: two, events }))).toBeNull();
            });

            it("a linked raid still wins over the category of the time", () => {
                const events = [{ id: "ev1", categoryId: "k10" }, raid("a", "k25", posted)];
                expect(post.targetFor(log({ eventId: "ev1", postedAt: posted }), ctx({ events }))).toEqual({ channelId: "c10", why: "raid" });
            });
        });

        describe("size from the fights' instances", () => {
            it("the instance beats the title", () => {
                expect(post.logSize(log({ title: "Gruul + Mag", raids: [{ contentId: "kara" }] }), "tbc")).toBe(10);
                expect(post.targetFor(log({ title: "Gruul + Mag", raids: [{ contentId: "kara" }] }), ctx())).toEqual({ channelId: "c10", why: "size" });
            });

            it("a title without a size and a forever instance", () => {
                expect(post.logSize(log({ title: "Rehazentrum West", raids: [{ contentId: "forever-barrow" }] }), "forever")).toBe(10);
                expect(post.logSize(log({ title: "Rehazentrum West", raids: [{ contentId: "forever-ony" }] }), "forever")).toBe(40);
            });

            it("instances of two sizes: the title may pick one of them, else none", () => {
                const raids = [{ contentId: "kara" }, { contentId: "gruul" }];
                expect(post.logSize(log({ title: "Pulse", raids }), "tbc")).toBe(0);
                expect(post.logSize(log({ title: "25er Run", raids }), "tbc")).toBe(25);
                expect(post.logSize(log({ title: "40 man", raids }), "tbc")).toBe(0);
            });

            it("no known instance: the title alone", () => {
                expect(post.logSize(log({ title: "Karazhan", raids: [] }), "tbc")).toBe(10);
                expect(post.logSize(log({ title: "Karazhan", raids: [{ contentId: "nope" }, null] }), "tbc")).toBe(10);
                expect(post.logSize(null, "tbc")).toBe(0);
            });
        });
    });

    describe("postGuildLogs", () => {
        it("posts the button message straight into the channel and stores it on the log", async () => {
            channels();
            const r = await post.postGuildLogs("g1", entry(), [stored({ postPending: true })]);
            expect(r).toEqual({ posted: 1, skipped: 0, error: "" });
            expect(discord.logButtonPayload).toHaveBeenCalledWith({
                logId: "L1", title: "Karazhan", link: "https://fresh.warcraftlogs.com/reports/R1", startMs: 1000, doneSections: ["consumes"],
            });
            expect(discord.postPayload).toHaveBeenCalledWith("c10", expect.objectContaining({ logId: "L1" }), { guildId: "g1" });
            expect(logStore.setButtonMessage).toHaveBeenCalledWith("L1", { buttonChannelId: "c10", buttonMessageId: "m-c10" });
            expect(logStore.setPostPending).toHaveBeenCalledWith("L1", false);
        });

        it("reads the log anew (the auto link set its raid) and always loads the raids", async () => {
            channels();
            await post.postGuildLogs("g1", entry(), [stored()]);
            expect(loadMatchableEvents).toHaveBeenCalledTimes(1);

            logStore.getLog.mockReturnValue(log({ eventId: "ev1" }));
            loadMatchableEvents.mockResolvedValue({ events: [{ id: "ev1", categoryId: "k25" }] });
            await post.postGuildLogs("g1", entry(), [log()]);
            expect(loadMatchableEvents).toHaveBeenCalledWith("g1");
            expect(discord.postPayload).toHaveBeenLastCalledWith("c25", expect.anything(), { guildId: "g1" });
        });

        it("raids that do not load fall through to the size", async () => {
            channels();
            logStore.getLog.mockReturnValue(log({ eventId: "ev1" }));
            loadMatchableEvents.mockRejectedValue(new Error("down"));
            await expect(post.postGuildLogs("g1", entry(), [log()])).resolves.toMatchObject({ posted: 1 });
            expect(discord.postPayload).toHaveBeenCalledWith("c10", expect.anything(), { guildId: "g1" });
        });

        it("a log with a stored message is never posted again", async () => {
            channels();
            logStore.getLog.mockReturnValue(log({ buttonMessageId: "m-old" }));
            await expect(post.postGuildLogs("g1", entry(), [log()])).resolves.toEqual({ posted: 0, skipped: 1, error: "" });
            expect(discord.postPayload).not.toHaveBeenCalled();
        });

        it("a log that got its message while the raids loaded (link posted by hand) is not posted", async () => {
            channels();
            stored({ eventId: "ev1", postPending: true });
            loadMatchableEvents.mockImplementation(async () => {
                mockLogs.set("L1", log({ eventId: "ev1", postPending: true, buttonMessageId: "m-hand" }));
                return { events: [] };
            });
            await expect(post.postGuildLogs("g1", entry(), [log()])).resolves.toEqual({ posted: 0, skipped: 1, error: "" });
            expect(discord.postPayload).not.toHaveBeenCalled();
            expect(logStore.setPostPending).toHaveBeenCalledWith("L1", false);
        });

        it("a log deleted meanwhile is skipped, the others still go out", async () => {
            channels();
            stored({ id: "B" });
            const r = await post.postGuildLogs("g1", entry(), [log({ id: "A" }), log({ id: "B" })]);
            expect(r).toEqual({ posted: 1, skipped: 1, error: "" });
            expect(discord.postPayload).toHaveBeenCalledTimes(1);
            expect(logStore.setButtonMessage).toHaveBeenCalledWith("B", expect.anything());
        });

        it("Discord not connected: nothing posted, a note that the next fetch posts them", async () => {
            channels();
            discord.isOnline.mockReturnValue(false);
            const r = await post.postGuildLogs("g1", entry({ fallbackChannelId: "999999999999" }), [stored({ postPending: true })]);
            expect(r).toEqual({ posted: 0, skipped: 1, error: "Discord nicht verbunden, Logs werden beim nächsten Abruf gepostet." });
            expect(discord.postPayload).not.toHaveBeenCalled();
            expect(logStore.setPostPending).not.toHaveBeenCalled();
        });

        it("server unavailable (outage): no fallback post with an empty category map", async () => {
            logChannelsOf.mockReturnValue([{ channelId: "c10", versionId: "tbc" }]);
            discord.isGuildAvailable.mockReturnValue(false);
            const r = await post.postGuildLogs("g1", entry({ fallbackChannelId: "999999999999" }), [stored({ postPending: true })]);
            expect(r.posted).toBe(0);
            expect(r.error).toMatch(/Discord nicht verbunden/);
            expect(discord.isGuildAvailable).toHaveBeenCalledWith("g1");
            expect(discord.postPayload).not.toHaveBeenCalled();
            expect(discord.getChannelCategoryMap).not.toHaveBeenCalled();
        });

        it("no target and no fallback channel: not posted", async () => {
            channels();
            await expect(post.postGuildLogs("g1", entry(), [stored({ title: "Pulse Mittwoch" })])).resolves.toEqual({ posted: 0, skipped: 1, error: "" });
            expect(discord.postPayload).not.toHaveBeenCalled();
        });

        it("only log channels of the entry's version (or of every version) count", async () => {
            logChannelsOf.mockReturnValue([{ channelId: "cc", versionId: "classic" }, { channelId: "c10", versionId: "tbc" }]);
            discord.getChannelCategoryMap.mockReturnValue({
                cc: { name: "logs", categoryId: "kc", categoryName: "10er Classic" },
                c10: { name: "logs", categoryId: "k10", categoryName: "10er Raids" },
            });
            await post.postGuildLogs("g1", entry(), [stored()]);
            expect(discord.postPayload).toHaveBeenCalledWith("c10", expect.anything(), { guildId: "g1" });
        });

        it("a channel of another server or a Discord error is noted, the other logs still go out", async () => {
            channels();
            discord.postPayload
                .mockRejectedValueOnce(Object.assign(new Error("Kanal liegt auf einem anderen Server."), { code: "wrong_guild" }))
                .mockRejectedValueOnce(new Error("Missing Access"));
            const r = await post.postGuildLogs("g1", entry(), [stored({ id: "A" }), stored({ id: "B" }), stored({ id: "C" })]);
            expect(r.posted).toBe(1);
            expect(r.error).toBe("2 Log(s) nicht gepostet: Kanal gehört nicht zu diesem Server.");
            expect(logStore.setButtonMessage).toHaveBeenCalledTimes(1);
            expect(logStore.setButtonMessage).toHaveBeenCalledWith("C", expect.anything());
            // the failed ones keep their mark for the next fetch
            expect(logStore.setPostPending).toHaveBeenCalledTimes(1);
            expect(logStore.setPostPending).toHaveBeenCalledWith("C", false);
        });

        it("nothing to do without a server, an entry or logs", async () => {
            await expect(post.postGuildLogs("", entry(), [log()])).resolves.toEqual({ posted: 0, skipped: 0, error: "" });
            await expect(post.postGuildLogs("g1", null, [log()])).resolves.toEqual({ posted: 0, skipped: 0, error: "" });
            await expect(post.postGuildLogs("g1", entry(), [])).resolves.toEqual({ posted: 0, skipped: 0, error: "" });
            expect(discord.postPayload).not.toHaveBeenCalled();
        });

        it("a broken category map counts as no categories", async () => {
            logChannelsOf.mockReturnValue([{ channelId: "c10", versionId: "tbc" }]);
            discord.getChannelCategoryMap.mockImplementation(() => { throw new Error("no cache"); });
            const r = await post.postGuildLogs("g1", entry({ fallbackChannelId: "999999999999" }), [stored({ raids: [{ contentId: "kara" }] })]);
            expect(r.posted).toBe(1);
            expect(discord.postPayload).toHaveBeenCalledWith("999999999999", expect.anything(), { guildId: "g1" });
        });

        it("the first boss sorts a waiting log into its size channel, a fight-less one keeps waiting", async () => {
            channels();
            const fb = entry({ fallbackChannelId: "999999999999" });
            const now = Date.UTC(2026, 11, 20, 20, 0);
            // started, no boss yet: neither size nor fallback, the mark stays
            stored({ title: "Pulse", raids: [], postedAt: now - 60 * 1000, postPending: true });
            await expect(post.postGuildLogs("g1", fb, [log()], { now })).resolves.toEqual({ posted: 0, skipped: 1, error: "" });
            expect(discord.postPayload).not.toHaveBeenCalled();
            // the first boss was Karazhan: the 10er channel, not the fallback
            stored({ title: "Pulse", raids: [{ contentId: "kara" }], postedAt: now - 60 * 1000, postPending: true });
            await expect(post.postGuildLogs("g1", fb, [log()], { now })).resolves.toMatchObject({ posted: 1 });
            expect(discord.postPayload).toHaveBeenCalledWith("c10", expect.anything(), { guildId: "g1" });
        });

        it("the raid category comes from the log's own channel like the auto link computes it", () => {
            const posted = Date.UTC(2026, 11, 20, 13, 49);
            const events = [
                { id: "a", categoryId: "k10", startTime: (posted + 11 * 60 * 1000) / 1000 },
                { id: "b", categoryId: "k25", startTime: (posted + 41 * 60 * 1000) / 1000 },
            ];
            const l = log({ postedAt: posted, channelId: "chan-25", categoryId: "" });
            // without the channel's category the two raids tie: no category
            expect(post.raidCategoryOf(l, events, {})).toBe("");
            // the log came in a channel of k25: the raid of that category wins, as in autoLinkLogs
            expect(post.raidCategoryOf(l, events, { "chan-25": { categoryId: "k25" } })).toBe("k25");
        });
    });
});
