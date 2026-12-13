const { mockRes, json, routerClient } = require("../../../helpers/http");

jest.mock("../../../../src/web/http/auth", () => ({
    getUser: jest.fn(),
    // "Ansicht als Rolle": the caller's own rights, and starting/stopping the view
    getRealUser: jest.fn(),
    setViewAs: jest.fn(() => true),
    csrfToken: jest.fn(),
    checkCsrf: jest.fn(),
    setActiveGuild: jest.fn(),
    // whose servers the switcher lists (#1074): a full admin unless a test says otherwise
    guildViewerOf: jest.fn(() => ({ id: "1", guildAccess: { isAdmin: true, guilds: {} } })),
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
    allRaidTemplates: jest.fn(() => []),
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
// The account's menu language: none saved unless a test says otherwise.
jest.mock("../../../../src/stores/settings/userPrefsStore", () => ({
    getLang: jest.fn(() => ""),
    setLang: jest.fn((userId, lang) => (["de", "en"].includes(String(lang).trim().toLowerCase()) ? { lang: String(lang).trim().toLowerCase() } : { code: "unknown_lang" })),
}));
jest.mock("../../../../src/web/dashboard/dashboardData", () => ({
    loadNextRaids: jest.fn(() => Promise.resolve({ raids: [], error: null })),
    loadNextRaidDetails: jest.fn(() => Promise.resolve({ error: "Event nicht gefunden.", notFound: true })),
    loadLatestReport: jest.fn(() => null),
    loadRosterFigures: jest.fn(() => null),
    loadInbox: jest.fn(() => []),
    loadNewLoot: jest.fn(() => ({ count: 0, since: 0 })),
    loadRecentEvents: jest.fn(() => Promise.resolve({ events: [], error: null })),
    annotateUpcomingExtras: jest.fn((events) => events),
    loadTopLoot: jest.fn(() => ({ items: [], configured: 0 })),
    loadChannelArchive: jest.fn(() => null),
}));
// The dashboard asks GitHub how far the server is behind main. Unmocked, this
// suite really called api.github.com (found by the network guard, #432) - and
// its task list then depended on whether the checkout was current.
jest.mock("../../../../src/web/http/deployStatus", () => ({
    deployStatus: jest.fn(() => Promise.resolve({ status: "current", behind: 0, behindSince: "", latest: null })),
}));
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
jest.mock("../../../../src/services/logcheck/reportList", () => ({
    prepareReportList: jest.fn((reports, query) => ({
        items: reports, sort: (query && query.sort) || "date", dir: (query && query.dir) || "desc", page: 1, totalPages: 1, total: reports.length, pageSize: 15,
    })),
    annotateLogCategories: jest.fn((items) => items),
    annotateReportEvents: jest.fn((reports) => reports),
    logPostedAt: jest.fn((l) => (l && l.postedAt) || 0),
    // the Log-Auswertung list is pure; the route tests run the real one
    prepareClaList: jest.fn((...args) => jest.requireActual("../../../../src/services/logcheck/reportList").prepareClaList(...args)),
    claRowFromLog: jest.fn((...args) => jest.requireActual("../../../../src/services/logcheck/reportList").claRowFromLog(...args)),
}));
jest.mock("../../../../src/services/logcheck/logEventMatch", () => ({
    annotateMatches: jest.fn((items) => items),
    autoMatches: jest.fn(() => []),
}));
jest.mock("../../../../src/classes/warcraftlogs", () => jest.fn());
jest.mock("../../../../src/stores/loot/lootStore", () => ({
    addImport: jest.fn(() => ({ added: 0, skipped: 0 })),
    listByEvent: jest.fn(() => []),
    listByCharacter: jest.fn(() => []),
    listAll: jest.fn(() => []),
    eventsWithLoot: jest.fn(() => []),
    setEventCategory: jest.fn(() => 0),
    removeItems: jest.fn(() => 0),
    clearEvent: jest.fn(() => 0),
    repairItemNames: jest.fn(() => Promise.resolve(0)),
    decorate: jest.fn((it) => it),
}));
jest.mock("../../../../src/web/loot/lootAwards", () => ({
    listAwards: jest.fn(() => ({
        items: [], page: 1, pageSize: 25, total: 0, totalPages: 1,
        topItemCount: 0, contents: [], reasons: [], unknownContentCount: 0,
    })),
    PAGE_SIZE: 25,
}));
jest.mock("../../../../src/services/characters/characterInfo", () => ({
    rememberFromLoot: jest.fn(),
    annotatedCharacters: jest.fn(() => []),
    resolveMissing: jest.fn(() => Promise.resolve({
        fromExport: 0, fromReports: 0, fromWcl: 0, checkedReports: 0, pendingReports: 0, missing: [], unlinked: [], error: "",
    })),
}));
jest.mock("../../../../src/stores/roster/characterStore", () => ({
    getCharacter: jest.fn(() => null),
    listCharacters: jest.fn(() => []),
    characterMap: jest.fn(() => ({})),
}));
jest.mock("../../../../src/stores/roster/raiderCharactersStore", () => ({
    getCategoryAssignments: jest.fn(() => ({})),
    listAllAssignments: jest.fn(() => ({})),
    setCategoryAssignments: jest.fn(),
    resolveAssignmentProfiles: jest.fn(() => ({})),
}));
// The report-file scan behind the gear-issue column has its own test
// (charGearIssues.test.js) — here it is only an input to the roster join.
jest.mock("../../../../src/web/characters/charGearIssues", () => ({
    latestIssuesByCharacter: jest.fn(() => ({})),
    issuesForCharacter: jest.fn(() => null),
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
}));
jest.mock("../../../../src/services/events/raidEventGroups", () => ({
    loadEventGroups: jest.fn(() => Promise.resolve({ groups: [], error: null })),
    eventLookbackSince: jest.fn(() => 0),
    fetchEventsCached: jest.fn(() => Promise.resolve({ events: [] })),
}));
// The row shaping is pure and runs for real; the past-raid load rescans the
// event snapshot and has its own test (raidListing.test.js).
jest.mock("../../../../src/services/events/overview/raidListing", () => ({
    ...jest.requireActual("../../../../src/services/events/overview/raidListing"),
    loadPastRaids: jest.fn(() => Promise.resolve({ events: [], error: null })),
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
jest.mock("../../../../src/stores/events/eventSheetStore", () => ({
    getEventSheet: jest.fn(() => null),
    markEventSheetFilled: jest.fn(),
    markEventSheetPosted: jest.fn(),
}));
jest.mock("../../../../src/stores/events/eventSoftresStore", () => ({
    getEventSoftres: jest.fn(() => null),
    saveEventSoftres: jest.fn(),
    setEventSoftresLink: jest.fn(),
    markEventSoftresPosted: jest.fn(),
}));
jest.mock("../../../../src/stores/events/eventLootSystemStore", () => ({
    setEventLootSystem: jest.fn(),
    lootSystemOf: jest.fn(() => ({
        system: "softres", label: "Softres", source: "default", categorySystem: "softres", categoryLabel: "Softres", softresExtra: false, softres: true,
    })),
}));
jest.mock("../../../../src/utils/loot/softres", () => ({
    parseInstancesFromTitle: jest.fn(() => []),
    targetSizeForInstances: jest.fn(() => 0),
    catalogue: jest.fn(() => []),
    editionOf: jest.fn(() => ""),
    codesForRulesetInstances: jest.fn((ids) => jest.requireActual("../../../../src/utils/loot/softres").codesForRulesetInstances(ids, "tbc")),
    createRaid: jest.fn(),
}));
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
const mockRaidHelperSlots = jest.fn(() => []);
jest.mock("../../../../src/services/setup/setupEditor", () => ({
    ...jest.requireActual("../../../../src/services/setup/setupEditor"),
    raidHelperSlots: (...args) => mockRaidHelperSlots(...args),
}));
jest.mock("../../../../src/services/plans/serverPlan", () => {
    const actual = jest.requireActual("../../../../src/services/plans/serverPlan");
    return { ...actual, serverFeatures: jest.fn(actual.serverFeatures) };
});

const auth = require("../../../../src/web/http/auth");
const { serverFeatures } = require("../../../../src/services/plans/serverPlan");
const settingsStore = require("../../../../src/stores/settings/settingsStore");
const { activeGuildFor } = require("../../../../src/web/http/activeGuild");
const discord = require("../../../../src/services/discord/discord");
const { AREA_IDS, emptyAccess, fullAccess } = require("../../../../src/config/permissions");
const { post, handle } = routerClient(require("../../../../src/web/apiRoutes/system/session"));

describe("web/apiRoutes/session", () => {
    describe("GET /api/session", () => {
        it("returns user + csrfToken + guilds + activeGuildId for a logged-in admin", async () => {
            auth.getUser.mockReturnValue({ id: "42", name: "Anna", isAdmin: true });
            auth.getRealUser.mockReturnValue({ id: "42", name: "Anna", isAdmin: true });
            auth.csrfToken.mockReturnValue("csrf-abc");
            discord.listGuilds.mockReturnValue([{ id: "g1", name: "Meine Gilde" }]);
            activeGuildFor.mockReturnValue("g1");
            const res = mockRes();
            const handled = await handle("/api/session", { method: "GET" }, res);
            expect(handled).toBe(true);
            expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
            const data = json(res).data;
            // a full admin may look at the menu as a role ("Ansicht als Rolle")
            expect(data.user).toEqual({ id: "42", name: "Anna", isAdmin: true, isServerAdmin: false, isOrga: true, orgaCategories: [], planFeatures: [], versionFeatures: [], access: fullAccess(), allAccess: fullAccess(), canViewAs: true, audience: expect.any(Object), orgaRoles: [] });
            // a full admin gets who sees every area
            expect(Object.keys(data.user.audience)).toEqual(AREA_IDS);
            expect(data.csrfToken).toBe("csrf-abc");
            expect(data.guilds).toEqual([{ id: "g1", name: "Meine Gilde", role: "", label: "", iconUrl: "" }]);
            expect(data.activeGuildId).toBe("g1");
            expect(data.areas.map((a) => a.id)).toEqual(AREA_IDS);
        });

        it("names the features of the active server's plan (#1080)", async () => {
            auth.getUser.mockReturnValue({ id: "42", name: "Anna", isAdmin: true });
            activeGuildFor.mockReturnValue("g7");
            serverFeatures.mockReturnValueOnce(["test"]);
            const res = mockRes();
            await handle("/api/session", { method: "GET" }, res);
            expect(serverFeatures).toHaveBeenCalledWith("g7");
            expect(json(res).data.user.planFeatures).toEqual(["test"]);
        });

        describe("the version features of the menu (no entry asks for one today: a test entry)", () => {
            const { MENU } = require("../../../../src/config/menu");
            const ENTRY = { id: "test-version-feature", versionFeature: "wowheadLinks" };
            beforeEach(() => MENU.push(ENTRY));
            afterEach(() => {
                MENU.splice(MENU.indexOf(ENTRY), 1);
                settingsStore.getConfig.mockReturnValue({});
            });
            const off = ["tbc", "classic", "forever"].reduce((acc, v) => ({ ...acc, [v]: { disabled: ["wowheadLinks"] } }), {});

            it("names those on for some version, none while switched off everywhere", async () => {
                auth.getUser.mockReturnValue({ id: "42", name: "Anna", isAdmin: true });
                let res = mockRes();
                await handle("/api/session", { method: "GET" }, res);
                expect(json(res).data.user.versionFeatures).toEqual(["wowheadLinks"]);
                settingsStore.getConfig.mockReturnValue({ versionSettings: off });
                res = mockRes();
                await handle("/api/session", { method: "GET" }, res);
                expect(json(res).data.user.versionFeatures).toEqual([]);
            });

            it("counts only the versions shown: on for a hidden version only, the entry stays hidden", async () => {
                auth.getUser.mockReturnValue({ id: "42", name: "Anna", isAdmin: true });
                // Forever and Classic have the Wowhead links on, but only TBC is shown
                settingsStore.getConfig.mockReturnValue({ mainVersion: "tbc", hideOtherVersions: true, versionSettings: { tbc: off.tbc } });
                const res = mockRes();
                await handle("/api/session", { method: "GET" }, res);
                expect(json(res).data.user.versionFeatures).toEqual([]);
            });
        });

        it("sends the Discord picture of the login, else the one the bot knows", async () => {
            auth.csrfToken.mockReturnValue("csrf-abc");
            activeGuildFor.mockReturnValue("g1");
            auth.getUser.mockReturnValue({ id: "42", name: "Anna", isAdmin: true, avatarUrl: "https://cdn/login.png" });
            let res = mockRes();
            await handle("/api/session", { method: "GET" }, res);
            expect(json(res).data.user.avatarUrl).toBe("https://cdn/login.png");

            auth.getUser.mockReturnValue({ id: "42", name: "Anna", isAdmin: true });
            discord.avatarUrlFor.mockReturnValueOnce("https://cdn/member.png");
            res = mockRes();
            await handle("/api/session", { method: "GET" }, res);
            expect(discord.avatarUrlFor).toHaveBeenCalledWith("g1", "42");
            expect(json(res).data.user.avatarUrl).toBe("https://cdn/member.png");
        });

        // The content switch of the menu (#563): main version, hiding, the versions offered.
        it("sends the content switch to a menu user, nothing to a caller without menu", async () => {
            auth.getUser.mockReturnValue({ id: "42", name: "Anna", isAdmin: true });
            settingsStore.getConfig.mockReturnValue({ mainVersion: "forever", hideOtherVersions: true });
            const res = mockRes();
            await handle("/api/session", { method: "GET" }, res);
            expect(json(res).data.content).toEqual({
                mainVersion: "forever", hideOtherVersions: true,
                versions: [{
                    id: "forever", label: "WoW Forever", short: "Forever", icon: "/versions/forever.png", color: "#4da3ff", custom: false,
                    examples: expect.objectContaining({ short: "Barrow" }),
                }],
            });
            auth.getUser.mockReturnValue(null);
            const anon = mockRes();
            await handle("/api/session", { method: "GET" }, anon);
            expect(json(anon).data.content).toBeNull();
            settingsStore.getConfig.mockReturnValue({});
        });

        // #897: every server of the list is an equal one, there is no talk role any more.
        it("tags the configured servers in the guild list", async () => {
            auth.getUser.mockReturnValue({ id: "42", name: "Anna", isAdmin: true });
            settingsStore.getConfig.mockReturnValue({ guildId: "g1", discordServers: { servers: [{ guildId: "g1" }, { guildId: "g2" }], links: [] } });
            discord.listGuilds.mockReturnValue([{ id: "g1", name: "Events" }, { id: "g2", name: "Talk" }, { id: "g3", name: "Andere" }]);
            const res = mockRes();
            await handle("/api/session", { method: "GET" }, res);
            expect(json(res).data.guilds.map((g) => g.role)).toEqual(["event", "event", ""]);
            settingsStore.getConfig.mockReturnValue({});
        });

        it("returns user: null, no csrfToken, and no guilds for an anonymous caller", async () => {
            auth.getUser.mockReturnValue(null);
            const res = mockRes();
            await handle("/api/session", { method: "GET" }, res);
            expect(auth.csrfToken).not.toHaveBeenCalled();
            const data = json(res).data;
            expect(data).toMatchObject({ user: null, csrfToken: null, guilds: [], activeGuildId: "" });
        });

        it("returns no guilds for a logged-in caller with no area at all", async () => {
            auth.getUser.mockReturnValue({ id: "7", name: "Bob", isAdmin: false });
            auth.getRealUser.mockReturnValue({ id: "7", name: "Bob", isAdmin: false });
            auth.csrfToken.mockReturnValue("csrf-bob");
            discord.listGuilds.mockReturnValue([{ id: "g1", name: "Meine Gilde" }]);
            const res = mockRes();
            await handle("/api/session", { method: "GET" }, res);
            const data = json(res).data;
            expect(data.user).toEqual({ id: "7", name: "Bob", isAdmin: false, isServerAdmin: false, isOrga: false, orgaCategories: [], access: emptyAccess(), allAccess: emptyAccess(), canViewAs: false, audience: {}, orgaRoles: [] });
            expect(data.guilds).toEqual([]);
            expect(data.activeGuildId).toBe("");
        });

        // #1072: the client's only sign of the rank; it stays no full admin
        it("delivers isServerAdmin for the rank on the active server, without the rights of a full admin", async () => {
            const rank = { id: "7", name: "Bob", isAdmin: false, isServerAdmin: true, isOrga: true, access: fullAccess() };
            auth.getUser.mockReturnValue(rank);
            auth.getRealUser.mockReturnValue(rank);
            const res = mockRes();
            await handle("/api/session", { method: "GET" }, res);
            expect(json(res).data.user).toMatchObject({ isAdmin: false, isServerAdmin: true, isOrga: true, canViewAs: false, access: fullAccess() });
        });

        // #729: the orga of a category - the client shows them the orga's parts of their raids
        it("names the categories whose current roster the caller manages - with the viewed roles under \"Ansicht als\"", async () => {
            const rosterStore = require("../../../../src/stores/roster/rosterStore");
            const categoryRoster = require("../../../../src/services/roster/categoryRoster");
            const roster = { id: "r1", categoryId: "cat1", guildId: "g1", managers: { userIds: ["7"], roleIds: [] } };
            const list = jest.spyOn(rosterStore, "listRosters").mockReturnValue([roster, { id: "r2", categoryId: "cat2", guildId: "g1", managers: { userIds: ["8"] } }]);
            const current = jest.spyOn(categoryRoster, "currentRoster").mockImplementation((cat) => (cat === "cat1" ? roster : { id: "r2", categoryId: "cat2", guildId: "g1", managers: { userIds: ["8"] } }));
            try {
                const bob = { id: "7", name: "Bob", isAdmin: false, access: { ...emptyAccess(), raids: { read: true, write: false } } };
                auth.getUser.mockReturnValue(bob);
                auth.getRealUser.mockReturnValue(bob);
                let res = mockRes();
                await handle("/api/session", { method: "GET" }, res);
                expect(json(res).data.user).toMatchObject({ isOrga: false, orgaCategories: ["cat1"] });
                // a full admin looking as a raider: their own account manages cat1, the view does not
                auth.getUser.mockReturnValue({ ...bob, viewAs: { roleIds: [], at: Date.now() } });
                auth.getRealUser.mockReturnValue({ ...bob, isAdmin: true });
                res = mockRes();
                await handle("/api/session", { method: "GET" }, res);
                expect(json(res).data.user.orgaCategories).toEqual([]);
            } finally {
                list.mockRestore();
                current.mockRestore();
            }
        });

        // "Orga-Bereich" (design canvas Oct 2026): who sees each area the caller may open.
        it("says per area the caller may open whether everyone sees it, and which roles", async () => {
            auth.getUser.mockReturnValue({ id: "7", name: "Bob", isAdmin: false, access: { ...emptyAccess(), raids: { read: true, write: true }, signup: { read: true, write: true } } });
            auth.getRealUser.mockReturnValue({ id: "7", name: "Bob", isAdmin: false });
            // the rights of the active server g1 (#925); the full admin roles stay global
            activeGuildFor.mockReturnValue("g1");
            settingsStore.getConfig.mockReturnValue({
                adminRoleIds: ["r-admin"],
                serverSettings: {
                    g1: {
                        baseAccess: { signup: { read: true, write: true } },
                        orgaRoleIds: ["r-lead"],
                        rolePermissions: { "r-lead": { raids: { read: true, write: true } }, "r-raider": { raids: { read: true, write: false } }, "r-admin": { raids: { read: true, write: true } } },
                        userPermissions: { 99: { raids: { read: true, write: false } } },
                    },
                    // another server's orga role is not named here
                    g2: { orgaRoleIds: ["r-raider"] },
                },
            });
            discord.listRoles.mockReturnValue([{ id: "r-lead", name: "Raidleitung" }, { id: "r-raider", name: "Mo Raider" }, { id: "r-admin", name: "Officer" }]);
            const res = mockRes();
            await handle("/api/session", { method: "GET" }, res);
            const { audience, orgaRoles, isOrga } = json(res).data.user;
            // Bob holds no orga role (the session says so); the orga roles are named for the zones
            expect(isOrga).toBe(false);
            expect(orgaRoles).toEqual(["Raidleitung"]);
            // only the areas Bob may open
            expect(Object.keys(audience).sort()).toEqual(["raids", "signup"]);
            expect(audience.signup).toEqual({ everyone: true, roles: [], writers: [], raiders: [], accounts: 0 });
            // admin roles see everything and are not listed
            // "Mo Raider" is a raider role that reads the raids: a raider page, the orga role named apart
            expect(audience.raids).toEqual({ everyone: true, roles: ["Raidleitung"], writers: ["Raidleitung"], raiders: ["Mo Raider"], accounts: 1 });
            settingsStore.getConfig.mockReturnValue({});
            activeGuildFor.mockReturnValue("");
        });

        // A limited user still needs the guild switcher to load anything.
        it("returns the guilds for a non-admin who holds at least one area", async () => {
            auth.getUser.mockReturnValue({
                id: "7", name: "Bob", isAdmin: false, access: { ...emptyAccess(), raids: { read: true, write: false } },
            });
            auth.csrfToken.mockReturnValue("csrf-bob");
            auth.guildViewerOf.mockReturnValueOnce({ id: "7", guildAccess: { isAdmin: false, guilds: { g1: { isMember: true } } } });
            discord.listGuilds.mockReturnValue([{ id: "g1", name: "Meine Gilde" }]);
            activeGuildFor.mockReturnValue("g1");
            const res = mockRes();
            await handle("/api/session", { method: "GET" }, res);
            const data = json(res).data;
            expect(data.guilds).toEqual([{ id: "g1", name: "Meine Gilde", role: "", label: "", iconUrl: "" }]);
            expect(data.activeGuildId).toBe("g1");
            expect(data.user.access.raids).toEqual({ read: true, write: false });
        });

        // #1074: nobody reads the name of a server that is not theirs
        describe("the servers it lists", () => {
            const bob = { id: "7", name: "Bob", isAdmin: false, access: { ...emptyAccess(), raids: { read: true, write: false } } };
            const listed = async () => {
                const res = mockRes();
                await handle("/api/session", { method: "GET" }, res);
                return json(res).data.guilds.map((g) => g.id);
            };

            beforeEach(() => {
                auth.getUser.mockReturnValue(bob);
                discord.listGuilds.mockReturnValue([{ id: "g1", name: "Meine Gilde" }, { id: "g2", name: "Fremde Gilde" }]);
            });

            afterEach(() => {
                auth.guildViewerOf.mockReturnValue({ id: "1", guildAccess: { isAdmin: true, guilds: {} } });
                settingsStore.getConfig.mockReturnValue({});
            });

            it("shows a member their server and not the foreign one", async () => {
                auth.guildViewerOf.mockReturnValue({ id: "7", guildAccess: { isAdmin: false, guilds: { g1: { isMember: true } } } });
                expect(await listed()).toEqual(["g1"]);
            });

            it("lists nothing for the base access alone", async () => {
                settingsStore.getConfig.mockReturnValue({ serverSettings: { g1: { baseAccess: { raids: { read: true, write: false } } } } });
                auth.guildViewerOf.mockReturnValue({ id: "7", guildAccess: { isAdmin: false, guilds: { g1: { access: bob.access } } } });
                expect(await listed()).toEqual([]);
            });

            it("lists a server where the account holds a grant of its own", async () => {
                settingsStore.getConfig.mockReturnValue({ serverSettings: { g2: { userPermissions: { 7: { raids: { read: true, write: false } } } } } });
                auth.guildViewerOf.mockReturnValue({ id: "7", guildAccess: { isAdmin: false, guilds: {} } });
                expect(await listed()).toEqual(["g2"]);
            });

            it("still shows a full admin every server of the bot", async () => {
                auth.guildViewerOf.mockReturnValue({ id: "1", guildAccess: { isAdmin: true, guilds: {} } });
                expect(await listed()).toEqual(["g1", "g2"]);
            });
        });
    });

    describe("POST /api/session/guild", () => {
        // #1074: the rule of the list holds for the switch as well
        describe("for someone who is no full admin", () => {
            const memberOfG1 = { id: "7", guildAccess: { isAdmin: false, guilds: { g1: { isMember: true }, g2: { access: {} } } } };

            beforeEach(() => {
                auth.setActiveGuild.mockClear();
                auth.getUser.mockReturnValue({ id: "7", name: "Bob", isAdmin: false, access: { ...emptyAccess(), raids: { read: true, write: false } } });
                auth.checkCsrf.mockReturnValue(true);
                auth.guildViewerOf.mockReturnValue(memberOfG1);
                discord.listGuilds.mockReturnValue([{ id: "g1", name: "Meine Gilde" }, { id: "g2", name: "Fremde Gilde" }]);
            });

            afterEach(() => {
                auth.guildViewerOf.mockReturnValue({ id: "1", guildAccess: { isAdmin: true, guilds: {} } });
            });

            it("switches to their own server", async () => {
                const res = await post("/api/session/guild", { guildId: "g1" });
                expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                expect(auth.setActiveGuild).toHaveBeenCalledWith(expect.any(Object), "g1");
            });

            it("refuses a foreign server with 403 and stays where it is", async () => {
                const res = await post("/api/session/guild", { guildId: "g2" });
                expect(res.writeHead).toHaveBeenCalledWith(403, expect.any(Object));
                expect(json(res).error.code).toBe("other_server");
                expect(auth.setActiveGuild).not.toHaveBeenCalled();
            });

            it("may still clear the selection", async () => {
                const res = await post("/api/session/guild", { guildId: "" });
                expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                expect(auth.setActiveGuild).toHaveBeenCalledWith(expect.any(Object), "");
            });
        });

        it("returns 403 when the CSRF token is invalid", async () => {
            auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
            auth.checkCsrf.mockReturnValue(false);
            const res = await post("/api/session/guild", { guildId: "g1" });
            expect(res.writeHead).toHaveBeenCalledWith(403, expect.any(Object));
            expect(json(res)).toEqual({ error: { code: "csrf", message: expect.any(String) } });
            expect(auth.setActiveGuild).not.toHaveBeenCalled();
        });

        it("returns 400 for an unknown guildId", async () => {
            auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
            auth.checkCsrf.mockReturnValue(true);
            discord.listGuilds.mockReturnValue([{ id: "g1", name: "Meine Gilde" }]);
            const res = await post("/api/session/guild", { guildId: "does-not-exist" });
            expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
            expect(json(res)).toEqual({ error: { code: "unknown_guild", message: expect.any(String) } });
            expect(auth.setActiveGuild).not.toHaveBeenCalled();
        });

        it("switches to the given guild on success", async () => {
            auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
            auth.checkCsrf.mockReturnValue(true);
            discord.listGuilds.mockReturnValue([{ id: "g1", name: "Meine Gilde" }]);
            const res = await post("/api/session/guild", { guildId: "g1" });
            expect(auth.setActiveGuild).toHaveBeenCalledWith(expect.any(Object), "g1");
            expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
            expect(json(res)).toEqual({ data: { activeGuildId: "g1" } });
        });

        it("clears the selection when guildId is empty", async () => {
            auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
            auth.checkCsrf.mockReturnValue(true);
            discord.listGuilds.mockReturnValue([{ id: "g1", name: "Meine Gilde" }]);
            const res = await post("/api/session/guild", { guildId: "" });
            expect(auth.setActiveGuild).toHaveBeenCalledWith(expect.any(Object), "");
            expect(json(res)).toEqual({ data: { activeGuildId: "" } });
        });
    });

    describe("Ansicht als Rolle — /api/session/view-as", () => {
        const RAIDER = "111111111111111111";
        const admin = { id: "42", name: "Anna", isAdmin: true, access: fullAccess() };
        // While the view runs, the gate only sees the role's rights — here: nothing at all.
        const viewed = { ...admin, isAdmin: false, access: emptyAccess(), viewAs: { roleIds: [RAIDER], at: 1 } };

        beforeEach(() => {
            auth.setViewAs.mockClear();
            discord.listRoles.mockReturnValue([{ id: RAIDER, name: "Raider", color: "#aabbcc" }, { id: "999999999999999999", name: "Gast", color: "" }]);
            activeGuildFor.mockReturnValue("g1");
            settingsStore.getConfig.mockReturnValue({ ...settingsStore.getConfig(), guildId: "g1", adminRoleIds: [], serverSettings: { g1: { rolePermissions: { [RAIDER]: { signup: { read: true, write: true } } } } } });
        });
        afterEach(() => activeGuildFor.mockReturnValue(""));

        it("lists the roles for a real full admin, marked with what is configured", async () => {
            auth.getUser.mockReturnValue(admin);
            auth.getRealUser.mockReturnValue(admin);
            const res = mockRes();
            await handle("/api/session/view-as", { method: "GET" }, res);
            expect(json(res).data.roles).toEqual([
                { id: RAIDER, name: "Raider", color: "#aabbcc", admin: false, configured: true },
                { id: "999999999999999999", name: "Gast", color: "", admin: false, configured: false },
            ]);
        });

        it("refuses anyone who is not a full admin by their own rights", async () => {
            const member = { id: "7", name: "Bob", isAdmin: false, access: { ...emptyAccess(), signup: { read: true, write: true } } };
            auth.getUser.mockReturnValue(member);
            auth.getRealUser.mockReturnValue(member);
            auth.checkCsrf.mockReturnValue(true);
            const list = mockRes();
            await handle("/api/session/view-as", { method: "GET" }, list);
            expect(list.writeHead).toHaveBeenCalledWith(403, expect.any(Object));
            const start = await post("/api/session/view-as", { roleIds: [RAIDER] });
            expect(start.writeHead).toHaveBeenCalledWith(403, expect.any(Object));
            expect(auth.setViewAs).not.toHaveBeenCalled();
        });

        it("starts the view with known roles only", async () => {
            auth.getUser.mockReturnValue(admin);
            auth.getRealUser.mockReturnValue(admin);
            auth.checkCsrf.mockReturnValue(true);
            const res = await post("/api/session/view-as", { roleIds: [RAIDER, "123456789012345678"] });
            expect(auth.setViewAs).toHaveBeenCalledWith(expect.anything(), [RAIDER]);
            expect(json(res)).toEqual({ data: { viewAs: { roleIds: [RAIDER] } } });
        });

        it("stops the view even though the viewed role may open nothing — and needs the CSRF token", async () => {
            auth.getUser.mockReturnValue(viewed);
            auth.getRealUser.mockReturnValue(admin);
            auth.checkCsrf.mockReturnValue(false);
            const refused = await post("/api/session/view-as", { stop: true });
            expect(refused.writeHead).toHaveBeenCalledWith(403, expect.any(Object));
            expect(auth.setViewAs).not.toHaveBeenCalled();
            auth.checkCsrf.mockReturnValue(true);
            const res = await post("/api/session/view-as", { stop: true });
            expect(auth.setViewAs).toHaveBeenCalledWith(expect.anything(), null);
            expect(json(res)).toEqual({ data: { viewAs: null } });
        });

        it("reports the running view with role names in the session, while the rest of the menu is gated by the role", async () => {
            auth.getUser.mockReturnValue(viewed);
            auth.getRealUser.mockReturnValue(admin);
            const res = mockRes();
            await handle("/api/session", { method: "GET" }, res);
            const user = json(res).data.user;
            expect(user.isAdmin).toBe(false);
            expect(user.canViewAs).toBe(true);
            expect(user.viewAs).toEqual({ roleIds: [RAIDER], roleNames: ["Raider"], at: 1 });
            // any other endpoint follows the role's (empty) rights
            const dash = mockRes();
            await handle("/api/dashboard", { method: "GET" }, dash);
            expect(dash.writeHead).toHaveBeenCalledWith(403, expect.any(Object));
        });
    });

    describe("POST /api/session/lang", () => {
        const userPrefs = require("../../../../src/stores/settings/userPrefsStore");

        it("saves the language for the caller's own account", async () => {
            auth.getUser.mockReturnValue({ id: "42", name: "Anna", isAdmin: true });
            auth.checkCsrf.mockReturnValue(true);
            const res = await post("/api/session/lang", { lang: "en" });
            expect(userPrefs.setLang).toHaveBeenCalledWith("42", "en");
            expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
            expect(json(res)).toEqual({ data: { lang: "en" } });
        });

        it("is open to a limited member, not only to admins", async () => {
            auth.getUser.mockReturnValue({ id: "7", name: "Bob", isAdmin: false, access: { ...emptyAccess(), signup: { read: true, write: true } } });
            auth.checkCsrf.mockReturnValue(true);
            const res = await post("/api/session/lang", { lang: "de" });
            expect(userPrefs.setLang).toHaveBeenCalledWith("7", "de");
            expect(json(res)).toEqual({ data: { lang: "de" } });
        });

        it("refuses an unknown language with 400", async () => {
            auth.getUser.mockReturnValue({ id: "42", name: "Anna", isAdmin: true });
            auth.checkCsrf.mockReturnValue(true);
            const res = await post("/api/session/lang", { lang: "fr" });
            expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
            expect(json(res)).toEqual({ error: { code: "unknown_lang", message: expect.any(String) } });
        });

        it("needs the CSRF token and a login", async () => {
            auth.getUser.mockReturnValue({ id: "42", name: "Anna", isAdmin: true });
            auth.checkCsrf.mockReturnValue(false);
            const res = await post("/api/session/lang", { lang: "en" });
            expect(res.writeHead).toHaveBeenCalledWith(403, expect.any(Object));
            auth.getUser.mockReturnValue(null);
            const anon = await post("/api/session/lang", { lang: "en" });
            expect(anon.writeHead).toHaveBeenCalledWith(401, expect.any(Object));
            expect(userPrefs.setLang).not.toHaveBeenCalled();
        });

        it("hands the saved language out with the session", async () => {
            auth.getUser.mockReturnValue({ id: "42", name: "Anna", isAdmin: true });
            userPrefs.getLang.mockReturnValueOnce("en");
            const res = mockRes();
            await handle("/api/session", { method: "GET" }, res);
            expect(userPrefs.getLang).toHaveBeenCalledWith("42");
            expect(json(res).data.user.lang).toBe("en");
        });
    });
});
