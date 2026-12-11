// The "Newest raids" sync: which raids and channels, and the life of the one
// message per channel (post on a new raid, delete after 48 h, edit, seed, 10008).
const mockLog = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };
let mockOnline = true;
let mockOverviews = [];
let mockLinks = [];
let mockEvents = [];
let mockChannels = {};
let mockFailFetch = null;
jest.mock("../../../src/logger", () => ({ ...mockLog, child: () => mockLog }));
jest.mock("../../../src/services/discord/discord", () => ({
    isOnline: () => mockOnline,
    fetchTextChannel: jest.fn(async (id) => {
        if (mockFailFetch) throw mockFailFetch;
        if (!mockChannels[id]) mockChannels[id] = mockChannel(id);
        return mockChannels[id];
    }),
}));
jest.mock("../../../src/services/discord/roles/guildRoles", () => ({ links: () => mockLinks }));
jest.mock("../../../src/stores/events/raidOverviewStore", () => ({
    listOverviews: () => mockOverviews,
    isServerOverview: (o) => Boolean(o) && o.scope === "server",
}));
jest.mock("../../../src/stores/events/eventStore", () => ({
    listEvents: (guildId, { where } = {}) => mockEvents.filter((e) => e.guildId === guildId && (!where || where(e))).map((e) => ({ ...e })),
}));
jest.mock("../../../src/stores/settings/settingsStore", () => ({ getConfig: jest.fn(() => ({})) }));
jest.mock("../../../src/services/discord/linkCheck", () => ({
    channelInfo: (gid, cid) => ({ state: "ok", url: `https://discord.com/channels/${gid}/${cid}` }),
    checkChannels: jest.fn(async () => {}),
}));

/** A text channel whose messages the test can read back. */
function mockChannel(id) {
    let next = 0;
    const channel = {
        id,
        sent: [],
        deleted: [],
        edited: [],
        messages: new Map(),
        send: jest.fn(async (payload) => {
            next += 1;
            const msgId = `${id}-m${next}`;
            channel.sent.push({ id: msgId, payload });
            channel.messages.set(msgId, payload);
            return { id: msgId };
        }),
    };
    channel.messages.fetch = jest.fn(async (msgId) => {
        if (!channel.messages.has(msgId)) throw Object.assign(new Error("Unknown Message"), { code: 10008 });
        return {
            id: msgId,
            delete: async () => {
                channel.messages.delete(msgId);
                channel.deleted.push(msgId);
            },
            edit: async (payload) => {
                channel.messages.set(msgId, payload);
                channel.edited.push({ id: msgId, payload });
            },
        };
    });
    return channel;
}

const fs = require("fs");
const { tempStoreFile } = require("../../helpers/tempStore");
const store = require("../../../src/stores/discord/newestRaidsStore");
const { getConfig } = require("../../../src/stores/settings/settingsStore");
const newestRaids = require("../../../src/services/talk/newestRaids");

const { runSync, targetsOf, freshRaids } = newestRaids._internal;
const FILE = tempStoreFile("newest-raids.json");
const PUG = "111111111111111111";
const MAIN = "222222222222222222";
const OTHER = "333333333333333333";
const CAT = "444444444444444444";
const CAT2 = "555555555555555555";
const OV_CHANNEL = "600000000000000001";
const SERVER_CHANNEL = "600000000000000002";
const LINK_CHANNEL = "600000000000000003";
const HOUR = 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 11, 12, 0);

const config = {
    discordServers: { servers: [{ guildId: PUG, pug: true }, { guildId: MAIN }, { guildId: OTHER }] },
};
let seq = 0;
function raid(over = {}) {
    seq += 1;
    return {
        id: `ev${seq}`, guildId: PUG, categoryId: CAT, channelId: `70000000000000000${seq}`, channelName: `raid-${seq}`,
        title: `Raid ${seq}`, versionId: "tbc", status: "active",
        createdAt: NOW + HOUR, startTime: Math.floor((NOW + 72 * HOUR) / 1000) + seq, ...over,
    };
}
const run = (at) => runSync({ now: at, config });
const textOf = (payload) => payload.components[0].components.map((c) => c.content).join("\n");
const channel = (id) => mockChannels[id];

