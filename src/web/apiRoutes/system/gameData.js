// JSON API of the game-data watch (docs/game-data-watch.md): the daily reports of the hotfix pages, the
// simulator release, the BiS guides and the open data PRs. Full admins only - the page lives under System.
//
//   GET  /api/system/game-data            -> { lastRun, nextRun, channelId, schedule, processedThrough, reports }
//   POST /api/system/game-data/run        "Jetzt prüfen": one run, posted like the daily one -> as GET;
//                                         409 `busy` while a run is going on
//   PUT  /api/system/game-data/settings   body { channelId: string|null } -> as GET;
//                                         400 `invalid_channel` for anything but a Discord id, "" or null
//
// `reports` is newest first, at most 30. `nextRun` is null on a dev instance: the daily job runs on the live
// instance only, there "Jetzt prüfen" is the way. `processedThrough` is how far the Claude routine has worked
// each source into the data ({ [sourceId]: "YYYY-MM-DD" }, from src/config/data/gameDataProcessed.json).
const { ok, error } = require("../../http/apiResponse");
const { withUser } = require("../../http/apiHandler");
const { isSnowflake } = require("../../../utils/ids");
const { getConfig, saveConfig } = require("../../../stores/settings/configStore");
const store = require("../../../stores/settings/gameDataWatchStore");
const { runGameDataCheck, processedThrough } = require("../../../services/gameData/gameDataRun");
const gameDataJob = require("../../../services/gameData/gameDataJob");

const SCHEDULE = "07:00 Europe/Berlin";

/** The answer of all three routes. */
function overview() {
    const data = store.readAll();
    const next = gameDataJob.nextRun({ lastRun: data.lastRun });
    return {
        lastRun: data.lastRun || null,
        nextRun: next ? new Date(next).toISOString() : null,
        channelId: String(getConfig().gameDataChannelId || "") || null,
        schedule: SCHEDULE,
        processedThrough: processedThrough(),
        reports: data.reports.slice(0, store.MAX_REPORTS),
    };
}

const getGameData = withUser({ full: true }, async ({ res }) => {
    ok(res, overview());
});

const postRun = withUser({ full: true, csrf: true }, async ({ res }) => {
    try {
        await runGameDataCheck({ trigger: "manual" });
    } catch (e) {
        if (e && e.code === "busy") return error(res, 409, "busy", "Die Prüfung läuft gerade schon.");
        throw e;
    }
    ok(res, overview());
});

const putSettings = withUser({ full: true, csrf: true, body: true }, async ({ body, res }) => {
    const raw = body && body.channelId;
    const channelId = raw === null || raw === undefined ? "" : typeof raw === "string" ? raw.trim() : null;
    if (channelId === null || (channelId && !isSnowflake(channelId))) {
        return error(res, 400, "invalid_channel", "Bitte einen Kanal wählen oder das Feld leeren.");
    }
    saveConfig({ gameDataChannelId: channelId });
    ok(res, overview());
});

/** The routes of this module: the router dispatches on them, apiAccess.js gates on their area (docs/web-admin.md). */
const routes = [
    { method: "GET", path: "/api/system/game-data", handler: getGameData, adminOnly: true },
    { method: "POST", path: "/api/system/game-data/run", handler: postRun, adminOnly: true },
    { method: "PUT", path: "/api/system/game-data/settings", handler: putSettings, adminOnly: true },
];

module.exports = { getGameData, postRun, putSettings, routes, SCHEDULE };
