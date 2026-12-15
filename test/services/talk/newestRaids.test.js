// The "Newest raids" sync: which raids and channels, and the life of the one
// message per channel (post on a new raid, delete after 48 h, edit, seed, 10008).
const mockLog = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };
let mockOnline = true;
let mockOverviews = [];
let mockLinks = [];
let mockEvents = [];
let mockChannels = {};
let mockFailFetch = null;
let mockGuildOf = {};
let mockDefaultGuild = "";
let mockCategoryMap = {};
let mockSignups = {};
let mockSetups = {};
let mockCovers = {};
let mockNames = {};
let mockRenderFail = false;
const mockSignupListeners = [];
jest.mock("../../../src/logger", () => ({ ...mockLog, child: () => mockLog }));
jest.mock("../../../src/services/discord/discord", () => ({
    isOnline: () => mockOnline,
    fetchTextChannel: jest.fn(async (id) => {
        if (mockFailFetch) throw mockFailFetch;
        if (!mockChannels[id]) mockChannels[id] = mockChannel(id, mockGuildOf[id] || mockDefaultGuild);
        return mockChannels[id];
    }),
    getChannelCategoryMap: jest.fn((gid) => mockCategoryMap[gid] || {}),
    resolveUserNames: jest.fn(async (gid, ids) => Object.fromEntries(ids.filter((id) => mockNames[id]).map((id) => [id, mockNames[id]]))),
}));
jest.mock("../../../src/stores/events/signupStore", () => ({
    onSignupsChanged: jest.fn((fn) => {
        mockSignupListeners.push(fn);
        return () => mockSignupListeners.splice(mockSignupListeners.indexOf(fn), 1);
    }),
}));
jest.mock("../../../src/services/events/eventSources", () => ({ ownSignUps: (id) => mockSignups[id] || [] }));
jest.mock("../../../src/services/setup/setupCore", () => ({ approvedSetupOf: (e) => mockSetups[e.id] || null }));
jest.mock("../../../src/services/events/overview/raidOverviewPanel", () => ({
    ...jest.requireActual("../../../src/services/events/overview/raidOverviewPanel"),
    raidPicture: (e) => e.picture || "",
}));
jest.mock("../../../src/services/discord/discordEventCover", () => ({ loadCover: jest.fn(async (url) => mockCovers[url] || null) }));
jest.mock("../../../src/services/discord/discordImage", () => {
    const actual = jest.requireActual("../../../src/services/discord/discordImage");
    return {
        ...actual,
        withImages: jest.fn((payload, opts) => {
            if (mockRenderFail && payload.images && payload.images.length) throw new Error("resvg kaputt");
            return actual.withImages(payload, opts);
        }),
    };
});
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
    webLink: (path) => (path ? `https://pulse.example${path}` : ""),
}));

