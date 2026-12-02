// Recurring events per raid category (#289): the series themselves and what the
// scheduler (eventSeries.js) did with each of their dates.
//
// `data/settings/event-series.json` = {
//   series: { [seriesId]: { id, categoryId, guildId, enabled, weekdays, time, raidTemplateId,
//                            daysBefore, title, skipDates, leaderId, updatedAt, updatedBy, updatedByName } },
//   runs:   { [seriesId]: { [isoDate]: { status, at, eventId, channelId, channelName, error, attempts, messageError } } },
//   gone:   { [seriesId]: { categoryId, leaderId } },   deleted series whose marks are still kept
//   lastRun: { at, created, failed, skipped, error } | null
// }
//
// A category has any number of series, one per raid leader for example. The first
// one carries the category's id (every series did while there was one per
// category, and their events and attendances name it), each further one an id of
// its own.
//
// A run mark is the "never twice" guarantee: it is written *before* the event is
// created (status "creating") and a date that has any mark other than a retryable
// "failed" is never created again — not after a restart, not when two sweeps
// overlap, not when the series is deleted and set up anew: the marks outlive the
// series on purpose, and a new series of the same category and leader takes over
// the id of one deleted before and the marks of all of them (`former`).
//
// Kept out of the settings config: the scheduler writes here on every creation,
// and a PATCH of the settings page must never race it.

const { settingsPath } = require("../../config/paths");
const { createJsonStore } = require("../jsonStore");
const { newId } = require("../../utils/ids");

const EMPTY = () => ({ series: {}, runs: {}, gone: {}, lastRun: null });
const isMap = (v) => v && typeof v === "object" && !Array.isArray(v);
const str = (v) => String(v || "");

/** Every series with its id and category: one of before there were several names only its category. */
const withIds = (series) => Object.fromEntries(Object.entries(series).filter(([, s]) => isMap(s))
    .map(([id, s]) => [id, { ...s, id, categoryId: str(s.categoryId) || id }]));

const store = createJsonStore({
    file: settingsPath("event-series.json"),
    // asked once per raid and entry (seriesOfEvent)
    cache: true,
    defaults: EMPTY,
    normalize: (data) => {
        if (!isMap(data)) return EMPTY();
        return {
            series: isMap(data.series) ? withIds(data.series) : {},
            runs: isMap(data.runs) ? data.runs : {},
            gone: isMap(data.gone) ? data.gone : {},
            lastRun: isMap(data.lastRun) ? data.lastRun : null,
        };
    },
});

/** Tests point the store at a file of their own; null = the default again. */
const useFile = store.useFile;

function readAll() {
    return store.read();
}

function writeAll(data) {
    store.write(data);
}

/** Every stored series, keyed by its id. */
function listSeries() {
    return { ...readAll().series };
}

/** One series by its id, or null. */
function getSeries(id) {
    return readAll().series[str(id)] || null;
}

/** The series of a category, the oldest first. */
function seriesOfCategory(categoryId) {
    const cat = str(categoryId);
    return cat ? Object.values(readAll().series).filter((s) => s.categoryId === cat) : [];
}

/** The deleted series of this category and leader (or of nobody known) whose marks are still kept. */
function goneOf(data, { categoryId, leaderId = "" }) {
    const leader = str(leaderId);
    const same = (g) => !g.leaderId || !leader || str(g.leaderId) === leader;
    return Object.entries(data.gone).filter(([id, g]) => !data.series[id] && g && str(g.categoryId) === str(categoryId) && same(g)).map(([id]) => id);
}

/**
 * What a new series of this category and leader takes over: the id ("" = none) of a
 * deleted one, else the category's own while nothing was ever stored under it, and
 * the marks of all their deleted ones: whoever sets up two series as one anew must
 * not get a date of either again. A failed date may be tried anew, so only the own
 * one's count. Marks without a `gone` entry are of a series deleted before there
 * were several: the category's.
 */
function formerIn(data, series) {
    const cat = str(series.categoryId);
    const ids = goneOf(data, series);
    const id = ids[0] || (data.series[cat] || data.gone[cat] ? "" : cat);
    const kept = ids.flatMap((g) => Object.entries(data.runs[g] || {})).filter(([, mark]) => mark && mark.status !== "failed");
    return { id, ids, marks: Object.fromEntries(kept) };
}

/** What a series not saved yet would take over, for its preview: `{ id, runs }`. */
function former(series) {
    const data = readAll();
    const { id, marks } = formerIn(data, series || {});
    return { id, runs: { ...marks, ...(id ? data.runs[id] : {}) } };
}

/** Store an already normalised series (eventSeries.normalizeSeries); one without `id` is new. */
function saveSeries(series) {
    const categoryId = str(series && series.categoryId);
    if (!categoryId) return null;
    const data = readAll();
    let id = str(series.id);
    if (!id) {
        const { id: formerId, ids, marks } = formerIn(data, series);
        id = formerId || newId();
        // the other deleted ones get them too: their leader may set up a second series next
        for (const g of ids) data.runs[g] = { ...marks, ...data.runs[g] };
    }
    data.series[id] = { ...series, id, categoryId };
    delete data.gone[id];
    writeAll(data);
    return data.series[id];
}

