"use strict";

// One run of the game-data watch (docs/game-data-watch.md): fetch every source,
// compare with what the store has seen, keep a report and post it to the admin
// channel. Used by the daily job and by "Jetzt prüfen" on the web page.
//
// Hotfix sources: a dated section the store does not know is new as a whole; a
// known section whose hash changed contributes only the lines whose hash is new
// (Blizzard adds lines to a day's section later). A source seen for the first
// time is remembered completely, but its last 14 days still go into the report,
// so the first report is not empty. Sections older than 180 days are neither
// kept nor reported.
//
// Feed sources (TBC Blue Tracker): an entry whose guid the store does not know
// is new; only titles that look like hotfixes or patch news are reported, the
// rest is counted. The same post on US and EU (same title, same day) is one item.

const { DateTime } = require("luxon");
const store = require("../../stores/settings/gameDataWatchStore");
const sources = require("./gameDataSources");
const { matchAreas, AREAS } = require("./keywordIndex");
const { isRelevantTitle } = require("./blueTrackerFeed");
const { resolveRaidBoss } = require("./raidNames");
const processedFile = require("../../config/data/gameDataProcessed.json");
const logger = require("../../logger").child("gameDataWatch");

const FIRST_RUN_DAYS = 14;
const KEEP_DAYS = 180;

let running = false;

class BusyError extends Error {
    constructor() {
        super("Eine Prüfung läuft bereits.");
        this.code = "busy";
    }
}

const isoDay = (date) => DateTime.fromJSDate(date, { zone: "utc" }).toISODate();
const daysBefore = (date, days) => isoDay(new Date(date.getTime() - days * 24 * 3600 * 1000));

/**
 * The raid-plan lines counted per instance and boss (the first two headings of a line, the category without
 * any): `[{ raid, count, bosses: [{ boss, count }] }]`, the boss "" for lines under the instance itself. The
 * Discord card shows these counts instead of single lines; the web page shows the lines.
 */
function raidGroups(lines) {
    const raids = new Map();
    for (const line of lines) {
        const labels = line.labels || [];
        const { raid, boss } = resolveRaidBoss(labels[0] || line.category || "", labels[1] || "");
        if (!raids.has(raid)) raids.set(raid, new Map());
        const bosses = raids.get(raid);
        bosses.set(boss, (bosses.get(boss) || 0) + 1);
    }
    return [...raids].map(([raid, bosses]) => ({
        raid,
        count: [...bosses.values()].reduce((n, c) => n + c, 0),
        bosses: [...bosses].map(([boss, count]) => ({ boss, count })),
    }));
}

/** Lines of a new item grouped by area (AREAS order); lines without an area are only counted. */
function groupLines(lines) {
    const byArea = new Map();
    let otherCount = 0;
    for (const line of lines) {
        const areas = matchAreas(line);
        if (!areas.length) { otherCount += 1; continue; }
        for (const area of areas) {
            if (!byArea.has(area)) byArea.set(area, []);
            byArea.get(area).push(line);
        }
    }
    const areas = AREAS.filter((a) => byArea.has(a)).map((area) => {
        const matched = byArea.get(area);
        const entry = { area, lines: matched.map((l) => l.display) };
        if (area === "raidplan") entry.groups = raidGroups(matched);
        return entry;
    });
    return { areas, otherCount };
}

/**
 * Sections merged by date: Blizzard sometimes writes two blocks under the same
 * date, and the seen state is kept per date - so their lines are one day, their
 * hashes joined in page order.
 */
function sectionsByDate(list) {
    const byDate = new Map();
    for (const section of list) {
        if (!section.date) continue;
        const day = byDate.get(section.date);
        if (!day) byDate.set(section.date, { ...section, lines: [...section.lines] });
        else {
            day.lines.push(...section.lines);
            day.hash = `${day.hash}+${section.hash}`;
        }
    }
    return [...byDate.values()];
}

/** Compares one hotfix source with its seen state. @returns {{ status, detail, items, seen }} */
function diffHotfixes(result, prevSeen, now) {
    const first = !prevSeen || !prevSeen.sections;
    const known = first ? {} : prevSeen.sections;
    const keepFrom = daysBefore(now, KEEP_DAYS);
    const firstFrom = daysBefore(now, FIRST_RUN_DAYS);
    const sections = {};
    const items = [];
    let newLines = 0;
    for (const section of sectionsByDate(result.sections)) {
        if (section.date < keepFrom) continue;
        const lines = section.lines;
        const before = known[section.date];
        sections[section.date] = { hash: section.hash, lines: lines.map((l) => l.hash) };
        let fresh;
        if (first) fresh = section.date >= firstFrom ? lines : [];
        else if (!before) fresh = lines;
        else if (before.hash !== section.hash) fresh = lines.filter((l) => !(before.lines || []).includes(l.hash));
        else fresh = [];
        if (!fresh.length) continue;
        newLines += fresh.length;
        items.push({ source: result.id, date: section.date, title: section.title, url: result.url, ...groupLines(fresh) });
    }
    const relevant = items.reduce((n, item) => n + item.areas.reduce((m, a) => m + a.lines.length, 0), 0);
    let detail;
    if (!items.length) detail = first ? "Erster Lauf, Stand gemerkt" : "Keine Änderung";
    else if (!relevant) detail = `${newLines} neue Zeilen, keine betrifft uns`;
    else detail = `${items.length} ${items.length === 1 ? "Abschnitt" : "Abschnitte"} mit ${newLines} neuen Zeilen${first ? " (erster Lauf: letzte 14 Tage)" : ""}`;
    return { status: relevant ? "changed" : "ok", detail, items, seen: { sections } };
}

