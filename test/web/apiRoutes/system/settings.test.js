// The settings API: routed end to end (area gate, CSRF, 401/403) and the
// handlers called directly - what the redesigned Einstellungen page needs beyond
// the config (channel list and bot status for the connection card) and that a
// per-account grant actually reaches the store.

const { mockRes, json, body, routerClient } = require("../../../helpers/http");
const { tempStoreFile } = require("../../../helpers/tempStore");

jest.mock("../../../../src/web/http/auth", () => ({
    getUser: jest.fn(),
    // "Ansicht als Rolle": the caller's own rights, and starting/stopping the view
    getRealUser: jest.fn(),
    setViewAs: jest.fn(() => true),
    csrfToken: jest.fn(),
    checkCsrf: jest.fn(),
    setActiveGuild: jest.fn(),
    // no server here carries the mark (#1073): nothing of the roles counts for what every server shares
    getUserWithoutRank: jest.fn(() => null),
}));
// A new language (the server's or a category's) redraws the public messages; never for real here.
jest.mock("../../../../src/services/discord/languageChange", () => ({ afterServerLangChange: jest.fn(async () => ({})) }));
const mockCredentialsRejected = jest.fn(() => false);
jest.mock("../../../../src/services/twitch/twitchJob", () => ({
    ...jest.requireActual("../../../../src/services/twitch/twitchJob"),
    twitchCredentialsRejected: (...args) => mockCredentialsRejected(...args),
}));
// The raider organizers redraw when the guild bank channel changes; never for real here.
jest.mock("../../../../src/services/signups/availabilityPanel", () => ({
    refreshPanels: jest.fn(() => Promise.resolve({ edited: 0, failed: 0, unchanged: 0 })),
}));
jest.mock("../../../../src/stores/loot/reportStore", () => ({
    listReports: jest.fn(() => []),
    deleteReport: jest.fn(() => true),
    getReport: jest.fn(() => null),
    saveReport: jest.fn((report, id) => id || "new-id"),
}));
jest.mock("../../../../src/stores/settings/settingsStore", () => ({
    getConfig: jest.fn(() => ({})),
    saveConfig: jest.fn((partial) => ({ ...partial })),
    listRecruitment: jest.fn(() => []),
    getRecruitment: jest.fn(),
    saveRecruitment: jest.fn(),
    deleteRecruitment: jest.fn(),
    listRecruitmentPosts: jest.fn(() => []),
    getRecruitmentPost: jest.fn(),
    saveRecruitmentPost: jest.fn(),
    deleteRecruitmentPost: jest.fn(),
    listRaidsheets: jest.fn(() => []),
    saveRaidsheet: jest.fn(),
    deleteRaidsheet: jest.fn(),
    listRaidTemplates: jest.fn(() => []),
    getRaidTemplate: jest.fn(),
    saveRaidTemplate: jest.fn(),
    saveRaidTemplates: jest.fn(),
    deleteRaidTemplate: jest.fn(),
    listNotify: jest.fn(() => []),
    getNotify: jest.fn(),
    saveNotify: jest.fn(),
    deleteNotify: jest.fn(),
    getRaidsheet: jest.fn(),
    // Default: no category sheet configured, so a raid links only its own copy.
    resolveEventSheetLink: jest.fn((eventSheet) => (eventSheet && eventSheet.url
        ? { url: eventSheet.url, name: eventSheet.sheetName || "", source: "event" }
        : null)),
}));
jest.mock("../../../../src/web/http/activeGuild", () => ({ activeGuildFor: jest.fn(() => "") }));
jest.mock("../../../../src/stores/events/raidEventStore", () => ({
    getRaidEvent: jest.fn(() => null),
    listRaidEvents: jest.fn(() => []),
    saveRaidEvents: jest.fn(),
}));
// The routes label category ids through categoryNames.js, which merges the live
// Discord list with the names it snapshots to disk. Reduced here to the live
// list, so these route tests keep asserting against the discord mock alone and
// touch no files; the merging itself is covered by categoryNames.test.js.
jest.mock("../../../../src/services/categories/categoryNames", () => ({
    listKnownCategories: (guildId) => (guildId ? require("../../../../src/services/discord/discord").listCategories(guildId) : []),
    rememberCategories: jest.fn(),
}));
jest.mock("../../../../src/services/events/overview/raidOverview", () => ({ scheduleRefresh: jest.fn() }));
jest.mock("../../../../src/services/addons/addonCenter", () => ({ afterAddonListSaved: jest.fn(async () => ({})) }));
jest.mock("../../../../src/stores/loot/logStore", () => ({
    listLogs: jest.fn(() => []),
    listLogsForEvent: jest.fn(() => []),
    deleteLog: jest.fn(),
    getLog: jest.fn(),
    getByReportRefId: jest.fn(),
    linkEvent: jest.fn(),
    unlinkEvent: jest.fn(),
    clearEvaluation: jest.fn(),
    clearSection: jest.fn(),
    // mirrors the real implementation (explicit sections win, legacy done = cla)
    evaluatedSections: jest.fn((log) => {
        if (!log) return [];
        if (Array.isArray(log.sections) && log.sections.length) return log.sections;
        return log.status === "done" ? ["cla"] : [];
    }),
}));
jest.mock("../../../../src/utils/loot/lootImport", () => {
    class LootParseError extends Error {}
    const actual = jest.requireActual("../../../../src/utils/loot/lootImport");
    return {
        parseLoot: jest.fn(() => []),
        detectImportDate: jest.fn(() => null),
        enrichItemNames: jest.fn((items) => Promise.resolve(items)),
        // Pure normalisation, no I/O: the roster keys its rows with
        // characterKey, and buildManualItem's shape (dedup key included) is what
        // the loot-add endpoint is tested for — a stub would test the stub.
        characterKey: actual.characterKey,
        characterKeyOf: actual.characterKeyOf,
        splitPlayer: actual.splitPlayer,
        buildManualItem: actual.buildManualItem,
        LootParseError,
    };
});
jest.mock("../../../../src/services/discord/discord", () => require("../../../helpers/discordMock").withClientHelpers({
    listGuilds: jest.fn(() => []),
    listCategories: jest.fn(() => []),
    listAllChannels: jest.fn(() => []),
    listTextChannels: jest.fn(() => []),
    listRoles: jest.fn(() => []),
    findRolesAnywhere: jest.fn(() => ({})),
    createChannel: jest.fn(),
    duplicateChannel: jest.fn(),
    listEmojis: jest.fn(() => []),
    postRecruitment: jest.fn(),
    editRecruitment: jest.fn(),
    scanRecruitment: jest.fn(() => Promise.resolve([])),
    listApplications: jest.fn(() => Promise.resolve({ applications: [], error: null })),
    getClient: jest.fn(() => null),
    getGuild: jest.fn(() => null),
    getChannelCategoryMap: jest.fn(() => ({})),
    listMembersWithRoles: jest.fn(() => Promise.resolve({ members: [], error: null })),
    resolveUserNames: jest.fn(() => Promise.resolve({})),
    postAnnouncement: jest.fn(),
    postMissingPing: jest.fn(),
    postLink: jest.fn(),
    editLink: jest.fn(),
    botPermissionsIn: jest.fn(() => null),
    fetchGuildMembersCached: jest.fn(async () => []),
}));
jest.mock("../../../../src/services/events/raidEventGroups", () => ({
    loadEventGroups: jest.fn(() => Promise.resolve({ groups: [], error: null })),
    eventLookbackSince: jest.fn(() => 0),
    fetchEventsCached: jest.fn(() => Promise.resolve({ events: [] })),
}));
const mockGetTemplates = jest.fn(() => Promise.resolve([]));
const mockCreateEvent = jest.fn(() => Promise.resolve({ id: "ev1" }));
const mockGetPastEvents = jest.fn(() => Promise.resolve([]));
// The clone asks Raid-Helper for the one event it needs, by id.
const mockGetEvent = jest.fn(() => Promise.resolve(null));
const mockGetSetup = jest.fn(() => Promise.resolve({ setup: [] }));
jest.mock("../../../../src/classes/raidhelper", () =>
    jest.fn().mockImplementation(() => ({
        getTemplates: mockGetTemplates,
        createEvent: mockCreateEvent,
        getPastEvents: mockGetPastEvents,
        getEvent: mockGetEvent,
        getSetup: mockGetSetup,
    })));
jest.mock("../../../../src/utils/loot/wowhead", () => {
    const actual = jest.requireActual("../../../../src/utils/loot/wowhead");
    return {
        searchItems: jest.fn(() => Promise.resolve([])),
        // Pure URL builders, no network: the loot catalogue's icon and Wowhead
        // links are exactly these strings, and stubbing them tests nothing.
        iconUrl: actual.iconUrl,
        itemLink: actual.itemLink,
    };
});
jest.mock("../../../../src/stores/loot/ingestTokenStore", () => ({
    listTokens: jest.fn(() => []),
    createToken: jest.fn(),
    revokeToken: jest.fn(),
    assignTokenGuild: jest.fn(() => null),
}));
// The content switch (#563): the warning list and the archive export, steered per test.
jest.mock("../../../../src/services/versions/contentVersions", () => ({
    upcomingByVersion: jest.fn(() => ({})),
    versionsWithData: jest.fn(() => new Set(["tbc"])),
    archiveExport: jest.fn(() => ({ exportedAt: "2026-10-01T12:00:00.000Z", mainVersion: "forever", versions: ["tbc", "classic"], loot: [], attendance: [] })),
    archiveCsv: jest.fn(() => "type,versionId\r\nloot,tbc\r\n"),
    contentVersions: jest.fn(() => ({ mainVersion: "tbc", hideOtherVersions: false, versions: [] })),
}));
// An ID link is resolved over WCL v2 on save: no network, the answer per test
// (an object, or a function of the query variables); one site per client built.
let mockWclGuildAnswer = null;
const mockWclClients = [];
jest.mock("../../../../src/classes/warcraftlogsV2", () => class {
    constructor(opts = {}) { mockWclClients.push(opts.site); }
    isConfigured() { return mockWclGuildAnswer !== null; }
    async query(q, variables) { return typeof mockWclGuildAnswer === "function" ? mockWclGuildAnswer(variables) : mockWclGuildAnswer; }
});
// The handlers are also called directly below (without the router): the
// middleware and the body reader run for real unless a test steers them.
jest.mock("../../../../src/web/http/apiMiddleware", () => {
    const actual = jest.requireActual("../../../../src/web/http/apiMiddleware");
    return {
        requireAdmin: jest.fn(actual.requireAdmin),
        requireFullAdmin: jest.fn(actual.requireFullAdmin),
        // routes marked serverAdmin also let the server-admin rank in (#1073 part B)
        requireServerAdmin: jest.fn(actual.requireServerAdmin),
        requireCsrf: jest.fn(actual.requireCsrf),
    };
});
jest.mock("../../../../src/web/http/apiBody", () => {
    const actual = jest.requireActual("../../../../src/web/http/apiBody");
    return { readJsonBody: jest.fn(actual.readJsonBody), readRawBody: jest.fn(actual.readRawBody) };
});
const auth = require("../../../../src/web/http/auth");
const settingsStore = require("../../../../src/stores/settings/settingsStore");
const { activeGuildFor } = require("../../../../src/web/http/activeGuild");
// #924: the per-server values every config answer carries - here for no or an unknown active server.
const NO_SERVER_VALUES = {
    applicationChannelId: "", officerRoleId: "", raidDefaults: { channelId: "" }, botLanguage: "de", botLanguageDefault: "de", botLanguageOwn: false,
    // #961 the picture switches: the default (all on), no own ones
    discordVisuals: { overviewWeekStrip: true, setupImage: true, eventCover: true },
    discordVisualsDefault: { overviewWeekStrip: true, setupImage: true, eventCover: true },
    discordVisualsOwn: false,
    // #1169 the two signup channels of the server, none here
    signupNoteChannelId: "", guildBankChannelId: "",
};
const discord = require("../../../../src/services/discord/discord");
const wowhead = require("../../../../src/utils/loot/wowhead");
const { AREA_IDS, emptyAccess } = require("../../../../src/config/permissions");
const { post, patch, get, handle } = routerClient(require("../../../../src/web/apiRoutes/system/settings"));
const { requireAdmin, requireFullAdmin } = require("../../../../src/web/http/apiMiddleware");
const { readJsonBody } = require("../../../../src/web/http/apiBody");
const {
    getSettings, updateSettings, getDiscordServers, getRoleSync, getReminders, FULL_ADMIN_KEYS, publicConfig,
} = require("../../../../src/web/apiRoutes/system/settings");
const realMiddleware = jest.requireActual("../../../../src/web/http/apiMiddleware");
const realBody = jest.requireActual("../../../../src/web/http/apiBody");

// #925: a limited settings user changes the categories of the active server only - these ones are there
function categoriesOnActiveServer(...ids) {
    activeGuildFor.mockReturnValue("guild-1");
    discord.getClient.mockReturnValue({ channels: { cache: new Map(ids.map((id) => [id, { id, guildId: "guild-1" }])) } });
}
// #962: rights and server values are only stored for a server that is entered
function knownServers(...ids) {
    return { discordServers: { servers: ids.map((guildId) => ({ guildId, label: "" })), links: [] } };
}
function noActiveServer() {
    activeGuildFor.mockReturnValue("");
    discord.getClient.mockReturnValue(null);
}
// #1073 part B: a settings user's roles count for what every server shares (a server with the mark),
// so the limits of a bound writer (settingsBound) do not apply - the way before part B
function rolesCount() {
    auth.getUserWithoutRank.mockImplementation((req) => auth.getUser(req));
}
afterEach(() => auth.getUserWithoutRank.mockReset().mockReturnValue(null));

