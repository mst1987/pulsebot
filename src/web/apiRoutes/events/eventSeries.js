// JSON API of the recurring events (#289), page Raid-Events › Serien. Every path
// is area `raids` (apiAccess.js, level by method):
//
//   GET    /api/raids/series            one row per event category with its series: leader, summary, next dates
//   GET    /api/raids/series/preview    ?category=&id=&leader=&weekdays=3,6&time=&daysBefore=&template=&skip=&enabled=&title=
//                                       the modal's live preview of an unsaved series (nothing is stored)
//   PUT    /api/raids/series            { categoryId, id, leaderId, enabled, weekdays, time, raidTemplateId, daysBefore, title, skipDates }; id "" = a further series
//   DELETE /api/raids/series            { categoryId, id }
//   POST   /api/raids/series/run        { categoryId?, id?, retryDate? } — sweep now; retryDate clears a failed date first
//
// A category may have several series, each with its own id. A request without `id` (a page opened before
// there were several) means the category's first one.
const { ok, error } = require("../../http/apiResponse");
const { withUser } = require("../../http/apiHandler");
const { sendResult } = require("../../http/apiResult");
const { activeGuildFor } = require("../../http/activeGuild");
const { userCan, userIsOrga } = require("../../../config/permissions");
const categoryOrga = require("../../../services/roster/categoryOrga");
const { listRaidTemplates, getConfig } = require("../../../stores/settings/settingsStore");
const { mainVersionFor, knownVersion, resolveVersionQuery } = require("../../../services/versions/mainVersion");
const store = require("../../../stores/events/eventSeriesStore");
const series = require("../../events/eventSeries");
const { leaderCandidates } = require("./raids");

const q = (url, key) => String((url && url.searchParams && url.searchParams.get(key)) || "").trim();
const list = (value) => value.split(",").map((s) => s.trim()).filter(Boolean);

// A series belongs to its category: the orga with `raids` write keeps every series,
// the orga of a category (#728, epic #723: a manager of its current roster) sees and changes the series
// of their categories only - `orgaScoped` by the category, as a new event of it ({ categoryId }). The gate
// knows the category only, so every handler takes a series by id AND that category (`seriesIn`).
// Everybody else sees none (a series is the orga's planning, docs/permissions.md "Kategorie-Orga").
const BY_CATEGORY = (body) => ({ categoryId: String(body.categoryId || "").trim() });
const BY_QUERY_CATEGORY = (body, query) => ({ categoryId: String(query.get("category") || "").trim() });
/** The series a body names within its category, null for none or another category's. */
function seriesIn(body) {
    const categoryId = String(body.categoryId || "").trim();
    if (body.id === undefined) return store.seriesOfCategory(categoryId)[0] || null;
    const found = store.getSeries(String(body.id || "").trim());
    return found && found.categoryId === categoryId ? found : null;
}

const WRITE = { orgaScoped: BY_CATEGORY, write: "raids", csrf: true, body: true };

/**
 * GET /api/raids/series[?version=<id>] — the series of the categories that play
 * the shown game version (#741: a series creates the raids of its category's
 * version), and the raid templates of that version. The global orga (`userIsOrga`)
 * sees every category - writing each with `raids` write, else only those whose
 * current roster they manage, as at the gate (#728); the orga of a category sees
 * and writes theirs; a raider none. `writableCategoryIds`: null = every row
 * shown, else the rows the caller may write.
 */
const getSeries = withUser({}, async ({ user, req, res, url }) => {
    const config = getConfig();
    const { versionId } = resolveVersionQuery(url && url.searchParams.get("version"), { config });
    const seesAll = userIsOrga(user);
    const writesAll = seesAll && userCan(user, "raids", "write");
    const own = writesAll ? null : new Set(await categoryOrga.orgaCategoryIds(user, { cache: categoryOrga.requestCache(req), managerOnly: true }));
    const overview = await series.seriesOverview({ guildId: activeGuildFor(req), config });
    const categories = overview.categories.filter((c) => mainVersionFor({ categoryId: c.id, config }) === versionId && (seesAll || own.has(c.id)));
    ok(res, {
        ...overview,
        categories,
        // who may be picked as a series' leader: the caller first, the leaders there are, whoever signed up lately
        leaders: await leaderCandidates(activeGuildFor(req), user, null, own, categories.flatMap((c) => c.series.map((s) => s.leaderId))),
        templates: listRaidTemplates(activeGuildFor(req))
            .filter((t) => (knownVersion(t.versionId) || mainVersionFor({ config })) === versionId)
            .map((t) => ({ id: t.id, name: t.name || "", instanceIds: t.instanceIds || [], size: t.size || null })),
        // writing: every row with the global path, else the rows of the categories they manage
        canWrite: writesAll || own.size > 0,
        writableCategoryIds: own ? [...own] : null,
        // "Jetzt prüfen" sweeps every series at once (run without categoryId): the global orga's with write only
        canRunAll: writesAll,
        limits: { minDaysBefore: series.MIN_DAYS_BEFORE, maxDaysBefore: series.MAX_DAYS_BEFORE },
    });
});

