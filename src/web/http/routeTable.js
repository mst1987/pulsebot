// The one table of every /api/* route: each apiRoutes/*.js exports `routes`,
// this module collects them, and both the dispatcher (apiRouter.js) and the
// area gate (apiAccess.js) read from here — so a path can no longer be
// registered in one place and forgotten in the other.
//
// An entry is `{ method, path, handler, area | auth | adminOnly, level?, feature? }`:
//   area      the menu area(s) that open it (one id or a list; any one at the
//             required level lets the call through); the level follows the
//             method — GET reads, everything else writes — unless `level` says so
//   auth      "none"  — answers for anyone (session bootstrap, the public raid plan)
//             "menu"  — any menu user, whatever area (the guild switcher)
//             "token" — bearer-token endpoints; the handler checks the token itself
//   adminOnly an entry that belongs to no area on purpose: full admins only
//   feature   the plan feature the active server needs (config/plans.js), else 403
//             "plan_required" - for everyone, full admins too (docs/server-plans.md)
// A handler built with withUser({ orgaScoped }) carries the mark itself
// (isOrgaScoped): the area gate then lets the orga of a category in as well.
// An entry with none of these is admin-only too (fail-closed), and a test keeps
// that state explicit (test/web/http/apiAccess.test.js).
//
// `sharedData: true` (#1072) marks a route on data no single server owns (a global
// store, another account's data by id). The server-admin rank does not count there:
// the gate and the handler read the user with their role rights only (apiRouter.js,
// auth.getUser). The rank comes from Discord, and anyone can create a Discord server.
// The same goes for a server's rights (#1073): an administrator gives themselves any role and is to
// set its base access and grants, so they count there only on a server a full admin marked as trusted
// (userAccess.sharedDataAccess).
//
// A handler built with withUser({ serverAdmin }) carries a mark too (#1073 part B, isServerAdminRoute): a
// full admin or the server-admin rank of the active server, on something of that one server. Such a
// route cannot be `sharedData` as well, the rank does not count there (checked at load).
//
// Paths are exact; the /api layer carries its parameters in the query and the
// body (`/api/raids/detail?event=<id>`), never in the path.
const MODULES = [
    "system/session", "system/dashboard", "system/version", "discord/channels", "system/settings", "loot/topItems", "discord/talkOverview", "discord/pugInvites", "system/raidhelperRetirement", "system/wclGuilds", "system/twitch", "system/versionLaunch", "system/gameData",
    "loot/ingest", "roster/kader", "roster/vermerke", "discord/botCommands", "roster/raiderCharacters", "roster/roster", "roster/rosters", "roster/rosterRoles", "roster/rosterMembers", "roster/rosterImage", "roster/rosterAdmin", "roster/profile", "roster/gearCheck", "roster/gearFinder", "system/foreverItems", "system/raidArt", "roster/leaderFlags", "loot/syncKeys", "roster/profileTwitch", "roster/characters", "events/signups", "loot/lootCouncil", "loot/lootCouncilBis",
    "events/raids", "events/raidDetail", "events/voice", "events/setup", "events/setupGear", "raidplan/raidplan", "raidplan/raidplanModels", "raidplan/raidplanSection", "events/eventManage", "events/eventSeries", "system/gameVersions",
    "events/notifyTemplates", "events/raidTemplates", "system/recruitment", "loot/history", "system/cla", "events/availability", "events/raidHubs", "discord/orgaHub", "events/attendance", "loot/guildBank", "system/addons", "system/addonCenter", "system/serverPlans", "discord/roleMessages", "discord/discordRoles", "discord/discordMembers", "system/system", "discord/discordOverview", "discord/pugOnboarding",
];

const METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);

/** Collects and checks the tables; a bad entry is a programming error and fails at load. */
function collect(modules) {
    const routes = [];
    const seen = new Set();
    for (const name of modules) {
        const mod = require(`../apiRoutes/${name}`);
        if (!Array.isArray(mod.routes)) throw new Error(`apiRoutes/${name}.js exports no routes table`);
        for (const r of mod.routes) {
            if (!r || !METHODS.has(r.method)) throw new Error(`apiRoutes/${name}.js: bad method on ${r && r.path}`);
            if (typeof r.path !== "string" || !r.path.startsWith("/api/")) throw new Error(`apiRoutes/${name}.js: bad path ${r.path}`);
            if (typeof r.handler !== "function") throw new Error(`apiRoutes/${name}.js: ${r.method} ${r.path} has no handler`);
            const key = `${r.method} ${r.path}`;
            if (seen.has(key)) throw new Error(`route registered twice: ${key}`);
            if (r.sharedData && r.handler.serverAdmin === true) throw new Error(`apiRoutes/${name}.js: ${key} is sharedData and serverAdmin`);
            seen.add(key);
            routes.push(Object.freeze({ ...r, module: name }));
        }
    }
    return routes;
}

const ROUTES = Object.freeze(collect(MODULES));
const BY_KEY = new Map(ROUTES.map((r) => [`${r.method} ${r.path}`, r]));
const METHODS_BY_PATH = new Map();
for (const r of ROUTES) {
    if (!METHODS_BY_PATH.has(r.path)) METHODS_BY_PATH.set(r.path, []);
    METHODS_BY_PATH.get(r.path).push(r.method);
}

/** The route for a method and path, or null. */
const find = (method, pathname) => BY_KEY.get(`${method} ${pathname}`) || null;

/** The methods a path answers to (empty for an unknown path). */
const methodsFor = (pathname) => METHODS_BY_PATH.get(pathname) || [];

/**
 * Whether a route lets the orga of a category in (#724): its handler is a withUser({ orgaScoped })
 * wrapper, which checks the concrete event itself (apiHandler.js).
 */
const isOrgaScoped = (route) => !!(route && route.handler && route.handler.orgaScoped === true);

/**
 * Whether a read lets the orga of a category in (#729): its handler is a withUser({ orgaRead })
 * wrapper, which checks the concrete event itself (apiHandler.js).
 */
const isOrgaRead = (route) => !!(route && route.handler && route.handler.orgaRead === true);

/** Whether a route is open to the server-admin rank of the active server (#1073 part B, withUser({ serverAdmin })). */
const isServerAdminRoute = (route) => !!(route && route.handler && route.handler.serverAdmin === true);

/** The areas an entry names, always as an array (empty = none). */
function areasOf(route) {
    if (!route || !route.area) return [];
    return Array.isArray(route.area) ? route.area : [route.area];
}

module.exports = { ROUTES, MODULES, find, methodsFor, areasOf, isOrgaScoped, isOrgaRead, isServerAdminRoute };
