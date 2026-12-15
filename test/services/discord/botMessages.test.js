// The fixed bot messages of one server (src/services/discord/botMessages.js):
// what is collected per server, the states (ok, deleted, channel missing, no
// access, unknown), the link only for a standing message, the ten-minute cache
// that never keeps "unknown", and the time limit of one check.
const { PermissionsBitField } = require("discord.js");

let mockOnline = true;
let mockGuild = null;
const mockMissingChannels = new Set();
const mockData = {};
jest.mock("../../../src/services/discord/discord", () => ({
    isOnline: () => mockOnline,
    getGuild: () => mockGuild,
    getClient: () => ({ channels: { cache: new Map([["300000000000000001", { name: "orga" }]]), ...(mockData.fetchChannel ? { fetch: mockData.fetchChannel } : {}) } }),
}));
jest.mock("../../../src/services/discord/linkCheck", () => ({
    channelState: (g, c) => (mockMissingChannels.has(c) ? "missing" : "ok"),
    messageLink: (g, c, m) => `link:${g}/${c}/${m}`,
    messageFound: jest.fn(),
}));
jest.mock("../../../src/services/categories/categoryNames", () => ({ listKnownCategories: () => [{ id: "c1", name: "TBC" }] }));
jest.mock("../../../src/stores/discord/orgaHubStore", () => ({ listHubs: () => mockData.hubs || [] }));
jest.mock("../../../src/stores/events/availabilityStore", () => ({ listPanels: () => mockData.panels || [] }));
jest.mock("../../../src/stores/events/raidHubStore", () => ({ listHubs: (g) => (mockData.raidHubs || []).filter((h) => !g || h.guildId === g) }));
jest.mock("../../../src/stores/events/raidOverviewStore", () => ({ listOverviews: () => mockData.overviews || [] }));
// Keyed per link "from:to" (#892); a pre-#892 record still sits under the source alone (`legacyKey`).
jest.mock("../../../src/stores/discord/talkOverviewStore", () => ({
    overviewKeys: jest.requireActual("../../../src/stores/discord/talkOverviewStore").overviewKeys,
    getOverviewState: (key, { legacyKey = "" } = {}) => (mockData.talk || {})[key] || (legacyKey && (mockData.talk || {})[legacyKey]) || { channelId: "", messageId: "" },
}));
jest.mock("../../../src/stores/discord/roleMessageStore", () => ({ listMessages: () => mockData.roleMessages || [] }));
jest.mock("../../../src/stores/settings/addonCenterStore", () => ({ getCenter: () => mockData.center || null }));
jest.mock("../../../src/stores/roster/recruitmentStore", () => ({ listRecruitmentPosts: () => mockData.recruitment || [] }));

const linkCheck = require("../../../src/services/discord/linkCheck");
const { botMessages, collect, clearCache, statusOfError, CACHE_MS } = require("../../../src/services/discord/botMessages");

const EVENT = "900000000000000001";
const TALK = "900000000000000002";
const OTHER = "900000000000000009";
// the server list (#895): role messages belong to one of them
const SERVERS = { discordServers: { servers: [{ guildId: EVENT }, { guildId: TALK }], links: [] } };
const CH = "300000000000000001";
const CH2 = "300000000000000002";
const msg = (n) => `40000000000000000${n}`;
const F = PermissionsBitField.Flags;
const READ = [F.ViewChannel, F.ReadMessageHistory];

/** A channel whose fetch answers per message id: an error object rejects, "hang" never answers. */
function channel({ rights = READ, answers = {}, cached = [] } = {}) {
    return {
        permissionsFor: () => new PermissionsBitField(rights),
        messages: {
            cache: new Map(cached.map((id) => [id, { id }])),
            fetch: jest.fn((id) => {
                const a = answers[id];
                if (a === "hang") return new Promise(() => {});
                return a ? Promise.reject(a) : Promise.resolve({ id });
            }),
        },
    };
}

function guild(channels) {
    return { channels: { cache: new Map(Object.entries(channels)) }, members: { me: { id: "bot" } } };
}

beforeEach(() => {
    jest.clearAllMocks();
    clearCache();
    mockOnline = true;
    mockGuild = guild({ [CH]: channel() });
    for (const k of Object.keys(mockData)) delete mockData[k];
    mockMissingChannels.clear();
});

