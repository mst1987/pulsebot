const { mockRes, json, routerClient } = require("../../../helpers/http");

jest.mock("../../../../src/web/http/auth", () => ({
    getUser: jest.fn(),
    // "Ansicht als Rolle": the caller's own rights, and starting/stopping the view
    getRealUser: jest.fn(),
    setViewAs: jest.fn(() => true),
    csrfToken: jest.fn(),
    checkCsrf: jest.fn(),
    setActiveGuild: jest.fn(),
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
// "Für dich" has its own test (test/web/dashboard/dashboardPersonal.test.js); here only who gets it
jest.mock("../../../../src/web/dashboard/dashboardPersonal", () => ({
    loadPersonal: jest.fn(async () => ({ upcoming: [], upcomingError: null, attendance: null, recent: [], profile: { characters: 0, hints: [] } })),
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
    loadMissingChannels: jest.fn(() => Promise.resolve([])),
    loadTrialEndings: jest.fn(() => Promise.resolve([])),
    dashboardVersions: jest.fn(() => ({ mainVersion: "tbc", versions: [{ id: "tbc", label: "TBC Anniversary", short: "TBC", count: 0 }] })),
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
const auth = require("../../../../src/web/http/auth");
const settingsStore = require("../../../../src/stores/settings/settingsStore");
const { activeGuildFor } = require("../../../../src/web/http/activeGuild");
const dashboardData = require("../../../../src/web/dashboard/dashboardData");
const { loadPersonal } = require("../../../../src/web/dashboard/dashboardPersonal");
const discord = require("../../../../src/services/discord/discord");
const { handle, get } = routerClient(require("../../../../src/web/apiRoutes/system/dashboard"));

describe("web/apiRoutes/dashboard", () => {
    describe("GET /api/dashboard", () => {
        it("returns 401 for an anonymous caller", async () => {
            auth.getUser.mockReturnValue(null);
            const res = mockRes();
            const handled = await handle("/api/dashboard", { method: "GET" }, res);
            expect(handled).toBe(true);
            expect(res.writeHead).toHaveBeenCalledWith(401, expect.any(Object));
            expect(json(res)).toEqual({ error: { code: "unauthorized", message: expect.any(String) } });
        });

        it("asks for the latest report of the active server only (#920)", async () => {
            auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
            activeGuildFor.mockReturnValue("guild-2");
            await get("/api/dashboard");
            expect(dashboardData.loadLatestReport).toHaveBeenLastCalledWith(expect.objectContaining({ guildId: "guild-2" }));
            // no active server: "" - loadLatestReport then has no report at all, never another server's
            activeGuildFor.mockReturnValue("");
            await get("/api/dashboard");
            expect(dashboardData.loadLatestReport).toHaveBeenLastCalledWith(expect.objectContaining({ guildId: "" }));
        });

        it("lists a raid whose channel is gone as a task with \"Kanal neu anlegen\" (#537)", async () => {
            auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
            activeGuildFor.mockReturnValue("guild-1");
            dashboardData.loadMissingChannels.mockResolvedValueOnce([{ eventId: "eh-1", title: "Karazhan", startTime: 2000, channelName: "mi-kara" }]);
            const res = await get("/api/dashboard");
            expect(dashboardData.loadMissingChannels).toHaveBeenCalledWith("guild-1", expect.any(Number), { categoryIds: null });
            const task = json(res).data.tasks.find((t) => t.id === "channel-missing:eh-1");
            expect(task).toMatchObject({
                title: "Kanal von Karazhan fehlt", tone: "bad", href: "/raids/detail?event=eh-1",
                action: { kind: "recreateChannel", eventId: "eh-1", label: "Kanal neu anlegen" },
            });
        });

        it("lists a trial ending soon as a calm task with take-over / extend (#658)", async () => {
            const user = { id: "1", name: "Admin", isAdmin: true };
            auth.getUser.mockReturnValue(user);
            activeGuildFor.mockReturnValue("guild-1");
            dashboardData.loadTrialEndings.mockResolvedValueOnce([{
                rosterId: "r1", rosterName: "Donnerstag", userId: "222222222222222222", displayName: "Zibbo",
                trialUntil: "2026-10-12T18:00:00.000Z", overdue: false, extendTo: "2026-10-26T18:00:00.000Z",
            }]);
            const res = await get("/api/dashboard");
            expect(dashboardData.loadTrialEndings).toHaveBeenCalledWith("guild-1", expect.objectContaining({ id: "1" }));
            const task = json(res).data.tasks.find((t) => t.id === "trial:r1:222222222222222222");
            expect(task).toMatchObject({
                tone: "accent", href: "/roster/r/r1", ref: { title: "Donnerstag" },
                action: { kind: "rosterTrial", rosterId: "r1", userId: "222222222222222222", extendTo: "2026-10-26T18:00:00.000Z" },
            });
            expect(task.title).toContain("Zibbo");
        });

        it("gives a raider (own signup only) \"Für dich\" and the top items, nothing of the orga", async () => {
            const raider = { id: "7", name: "Rai", isAdmin: false, access: { signup: { read: true, write: true } } };
            auth.getUser.mockReturnValue(raider);
            activeGuildFor.mockReturnValue("guild-1");
            dashboardData.loadLatestReport.mockReturnValue({ id: "r1", zone: "BT", generatedAt: 5, problems: 3, gearRaiders: 7 });
            dashboardData.loadInbox.mockReturnValue([{ id: "s1", items: [1] }]);
            dashboardData.loadNextRaids.mockClear();
            dashboardData.loadRecentEvents.mockClear();
            dashboardData.loadTopLoot.mockReturnValue({ items: [{ itemId: 1 }], configured: 1 });

            const data = json(await get("/api/dashboard")).data;

            expect(loadPersonal).toHaveBeenCalledWith("guild-1", raider, expect.objectContaining({ versionId: "tbc" }));
            expect(data.orga).toBe(false);
            expect(data.personal).toMatchObject({ upcoming: [], recent: [] });
            expect(dashboardData.loadNextRaids).not.toHaveBeenCalled();
            expect(dashboardData.loadRecentEvents).not.toHaveBeenCalled();
            expect(data.nextRaid).toBeNull();
            expect(data.areas).toBeNull();
            expect(data.tasks).toEqual([]);
            expect(data.topLoot.items).toHaveLength(1);
        });

        it("keeps the orga block from a raider role that reads the raids", async () => {
            const reader = { id: "8", name: "Rai", isAdmin: false, access: { raids: { read: true, write: false }, signup: { read: true, write: true } } };
            auth.getUser.mockReturnValue(reader);
            activeGuildFor.mockReturnValue("guild-1");
            dashboardData.loadNextRaids.mockClear();
            dashboardData.loadRecentEvents.mockClear();
            dashboardData.loadLatestReport.mockReturnValue({ id: "r1", zone: "BT", generatedAt: 5, problems: 3, gearRaiders: 7 });
            dashboardData.loadInbox.mockReturnValue([{ id: "s1", items: [1] }]);
            loadPersonal.mockClear();

            const data = json(await get("/api/dashboard")).data;

            expect(data.orga).toBe(false);
            expect(dashboardData.loadNextRaids).not.toHaveBeenCalled();
            expect(dashboardData.loadRecentEvents).not.toHaveBeenCalled();
            expect(data.nextRaid).toBeNull();
            expect(data.areas).toBeNull();
            expect(data.tasks).toEqual([]);
            // reading the raids opens no category in "Für dich": it lists what one may sign up for (dashboard.forYou.test.js)
            expect(loadPersonal).toHaveBeenCalledWith("guild-1", reader, expect.not.objectContaining({ orga: expect.anything() }));
        });

        it("keeps the orga block from a raider role even with the right to change raids - an area is no orga rank", async () => {
            const writerRaider = { id: "10", name: "Mo", isAdmin: false, access: { raids: { read: true, write: true }, dashboard: { read: true, write: false } } };
            auth.getUser.mockReturnValue(writerRaider);
            activeGuildFor.mockReturnValue("guild-1");
            const data = json(await get("/api/dashboard")).data;
            expect(data.orga).toBe(false);
            expect(data.areas).toBeNull();
        });

        it("shows the orga block to an orga role, each task still only for whoever can do it", async () => {
            const writer = { id: "9", name: "Lead", isAdmin: false, isOrga: true, access: { raids: { read: true, write: true }, dashboard: { read: true, write: false } } };
            auth.getUser.mockReturnValue(writer);
            activeGuildFor.mockReturnValue("guild-1");
            dashboardData.loadNextRaids.mockResolvedValue({ raids: [{ id: "n1", title: "BT", startTime: 2000, sheet: null, planning: "sheet" }], error: null });
            dashboardData.loadRecentEvents.mockResolvedValue({ events: [{ id: "e1", title: "Hyjal", startTime: 1000, pendingLogCount: 2, logs: [] }], error: null });
            dashboardData.loadLatestReport.mockReturnValue({ id: "r1", zone: "BT", generatedAt: 5, problems: 3, gearRaiders: 7 });
            dashboardData.loadInbox.mockReturnValue([{ id: "s1", items: [1] }]);

            const data = json(await get("/api/dashboard")).data;

            expect(data.orga).toBe(true);
            expect(data.nextRaid).toMatchObject({ id: "n1" });
            expect(data.areas).toMatchObject({ lastReport: { id: "r1" } });
            // sheet and logs take raids write; reviewing (cla write) and importing (history write) it does not have
            expect(data.tasks.map((t) => t.id)).toEqual(["sheet", "logs"]);
        });

        // #729: the orga of a category (a manager of its current roster, no orga rank) - the block with their categories only
        describe("for the orga of a category", () => {
            const rosterStore = require("../../../../src/stores/roster/rosterStore");
            const categoryRoster = require("../../../../src/services/roster/categoryRoster");
            const { getRaidEvent } = require("../../../../src/stores/events/raidEventStore");
            const ROSTER = { id: "r1", categoryId: "cat1", versionId: "tbc", guildId: "guild-1", managers: { userIds: ["m1"], roleIds: [] }, members: {}, roleIds: [] };
            const MANAGER = { id: "m1", name: "Mgr", isAdmin: false, access: { raids: { read: true, write: false }, dashboard: { read: true, write: false } } };
            const spies = [];
            beforeEach(() => {
                spies.push(jest.spyOn(rosterStore, "listRosters").mockReturnValue([ROSTER]));
                spies.push(jest.spyOn(categoryRoster, "currentRoster").mockImplementation((cat) => (cat === "cat1" ? ROSTER : null)));
                spies.push(jest.spyOn(categoryRoster, "rosterOfEvent").mockImplementation((ev) => (ev.categoryId === "cat1" ? ROSTER : null)));
                spies.push(jest.spyOn(categoryRoster, "isCurrentRoster").mockImplementation((r) => r === ROSTER));
                // the raids are Raid-Helper events with a snapshot: rh-1 of cat1, rh-2 of cat2, both on the active server (#925)
                getRaidEvent.mockImplementation((id) => ({ "rh-1": { id: "rh-1", guildId: "guild-1", categoryId: "cat1" }, "rh-2": { id: "rh-2", guildId: "guild-1", categoryId: "cat2" } })[id] || null);
                auth.getUser.mockReturnValue(MANAGER);
                activeGuildFor.mockReturnValue("guild-1");
            });
            afterEach(() => {
                while (spies.length) spies.pop().mockRestore();
                getRaidEvent.mockImplementation(() => null);
            });

            it("gets the orga block, its raids and tasks filtered to their categories, no server figures", async () => {
                dashboardData.loadNextRaids.mockResolvedValue({ raids: [{ id: "rh-1", title: "BT", startTime: 2000, sheet: null, planning: "sheet", categoryId: "cat1" }], error: null });
                dashboardData.loadRecentEvents.mockResolvedValue({ events: [{ id: "rh-1", title: "Hyjal", startTime: 1000, pendingLogCount: 2, logs: [] }], error: null });
                dashboardData.loadMissingChannels.mockResolvedValueOnce([{ eventId: "rh-1", title: "BT", startTime: 2000 }, { eventId: "rh-2", title: "Fremd", startTime: 2000 }]);
                const data = json(await get("/api/dashboard")).data;
                expect(data.orga).toBe(true);
                expect(data.canCreate).toBe(true);
                expect(dashboardData.loadNextRaids).toHaveBeenLastCalledWith("guild-1", 2, { versionId: "tbc", categoryIds: ["cat1"] });
                expect(dashboardData.loadRecentEvents).toHaveBeenLastCalledWith("guild-1", 5, { versionId: "tbc", categoryIds: ["cat1"] });
                expect(dashboardData.loadMissingChannels).toHaveBeenLastCalledWith("guild-1", expect.any(Number), { categoryIds: ["cat1"] });
                expect(data.nextRaid).toMatchObject({ id: "rh-1" });
                // the sheet (`orgaScoped`) and their own raid's channel; the logs take `cla` write, which they lack
                expect(data.tasks.map((t) => t.id)).toEqual(["channel-missing:rh-1", "sheet"]);
                expect(data.tasks[0].action).toMatchObject({ kind: "recreateChannel", eventId: "rh-1" });
                expect(data.areas).toBeNull();
            });

            it("keeps the logs of the last raids on their own raids only, as /api/raids/past (review #729)", async () => {
                dashboardData.loadRecentEvents.mockResolvedValue({
                    events: [
                        { id: "rh-1", title: "Hyjal", startTime: 1000, pendingLogCount: 2, logs: [{ title: "Log" }] },
                        { id: "rh-2", title: "Fremd", startTime: 900, pendingLogCount: 1, logs: [{ title: "Fremdlog" }] },
                    ],
                    error: null,
                });
                const data = json(await get("/api/dashboard")).data;
                expect(data.recentEvents.events.map((e) => [e.id, e.logs.length, e.pendingLogCount])).toEqual([["rh-1", 1, 2], ["rh-2", 0, 0]]);
            });

            it("gives a global orga without `raids` write that manages a roster the actions of its own raids (review #729)", async () => {
                auth.getUser.mockReturnValue({ ...MANAGER, isOrga: true });
                dashboardData.loadNextRaids.mockResolvedValue({ raids: [{ id: "rh-1", title: "BT", startTime: 2000, sheet: null, planning: "sheet" }, { id: "rh-2", title: "Fremd", startTime: 3000, sheet: null, planning: "sheet" }], error: null });
                dashboardData.loadRecentEvents.mockResolvedValue({ events: [], error: null });
                dashboardData.loadMissingChannels.mockResolvedValueOnce([{ eventId: "rh-1", title: "BT", startTime: 2000 }, { eventId: "rh-2", title: "Fremd", startTime: 2000 }]);
                const data = json(await get("/api/dashboard")).data;
                // as before it sees every raid; it may act on its own one only
                expect(dashboardData.loadNextRaids).toHaveBeenLastCalledWith("guild-1", 2, { versionId: "tbc", categoryIds: null });
                const missing = data.tasks.filter((t) => t.id.startsWith("channel-missing:"));
                expect(missing.map((t) => [t.id, !!t.action])).toEqual([["channel-missing:rh-1", true], ["channel-missing:rh-2", false]]);
                expect(data.tasks.find((t) => t.id === "sheet")).toMatchObject({ count: 0, href: "/raids/detail?event=rh-1" });
            });

            it("may open the Raid-Details of their raid, not of another category's", async () => {
                dashboardData.loadNextRaidDetails.mockResolvedValueOnce({ error: null, raid: { id: "rh-1", classes: [] } });
                let res = mockRes();
                await handle("/api/dashboard/next-raid", { method: "GET" }, res, new URL("http://x/api/dashboard/next-raid?event=rh-1"));
                expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
                res = mockRes();
                await handle("/api/dashboard/next-raid", { method: "GET" }, res, new URL("http://x/api/dashboard/next-raid?event=rh-2"));
                expect(res.writeHead).toHaveBeenCalledWith(403, expect.any(Object));
                expect(json(res).error.code).toBe("not_category_orga");
            });
        });

        it("returns 403 for a logged-in non-admin", async () => {
            auth.getUser.mockReturnValue({ id: "1", name: "Bob", isAdmin: false });
            const res = mockRes();
            await handle("/api/dashboard", { method: "GET" }, res);
            expect(res.writeHead).toHaveBeenCalledWith(403, expect.any(Object));
            expect(json(res)).toEqual({ error: { code: "forbidden", message: expect.any(String) } });
        });

        it("assembles next raid, tasks, area figures, loot and last raids for an admin", async () => {
            auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
            activeGuildFor.mockReturnValue("guild-1");
            discord.listGuilds.mockReturnValue([{ id: "guild-1", name: "Pulse" }]);
            settingsStore.getConfig.mockReturnValue({ blizzard: { realmSlug: "thunderstrike", region: "eu" } });
            settingsStore.listRecruitmentPosts.mockReturnValue([{ id: "p1" }, { id: "p2" }]);
            const next = { id: "n1", title: "Black Temple", startTime: 2000, sheet: null };
            const after = { id: "n2", title: "Hyjal", startTime: 3000, sheet: { url: "u" } };
            dashboardData.loadNextRaids.mockResolvedValue({ raids: [next, after], error: null });
            dashboardData.loadRecentEvents.mockResolvedValue({
                events: [{ id: "e1", title: "Hyjal", startTime: 1000, pendingLogCount: 2, logs: [] }], error: null,
            });
            dashboardData.loadLatestReport.mockReturnValue({ id: "r1", zone: "Black Temple", generatedAt: 5, problems: 3, gearRaiders: 7 });
            dashboardData.loadInbox.mockReturnValue([{ id: "s1", items: [1, 2] }]);
            dashboardData.loadRosterFigures.mockReturnValue({ total: 27, withoutDiscord: 2 });
            dashboardData.loadNewLoot.mockReturnValue({ count: 3, since: 1000000 });
            dashboardData.loadTopLoot.mockReturnValue({ items: [{ itemId: 30883, character: "Kilrogg" }], configured: 3 });

            const res = await get("/api/dashboard");

            expect(dashboardData.loadNextRaids).toHaveBeenCalledWith("guild-1", 2, { versionId: "tbc", categoryIds: null });
            expect(dashboardData.loadRecentEvents).toHaveBeenCalledWith("guild-1", 5, { versionId: "tbc", categoryIds: null });
            // "Neuer Loot" counts from the newest past raid's start
            expect(dashboardData.loadNewLoot).toHaveBeenCalledWith(1000, { versionId: "tbc", guildId: "guild-1" });
            const data = json(res).data;
            expect(data.kicker).toEqual({ guild: "Pulse", realm: "Thunderstrike EU" });
            expect(data.nextRaid).toEqual(next);
            expect(data.followingRaid).toEqual(after);
            expect(data.tasks.map((t) => t.id)).toEqual(["sheet", "gear", "logs", "inbox"]);
            expect(data.areas).toEqual({
                lastReport: { id: "r1", zone: "Black Temple", generatedAt: 5, problems: 3, gearRaiders: 7 },
                newLoot: { count: 3, since: 1000000 },
                roster: { total: 27, withoutDiscord: 2 },
            });
            // recruitment posts are no figure of the start page any more
            expect(data.areas.recruitment).toBeUndefined();
            expect(data.recentEvents.events[0]).toMatchObject({ id: "e1", icon: "achievement_boss_archimonde-" });
            expect(data.topLoot).toEqual({ items: [{ itemId: 30883, character: "Kilrogg" }], configured: 3 });
            expect(data.activeGuildId).toBe("guild-1");
            // the old configuration counters are gone
            expect(data.stats).toBeUndefined();
            expect(data.recentReports).toBeUndefined();
            // The version toggle shared by the three tiles (#545): nothing asked = the main version.
            expect(data.version).toBe("tbc");
            expect(data.mainVersion).toBe("tbc");
            expect(data.versions).toEqual([{ id: "tbc", label: "TBC Anniversary", short: "TBC", count: 0 }]);
        });

        it("passes the game version filter through to every tile with game content (#545, #741)", async () => {
            auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
            activeGuildFor.mockReturnValue("guild-1");
            settingsStore.getConfig.mockReturnValue({ mainVersion: "tbc", categoryVersion: { cat2: "forever" } });
            dashboardData.loadNextRaids.mockResolvedValue({ raids: [], error: null });
            dashboardData.loadRecentEvents.mockResolvedValue({ events: [], error: null });
            dashboardData.dashboardVersions.mockReturnValue({
                mainVersion: "tbc",
                versions: [
                    { id: "tbc", label: "TBC Anniversary", short: "TBC", count: 3 },
                    { id: "forever", label: "WoW Forever", short: "Forever", count: 1 },
                ],
            });

            const res = await get("/api/dashboard", { version: "forever" });

            expect(dashboardData.loadNextRaids).toHaveBeenCalledWith("guild-1", 2, { versionId: "forever", categoryIds: null });
            expect(dashboardData.loadRecentEvents).toHaveBeenCalledWith("guild-1", 5, { versionId: "forever", categoryIds: null });
            expect(dashboardData.loadTopLoot).toHaveBeenCalledWith(5, "forever", "guild-1");
            // the latest report, the new loot and the roster figures follow it too (#741)
            expect(dashboardData.loadLatestReport).toHaveBeenCalledWith({ guildId: "guild-1", versionId: "forever" });
            expect(dashboardData.loadNewLoot).toHaveBeenCalledWith(0, { versionId: "forever", guildId: "guild-1" });
            expect(dashboardData.loadRosterFigures).toHaveBeenCalledWith("guild-1", { versionId: "forever" });
            const data = json(res).data;
            expect(data.version).toBe("forever");
            // Every version dashboardVersions() found, plus the main one.
            expect(data.versions.map((v) => v.id).sort()).toEqual(["forever", "tbc"]);

            // strictly one version (#741): "all" is the main version
            const all = await get("/api/dashboard", { version: "all" });
            expect(dashboardData.loadNextRaids).toHaveBeenLastCalledWith("guild-1", 2, { versionId: "tbc", categoryIds: null });
            expect(json(all).data.version).toBe("tbc");
        });

        it("shows no tasks and no next raid when nothing is due", async () => {
            auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
            dashboardData.loadNextRaids.mockResolvedValue({ raids: [], error: "Raid-Helper down" });
            dashboardData.loadRecentEvents.mockResolvedValue({ events: [], error: null });
            dashboardData.loadLatestReport.mockReturnValue(null);
            dashboardData.loadInbox.mockReturnValue([]);
            const res = await get("/api/dashboard");
            const data = json(res).data;
            expect(data.nextRaid).toBeNull();
            expect(data.nextRaidError).toBe("Raid-Helper down");
            expect(data.tasks).toEqual([]);
            expect(dashboardData.loadNewLoot).toHaveBeenCalledWith(0, { versionId: "tbc", guildId: "guild-1" });
        });

        it("keeps the icon a last raid brings and reads a bare title within its own version", async () => {
            auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
            dashboardData.loadNextRaids.mockResolvedValue({ raids: [], error: null });
            dashboardData.loadRecentEvents.mockResolvedValue({
                events: [
                    { id: "b", title: "Barrow Deeps", startTime: 2, logs: [], icon: "achievement_dungeon_vaultofthewardens" },
                    { id: "h", title: "Hyjal", startTime: 1, logs: [], versionId: "forever" },
                ],
                error: null,
            });
            const data = json(await get("/api/dashboard")).data;
            expect(data.recentEvents.events.map((e) => e.icon)).toEqual(["achievement_dungeon_vaultofthewardens", "achievement_zone_mount-hyjal"]);
        });
    });

    describe("GET /api/dashboard/next-raid", () => {
        it("is the orga block's: a raider role with the dashboard and raids read gets 403 (Oct 2026)", async () => {
            auth.getUser.mockReturnValue({ id: "8", name: "Rai", isAdmin: false, access: { dashboard: { read: true, write: false }, raids: { read: true, write: false } } });
            dashboardData.loadNextRaidDetails.mockClear();
            const res = mockRes();
            await handle("/api/dashboard/next-raid", { method: "GET" }, res, new URL("http://x/api/dashboard/next-raid?event=ev1"));
            expect(res.writeHead).toHaveBeenCalledWith(403, expect.any(Object));
            expect(dashboardData.loadNextRaidDetails).not.toHaveBeenCalled();
        });

        it("needs an event id", async () => {
            auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
            const res = mockRes();
            await handle("/api/dashboard/next-raid", { method: "GET" }, res, new URL("http://x/api/dashboard/next-raid"));
            expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
        });

        it("answers 404 for an unknown event and 400 when Raid-Helper failed", async () => {
            auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
            const url = new URL("http://x/api/dashboard/next-raid?event=ev9");
            dashboardData.loadNextRaidDetails.mockResolvedValueOnce({ error: "Event nicht gefunden.", notFound: true });
            let res = mockRes();
            await handle("/api/dashboard/next-raid", { method: "GET" }, res, url);
            expect(res.writeHead).toHaveBeenCalledWith(404, expect.any(Object));
            dashboardData.loadNextRaidDetails.mockResolvedValueOnce({ error: "down", notFound: false });
            res = mockRes();
            await handle("/api/dashboard/next-raid", { method: "GET" }, res, url);
            expect(res.writeHead).toHaveBeenCalledWith(400, expect.any(Object));
        });

        it("returns the raid details for the active guild", async () => {
            auth.getUser.mockReturnValue({ id: "1", name: "Admin", isAdmin: true });
            activeGuildFor.mockReturnValue("guild-1");
            dashboardData.loadNextRaidDetails.mockResolvedValueOnce({ error: null, raid: { id: "ev1", classes: [] } });
            const res = mockRes();
            await handle("/api/dashboard/next-raid", { method: "GET" }, res, new URL("http://x/api/dashboard/next-raid?event=ev1"));
            expect(dashboardData.loadNextRaidDetails).toHaveBeenCalledWith("guild-1", "ev1");
            expect(json(res)).toEqual({ data: { raid: { id: "ev1", classes: [] }, activeGuildId: "guild-1" } });
        });

        it("is closed to anonymous callers", async () => {
            auth.getUser.mockReturnValue(null);
            const res = mockRes();
            await handle("/api/dashboard/next-raid", { method: "GET" }, res, new URL("http://x/api/dashboard/next-raid?event=ev1"));
            expect(res.writeHead).toHaveBeenCalledWith(401, expect.any(Object));
        });
    });
});
