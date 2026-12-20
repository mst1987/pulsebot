const { settingsPath } = require("../../config/paths");
const { createJsonStore } = require("../jsonStore");
const { newId } = require("../../utils/ids");
const { LEGACY_VERSION } = require("../../config/gameVersions");
const { postGuildOf, firstServerId } = require("../../services/discord/servers/serverOf");

// Every log knows its game version (#746, services/logcheck/logVersion.js):
//   host           the Warcraft-Logs host of its link ("fresh.warcraftlogs.com")
//   hostVersionId  the version that host belonged to when the log was detected,
//                  "" when the host told nothing; read once and kept
//   channelVersionId  the version of the log channel it was posted in (#921,
//                  serverSettings[guildId].logChannels), "" for none; kept
//   versionId      the log's version: its raid's while it is linked, else
//                  channelVersionId, else hostVersionId, else TBC
//                  (`versionFrom`: "event" | "channel" | "host" | "default")
// A log stored before #746 has none of them and counts as TBC.
//
// Every log knows its Discord server (#917, services/discord/servers/serverOf.js):
//   guildId      the server it belongs to: its raid's, else its origin server, else the first server
//   guildFrom    which rule gave it: "event" | "channel" (the origin server) | "first"
//   postGuildId  its origin server: the server it was posted in or added on
// The start migration (settingsMigration.migrateLogGuilds) fills them in;
// linkEvent/unlinkEvent switch them at once.

/**
 * Server fields of a saved log (#917): its origin server (posted in or added
 * on, with or without a channel), unless the log already belongs to its raid's
 * server - that one stays when the log is seen again.
 */
function guildFieldsOf(data, existing) {
    const origin = String(data.guildId || "").trim();
    if (existing && existing.guildFrom === "event" && existing.guildId) {
        return origin ? { guildId: existing.guildId, postGuildId: origin } : { guildId: existing.guildId };
    }
    if (origin) return { guildId: origin, guildFrom: "channel", postGuildId: origin };
    return { guildId: (existing && existing.guildId) || "" };
}

/** A log takes its raid's server (#917); its origin server stays in postGuildId. */
function takeEventGuild(log, guildId) {
    const guild = String(guildId || "").trim();
    if (!guild) return;
    const origin = postGuildOf(log);
    if (origin) log.postGuildId = origin;
    log.guildId = guild;
    log.guildFrom = "event";
}

/** A log that loses its raid goes back to its origin server, else the first server (#917). */
function dropEventGuild(log) {
    if (log.guildFrom !== "event") return;
    const origin = String(log.postGuildId || "").trim();
    if (origin) {
        log.guildId = origin;
        log.guildFrom = "channel";
        return;
    }
    // late: the config store loads the settings schema, not needed for plain log reads
    const first = firstServerId(require("../settings/configStore").getConfig());
    log.guildId = first;
    if (first) log.guildFrom = "first"; else delete log.guildFrom;
}

/** The version a log falls back to without its raid (#921): its channel's, else its host's, else TBC. */
function fallbackVersionOf(log) {
    if (log.channelVersionId) return { versionId: log.channelVersionId, versionFrom: "channel" };
    if (log.hostVersionId) return { versionId: log.hostVersionId, versionFrom: "host" };
    return { versionId: LEGACY_VERSION, versionFrom: "default" };
}

/**
 * Host and version of a fresh log: its link's host, the version of the channel
 * it was posted in (#921), and the one those give (late: logVersion reads the
 * settings, which load more stores).
 */
function versionFieldsOf(link, channelVersionId) {
    const { linkVersion } = require("../../services/logcheck/logVersion");
    const { knownVersion } = require("../../services/versions/mainVersion");
    const { host, hostVersionId } = linkVersion(link);
    const fields = { host, hostVersionId, channelVersionId: knownVersion(channelVersionId) };
    return { ...fields, ...fallbackVersionOf(fields) };
}

// Detected/evaluated Warcraft-Logs from the log channels are tracked here so a
// report is only ever evaluated once. Stored as a single JSON file next to the
// other editable settings under data/settings/logs.json.
const LOGS_FILE = settingsPath("logs.json");

const store = createJsonStore({
    file: LOGS_FILE,
    defaults: () => [],
    normalize: (data) => (Array.isArray(data.logs) ? data.logs : []),
    // Read on every page that lists it: parsed once per change, not per call.
    cache: true,
});

function readAll() {
    return store.read();
}