describe("collect", () => {
    it("takes every kind that sits on this server", () => {
        mockData.hubs = [{ categoryId: "c1", guildId: EVENT, channelId: CH, messageId: msg(1) }, { categoryId: "c2", guildId: OTHER, channelId: CH, messageId: msg(2) }];
        mockData.panels = [{ categoryId: "c1", guildId: EVENT, channelId: CH, messageId: msg(3) }];
        mockData.overviews = [{ categoryId: "c1", guildId: EVENT, channelId: CH, messageId: msg(4) }];
        mockData.roleMessages = [{ guildSide: "event", channelId: CH, messageId: msg(5), title: "Rollen" }, { guildSide: "event", channelId: CH, messageId: "", title: "Entwurf" }, { guildId: TALK, channelId: CH, messageId: msg(6) }];
        mockData.center = { guildId: EVENT, channelId: CH, messageId: msg(7) };
        mockData.recruitment = [{ guildId: EVENT, channelId: CH, messageId: msg(8), title: "", channelName: "bewerbung" }];
        const list = collect(EVENT, SERVERS);
        expect(list.map((m) => m.kind)).toEqual(["orgaHub", "availability", "raidOverview", "roleMessage", "addonCenter", "recruitment"]);
        expect(list.find((m) => m.kind === "recruitment").title).toBe("bewerbung");
        expect(collect("", SERVERS)).toEqual([]);
    });

    it("takes a shared raid hub as a raid hub with its name, not the one of another server", () => {
        mockData.raidHubs = [
            { id: "h0123456789ab", name: "PuG", guildId: EVENT, channelId: CH, messageId: msg(3) },
            { id: "h0123456789ac", name: "Fremd", guildId: OTHER, channelId: CH, messageId: msg(4) },
            { id: "h0123456789ad", name: "Entwurf", guildId: EVENT, channelId: "", messageId: "" },
        ];
        const list = collect(EVENT, SERVERS);
        expect(list).toHaveLength(1);
        expect(list[0]).toMatchObject({ kind: "availability", kindLabel: "Raid-Zentrale", title: "PuG", categoryId: "", messageId: msg(3) });
    });

    // #897: an old entry without guildId belongs to the first server, its side no longer counts
    it("takes the role messages of this server: by guildId, an old entry by the first server", () => {
        mockData.roleMessages = [
            { guildSide: "talk", channelId: CH, messageId: msg(6), title: "Alt" },
            { guildId: TALK, channelId: CH, messageId: msg(7), title: "Neu" },
            { guildId: EVENT, channelId: CH, messageId: msg(8), title: "Erster" },
        ];
        expect(collect(TALK, SERVERS).map((m) => m.title)).toEqual(["Neu"]);
        expect(collect(EVENT, SERVERS).map((m) => m.title)).toEqual(["Alt", "Erster"]);
    });

    it("finds the talk overview of an event server on the server it is posted to", () => {
        mockData.talk = { [`${EVENT}:${TALK}`]: { channelId: CH, messageId: msg(9) } };
        const config = { discordServers: { servers: [{ guildId: EVENT, label: "TBC" }, { guildId: TALK, label: "" }], links: [{ from: EVENT, to: TALK, channelId: CH }] } };
        expect(collect(TALK, config)).toEqual([expect.objectContaining({ kind: "talkOverview", guildId: TALK, title: "TBC", messageId: msg(9) })]);
        expect(collect(EVENT, config)).toEqual([]);
    });

    it("still finds a list stored before #892 under its source server", () => {
        mockData.talk = { [EVENT]: { channelId: CH, messageId: msg(9) } };
        const config = { discordServers: { servers: [{ guildId: EVENT, label: "TBC" }, { guildId: TALK, label: "" }], links: [{ from: EVENT, to: TALK, channelId: CH }] } };
        expect(collect(TALK, config)).toEqual([expect.objectContaining({ kind: "talkOverview", messageId: msg(9) })]);
    });

    it("marks a raid overview of the whole server, and only that one", () => {
        mockData.overviews = [
            { categoryId: "c1", guildId: EVENT, channelId: CH, messageId: msg(4) },
            { categoryId: "", scope: "server", guildId: EVENT, channelId: CH, messageId: msg(5) },
        ];
        const [category, server] = collect(EVENT, SERVERS);
        expect(category).not.toHaveProperty("scope");
        expect(server).toMatchObject({ kind: "raidOverview", scope: "server", categoryId: "", messageId: msg(5) });
    });
});