describe("web/apiRoutes/settings", () => {
    describe("through the router", () => {
        beforeEach(() => {
            requireAdmin.mockReset().mockImplementation(realMiddleware.requireAdmin);
            requireFullAdmin.mockReset().mockImplementation(realMiddleware.requireFullAdmin);
            readJsonBody.mockReset().mockImplementation(realBody.readJsonBody);
            activeGuildFor.mockReturnValue("");
        });

        // Routed end to end: the handler has to be imported, not only listed (#251).
        describe("GET /api/settings/discord-servers", () => {
            it("serves the server rows to a full admin", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                settingsStore.getConfig.mockReturnValue({ guildId: "100000", discordServers: { servers: [{ guildId: "100000", label: "" }], links: [] } });
                discord.listGuilds.mockReturnValue([{ id: "100000", name: "Events" }]);
                const res = mockRes();
                expect(await handle("/api/settings/discord-servers", { method: "GET" }, res)).toBe(true);
                expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                const data = json(res).data;
                expect(data.guilds.map((g) => g.id)).toEqual(["100000"]);
                expect(data.servers.map((g) => g.id)).toEqual(["100000"]);
                expect(data.overlap).toBeUndefined();
                settingsStore.getConfig.mockReturnValue({});
            });

            it("refuses a limited settings user", async () => {
                auth.getUser.mockReturnValue({
                    id: "7", name: "Bob", isAdmin: false, access: { ...emptyAccess(), settings: { read: true, write: true } },
                });
                const res = mockRes();
                await handle("/api/settings/discord-servers", { method: "GET" }, res);
                expect(res.writeHead).toHaveBeenCalledWith(403, expect.any(Object));
            });
        });

        // #994: every upload key works on one Discord server.
        describe("ingest tokens per server", () => {
            const ingestTokens = require("../../../../src/stores/loot/ingestTokenStore");
            const fullAdmin = () => auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
            const limited = () => auth.getUser.mockReturnValue({
                id: "7", name: "Bob", isAdmin: false, access: { ...emptyAccess(), settings: { read: true, write: true } },
            });

            beforeEach(() => {
                auth.checkCsrf.mockReturnValue(true);
                settingsStore.getConfig.mockReturnValue(knownServers("gA", "gB"));
                discord.getGuild.mockImplementation((id) => (id === "gA" ? { name: "Events" } : null));
            });
            afterEach(() => {
                settingsStore.getConfig.mockReturnValue({});
                discord.getGuild.mockReset().mockReturnValue(null);
            });

            it("lists the tokens with the servers to assign them to", async () => {
                fullAdmin();
                ingestTokens.listTokens.mockReturnValueOnce([{ id: "t1", name: "PC", guildId: "" }]);
                const res = await get("/api/settings/ingest-tokens");
                expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                expect(json(res).data).toEqual({
                    tokens: [{ id: "t1", name: "PC", guildId: "" }],
                    servers: [{ guildId: "gA", name: "Events", label: "" }, { guildId: "gB", name: "", label: "" }],
                });
            });

            // #1000: a person's key shows its owner; the stored name stands in when Discord knows none
            it("names the owner of a person's key", async () => {
                fullAdmin();
                activeGuildFor.mockReturnValue("gA");
                discord.resolveUserNames.mockResolvedValueOnce({ u1: "Anna" });
                ingestTokens.listTokens.mockReturnValueOnce([
                    { id: "t1", name: "PC", guildId: "gA", ownerId: "" },
                    { id: "t2", name: "Laptop", guildId: "", ownerId: "u1", createdBy: "Anna alt" },
                    { id: "t3", name: "Rechner", guildId: "", ownerId: "u2", createdBy: "Bert" },
                ]);
                const res = await get("/api/settings/ingest-tokens");
                expect(json(res).data.tokens).toEqual([
                    { id: "t1", name: "PC", guildId: "gA", ownerId: "" },
                    { id: "t2", name: "Laptop", guildId: "", ownerId: "u1", createdBy: "Anna alt", ownerName: "Anna" },
                    { id: "t3", name: "Rechner", guildId: "", ownerId: "u2", createdBy: "Bert", ownerName: "Bert" },
                ]);
                expect(discord.resolveUserNames).toHaveBeenLastCalledWith("gA", ["u1", "u2"]);
                activeGuildFor.mockReturnValue("");
            });

            it("lets a full admin revoke a person's key, a limited settings user not", async () => {
                limited();
                let res = await post("/api/settings/ingest-tokens/delete", { id: "t2" });
                expect(res.writeHead).toHaveBeenCalledWith(403, expect.any(Object));
                expect(ingestTokens.revokeToken).not.toHaveBeenCalled();
                fullAdmin();
                ingestTokens.revokeToken.mockReturnValueOnce(true);
                res = await post("/api/settings/ingest-tokens/delete", { id: "t2" });
                expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                expect(ingestTokens.revokeToken).toHaveBeenLastCalledWith("t2");
            });

            it("mints a token for the active server", async () => {
                fullAdmin();
                activeGuildFor.mockReturnValue("gB");
                ingestTokens.createToken.mockReturnValueOnce({ token: "x", record: { id: "t2", guildId: "gB" } });
                const res = await post("/api/settings/ingest-tokens", { name: "PC" });
                expect(res.writeHead).toHaveBeenCalledWith(201, expect.any(Object));
                expect(ingestTokens.createToken).toHaveBeenLastCalledWith("PC", "Admin", "gB");
            });

            it("mints no token without a server: no active one, or one not configured", async () => {
                fullAdmin();
                for (const active of ["", "gX"]) {
                    activeGuildFor.mockReturnValue(active);
                    const res = await post("/api/settings/ingest-tokens", { name: "PC" });
                    expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                    expect(json(res).error.code).toBe("unknown_server");
                }
                expect(ingestTokens.createToken).not.toHaveBeenCalled();
                activeGuildFor.mockReturnValue("");
            });

            it("lets a full admin assign a token without a server", async () => {
                fullAdmin();
                ingestTokens.listTokens.mockReturnValueOnce([{ id: "t1", name: "PC", guildId: "" }]);
                ingestTokens.assignTokenGuild.mockReturnValueOnce({ id: "t1", guildId: "gB" });
                const res = await post("/api/settings/ingest-tokens/assign", { id: "t1", guildId: "gB" });
                expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                expect(ingestTokens.assignTokenGuild).toHaveBeenLastCalledWith("t1", "gB");
                expect(json(res).data.record).toEqual({ id: "t1", guildId: "gB" });
            });

            it("refuses a server that is not configured", async () => {
                fullAdmin();
                const res = await post("/api/settings/ingest-tokens/assign", { id: "t1", guildId: "gX" });
                expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                expect(json(res).error.code).toBe("unknown_server");
                expect(ingestTokens.assignTokenGuild).not.toHaveBeenCalled();
            });

            it("answers 404 for an unknown token", async () => {
                fullAdmin();
                const res = await post("/api/settings/ingest-tokens/assign", { id: "nope", guildId: "gA" });
                expect(res.writeHead).toHaveBeenCalledWith(404, expect.any(Object));
                expect(json(res).error.code).toBe("not_found");
                expect(ingestTokens.assignTokenGuild).not.toHaveBeenCalled();
            });

            // user decision: a token keeps its server; to move, mint a new one
            it("refuses to move a token that already has a server", async () => {
                fullAdmin();
                ingestTokens.listTokens.mockReturnValueOnce([{ id: "t1", name: "PC", guildId: "gA" }]);
                const res = await post("/api/settings/ingest-tokens/assign", { id: "t1", guildId: "gB" });
                expect(res.writeHead).toHaveBeenCalledWith(409, expect.any(Object));
                expect(json(res).error.code).toBe("already_assigned");
                expect(ingestTokens.assignTokenGuild).not.toHaveBeenCalled();
            });

            it("refuses an assignment without CSRF", async () => {
                fullAdmin();
                auth.checkCsrf.mockReturnValue(false);
                const res = await post("/api/settings/ingest-tokens/assign", { id: "t1", guildId: "gA" });
                expect(res.writeHead).toHaveBeenCalledWith(403, expect.any(Object));
                expect(ingestTokens.assignTokenGuild).not.toHaveBeenCalled();
            });

            it("refuses a limited settings user", async () => {
                limited();
                const res = await post("/api/settings/ingest-tokens/assign", { id: "t1", guildId: "gA" });
                expect(res.writeHead).toHaveBeenCalledWith(403, expect.any(Object));
                expect(ingestTokens.assignTokenGuild).not.toHaveBeenCalled();
            });
        });

        describe("GET /api/settings", () => {
            it("returns 401 for an anonymous caller", async () => {
                auth.getUser.mockReturnValue(null);
                const res = mockRes();
                await handle("/api/settings", { method: "GET" }, res);
                expect(res.writeHead).toHaveBeenCalledWith(401, expect.any(Object));
            });

            it("returns config, raidsheets, roles, categories and the active guild for an admin", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                activeGuildFor.mockReturnValue("guild-1");
                settingsStore.getConfig.mockReturnValue({ adminRoleIds: ["r1"] });
                settingsStore.listRaidsheets.mockReturnValue([{ id: "s1", name: "Tier 4/5" }]);
                discord.listRoles.mockReturnValue([{ id: "role1", name: "Raider" }]);
                discord.listCategories.mockReturnValue([{ id: "cat1", name: "Raids" }]);

                const res = mockRes();
                await handle("/api/settings", { method: "GET" }, res);

                const data = json(res).data;
                expect(data).toMatchObject({
                    config: { adminRoleIds: ["r1"] },
                    canManageAccess: true,
                    raidsheets: [{ id: "s1", name: "Tier 4/5" }],
                    roles: [{ id: "role1", name: "Raider" }],
                    categories: [{ id: "cat1", name: "Raids" }],
                    activeGuildId: "guild-1",
                    twitchRequestsOpen: 0,
                });
                expect(data.areas.map((a) => a.id)).toEqual(AREA_IDS);
                // Einstellungen → Spielversion (#541) picks from these
                expect(data.gameVersions.map((v) => v.id)).toEqual(["tbc", "classic", "forever"]);
                expect(data.gameVersions[2]).toEqual({ id: "forever", label: expect.any(String), short: expect.any(String), color: "#4da3ff", icon: "/versions/forever.png", realms: false, wclHost: "forever.warcraftlogs.com" });
                // the host of each version's WCL site: the guild-link field reads the version from it
                expect(data.gameVersions[0].wclHost).toBe("fresh.warcraftlogs.com");
                expect(data.gameVersions[0].realms).toBe(true);
                // "Standardwerte übernehmen" (#553): Classic has checked values, Forever none yet
                expect(data.versionDefaults.classic).toMatchObject({ wowheadPath: "classic", softresEdition: "classic", blizzardRealmSlug: "" });
                // Forever: its Wowhead section (#750), Blizzard's armory and profile namespace, its realmless log link, no realm
                expect(data.versionDefaults.forever).toMatchObject({
                    wowheadPath: "forever", blizzardRealmSlug: "", blizzardNamespace: "profile-forever-eu",
                    wclUrlTemplate: "https://forever.warcraftlogs.com/character/{region}/normal/{name}",
                    armoryUrlTemplate: "https://worldofwarcraft.blizzard.com/de-de/forever/{region}/armory/character/{char}",
                });
                // "Funktionen je Version" (#761): every version with every feature, from the one source
                expect(data.versionCapabilities.features).toEqual(["logcheck", "lootCouncilBis", "simulation", "raidSheet", "softres", "armory", "wowheadLinks", "raidplanCatalog"]);
                expect(Object.keys(data.versionCapabilities.versions)).toEqual(["tbc", "classic", "forever"]);
                expect(data.versionCapabilities.versions.tbc.raidSheet).toMatchObject({ possible: true, enabled: true, on: true, reason: "" });
                expect(data.versionCapabilities.versions.forever.wowheadLinks).toMatchObject({ on: true });
                expect(data.versionCapabilities.versions.forever.logcheck).toMatchObject({ possible: true, reason: "" }); // its default Warcraft-Logs site (2026-12-09)
                expect(data.versionCapabilities.versions.forever.raidSheet).toMatchObject({ possible: false, reason: "no_sheet_layout" });
            });

            it("sends the Discord pictures of the accounts with a per-user grant, only those the bot knows", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                activeGuildFor.mockReturnValue("guild-1");
                settingsStore.getConfig.mockReturnValue({ serverSettings: { "guild-1": { userPermissions: { u1: { loot: { read: true } }, u2: { loot: { read: true } } } } } });
                discord.avatarUrlFor.mockImplementation((guildId, id) => (id === "u1" ? "https://cdn/u1.png" : ""));
                const res = mockRes();
                await handle("/api/settings", { method: "GET" }, res);
                expect(json(res).data.userAvatars).toEqual({ u1: "https://cdn/u1.png" });
                expect(discord.avatarUrlFor).toHaveBeenCalledWith("guild-1", "u2");
                discord.avatarUrlFor.mockImplementation(() => "");
            });

            // A role with write on "Einstellungen" may edit the bot config, but must
            // not see (nor save) who has access — that would let it escalate itself.
            it("hides the access config from a non-admin settings user", async () => {
                auth.getUser.mockReturnValue({
                    id: "7", name: "Bob", isAdmin: false,
                    access: { ...emptyAccess(), settings: { read: true, write: true } },
                });
                settingsStore.getConfig.mockReturnValue({
                    adminRoleIds: ["r1"], rolePermissions: { role1: { raids: { read: true, write: false } } },
                    baseAccess: { loot: { read: true, write: false } }, guildId: "g1",
                });
                rolesCount();

                const res = mockRes();
                await handle("/api/settings", { method: "GET" }, res);

                const data = json(res).data;
                expect(data.config).toEqual({ guildId: "g1", ...NO_SERVER_VALUES });
                expect(data.canManageAccess).toBe(false);
            });

            // The credentials to foreign systems are full-admin-only like the access
            // config: a limited settings user does not even learn whether one is set.
            it("hides the Anthropic and Warcraft Logs credentials from a non-admin settings user", async () => {
                auth.getUser.mockReturnValue({
                    id: "7", name: "Bob", isAdmin: false,
                    access: { ...emptyAccess(), settings: { read: true, write: true } },
                });
                settingsStore.getConfig.mockReturnValue({
                    guildId: "g1",
                    anthropic: { apiKey: "sk-secret", model: "claude-opus-5" },
                    warcraftlogsV2: { clientId: "wcl-id", clientSecret: "wcl-secret" },
                    blizzard: { clientId: "bz-id", clientSecret: "bz-secret", region: "eu" },
                });
                rolesCount();

                const res = mockRes();
                await handle("/api/settings", { method: "GET" }, res);

                const data = json(res).data;
                expect(data.config).toEqual({ guildId: "g1", blizzard: { clientId: "bz-id", region: "eu", hasClientSecret: true }, ...NO_SERVER_VALUES });
                expect(JSON.stringify(json(res))).not.toContain("secret");
                // #1073 part B: on a server without the mark the same user is bound - not even the Blizzard client id
                auth.getUserWithoutRank.mockReturnValue(null);
                const bound = mockRes();
                await handle("/api/settings", { method: "GET" }, bound);
                expect(json(bound).data.config).not.toHaveProperty("blizzard.clientId");
                expect(json(bound).data.config).not.toHaveProperty("guildId");
                expect(JSON.stringify(json(bound))).not.toContain("secret");
            });

            // The Battle.net secret follows the same contract as the other two: the
            // browser only learns that one is stored, never the value.
            it("masks the Battle.net client secret, reporting only whether one is set", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                settingsStore.getConfig.mockReturnValue({ guildId: "g1", blizzard: { clientId: "bz-id", clientSecret: "bz-secret", region: "eu", realmSlug: "thunderstrike", namespace: "" } });

                const res = mockRes();
                await handle("/api/settings", { method: "GET" }, res);

                expect(json(res).data.config.blizzard).toEqual({ clientId: "bz-id", region: "eu", realmSlug: "thunderstrike", namespace: "", hasClientSecret: true });
                expect(JSON.stringify(json(res))).not.toContain("bz-secret");

                settingsStore.getConfig.mockReturnValue({ guildId: "g1", blizzard: { clientId: "bz-id", clientSecret: "", region: "eu" } });
                const res2 = mockRes();
                await handle("/api/settings", { method: "GET" }, res2);
                expect(json(res2).data.config.blizzard).toEqual({ clientId: "bz-id", region: "eu", hasClientSecret: false });
            });

            // Same for the WCL v2 client secret: the id is shown, the secret is only "set".
            it("masks the Warcraft Logs v2 client secret, reporting only whether one is set", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                settingsStore.getConfig.mockReturnValue({ guildId: "g1", warcraftlogsV2: { clientId: "wcl-id", clientSecret: "wcl-secret" } });

                const res = mockRes();
                await handle("/api/settings", { method: "GET" }, res);

                expect(json(res).data.config.warcraftlogsV2).toEqual({ clientId: "wcl-id", hasClientSecret: true });
                expect(JSON.stringify(json(res))).not.toContain("wcl-secret");
            });

            // The Anthropic key never leaves the server — the page only learns that one is stored.
            it("masks the Anthropic key, reporting only whether one is set", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                settingsStore.getConfig.mockReturnValue({ guildId: "g1", anthropic: { apiKey: "sk-secret", model: "claude-opus-5" } });

                const res = mockRes();
                await handle("/api/settings", { method: "GET" }, res);

                expect(json(res).data.config.anthropic).toEqual({ model: "claude-opus-5", hasApiKey: true });
                expect(JSON.stringify(json(res))).not.toContain("sk-secret");
            });
        });

        describe("PATCH /api/settings", () => {
            afterEach(() => settingsStore.getConfig.mockReturnValue({}));

            it("returns 403 when the CSRF token is invalid", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                auth.checkCsrf.mockReturnValue(false);
                const res = await patch("/api/settings", { hideOtherVersions: true });
                expect(res.writeHead).toHaveBeenCalledWith(403, expect.any(Object));
                expect(settingsStore.saveConfig).not.toHaveBeenCalled();
            });

            it("only forwards fields present in the body, trimmed/split as needed", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                auth.checkCsrf.mockReturnValue(true);

                await patch("/api/settings", {
                    adminRoleIds: [" r1 ", "r2", ""],
                    hideOtherVersions: true,
                    categoryRoles: { cat1: ["role1"] },
                    blizzard: { clientSecret: "" },
                });

                expect(settingsStore.saveConfig).toHaveBeenCalledWith({
                    adminRoleIds: ["r1", "r2"],
                    hideOtherVersions: true,
                    categoryRoles: { cat1: ["role1"] },
                    blizzard: { clientSecret: "" },
                });
            });

            it("carries saved category roles over to the category's roster (#653)", async () => {
                const rosterStore = require("../../../../src/stores/roster/rosterStore");
                const roster = rosterStore.createRoster({ name: "R", categoryId: "catRoster", roleIds: ["old"] });
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                auth.checkCsrf.mockReturnValue(true);
                settingsStore.saveConfig.mockReturnValueOnce({ categoryRoles: { catRoster: ["new1", "new2"] } });
                await patch("/api/settings", { categoryRoles: { catRoster: ["new1", "new2"] } });
                expect(rosterStore.getRoster(roster.id).roleIds).toEqual(["new1", "new2"]);
                // a save without roles leaves the roster alone
                settingsStore.saveConfig.mockReturnValueOnce({});
                await patch("/api/settings", { hideOtherVersions: true });
                expect(rosterStore.getRoster(roster.id).roleIds).toEqual(["new1", "new2"]);
                rosterStore.deleteRoster(roster.id);
            });

            it("forwards the default picture switches as booleans, known keys only (#961, #1169)", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                auth.checkCsrf.mockReturnValue(true);
                await patch("/api/settings", { discordVisualsDefault: { overviewWeekStrip: false, setupImage: "yes", eventCover: true, other: false } });
                expect(settingsStore.saveConfig).toHaveBeenLastCalledWith({ discordVisuals: { overviewWeekStrip: false, eventCover: true } });
                // a server's own switches need a server - without one there is nothing to write or drop
                settingsStore.saveConfig.mockClear();
                expect((await patch("/api/settings", { discordVisuals: { setupImage: false } })).writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                const res = await patch("/api/settings", { discordVisuals: null, hideOtherVersions: true });
                expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                expect(settingsStore.saveConfig).not.toHaveBeenCalled();
            });

            it("ignores the dungeon record setting of an old tab (the dungeon best times are gone, 13.12.2026)", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                auth.checkCsrf.mockReturnValue(true);
                const res = await patch("/api/settings", { dungeonRecords: { post: true, channelId: "123456789012345678" }, hideOtherVersions: true });
                expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                expect(settingsStore.saveConfig).toHaveBeenLastCalledWith({ hideOtherVersions: true });
            });

            it("forwards the main version and the category map (#541)", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                auth.checkCsrf.mockReturnValue(true);
                await patch("/api/settings", { mainVersion: " forever ", categoryVersion: { cat1: "tbc" } });
                expect(settingsStore.saveConfig).toHaveBeenLastCalledWith({ mainVersion: "forever", categoryVersion: { cat1: "tbc" } });
                // #1073 part B: no map is no map, for a full admin too - nothing is emptied
                const res = await patch("/api/settings", { categoryVersion: null });
                expect([res.writeHead.mock.calls[0][0], json(res).error.code]).toEqual([400, "invalid_category_map"]);
                expect(settingsStore.saveConfig).toHaveBeenCalledTimes(1);
            });

            describe("the log channels of the active server (#921)", () => {
                const discord = require("../../../../src/services/discord/discord");
                beforeEach(() => {
                    auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                    auth.checkCsrf.mockReturnValue(true);
                    settingsStore.getConfig.mockReturnValue({
                        ...knownServers("guild-1"),
                        mainVersion: "tbc",
                        categoryVersion: { catF: "forever" },
                        serverSettings: { "guild-1": { logChannels: [{ channelId: "old", versionId: "classic" }] } },
                    });
                    discord.listAllChannels.mockReturnValue([{ id: "inF", parentId: "catF" }, { id: "loose", parentId: null }]);
                });
                afterEach(() => {
                    activeGuildFor.mockReturnValue("");
                    settingsStore.getConfig.mockReturnValue({});
                    discord.listAllChannels.mockReturnValue([]);
                });

                it("saves the list under the active server: bare ids keep or derive their version, objects set it", async () => {
                    activeGuildFor.mockReturnValue("guild-1");
                    await patch("/api/settings", { serverSettingsGuildId: "guild-1", logChannels: ["old", "inF", "loose", { channelId: "set", versionId: "forever" }] });
                    expect(discord.listAllChannels).toHaveBeenCalledWith("guild-1");
                    expect(settingsStore.saveConfig).toHaveBeenLastCalledWith({
                        serverSettings: { "guild-1": { logChannels: [
                            { channelId: "old", versionId: "classic" },
                            { channelId: "inF", versionId: "forever" },
                            { channelId: "loose", versionId: "tbc" },
                            { channelId: "set", versionId: "forever" },
                        ] } },
                    });
                });

                it("stores the log-intake mark per server and keeps it for a bare id", async () => {
                    activeGuildFor.mockReturnValue("guild-1");
                    await patch("/api/settings", { serverSettingsGuildId: "guild-1", logChannels: [{ channelId: "old", intake: true }, { channelId: "set", versionId: "tbc", intake: false }] });
                    expect(settingsStore.saveConfig).toHaveBeenLastCalledWith({
                        serverSettings: { "guild-1": { logChannels: [
                            { channelId: "old", versionId: "classic", intake: true },
                            { channelId: "set", versionId: "tbc" },
                        ] } },
                    });
                    settingsStore.getConfig.mockReturnValue({
                        ...knownServers("guild-1"),
                        mainVersion: "tbc",
                        serverSettings: { "guild-1": { logChannels: [{ channelId: "old", versionId: "classic", intake: true }] } },
                    });
                    await patch("/api/settings", { serverSettingsGuildId: "guild-1", logChannels: ["old"] });
                    expect(settingsStore.saveConfig).toHaveBeenLastCalledWith({
                        serverSettings: { "guild-1": { logChannels: [{ channelId: "old", versionId: "classic", intake: true }] } },
                    });
                });

                it("an empty list clears the server's channels", async () => {
                    activeGuildFor.mockReturnValue("guild-1");
                    await patch("/api/settings", { serverSettingsGuildId: "guild-1", logChannels: [] });
                    expect(settingsStore.saveConfig).toHaveBeenLastCalledWith({ serverSettings: { "guild-1": { logChannels: [] } } });
                });

                it("refuses the list without an active server", async () => {
                    const res = await patch("/api/settings", { logChannels: ["old"] });
                    expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                    expect(json(res).error.code).toBe("no_active_server");
                    expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                });

                // #921 review: the active server is per session; a tab loaded on another server must not write into this one
                it("refuses with 409 when the tab loaded another server, and changes nothing", async () => {
                    activeGuildFor.mockReturnValue("guild-B");
                    const res = await patch("/api/settings", { serverSettingsGuildId: "guild-1", logChannels: ["a1"], officerRoleId: "r1" });
                    expect(res.writeHead).toHaveBeenCalledWith(409, expect.any(Object));
                    expect(json(res).error.code).toBe("server_switched");
                    expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                });

                it("refuses with 409 when the tab sends no server", async () => {
                    activeGuildFor.mockReturnValue("guild-1");
                    const res = await patch("/api/settings", { logChannels: ["old"] });
                    expect(res.writeHead).toHaveBeenCalledWith(409, expect.any(Object));
                    expect(json(res).error.code).toBe("server_switched");
                    expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                });

                it("a save without server-bound keys needs no server", async () => {
                    activeGuildFor.mockReturnValue("guild-B");
                    const res = await patch("/api/settings", { categoryRoles: { c9: "r9" } });
                    expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                    expect(settingsStore.saveConfig).toHaveBeenLastCalledWith({ categoryRoles: { c9: "r9" } });
                });
            });
            describe("the WCL guilds of the active server (#922)", () => {
                const stored = { versionId: "tbc", guildName: "Pulse", realm: "Thunderstrike", region: "EU", interval: 60, lastRunAt: 500, lastSuccessAt: 450, lastResult: { found: 1, error: "", at: 500 } };
                beforeEach(() => {
                    auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                    auth.checkCsrf.mockReturnValue(true);
                    settingsStore.getConfig.mockReturnValue({ ...knownServers("guild-1"), serverSettings: { "guild-1": { logChannels: [{ channelId: "c", versionId: "tbc" }], wclGuilds: [stored] } } });
                });
                afterEach(() => {
                    activeGuildFor.mockReturnValue("");
                    settingsStore.getConfig.mockReturnValue({});
                });

                it("saves the list under the active server only; the job's fields stay and come back", async () => {
                    activeGuildFor.mockReturnValue("guild-1");
                    const res = await patch("/api/settings", {
                        serverSettingsGuildId: "guild-1",
                        wclGuilds: [
                            { versionId: "tbc", guildName: "pulse", realm: "Thunderstrike", region: "eu", interval: 15, fallbackChannelId: "123456789012345678", lastRunAt: 1, lastSuccessAt: 1, lastResult: { found: 9 } },
                            { versionId: "classic", guildName: " Alt ", realm: "Thunderstrike", region: "EU", interval: 0, fallbackChannelId: "#logs" },
                        ],
                    });
                    const wclGuilds = [
                        { versionId: "tbc", guildName: "pulse", realm: "Thunderstrike", region: "EU", interval: 15, fallbackChannelId: "123456789012345678", lastRunAt: 500, lastSuccessAt: 450, lastResult: { found: 1, error: "", at: 500, posted: 0, postError: "" } },
                        { versionId: "classic", guildName: "Alt", realm: "Thunderstrike", region: "EU", interval: 0, fallbackChannelId: "", lastRunAt: 0, lastSuccessAt: 0, lastResult: null },
                    ];
                    expect(settingsStore.saveConfig).toHaveBeenLastCalledWith({ serverSettings: { "guild-1": { wclGuilds } } });
                    expect(body(res).wclGuilds).toEqual(wclGuilds);
                });

                it("a new row by link takes its fields from the link; a link that does not parse is refused", async () => {
                    activeGuildFor.mockReturnValue("guild-1");
                    let res = await patch("/api/settings", {
                        serverSettingsGuildId: "guild-1",
                        wclGuilds: [{ link: "https://fresh.warcraftlogs.com/guild/eu/thunderstrike/Late%20Night", interval: 15, fallbackChannelId: "" }],
                    });
                    expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                    expect(body(res).wclGuilds).toEqual([expect.objectContaining({ versionId: "tbc", guildName: "Late Night", realm: "thunderstrike", region: "EU", interval: 15 })]);
                    settingsStore.saveConfig.mockClear();
                    res = await patch("/api/settings", { serverSettingsGuildId: "guild-1", wclGuilds: [{ link: "https://fresh.warcraftlogs.com/guild/id/712345" }] });
                    expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                    expect(json(res).error.code).toBe("bad_wcl_guild_link");
                    expect(json(res).error.message).toMatch(/Gilden-ID 712345/);
                    expect(json(res).error.message).toMatch(/Realm und Gildennamen/);
                    expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                });

                it("an ID link (Forever WCL) is resolved once over WCL v2 and stored as name, realm and region", async () => {
                    activeGuildFor.mockReturnValue("guild-1");
                    // The answer prod gave for guild 840304 (probe 2026-12-15).
                    mockWclGuildAnswer = { guildData: { guild: { id: 840304, name: "Pulse PUG", server: { slug: "normal", name: "Normal", region: { slug: "EU" } } } } };
                    try {
                        const res = await patch("/api/settings", {
                            serverSettingsGuildId: "guild-1",
                            wclGuilds: [{ link: "https://forever.warcraftlogs.com/guild/id/840304", interval: 15, fallbackChannelId: "" }],
                        });
                        expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                        expect(body(res).wclGuilds).toEqual([expect.objectContaining({ versionId: "forever", guildName: "Pulse PUG", realm: "normal", region: "EU", interval: 15 })]);
                    } finally {
                        mockWclGuildAnswer = null;
                    }
                });

                describe("several ID links in one save", () => {
                    const FOREVER = "https://forever.warcraftlogs.com";
                    const idRow = (id) => ({ link: `${FOREVER}/guild/id/${id}`, interval: 60, fallbackChannelId: "" });
                    const guild = (name, realm = "normal") => ({ guildData: { guild: { name, server: { slug: realm, region: { slug: "EU" } } } } });
                    beforeEach(() => {
                        activeGuildFor.mockReturnValue("guild-1");
                        mockWclClients.length = 0;
                    });
                    afterEach(() => {
                        mockWclGuildAnswer = null;
                    });

                    it("one client (one token) per site for all rows, the same id asked once", async () => {
                        const asked = [];
                        mockWclGuildAnswer = (vars) => {
                            asked.push(vars.id);
                            return guild(`G${vars.id}`);
                        };
                        const res = await patch("/api/settings", { serverSettingsGuildId: "guild-1", wclGuilds: [idRow(11), idRow(12), idRow(13), idRow(11)] });
                        expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                        expect(asked).toEqual([11, 12, 13]);
                        expect(mockWclClients).toEqual([FOREVER]);
                        expect(body(res).wclGuilds.map((e) => e.guildName)).toEqual(["G11", "G12", "G13"]);
                    });

                    it("more than five different ids: 400 with a German hint, no request, nothing saved", async () => {
                        mockWclGuildAnswer = (vars) => guild(`G${vars.id}`);
                        const res = await patch("/api/settings", { serverSettingsGuildId: "guild-1", wclGuilds: [1, 2, 3, 4, 5, 6].map(idRow) });
                        expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                        expect(json(res).error.code).toBe("bad_wcl_guild_link");
                        expect(json(res).error.message).toMatch(/Höchstens 5 Gilden-ID-Links/);
                        expect(mockWclClients).toEqual([]);
                        expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                    });

                    it("one id of several that does not resolve: 400 for the whole save, nothing saved", async () => {
                        mockWclGuildAnswer = (vars) => (vars.id === 22 ? { guildData: { guild: null } } : guild("Ok"));
                        const res = await patch("/api/settings", { serverSettingsGuildId: "guild-1", wclGuilds: [idRow(21), idRow(22), idRow(23)] });
                        expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                        expect(json(res).error.code).toBe("bad_wcl_guild_link");
                        expect(json(res).error.message).toMatch(/Gilden-ID 22/);
                        expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                    });

                    it("an id that names an entry already stored keeps its lastRunAt/lastResult", async () => {
                        mockWclGuildAnswer = guild("Pulse", "thunderstrike");
                        const res = await patch("/api/settings", {
                            serverSettingsGuildId: "guild-1",
                            wclGuilds: [{ link: "https://fresh.warcraftlogs.com/guild/id/31", interval: 15, fallbackChannelId: "" }],
                        });
                        expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                        expect(body(res).wclGuilds).toEqual([expect.objectContaining({
                            versionId: "tbc", guildName: "Pulse", realm: "thunderstrike", interval: 15,
                            lastRunAt: 500, lastSuccessAt: 450, lastResult: expect.objectContaining({ found: 1, at: 500 }),
                        })]);
                    });

                    it("the job writing while WCL answers: its newer fields are kept, not the ones read before", async () => {
                        mockWclGuildAnswer = () => {
                            // the guild job finishes a run while the request waits on WCL
                            settingsStore.getConfig.mockReturnValue({
                                ...knownServers("guild-1"),
                                serverSettings: { "guild-1": { wclGuilds: [{ ...stored, lastRunAt: 900, lastSuccessAt: 900, lastResult: { found: 3, error: "", at: 900 } }] } },
                            });
                            return guild("Neu");
                        };
                        const res = await patch("/api/settings", {
                            serverSettingsGuildId: "guild-1",
                            wclGuilds: [{ ...stored, lastRunAt: 1, lastResult: null }, idRow(41)],
                        });
                        expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                        const [kept, added] = settingsStore.saveConfig.mock.calls.at(-1)[0].serverSettings["guild-1"].wclGuilds;
                        expect(kept).toMatchObject({ guildName: "Pulse", lastRunAt: 900, lastSuccessAt: 900, lastResult: expect.objectContaining({ found: 3, at: 900 }) });
                        expect(added).toMatchObject({ versionId: "forever", guildName: "Neu", lastRunAt: 0, lastResult: null });
                    });
                });

                it("refuses the list without an active server", async () => {
                    const res = await patch("/api/settings", { wclGuilds: [] });
                    expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                    expect(json(res).error.code).toBe("no_active_server");
                    expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                });

                it("refuses with 409 when the tab loaded another server or sends none", async () => {
                    activeGuildFor.mockReturnValue("guild-B");
                    let res = await patch("/api/settings", { serverSettingsGuildId: "guild-1", wclGuilds: [] });
                    expect(json(res).error.code).toBe("server_switched");
                    activeGuildFor.mockReturnValue("guild-1");
                    res = await patch("/api/settings", { wclGuilds: [] });
                    expect(res.writeHead).toHaveBeenCalledWith(409, expect.any(Object));
                    expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                });

                describe("the fallback channel", () => {
                    const row = (fallbackChannelId) => ({ versionId: "tbc", guildName: "Pulse", realm: "Thunderstrike", region: "EU", interval: 60, fallbackChannelId });
                    const cache = (entries) => discord.getClient.mockReturnValue({ channels: { cache: new Map(entries) } });
                    beforeEach(() => activeGuildFor.mockReturnValue("guild-1"));
                    afterEach(() => discord.getClient.mockReturnValue(null));

                    it("refuses a newly named channel of another server, for a full admin too", async () => {
                        cache([["555555555555", { guildId: "guild-2" }]]);
                        const res = await patch("/api/settings", { serverSettingsGuildId: "guild-1", wclGuilds: [row("555555555555")] });
                        expect(res.writeHead).toHaveBeenCalledWith(403, expect.any(Object));
                        expect(json(res).error.code).toBe("other_server");
                        expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                    });

                    it("saves a channel of this server", async () => {
                        cache([["444444444444", { guildId: "guild-1" }]]);
                        const res = await patch("/api/settings", { serverSettingsGuildId: "guild-1", wclGuilds: [row("444444444444")] });
                        expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                        expect(settingsStore.saveConfig.mock.calls.at(-1)[0].serverSettings["guild-1"].wclGuilds[0].fallbackChannelId).toBe("444444444444");
                    });

                    it("a settings writer who is not a full admin cannot send the list at all", async () => {
                        auth.getUser.mockReturnValue({ id: "7", name: "Bob", isAdmin: false, access: { ...emptyAccess(), settings: { read: true, write: true } } });
                        const res = await patch("/api/settings", { serverSettingsGuildId: "guild-1", wclGuilds: [row("666666666666")] });
                        expect(res.writeHead).toHaveBeenCalledWith(403, expect.any(Object));
                        expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                    });

                    it("keeps a stored channel even while the bot cannot place it", async () => {
                        settingsStore.getConfig.mockReturnValue({ ...knownServers("guild-1"), serverSettings: { "guild-1": { wclGuilds: [{ ...stored, fallbackChannelId: "777777777777" }] } } });
                        cache([["777777777777", { guildId: "guild-2" }]]);
                        const res = await patch("/api/settings", { serverSettingsGuildId: "guild-1", wclGuilds: [row("777777777777")] });
                        expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                    });
                });

                it("a save without the list leaves it alone and sends none back", async () => {
                    activeGuildFor.mockReturnValue("guild-1");
                    // #924: officerRoleId is per server now, so a global key stands in for "another field"
                    const res = await patch("/api/settings", { hideOtherVersions: true });
                    expect(settingsStore.saveConfig).toHaveBeenLastCalledWith({ hideOtherVersions: true });
                    expect(body(res)).not.toHaveProperty("wclGuilds");
                });
            });

            describe("a fixed version per category (#738)", () => {
                const seriesStore = require("../../../../src/stores/events/eventSeriesStore");
                const { onCategoryVersionSwitch } = require("../../../../src/services/categories/categorySwitch");
                const BEFORE = { guildId: "g1", categoryIds: ["cat1"], mainVersion: "tbc", categoryVersion: { cat1: "tbc" } };
                beforeEach(() => {
                    auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                    auth.checkCsrf.mockReturnValue(true);
                    settingsStore.getConfig.mockReturnValue(BEFORE);
                    // #926: a save edits the active server's categories (g1, the only one here)
                    activeGuildFor.mockReturnValue("g1");
                    discord.listCategories.mockReturnValue([{ id: "cat1", name: "TBC Montag" }, { id: "cat2", name: "Freitag" }]);
                });
                afterEach(() => {
                    settingsStore.getConfig.mockReturnValue({});
                    seriesStore.deleteSeries("cat1");
                });

                it("refuses an active category without a version", async () => {
                    const res = await patch("/api/settings", { categoryIds: ["cat1", "cat2"], serverSettingsGuildId: "g1", categoryVersion: { cat1: "tbc" } });
                    expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                    expect(json(res)).toMatchObject({ error: { code: "category_version_missing", message: expect.stringContaining("Freitag") } });
                    // an unknown version counts as none
                    const res2 = await patch("/api/settings", { categoryVersion: { cat1: "wotlk" } });
                    expect(res2.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                    // the active list alone is checked against the stored map too
                    const res3 = await patch("/api/settings", { categoryIds: ["cat1", "cat2"], serverSettingsGuildId: "g1" });
                    expect(res3.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                    expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                });

                it("takes a new category with its version, without a new section", async () => {
                    const res = await patch("/api/settings", { categoryIds: ["cat1", "cat2"], serverSettingsGuildId: "g1", categoryVersion: { cat1: "tbc", cat2: "forever" } });
                    expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                    expect(settingsStore.saveConfig).toHaveBeenLastCalledWith({ categoryIds: ["cat1", "cat2"], categoryVersion: { cat1: "tbc", cat2: "forever" } });
                    expect(json(res).data.switchedCategories).toEqual([]);
                });

                it("starts a new section on a switch, applies the series fix and tells the listeners", async () => {
                    seriesStore.saveSeries({ categoryId: "cat1", enabled: true, raidTemplateId: "t-tbc", weekdays: [1], time: "19:30" });
                    settingsStore.getRaidTemplate.mockImplementation((_guildId, id) => (id === "t-tbc" ? { id, versionId: "tbc" } : null));
                    const seen = [];
                    const off = onCategoryVersionSwitch((sw, ctx) => { seen.push({ sw, user: ctx.user.id }); });
                    try {
                        const res = await patch("/api/settings", { categoryVersion: { cat1: "forever" }, categorySwitchFixes: { cat1: { series: "pause" } } });
                        expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                        const partial = settingsStore.saveConfig.mock.calls.at(-1)[0];
                        expect(partial.categoryVersion).toEqual({ cat1: "forever" });
                        expect(partial.categorySwitchFixes).toBeUndefined();
                        expect(partial.categoryEras.cat1).toEqual([
                            { versionId: "tbc", from: 0, name: "TBC Montag" },
                            { versionId: "forever", from: expect.any(Number), name: "TBC Montag" },
                        ]);
                        const [switched] = json(res).data.switchedCategories;
                        expect(switched).toMatchObject({ categoryId: "cat1", fromVersion: "tbc", toVersion: "forever", name: "TBC Montag", series: "paused" });
                        expect(seriesStore.getSeries("cat1")).toMatchObject({ enabled: false, updatedBy: "1" });
                        expect(seen).toEqual([{ sw: expect.objectContaining({ categoryId: "cat1", toVersion: "forever" }), user: "1" }]);
                    } finally {
                        off();
                        settingsStore.getRaidTemplate.mockReset();
                    }
                });

                it("closes the category's roster and starts the new one with the dialog's choice (#739)", async () => {
                    const rosterStore = require("../../../../src/stores/roster/rosterStore");
                    const configStore = require("../../../../src/stores/settings/configStore");
                    const { registerRosterVersionSwitch } = require("../../../../src/services/roster/rosterVersionSwitch");
                    rosterStore.useFile(tempStoreFile("switch-rosters.json"));
                    configStore.useFile(tempStoreFile("switch-config.json"));
                    const off = registerRosterVersionSwitch();
                    try {
                        const old = rosterStore.createRoster({ guildId: "g1", name: "Montag", categoryId: "cat1", versionId: "tbc", roleIds: ["500000000000000001"] });
                        rosterStore.upsertMember(old.id, "200000000000000001", { status: "core", chars: ["Kes"] });
                        // what the (mocked) settings store saves: the category plays Forever from now on
                        configStore.saveConfig({ categoryIds: ["cat1"], categoryVersion: { cat1: "forever" }, categoryRoles: { cat1: ["500000000000000001"] } });

                        const preview = json(await get("/api/settings/category-switch", { categoryId: "cat1", versionId: "forever" })).data;
                        expect(preview.roster).toEqual({ closing: { id: old.id, name: "Montag", members: 1 }, existing: null, canCreate: true });

                        const res = await patch("/api/settings", {
                            categoryVersion: { cat1: "forever" },
                            // the draft still holds the TBC roles: they never reach the new roster
                            categoryRoles: { cat1: ["500000000000000001"] },
                            categorySwitchFixes: { cat1: { series: "", roster: { create: true, copyMembers: true, roleIds: [] } } },
                        });
                        expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                        const [switched] = json(res).data.switchedCategories;
                        const next = rosterStore.rosterForCategory("cat1", "forever");
                        expect(switched.roster).toEqual({ closed: { id: old.id, name: "Montag" }, reopened: null, created: { id: next.id, name: "Montag", members: 1 }, mirrored: true });
                        expect(rosterStore.getRoster(old.id)).toMatchObject({ closedReason: "version_switch", roleIds: ["500000000000000001"] });
                        expect(next.roleIds).toEqual([]);
                        expect(next.members["200000000000000001"]).toMatchObject({ status: "trial", chars: [] });
                        expect(configStore.getConfig().categoryRoles.cat1 || []).toEqual([]);
                    } finally {
                        off();
                        rosterStore.useFile(null);
                        configStore.useFile(null);
                    }
                });

                it("refuses a PuG onboarding role as the new roster's role before anything is written (#930)", async () => {
                    const rosterStore = require("../../../../src/stores/roster/rosterStore");
                    const PUG = "500000000000000009";
                    rosterStore.useFile(tempStoreFile("switch-pug-rosters.json"));
                    settingsStore.getConfig.mockReturnValue({ ...BEFORE, pugRoles: { g1: { versions: { tbc: PUG }, classes: {} } } });
                    const seen = [];
                    const off = onCategoryVersionSwitch((sw) => { seen.push(sw.categoryId); });
                    try {
                        const old = rosterStore.createRoster({ guildId: "g1", name: "Montag", categoryId: "cat1", versionId: "tbc", roleIds: [] });
                        const body = (roleIds) => ({ categoryVersion: { cat1: "forever" }, categorySwitchFixes: { cat1: { roster: { create: true, roleIds } } } });
                        const res = await patch("/api/settings", body([PUG]));
                        expect(res.writeHead).toHaveBeenCalledWith(409, expect.any(Object));
                        expect(json(res).error).toMatchObject({ code: "pug_onboarding_role", message: expect.stringContaining("Roster Montag (Mitglied)") });
                        // nothing written: no save, no switch, the old roster open, no new one
                        expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                        expect(seen).toEqual([]);
                        expect(rosterStore.getRoster(old.id).closedAt).toBeFalsy();
                        expect(rosterStore.rosterForCategory("cat1", "forever")).toBeNull();
                        // a plain role passes
                        const ok = await patch("/api/settings", body(["500000000000000001"]));
                        expect(ok.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                        expect(seen).toEqual(["cat1"]);
                    } finally {
                        off();
                        rosterStore.useFile(null);
                    }
                });

                it("refuses raider roles that give a category's roster the role of another roster, a role without roster takes its roster", async () => {
                    const rosterStore = require("../../../../src/stores/roster/rosterStore");
                    const HELD = "500000000000000007";
                    const FOREIGN = "500000000000000008";
                    rosterStore.useFile(tempStoreFile("role-taken-rosters.json"));
                    settingsStore.getConfig.mockReturnValue({ ...BEFORE, categoryIds: ["cat1", "cat2"], categoryVersion: { cat1: "tbc", cat2: "tbc" } });
                    discord.getClient.mockReturnValue({ channels: { cache: new Map([["cat2", { guildId: "g1" }]]) } });
                    try {
                        rosterStore.createRoster({ guildId: "g1", name: "Montag", categoryId: "cat1", versionId: "tbc", roleIds: [] });
                        const free = rosterStore.createRoster({ guildId: "g1", name: "Kader", versionId: "tbc", roleIds: [HELD] });
                        const foreign = rosterStore.createRoster({ guildId: "g2", name: "Fremd", versionId: "tbc", roleIds: [FOREIGN] });
                        const res = await patch("/api/settings", { categoryRoles: { cat1: [HELD] } });
                        expect(res.writeHead).toHaveBeenCalledWith(409, expect.any(Object));
                        expect(json(res).error).toMatchObject({ code: "role_taken", message: expect.stringContaining("„Kader“") });
                        expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                        // a roster of another server stays unnamed and is not taken
                        const hidden = await patch("/api/settings", { categoryRoles: { cat1: [FOREIGN] } });
                        expect(json(hidden).error.message).toContain("anderen Roster");
                        expect(json(hidden).error.message).not.toContain("Fremd");
                        settingsStore.saveConfig.mockImplementation((partial) => ({ ...settingsStore.getConfig(), ...partial }));
                        await patch("/api/settings", { categoryRoles: { cat2: [FOREIGN] } });
                        expect(rosterStore.getRoster(foreign.id).categoryId).toBeNull();
                        // the same role on the category without roster: the roster takes the category
                        const ok = await patch("/api/settings", { categoryRoles: { cat2: [` ${HELD} `] } });
                        expect(ok.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                        expect(rosterStore.getRoster(free.id).categoryId).toBe("cat2");
                    } finally {
                        discord.getClient.mockReset().mockReturnValue(null);
                        rosterStore.useFile(null);
                    }
                });

                it("checks the normalised raider roles, a role with spaces around it is no way past the refusal", async () => {
                    const rosterStore = require("../../../../src/stores/roster/rosterStore");
                    const HELD = "500000000000000007";
                    rosterStore.useFile(tempStoreFile("role-taken-spaces-rosters.json"));
                    settingsStore.getConfig.mockReturnValue({ ...BEFORE, categoryIds: ["cat1", "cat2"], categoryVersion: { cat1: "tbc", cat2: "tbc" } });
                    try {
                        rosterStore.createRoster({ guildId: "g1", name: "Montag", categoryId: "cat1", versionId: "tbc", roleIds: [] });
                        rosterStore.createRoster({ guildId: "g1", name: "Mittwoch", categoryId: "cat2", versionId: "tbc", roleIds: [HELD] });
                        const res = await patch("/api/settings", { categoryRoles: { cat1: [` ${HELD} `], cat2: [HELD] } });
                        expect(json(res).error).toMatchObject({ code: "role_taken" });
                        expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                    } finally {
                        rosterStore.useFile(null);
                    }
                });

                it("counts the managers the new roster takes over only from a closed old roster (#930)", async () => {
                    const rosterStore = require("../../../../src/stores/roster/rosterStore");
                    const PUG = "500000000000000009";
                    settingsStore.getConfig.mockReturnValue({ ...BEFORE, pugRoles: { g1: { versions: { tbc: PUG }, classes: {} } } });
                    const body = { categoryVersion: { cat1: "forever" }, categorySwitchFixes: { cat1: { roster: { create: true, roleIds: [] } } } };
                    const managed = () => rosterStore.createRoster({ guildId: "g1", name: "Montag", categoryId: "cat1", versionId: "tbc", managers: { userIds: [], roleIds: [PUG] } });
                    try {
                        // open old roster: the manager role is an old entry, the switch passes
                        rosterStore.useFile(tempStoreFile("switch-managers-open.json"));
                        managed();
                        expect((await patch("/api/settings", body)).writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                        // closed old roster: the new one would bring the manager role back to life
                        rosterStore.useFile(tempStoreFile("switch-managers-closed.json"));
                        rosterStore.closeRoster(managed().id, { reason: "manual" });
                        settingsStore.saveConfig.mockClear();
                        const res = await patch("/api/settings", body);
                        expect(res.writeHead).toHaveBeenCalledWith(409, expect.any(Object));
                        expect(json(res).error).toMatchObject({ code: "pug_onboarding_role", message: expect.stringContaining("Roster Montag (Manager)") });
                        expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                    } finally {
                        rosterStore.useFile(null);
                    }
                });

                it("names the way out when switching back would reopen a roster with a PuG role (#930)", async () => {
                    const rosterStore = require("../../../../src/stores/roster/rosterStore");
                    const PUG = "500000000000000009";
                    rosterStore.useFile(tempStoreFile("switch-back-pug.json"));
                    settingsStore.getConfig.mockReturnValue({ ...BEFORE, pugRoles: { g1: { versions: { tbc: PUG }, classes: {} } } });
                    try {
                        // the Forever roster a former switch closed, its role became an onboarding role since
                        const back = rosterStore.createRoster({ guildId: "g1", name: "Forever Montag", categoryId: "cat1", versionId: "forever", roleIds: [PUG] });
                        rosterStore.closeRoster(back.id, { reason: "version_switch" });
                        const res = await patch("/api/settings", { categoryVersion: { cat1: "forever" } });
                        expect(res.writeHead).toHaveBeenCalledWith(409, expect.any(Object));
                        const { message } = json(res).error;
                        expect(message).toContain("Roster Forever Montag (Mitglied)");
                        expect(message).toContain("abgeschlossenen Roster „Forever Montag“");
                        expect(message).toContain("das Roster löschen (Voll-Admin)");
                        expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                    } finally {
                        rosterStore.useFile(null);
                    }
                });

                it("previews a switch for the dialog", async () => {
                    settingsStore.listRaidTemplates.mockReturnValue([{ id: "t-fe", name: "Onyxia", versionId: "forever" }, { id: "t-tbc", name: "Kara", versionId: "tbc" }]);
                    const res = await get("/api/settings/category-switch", { categoryId: "cat1", versionId: "forever" });
                    expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                    expect(json(res).data).toMatchObject({
                        categoryId: "cat1", name: "TBC Montag", switching: true, from: { id: "tbc" }, to: { id: "forever" },
                        upcoming: [], series: null, defaultTemplate: null, templates: [{ id: "t-fe", name: "Onyxia" }],
                    });
                    settingsStore.listRaidTemplates.mockReturnValue([]);
                    const bad = await get("/api/settings/category-switch", { categoryId: "cat1", versionId: "wotlk" });
                    expect(bad.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                    const none = await get("/api/settings/category-switch", { versionId: "forever" });
                    expect(none.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                });
            });

            it("forwards the Anthropic key only when sent, and never echoes it back", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                auth.checkCsrf.mockReturnValue(true);
                settingsStore.saveConfig.mockReturnValue({ guildId: "g1", anthropic: { apiKey: "sk-new", model: "claude-opus-5" } });

                const res = await patch("/api/settings", { anthropic: { model: " claude-opus-5 " } });
                expect(settingsStore.saveConfig).toHaveBeenCalledWith({ anthropic: { model: "claude-opus-5" } });
                expect(json(res).data.config.anthropic).toEqual({ model: "claude-opus-5", hasApiKey: true });
                expect(JSON.stringify(json(res))).not.toContain("sk-new");

                await patch("/api/settings", { anthropic: { apiKey: " sk-new ", model: "" } });
                expect(settingsStore.saveConfig).toHaveBeenLastCalledWith({ anthropic: { apiKey: "sk-new", model: "" } });
            });

            it("forwards the WCL v2 client secret only when sent (omit = keep, \"\" = clear), never echoing it", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                auth.checkCsrf.mockReturnValue(true);
                settingsStore.saveConfig.mockReturnValue({ guildId: "g1", warcraftlogsV2: { clientId: "wcl-id", clientSecret: "wcl-new" } });

                const res = await patch("/api/settings", { warcraftlogsV2: { clientId: " wcl-id " } });
                expect(settingsStore.saveConfig).toHaveBeenCalledWith({ warcraftlogsV2: { clientId: "wcl-id" } });
                expect(json(res).data.config.warcraftlogsV2).toEqual({ clientId: "wcl-id", hasClientSecret: true });
                expect(JSON.stringify(json(res))).not.toContain("wcl-new");

                await patch("/api/settings", { warcraftlogsV2: { clientId: "wcl-id", clientSecret: " wcl-new " } });
                expect(settingsStore.saveConfig).toHaveBeenLastCalledWith({ warcraftlogsV2: { clientId: "wcl-id", clientSecret: "wcl-new" } });

                await patch("/api/settings", { warcraftlogsV2: { clientSecret: "" } });
                expect(settingsStore.saveConfig).toHaveBeenLastCalledWith({ warcraftlogsV2: { clientSecret: "" } });
            });

            it("forwards the Twitch client secret only when sent (omit = keep, \"\" = clear), never echoing it", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                auth.checkCsrf.mockReturnValue(true);
                settingsStore.saveConfig.mockReturnValue({ guildId: "g1", twitch: { clientId: "tw-id", clientSecret: "tw-new" } });

                const res = await patch("/api/settings", { twitch: { clientId: " tw-id " } });
                expect(settingsStore.saveConfig).toHaveBeenCalledWith({ twitch: { clientId: "tw-id" } });
                expect(json(res).data.config.twitch).toEqual({ clientId: "tw-id", hasClientSecret: true, inUse: false, credentialsRejected: false });
                expect(JSON.stringify(json(res))).not.toContain("tw-new");

                await patch("/api/settings", { twitch: { clientId: "tw-id", clientSecret: " tw-new " } });
                expect(settingsStore.saveConfig).toHaveBeenLastCalledWith({ twitch: { clientId: "tw-id", clientSecret: "tw-new" } });

                await patch("/api/settings", { twitch: { clientSecret: "" } });
                expect(settingsStore.saveConfig).toHaveBeenLastCalledWith({ twitch: { clientSecret: "" } });
            });

            it("tells a full admin whether any server lists a streamer, whichever is active", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                auth.checkCsrf.mockReturnValue(true);
                settingsStore.saveConfig.mockReturnValueOnce({
                    guildId: "g1",
                    twitch: {},
                    serverSettings: { g1: {}, g2: { twitchStreamers: [{ login: "foo", channelId: "111111" }] } },
                });
                const used = await patch("/api/settings", { twitch: { clientId: "x" } });
                expect(json(used).data.config.twitch.inUse).toBe(true);
                expect(JSON.stringify(json(used).data.config.twitch)).not.toContain("foo");

                settingsStore.saveConfig.mockReturnValueOnce({
                    guildId: "g1", twitch: {}, serverSettings: { g1: { twitchStreamers: [] }, g2: {} },
                });
                const unused = await patch("/api/settings", { twitch: { clientId: "x" } });
                expect(json(unused).data.config.twitch.inUse).toBe(false);
            });

            it("tells a full admin that Twitch refused the credentials, as yes or no only", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                auth.checkCsrf.mockReturnValue(true);
                const saved = { guildId: "g1", twitch: { clientId: "tw-id", clientSecret: "tw-refused" } };
                settingsStore.saveConfig.mockReturnValueOnce(saved);
                mockCredentialsRejected.mockReturnValueOnce(true);

                const res = await patch("/api/settings", { twitch: { clientId: "tw-id" } });

                expect(mockCredentialsRejected).toHaveBeenCalledWith(expect.objectContaining({ twitch: saved.twitch }));
                expect(json(res).data.config.twitch.credentialsRejected).toBe(true);
                expect(JSON.stringify(json(res))).not.toContain("tw-refused");
            });

            it("gives a limited settings user no Twitch block, so no inUse either", async () => {
                auth.getUser.mockReturnValue({
                    id: "2", name: "Orga", isAdmin: false,
                    access: { ...emptyAccess(), settings: { read: true, write: true } },
                });
                auth.checkCsrf.mockReturnValue(true);
                settingsStore.saveConfig.mockReturnValueOnce({
                    guildId: "g1", twitch: { clientId: "x" }, serverSettings: { g2: { twitchStreamers: [{ login: "foo", channelId: "111111" }] } },
                });
                // "title" is no key a bound writer may send (#1073 part B) - here the roles count
                rolesCount();
                const res = await patch("/api/settings", { title: "x" });
                expect(json(res).data.config.twitch).toBeUndefined();
            });

            it("lets nobody but a full admin write the Twitch credentials", async () => {
                auth.getUser.mockReturnValue({
                    id: "2", name: "Orga", isAdmin: false,
                    access: { ...emptyAccess(), settings: { read: true, write: true } },
                });
                auth.checkCsrf.mockReturnValue(true);
                settingsStore.saveConfig.mockClear();

                const res = await patch("/api/settings", { twitch: { clientId: "x", clientSecret: "y" } });
                expect(res.writeHead).toHaveBeenCalledWith(403, expect.any(Object));
                expect(settingsStore.saveConfig).not.toHaveBeenCalled();
            });

            it("does not take a Twitch list through the settings patch", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                auth.checkCsrf.mockReturnValue(true);
                settingsStore.saveConfig.mockClear();

                await patch("/api/settings", { serverSettings: { g1: { twitchStreamers: [{ login: "foo", channelId: "111111" }] } } });
                expect(JSON.stringify(settingsStore.saveConfig.mock.calls)).not.toContain("twitchStreamers");
            });

            // #818: the GitHub token of the addon downloads follows the same contract.
            it("masks the GitHub token and forwards it only when sent (omit = keep, \"\" = clear)", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                auth.checkCsrf.mockReturnValue(true);
                settingsStore.getConfig.mockReturnValue({ guildId: "g1", github: { token: "github_pat_SECRET" } });
                const read = mockRes();
                await handle("/api/settings", { method: "GET" }, read);
                expect(json(read).data.config.github).toEqual({ hasToken: true });
                expect(JSON.stringify(json(read))).not.toContain("github_pat_SECRET");

                settingsStore.saveConfig.mockReturnValue({ guildId: "g1", github: { token: "github_pat_NEW" } });
                const res = await patch("/api/settings", { github: { token: " github_pat_NEW " } });
                expect(settingsStore.saveConfig).toHaveBeenLastCalledWith({ github: { token: "github_pat_NEW" } });
                expect(json(res).data.config.github).toEqual({ hasToken: true });
                expect(JSON.stringify(json(res))).not.toContain("github_pat_NEW");

                await patch("/api/settings", { github: { token: "" } });
                expect(settingsStore.saveConfig).toHaveBeenLastCalledWith({ github: { token: "" } });
                settingsStore.saveConfig.mockClear();
                await patch("/api/settings", { github: {}, hideOtherVersions: true });
                expect(settingsStore.saveConfig).toHaveBeenLastCalledWith({ hideOtherVersions: true });
            });

            it("saves the addon list whole, normalised, and refuses anything but a list", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                auth.checkCsrf.mockReturnValue(true);
                await patch("/api/settings", { addonDownloads: [
                    { name: "LevelHelper", repo: "https://github.com/mst1987/levelhelper", versions: ["forever", "x"], assets: "LevelHelper-*.zip",
                        curseforge: "https://legacy.curseforge.com/wow/addons/levelhelper/files" },
                    { name: "", repo: "a/b" },
                ] });
                // an edit: the list and the edit mark, so an emptied list may stay empty
                expect(settingsStore.saveConfig).toHaveBeenLastCalledWith({ addonDownloads: [expect.objectContaining({
                    id: "levelhelper", repo: "mst1987/levelhelper", versions: ["forever"], assets: ["LevelHelper-*.zip"], enabled: true,
                    curseforge: "https://www.curseforge.com/wow/addons/levelhelper",
                })], addonDownloadsCustomized: true });
                expect(settingsStore.saveConfig.mock.calls.at(-1)[0].addonDownloads).toHaveLength(1);
                settingsStore.saveConfig.mockClear();
                const res = await patch("/api/settings", { addonDownloads: "nope" });
                expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                expect(settingsStore.saveConfig).not.toHaveBeenCalled();
            });

            it("lets an admin empty the addon list on purpose, the last addon removed", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                auth.checkCsrf.mockReturnValue(true);
                await patch("/api/settings", { addonDownloads: [] });
                expect(settingsStore.saveConfig).toHaveBeenLastCalledWith({ addonDownloads: [], addonDownloadsCustomized: true });
            });

            it("never wipes the addon list from a save that carries it along with other settings", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                auth.checkCsrf.mockReturnValue(true);
                let res = await patch("/api/settings", { github: { token: "github_pat_NEW" }, addonDownloads: [] });
                expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                expect(json(res).error.code).toBe("invalid_addons");
                res = await patch("/api/settings", { hideOtherVersions: true, addonDownloads: [] });
                expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                expect(settingsStore.saveConfig).not.toHaveBeenCalled();
            });

            it("refuses a list of which no entry is an addon instead of storing it empty", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                auth.checkCsrf.mockReturnValue(true);
                const res = await patch("/api/settings", { addonDownloads: [{ name: "", repo: "" }, { id: "x" }] });
                expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                expect(settingsStore.saveConfig).not.toHaveBeenCalled();
            });

            it("saves the GitHub token without touching the addon list", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                auth.checkCsrf.mockReturnValue(true);
                await patch("/api/settings", { github: { token: "github_pat_NEW" } });
                const sent = settingsStore.saveConfig.mock.calls.at(-1)[0];
                expect(sent).toEqual({ github: { token: "github_pat_NEW" } });
                expect(sent).not.toHaveProperty("addonDownloads");
            });

            it("restores the default addons on \"Standard wiederherstellen\" and clears the edit mark", async () => {
                const { defaultAddons } = require("../../../../src/services/addons/addonConfig");
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                auth.checkCsrf.mockReturnValue(true);
                await patch("/api/settings", { addonDownloadsReset: true });
                expect(settingsStore.saveConfig).toHaveBeenLastCalledWith({ addonDownloads: defaultAddons(), addonDownloadsCustomized: false });
                settingsStore.saveConfig.mockClear();
                // the edit mark cannot be set from outside
                await patch("/api/settings", { addonDownloadsCustomized: true });
                expect(settingsStore.saveConfig.mock.calls.at(-1)[0]).toEqual({});
            });

            describe("addon emojis after a saved list", () => {
                const { afterAddonListSaved } = require("../../../../src/services/addons/addonCenter");
                const flush = () => new Promise((resolve) => setImmediate(resolve));
                beforeEach(() => {
                    auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                    auth.checkCsrf.mockReturnValue(true);
                });

                it("syncs the addon emojis in the background after a saved list and after a reset", async () => {
                    let res = await patch("/api/settings", { addonDownloads: [{ name: "CraftHelper", repo: "mst1987/crafthelper", icon: "trade_blacksmithing" }] });
                    expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                    await flush();
                    expect(afterAddonListSaved).toHaveBeenCalledTimes(1);
                    // the hook gets the config as saved (what saveConfig returned), the new list in it
                    const { config } = afterAddonListSaved.mock.calls[0][0];
                    const call = settingsStore.saveConfig.mock.calls.length - 1;
                    expect(config).toBe(settingsStore.saveConfig.mock.results[call].value);
                    expect(settingsStore.saveConfig.mock.calls[call][0].addonDownloads).toEqual([expect.objectContaining({ name: "CraftHelper", icon: "trade_blacksmithing" })]);
                    res = await patch("/api/settings", { addonDownloadsReset: true });
                    expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                    await flush();
                    expect(afterAddonListSaved).toHaveBeenCalledTimes(2);
                });

                it("never waits for the sync and never fails the save over it", async () => {
                    afterAddonListSaved.mockImplementationOnce(() => new Promise(() => {}));
                    let res = await patch("/api/settings", { addonDownloads: [] });
                    expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                    afterAddonListSaved.mockRejectedValueOnce(new Error("Missing Access"));
                    res = await patch("/api/settings", { addonDownloads: [] });
                    expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                    afterAddonListSaved.mockImplementationOnce(() => { throw new Error("sync"); });
                    res = await patch("/api/settings", { addonDownloadsReset: true });
                    expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                    await flush();
                    expect(afterAddonListSaved).toHaveBeenCalledTimes(3);
                });

                it("leaves the emojis alone on a refused list and on other settings", async () => {
                    await patch("/api/settings", { hideOtherVersions: true, addonDownloads: [] });
                    await patch("/api/settings", { addonDownloads: [{ name: "", repo: "" }] });
                    await patch("/api/settings", { github: { token: "github_pat_NEW" } });
                    await flush();
                    expect(afterAddonListSaved).not.toHaveBeenCalled();
                });
            });

            it("keeps the GitHub token and the addon list from a non-admin settings user", async () => {
                auth.getUser.mockReturnValue({
                    id: "7", name: "Bob", isAdmin: false,
                    access: { ...emptyAccess(), settings: { read: true, write: true } },
                });
                auth.checkCsrf.mockReturnValue(true);
                settingsStore.getConfig.mockReturnValue({ guildId: "g1", github: { token: "github_pat_SECRET" }, addonDownloads: [{ id: "a" }] });
                const read = mockRes();
                await handle("/api/settings", { method: "GET" }, read);
                expect(json(read).data.config).not.toHaveProperty("github");
                expect(json(read).data.config).not.toHaveProperty("addonDownloads");
                let res = await patch("/api/settings", { github: { token: "mine" } });
                expect(res.writeHead).toHaveBeenCalledWith(403, expect.any(Object));
                res = await patch("/api/settings", { addonDownloads: [] });
                expect(res.writeHead).toHaveBeenCalledWith(403, expect.any(Object));
                res = await patch("/api/settings", { addonDownloadsReset: true });
                expect(res.writeHead).toHaveBeenCalledWith(403, expect.any(Object));
                expect(settingsStore.saveConfig).not.toHaveBeenCalled();
            });

            it("stores the loot tool per category, dropping anything but the two known tools", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                auth.checkCsrf.mockReturnValue(true);

                await patch("/api/settings", {
                    categoryLootTool: { cat1: "gargul", cat2: "rclc", cat3: "", cat4: "nonsense", "  ": "gargul" },
                });

                expect(settingsStore.saveConfig).toHaveBeenCalledWith({
                    categoryLootTool: { cat1: "gargul", cat2: "rclc", cat3: "", cat4: "" },
                });
            });

            // #952: the top items are saved per server and version over /api/settings/top-items -
            // the settings PATCH no longer takes a global list.
            it("refuses a global top-item list with 400 moved and saves nothing", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                auth.checkCsrf.mockReturnValue(true);
                const res = await patch("/api/settings", { topItems: [{ id: 30883, name: "Kalter Fels" }], categorySheets: {} });
                expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                expect(json(res).error.code).toBe("moved");
                expect(settingsStore.saveConfig).not.toHaveBeenCalled();
            });

            it("never hands the old global list (topItemsLegacy) to the browser", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                auth.checkCsrf.mockReturnValue(true);
                const legacyConfig = { guildId: "g1", topItemsLegacy: [{ id: 32837, name: "Warglaive of Azzinoth" }], categorySheets: {} };
                settingsStore.getConfig.mockReturnValue(legacyConfig);
                settingsStore.saveConfig.mockReturnValue(legacyConfig);
                const res = mockRes();
                await handle("/api/settings", { method: "GET" }, res);
                expect(json(res).data.config).not.toHaveProperty("topItemsLegacy");
                const saved = await patch("/api/settings", { categorySheets: {} });
                expect(JSON.stringify(json(saved))).not.toContain("topItemsLegacy");
                expect(publicConfig({ topItemsLegacy: [] })).toEqual({});
            });

            it("refuses a malformed categoryLootTool instead of storing it (#1073 part B)", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                auth.checkCsrf.mockReturnValue(true);
                const res = await patch("/api/settings", { categoryLootTool: "nope" });
                expect([res.writeHead.mock.calls[0][0], json(res).error.code]).toEqual([400, "invalid_category_map"]);
                expect(settingsStore.saveConfig).not.toHaveBeenCalled();
            });

            // A category sheet is rendered as an <a href> and posted to Discord, so
            // only a real http(s) link survives; everything else is stored as "",
            // which the settings store then drops (= no sheet assigned).
            it("stores a category sheet only when its url is an http(s) link", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                auth.checkCsrf.mockReturnValue(true);

                await patch("/api/settings", {
                    categorySheets: {
                        cat1: { url: " https://docs.google.com/spreadsheets/d/x ", name: " SSC/TK " },
                        cat2: { url: "javascript:alert(1)", name: "böse" },
                        cat3: { url: "", name: "" },
                        "  ": { url: "https://x", name: "" },
                    },
                });

                expect(settingsStore.saveConfig).toHaveBeenCalledWith({
                    categorySheets: {
                        cat1: { url: "https://docs.google.com/spreadsheets/d/x", name: "SSC/TK" },
                        cat2: { url: "", name: "böse" },
                        cat3: { url: "", name: "" },
                    },
                });
            });

            it("refuses a malformed categorySheets instead of storing it (#1073 part B)", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                auth.checkCsrf.mockReturnValue(true);
                const res = await patch("/api/settings", { categorySheets: "nope" });
                expect([res.writeHead.mock.calls[0][0], json(res).error.code]).toEqual([400, "invalid_category_map"]);
                expect(settingsStore.saveConfig).not.toHaveBeenCalled();
            });

            it("omits blizzard entirely when not present in the body, keeping the stored secret", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                auth.checkCsrf.mockReturnValue(true);

                await patch("/api/settings", { hideOtherVersions: true });

                expect(settingsStore.saveConfig).toHaveBeenCalledWith({ hideOtherVersions: true });
            });

            it("forwards the Battle.net client secret only when sent (omit = keep, \"\" = clear), never echoing it", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                auth.checkCsrf.mockReturnValue(true);
                settingsStore.saveConfig.mockReturnValue({ guildId: "g1", blizzard: { clientId: "bz-id", clientSecret: "bz-new", region: "eu" } });

                // the secret left out: the stored one stays; unknown fields are dropped, and so is
                // the realm - it is per game version since #542 (versionSettings)
                const res = await patch("/api/settings", { blizzard: { clientId: " bz-id ", region: "EU ", realmSlug: "thunderstrike", namespace: "", hasClientSecret: true, bogus: 1 } });
                expect(settingsStore.saveConfig).toHaveBeenCalledWith({ blizzard: { clientId: "bz-id" } });
                expect(json(res).data.config.blizzard).toEqual({ clientId: "bz-id", region: "eu", hasClientSecret: true });
                expect(JSON.stringify(json(res))).not.toContain("bz-new");

                await patch("/api/settings", { blizzard: { clientId: "bz-id", clientSecret: " bz-new " } });
                expect(settingsStore.saveConfig).toHaveBeenLastCalledWith({ blizzard: { clientId: "bz-id", clientSecret: "bz-new" } });

                await patch("/api/settings", { blizzard: { clientSecret: "" } });
                expect(settingsStore.saveConfig).toHaveBeenLastCalledWith({ blizzard: { clientSecret: "" } });
            });

            it("normalises rolePermissions before saving them", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                auth.checkCsrf.mockReturnValue(true);
                activeGuildFor.mockReturnValue("guild-1");
                settingsStore.getConfig.mockReturnValue(knownServers("guild-1"));

                await patch("/api/settings", { serverSettingsGuildId: "guild-1",
                    rolePermissions: {
                        role1: { raids: { write: true }, unknownArea: { read: true } },
                        role2: { cla: { read: false, write: false } },
                    },
                });

                expect(settingsStore.saveConfig).toHaveBeenCalledWith({ serverSettings: { "guild-1": {
                    // write implied read, the unknown area and the empty role dropped
                    rolePermissions: { role1: { raids: { read: true, write: true } } },
                } } });
            });

            it("normalises the base access before saving it", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                auth.checkCsrf.mockReturnValue(true);
                activeGuildFor.mockReturnValue("guild-1");
                settingsStore.getConfig.mockReturnValue(knownServers("guild-1"));

                await patch("/api/settings", { serverSettingsGuildId: "guild-1",
                    baseAccess: { loot: { read: true }, history: { write: true }, nonsense: { read: true }, cla: { read: false } },
                });

                expect(settingsStore.saveConfig).toHaveBeenCalledWith({ serverSettings: { "guild-1": {
                    // write implied read; the unknown area and the empty grant dropped
                    baseAccess: { loot: { read: true, write: false }, history: { read: true, write: true } },
                } } });
            });

            it("saves which roles count as orga, trimmed - and only for a full admin", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                auth.checkCsrf.mockReturnValue(true);
                activeGuildFor.mockReturnValue("guild-1");
                settingsStore.getConfig.mockReturnValue(knownServers("guild-1"));
                await patch("/api/settings", { serverSettingsGuildId: "guild-1", orgaRoleIds: [" r-lead ", "", "r-officer"] });
                expect(settingsStore.saveConfig).toHaveBeenCalledWith({ serverSettings: { "guild-1": { orgaRoleIds: ["r-lead", "r-officer"] } } });

                settingsStore.saveConfig.mockClear();
                auth.getUser.mockReturnValue({ id: "7", name: "Bob", isAdmin: false, access: { ...emptyAccess(), settings: { read: true, write: true } } });
                const res = await patch("/api/settings", { serverSettingsGuildId: "guild-1", orgaRoleIds: ["r-mo"] });
                // a settings writer must not make their own raider role orga
                expect(res.writeHead).toHaveBeenCalledWith(403, expect.any(Object));
                expect(settingsStore.saveConfig).not.toHaveBeenCalled();
            });

            it("refuses a role of the PuG onboarding as orga role, keeps an old entry (#930)", async () => {
                const rosterStore = require("../../../../src/stores/roster/rosterStore");
                jest.spyOn(rosterStore, "listRosters").mockReturnValue([]);
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                auth.checkCsrf.mockReturnValue(true);
                activeGuildFor.mockReturnValue("guild-1");
                const pugRoles = { g1: { versions: { tbc: "r-pug-tbc" }, classes: { Mage: "r-pug-mage" } } };
                settingsStore.getConfig.mockReturnValue({ ...knownServers("guild-1"), pugRoles, serverSettings: { "guild-1": { orgaRoleIds: ["r-pug-tbc"] } } });
                try {
                    const res = await patch("/api/settings", { serverSettingsGuildId: "guild-1", orgaRoleIds: ["r-pug-tbc", "r-pug-mage"] });
                    expect(res.writeHead).toHaveBeenCalledWith(409, expect.any(Object));
                    expect(json(res)).toMatchObject({ error: { code: "pug_onboarding_role", message: expect.stringContaining("Orga-Rolle") } });
                    expect(json(res).error.message).toContain("Magier");
                    expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                    // the old orga entry does not block another save
                    await patch("/api/settings", { serverSettingsGuildId: "guild-1", orgaRoleIds: ["r-pug-tbc", "r-lead"] });
                    expect(settingsStore.saveConfig).toHaveBeenCalledWith({ serverSettings: { "guild-1": { orgaRoleIds: ["r-pug-tbc", "r-lead"] } } });
                } finally {
                    settingsStore.getConfig.mockReturnValue({});
                    rosterStore.listRosters.mockRestore();
                }
            });

            it("refuses raising an onboarding role's area right and a new role-sync pair (#930)", async () => {
                const rosterStore = require("../../../../src/stores/roster/rosterStore");
                jest.spyOn(rosterStore, "listRosters").mockReturnValue([]);
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                auth.checkCsrf.mockReturnValue(true);
                activeGuildFor.mockReturnValue("guild-1");
                const R = "300000000000000001";
                const sync = (toRoleId) => ({ fromGuildId: "100000000000000001", fromRoleId: R, toGuildId: "100000000000000002", toRoleId, direction: "both" });
                settingsStore.getConfig.mockReturnValue({
                    ...knownServers("guild-1"),
                    pugRoles: { "100000000000000001": { versions: { tbc: R }, classes: {} } },
                    rolePermissions: { [R]: { raids: { read: true, write: false } } },
                    roleSync: [sync("300000000000000002")],
                });
                try {
                    const res = await patch("/api/settings", { serverSettingsGuildId: "guild-1", rolePermissions: { [R]: { raids: { read: true, write: true } } } });
                    expect(res.writeHead).toHaveBeenCalledWith(409, expect.any(Object));
                    expect(json(res).error.message).toContain("Bereichsrecht raids (schreiben)");
                    const res2 = await patch("/api/settings", { roleSync: [sync("300000000000000002"), sync("300000000000000003")] });
                    expect(res2.writeHead).toHaveBeenCalledWith(409, expect.any(Object));
                    expect(json(res2).error.message).toContain("mit Rolle 300000000000000003");
                    expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                } finally {
                    settingsStore.getConfig.mockReturnValue({});
                    rosterStore.listRosters.mockRestore();
                }
            });

            // Otherwise a role with write access to "Einstellungen" could grant
            // itself (or anyone) full admin.
            it("refuses adminRoleIds/rolePermissions from a non-admin settings user", async () => {
                auth.getUser.mockReturnValue({
                    id: "7", name: "Bob", isAdmin: false,
                    access: { ...emptyAccess(), settings: { read: true, write: true } },
                });
                auth.checkCsrf.mockReturnValue(true);
                activeGuildFor.mockReturnValue("guild-1");

                const res = await patch("/api/settings", { serverSettingsGuildId: "guild-1", rolePermissions: { role1: { raids: { write: true } } } });

                expect(res.writeHead).toHaveBeenCalledWith(403, expect.any(Object));
                expect(settingsStore.saveConfig).not.toHaveBeenCalled();
            });

            // #1073: the mark decides whether roles count for what all servers share, and a server admin
            // gives himself any role, so neither a settings role nor the rank may touch it.
            it.each([
                ["a settings role", {}],
                ["the server-admin rank", { isServerAdmin: true, serverAdminOf: ["guild-1"] }],
            ])("refuses the mark of a trusted server from %s", async (_who, rank) => {
                auth.getUser.mockReturnValue({
                    id: "7", name: "Bob", isAdmin: false, ...rank,
                    access: { ...emptyAccess(), settings: { read: true, write: true } },
                });
                auth.checkCsrf.mockReturnValue(true);
                activeGuildFor.mockReturnValue("guild-1");

                const res = await patch("/api/settings", { trustedServers: { "guild-1": true } });

                expect(res.writeHead).toHaveBeenCalledWith(403, expect.any(Object));
                expect(settingsStore.saveConfig).not.toHaveBeenCalled();
            });

            // The base access applies to everyone at once, so it is guarded like the
            // rest of the access config.
            it("refuses a baseAccess change from a non-admin settings user", async () => {
                auth.getUser.mockReturnValue({
                    id: "7", name: "Bob", isAdmin: false,
                    access: { ...emptyAccess(), settings: { read: true, write: true } },
                });
                auth.checkCsrf.mockReturnValue(true);
                activeGuildFor.mockReturnValue("guild-1");

                const res = await patch("/api/settings", { serverSettingsGuildId: "guild-1", baseAccess: { settings: { write: true } } });

                expect(res.writeHead).toHaveBeenCalledWith(403, expect.any(Object));
                expect(settingsStore.saveConfig).not.toHaveBeenCalled();
            });

            // The client hides the Anthropic and Warcraft Logs sections from that
            // user (adminOnly); the server has to refuse them just the same.
            it("refuses the Anthropic and Warcraft Logs credentials from a non-admin settings user", async () => {
                auth.getUser.mockReturnValue({
                    id: "7", name: "Bob", isAdmin: false,
                    access: { ...emptyAccess(), settings: { read: true, write: true } },
                });
                auth.checkCsrf.mockReturnValue(true);

                let res = await patch("/api/settings", { hideOtherVersions: true, anthropic: { apiKey: "sk-mine" } });
                expect(res.writeHead).toHaveBeenCalledWith(403, expect.any(Object));
                res = await patch("/api/settings", { warcraftlogsV2: { clientId: "x", clientSecret: "y" } });
                expect(res.writeHead).toHaveBeenCalledWith(403, expect.any(Object));
                // even an empty block is a touch — it would clear the model / client id
                res = await patch("/api/settings", { anthropic: {} });
                expect(res.writeHead).toHaveBeenCalledWith(403, expect.any(Object));
                expect(settingsStore.saveConfig).not.toHaveBeenCalled();
            });

            it("still lets that user save ordinary settings of the server", async () => {
                // #957: hideOtherVersions and blizzard are shared by every server
                // now and need a full admin (SHARED_WRITE_KEYS) - see the block below
                auth.getUser.mockReturnValue({
                    id: "7", name: "Bob", isAdmin: false,
                    access: { ...emptyAccess(), settings: { read: true, write: true } },
                });
                auth.checkCsrf.mockReturnValue(true);

                await patch("/api/settings", { categorySheets: {} });

                expect(settingsStore.saveConfig).toHaveBeenCalledWith(expect.objectContaining({ categorySheets: {} }));
            });
        });

        describe("POST /api/settings/raidsheets", () => {
            it("returns 400 when the name is missing", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                auth.checkCsrf.mockReturnValue(true);
                const res = await post("/api/settings/raidsheets", { spreadsheetId: "abc" });
                expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                expect(settingsStore.saveRaidsheet).not.toHaveBeenCalled();
            });

            it("saves the raidsheet and returns it", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                auth.checkCsrf.mockReturnValue(true);
                settingsStore.saveRaidsheet.mockReturnValue({ id: "s1", name: "Tier 4/5" });

                const res = await post("/api/settings/raidsheets", { name: "Tier 4/5" });

                expect(settingsStore.saveRaidsheet).toHaveBeenCalledWith({ name: "Tier 4/5" });
                expect(res.writeHead).toHaveBeenCalledWith(201, expect.any(Object));
                expect(json(res)).toEqual({ data: { id: "s1", name: "Tier 4/5" } });
            });
        });

        describe("POST /api/settings/raidsheets/delete", () => {
            it("returns 404 when nothing was removed", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                auth.checkCsrf.mockReturnValue(true);
                settingsStore.deleteRaidsheet.mockReturnValue(false);
                const res = await post("/api/settings/raidsheets/delete", { id: "s1" });
                expect(res.writeHead).toHaveBeenCalledWith(404, expect.any(Object));
            });

            it("deletes and returns the id on success", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                auth.checkCsrf.mockReturnValue(true);
                settingsStore.deleteRaidsheet.mockReturnValue(true);
                const res = await post("/api/settings/raidsheets/delete", { id: "s1" });
                expect(settingsStore.deleteRaidsheet).toHaveBeenCalledWith("s1");
                expect(json(res)).toEqual({ data: { id: "s1" } });
            });
        });

        describe("PATCH /api/settings versionSettings (#542)", () => {
            beforeEach(() => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                auth.checkCsrf.mockReturnValue(true);
                settingsStore.listRaidsheets.mockReturnValue([{ id: "tier45", name: "Tier 4/5" }]);
                settingsStore.saveConfig.mockReturnValue({ guildId: "g1" });
            });

            it("forwards only the versions and fields sent, normalised", async () => {
                const res = await patch("/api/settings", { versionSettings: {
                    forever: { blizzardRegion: "EU", blizzardRealmSlug: "Everlook", wowheadPath: "", raidsheetId: "tier45" },
                    tbc: { armoryUrlTemplate: "https://armory.test/{char}" },
                    wotlk: { wowheadPath: "wotlk" },
                } });
                expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                expect(settingsStore.saveConfig).toHaveBeenCalledWith({ versionSettings: {
                    forever: { blizzardRegion: "eu", blizzardRealmSlug: "everlook", wowheadPath: "", raidsheetId: "tier45" },
                    tbc: { armoryUrlTemplate: "https://armory.test/{char}" },
                } });
            });

            it("refuses a value it would have to throw away, naming the version", async () => {
                const res = await patch("/api/settings", { versionSettings: { forever: { armoryUrlTemplate: "https://armory.test/no-placeholder" } } });
                expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                expect(json(res).error).toEqual({ code: "invalid_version_settings", message: "WoW Forever: armoryUrlTemplate ist ungültig." });
                expect(settingsStore.saveConfig).not.toHaveBeenCalled();
            });

            // --- per-server overrides (#923) ---
            describe("per-server overrides on the active server (#923)", () => {
                const ACTIVE = "111111111111111111";
                const OTHER = "222222222222222222";
                beforeEach(() => {
                    activeGuildFor.mockReturnValue(ACTIVE);
                    settingsStore.getConfig.mockReturnValue(knownServers(ACTIVE));
                });
                afterEach(() => {
                    activeGuildFor.mockReturnValue("");
                    settingsStore.getConfig.mockReturnValue({});
                });

                it("stores the active server's own armory/log templates and realm per version, cleaned", async () => {
                    const res = await patch("/api/settings", { serverSettingsGuildId: ACTIVE, versionOverrides: {
                        tbc: { armoryUrlTemplate: " https://own.test/{char} ", wclUrlTemplate: "", wowheadPath: "classic" },
                        forever: { blizzardRealmSlug: "Everlook", blizzardRegion: "us" },
                        wotlk: {},
                    } });
                    expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                    expect(settingsStore.saveConfig).toHaveBeenCalledWith({ serverSettings: {
                        [ACTIVE]: { versionOverrides: {
                            tbc: { armoryUrlTemplate: "https://own.test/{char}" },
                            forever: { blizzardRealmSlug: "everlook", blizzardRegion: "us" },
                        } },
                    } });
                });

                it("refuses an invalid server template with invalid_version_settings and stores nothing", async () => {
                    const res = await patch("/api/settings", { serverSettingsGuildId: ACTIVE, versionOverrides: { forever: { wclUrlTemplate: "https://wcl.test/no-placeholder" } } });
                    expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                    expect(json(res).error).toEqual({ code: "invalid_version_settings", message: "WoW Forever: wclUrlTemplate ist ungültig." });
                    expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                });

                it("refuses with 409 when the session switched to another server since the page loaded", async () => {
                    for (const sent of [{ serverSettingsGuildId: OTHER }, {}]) {
                        const res = await patch("/api/settings", { ...sent, versionOverrides: { tbc: { armoryUrlTemplate: "https://x.test/{char}" } } });
                        expect(res.writeHead).toHaveBeenCalledWith(409, expect.any(Object));
                        expect(json(res).error.code).toBe("server_switched");
                    }
                    expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                });

                it("needs an active server (no first-server fallback)", async () => {
                    activeGuildFor.mockReturnValue("");
                    const res = await patch("/api/settings", { serverSettingsGuildId: "", versionOverrides: {} });
                    expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                    expect(json(res).error.code).toBe("no_active_server");
                    expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                });

                it("never writes another server's block sent as serverSettings", async () => {
                    const res = await patch("/api/settings", { serverSettings: { [OTHER]: { versionOverrides: { tbc: { armoryUrlTemplate: "https://x.test/{char}" } } } } });
                    expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                    const saved = settingsStore.saveConfig.mock.calls.map((c) => c[0]);
                    expect(saved.some((p) => p && p.serverSettings)).toBe(false);
                });

                it("goes next to the server's other keys in one PATCH", async () => {
                    const res = await patch("/api/settings", { serverSettingsGuildId: ACTIVE, logChannels: [], versionOverrides: { tbc: { wclUrlTemplate: "https://wcl.test/{char}" } } });
                    expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                    expect(settingsStore.saveConfig.mock.calls[0][0].serverSettings[ACTIVE]).toEqual({
                        logChannels: [], versionOverrides: { tbc: { wclUrlTemplate: "https://wcl.test/{char}" } },
                    });
                });
            });
            // --- end per-server overrides (#923) ---

            it("takes a version colour as lower-case #rrggbb, an empty one resets it, a bad one is refused", async () => {
                const ok = await patch("/api/settings", { versionSettings: { forever: { color: "#AA3377" }, tbc: { color: "" } } });
                expect(ok.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                expect(settingsStore.saveConfig).toHaveBeenCalledWith({ versionSettings: { forever: { color: "#aa3377" }, tbc: { color: "" } } });
                settingsStore.saveConfig.mockClear();
                const bad = await patch("/api/settings", { versionSettings: { forever: { color: "blue" } } });
                expect(bad.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                expect(json(bad).error.message).toBe("WoW Forever: color ist ungültig.");
                expect(settingsStore.saveConfig).not.toHaveBeenCalled();
            });

            it("refuses a raidsheet nobody has", async () => {
                const res = await patch("/api/settings", { versionSettings: { tbc: { raidsheetId: "gone" } } });
                expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                expect(json(res).error.message).toBe("TBC Anniversary: Raidsheet nicht gefunden.");
            });

            it("takes the features switched off as a list of known ids, in the matrix order (#761)", async () => {
                const res = await patch("/api/settings", { versionSettings: { tbc: { disabled: ["softres", "logcheck", "logcheck"] }, forever: { disabled: [] } } });
                expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                expect(settingsStore.saveConfig).toHaveBeenCalledWith({ versionSettings: { tbc: { disabled: ["logcheck", "softres"] }, forever: { disabled: [] } } });
            });

            it("drops the removed dungeon best times from an old tab's list without an error (13.12.2026)", async () => {
                const res = await patch("/api/settings", { versionSettings: { forever: { disabled: ["dungeonTimes", "softres"] } } });
                expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                expect(settingsStore.saveConfig).toHaveBeenCalledWith({ versionSettings: { forever: { disabled: ["softres"] } } });
            });

            it("refuses an unknown feature or a list that is none, naming the version (#761)", async () => {
                const unknown = await patch("/api/settings", { versionSettings: { tbc: { disabled: ["logcheck", "teleport"] } } });
                expect(unknown.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                expect(json(unknown).error).toEqual({ code: "invalid_version_settings", message: "TBC Anniversary: unbekannte Funktion „teleport“." });
                const notAList = await patch("/api/settings", { versionSettings: { forever: { disabled: "logcheck" } } });
                expect(json(notAList).error.message).toBe("WoW Forever: disabled ist ungültig.");
                expect(settingsStore.saveConfig).not.toHaveBeenCalled();
            });
        });

        describe("GET /api/settings/item-search", () => {
            it("returns 401 for an anonymous caller", async () => {
                auth.getUser.mockReturnValue(null);
                const res = await get("/api/settings/item-search", { q: "krone" });
                expect(res.writeHead).toHaveBeenCalledWith(401, expect.any(Object));
                expect(wowhead.searchItems).not.toHaveBeenCalled();
            });

            it("proxies the top-item search to wowhead.searchItems, defaulting to tbc", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                wowhead.searchItems.mockResolvedValue([{ id: 30883, name: "Kalter Fels" }]);
                const res = await get("/api/settings/item-search", { q: "kalter" });
                // no edition asked: the Wowhead path of the main version (#542)
                expect(wowhead.searchItems).toHaveBeenCalledWith("kalter", { edition: "", path: "tbc" });
                expect(json(res)).toEqual({ data: { items: [{ id: 30883, name: "Kalter Fels" }] } });
            });

            it("searches nothing while the main version has no Wowhead path, and honours an edition asked for", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                settingsStore.getConfig.mockReturnValue({ mainVersion: "forever", versionSettings: {} });
                const res = await get("/api/settings/item-search", { q: "kalter" });
                expect(wowhead.searchItems).not.toHaveBeenCalled();
                expect(json(res)).toEqual({ data: { items: [] } });
                await get("/api/settings/item-search", { q: "kalter", edition: "classic" });
                expect(wowhead.searchItems).toHaveBeenCalledWith("kalter", { edition: "classic", path: "" });
            });
        });
    });

    describe("handlers called directly", () => {
        const ADMIN = { id: "1", name: "Admin", isAdmin: true };

        beforeEach(() => {
            jest.clearAllMocks();
            requireAdmin.mockReturnValue(ADMIN);
            requireFullAdmin.mockReturnValue(ADMIN);
            activeGuildFor.mockReturnValue("g1");
            settingsStore.listRaidTemplates.mockReturnValue([{ id: "k1", name: "Kara", versionId: "tbc", size: 10, composition: { tank: 2, healer: 3 } }]);
            discord.getClient.mockReset().mockReturnValue(null);
            discord.getGuild.mockReset().mockReturnValue(null);
        });

        describe("GET /api/settings for the redesigned page", () => {
            it("lists the text channels so the module fields can pick one by name", async () => {
                discord.listTextChannels.mockReturnValue([{ id: "c1", name: "log-uploads", category: "Raids" }]);
                const res = mockRes();
                await getSettings({}, res);
                expect(discord.listTextChannels).toHaveBeenCalledWith("g1");
                expect(body(res).channels).toEqual([{ id: "c1", name: "log-uploads", category: "Raids" }]);
            });

            it("reports the bot as online with the guild name when the client is ready", async () => {
                discord.getClient.mockReturnValue({ isReady: () => true, readyTimestamp: 1700000000000 });
                discord.getGuild.mockReturnValue({ name: "Pulse" });
                const res = mockRes();
                await getSettings({}, res);
                expect(body(res).bot).toEqual({ online: true, readySince: 1700000000000, guildName: "Pulse" });
            });

            it("reads a missing or broken client as offline instead of failing the page", async () => {
                const res = mockRes();
                await getSettings({}, res);
                expect(body(res).bot).toEqual({ online: false, readySince: 0, guildName: "" });

                discord.getClient.mockImplementation(() => { throw new Error("boom"); });
                const res2 = mockRes();
                await getSettings({}, res2);
                expect(body(res2).bot.online).toBe(false);
            });

            it("names what the bot lacks for temporary voice channels, per Discord category", async () => {
                const { PermissionsBitField } = require("discord.js");
                const F = PermissionsBitField.Flags;
                const me = { permissions: new PermissionsBitField([F.ManageChannels, F.MoveMembers, F.ManageRoles]) };
                const parent = { permissionsFor: () => new PermissionsBitField([F.ManageChannels]) };
                discord.getGuild.mockReturnValue({ name: "Pulse", members: { me }, channels: { cache: new Map([["p1", parent]]) } });
                discord.listCategories.mockReturnValue([{ id: "p1", name: "Raids" }]);
                const res = mockRes();
                await getSettings({}, res);
                expect(body(res).tempVoiceRights).toEqual({ "": [], p1: ["MoveMembers", "ManageRoles"] });
                // the bot not on the server: nothing known
                discord.getGuild.mockReturnValue(null);
                const res2 = mockRes();
                await getSettings({}, res2);
                expect(body(res2).tempVoiceRights).toBeNull();
            });
        });

        describe("default raid template per category (#266)", () => {
            it("lists the raid templates for the select, names only", async () => {
                const res = mockRes();
                await getSettings({}, res);
                expect(body(res).raidTemplates).toEqual([{ id: "k1", name: "Kara", versionId: "tbc", size: 10 }]);
            });

            it("stores the map, dropping an id no template has", async () => {
                settingsStore.getRaidTemplate.mockImplementation((_guildId, id) => (id === "k1" ? { id: "k1" } : null));
                readJsonBody.mockResolvedValue({ categoryRaidTemplate: { c1: "k1", c2: "gone" } });
                await updateSettings({ headers: {} }, mockRes());
                expect(settingsStore.saveConfig).toHaveBeenCalledWith({ categoryRaidTemplate: { c1: "k1" } });
                settingsStore.getRaidTemplate.mockReset();
            });

            it("looks the template up on the server, a copy's old id becoming the copy's own (#1076)", async () => {
                settingsStore.getRaidTemplate.mockImplementation((guildId, id) => (guildId === "g1" && id === "origin" ? { id: "copy-on-g1" } : null));
                readJsonBody.mockResolvedValue({ categoryRaidTemplate: { c1: "origin", c2: "of-another-server" } });
                await updateSettings({ headers: {} }, mockRes());
                expect(settingsStore.saveConfig).toHaveBeenCalledWith({ categoryRaidTemplate: { c1: "copy-on-g1" } });
                settingsStore.getRaidTemplate.mockReset();
            });
        });

        describe("characters per signup per category", () => {
            beforeEach(() => {
                settingsStore.getConfig.mockReturnValue({});
                settingsStore.saveConfig.mockImplementation((partial) => ({ ...partial }));
            });

            it("keeps 1..8 per category (clamped, 8 = back to the default), drops what is no number", async () => {
                readJsonBody.mockResolvedValue({ categorySignupCharacters: { pug: 3, guild: "8", many: 25, zero: 0, bad: "x", " ": 2 } });
                await updateSettings({ headers: {} }, mockRes());
                expect(settingsStore.saveConfig).toHaveBeenCalledWith({ categorySignupCharacters: { pug: 3, guild: 8, many: 8, zero: 1 } });
            });
        });

        describe("the language of a category's posts", () => {
            const languageChange = require("../../../../src/services/discord/languageChange");
            beforeEach(() => {
                // the store answers what was saved (earlier tests leave fixed answers behind)
                settingsStore.getConfig.mockReturnValue({});
                settingsStore.saveConfig.mockImplementation((partial) => ({ ...partial }));
            });

            it("stores de/en per category, \"\" for back to the server language, and redraws the posts", async () => {
                readJsonBody.mockResolvedValue({ categoryLanguage: { pug: "en", guild: "DE", other: "server" } });
                await updateSettings({ headers: {} }, mockRes());
                expect(settingsStore.saveConfig).toHaveBeenCalledWith({ categoryLanguage: { pug: "en", guild: "de", other: "" } });
                expect(languageChange.afterServerLangChange).toHaveBeenCalledTimes(1);
            });

            it("passes attendance settings per category whole, defaults filled in", async () => {
                // any whole number from 1 to 50 is kept, anything else becomes the default 11
                readJsonBody.mockResolvedValue({ categoryAttendance: {
                    pug: { show: false, window: "8" }, " ": { show: false }, guild: { window: 3 }, many: { window: 51 }, zero: { window: 0 },
                } });
                await updateSettings({ headers: {} }, mockRes());
                expect(settingsStore.saveConfig).toHaveBeenCalledWith({ categoryAttendance: {
                    pug: { show: false, window: 8, absences: true },
                    guild: { show: true, window: 3, absences: true },
                    many: { show: true, window: 11, absences: true },
                    zero: { show: true, window: 11, absences: true },
                } });
            });

            it("redraws nothing when the languages stay as they were", async () => {
                readJsonBody.mockResolvedValue({ categorySetupDms: { c1: true } });
                await updateSettings({ headers: {} }, mockRes());
                expect(languageChange.afterServerLangChange).not.toHaveBeenCalled();
            });
        });

        // #924: applications, raid defaults and the bot language belong to the active server.
        describe("the active server's own values (#924)", () => {
            const languageChange = require("../../../../src/services/discord/languageChange");
            const MAIN = "1800000000000000001";
            const PUGS = "1800000000000000002";
            const twoServers = {
                guildId: MAIN,
                discordServers: { servers: [{ guildId: MAIN, label: "" }, { guildId: PUGS, label: "" }], links: [] },
                serverSettings: {
                    [MAIN]: { applicationChannelId: "1800000000000000011", officerRoleId: "1800000000000000021", botLanguage: "de" },
                    [PUGS]: { raidDefaults: { channelId: "1800000000000000014" }, botLanguage: "en" },
                },
            };
            beforeEach(() => {
                settingsStore.getConfig.mockReturnValue(twoServers);
                settingsStore.saveConfig.mockImplementation((partial) => ({ ...twoServers, ...partial }));
            });
            afterEach(() => {
                settingsStore.getConfig.mockReturnValue({});
                settingsStore.saveConfig.mockImplementation((partial) => ({ ...partial }));
            });

            it("stores the four fields in the active server's block, cleaned", async () => {
                activeGuildFor.mockReturnValue(PUGS);
                readJsonBody.mockResolvedValue({
                    applicationChannelId: " 1800000000000000031 ", officerRoleId: "", raidDefaults: { channelId: " 1800000000000000034 ", templateId: "x" }, botLanguage: "EN",
                    serverSettingsGuildId: PUGS,
                });
                await updateSettings({ headers: {} }, mockRes());
                expect(settingsStore.saveConfig).toHaveBeenCalledWith({ serverSettings: { [PUGS]: {
                    applicationChannelId: "1800000000000000031", officerRoleId: "", raidDefaults: { channelId: "1800000000000000034" }, botLanguage: "en",
                } } });
            });

            it("refuses the four fields without an active server or for a server that is not entered", async () => {
                // no first-server fallback for these (unlike Raid-Helper)
                for (const [active, code] of [["", "no_active_server"], ["1800000000000000099", "unknown_server"]]) {
                    activeGuildFor.mockReturnValue(active);
                    readJsonBody.mockResolvedValue({ officerRoleId: "1800000000000000021", serverSettingsGuildId: active });
                    const res = mockRes();
                    await updateSettings({ headers: {} }, res);
                    expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                    expect(json(res).error).toMatchObject({ code });
                }
                expect(settingsStore.saveConfig).not.toHaveBeenCalled();
            });

            it("refuses each of the four fields from a tab loaded on another server (409), saving nothing", async () => {
                activeGuildFor.mockReturnValue(PUGS);
                const fields = [
                    { applicationChannelId: "1800000000000000031" }, { officerRoleId: "1800000000000000021" },
                    { raidDefaults: { channelId: "1800000000000000034" } }, { botLanguage: "en" },
                ];
                for (const field of fields) {
                    // stale tab (loaded on MAIN) and a client that sends no server at all
                    for (const loaded of [{ serverSettingsGuildId: MAIN }, {}]) {
                        readJsonBody.mockResolvedValue({ ...field, ...loaded, hideOtherVersions: true });
                        const res = mockRes();
                        await updateSettings({ headers: {} }, res);
                        expect(res.writeHead).toHaveBeenCalledWith(409, expect.any(Object));
                        expect(json(res).error).toMatchObject({ code: "server_switched" });
                    }
                }
                expect(settingsStore.saveConfig).not.toHaveBeenCalled();
            });

            it("answers GET and PATCH with the active server's values, never another server's", async () => {
                activeGuildFor.mockReturnValue(MAIN);
                const res = mockRes();
                await getSettings({}, res);
                expect(body(res).config).toMatchObject({
                    applicationChannelId: "1800000000000000011", officerRoleId: "1800000000000000021", raidDefaults: { channelId: "" }, botLanguage: "de",
                });

                activeGuildFor.mockReturnValue(PUGS);
                readJsonBody.mockResolvedValue({ hideOtherVersions: true });
                const res2 = mockRes();
                await updateSettings({ headers: {} }, res2);
                expect(body(res2).config).toMatchObject({
                    applicationChannelId: "", officerRoleId: "", raidDefaults: { channelId: "1800000000000000014" }, botLanguage: "en",
                });
            });

            it("redraws the posts when one server's language changes, not on other saves", async () => {
                languageChange.afterServerLangChange.mockClear();
                activeGuildFor.mockReturnValue(MAIN);
                readJsonBody.mockResolvedValue({ officerRoleId: "1800000000000000022", serverSettingsGuildId: MAIN });
                settingsStore.saveConfig.mockImplementationOnce(() => ({ ...twoServers, serverSettings: { ...twoServers.serverSettings, [MAIN]: { ...twoServers.serverSettings[MAIN], officerRoleId: "1800000000000000022" } } }));
                await updateSettings({ headers: {} }, mockRes());
                expect(languageChange.afterServerLangChange).not.toHaveBeenCalled();

                readJsonBody.mockResolvedValue({ botLanguage: "en", serverSettingsGuildId: MAIN });
                const switched = { ...twoServers, serverSettings: { ...twoServers.serverSettings, [MAIN]: { ...twoServers.serverSettings[MAIN], botLanguage: "en" } } };
                settingsStore.saveConfig.mockImplementationOnce(() => switched);
                await updateSettings({ headers: {} }, mockRes());
                expect(languageChange.afterServerLangChange).toHaveBeenCalledWith({ config: switched });
            });

            // Variant A: the language has a global default; a server may set its own value.
            describe("the bot language: global default plus an own value per server", () => {
                const withDefault = (extra) => ({
                    ...twoServers, botLanguage: "en",
                    serverSettings: { [MAIN]: { officerRoleId: "1800000000000000021" }, [PUGS]: { botLanguage: "de" }, ...extra },
                });

                it("shows the server's own value, else the default, and says which one it is", async () => {
                    settingsStore.getConfig.mockReturnValue(withDefault());
                    for (const [active, shown] of [
                        [MAIN, { botLanguage: "en", botLanguageDefault: "en", botLanguageOwn: false }],
                        [PUGS, { botLanguage: "de", botLanguageDefault: "en", botLanguageOwn: true }],
                        ["", { botLanguage: "en", botLanguageDefault: "en", botLanguageOwn: false }],
                    ]) {
                        activeGuildFor.mockReturnValue(active);
                        const res = mockRes();
                        await getSettings({}, res);
                        expect(body(res).config).toMatchObject(shown);
                    }
                });

                // #1169: the default goes by botLanguageDefault only - botLanguage is the active server's
                it.each([
                    ["alone", {}],
                    ["with the categories (which alone would edit the first server)", { categoryIds: [] }],
                ])("refuses the language without an active server, %s", async (_name, extra) => {
                    settingsStore.getConfig.mockReturnValue(withDefault());
                    activeGuildFor.mockReturnValue("");
                    readJsonBody.mockResolvedValue({ botLanguage: "en", serverSettingsGuildId: "", ...extra });
                    const res = mockRes();
                    await updateSettings({ headers: {} }, res);
                    expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                    expect(json(res).error).toMatchObject({ code: "no_active_server" });
                    expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                });

                it("writes the own value with an active server, also for a limited settings user", async () => {
                    activeGuildFor.mockReturnValue(MAIN);
                    requireAdmin.mockReturnValue({ id: "7", isAdmin: false, access: { settings: { read: true, write: true } } });
                    requireFullAdmin.mockReturnValue(null);
                    readJsonBody.mockResolvedValue({ botLanguage: "de", serverSettingsGuildId: MAIN });
                    await updateSettings({ headers: {} }, mockRes());
                    expect(settingsStore.saveConfig).toHaveBeenCalledWith({ serverSettings: { [MAIN]: { botLanguage: "de" } } });
                });

                it("removes the own value with null, so the server follows the default again", async () => {
                    activeGuildFor.mockReturnValue(PUGS);
                    readJsonBody.mockResolvedValue({ botLanguage: null, serverSettingsGuildId: PUGS });
                    await updateSettings({ headers: {} }, mockRes());
                    const saved = settingsStore.saveConfig.mock.calls[0][0];
                    expect(Object.keys(saved)).toEqual(["serverSettings"]);
                    expect(saved.serverSettings[PUGS]).toHaveProperty("botLanguage", undefined);
                    // what the store makes of it: the key is gone, the server reads the default
                    const { mergeServerSettings } = jest.requireActual("../../../../src/stores/settings/configSchema");
                    const merged = JSON.parse(JSON.stringify(mergeServerSettings(withDefault().serverSettings, saved.serverSettings)));
                    expect(merged[PUGS]).toEqual({});
                });

                it("refuses removing an own value without an active server", async () => {
                    activeGuildFor.mockReturnValue("");
                    readJsonBody.mockResolvedValue({ botLanguage: null, serverSettingsGuildId: "" });
                    const res = mockRes();
                    await updateSettings({ headers: {} }, res);
                    expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                    expect(json(res).error).toMatchObject({ code: "no_active_server" });
                    expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                });

                it("keeps channels and roles strictly per server: with the language but no server it is 400", async () => {
                    activeGuildFor.mockReturnValue("");
                    readJsonBody.mockResolvedValue({ botLanguage: "en", applicationChannelId: "1800000000000000031", serverSettingsGuildId: "" });
                    const res = mockRes();
                    await updateSettings({ headers: {} }, res);
                    expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                    expect(json(res).error).toMatchObject({ code: "no_active_server" });
                    expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                });

                it("never lets the WCL guilds ride along with the language onto the first server (#922)", async () => {
                    activeGuildFor.mockReturnValue("");
                    readJsonBody.mockResolvedValue({ botLanguage: "en", wclGuilds: [], serverSettingsGuildId: "" });
                    const res = mockRes();
                    await updateSettings({ headers: {} }, res);
                    expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                    expect(json(res).error).toMatchObject({ code: "no_active_server" });
                    expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                });

                // #1169: Bot & Verbund edits the defaults by their own keys, whichever server is active
                it("writes the defaults by their own keys with an active server, never the server's own value", async () => {
                    activeGuildFor.mockReturnValue(MAIN);
                    readJsonBody.mockResolvedValue({ botLanguageDefault: "EN", discordVisualsDefault: { setupImage: false, other: true } });
                    await updateSettings({ headers: {} }, mockRes());
                    expect(settingsStore.saveConfig).toHaveBeenCalledWith({ botLanguage: "en", discordVisuals: { setupImage: false } });
                });

                it("falls back to German for an unknown default language", async () => {
                    activeGuildFor.mockReturnValue("");
                    readJsonBody.mockResolvedValue({ botLanguageDefault: "fr" });
                    await updateSettings({ headers: {} }, mockRes());
                    expect(settingsStore.saveConfig).toHaveBeenCalledWith({ botLanguage: "de" });
                });

                it("lists the servers with an own value for full admins only (#1169)", async () => {
                    settingsStore.getConfig.mockReturnValue(withDefault({
                        [MAIN]: { versionOverrides: { tbc: { blizzardRealmSlug: "spineshatter" }, forever: { wclUrlTemplate: "https://x/{name}" } } },
                    }));
                    activeGuildFor.mockReturnValue(MAIN);
                    const res = mockRes();
                    await getSettings({}, res);
                    const list = body(res).serverDeviations;
                    expect(list).toEqual(expect.arrayContaining([
                        expect.objectContaining({ guildId: PUGS, botLanguage: "de", realm: [], links: [] }),
                        expect.objectContaining({ guildId: MAIN, realm: ["tbc"], links: ["forever"] }),
                    ]));
                    expect(list.find((s) => s.guildId === MAIN)).not.toHaveProperty("botLanguage");

                    requireAdmin.mockReturnValue({ id: "7", isAdmin: false, access: { settings: { read: true, write: true } } });
                    const limited = mockRes();
                    await getSettings({}, limited);
                    expect(body(limited).serverDeviations).toEqual([]);
                });

                it("still refuses a default write from a tab loaded on a server (409)", async () => {
                    activeGuildFor.mockReturnValue("");
                    readJsonBody.mockResolvedValue({ botLanguage: "en", serverSettingsGuildId: MAIN });
                    const res = mockRes();
                    await updateSettings({ headers: {} }, res);
                    expect(res.writeHead).toHaveBeenCalledWith(409, expect.any(Object));
                    expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                });
            });

            // #961: the drawn pictures like the language - a global default, own switches per server.
            describe("the picture switches: global default plus own switches per server (#961)", () => {
                const ON = { overviewWeekStrip: true, setupImage: true, eventCover: true };
                const withVisuals = () => ({
                    ...twoServers, discordVisuals: { eventCover: false },
                    serverSettings: { [MAIN]: { officerRoleId: "1800000000000000021" }, [PUGS]: { discordVisuals: { setupImage: false } } },
                });
                beforeEach(() => settingsStore.getConfig.mockReturnValue(withVisuals()));

                it("shows the server's own switches over the default, and says whether it has own ones", async () => {
                    for (const [active, shown] of [
                        [MAIN, { discordVisuals: { ...ON, eventCover: false }, discordVisualsOwn: false }],
                        [PUGS, { discordVisuals: { ...ON, eventCover: false, setupImage: false }, discordVisualsOwn: true }],
                        ["", { discordVisuals: { ...ON, eventCover: false }, discordVisualsOwn: false }],
                    ]) {
                        activeGuildFor.mockReturnValue(active);
                        const res = mockRes();
                        await getSettings({}, res);
                        expect(body(res).config).toMatchObject({ ...shown, discordVisualsDefault: { ...ON, eventCover: false } });
                    }
                });

                it("writes the active server's switches over its earlier own ones, never the default or another server", async () => {
                    activeGuildFor.mockReturnValue(PUGS);
                    requireAdmin.mockReturnValue({ id: "7", isAdmin: false, access: { settings: { read: true, write: true } } });
                    requireFullAdmin.mockReturnValue(null);
                    readJsonBody.mockResolvedValue({ discordVisuals: { eventCover: true, other: true, overviewWeekStrip: "no" }, serverSettingsGuildId: PUGS });
                    await updateSettings({ headers: {} }, mockRes());
                    expect(settingsStore.saveConfig).toHaveBeenCalledWith({ serverSettings: { [PUGS]: { discordVisuals: { setupImage: false, eventCover: true } } } });
                });

                it("drops the server's own switches with null, so it follows the default again", async () => {
                    activeGuildFor.mockReturnValue(PUGS);
                    readJsonBody.mockResolvedValue({ discordVisuals: null, serverSettingsGuildId: PUGS });
                    await updateSettings({ headers: {} }, mockRes());
                    const saved = settingsStore.saveConfig.mock.calls[0][0];
                    expect(Object.keys(saved)).toEqual(["serverSettings"]);
                    expect(saved.serverSettings[PUGS]).toHaveProperty("discordVisuals", undefined);
                    const { mergeServerSettings } = jest.requireActual("../../../../src/stores/settings/configSchema");
                    const merged = JSON.parse(JSON.stringify(mergeServerSettings(withVisuals().serverSettings, saved.serverSettings)));
                    expect(merged[PUGS]).toEqual({});
                    const { serverVisuals } = jest.requireActual("../../../../src/services/discord/servers/serverSettings");
                    expect(serverVisuals(PUGS, { config: { ...withVisuals(), serverSettings: merged } })).toEqual({ ...ON, eventCover: false });
                });

                // #1169: the default goes by discordVisualsDefault only
                it("refuses the switches without an active server", async () => {
                    activeGuildFor.mockReturnValue("");
                    readJsonBody.mockResolvedValue({ discordVisuals: { setupImage: false }, serverSettingsGuildId: "" });
                    const res = mockRes();
                    await updateSettings({ headers: {} }, res);
                    expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                    expect(json(res).error).toMatchObject({ code: "no_active_server" });
                    expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                });

                it("refuses the switches from a tab loaded on another server (409) and for a server not entered (400)", async () => {
                    activeGuildFor.mockReturnValue(PUGS);
                    for (const loaded of [{ serverSettingsGuildId: MAIN }, {}]) {
                        readJsonBody.mockResolvedValue({ discordVisuals: { setupImage: true }, ...loaded });
                        const res = mockRes();
                        await updateSettings({ headers: {} }, res);
                        expect(res.writeHead).toHaveBeenCalledWith(409, expect.any(Object));
                        expect(json(res).error).toMatchObject({ code: "server_switched" });
                    }
                    const stranger = "1800000000000000099";
                    activeGuildFor.mockReturnValue(stranger);
                    readJsonBody.mockResolvedValue({ discordVisuals: { setupImage: true }, serverSettingsGuildId: stranger });
                    const res = mockRes();
                    await updateSettings({ headers: {} }, res);
                    expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                    expect(json(res).error).toMatchObject({ code: "unknown_server" });
                    expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                });
            });
        });

        describe("setup DMs per category (#290)", () => {
            it("stores the switch as booleans, so switching off reaches the store", async () => {
                readJsonBody.mockResolvedValue({ categorySetupDms: { c1: true, c2: false, c3: "yes" } });
                await updateSettings({ headers: {} }, mockRes());
                expect(settingsStore.saveConfig).toHaveBeenCalledWith({ categorySetupDms: { c1: true, c2: false, c3: false } });
            });

            it("is a setting a limited settings user may change (not full-admin-only)", async () => {
                requireAdmin.mockReturnValue({ id: "7", isAdmin: false, access: { settings: { read: true, write: true } } });
                requireFullAdmin.mockReturnValue(null);
                categoriesOnActiveServer("c1");
                readJsonBody.mockResolvedValue({ categorySetupDms: { c1: true } });
                await updateSettings({ headers: {} }, mockRes());
                expect(settingsStore.saveConfig).toHaveBeenCalledWith({ categorySetupDms: { c1: true } });
                noActiveServer();
            });
        });

        describe("Discord-Event und Sprachkanal je Kategorie (#305)", () => {
            it("stores the switch as booleans and the voice channel as a string, so both can be cleared", async () => {
                readJsonBody.mockResolvedValue({
                    categoryDiscordEvent: { c1: true, c2: false, c3: "yes" },
                    categoryVoiceChannel: { c1: " 123456789012345678 ", c2: "" },
                });
                await updateSettings({ headers: {} }, mockRes());
                expect(settingsStore.saveConfig).toHaveBeenCalledWith({
                    categoryDiscordEvent: { c1: true, c2: false, c3: false },
                    categoryVoiceChannel: { c1: "123456789012345678", c2: "" },
                });
            });

            it("is a setting a limited settings user may change (not full-admin-only)", async () => {
                requireAdmin.mockReturnValue({ id: "7", isAdmin: false, access: { settings: { read: true, write: true } } });
                requireFullAdmin.mockReturnValue(null);
                categoriesOnActiveServer("c1");
                readJsonBody.mockResolvedValue({ categoryDiscordEvent: { c1: true } });
                await updateSettings({ headers: {} }, mockRes());
                expect(settingsStore.saveConfig).toHaveBeenCalledWith({ categoryDiscordEvent: { c1: true } });
                noActiveServer();
            });
        });

        describe("Kategorie in der Server-Übersicht", () => {
            const { scheduleRefresh } = require("../../../../src/services/events/overview/raidOverview");

            it("stores the switch as booleans and redraws the overviews soon after a change", async () => {
                readJsonBody.mockResolvedValue({ categoryServerOverview: { c1: false, c2: true, c3: "x" } });
                await updateSettings({ headers: {} }, mockRes());
                expect(settingsStore.saveConfig).toHaveBeenCalledWith({ categoryServerOverview: { c1: false, c2: true, c3: true } });
                expect(scheduleRefresh).toHaveBeenCalledTimes(1);
            });

            it("does not redraw when the switch did not change", async () => {
                settingsStore.getConfig.mockReturnValue({ categoryServerOverview: { c1: false } });
                settingsStore.saveConfig.mockImplementationOnce(() => ({ categoryServerOverview: { c1: false } }));
                readJsonBody.mockResolvedValue({ categoryServerOverview: { c1: false } });
                await updateSettings({ headers: {} }, mockRes());
                expect(scheduleRefresh).not.toHaveBeenCalled();
                settingsStore.getConfig.mockReturnValue({});
            });

            it("is a setting a limited settings user may change (not full-admin-only)", async () => {
                requireAdmin.mockReturnValue({ id: "7", isAdmin: false, access: { settings: { read: true, write: true } } });
                requireFullAdmin.mockReturnValue(null);
                categoriesOnActiveServer("c1");
                readJsonBody.mockResolvedValue({ categoryServerOverview: { c1: false } });
                await updateSettings({ headers: {} }, mockRes());
                expect(settingsStore.saveConfig).toHaveBeenCalledWith({ categoryServerOverview: { c1: false } });
                noActiveServer();
            });
        });

        describe("Planung je Kategorie: Raidplan oder Sheet", () => {
            it("passes the known modes on and drops anything else", async () => {
                readJsonBody.mockResolvedValue({ categoryPlanning: { c1: "sheet", c2: "raidplan", c3: "both" } });
                await updateSettings({ headers: {} }, mockRes());
                expect(settingsStore.saveConfig).toHaveBeenCalledWith({ categoryPlanning: { c1: "sheet", c2: "raidplan" } });
            });

            it("is a setting a limited settings user may change (not full-admin-only)", async () => {
                requireAdmin.mockReturnValue({ id: "7", isAdmin: false, access: { settings: { read: true, write: true } } });
                requireFullAdmin.mockReturnValue(null);
                categoriesOnActiveServer("c1");
                readJsonBody.mockResolvedValue({ categoryPlanning: { c1: "sheet" } });
                await updateSettings({ headers: {} }, mockRes());
                expect(settingsStore.saveConfig).toHaveBeenCalledWith({ categoryPlanning: { c1: "sheet" } });
                noActiveServer();
            });
        });

        describe("Kanal für Vielleicht/Absage je Kategorie (#335)", () => {
            it("stores the channel as a string, so a category can go back to the default", async () => {
                readJsonBody.mockResolvedValue({ categorySignupNoteChannel: { c1: " 123456789012345678 ", c2: "" } });
                await updateSettings({ headers: {} }, mockRes());
                expect(settingsStore.saveConfig).toHaveBeenCalledWith({ categorySignupNoteChannel: { c1: "123456789012345678", c2: "" } });
            });

            it("is a setting a limited settings user may change (not full-admin-only)", async () => {
                requireAdmin.mockReturnValue({ id: "7", isAdmin: false, access: { settings: { read: true, write: true } } });
                requireFullAdmin.mockReturnValue(null);
                categoriesOnActiveServer("c1");
                // the channel is no channel of the active server's list here; a bound writer (#1073 part B) may only
                // name one of those, so the roles count like on a server with the mark
                auth.getUserWithoutRank.mockReturnValue({ id: "7", isAdmin: false, access: { settings: { read: true, write: true } } });
                readJsonBody.mockResolvedValue({ categorySignupNoteChannel: { c1: "123456789012345678" } });
                await updateSettings({ headers: {} }, mockRes());
                expect(settingsStore.saveConfig).toHaveBeenCalledWith({ categorySignupNoteChannel: { c1: "123456789012345678" } });
                noActiveServer();
            });

            it("lists the text channels of both servers, named with their server, and the active server's default channel (#924)", async () => {
                settingsStore.getConfig.mockReturnValue({
                    discordServers: { servers: [{ guildId: "20000" }, { guildId: "30000" }], links: [] },
                    serverSettings: { "20000": { signupNoteChannelId: "200001" }, "30000": { signupNoteChannelId: "300001" } },
                });
                activeGuildFor.mockReturnValue("20000");
                discord.listGuilds.mockReturnValue([{ id: "20000", name: "Pulse Events" }, { id: "30000", name: "Pulse Talk" }, { id: "40000", name: "Andere" }]);
                discord.listTextChannels.mockImplementation((id) => [{ id: `${id}1`, name: "abmeldungen", category: id === "20000" ? "Raids" : "" }]);
                requireAdmin.mockReturnValue({ id: "7", isAdmin: false });
                // #1073 part B: a bound reader sees the active server's channels only
                const bound = mockRes();
                await getSettings({}, bound);
                expect(body(bound).noteChannels).toEqual({
                    defaultId: "200001",
                    channels: [{ id: "200001", name: "abmeldungen", category: "Raids" }],
                });
                // the roles count (a server with the mark): both servers, named with their server
                auth.getUserWithoutRank.mockReturnValue({ id: "7", isAdmin: false, access: { settings: { read: true } } });
                const res = mockRes();
                await getSettings({}, res);
                expect(body(res).noteChannels).toEqual({
                    defaultId: "200001",
                    channels: [
                        { id: "200001", name: "abmeldungen", category: "Pulse Events · Raids" },
                        { id: "300001", name: "abmeldungen", category: "Pulse Talk" },
                    ],
                });
                // a server without its own note channel has no default - never another server's
                activeGuildFor.mockReturnValue("40000");
                const res2 = mockRes();
                await getSettings({}, res2);
                expect(body(res2).noteChannels.defaultId).toBe("");
                settingsStore.getConfig.mockReturnValue({});
                discord.listTextChannels.mockReset().mockReturnValue([]);
                discord.listGuilds.mockReset().mockReturnValue([]);
            });

            // #925: the full admin roles hold on every server - their picker lists every server's roles
            it("hands a full admin the roles of every server, named with their server, and nobody else", async () => {
                settingsStore.getConfig.mockReturnValue({ discordServers: { servers: [{ guildId: "200" }, { guildId: "300" }], links: [] } });
                discord.listGuilds.mockReturnValue([{ id: "200", name: "Pulse Events" }, { id: "300", name: "Pulse PuGs" }]);
                discord.listRoles.mockImplementation((id) => [
                    { id: `${id}1`, name: "Leitung", color: "#123456", managed: false },
                    { id: `${id}9`, name: "MEE6", color: "", managed: true },
                ]);
                requireAdmin.mockReturnValue({ id: "1", isAdmin: true });
                const res = mockRes();
                await getSettings({}, res);
                expect(body(res).adminRoles).toEqual([
                    { id: "2001", name: "Leitung", color: "#123456", guildId: "200", guildName: "Pulse Events" },
                    { id: "3001", name: "Leitung", color: "#123456", guildId: "300", guildName: "Pulse PuGs" },
                ]);
                requireAdmin.mockReturnValue({ id: "7", isAdmin: false });
                const limited = mockRes();
                await getSettings({}, limited);
                expect(body(limited).adminRoles).toEqual([]);
                // a failing lookup reads as none known
                requireAdmin.mockReturnValue({ id: "1", isAdmin: true });
                discord.listGuilds.mockImplementation(() => { throw new Error("offline"); });
                const failed = mockRes();
                await getSettings({}, failed);
                expect(body(failed).adminRoles).toEqual([]);
                settingsStore.getConfig.mockReturnValue({});
                discord.listRoles.mockReset().mockReturnValue([]);
                discord.listGuilds.mockReset().mockReturnValue([]);
            });

            // #925: a global full admin role of another server reads "role · server" on this page
            it("names the server of every role the page shows, for full admins only", async () => {
                settingsStore.getConfig.mockReturnValue({
                    discordServers: { servers: [{ guildId: "200" }, { guildId: "300" }], links: [] },
                    adminRoleIds: ["2001"],
                    serverSettings: {
                        200: { rolePermissions: { 2002: { raids: { read: true, write: true } } }, orgaRoleIds: ["2002"] },
                        300: { rolePermissions: { 3001: { raids: { read: true, write: false } } }, orgaRoleIds: ["3003"] },
                    },
                });
                activeGuildFor.mockReturnValue("300");
                const fresh = { id: "2001", name: "Orga", color: "", guildId: "200", guildName: "Pulse Fresh" };
                discord.findRolesAnywhere.mockReturnValue({ 2001: fresh });
                requireAdmin.mockReturnValue({ id: "1", isAdmin: true });
                const res = mockRes();
                await getSettings({}, res);
                expect(body(res).roleOrigins).toEqual({ 2001: fresh });
                // looked up: the global admin roles plus only THIS server's grants and orga roles
                expect(discord.findRolesAnywhere).toHaveBeenLastCalledWith(["2001", "3001", "3003"]);

                requireAdmin.mockReturnValue({ id: "7", isAdmin: false });
                discord.findRolesAnywhere.mockClear();
                const limited = mockRes();
                await getSettings({}, limited);
                expect(body(limited).roleOrigins).toEqual({});
                expect(discord.findRolesAnywhere).not.toHaveBeenCalled();

                // a failing lookup reads as none known
                requireAdmin.mockReturnValue({ id: "1", isAdmin: true });
                discord.findRolesAnywhere.mockImplementation(() => { throw new Error("offline"); });
                const failed = mockRes();
                await getSettings({}, failed);
                expect(body(failed).roleOrigins).toEqual({});
                discord.findRolesAnywhere.mockReset().mockReturnValue({});
                activeGuildFor.mockReturnValue("");
                settingsStore.getConfig.mockReturnValue({});
            });

            it("keeps the server name out with a single server and reads an offline bot as no channels", async () => {
                settingsStore.getConfig.mockReturnValue({ guildId: "200" });
                discord.listTextChannels.mockImplementation((id) => [{ id: `${id}1`, name: "abmeldungen", category: "Raids" }]);
                const res = mockRes();
                await getSettings({}, res);
                expect(body(res).noteChannels).toEqual({ defaultId: "", channels: [{ id: "2001", name: "abmeldungen", category: "Raids" }] });

                discord.listTextChannels.mockReset().mockReturnValue([]);
                const res2 = mockRes();
                await getSettings({}, res2);
                expect(body(res2).noteChannels).toEqual({ defaultId: "", channels: [] });
                settingsStore.getConfig.mockReturnValue({});
            });
        });

        describe("PATCH /api/settings userPermissions", () => {
            beforeEach(() => settingsStore.getConfig.mockReturnValue(knownServers("g1")));
            afterEach(() => settingsStore.getConfig.mockReturnValue({}));

            it("normalises and stores the per-account grants", async () => {
                readJsonBody.mockResolvedValue({
                    serverSettingsGuildId: "g1",
                    userPermissions: { "123456789012345678": { lootcouncil: { write: true } } },
                });
                const res = mockRes();
                await updateSettings({ headers: {} }, res);
                expect(settingsStore.saveConfig).toHaveBeenCalledWith({ serverSettings: { g1: {
                    userPermissions: { "123456789012345678": { lootcouncil: { read: true, write: true } } },
                } } });
            });

            it("stays full-admin-only", async () => {
                requireAdmin.mockReturnValue({ id: "7", isAdmin: false });
                requireFullAdmin.mockReturnValue(null);
                readJsonBody.mockResolvedValue({ userPermissions: {} });
                await updateSettings({ headers: {} }, mockRes());
                expect(settingsStore.saveConfig).not.toHaveBeenCalled();
            });
        });

        describe("PATCH /api/settings botCommandAccess", () => {
            beforeEach(() => settingsStore.getConfig.mockReturnValue(knownServers("g1")));
            afterEach(() => settingsStore.getConfig.mockReturnValue({}));

            it("normalises and stores the bot command rules", async () => {
                readJsonBody.mockResolvedValue({
                    serverSettingsGuildId: "g1",
                    botCommandAccess: {
                        fillsetup: { mode: "roles", roleIds: ["123456789012345678", "nope"] },
                        logcheck: { mode: "bogus" },
                    },
                });
                await updateSettings({ headers: {} }, mockRes());
                expect(settingsStore.saveConfig).toHaveBeenCalledWith({ serverSettings: { g1: {
                    botCommandAccess: { fillsetup: { mode: "roles", roleIds: ["123456789012345678"] } },
                } } });
            });

            it("cannot be saved by a settings user who is not a full admin", async () => {
                requireAdmin.mockReturnValue({ id: "7", isAdmin: false });
                requireFullAdmin.mockReturnValue(null);
                readJsonBody.mockResolvedValue({ botCommandAccess: { fillsetup: { mode: "everyone" } } });
                // #1073 part B: a bound writer gets the refusal of the whitelist
                const bound = mockRes();
                await updateSettings({ headers: {} }, bound);
                expect(bound.writeHead).toHaveBeenCalledWith(403, expect.any(Object));
                expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                // where the roles count, the full-admin check refuses
                auth.getUserWithoutRank.mockReturnValue({ id: "7", isAdmin: false, access: { settings: { read: true, write: true } } });
                await updateSettings({ headers: {} }, mockRes());
                expect(requireFullAdmin).toHaveBeenCalled();
                expect(settingsStore.saveConfig).not.toHaveBeenCalled();
            });
        });

        // #925: the rights belong to one server; adminRoleIds stays global
        describe("rights per server (#925)", () => {
            const STORED = {
                ...knownServers("g1", "g2"),
                adminRoleIds: ["r-admin"],
                botLanguage: "de",
                serverSettings: {
                    g1: { rolePermissions: { "r-a": { loot: { read: true, write: false } } }, orgaRoleIds: ["r-orga-a"], ianaTimezone: "Europe/Berlin" },
                    g2: { rolePermissions: { "r-b": { raids: { read: true, write: true } } }, orgaRoleIds: ["r-orga-b"], userPermissions: { "123456789012345678": { cla: { read: true, write: false } } } },
                },
            };
            const LIMITED = { id: "7", isAdmin: false, access: { settings: { read: true, write: true } } };
            afterEach(() => settingsStore.getConfig.mockReturnValue({}));

            it("GET: a full admin sees the rights of the active server only, as top-level fields", async () => {
                settingsStore.getConfig.mockReturnValue(STORED);
                const res = mockRes();
                await getSettings({}, res);
                const cfg = body(res).config;
                expect(cfg.rolePermissions).toEqual({ "r-a": { loot: { read: true, write: false } } });
                expect(cfg.orgaRoleIds).toEqual(["r-orga-a"]);
                expect(cfg.userPermissions).toEqual({});
                expect(cfg.adminRoleIds).toEqual(["r-admin"]);
                // no block carries rights; the other settings of a block stay
                expect(cfg.serverSettings.g1).toEqual({ ianaTimezone: "Europe/Berlin" });
                expect(JSON.stringify(cfg)).not.toContain("r-orga-b");
                expect(JSON.stringify(cfg)).not.toContain("r-b");
            });

            it("GET: a limited settings user sees no rights of any server", async () => {
                requireAdmin.mockReturnValue(LIMITED);
                settingsStore.getConfig.mockReturnValue(STORED);
                const res = mockRes();
                await getSettings({}, res);
                const text = JSON.stringify(body(res).config);
                for (const leak of ["rolePermissions", "orgaRoleIds", "userPermissions", "baseAccess", "botCommandAccess", "adminRoleIds", "r-orga-a", "r-orga-b"]) {
                    expect(text).not.toContain(leak);
                }
            });

            it("PATCH: writes the rights to the active server and nowhere else, adminRoleIds globally", async () => {
                activeGuildFor.mockReturnValue("g2");
                settingsStore.getConfig.mockReturnValue(STORED);
                readJsonBody.mockResolvedValue({ serverSettingsGuildId: "g2", orgaRoleIds: ["r-new"], adminRoleIds: ["r-admin", "r-admin2"] });
                await updateSettings({ headers: {} }, mockRes());
                expect(settingsStore.saveConfig).toHaveBeenCalledWith({ adminRoleIds: ["r-admin", "r-admin2"], serverSettings: { g2: { orgaRoleIds: ["r-new"] } } });
            });

            describe("a server that is not entered (#962)", () => {
                it("PATCH: refuses the rights with 400 unknown_server and stores nothing", async () => {
                    activeGuildFor.mockReturnValue("g3");
                    settingsStore.getConfig.mockReturnValue(STORED);
                    for (const sent of [
                        { orgaRoleIds: ["r-new"] },
                        { rolePermissions: { "r-x": { raids: { read: true, write: true } } } },
                        { userPermissions: { "123456789012345678": { loot: { read: true } } } },
                    ]) {
                        readJsonBody.mockResolvedValue({ serverSettingsGuildId: "g3", ...sent });
                        const res = mockRes();
                        await updateSettings({ headers: {} }, res);
                        expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                        expect(body(res).error.code).toBe("unknown_server");
                        expect(body(res).error.message).toContain("Discord-Server");
                    }
                    expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                });

                it("PATCH: refuses a whole save that carries such a block, global values included", async () => {
                    activeGuildFor.mockReturnValue("g3");
                    settingsStore.getConfig.mockReturnValue(STORED);
                    readJsonBody.mockResolvedValue({ serverSettingsGuildId: "g3", logChannels: [], adminRoleIds: ["r-admin", "r-x"] });
                    const res = mockRes();
                    await updateSettings({ headers: {} }, res);
                    expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                    expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                });

                it("PATCH: accepts the home guild, a link target and a server entered in the same save", async () => {
                    const cases = [
                        { config: { ...STORED, guildId: "100000000000000003" }, sent: {}, active: "100000000000000003" },
                        { config: { ...STORED, discordServers: { servers: [{ guildId: "g1" }], links: [{ from: "g1", to: "g3" }] } }, sent: {} },
                        { config: STORED, sent: { discordServers: { servers: [{ guildId: "100000000000000004" }], links: [] } }, active: "100000000000000004" },
                    ];
                    for (const { config, sent, active = "g3" } of cases) {
                        settingsStore.saveConfig.mockClear();
                        activeGuildFor.mockReturnValue(active);
                        settingsStore.getConfig.mockReturnValue(config);
                        readJsonBody.mockResolvedValue({ serverSettingsGuildId: active, orgaRoleIds: ["r-new"], ...sent });
                        const res = mockRes();
                        await updateSettings({ headers: {} }, res);
                        expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                        expect(settingsStore.saveConfig.mock.calls[0][0].serverSettings).toEqual({ [active]: { orgaRoleIds: ["r-new"] } });
                    }
                });
            });

            it("PATCH: refuses rights without an active server", async () => {
                activeGuildFor.mockReturnValue("");
                readJsonBody.mockResolvedValue({ serverSettingsGuildId: "", rolePermissions: { "r-x": { raids: { write: true } } } });
                const res = mockRes();
                await updateSettings({ headers: {} }, res);
                expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                expect(body(res).error.code).toBe("no_active_server");
                expect(settingsStore.saveConfig).not.toHaveBeenCalled();
            });

            // A tab loaded on g1 whose session has switched to g2 (another tab) must not
            // write g1's rights into g2 - the same 409 as the log channels (#921).
            it("PATCH: refuses rights from a tab loaded on another server (409)", async () => {
                for (const key of ["rolePermissions", "baseAccess", "userPermissions", "orgaRoleIds", "botCommandAccess"]) {
                    activeGuildFor.mockReturnValue("g2");
                    settingsStore.saveConfig.mockClear();
                    readJsonBody.mockResolvedValue({ serverSettingsGuildId: "g1", [key]: key === "orgaRoleIds" ? ["r-x"] : {} });
                    const res = mockRes();
                    await updateSettings({ headers: {} }, res);
                    expect(res.writeHead).toHaveBeenCalledWith(409, expect.any(Object));
                    expect(body(res).error.code).toBe("server_switched");
                    expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                }
            });

            it("PATCH: adminRoleIds alone stays global and needs no server", async () => {
                activeGuildFor.mockReturnValue("");
                readJsonBody.mockResolvedValue({ adminRoleIds: ["r-admin"] });
                await updateSettings({ headers: {} }, mockRes());
                expect(settingsStore.saveConfig).toHaveBeenCalledWith({ adminRoleIds: ["r-admin"] });
            });

            it("PATCH: a limited settings user can not write rights through serverSettings either", async () => {
                requireAdmin.mockReturnValue(LIMITED);
                requireFullAdmin.mockReturnValue(null);
                readJsonBody.mockResolvedValue({ serverSettings: { g1: { rolePermissions: { "r-me": { settings: { write: true } } } } } });
                // #1073 part B: a bound writer gets the refusal of the whitelist
                const bound = mockRes();
                await updateSettings({ headers: {} }, bound);
                expect(bound.writeHead).toHaveBeenCalledWith(403, expect.any(Object));
                // where the roles count, the full-admin check refuses
                auth.getUserWithoutRank.mockReturnValue(LIMITED);
                await updateSettings({ headers: {} }, mockRes());
                expect(requireFullAdmin).toHaveBeenCalled();
                expect(settingsStore.saveConfig).not.toHaveBeenCalled();
            });

            it("PATCH: the answer to a limited settings user leaks no rights", async () => {
                requireAdmin.mockReturnValue(LIMITED);
                settingsStore.getConfig.mockReturnValue({ ...STORED, discordServers: { servers: [{ guildId: "g1" }, { guildId: "g2" }] } });
                // #924: the bot language is per server, sent with the server the page loaded
                auth.checkCsrf.mockReturnValue(true);
                activeGuildFor.mockReturnValue("g1");
                settingsStore.saveConfig.mockReturnValueOnce({ ...STORED, serverSettings: { ...STORED.serverSettings, g1: { ...STORED.serverSettings.g1, botLanguage: "en" } } });
                readJsonBody.mockResolvedValue({ botLanguage: "en", serverSettingsGuildId: "g1" });
                const res = mockRes();
                await updateSettings({ headers: {} }, res);
                const text = JSON.stringify(body(res).config);
                expect(body(res).config.botLanguage).toBe("en");
                for (const leak of ["rolePermissions", "orgaRoleIds", "userPermissions", "adminRoleIds", "r-orga-a"]) {
                    expect(text).not.toContain(leak);
                }
            });
        });

        // Two Discord servers (#251): the event server and the talk server.
        // #927: Einstellungen -> Server -> Raid-Helper, per server; the key never leaves the server
        describe("Raid-Helper per server (#927)", () => {
            const KEY = "secret-test-key-ABCD1234";
            const stored = (raidhelper) => ({
                discordServers: { servers: [{ guildId: "200" }, { guildId: "300" }] },
                serverSettings: raidhelper ? { 200: { raidhelper } } : {},
            });
            const leaks = (value) => JSON.stringify(value).includes(KEY);

            beforeEach(() => activeGuildFor.mockReturnValue("200"));

            it("keeps the block full-admin-only", () => {
                expect(FULL_ADMIN_KEYS).toContain("raidhelper");
            });

            it("keeps the game-data channel full-admin-only", () => {
                expect(FULL_ADMIN_KEYS).toContain("gameDataChannelId");
            });

            it("shows the active server's block masked: whether there is a key and its last 4 characters", async () => {
                settingsStore.getConfig.mockReturnValue(stored({ enabled: true, serverId: "", apiKey: KEY }));
                const res = mockRes();
                await getSettings({}, res);
                expect(body(res).raidhelper).toMatchObject({ enabled: true, hasKey: true, keyLast4: "1234", active: true, envKey: false });
                expect(body(res).raidhelperActive).toBe(true);
                expect(leaks(body(res))).toBe(false);
            });

            it("shows a server without a block as off without a key", async () => {
                settingsStore.getConfig.mockReturnValue(stored(null));
                activeGuildFor.mockReturnValue("300");
                const res = mockRes();
                await getSettings({}, res);
                expect(body(res).raidhelper).toMatchObject({ enabled: false, hasKey: false, keyLast4: "", active: false });
                // the category cards then offer only EventHelper
                expect(body(res).raidhelperActive).toBe(false);
            });

            it("strips the key from the config the page reads", () => {
                const out = publicConfig(stored({ enabled: true, apiKey: KEY }));
                expect(out.serverSettings[200].raidhelper).toMatchObject({ enabled: true, hasKey: true });
                expect(leaks(out)).toBe(false);
            });

            it("sets a key, switches on and answers masked", async () => {
                settingsStore.getConfig.mockReturnValue(stored(null));
                readJsonBody.mockResolvedValue({ raidhelper: { enabled: true, apiKey: ` ${KEY} ` }, serverSettingsGuildId: "200" });
                const res = mockRes();
                await updateSettings({ headers: {} }, res);
                expect(settingsStore.saveConfig).toHaveBeenCalledWith({ serverSettings: { 200: { raidhelper: expect.objectContaining({ enabled: true, apiKey: KEY, envKey: false }) } } });
                expect(body(res).raidhelper).toMatchObject({ enabled: true, hasKey: true, keyLast4: "1234" });
                expect(leaks(body(res))).toBe(false);
            });

            it("keeps the key when none is sent and clears it on an empty one", async () => {
                settingsStore.getConfig.mockReturnValue(stored({ enabled: true, apiKey: KEY, envKey: false }));
                readJsonBody.mockResolvedValue({ raidhelper: { enabled: false }, serverSettingsGuildId: "200" });
                await updateSettings({ headers: {} }, mockRes());
                expect(settingsStore.saveConfig.mock.calls[0][0].serverSettings[200].raidhelper).toMatchObject({ enabled: false, apiKey: KEY });

                readJsonBody.mockResolvedValue({ raidhelper: { apiKey: "" }, serverSettingsGuildId: "200" });
                await updateSettings({ headers: {} }, mockRes());
                expect(settingsStore.saveConfig.mock.calls[1][0].serverSettings[200].raidhelper).toMatchObject({ apiKey: "" });
            });

            it("keeps the .env key mark until a key is entered", async () => {
                settingsStore.getConfig.mockReturnValue(stored({ enabled: true, envKey: true }));
                readJsonBody.mockResolvedValue({ raidhelper: { serverId: "123456789012345678" }, serverSettingsGuildId: "200" });
                await updateSettings({ headers: {} }, mockRes());
                expect(settingsStore.saveConfig.mock.calls[0][0].serverSettings[200].raidhelper).toMatchObject({ envKey: true, serverId: "123456789012345678", apiKey: "" });
            });

            it("refuses a bad server id or key and saves nothing", async () => {
                settingsStore.getConfig.mockReturnValue(stored(null));
                for (const raidhelper of [{ serverId: "abc" }, { apiKey: "two words" }, { apiKey: "x".repeat(201) }]) {
                    readJsonBody.mockResolvedValue({ raidhelper, serverSettingsGuildId: "200" });
                    const res = mockRes();
                    await updateSettings({ headers: {} }, res);
                    expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                    expect(leaks(body(res))).toBe(false);
                }
                expect(settingsStore.saveConfig).not.toHaveBeenCalled();
            });

            it("refuses without any server", async () => {
                settingsStore.getConfig.mockReturnValue({});
                activeGuildFor.mockReturnValue("");
                readJsonBody.mockResolvedValue({ raidhelper: { enabled: true } });
                const res = mockRes();
                await updateSettings({ headers: {} }, res);
                expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
            });

            // #921: the active server is per session, not per tab — a tab loaded
            // on 200 whose session switched to 300 must not write 300's block
            it("refuses a PATCH for another server than the active one (409) and leaves its block alone", async () => {
                const before = { enabled: true, serverId: "", apiKey: KEY, envKey: false };
                settingsStore.getConfig.mockReturnValue({
                    discordServers: { servers: [{ guildId: "200" }, { guildId: "300" }] },
                    serverSettings: { 300: { raidhelper: before } },
                });
                activeGuildFor.mockReturnValue("300");
                for (const sent of [{ serverSettingsGuildId: "200" }, {}]) {
                    readJsonBody.mockResolvedValue({ raidhelper: { enabled: false }, ...sent });
                    const res = mockRes();
                    await updateSettings({ headers: {} }, res);
                    expect(res.writeHead).toHaveBeenCalledWith(409, expect.any(Object));
                    expect(body(res).error.code).toBe("server_switched");
                    expect(leaks(body(res))).toBe(false);
                }
                expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                expect(settingsStore.getConfig().serverSettings[300].raidhelper).toEqual(before);
            });

            it("saves for the server the page loaded when it is still the active one", async () => {
                settingsStore.getConfig.mockReturnValue(stored(null));
                activeGuildFor.mockReturnValue("300");
                readJsonBody.mockResolvedValue({ raidhelper: { enabled: true }, serverSettingsGuildId: "300" });
                const res = mockRes();
                await updateSettings({ headers: {} }, res);
                expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                expect(settingsStore.saveConfig).toHaveBeenCalledWith({ serverSettings: { 300: { raidhelper: expect.objectContaining({ enabled: true }) } } });
            });

            it("without an active server edits the first server, as the page shows it (#927)", async () => {
                settingsStore.getConfig.mockReturnValue(stored(null));
                activeGuildFor.mockReturnValue("");
                readJsonBody.mockResolvedValue({ raidhelper: { enabled: true }, serverSettingsGuildId: "" });
                const res = mockRes();
                await updateSettings({ headers: {} }, res);
                expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                expect(settingsStore.saveConfig.mock.calls[0][0].serverSettings[200].raidhelper).toMatchObject({ enabled: true });
            });

            it("still needs an active server when log channels go along (no first-server fallback)", async () => {
                settingsStore.getConfig.mockReturnValue(stored(null));
                activeGuildFor.mockReturnValue("");
                readJsonBody.mockResolvedValue({ raidhelper: { enabled: true }, logChannels: [], serverSettingsGuildId: "" });
                const res = mockRes();
                await updateSettings({ headers: {} }, res);
                expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                expect(settingsStore.saveConfig).not.toHaveBeenCalled();
            });
        });

        describe("Discord-Server settings", () => {
            const stored = {
                guildId: "200",
                discordServers: {
                    servers: [{ guildId: "200", label: "" }, { guildId: "300", label: "" }],
                    links: [{ from: "200", to: "300", channelId: "301", lang: "en", versions: ["tbc"] }],
                },
            };
            const guild = (id, name, memberCount) => ({ id, name, memberCount });

            it("keeps the server block full-admin-only", () => {
                expect(FULL_ADMIN_KEYS).toContain("discordServers");
            });

            // #1073: its own key, so what Teil B opens for the rank cannot reach the mark by accident.
            it("keeps the mark of a trusted server full-admin-only", () => {
                expect(FULL_ADMIN_KEYS).toContain("trustedServers");
            });

            // #924 sent the signup channels per server as `channels`, #1169 moved them to the server's own
            // settings. A tab still open on an old page may send them, or older parts: ignored, like RETIRED_FIELDS.
            describe("retired parts of the server block (#891, #924, #1169)", () => {
                it.each([
                    ["the channels per server", { channels: { "200": { signupNoteChannelId: "302000" } } }],
                    ["the old flat note channel", { signupNoteChannelId: "302000" }],
                    ["the old flat guild bank channel", { guildBankChannelId: "302000" }],
                    ["the old event server list", { eventGuilds: [{ guildId: "999999" }] }],
                ])("ignores %s and saves nothing for them", async (_name, block) => {
                    settingsStore.getConfig.mockReturnValue(stored);
                    readJsonBody.mockResolvedValue({ discordServers: block });
                    const res = mockRes();
                    await updateSettings({ headers: {} }, res);
                    settingsStore.getConfig.mockReturnValue({});
                    expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                    const saved = settingsStore.saveConfig.mock.calls.map(([partial]) => partial);
                    for (const partial of saved) {
                        expect(partial).not.toHaveProperty("serverSettings");
                        expect(partial).not.toHaveProperty("discordServers");
                    }
                });

                it("still saves the servers sent next to the old channels", async () => {
                    const oneServer = { guildId: "40000", discordServers: { servers: [{ guildId: "40000", label: "" }], links: [] } };
                    settingsStore.getConfig.mockReturnValue(oneServer);
                    readJsonBody.mockResolvedValue({ discordServers: {
                        servers: [{ guildId: "40000", label: "" }, { guildId: "50000", label: "" }],
                        channels: { "50000": { guildBankChannelId: "500001" } },
                    } });
                    const res = mockRes();
                    await updateSettings({ headers: {} }, res);
                    settingsStore.getConfig.mockReturnValue({});
                    expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                    const saved = settingsStore.saveConfig.mock.calls[0][0];
                    expect(saved.discordServers.servers.map((s) => s.guildId)).toEqual(["40000", "50000"]);
                    expect(saved).not.toHaveProperty("serverSettings");
                });
            });

            // #1169: the channel table of the server page sends the two channels as the active server's own keys.
            describe("signup channels of the active server (#1169)", () => {
                const sendFlat = async (sent, active = "300") => {
                    activeGuildFor.mockReturnValue(active);
                    settingsStore.getConfig.mockReturnValue(stored);
                    readJsonBody.mockResolvedValue({ serverSettingsGuildId: active, ...sent });
                    const res = mockRes();
                    try {
                        await updateSettings({ headers: {} }, res);
                    } finally {
                        settingsStore.getConfig.mockReturnValue({});
                        activeGuildFor.mockReturnValue("");
                    }
                    return res;
                };

                it("stores them in the active server's block", async () => {
                    const res = await sendFlat({ guildBankChannelId: " 400001 ", signupNoteChannelId: "" });
                    expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                    expect(settingsStore.saveConfig).toHaveBeenCalledWith(expect.objectContaining({
                        serverSettings: { "300": { guildBankChannelId: "400001", signupNoteChannelId: "" } },
                    }));
                });

                it("refuses a value that is no channel id", async () => {
                    const res = await sendFlat({ guildBankChannelId: "#gildenbank" });
                    expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                    expect(json(res).error).toMatchObject({ code: "invalid_channel" });
                    expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                });

                it("stays full-admin-only, as in the server list before", async () => {
                    requireAdmin.mockReturnValue({ id: "7", isAdmin: false });
                    requireFullAdmin.mockReturnValue(null);
                    await sendFlat({ guildBankChannelId: "400001" });
                    expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                });

                it("refuses a tab loaded on another server with 409, nothing saved", async () => {
                    activeGuildFor.mockReturnValue("300");
                    settingsStore.getConfig.mockReturnValue(stored);
                    readJsonBody.mockResolvedValue({ serverSettingsGuildId: "200", guildBankChannelId: "400001" });
                    const res = mockRes();
                    try {
                        await updateSettings({ headers: {} }, res);
                    } finally {
                        settingsStore.getConfig.mockReturnValue({});
                        activeGuildFor.mockReturnValue("");
                    }
                    expect(res.writeHead).toHaveBeenCalledWith(409, expect.any(Object));
                    expect(json(res).error).toMatchObject({ code: "server_switched" });
                    expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                });

                it("redraws the organizers when the guild bank channel changes", async () => {
                    const availabilityPanel = require("../../../../src/services/signups/availabilityPanel");
                    availabilityPanel.refreshPanels.mockClear();
                    const saved = { ...stored, serverSettings: { "300": { guildBankChannelId: "400001" } } };
                    settingsStore.saveConfig.mockReturnValueOnce(saved);
                    await sendFlat({ guildBankChannelId: "400001" });
                    expect(availabilityPanel.refreshPanels).toHaveBeenCalledWith({ config: saved });
                });

                it("shows the active server's two channels in GET", async () => {
                    activeGuildFor.mockReturnValue("300");
                    settingsStore.getConfig.mockReturnValue({ ...stored, serverSettings: { "300": { guildBankChannelId: "400001" } } });
                    const res = mockRes();
                    try {
                        await getSettings({}, res);
                    } finally {
                        settingsStore.getConfig.mockReturnValue({});
                        activeGuildFor.mockReturnValue("");
                    }
                    expect(body(res).config).toMatchObject({ guildBankChannelId: "400001", signupNoteChannelId: "" });
                });
            });

            it("refuses the block for a limited settings user", async () => {
                requireAdmin.mockReturnValue({ id: "7", isAdmin: false });
                requireFullAdmin.mockReturnValue(null);
                readJsonBody.mockResolvedValue({ discordServers: { eventGuilds: [{ guildId: "999999" }] } });
                await updateSettings({ headers: {} }, mockRes());
                expect(settingsStore.saveConfig).not.toHaveBeenCalled();
            });

            it("puts the server cards into GET /api/settings for a full admin only, no talk card (#897)", async () => {
                settingsStore.getConfig.mockReturnValue(stored);
                discord.getGuild.mockImplementation((id) => (id === "200" ? guild("200", "Pulse Events", 212) : null));
                discord.botPermissionsIn.mockReturnValue([{ key: "ManageRoles", label: "Rollen verwalten", ok: false }]);
                const res = mockRes();
                await getSettings({}, res);
                const { servers, config } = body(res);
                expect(servers.events[0]).toMatchObject({ role: "event", name: "Pulse Events", connected: true, missing: ["Rollen verwalten"] });
                expect(servers.talk).toBeUndefined();
                expect(config.discordServers).toEqual(stored.discordServers);

                requireAdmin.mockReturnValue({ id: "7", isAdmin: false });
                const res2 = mockRes();
                await getSettings({}, res2);
                expect(body(res2).servers).toBeNull();
                expect(body(res2).config.discordServers).toBeUndefined();
                settingsStore.getConfig.mockReturnValue({});
            });

            it("serves the page: servers with categories and language, links, bot servers and versions (#891)", async () => {
                settingsStore.getConfig.mockReturnValue({ ...stored, categoryIds: ["2009"], serverSettings: { "300": { guildBankChannelId: "300009" } } });
                discord.getGuild.mockImplementation((id) => ({
                    ...guild(id, id === "200" ? "Pulse Events" : "Pulse Talk", 10),
                    preferredLocale: id === "300" ? "en-US" : "de",
                }));
                discord.listGuilds.mockReturnValue([{ id: "200", name: "Pulse Events" }, { id: "300", name: "Pulse Talk" }, { id: "400", name: "Andere" }]);
                discord.listTextChannels.mockImplementation((id) => [{ id: `${id}1`, name: "chat", category: "" }]);
                discord.listCategories.mockImplementation((id) => (id === "200" ? [{ id: "2009", name: "Raids" }, { id: "2008", name: "Chat" }] : []));
                const res = mockRes();
                await getDiscordServers({}, res);
                const data = body(res);
                // no talk fields on the page (#897), the signup channels per server (#924)
                expect(data.discordServers).toEqual({ servers: stored.discordServers.servers, links: stored.discordServers.links });
                expect(data.channels).toEqual({
                    "200": { signupNoteChannelId: "", guildBankChannelId: "" },
                    "300": { signupNoteChannelId: "", guildBankChannelId: "300009" },
                });
                expect(data.servers.map((s) => [s.id, s.name, s.raidCategories, s.lang, s.memberCount])).toEqual([
                    ["200", "Pulse Events", 1, "de", 10], ["300", "Pulse Talk", 0, "en", 10],
                ]);
                expect(data.guilds.map((g) => [g.id, g.lang, g.channels[0].id])).toEqual([
                    ["200", "de", "2001"], ["300", "en", "3001"], ["400", "de", "4001"],
                ]);
                expect(data.versions.map((v) => v.id)).toEqual(expect.arrayContaining(["tbc"]));
                expect(data.overlap).toBeUndefined();
                expect(data.talk).toBeUndefined();
                settingsStore.getConfig.mockReturnValue({});
                discord.listCategories.mockReturnValue([]);
            });

            describe("PATCH servers and links (#891)", () => {
                const patchStored = {
                    discordServers: {
                        servers: [{ guildId: "20000", label: "" }, { guildId: "30000", label: "" }],
                        links: [{ from: "20000", to: "30000", channelId: "30001", lang: "en", versions: ["tbc"] }],
                        talkGuildId: "30000", talkPingChannelId: "",
                    },
                };
                const save = async (discordServers) => {
                    settingsStore.getConfig.mockReturnValue(patchStored);
                    readJsonBody.mockResolvedValue({ discordServers });
                    const res = mockRes();
                    await updateSettings({ headers: {} }, res);
                    settingsStore.getConfig.mockReturnValue({});
                    return res;
                };
                const link = { from: "20000", to: "40000", channelId: "40001", lang: "", versions: [] };

                it("stores the servers and links as sent, without touching the talk fields", async () => {
                    await save({
                        servers: [{ guildId: "20000", label: " Raids " }, { guildId: "30000", label: "" }],
                        links: [...patchStored.discordServers.links, { ...link, lang: "de", versions: ["tbc", "tbc"] }],
                    });
                    expect(settingsStore.saveConfig).toHaveBeenCalledWith({
                        discordServers: {
                            servers: [{ guildId: "20000", label: "Raids" }, { guildId: "30000", label: "" }],
                            links: [
                                { from: "20000", to: "30000", channelId: "30001", lang: "en", versions: ["tbc"] },
                                { from: "20000", to: "40000", channelId: "40001", lang: "de", versions: ["tbc"] },
                            ],
                        },
                    });
                });

                it("keeps the Vermerke switch of a link when it is on, and stores no field when it is not (#1078)", async () => {
                    await save({ links: [{ ...link, shareNotes: true }, { ...link, to: "30000", channelId: "30001", shareNotes: "yes" }] });
                    expect(settingsStore.saveConfig).toHaveBeenCalledWith({
                        discordServers: { links: [{ ...link, shareNotes: true }, { ...link, to: "30000", channelId: "30001" }] },
                    });
                });

                describe("the mark of a trusted server (#1073)", () => {
                    const saveMark = async (body) => {
                        settingsStore.getConfig.mockReturnValue(patchStored);
                        readJsonBody.mockResolvedValue(body);
                        const res = mockRes();
                        await updateSettings({ headers: {} }, res);
                        settingsStore.getConfig.mockReturnValue({});
                        return res;
                    };

                    it("hands a full admin's switch on as changes", async () => {
                        const res = await saveMark({ trustedServers: { "20000": true, "30000": false } });
                        expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                        expect(settingsStore.saveConfig).toHaveBeenCalledWith({
                            discordServers: { trustedChanges: { "20000": true, "30000": false } },
                        });
                    });

                    it.each([[true], [false], [null]])("does not hand a sent note of the one-time migration on: %s", async (value) => {
                        const res = await saveMark({ trustedServersMigrated: value, adminRoleIds: ["1"] });
                        expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                        expect(settingsStore.saveConfig).toHaveBeenCalledWith({ adminRoleIds: ["1"] });
                    });

                    it("does not show the note of the one-time migration to the browser", () => {
                        expect(publicConfig({ trustedServersMigrated: true })).toEqual({});
                    });

                    it("goes along with the links of the same save", async () => {
                        await saveMark({ discordServers: { links: [link] }, trustedServers: { "20000": true } });
                        expect(settingsStore.saveConfig).toHaveBeenCalledWith({
                            discordServers: { links: [link], trustedChanges: { "20000": true } },
                        });
                    });

                    it.each([
                        ["an array", ["20000"]],
                        ["a text", "ja"],
                        ["no boolean", { "20000": "ja" }],
                        ["a server off the stored list", { "99999": true }],
                    ])("refuses %s", async (_what, trustedServers) => {
                        const res = await saveMark({ trustedServers });
                        expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                        expect(res.end.mock.calls[0][0]).toContain("invalid_trusted_servers");
                        expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                    });

                    it("refuses a server listed only in the same save: new servers start without the mark", async () => {
                        const res = await saveMark({ discordServers: { servers: [{ guildId: "40000", label: "" }] }, trustedServers: { "40000": true } });
                        expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                        expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                    });
                });

                it("checks links sent alone against the stored servers", async () => {
                    await save({ links: [link] });
                    expect(settingsStore.saveConfig).toHaveBeenCalledWith({ discordServers: { links: [link] } });
                });

                it.each([
                    ["an unknown source server", { links: [{ ...link, from: "99999" }] }, "Unbekannter Quell-Server."],
                    ["a source removed in the same save", { servers: [{ guildId: "30000" }], links: [link] }, "Unbekannter Quell-Server."],
                    ["a missing channel", { links: [{ ...link, channelId: "" }] }, "Kanal fehlt."],
                    ["a target that is no server id", { links: [{ ...link, to: "abc" }] }, "Unbekannter Ziel-Server."],
                    ["a duplicate link", { links: [link, { ...link, channelId: "40002" }] }, "Diese Verknüpfung gibt es schon."],
                    ["an unknown language", { links: [{ ...link, lang: "fr" }] }, "Unbekannte Sprache."],
                    ["an unknown version", { links: [{ ...link, versions: ["wotlk-x"] }] }, "Unbekannte Spielversion."],
                    ["a server id that is no snowflake", { servers: [{ guildId: "x" }] }, "Unbekannter Server."],
                    ["a server twice", { servers: [{ guildId: "20000" }, { guildId: "20000" }] }, "Server doppelt eingetragen."],
                    ["more than ten servers", { servers: Array.from({ length: 11 }, (_, i) => ({ guildId: String(1000 + i) })) }, "Höchstens 10 Server."],
                    ["servers alone that drop a link's source", { servers: [{ guildId: "30000" }] },
                        "Der Server ist noch Quelle einer Verknüpfung – erst die Verknüpfung entfernen."],
                ])("refuses %s with a 400", async (_name, block, message) => {
                    const res = await save(block);
                    expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                    expect(json(res).error).toMatchObject({ code: "invalid_discord_servers", message });
                    expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                });

                it("caps a label at the schema's 60 characters", async () => {
                    await save({ servers: [{ guildId: "20000", label: "x".repeat(80) }, { guildId: "30000" }], links: patchStored.discordServers.links });
                    const sent = settingsStore.saveConfig.mock.calls[0][0].discordServers.servers;
                    expect(sent[0].label).toHaveLength(60);
                });

                // #906: the "PuG-Server" switch survives the save; off is not stored
                it("keeps the PuG-Server switch and drops anything but true", async () => {
                    await save({ servers: [{ guildId: "20000", pug: true }, { guildId: "30000", pug: "yes" }], links: patchStored.discordServers.links });
                    const sent = settingsStore.saveConfig.mock.calls[0][0].discordServers.servers;
                    expect(sent).toEqual([{ guildId: "20000", label: "", pug: true }, { guildId: "30000", label: "" }]);
                });

                // #897: the old ping server (a leftover talkGuildId) is an ordinary server now
                it("removes the old ping server like any other server", async () => {
                    const res = await save({ servers: [{ guildId: "20000" }], links: [] });
                    expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                    expect(settingsStore.saveConfig).toHaveBeenCalledWith({ discordServers: { servers: [{ guildId: "20000", label: "" }], links: [] } });
                });

                it("keeps the stored state intact after the real normalisation", async () => {
                    // saveConfig/getConfig go to the real configStore on a temp file:
                    // a refused save leaves the stored block as it was.
                    const configStore = require("../../../../src/stores/settings/configStore");
                    configStore.useFile(tempStoreFile("ds-891-config.json"));
                    settingsStore.getConfig.mockImplementation(() => configStore.getConfig());
                    settingsStore.saveConfig.mockImplementation((p) => configStore.saveConfig(p));
                    try {
                        configStore.saveConfig({ guildId: "20000", discordServers: patchStored.discordServers });
                        readJsonBody.mockResolvedValue({ discordServers: { servers: [{ guildId: "30000", label: "" }] } });
                        const refused = mockRes();
                        await updateSettings({ headers: {} }, refused);
                        expect(refused.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                        expect(configStore.getConfig().discordServers).toMatchObject({
                            servers: [{ guildId: "20000" }, { guildId: "30000" }],
                            links: [{ from: "20000", to: "30000", channelId: "30001" }],
                        });

                        // removing a plain server with its links goes through as sent
                        configStore.saveConfig({ discordServers: { servers: [...patchStored.discordServers.servers, { guildId: "50000", label: "" }],
                            links: [...patchStored.discordServers.links, { from: "50000", to: "30000", channelId: "30002", lang: "", versions: [] }] } });
                        readJsonBody.mockResolvedValue({ discordServers: { servers: patchStored.discordServers.servers, links: patchStored.discordServers.links } });
                        const ok = mockRes();
                        await updateSettings({ headers: {} }, ok);
                        expect(ok.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                        const stored = configStore.getConfig().discordServers;
                        expect(stored.servers.map((s) => s.guildId)).toEqual(["20000", "30000"]);
                        expect(stored.links).toEqual([{ from: "20000", to: "30000", channelId: "30001", lang: "en", versions: ["tbc"] }]);
                        expect(stored.talkGuildId).toBeUndefined();
                    } finally {
                        configStore.useFile(null);
                        settingsStore.getConfig.mockImplementation(() => ({}));
                        settingsStore.saveConfig.mockImplementation((partial) => ({ ...partial }));
                    }
                });
            });

            it("answers the section to full admins only", async () => {
                requireFullAdmin.mockReturnValue(null);
                const res = mockRes();
                await getDiscordServers({}, res);
                expect(res.end).not.toHaveBeenCalled();
                expect(discord.listGuilds).not.toHaveBeenCalled();
            });
        });

        // Role sync and reminders (#264).
        describe("role sync and reminder settings", () => {
            // #1169: the reminders are no full-admin key any more - settings write of the server decides
            it("keeps the role mapping full-admin-only", async () => {
                expect(FULL_ADMIN_KEYS).toContain("roleSync");
                expect(FULL_ADMIN_KEYS).not.toContain("categoryReminders");

                requireAdmin.mockReturnValue({ id: "7", isAdmin: false });
                requireFullAdmin.mockReturnValue(null);
                readJsonBody.mockResolvedValue({ roleSync: [{ fromGuildId: "100000", fromRoleId: "111111", toGuildId: "300000", toRoleId: "222222", direction: "both" }] });
                await updateSettings({ headers: {} }, mockRes());
                expect(settingsStore.saveConfig).not.toHaveBeenCalled();
            });

            it("serves the reminder view to nobody without settings access (#1169)", async () => {
                requireAdmin.mockReturnValueOnce(null);
                const res = mockRes();
                await getReminders({}, res);
                expect(res.end).not.toHaveBeenCalled();
                expect(discord.listCategories).not.toHaveBeenCalled();
            });

            it("passes a full admin's mapping on and reads a non-list as empty", async () => {
                readJsonBody.mockResolvedValue({ roleSync: "kaputt" });
                await updateSettings({ headers: {} }, mockRes());
                expect(settingsStore.saveConfig).toHaveBeenCalledWith({ roleSync: [] });
            });

            it("refuses a reminder map that is no map, even from a full admin (#1073 part B)", async () => {
                readJsonBody.mockResolvedValue({ categoryReminders: null });
                const res = mockRes();
                await updateSettings({ headers: {} }, res);
                expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
                expect(settingsStore.saveConfig).not.toHaveBeenCalled();
            });

            it("serves the role sync view to full admins only", async () => {
                settingsStore.getConfig.mockReturnValue({ roleSync: [] });
                const res = mockRes();
                await getRoleSync({}, res);
                expect(body(res)).toMatchObject({ roleSync: [], overlaps: [], drift: [], driftTotal: 0, driftError: null });

                requireFullAdmin.mockReturnValue(null);
                const res2 = mockRes();
                await getRoleSync({}, res2);
                expect(res2.end).not.toHaveBeenCalled();
                settingsStore.getConfig.mockReturnValue({});
            });

            it("lists the configured categories with names for the reminders", async () => {
                settingsStore.getConfig.mockReturnValue({
                    guildId: "200000",
                    categoryIds: ["900000"],
                    categoryRoles: { 900000: ["1", "2"] },
                    categoryReminders: { 910000: { missingHours: 24, signedHours: 0, target: "event" } },
                });
                discord.listCategories.mockReturnValue([{ id: "900000", name: "Raids Mittwoch" }]);
                const res = mockRes();
                getReminders({}, res);
                const data = body(res);
                expect(discord.listCategories).toHaveBeenCalledWith("200000");
                expect(data.categories).toEqual([
                    { id: "900000", name: "Raids Mittwoch", roleCount: 2, active: true },
                    { id: "910000", name: "", roleCount: 0, active: false },
                ]);
                expect(data).not.toHaveProperty("pingTargets");
                expect(data.categoryReminders["910000"].missingHours).toBe(24);
                settingsStore.getConfig.mockReturnValue({});
            });

            it("names a category that only exists on a secondary event server (#361)", async () => {
                settingsStore.getConfig.mockReturnValue({
                    discordServers: { eventGuilds: [{ guildId: "200000" }, { guildId: "300000" }] },
                    categoryReminders: { 920000: { missingHours: 0, signedHours: 2, target: "event" } },
                });
                discord.listCategories.mockImplementation((id) => (id === "300000" ? [{ id: "920000", name: "PvP-Raids" }] : []));
                const res = mockRes();
                getReminders({}, res);
                expect(discord.listCategories).toHaveBeenCalledWith("200000");
                expect(discord.listCategories).toHaveBeenCalledWith("300000");
                expect(body(res).categories).toEqual([{ id: "920000", name: "PvP-Raids", roleCount: 0, active: true }]);
                settingsStore.getConfig.mockReturnValue({});
            });
        });
    });
});