/** One feed entry as a report item: title and short description are matched as one Burning Crusade line. */
function feedItem(result, entry) {
    const display = entry.description ? `${entry.title} – ${entry.description}` : entry.title;
    const line = { text: `${entry.title} ${entry.description || ""}`, display, category: "", labels: [], game: "Burning Crusade" };
    return { source: result.id, date: entry.date, title: entry.title, url: entry.link, description: entry.description || "", ...groupLines([line]) };
}

/** Compares one feed source with its seen state (guid -> date). @returns {{ status, detail, items, seen }} */
function diffFeed(result, prevSeen, now) {
    const first = !prevSeen || !prevSeen.entries;
    const known = first ? {} : prevSeen.entries;
    const keepFrom = daysBefore(now, KEEP_DAYS);
    const firstFrom = daysBefore(now, FIRST_RUN_DAYS);
    const entries = {};
    const items = [];
    const reported = new Set();
    let fresh = 0;
    for (const entry of result.entries) {
        if (!entry.date || entry.date < keepFrom) continue;
        entries[entry.guid] = entry.date;
        if (known[entry.guid] || (first && entry.date < firstFrom)) continue;
        fresh += 1;
        if (!isRelevantTitle(entry.title)) continue;
        const key = `${entry.date}|${entry.title.toLowerCase()}`;
        if (reported.has(key)) continue;
        reported.add(key);
        items.push(feedItem(result, entry));
    }
    let detail;
    if (!fresh) detail = first ? "Erster Lauf, Stand gemerkt" : "Keine Änderung";
    else if (!items.length) detail = `${fresh} ${fresh === 1 ? "neuer Eintrag" : "neue Einträge"}, keiner betrifft uns`;
    else detail = `${items.length} ${items.length === 1 ? "neuer Eintrag" : "neue Einträge"}${first ? " (erster Lauf: letzte 14 Tage)" : ""}`;
    return { status: items.length ? "changed" : "ok", detail, items, seen: { entries } };
}

/**
 * How far the Claude routine has worked each source into the data ("eingearbeitet bis"), from
 * src/config/data/gameDataProcessed.json: `{ [sourceId]: "YYYY-MM-DD" }`, other keys and values left out.
 */
function processedThrough(data = processedFile) {
    const out = {};
    for (const id of sources.SOURCE_IDS) {
        const value = data && data[id];
        if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) out[id] = value;
    }
    return out;
}

/** wowsims: "changed" once per new release tag, afterwards "ok" with the difference in the detail. */
function diffWowsims(result, prevSeen) {
    const outdated = result.latest !== result.ours;
    const noticed = Boolean(prevSeen && prevSeen.latest === result.latest);
    const detail = outdated ? `Neues Release ${result.latest} (wir: ${result.ours})` : `Aktuell (${result.ours})`;
    return {
        status: outdated && !noticed ? "changed" : "ok",
        detail,
        version: { source: "wowsims", ours: result.ours, latest: result.latest, url: result.url },
        seen: { latest: result.latest },
    };
}

/** Wowhead: newest dateModified of the guides against our fetch date; nothing readable is "unchecked". */
function diffWowhead(result, prevSeen) {
    const dates = result.guides.map((g) => g.modified).filter(Boolean).sort();
    if (!dates.length) return { status: "unchecked", detail: "Guides nicht lesbar", seen: prevSeen || {} };
    const newest = dates[dates.length - 1];
    const newer = result.guides.filter((g) => g.modified && g.modified > result.ours);
    const unread = result.guides.length - dates.length;
    const tail = unread ? `, ${unread} nicht lesbar` : "";
    if (!newer.length) return { status: "ok", detail: `Kein Guide nach ${result.ours} geändert${tail}`, seen: { newest } };
    const noticed = Boolean(prevSeen && prevSeen.newest === newest);
    return {
        status: noticed ? "ok" : "changed",
        detail: `${newer.length} ${newer.length === 1 ? "Guide" : "Guides"} nach ${result.ours} geändert (zuletzt ${newest})${tail}`,
        seen: { newest },
    };
}