describe("statusOfError", () => {
    it("maps Discord errors; anything else is unknown", () => {
        expect(statusOfError({ code: 10008 })).toBe("deleted");
        expect(statusOfError({ status: 404 })).toBe("deleted");
        expect(statusOfError({ code: 10003 })).toBe("channel_missing");
        expect(statusOfError({ code: 50001 })).toBe("no_access");
        expect(statusOfError({ code: 50013 })).toBe("no_access");
        expect(statusOfError({ status: 403 })).toBe("no_access");
        expect(statusOfError({ status: 503 })).toBe("unknown");
        expect(statusOfError(new Error("timeout"))).toBe("unknown");
        expect(statusOfError(null)).toBe("unknown");
    });
});

describe("botMessages", () => {
    const hub = (n, channelId = CH) => ({ categoryId: "c1", guildId: EVENT, channelId, messageId: msg(n) });

    it("tells ok, deleted, channel missing and unknown apart; links only standing ones", async () => {
        mockGuild = guild({ [CH]: channel({ answers: { [msg(2)]: { code: 10008 }, [msg(4)]: { status: 502 } } }) });
        mockMissingChannels.add(CH2);
        mockData.hubs = [hub(1), hub(2), hub(3, CH2), hub(4), hub(5, "300000000000000005")];
        const list = await botMessages(EVENT, {});
        expect(list.map((m) => m.status)).toEqual(["ok", "deleted", "channel_missing", "unknown", "unknown"]);
        expect(list[0]).toEqual(expect.objectContaining({ kindLabel: "Orga-Zentrale", categoryName: "TBC", channelName: "orga", link: `link:${EVENT}/${CH}/${msg(1)}` }));
        expect(list[1].link).toBe("");
        expect(linkCheck.messageFound).toHaveBeenCalledWith(msg(1));
        expect(linkCheck.messageFound).toHaveBeenCalledTimes(1);
    });

    it("reads no_access when the bot cannot see or read the channel, without fetching", async () => {
        const noHistory = channel({ rights: [F.ViewChannel] });
        const hidden = channel({ rights: [] });
        mockGuild = guild({ [CH]: noHistory, [CH2]: hidden });
        mockData.hubs = [hub(1), hub(2, CH2)];
        expect((await botMessages(EVENT, {})).map((m) => m.status)).toEqual(["no_access", "no_access"]);
        expect(noHistory.messages.fetch).not.toHaveBeenCalled();
        expect(hidden.messages.fetch).not.toHaveBeenCalled();
    });

    it("reads no_access on a 50001 from the fetch, not deleted", async () => {
        mockGuild = guild({ [CH]: channel({ answers: { [msg(1)]: { code: 50001 } } }) });
        mockData.hubs = [hub(1)];
        expect((await botMessages(EVENT, {}))[0].status).toBe("no_access");
    });

    it("takes a message from the message cache without fetching", async () => {
        const ch = channel({ cached: [msg(1)] });
        mockGuild = guild({ [CH]: ch });
        mockData.hubs = [hub(1)];
        expect((await botMessages(EVENT, {}))[0].status).toBe("ok");
        expect(ch.messages.fetch).not.toHaveBeenCalled();
    });

    it("reads unknown without asking while the bot is offline, and does not keep that", async () => {
        const ch = channel();
        mockGuild = guild({ [CH]: ch });
        mockData.hubs = [hub(1)];
        mockOnline = false;
        expect((await botMessages(EVENT, {}))[0].status).toBe("unknown");
        expect(ch.messages.fetch).not.toHaveBeenCalled();
        mockOnline = true;
        expect((await botMessages(EVENT, {}))[0].status).toBe("ok");
    });

    it("keeps a result ten minutes per message unless fresh is asked", async () => {
        const ch = channel();
        mockGuild = guild({ [CH]: ch });
        mockData.hubs = [hub(1), hub(2)];
        const now = Date.now();
        await botMessages(EVENT, {}, { now });
        await botMessages(EVENT, {}, { now: now + CACHE_MS - 1 });
        expect(ch.messages.fetch).toHaveBeenCalledTimes(2);
        await botMessages(EVENT, {}, { now: now + 1, fresh: true });
        expect(ch.messages.fetch).toHaveBeenCalledTimes(4);
        mockData.hubs.push(hub(3));
        await botMessages(EVENT, {}, { now: now + 2 });
        expect(ch.messages.fetch).toHaveBeenCalledTimes(5);
        await botMessages(EVENT, {}, { now: now + CACHE_MS + 5 });
        expect(ch.messages.fetch).toHaveBeenCalledTimes(8);
    });

    it("does not keep a deleted message for good: fresh finds it again", async () => {
        const answers = { [msg(1)]: { code: 10008 } };
        mockGuild = guild({ [CH]: channel({ answers }) });
        mockData.hubs = [hub(1)];
        const now = Date.now();
        expect((await botMessages(EVENT, {}, { now }))[0].status).toBe("deleted");
        delete answers[msg(1)];
        expect((await botMessages(EVENT, {}, { now: now + 1 }))[0].status).toBe("deleted");
        expect((await botMessages(EVENT, {}, { now: now + 2, fresh: true }))[0].status).toBe("ok");
    });

    it("never keeps unknown (a 5xx is asked again on the next view)", async () => {
        const ch = channel({ answers: { [msg(1)]: { status: 503 } } });
        mockGuild = guild({ [CH]: ch });
        mockData.hubs = [hub(1)];
        const now = Date.now();
        await botMessages(EVENT, {}, { now });
        await botMessages(EVENT, {}, { now: now + 1 });
        expect(ch.messages.fetch).toHaveBeenCalledTimes(2);
    });

    it("stops at the time limit: what has not answered reads unknown and is not kept", async () => {
        const answers = { [msg(2)]: "hang" };
        const ch = channel({ answers });
        mockGuild = guild({ [CH]: ch });
        mockData.hubs = [hub(1), hub(2)];
        const now = Date.now();
        const list = await botMessages(EVENT, {}, { now, checkMs: 20 });
        expect(list.map((m) => m.status)).toEqual(["ok", "unknown"]);
        delete answers[msg(2)];
        const again = await botMessages(EVENT, {}, { now: now + 1, checkMs: 20 });
        expect(again.map((m) => m.status)).toEqual(["ok", "ok"]);
        expect(ch.messages.fetch).toHaveBeenCalledTimes(3);
    });

    // a forum post whose thread Discord archived drops out of the cache: the forum decides, the thread is fetched once
    describe("forum post (recruitment)", () => {
        const FORUM = "300000000000000007";
        const THREAD = "300000000000000008";
        const post = { guildId: EVENT, channelId: THREAD, parentChannelId: FORUM, messageId: msg(1), title: "Wir suchen" };

        it("fetches an archived thread through the forum and reads ok, not channel missing", async () => {
            const thread = channel();
            mockGuild = guild({ [FORUM]: { name: "bewerbung" } });
            mockData.recruitment = [post];
            mockData.fetchChannel = jest.fn(() => Promise.resolve(thread));
            mockMissingChannels.add(THREAD);
            expect((await botMessages(EVENT, {}))[0].status).toBe("ok");
            expect(mockData.fetchChannel).toHaveBeenCalledWith(THREAD);
            expect(thread.messages.fetch).toHaveBeenCalledWith(msg(1));
        });

        it("reads unknown when the client cannot fetch, and channel missing when the thread is gone", async () => {
            mockGuild = guild({ [FORUM]: { name: "bewerbung" } });
            mockData.recruitment = [post];
            expect((await botMessages(EVENT, {}))[0].status).toBe("unknown");
            mockData.fetchChannel = jest.fn(() => Promise.reject({ code: 10003 }));
            expect((await botMessages(EVENT, {}, { fresh: true }))[0].status).toBe("channel_missing");
        });

        it("reads channel missing only when the forum itself is gone", async () => {
            mockGuild = guild({});
            mockData.recruitment = [post];
            mockData.fetchChannel = jest.fn();
            expect((await botMessages(EVENT, {}))[0].status).toBe("unknown");
            mockMissingChannels.add(FORUM);
            expect((await botMessages(EVENT, {}, { fresh: true }))[0].status).toBe("channel_missing");
            expect(mockData.fetchChannel).not.toHaveBeenCalled();
        });
    });

    it("reads unknown when the own member is not known", async () => {
        mockGuild = { channels: { cache: new Map([[CH, channel()]]) }, members: {} };
        mockData.hubs = [hub(1)];
        expect((await botMessages(EVENT, {}))[0].status).toBe("unknown");
    });
});