/** Take a series out of `data`; while it has run marks, whose they were stays known. */
function dropSeries(data, id) {
    const { categoryId, leaderId, updatedBy } = data.series[id];
    if (Object.keys(data.runs[id] || {}).length) data.gone[id] = { categoryId, leaderId: str(leaderId || updatedBy) };
    delete data.series[id];
}

/** Remove a series. Its run marks stay, so a new one of its leader never repeats a date. */
function deleteSeries(id) {
    const data = readAll();
    if (!data.series[str(id)]) return false;
    dropSeries(data, str(id));
    writeAll(data);
    return true;
}

/** Remove every series of a category (it is closed, #744). Returns how many. */
function deleteSeriesOfCategory(categoryId) {
    const ids = seriesOfCategory(categoryId).map((s) => s.id);
    if (!ids.length) return 0;
    const data = readAll();
    ids.forEach((id) => dropSeries(data, id));
    writeAll(data);
    return ids.length;
}

/** The category of a series id, a deleted one's included while its marks are kept. */
function categoryOfSeries(id) {
    const data = readAll();
    const known = data.series[str(id)] || data.gone[str(id)];
    return known ? str(known.categoryId) : str(id);
}

/** The run marks of one series: `{ [isoDate]: mark }`. */
function getRuns(seriesId) {
    return { ...(readAll().runs[str(seriesId)] || {}) };
}

/** Every run mark: `{ [seriesId]: { [isoDate]: mark } }`. */
function listRuns() {
    return readAll().runs;
}

/** The series whose run created an event, "" = none (a mark "existing" names a raid made by hand). */
function seriesOfEvent(eventId) {
    const id = String(eventId || "");
    if (!id) return "";
    const hit = Object.entries(store.peek().runs)
        .find(([, runs]) => Object.values(runs || {}).some((mark) => mark && mark.status !== "existing" && String(mark.eventId || "") === id));
    return hit ? hit[0] : "";
}

/**
 * Claim a date before creating its event. Returns false when the date already
 * has a mark — the caller then must not create anything. A "failed" mark may be
 * claimed again while `retry` allows it (attempts are counted on).
 */
function claimDate(seriesId, date, { at = Date.now(), retry = () => false } = {}) {
    const id = str(seriesId);
    const day = str(date);
    if (!id || !day) return false;
    const data = readAll();
    const runs = data.runs[id] || {};
    const current = runs[day];
    if (current && !(current.status === "failed" && retry(current))) return false;
    runs[day] = { status: "creating", at, attempts: ((current && current.attempts) || 0) + 1 };
    data.runs[id] = runs;
    writeAll(data);
    return true;
}

/** Record what happened to a date (merged into its mark). */
function setRun(seriesId, date, patch) {
    const id = str(seriesId);
    const day = str(date);
    if (!id || !day) return null;
    const data = readAll();
    const runs = data.runs[id] || {};
    runs[day] = { ...(runs[day] || {}), ...(patch || {}) };
    data.runs[id] = runs;
    writeAll(data);
    return runs[day];
}

/** A series without marks left: a deleted one is forgotten with them. */
function dropRuns(data, id) {
    delete data.runs[id];
    delete data.gone[id];
}

/** Drop a date's mark (the orga asked for another attempt). */
function clearRun(seriesId, date) {
    const id = str(seriesId);
    const data = readAll();
    if (!data.runs[id] || !data.runs[id][date]) return false;
    delete data.runs[id][date];
    if (!Object.keys(data.runs[id]).length) dropRuns(data, id);
    writeAll(data);
    return true;
}

/** Drop marks of dates older than `maxAgeDays` before `today` ("yyyy-MM-dd"). */
function pruneRuns(today, maxAgeDays = 60) {
    const limit = new Date(`${today}T00:00:00Z`).getTime() - maxAgeDays * 24 * 60 * 60 * 1000;
    if (!Number.isFinite(limit)) return 0;
    const data = readAll();
    let dropped = 0;
    for (const [id, runs] of Object.entries(data.runs)) {
        for (const day of Object.keys(runs)) {
            if (new Date(`${day}T00:00:00Z`).getTime() < limit) {
                delete runs[day];
                dropped += 1;
            }
        }
        if (!Object.keys(runs).length) dropRuns(data, id);
    }
    if (dropped) writeAll(data);
    return dropped;
}

function getLastRun() {
    return readAll().lastRun;
}

function setLastRun(lastRun) {
    const data = readAll();
    data.lastRun = lastRun;
    writeAll(data);
}

module.exports = {
    listSeries, getSeries, seriesOfCategory, former, categoryOfSeries, saveSeries, deleteSeries, deleteSeriesOfCategory, getRuns, listRuns, seriesOfEvent, claimDate, setRun, clearRun, pruneRuns,
    getLastRun, setLastRun, useFile,
};