const getPreview = withUser({ orgaScoped: BY_QUERY_CATEGORY }, async ({ user, req, res, url }) => {
    const input = {
        id: url.searchParams.has("id") ? q(url, "id") : undefined,
        leaderId: q(url, "leader"),
        categoryId: q(url, "category"),
        weekdays: list(q(url, "weekdays")).map(Number),
        time: q(url, "time"),
        daysBefore: q(url, "daysBefore"),
        raidTemplateId: q(url, "template"),
        skipDates: list(q(url, "skip")),
        enabled: q(url, "enabled") !== "0",
        title: q(url, "title"),
    };
    ok(res, await series.previewSeries({ guildId: activeGuildFor(req), input, user }));
});

const putSeries = withUser(WRITE, async ({ user, body, req, res }) => {
    const result = series.saveSeriesFor({ guildId: activeGuildFor(req), input: body, user });
    if (result.error) return sendResult(res, result);
    ok(res, { series: result.series, message: result.series.enabled ? "Serie gespeichert." : "Serie gespeichert (ausgeschaltet)." });
});

const deleteSeries = withUser(WRITE, async ({ body, res }) => {
    const found = seriesIn(body);
    if (!found) return error(res, 404, "not_found", "Serie nicht gefunden.");
    store.deleteSeries(found.id);
    ok(res, { id: found.id, categoryId: found.categoryId, message: "Serie gelöscht. Bereits angelegte Events bleiben." });
});

// a category orga names their category; only the global orga sweeps every series at once (no categoryId).
// One series is swept when the body names it or a date of it, else all of the category.
const postRun = withUser(WRITE, async ({ body, res }) => {
    const categoryId = String(body.categoryId || "").trim();
    const retryDate = String(body.retryDate || "").trim();
    const named = retryDate || body.id ? seriesIn(body) : null;
    if (!named && (retryDate || body.id)) return error(res, 404, "not_found", "Serie nicht gefunden.");
    if (retryDate) {
        const mark = store.getRuns(named.id)[retryDate];
        const interrupted = mark && mark.status === "creating" && Date.now() - (Number(mark.at) || 0) > series.STALE_CREATING_MS;
        if (!mark || (mark.status !== "failed" && !interrupted)) {
            return error(res, 409, "not_failed", "Für diesen Termin ist nichts fehlgeschlagen.");
        }
        store.clearRun(named.id, retryDate);
    }
    const summary = await series.runSeries({ onlyCategoryId: categoryId, onlySeriesId: named ? named.id : "" });
    const parts = [];
    if (summary.created) parts.push(`${summary.created} ${summary.created === 1 ? "Event" : "Events"} angelegt`);
    if (summary.existing) parts.push(`${summary.existing} schon vorhanden`);
    if (summary.failed) parts.push(`${summary.failed} fehlgeschlagen: ${summary.results.filter((r) => r.error).map((r) => r.error)[0]}`);
    const message = summary.error || parts.join(" · ") || "Nichts fällig — kein Termin ist gerade dran.";
    ok(res, { ...summary, message });
});

/** The routes of this module: the router dispatches on them, apiAccess.js gates on their area (docs/web-admin.md). */
const routes = [
    { method: "GET", path: "/api/raids/series", handler: getSeries, area: "raids" },
    { method: "PUT", path: "/api/raids/series", handler: putSeries, area: "raids" },
    { method: "DELETE", path: "/api/raids/series", handler: deleteSeries, area: "raids" },
    { method: "GET", path: "/api/raids/series/preview", handler: getPreview, area: "raids" },
    { method: "POST", path: "/api/raids/series/run", handler: postRun, area: "raids" },
];

module.exports = { getSeries, getPreview, putSeries, deleteSeries, postRun, routes };