function writeAll(logs) {
    store.write({ logs });
}

/** All tracked logs, newest detection first. */
function listLogs() {
    return readAll().slice().sort((a, b) => (b.detectedAt || 0) - (a.detectedAt || 0));
}

/** When a log was played: the report's start, else its raid's start, else when it was posted or seen (ms, 0 = unknown). */
function playedAtOf(log) {
    return Number(log && log.reportStart) || (Number(log && log.eventStartTime) * 1000) || Number(log && log.postedAt) || Number(log && log.detectedAt) || 0;
}

/**
 * The logs played in [sinceMs, untilMs) (playedAtOf) - the stored, frozen rows
 * themselves (peek): nothing is copied, never change them. For a cheap look at
 * one week (services/setup/raidIdHistory.js).
 */
function logsBetween(sinceMs, untilMs) {
    return store.peek().filter((l) => {
        const at = playedAtOf(l);
        return at >= sinceMs && at < untilMs;
    });
}

/** A single tracked log by internal id, or null. */
function getLog(id) {
    return readAll().find((l) => l.id === id) || null;
}

/** A tracked log by its Warcraft-Logs report id, or null. This is the dedup key. */
function getByReportId(reportId) {
    if (!reportId) return null;
    return readAll().find((l) => l.reportId === reportId) || null;
}

/**
 * Register or refresh a detected log. Deduplicates by reportId: if a log for the
 * same report already exists it is updated in place (its status is preserved),
 * otherwise a new "open" entry is created. Returns the saved log.
 */
function saveLog(data) {
    const logs = readAll();
    const existing = data.reportId && logs.find((l) => l.reportId === data.reportId);
    const now = Date.now();
    const fields = {
        ...guildFieldsOf(data, existing),
        channelId: data.channelId || (existing && existing.channelId) || "",
        messageId: data.messageId || (existing && existing.messageId) || "",
        reportId: data.reportId || (existing && existing.reportId) || "",
        link: data.link || (existing && existing.link) || "",
        title: data.title || (existing && existing.title) || "",
        source: data.source || (existing && existing.source) || "listener",
        // When the Warcraft-Logs link was posted in the channel (Discord message
        // createdTimestamp). This is what the CLA logs list sorts by — not the
        // detection time. Falls back to the existing value on refresh.
        postedAt: data.postedAt || (existing && existing.postedAt) || 0,
    };
    let saved;
    if (existing) {
        saved = Object.assign(existing, fields, { updatedAt: now });
    } else {
        saved = Object.assign(
            { id: newId(), status: "open", detectedAt: now, updatedAt: now,
                buttonChannelId: "", buttonMessageId: "", reportRefId: "", reportUrl: "" },
            fields,
            versionFieldsOf(fields.link || fields.reportId, data.channelVersionId),
            // the wclGuilds entry (wclGuildSettings.entryKey) whose guild fetch created the log:
            // the re-sort takes that entry's Ausweichkanal (wclGuildSync.resortPendingLogs)
            data.wclEntryKey ? { wclEntryKey: String(data.wclEntryKey) } : {},
        );
        logs.push(saved);
    }
    writeAll(logs);
    return saved;
}

/** Record the bot's own "evaluate" button message for a log (so it can be updated later). */
function setButtonMessage(id, { buttonChannelId, buttonMessageId }) {
    const logs = readAll();
    const log = logs.find((l) => l.id === id);
    if (!log) return null;
    log.buttonChannelId = buttonChannelId || "";
    log.buttonMessageId = buttonMessageId || "";
    log.updatedAt = Date.now();
    writeAll(logs);
    return log;
}

/**
 * Mark (or unmark) a log the WCL guild post still owes its channel. Set when the
 * guild fetch stores a fresh log, cleared once the button message is out (or the
 * log aged out of the catch-up window) - so a later fetch only catches up what
 * the post itself missed, never logs fetched before.
 */
function setPostPending(id, pending) {
    const logs = readAll();
    const log = logs.find((l) => l.id === id);
    if (!log) return null;
    if (pending) log.postPending = true;
    else delete log.postPending;
    log.updatedAt = Date.now();
    writeAll(logs);
    return log;
}

/**
 * Mark a log as evaluated and attach the generated report.
 *
 * A log can be evaluated twice — once for the CLA half and once for the RPB half
 * — and both write into the same report page. `sections` records which halves are
 * done so each button can be offered (and retired) on its own. `status` stays
 * "done" as soon as any half exists, which is what the admin list reads.
 *
 * @param {string} id
 * @param {object} opts
 * @param {string[]} [opts.sections]  the halves this run produced
 */