// "Andere Versionen ausblenden" (#563): the switch is saved, the settings page
// gets the coming raids per version, and the archive export is a download for
// full admins only.
describe("web/apiRoutes/settings: content switch (#563)", () => {
    const contentVersions = require("../../../../src/services/versions/contentVersions");

    beforeEach(() => {
        requireAdmin.mockReset().mockImplementation(realMiddleware.requireAdmin);
        requireFullAdmin.mockReset().mockImplementation(realMiddleware.requireFullAdmin);
        readJsonBody.mockReset().mockImplementation(realBody.readJsonBody);
        settingsStore.getConfig.mockReturnValue({});
    });

    it("saves hideOtherVersions as a boolean", async () => {
        auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
        auth.checkCsrf.mockReturnValue(true);
        await patch("/api/settings", { hideOtherVersions: true });
        expect(settingsStore.saveConfig).toHaveBeenLastCalledWith({ hideOtherVersions: true });
        await patch("/api/settings", { hideOtherVersions: "yes" });
        expect(settingsStore.saveConfig).toHaveBeenLastCalledWith({ hideOtherVersions: false });
    });

    it("sends the coming raids per version with the settings", async () => {
        auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
        contentVersions.upcomingByVersion.mockReturnValue({ tbc: [{ id: "e1", title: "BT", startTime: 100 }] });
        const res = await get("/api/settings");
        expect(json(res).data.upcomingByVersion).toEqual({ tbc: [{ id: "e1", title: "BT", startTime: 100 }] });
    });

    it("hands a full admin the archive as a CSV download", async () => {
        auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
        const res = await get("/api/settings/archive-export");
        const [code, headers] = res.writeHead.mock.calls[0];
        expect(code).toBe(200);
        expect(headers["Content-Type"]).toBe("text/csv; charset=utf-8");
        expect(headers["Content-Disposition"]).toBe("attachment; filename=\"eventhelper-archiv-tbc-classic-2026-10-01.csv\"");
        const text = res.end.mock.calls[0][0];
        expect(text.charCodeAt(0)).toBe(0xfeff);
        expect(text.slice(1)).toBe("type,versionId\r\nloot,tbc\r\n");
    });

    it("hands the same archive as JSON when asked", async () => {
        auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
        const res = await get("/api/settings/archive-export", { format: "json" });
        const [code, headers] = res.writeHead.mock.calls[0];
        expect(code).toBe(200);
        expect(headers["Content-Disposition"]).toContain(".json\"");
        expect(JSON.parse(res.end.mock.calls[0][0])).toMatchObject({ versions: ["tbc", "classic"], loot: [], attendance: [] });
    });

    it("refuses the export to a settings user who is no full admin", async () => {
        auth.getUser.mockReturnValue({
            id: "7", name: "Bob", isAdmin: false, access: { ...emptyAccess(), settings: { read: true, write: true } },
        });
        const res = await get("/api/settings/archive-export");
        expect(res.writeHead).toHaveBeenCalledWith(403, expect.any(Object));
    });

    // #957: the sections of Alle Server › Einstellungen answer full admins only
    describe("Alle Server › Einstellungen (#957)", () => {
        const settingsWriter = () => ({
            id: "7", name: "Bob", isAdmin: false, access: { ...emptyAccess(), settings: { read: true, write: true } },
        });

        it.each(["/api/settings/discord-servers", "/api/settings/role-sync"])(
            "refuses %s to a settings writer who is no full admin", async (path) => {
                auth.getUser.mockReturnValue(settingsWriter());
                const res = await get(path);
                expect(res.writeHead).toHaveBeenCalledWith(403, expect.any(Object));
            });

        it("serves the reminders to a full admin", async () => {
            auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
            const res = await get("/api/settings/reminders");
            expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
            expect(json(res).data).toHaveProperty("categories");
        });

        // #1169: the orga with settings write keeps the reminders of its own categories itself
        describe("reminders of the active server's categories (#1169)", () => {
            const reader = () => ({
                id: "8", name: "Rita", isAdmin: false, access: { ...emptyAccess(), settings: { read: true, write: false } },
            });
            const stored = {
                ...knownServers("guild-1"),
                categoryReminders: { 123456: { missingHours: 24 }, 999999: { missingHours: 12 } },
            };
            beforeEach(() => {
                auth.checkCsrf.mockReturnValue(true);
                categoriesOnActiveServer("123456");
                settingsStore.getConfig.mockReturnValue(stored);
            });
            afterEach(() => {
                noActiveServer();
                settingsStore.getConfig.mockReturnValue({});
            });

            it("serves a settings writer the rules of the own categories only", async () => {
                auth.getUser.mockReturnValue(settingsWriter());
                const res = await get("/api/settings/reminders");
                expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                expect(Object.keys(json(res).data.categoryReminders)).toEqual(["123456"]);
            });

            it("saves a settings writer's rule of an own category and keeps the other servers' rules", async () => {
                auth.getUser.mockReturnValue(settingsWriter());
                const res = await patch("/api/settings", { categoryReminders: { 123456: { missingHours: 6 } } });
                expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                const saved = settingsStore.saveConfig.mock.calls.at(-1)[0];
                expect(saved.categoryReminders["123456"]).toMatchObject({ missingHours: 6 });
                expect(saved.categoryReminders["999999"]).toMatchObject({ missingHours: 12 });
            });

            it("refuses a settings writer's rule of a category of another server", async () => {
                auth.getUser.mockReturnValue(settingsWriter());
                const res = await patch("/api/settings", {
                    categoryReminders: { 123456: { missingHours: 24 }, 999999: { missingHours: 1 } },
                });
                expect(res.writeHead).toHaveBeenCalledWith(403, expect.any(Object));
                expect(settingsStore.saveConfig).not.toHaveBeenCalled();
            });

            it("refuses the reminders to a reader without write, view and change alike", async () => {
                auth.getUser.mockReturnValue(reader());
                const view = await get("/api/settings/reminders");
                expect(view.writeHead).toHaveBeenCalledWith(403, expect.any(Object));
                const change = await patch("/api/settings", { categoryReminders: { 123456: { missingHours: 6 } } });
                expect(change.writeHead).toHaveBeenCalledWith(403, expect.any(Object));
                expect(settingsStore.saveConfig).not.toHaveBeenCalled();
            });

            it("still takes a full admin's whole map", async () => {
                auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
                await patch("/api/settings", { categoryReminders: {} });
                expect(settingsStore.saveConfig).toHaveBeenLastCalledWith({ categoryReminders: {} });
            });
        });

        // What every server shares (connections, game version)
        // only a full admin writes - reading stays open, the pages need it.
        it("lists the shared keys that only a full admin writes", () => {
            const { SHARED_WRITE_KEYS } = require("../../../../src/web/apiRoutes/system/settings");
            expect([...SHARED_WRITE_KEYS].sort()).toEqual([
                "blizzard", "botLanguageDefault", "discordVisualsDefault", "guildId", "hideOtherVersions", "mainVersion", "versionSettings",
            ]);
        });

        it.each([
            ["botLanguageDefault", "en"],
            ["discordVisualsDefault", { setupImage: false }],
            ["blizzard", { region: "eu" }],
            ["mainVersion", "tbc"],
            ["hideOtherVersions", true],
            ["versionSettings", {}],
            ["guildId", "other-home-server"],
        ])("refuses %s to a settings writer who is no full admin", async (key, value) => {
            auth.checkCsrf.mockReturnValue(true);
            auth.getUser.mockReturnValue(settingsWriter());
            const res = await patch("/api/settings", { [key]: value });
            expect(res.writeHead).toHaveBeenCalledWith(403, expect.any(Object));
            expect(settingsStore.saveConfig).not.toHaveBeenCalled();
        });

        // #1169: the defaults of every server and the signup channels of a server stay full-admin-only,
        // both for a writer bound to the active server (the rank, #1073 part B) and one whose roles count
        describe.each([["bound to the rank", () => {}], ["whose roles count", rolesCount]])(
            "a settings writer %s", (_name, setUp) => {
                it.each([
                    ["botLanguageDefault", "en"],
                    ["discordVisualsDefault", { setupImage: false }],
                    ["signupNoteChannelId", "400002"],
                    ["guildBankChannelId", "400001"],
                ])("gets a 403 for %s", async (key, value) => {
                    setUp();
                    activeGuildFor.mockReturnValue("g1");
                    settingsStore.getConfig.mockReturnValue(knownServers("g1"));
                    auth.checkCsrf.mockReturnValue(true);
                    auth.getUser.mockReturnValue(settingsWriter());
                    const res = await patch("/api/settings", { [key]: value, serverSettingsGuildId: "g1" });
                    expect(res.writeHead).toHaveBeenCalledWith(403, expect.any(Object));
                    expect(settingsStore.saveConfig).not.toHaveBeenCalled();
                });
            });

        it("still takes a settings writer's server settings such as the category sheets", async () => {
            auth.checkCsrf.mockReturnValue(true);
            auth.getUser.mockReturnValue(settingsWriter());
            const res = await patch("/api/settings", { categorySheets: {} });
            expect(res.writeHead).not.toHaveBeenCalledWith(403, expect.any(Object));
            expect(settingsStore.saveConfig).toHaveBeenCalled();
        });

        it("still shows the shared game version to a settings writer", async () => {
            settingsStore.getConfig.mockReturnValue({ guildId: "g1", mainVersion: "tbc", versionSettings: { classic: { hidden: true } } });
            auth.getUser.mockReturnValue(settingsWriter());
            const res = await get("/api/settings");
            expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
            expect(json(res).data.config).toMatchObject({ mainVersion: "tbc", versionSettings: { classic: { hidden: true } } });
        });
    });
});