/** A text channel whose messages the test can read back. */
function mockChannel(id, guildId) {
    let next = 0;
    const channel = {
        id,
        guildId,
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

// The drawn card is off here (text form); "the drawn card" switches it on.
const config = {
    discordVisuals: { overviewWeekStrip: false },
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
        mockGuildOf = { [LINK_CHANNEL]: MAIN };
        mockDefaultGuild = PUG;
        mockCategoryMap = {};
        mockSignups = {};
        mockSetups = {};
        mockCovers = {};
        mockNames = {};
        mockRenderFail = false;
        mockSignupListeners.length = 0;
        newestRaids._internal.clearCoverMemo();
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

    describe("safety", () => {
        it("sends nothing into a channel that lies on another server (Falle #22) and logs it once", async () => {
            mockOverviews = [];
            mockLinks = [{ from: PUG, to: MAIN, channelId: LINK_CHANNEL }];
            mockGuildOf[LINK_CHANNEL] = OTHER;
            await run(NOW);
            mockEvents = [raid()];
            const first = await run(NOW + 2 * HOUR);
            await run(NOW + 3 * HOUR);
            expect(first.results[0]).toMatchObject({ status: "error", error: "wrong_guild" });
            expect(channel(LINK_CHANNEL).send).not.toHaveBeenCalled();
            expect(store.getChannel(LINK_CHANNEL)).toMatchObject({ error: "wrong_guild", messageId: "" });
            expect(mockLog.warn).toHaveBeenCalledTimes(1);
        });

        it("deletes nothing in a channel on another server when its target is gone, and keeps the record", async () => {
            store.setChannel(OV_CHANNEL, { guildId: PUG, messageId: "m1", since: NOW });
            mockOverviews = [];
            mockGuildOf[OV_CHANNEL] = OTHER;
            const result = await run(NOW);
            expect(result.results).toEqual([{ channelId: OV_CHANNEL, status: "error", error: "wrong_guild" }]);
            expect(channel(OV_CHANNEL).messages.fetch).not.toHaveBeenCalled();
            expect(store.getChannel(OV_CHANNEL)).toMatchObject({ messageId: "m1", error: "wrong_guild" });
        });

        it("keeps the record of a dropped target on an unclear failure (no text channel), forgets it on 404", async () => {
            store.setChannel(OV_CHANNEL, { guildId: PUG, messageId: "m1", since: NOW });
            mockOverviews = [];
            mockFailFetch = Object.assign(new Error("Kanal nicht gefunden oder kein Textkanal."), { code: "channel_not_found" });
            await run(NOW);
            expect(store.getChannel(OV_CHANNEL)).toMatchObject({ messageId: "m1" });
            mockFailFetch = Object.assign(new Error("Not Found"), { status: 404 });
            await run(NOW + HOUR);
            expect(store.getChannel(OV_CHANNEL)).toBeNull();
        });

        it("keeps the old message when sending the new one fails, and tries again on the next run", async () => {
            await run(NOW);
            const first = raid();
            mockEvents = [first];
            await run(NOW + 2 * HOUR);
            const ch = channel(OV_CHANNEL);
            const oldId = ch.sent[0].id;
            const before = store.getChannel(OV_CHANNEL);
            mockEvents = [first, raid({ createdAt: NOW + 3 * HOUR })];
            ch.send.mockRejectedValueOnce(new Error("Missing Permissions"));
            const failed = await run(NOW + 4 * HOUR);
            expect(failed.results[0]).toMatchObject({ status: "error", error: "Missing Permissions" });
            expect([...ch.messages.keys()]).toEqual([oldId]);
            expect(store.getChannel(OV_CHANNEL)).toEqual({ ...before, error: "Missing Permissions" });

            const retried = await run(NOW + 5 * HOUR);
            expect(retried.results[0]).toMatchObject({ status: "posted" });
            expect([...ch.messages.keys()]).toEqual([ch.sent[1].id]);
            expect(ch.deleted).toEqual([oldId]);
        });

        it("remembers the new message although deleting the old one fails", async () => {
            await run(NOW);
            const first = raid();
            mockEvents = [first];
            await run(NOW + 2 * HOUR);
            const ch = channel(OV_CHANNEL);
            const fetchOld = ch.messages.fetch;
            ch.messages.fetch = jest.fn(async () => {
                throw new Error("Missing Access");
            });
            mockEvents = [first, raid({ createdAt: NOW + 3 * HOUR })];
            const result = await run(NOW + 4 * HOUR);
            ch.messages.fetch = fetchOld;
            expect(result.results[0]).toMatchObject({ status: "posted", messageId: ch.sent[1].id });
            expect(store.getChannel(OV_CHANNEL)).toMatchObject({ messageId: ch.sent[1].id, postedAt: NOW + 4 * HOUR, error: "" });
            expect(mockLog.warn).toHaveBeenCalledTimes(1);
        });

        it("writes the record only when something changed", async () => {
            await run(NOW);
            mockEvents = [raid()];
            await run(NOW + 2 * HOUR);
            const spy = jest.spyOn(store, "setChannel");
            const unchanged = await run(NOW + 3 * HOUR);
            mockEvents = [];
            await run(NOW + 4 * HOUR); // emptied: written
            const writes = spy.mock.calls.length;
            const idle = await run(NOW + 5 * HOUR);
            expect(unchanged.results[0].status).toBe("unchanged");
            expect(idle.results[0].status).toBe("idle");
            expect(writes).toBe(1);
            expect(spy.mock.calls.length).toBe(writes);
            spy.mockRestore();
        });

        it("groups a raid by the live category of its channel, like the raid overviews", async () => {
            mockOverviews = [
                { guildId: PUG, channelId: OV_CHANNEL, categoryId: CAT },
                { guildId: PUG, channelId: SERVER_CHANNEL, scope: "server" },
            ];
            const cfg = { ...config, categoryServerOverview: { [CAT2]: false } };
            const moved = raid({ title: "Verschoben" });
            mockCategoryMap = { [PUG]: { [moved.channelId]: { categoryId: CAT2 } } };
            mockEvents = [moved];
            expect(freshRaids(cfg, NOW)[0].categoryId).toBe(CAT2);
            await runSync({ now: NOW, config: cfg });
            mockEvents = [moved, raid({ createdAt: NOW + 2 * HOUR, title: "Bleibt" })];
            await runSync({ now: NOW + 3 * HOUR, config: cfg });
            expect(textOf(channel(OV_CHANNEL).sent[0].payload)).not.toContain("Verschoben");
            expect(textOf(channel(SERVER_CHANNEL).sent[0].payload)).not.toContain("Verschoben");
        });
    });

    describe("the drawn card", () => {
        const cardConfig = { ...config, discordVisuals: {} };
        const runCard = (at) => runSync({ now: at, config: cardConfig });
        const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
        const gallery = (payload) => payload.components[0].components.find((c) => c.type === 12);
        const signedUp = (n) => Array.from({ length: n }, (_, i) => ({ userId: `9000000000000000${10 + i}`, character: `Char${i}` }));

        it("posts the card as a picture with the raids as alt text and the channel links below", async () => {
            await runCard(NOW);
            const ev = raid({ title: "Karazhan", size: 10, picture: "https://img.example/kara.jpg", leaderId: "900000000000000010" });
            mockSignups[ev.id] = signedUp(4);
            mockCovers["https://img.example/kara.jpg"] = "data:image/jpeg;base64,AAAA";
            mockEvents = [ev];
            await runCard(NOW + 2 * HOUR);
            const { payload } = channel(OV_CHANNEL).sent[0];
            expect(payload.files).toHaveLength(1);
            expect(payload.files[0].name).toBe("newest-raids.png");
            expect(payload.files[0].attachment.subarray(0, 4)).toEqual(PNG);
            expect(payload.attachments).toEqual([]);
            expect(payload.images).toBeUndefined();
            const item = gallery(payload).items[0];
            expect(item.media.url).toBe("attachment://newest-raids.png");
            expect(item.description).toContain("Karazhan");
            expect(item.description).toContain("Char0");
            expect(item.description).toContain("4 / 10");
            expect(textOf(payload)).toContain(`https://discord.com/channels/${PUG}/${ev.channelId}`);
        });

        it("redraws on a signup and edits the message with the new picture, without reposting", async () => {
            await runCard(NOW);
            const ev = raid({ size: 10 });
            mockSignups[ev.id] = signedUp(2);
            mockEvents = [ev];
            await runCard(NOW + 2 * HOUR);
            const ch = channel(OV_CHANNEL);
            const before = ch.sent[0].payload.files[0].attachment;
            mockSignups[ev.id] = signedUp(7);
            const result = await runCard(NOW + 3 * HOUR);
            expect(result.results[0]).toMatchObject({ status: "edited" });
            expect(ch.sent).toHaveLength(1);
            expect(ch.deleted).toEqual([]);
            const edit = ch.edited[0].payload;
            expect(edit.attachments).toEqual([]);
            expect(edit.files[0].name).toBe("newest-raids.png");
            expect(edit.files[0].attachment.equals(before)).toBe(false);
            expect(gallery(edit).items[0].description).toContain("7 / 10");
            // nothing changed: no edit
            expect((await runCard(NOW + 4 * HOUR)).results[0]).toMatchObject({ status: "unchanged" });
        });

        it("shows the three raids added last, nothing about the older ones; a new raid joins them and reposts", async () => {
            await runCard(NOW);
            const startAt = (h) => Math.floor((NOW + h * HOUR) / 1000);
            // Raid0 added first, Raid3 last; the start order is the other way round for Raid0
            const raids = [40, 10, 20, 30].map((h, i) => raid({ title: `Raid${i}`, startTime: startAt(h), createdAt: NOW + HOUR + i * 60000 }));
            mockEvents = raids;
            await runCard(NOW + 2 * HOUR);
            const ch = channel(OV_CHANNEL);
            const first = ch.sent[0].payload;
            const alt = gallery(first).items[0].description;
            expect(alt).not.toContain("Raid0");
            expect(alt.indexOf("Raid1")).toBeLessThan(alt.indexOf("Raid3"));
            expect(textOf(first)).not.toMatch(/weitere|Web/);
            expect(textOf(first)).not.toContain(raids[0].channelId);
            expect(store.getChannel(OV_CHANNEL).shownIds).toEqual([raids[1].id, raids[2].id, raids[3].id]);
            mockEvents = [...raids, raid({ title: "Spaet", startTime: startAt(60), createdAt: NOW + 3 * HOUR })];
            const result = await runCard(NOW + 4 * HOUR);
            expect(result.results[0]).toMatchObject({ status: "posted" });
            expect(ch.deleted).toEqual([ch.sent[0].id]);
            const next = gallery(ch.sent[1].payload).items[0].description;
            expect(next).toContain("Spaet");
            expect(next).not.toContain("Raid1");
        });

        it("falls back to the text form when the picture cannot be drawn, warning once", async () => {
            await runCard(NOW);
            mockRenderFail = true;
            mockEvents = [raid({ title: "Gruul" })];
            await runCard(NOW + 2 * HOUR);
            const { payload } = channel(OV_CHANNEL).sent[0];
            expect(payload.files).toEqual([]);
            expect(gallery(payload)).toBeUndefined();
            expect(textOf(payload)).toContain("Gruul");
            // no fingerprint kept: the next run tries the picture again
            expect(store.getChannel(OV_CHANNEL).hash).toBe("");
            mockEvents.push(raid({ createdAt: NOW + 3 * HOUR }));
            await runCard(NOW + 4 * HOUR);
            expect(mockLog.warn).toHaveBeenCalledTimes(1);
            const ch = channel(OV_CHANNEL);
            const failedPosts = ch.sent.length;
            mockRenderFail = false;
            const retry = await runCard(NOW + 5 * HOUR);
            expect(retry.results[0]).toMatchObject({ status: "edited" });
            expect(ch.sent).toHaveLength(failedPosts);
            expect(ch.edited[ch.edited.length - 1].payload.files[0].name).toBe("newest-raids.png");
            expect(store.getChannel(OV_CHANNEL).hash).not.toBe("");
            expect((await runCard(NOW + 6 * HOUR)).results[0]).toMatchObject({ status: "unchanged" });
            // a success clears the warning: a later failure warns again
            mockRenderFail = true;
            mockEvents.push(raid({ title: "Magtheridon", createdAt: NOW + 7 * HOUR }));
            await runCard(NOW + 8 * HOUR);
            expect(mockLog.warn).toHaveBeenCalledTimes(2);
        });

        it("draws a raid without a loaded picture and does not fetch that picture again within the hour", async () => {
            const { loadCover } = require("../../../src/services/discord/discordEventCover");
            await runCard(NOW);
            const ev = raid({ picture: "https://img.example/broken.jpg" });
            mockEvents = [ev];
            await runCard(NOW + 2 * HOUR);
            await runCard(NOW + 2 * HOUR + 1000);
            expect(loadCover).toHaveBeenCalledTimes(1);
            expect(channel(OV_CHANNEL).sent[0].payload.files).toHaveLength(1);
            await runCard(NOW + 4 * HOUR);
            expect(loadCover).toHaveBeenCalledTimes(2);
        });

        it("names a lead who did not sign up through Discord, never as a mention", async () => {
            const discord = require("../../../src/services/discord/discord");
            mockNames["900000000000000077"] = "Hraker";
            const ev = raid({ leaderId: "900000000000000077" });
            const card = await newestRaids._internal.cardFor({ guildId: PUG, channelId: OV_CHANNEL }, [{ ...ev, signUps: [] }], cardConfig, NOW);
            expect(card.leaders[ev.id]).toBe("Hraker");
            expect(discord.resolveUserNames).toHaveBeenCalledWith(PUG, ["900000000000000077"], expect.any(Object));
            expect(await newestRaids._internal.cardFor({ guildId: PUG }, [ev], config, NOW)).toBeNull();
        });

        it("keeps the text form while the drawn overviews are switched off for the server", async () => {
            const off = { ...config, discordVisuals: {}, serverSettings: { [PUG]: { discordVisuals: { overviewWeekStrip: false } } } };
            await runSync({ now: NOW, config: off });
            mockEvents = [raid({ title: "Nur Text" })];
            await runSync({ now: NOW + 2 * HOUR, config: off });
            const { payload } = channel(OV_CHANNEL).sent[0];
            expect(payload.files).toEqual([]);
            expect(textOf(payload)).toContain("Nur Text");
        });

        it("nudges a run on a signup change only for a raid a message shows", async () => {
            jest.useFakeTimers();
            const ev = raid();
            store.setChannel(OV_CHANNEL, { guildId: PUG, since: NOW, messageId: "m1", eventIds: [ev.id] });
            newestRaids.startNewestRaids({ intervalMs: 60 * 60 * 1000, firstDelayMs: 60 * 60 * 1000 });
            const spy = jest.spyOn(store, "listChannels");
            expect(mockSignupListeners).toHaveLength(1);
            mockSignupListeners[0]("other-event");
            await jest.advanceTimersByTimeAsync(newestRaids.DEBOUNCE_MS);
            const afterOther = spy.mock.calls.length;
            mockSignupListeners[0](ev.id);
            await jest.advanceTimersByTimeAsync(newestRaids.DEBOUNCE_MS);
            expect(spy.mock.calls.length).toBeGreaterThan(afterOther + 1);
            newestRaids.stopNewestRaids();
            expect(mockSignupListeners).toHaveLength(0);
            spy.mockRestore();
            jest.useRealTimers();
        });

        it("nudges only for the three raids in the picture, not for an older fresh one left out", async () => {
            jest.useFakeTimers();
            const shown = ["e1", "e2", "e3"];
            store.setChannel(OV_CHANNEL, { guildId: PUG, since: NOW, messageId: "m1", eventIds: [...shown, "e4"], shownIds: shown });
            newestRaids.startNewestRaids({ intervalMs: 60 * 60 * 1000, firstDelayMs: 60 * 60 * 1000 });
            const spy = jest.spyOn(store, "listChannels");
            mockSignupListeners[0]("e4");
            await jest.advanceTimersByTimeAsync(newestRaids.DEBOUNCE_MS);
            const afterHidden = spy.mock.calls.length;
            // only the lookup itself, no run
            expect(afterHidden).toBe(1);
            expect(newestRaids._internal.isShown("e4")).toBe(false);
            expect(newestRaids._internal.isShown("e3")).toBe(true);
            const beforeShown = spy.mock.calls.length;
            mockSignupListeners[0]("e2");
            await jest.advanceTimersByTimeAsync(newestRaids.DEBOUNCE_MS);
            expect(spy.mock.calls.length).toBeGreaterThan(beforeShown + 1);
            newestRaids.stopNewestRaids();
            expect(mockSignupListeners).toHaveLength(0);
            spy.mockRestore();
            jest.useRealTimers();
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

        it("sends once when two runs start at the same time", async () => {
            getConfig.mockReturnValue(config);
            store.setChannel(OV_CHANNEL, { guildId: PUG, since: NOW });
            mockEvents = [raid()];
            await Promise.all([
                newestRaids.syncNewestRaids({ now: NOW + 2 * HOUR }),
                newestRaids.syncNewestRaids({ now: NOW + 2 * HOUR }),
            ]);
            expect(channel(OV_CHANNEL).send).toHaveBeenCalledTimes(1);
        });

        it("counts the raid behind a nudge in a channel seen for the first time", async () => {
            jest.useFakeTimers();
            getConfig.mockReturnValue(config);
            const ev = raid({ createdAt: Date.now() - 1000, startTime: Math.floor(Date.now() / 1000) + 72 * 3600 });
            mockEvents = [ev];
            newestRaids.scheduleNewestRaids({ since: ev.createdAt });
            await jest.advanceTimersByTimeAsync(newestRaids.DEBOUNCE_MS);
            expect(store.getChannel(OV_CHANNEL)).toMatchObject({ since: ev.createdAt });
            expect(channel(OV_CHANNEL).send).toHaveBeenCalledTimes(1);
        });

        it("counts raids created after the job started, but not older ones, on the first sweep", async () => {
            jest.useFakeTimers();
            getConfig.mockReturnValue(config);
            const started = Date.now();
            const older = raid({ createdAt: started - 1000, startTime: Math.floor(started / 1000) + 72 * 3600, title: "Davor" });
            mockEvents = [older];
            newestRaids.startNewestRaids({ intervalMs: 60 * 60 * 1000, firstDelayMs: 1000 });
            await jest.advanceTimersByTimeAsync(1000);
            expect(channel(OV_CHANNEL)).toBeUndefined();
            expect(store.getChannel(OV_CHANNEL).since).toBe(started);

            store.removeChannel(OV_CHANNEL);
            newestRaids.stopNewestRaids();
            newestRaids.startNewestRaids({ intervalMs: 60 * 60 * 1000, firstDelayMs: 1000 });
            const restart = Date.now();
            mockEvents = [older, raid({ createdAt: restart + 500, startTime: Math.floor(restart / 1000) + 72 * 3600, title: "Danach" })];
            await jest.advanceTimersByTimeAsync(1000);
            const text = textOf(channel(OV_CHANNEL).sent[0].payload);
            expect(text).toContain("Danach");
            expect(store.getChannel(OV_CHANNEL).since).toBe(restart);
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