function markEvaluated(id, { reportRefId, reportUrl, title, zone, sections } = {}) {
    const logs = readAll();
    const log = logs.find((l) => l.id === id);
    if (!log) return null;
    log.status = "done";
    log.reportRefId = reportRefId || "";
    log.reportUrl = reportUrl || "";
    if (title) log.title = title;
    if (zone) log.zone = zone;
    const done = new Set(log.sections || []);
    for (const s of sections || []) done.add(s);
    log.sections = [...done];
    log.evaluatedAt = Date.now();
    log.updatedAt = Date.now();
    writeAll(logs);
    return log;
}

/** A tracked log by the id of the report it was evaluated into, or null. */
function getByReportRefId(reportRefId) {
    const ref = String(reportRefId || "").trim();
    if (!ref) return null;
    return readAll().find((l) => l.reportRefId === ref) || null;
}

/**
 * Undo a log's evaluation: back to status "open", report reference dropped. Used
 * when the generated report is deleted — the log itself (and its event
 * assignment) stays, so it can simply be evaluated again. Both halves are reset,
 * because CLA and RPB write into the one report page that just went away.
 * Returns the saved log, or null for an unknown id.
 */
function clearEvaluation(id) {
    const logs = readAll();
    const log = logs.find((l) => l.id === id);
    if (!log) return null;
    log.status = "open";
    log.reportRefId = "";
    log.reportUrl = "";
    delete log.sections;
    delete log.evaluatedAt;
    log.updatedAt = Date.now();
    writeAll(logs);
    return log;
}

/**
 * Which halves of a log have already been evaluated.
 *
 * Logs written before the CLA/RPB split have no `sections` field; a "done" one of
 * those was a full evaluation of everything that existed at the time, which is
 * exactly the CLA half.
 */
function evaluatedSections(log) {
    if (!log) return [];
    if (Array.isArray(log.sections) && log.sections.length) return log.sections;
    return log.status === "done" ? ["cla"] : [];
}

/**
 * Discard a single half of a log's evaluation, keeping the other one. This is
 * what makes a half that came out wrong — an RPB that was cut short, say —
 * repeatable without throwing away the CLA result next to it.
 *
 * Was it the last remaining half, the log falls back to "open" and loses its
 * report reference (same end state as clearEvaluation).
 *
 * @returns {null | { log, remaining: string[], wasLast: boolean }}
 *   null when the id is unknown or that half was not evaluated at all
 */
function clearSection(id, section) {
    const logs = readAll();
    const log = logs.find((l) => l.id === id);
    if (!log) return null;

    const done = evaluatedSections(log);
    if (!done.includes(section)) return null;

    const remaining = done.filter((s) => s !== section);
    if (remaining.length === 0) {
        log.status = "open";
        log.reportRefId = "";
        log.reportUrl = "";
        delete log.sections;
        delete log.evaluatedAt;
    } else {
        log.sections = remaining;
    }
    log.updatedAt = Date.now();
    writeAll(logs);
    return { log, remaining, wasLast: remaining.length === 0 };
}

/**
 * Set a log's display title (the Warcraft-Logs report name), backfilled lazily
 * when the CLA logs list is viewed. No-op for a blank title or unknown id.
 * Returns the saved log, or null.
 */
function setLogTitle(id, title) {
    const clean = String(title || "").trim();
    if (!clean) return null;
    const logs = readAll();
    const log = logs.find((l) => l.id === id);
    if (!log || log.title === clean) return log || null;
    log.title = clean;
    log.updatedAt = Date.now();
    writeAll(logs);
    return log;
}

/**
 * Remember when the report started (Warcraft Logs' `start`, epoch ms) — the date the
 * message under the log shows. No-op for an unreadable value or unknown id. Returns the
 * saved log, or null.
 */
function setReportStart(id, startMs) {
    const ms = Math.floor(Number(startMs) || 0);
    if (ms <= 0) return null;
    const logs = readAll();
    const log = logs.find((l) => l.id === id);
    if (!log || log.reportStart === ms) return log || null;
    log.reportStart = ms;
    log.updatedAt = Date.now();
    writeAll(logs);
    return log;
}