describe("services/talk/newestRaids", () => {
    beforeAll(() => store.useFile(FILE));
    afterAll(() => store.useFile(null));
    beforeEach(() => {
        try {
            fs.unlinkSync(FILE);
        } catch { /* not there yet */ }
        jest.clearAllMocks();
        mockOnline = true;
        mockOverviews = [{ guildId: PUG, channelId: OV_CHANNEL, messageId: "ov", categoryId: CAT }];
        mockLinks = [];
        mockEvents = [];
        mockChannels = {};
        mockFailFetch = null;
        seq = 0;
    });

    describe("which raids", () => {
        it("takes own fresh, coming, shown raids of the PuG server only", () => {
            const fresh = raid();
            mockEvents = [
                fresh,
                raid({ guildId: MAIN }),
                raid({ createdAt: NOW - 73 * HOUR }),
                raid({ status: "cancelled" }),
                raid({ startTime: Math.floor(NOW / 1000) - 60 }),
                raid({ raidGroupId: "ev1" }),
                raid({ versionId: "forever" }),
            ];
            const hidden = { ...config, hideOtherVersions: true, mainVersion: "tbc" };
            expect(freshRaids(hidden, NOW + 2 * HOUR).map((e) => e.id)).toEqual([fresh.id]);
            // without hiding, the other version counts too
            expect(freshRaids(config, NOW + 2 * HOUR).map((e) => e.id)).toEqual([fresh.id, "ev7"]);
        });

        it("finds nothing without a PuG server", () => {
            const plain = { discordServers: { servers: [{ guildId: PUG }] } };
            mockEvents = [raid()];
            expect(freshRaids(plain, NOW)).toEqual([]);
            expect(targetsOf(plain).size).toBe(0);
        });
    });

    describe("which channels", () => {
        it("knows category overviews, server overviews and links from the PuG server", () => {
            mockOverviews = [
                { guildId: PUG, channelId: OV_CHANNEL, categoryId: CAT },
                { guildId: PUG, channelId: SERVER_CHANNEL, scope: "server" },
                { guildId: MAIN, channelId: "600000000000000009", categoryId: CAT },
            ];
            mockLinks = [
                { from: PUG, to: MAIN, channelId: LINK_CHANNEL, lang: "en", versions: ["forever"] },
                { from: MAIN, to: PUG, channelId: "600000000000000008" },
            ];
            const cfg = { ...config, categoryServerOverview: { [CAT2]: false } };
            const targets = targetsOf(cfg);
            expect([...targets.keys()]).toEqual([OV_CHANNEL, SERVER_CHANNEL, LINK_CHANNEL]);
            expect(targets.get(LINK_CHANNEL)).toMatchObject({ guildId: MAIN, lang: "en" });
            const accepts = (id, e) => targets.get(id).accepts.some((fn) => fn(e));
            expect(accepts(OV_CHANNEL, raid())).toBe(true);
            expect(accepts(OV_CHANNEL, raid({ categoryId: CAT2 }))).toBe(false);
            expect(accepts(SERVER_CHANNEL, raid({ categoryId: CAT2 }))).toBe(false);
            expect(accepts(SERVER_CHANNEL, raid())).toBe(true);
            expect(accepts(SERVER_CHANNEL, raid({ categoryId: "" }))).toBe(false);
            expect(accepts(LINK_CHANNEL, raid())).toBe(false);
            expect(accepts(LINK_CHANNEL, raid({ versionId: "forever" }))).toBe(true);
        });

        it("speaks the server's language on a link without one", () => {
            mockOverviews = [];
            mockLinks = [{ from: PUG, to: MAIN, channelId: LINK_CHANNEL }];
            const cfg = { ...config, serverSettings: { [MAIN]: { botLanguage: "en" } } };
            expect(targetsOf(cfg).get(LINK_CHANNEL).lang).toBe("en");
        });
    });

    describe("the message per channel", () => {
        it("does nothing while the bot is offline", async () => {
            mockOnline = false;
            mockEvents = [raid()];
            expect(await run(NOW + 2 * HOUR)).toEqual({ status: "offline", results: [] });
            expect(store.listChannels()).toEqual([]);
        });

        it("posts nothing for raids that existed before the channel became a target (first run after the deploy)", async () => {
            mockEvents = [raid({ createdAt: NOW - HOUR })];
            const result = await run(NOW);
            expect(result.results).toEqual([expect.objectContaining({ channelId: OV_CHANNEL, status: "idle" })]);
            expect(channel(OV_CHANNEL)).toBeUndefined();
            expect(store.getChannel(OV_CHANNEL)).toMatchObject({ since: NOW, messageId: "" });
        });

        it("posts on a new raid, listing the older fresh ones too, and does not post it again", async () => {
            const older = raid({ createdAt: NOW - HOUR, title: "Gruul" });
            mockEvents = [older];
            await run(NOW);
            const fresh = raid({ title: "Karazhan" });
            mockEvents = [older, fresh];
            const result = await run(NOW + 2 * HOUR);
            expect(result.results[0]).toMatchObject({ status: "posted" });
            const sent = channel(OV_CHANNEL).sent;
            expect(sent).toHaveLength(1);
            expect(textOf(sent[0].payload)).toMatch(/Neueste Raids[\s\S]*Gruul[\s\S]*Karazhan/);
            expect(sent[0].payload.allowedMentions).toEqual({ parse: [] });
            expect(require("../../../src/services/discord/linkCheck").checkChannels).toHaveBeenCalledWith([
                { guildId: PUG, channelId: older.channelId }, { guildId: PUG, channelId: fresh.channelId },
            ]);
            expect(store.getChannel(OV_CHANNEL)).toMatchObject({
                messageId: sent[0].id, postedAt: NOW + 2 * HOUR, eventIds: [older.id, fresh.id],
            });

            const again = await run(NOW + 3 * HOUR);
            expect(again.results[0]).toMatchObject({ status: "unchanged" });
            expect(channel(OV_CHANNEL).sent).toHaveLength(1);
        });

        it("deletes the old message and posts a new one when another raid comes", async () => {
            await run(NOW);
            const first = raid();
            mockEvents = [first];
            await run(NOW + 2 * HOUR);
            const second = raid({ createdAt: NOW + 3 * HOUR });
            mockEvents = [first, second];
            await run(NOW + 4 * HOUR);
            const ch = channel(OV_CHANNEL);
            expect(ch.sent).toHaveLength(2);
            expect(ch.deleted).toEqual([ch.sent[0].id]);
            expect([...ch.messages.keys()]).toEqual([ch.sent[1].id]);
            expect(textOf(ch.sent[1].payload)).toContain(second.title);
        });

        it("deletes the message after 48 hours, without a successor, and never reposts its raids", async () => {
            await run(NOW);
            mockEvents = [raid({ startTime: Math.floor((NOW + 100 * HOUR) / 1000) })];
            await run(NOW + 2 * HOUR);
            const result = await run(NOW + 50 * HOUR);
            expect(result.results[0]).toMatchObject({ status: "expired" });
            const ch = channel(OV_CHANNEL);
            expect(ch.messages.size).toBe(0);
            expect(store.getChannel(OV_CHANNEL)).toMatchObject({ messageId: "", eventIds: [] });
            await run(NOW + 51 * HOUR);
            expect(ch.sent).toHaveLength(1);
        });

        it("edits the message in place when a raid changes and deletes it when nothing is left", async () => {
            await run(NOW);
            const ev = raid({ title: "Kara" });
            mockEvents = [ev];
            await run(NOW + 2 * HOUR);
            mockEvents = [{ ...ev, title: "Kara Freitag" }];
            const edited = await run(NOW + 3 * HOUR);
            expect(edited.results[0]).toMatchObject({ status: "edited" });
            const ch = channel(OV_CHANNEL);
            expect(ch.sent).toHaveLength(1);
            expect(textOf(ch.edited[0].payload)).toContain("Kara Freitag");

            mockEvents = [{ ...ev, status: "cancelled" }];
            const emptied = await run(NOW + 4 * HOUR);
            expect(emptied.results[0]).toMatchObject({ status: "emptied" });
            expect(ch.messages.size).toBe(0);
            // the cancelled raid back again is no new raid
            mockEvents = [ev];
            await run(NOW + 5 * HOUR);
            expect(ch.sent).toHaveLength(1);
        });

        it("posts one message in a channel several targets share, with the union of their raids", async () => {
            mockOverviews = [
                { guildId: PUG, channelId: OV_CHANNEL, categoryId: CAT },
                { guildId: PUG, channelId: OV_CHANNEL, categoryId: CAT2 },
            ];
            await run(NOW);
            mockEvents = [raid({ title: "Aus Kat 1" }), raid({ categoryId: CAT2, title: "Aus Kat 2" })];
            await run(NOW + 2 * HOUR);
            const sent = channel(OV_CHANNEL).sent;
            expect(sent).toHaveLength(1);
            expect(textOf(sent[0].payload)).toMatch(/Aus Kat 1[\s\S]*Aus Kat 2/);
        });

        it("posts on a linked server only the versions of the link, in its language", async () => {
            mockOverviews = [];
            mockLinks = [{ from: PUG, to: MAIN, channelId: LINK_CHANNEL, lang: "en", versions: ["forever"] }];
            await run(NOW);
            mockEvents = [raid({ title: "TBC Raid" })];
            await run(NOW + 2 * HOUR);
            expect(channel(LINK_CHANNEL)).toBeUndefined();
            mockEvents.push(raid({ versionId: "forever", title: "Forever Raid", createdAt: NOW + 3 * HOUR }));
            await run(NOW + 4 * HOUR);
            const text = textOf(channel(LINK_CHANNEL).sent[0].payload);
            expect(text).toContain("Newest raids");
            expect(text).toContain("Forever Raid");
            expect(text).not.toContain("TBC Raid");
            expect(store.getChannel(LINK_CHANNEL).guildId).toBe(MAIN);
        });

        it("posts nothing anywhere without a PuG server", async () => {
            const plain = { discordServers: { servers: [{ guildId: PUG }] } };
            mockEvents = [raid()];
            const result = await runSync({ now: NOW + 2 * HOUR, config: plain });
            expect(result).toEqual({ status: "done", results: [] });
            expect(mockChannels).toEqual({});
        });

        it("deletes the message and forgets the channel once it is no target any more", async () => {
            await run(NOW);
            mockEvents = [raid()];
            await run(NOW + 2 * HOUR);
            mockOverviews = [];
            const result = await run(NOW + 3 * HOUR);
            expect(result.results).toEqual([{ channelId: OV_CHANNEL, status: "dropped" }]);
            expect(channel(OV_CHANNEL).messages.size).toBe(0);
            expect(store.getChannel(OV_CHANNEL)).toBeNull();
        });

        it("forgets a channel that is gone along with its target", async () => {
            store.setChannel(OV_CHANNEL, { guildId: PUG, messageId: "m1", since: NOW });
            mockOverviews = [];
            mockFailFetch = Object.assign(new Error("Unknown Channel"), { code: 10003 });
            await run(NOW);
            expect(store.getChannel(OV_CHANNEL)).toBeNull();
        });

        it("keeps the record of a dropped target whose message could not be deleted, logging once", async () => {
            store.setChannel(OV_CHANNEL, { guildId: PUG, messageId: "m1", since: NOW });
            mockOverviews = [];
            mockFailFetch = new Error("Missing Access");
            await run(NOW);
            await run(NOW + HOUR);
            expect(store.getChannel(OV_CHANNEL)).toMatchObject({ error: "Missing Access" });
            expect(mockLog.warn).toHaveBeenCalledTimes(1);
        });

        it("forgets a message deleted by hand (10008) and does not post its raids again", async () => {
            await run(NOW);
            const ev = raid({ title: "Kara" });
            mockEvents = [ev];
            await run(NOW + 2 * HOUR);
            const ch = channel(OV_CHANNEL);
            ch.messages.clear();
            mockEvents = [{ ...ev, title: "Kara neu" }];
            const result = await run(NOW + 3 * HOUR);
            expect(result.results[0]).toMatchObject({ status: "forgotten" });
            expect(store.getChannel(OV_CHANNEL).messageId).toBe("");
            await run(NOW + 4 * HOUR);
            expect(ch.sent).toHaveLength(1);
        });

        it("posts the new message although the old one is already gone (10008)", async () => {
            await run(NOW);
            mockEvents = [raid()];
            await run(NOW + 2 * HOUR);
            channel(OV_CHANNEL).messages.clear();
            mockEvents.push(raid({ createdAt: NOW + 3 * HOUR }));
            const result = await run(NOW + 4 * HOUR);
            expect(result.results[0]).toMatchObject({ status: "posted" });
            expect(channel(OV_CHANNEL).sent).toHaveLength(2);
        });

        it("remembers another failure, logs it once and tries again on the next run", async () => {
            await run(NOW);
            mockEvents = [raid()];
            mockFailFetch = new Error("Missing Permissions");
            const first = await run(NOW + 2 * HOUR);
            await run(NOW + 3 * HOUR);
            expect(first.results[0]).toMatchObject({ status: "error", error: "Missing Permissions" });
            expect(mockLog.warn).toHaveBeenCalledTimes(1);
            expect(store.getChannel(OV_CHANNEL)).toMatchObject({ error: "Missing Permissions", messageId: "" });
            mockFailFetch = null;
            const healed = await run(NOW + 4 * HOUR);
            expect(healed.results[0]).toMatchObject({ status: "posted" });
            expect(store.getChannel(OV_CHANNEL).error).toBe("");
        });

        it("drops announced raids older than 72 hours from the record", async () => {
            store.setChannel(OV_CHANNEL, { guildId: PUG, since: NOW, announced: { old: NOW - 80 * HOUR, kept: NOW - HOUR } });
            await run(NOW);
            expect(store.getChannel(OV_CHANNEL).announced).toEqual({ kept: NOW - HOUR });
        });
    });

    describe("runs", () => {
        afterEach(() => {
            newestRaids.stopNewestRaids();
            jest.useRealTimers();
        });

        it("runs one sync at a time and reads the stored config", async () => {
            getConfig.mockReturnValue(config);
            const [a, b] = await Promise.all([newestRaids.syncNewestRaids({ now: NOW }), newestRaids.syncNewestRaids({ now: NOW })]);
            expect(a.status).toBe("done");
            expect(b.status).toBe("done");
            expect(getConfig).toHaveBeenCalled();
        });

        it("collapses a burst of nudges into one run after the pause", async () => {
            jest.useFakeTimers();
            mockOnline = false;
            const discord = require("../../../src/services/discord/discord");
            const spy = jest.spyOn(store, "listChannels");
            newestRaids.scheduleNewestRaids();
            newestRaids.scheduleNewestRaids();
            jest.advanceTimersByTime(newestRaids.DEBOUNCE_MS - 1);
            expect(discord.fetchTextChannel).not.toHaveBeenCalled();
            mockOnline = true;
            mockEvents = [];
            const before = spy.mock.calls.length;
            await jest.advanceTimersByTimeAsync(1);
            expect(spy.mock.calls.length - before).toBe(1);
            spy.mockRestore();
        });

        it("sweeps on its interval, starts only once and stops", async () => {
            jest.useFakeTimers();
            const spy = jest.spyOn(store, "listChannels");
            const stop = newestRaids.startNewestRaids({ intervalMs: 1000, firstDelayMs: 10 });
            expect(newestRaids.startNewestRaids()).toBe(stop);
            await jest.advanceTimersByTimeAsync(10);
            expect(spy).toHaveBeenCalledTimes(1);
            await jest.advanceTimersByTimeAsync(1000);
            expect(spy).toHaveBeenCalledTimes(2);
            newestRaids.stopNewestRaids();
            newestRaids.stopNewestRaids();
            await jest.advanceTimersByTimeAsync(5000);
            expect(spy).toHaveBeenCalledTimes(2);
            spy.mockRestore();
        });
    });
});