/** Builds the report from the fetched results and the seen state. Pure. @returns {{ report, seen }} */
function buildReport(results, seenBefore, { now, trigger }) {
    const seen = { ...seenBefore };
    const report = { id: "", at: now.toISOString(), trigger, quiet: true, sources: [], items: [], versions: [], openPrs: [], processedThrough: processedThrough() };
    report.id = `gd-${report.at.replace(/[^0-9]/g, "").slice(0, 14)}`;
    for (const result of results) {
        const entry = { id: result.id, status: "ok", detail: "", url: result.url || sources.SOURCE_URLS[result.id] || "" };
        if (result.error) {
            Object.assign(entry, { status: "error", detail: result.error });
        } else if (result.kind === "hotfixes") {
            const diff = diffHotfixes(result, seenBefore[result.id], now);
            Object.assign(entry, { status: diff.status, detail: diff.detail });
            report.items.push(...diff.items);
            seen[result.id] = diff.seen;
        } else if (result.kind === "feed") {
            const diff = diffFeed(result, seenBefore[result.id], now);
            Object.assign(entry, { status: diff.status, detail: diff.detail });
            report.items.push(...diff.items);
            seen[result.id] = diff.seen;
        } else if (result.kind === "version") {
            const diff = diffWowsims(result, seenBefore[result.id]);
            Object.assign(entry, { status: diff.status, detail: diff.detail });
            report.versions.push(diff.version);
            seen[result.id] = diff.seen;
        } else if (result.kind === "wowhead") {
            const diff = diffWowhead(result, seenBefore[result.id]);
            Object.assign(entry, { status: diff.status, detail: diff.detail });
            seen[result.id] = diff.seen;
        } else if (result.kind === "prs") {
            report.openPrs = result.prs;
            entry.detail = result.prs.length ? `${result.prs.length} offen` : "Keine offenen PRs";
        }
        report.sources.push(entry);
    }
    report.items.sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? 1 : -1));
    report.quiet = report.sources.every((s) => s.status === "ok" || s.status === "unchecked");
    return { report, seen };
}

/** True while a run is going on. */
const isRunning = () => running;

/**
 * Runs the check once, keeps the report (newest first, at most 30) and posts it.
 * Throws a BusyError (code "busy") when a run is already going on.
 * @param {{ trigger?: "schedule"|"manual", now?: Date, fetchAll?: Function, post?: Function }} [opts]
 * @returns {Promise<object>} the report
 */
async function runGameDataCheck({ trigger = "manual", now = new Date(), fetchAll = sources.fetchAll, post = null } = {}) {
    if (running) throw new BusyError();
    running = true;
    try {
        const results = await fetchAll();
        const data = store.readAll();
        const { report, seen } = buildReport(results, data.seen || {}, { now, trigger });
        report.posted = false;
        store.writeAll({ seen, reports: [report, ...(data.reports || [])].slice(0, store.MAX_REPORTS), lastRun: report.at });
        const errors = report.sources.filter((s) => s.status === "error").map((s) => s.id);
        logger.info(`run (${trigger}): ${report.items.length} items, ${report.quiet ? "quiet" : "news"}${errors.length ? `, errors: ${errors.join(", ")}` : ""}`);
        await sendReport(report, post);
        return report;
    } finally {
        running = false;
    }
}

/**
 * Posts one report and keeps the outcome on it (and in the store): `posted` true when Discord took it, null
 * without a channel (nothing to catch up on), false when posting failed - postPending tries that one again.
 */
async function sendReport(report, post) {
    const send = post || require("./gameDataCard").postReport;
    try {
        report.posted = (await send(report)) ? true : null;
    } catch (e) {
        report.posted = false;
        logger.warn("posting the report failed:", (e && e.message) || e);
    }
    store.setPosted(report.id, report.posted);
    return report.posted;
}

/** How old an unposted report may be and still be posted late: a day's report, not last week's. */
const CATCH_UP_MS = 24 * 3600 * 1000;

/**
 * Posts the newest report again when its post failed (`posted: false`) and it is younger than CATCH_UP_MS.
 * Called by the job on every tick. @returns {Promise<boolean|null|undefined>} the new `posted`, undefined when nothing was due
 */
async function postPending({ now = new Date(), post = null } = {}) {
    if (running) return undefined;
    const latest = (store.readAll().reports || [])[0];
    if (!latest || latest.posted !== false) return undefined;
    const age = now.getTime() - new Date(latest.at).getTime();
    if (!(age >= 0 && age < CATCH_UP_MS)) return undefined;
    logger.info(`posting report ${latest.id} late`);
    return sendReport(latest, post);
}

module.exports = { runGameDataCheck, postPending, buildReport, processedThrough, isRunning, BusyError, FIRST_RUN_DAYS, KEEP_DAYS, CATCH_UP_MS };