/**
 * Store which raids a log covers and how far each got (raidProgress.raidSummary()
 * of its WCL fight list), with the time it was read — backfilled lazily when the
 * list is viewed, so "Hyjal 3/5" is there before anyone evaluated the log.
 * Returns the saved log, or null for an unknown id / a non-array.
 */
function setLogRaids(id, raids) {
    if (!Array.isArray(raids)) return null;
    const logs = readAll();
    const log = logs.find((l) => l.id === id);
    if (!log) return null;
    log.raids = raids;
    log.raidsAt = Date.now();
    writeAll(logs);
    return log;
}

/**
 * Link a log to the Raid-Helper event it belongs to. Stores a snapshot of the
 * event's title/start time as well, because Raid-Helper drops past events from
 * its list — without the snapshot an old assignment would lose its label.
 * `source` records whether the match was applied automatically ("auto") or
 * picked by an admin ("manual"). `versionId` is the event's game version: the
 * log takes it while it is linked (#746). Returns the saved log, or null for an
 * unknown id / blank event id.
 */
function linkEvent(id, { eventId, eventLabel, eventStartTime, source, versionId, guildId } = {}) {
    const cleanEvent = String(eventId || "").trim();
    if (!cleanEvent) return null;
    const logs = readAll();
    const log = logs.find((l) => l.id === id);
    if (!log) return null;
    log.eventId = cleanEvent;
    log.eventLabel = String(eventLabel || "").trim();
    log.eventStartTime = Number(eventStartTime) || 0;
    log.eventLinkSource = source === "auto" ? "auto" : "manual";
    log.eventLinkedAt = Date.now();
    const version = String(versionId || "").trim();
    if (version) {
        log.versionId = version;
        log.versionFrom = "event";
    }
    takeEventGuild(log, guildId);
    log.updatedAt = Date.now();
    writeAll(logs);
    return log;
}

/**
 * Remove a log's event assignment. Returns the saved log, or null when the id is
 * unknown or the log was not linked in the first place (no write in that case).
 */
function unlinkEvent(id) {
    const logs = readAll();
    const log = logs.find((l) => l.id === id);
    if (!log || !log.eventId) return null;
    delete log.eventId;
    delete log.eventLabel;
    delete log.eventStartTime;
    delete log.eventLinkSource;
    delete log.eventLinkedAt;
    // back to the version of its channel, else its host, else TBC (#921)
    if (log.versionFrom === "event") Object.assign(log, fallbackVersionOf(log));
    dropEventGuild(log);
    log.updatedAt = Date.now();
    writeAll(logs);
    return log;
}

/** All logs linked to one event id, newest post first. */
function listLogsForEvent(eventId) {
    const id = String(eventId || "").trim();
    if (!id) return [];
    return listLogs().filter((l) => l.eventId === id);
}

/**
 * Write the server fields of every log (#917): `resolve(log)` returns
 * `{ guildId, guildFrom, postGuildId }`. Only a log whose fields change is
 * touched, and the file only when one did. Returns the number of changed logs.
 */
function migrateGuilds(resolve) {
    const logs = readAll();
    let changed = 0;
    for (const log of logs) {
        const next = resolve(log) || {};
        const guildId = String(next.guildId || "");
        const guildFrom = String(next.guildFrom || "");
        const postGuildId = String(next.postGuildId || "");
        if ((log.guildId || "") === guildId && (log.guildFrom || "") === guildFrom && (log.postGuildId || "") === postGuildId) continue;
        log.guildId = guildId;
        if (guildFrom) log.guildFrom = guildFrom; else delete log.guildFrom;
        if (postGuildId) log.postGuildId = postGuildId; else delete log.postGuildId;
        changed += 1;
    }
    if (changed) writeAll(logs);
    return changed;
}

/** Delete a tracked log by id. Returns true if one was removed. */
function deleteLog(id) {
    const logs = readAll();
    const next = logs.filter((l) => l.id !== id);
    if (next.length === logs.length) return false;
    writeAll(next);
    return true;
}

module.exports = {
    listLogs, logsBetween, playedAtOf, getLog, getByReportId, getByReportRefId, saveLog, setButtonMessage, setPostPending,
    markEvaluated, evaluatedSections, clearEvaluation, clearSection, setLogTitle, setReportStart, setLogRaids, deleteLog, LOGS_FILE,
    linkEvent, unlinkEvent, listLogsForEvent, migrateGuilds, useFile: store.useFile,
};
