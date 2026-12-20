// The WCL guild fetch (#922): every minute, the due entries of every server's
// wclGuilds list (wclGuildSettings.js) are asked one after another for their
// new reports. A new report becomes a log of that server and version exactly
// like a link posted in a log channel (logStore.saveLog + autoLinkLogs, no
// evaluation); a report the bot already knows creates nothing. A new, recent
// log is then posted into the server's matching log channel (wclGuildPost.js);
// one it could not post (Discord down, no target yet) stays marked and the next
// fetch retries, as does the 10-minute re-sort (resortPendingLogs) for it and
// for the marked logs of a log intake.
//
// One run at a time (a run still going when the next minute comes is joined,
// not doubled), one fetch per entry at a time (the page's "Jetzt abrufen" joins
// a fetch of the same entry that is already running). lastRunAt/lastResult are
// written from a fresh config right after the await, for that one entry only,
// so an edit of the list while WCL answered is never overwritten.
//
// Errors land in lastResult and the log and never stop the run: 400 (unknown
// guild/realm/region), network errors, and 429 — which pauses only that WCL
// site for a while; the other sites go on.
const logStore = require("../../stores/loot/logStore");
const { wclClientFor, wclApiSite, reportLink, linkVersion } = require("./logVersion");
const { logChannelEntry } = require("./logChannelSettings");
const { isApiClosed, apiClosedMessage, isKeyNotOptedIn, keyOptInMessage } = require("./apiClosed");
const { allWclGuilds, wclGuildsOf, entryKey, normalizeWclGuilds } = require("./wclGuildSettings");
const { isLiveInstance } = require("../../config/runMode");
const logger = require("../../logger").child("wclGuildSync");

const TICK_MS = 60 * 1000;
// how far back the first fetch of an entry looks
const FIRST_LOOKBACK_MS = 14 * 24 * 60 * 60 * 1000;
// WCL v1 reports/guild filters `start` by the START time of a report, not by its
// upload: a raid from 20:00 uploaded at 23:30 starts long before the last fetch.
// So later fetches look this far back from the last SUCCESSFUL fetch (a failed
// one never moves the window) and logStore.getByReportId drops the repeats.
const LOOKBACK_MS = 48 * 60 * 60 * 1000;
// a site that answered 429 is left alone this long
const RATE_LIMIT_PAUSE_MS = 15 * 60 * 1000;

let timer = null;
let running = null;
const inFlight = new Map(); // `${guildId}#${key}` -> promise
const pausedSites = new Map(); // site -> paused until (ms)

function settingsStore() {
    return require("../../stores/settings/settingsStore");
}

/** Whether an entry is due at `now`: never with interval 0, else once per interval. */
function isDue(entry, now = Date.now()) {
    const interval = Number(entry && entry.interval) || 0;
    if (interval <= 0) return false;
    const last = Number(entry.lastRunAt) || 0;
    return now - last >= interval * 60 * 1000;
}

/** A short, key-free message of a failed fetch. */
function errorMessage(e, versionId) {
    if (isApiClosed(versionId, e)) return apiClosedMessage(versionId);
    if (isKeyNotOptedIn(e)) return keyOptInMessage(wclApiSite(versionId));
    const status = e && (e.status || (e.response && e.response.status));
    if (status === 400) return "Gilde, Realm oder Region bei Warcraft Logs nicht gefunden.";
    if (status === 401 || status === 403) return "Warcraft Logs lehnt den API-Schlüssel ab.";
    if (status === 429) return "Warcraft Logs drosselt die Abfragen gerade (429), später erneut.";
    if (status) return `Warcraft Logs antwortete mit HTTP ${status}.`;
    if (e && e.code === "no_key") return "Kein Warcraft-Logs-API-Schlüssel eingerichtet.";
    if (e && e.code === "no_site") return "Für diese Spielversion ist keine Warcraft-Logs-Seite eingerichtet.";
    return "Warcraft Logs nicht erreichbar.";
}

/**
 * Write lastRunAt/lastResult onto the one entry `key` of `guildId`, from a fresh
 * config; lastSuccessAt (the start of the next window) only when WCL answered.
 */
function writeResult(guildId, key, result) {
    const { getConfig, saveConfig } = settingsStore();
    const list = wclGuildsOf(guildId, { config: getConfig() });
    const idx = list.findIndex((e) => entryKey(e) === key);
    if (idx < 0) return null; // removed while WCL answered: nothing to note
    list[idx] = {
        ...list[idx],
        lastRunAt: result.at,
        ...(result.error ? {} : { lastSuccessAt: result.at }),
        lastResult: result,
    };
    saveConfig({ serverSettings: { [guildId]: { wclGuilds: normalizeWclGuilds(list) } } });
    return list[idx];
}

/**
 * Where the fetch window of an entry starts: LOOKBACK_MS before its last
 * successful fetch, FIRST_LOOKBACK_MS back on its first (or after only failures),
 * never further back than FIRST_LOOKBACK_MS.
 */
function windowStart(entry, now) {
    const first = now - FIRST_LOOKBACK_MS;
    const last = Number(entry && entry.lastSuccessAt) || 0;
    return last > 0 ? Math.max(first, last - LOOKBACK_MS) : first;
}

async function fetchAndStore(guildId, entry, now) {
    const site = wclApiSite(entry.versionId);
    if (!site) { const e = new Error("no site"); e.code = "no_site"; throw e; }
    const until = pausedSites.get(site) || 0;
    if (until > now) { const e = new Error("rate limited"); e.status = 429; throw e; }
    let client;
    try {
        client = wclClientFor(entry.versionId);
    } catch {
        const e = new Error("no key"); e.code = "no_key"; throw e;
    }
    if (!client) { const e = new Error("no site"); e.code = "no_site"; throw e; }
    const start = windowStart(entry, now);
    let reports;
    try {
        reports = await client.getGuildReports(entry.guildName, entry.realm, entry.region, { start });
    } catch (e) {
        const status = e && (e.status || (e.response && e.response.status));
        if (status === 429) pausedSites.set(site, Date.now() + RATE_LIMIT_PAUSE_MS);
        throw e;
    }
    let found = 0;
    const fresh = []; // the new logs with their report start, for the post
    for (const r of Array.isArray(reports) ? reports : []) {
        const reportId = String((r && r.id) || "");
        if (!/^[A-Za-z0-9]+$/.test(reportId) || logStore.getByReportId(reportId)) continue;
        const log = logStore.saveLog({
            guildId,
            reportId,
            link: reportLink({ reportId, versionId: entry.versionId }),
            title: String(r.title || ""),
            source: "guild",
            postedAt: Number(r.start) || now,
            channelVersionId: entry.versionId,
            wclEntryKey: entryKey(entry),
        });
        if (!log) continue;
        const reportStart = Number(r.start) || 0;
        if (reportStart > 0) logStore.setReportStart(log.id, r.start);
        // saveLog runs synchronously right after getByReportId, so this is a new log
        found++;
        fresh.push({ log, start: reportStart });
        if (isPostable(entry, reportStart, now)) logStore.setPostPending(log.id, true);
    }
    if (found) {
        try {
            await require("./logAutoLink").autoLinkLogs(guildId);
        } catch (e) {
            logger.warn(`auto link after the guild fetch failed for server ${guildId}: ${e.message}`);
        }
    }
    return { found, ...(await postNew(guildId, entry, fresh, now)) };
}

/**
 * Whether a log this fetch creates is one the post owes its channel: not on the
 * first fetch of an entry (it brings up to 14 days of old raids at once) and not
 * a report that started more than LOOKBACK_MS ago.
 */
function isPostable(entry, start, now) {
    return Number(entry && entry.lastSuccessAt) > 0 && start > 0 && now - start <= LOOKBACK_MS;
}

/**
 * The logs of this entry the post still owes (postPending): marked by an earlier
 * fetch of this server and version but never posted (Discord was down, the
 * server unavailable). A mark older than LOOKBACK_MS is dropped instead - such a
 * late post would only be noise. Only marked logs, so logs fetched before the
 * post existed (or on a first fetch) are never posted afterwards.
 * Also the logs a log intake of this server marked because it found no target
 * or the post failed (logChannel.handleIntakeMessage, it never answers in the
 * intake): their version is the intake's, else their link's host.
 */
function pendingLogs(guildId, entry, now) {
    return pendingByVersion(guildId, now).get(entry.versionId) || [];
}

/**
 * Every log of `guildId` the post still owes, by the version it is posted
 * under (pendingVersion; a log without one is left alone). Drops the mark of a
 * log that got its message or started more than LOOKBACK_MS ago (an intake log
 * WCL named no start for counts from its webhook post).
 * @returns {Map<string, object[]>}
 */
function pendingByVersion(guildId, now) {
    const out = new Map();
    const config = settingsStore().getConfig();
    for (const log of logStore.listLogs()) {
        if (!log || !log.postPending) continue;
        if ((log.postGuildId || log.guildId) !== guildId) continue;
        const versionId = pendingVersion(log, guildId, config);
        if (!versionId) continue;
        const start = Number(log.reportStart) || (log.source === "guild" ? 0 : Number(log.postedAt) || 0);
        if (log.buttonMessageId || !(start > 0) || now - start > LOOKBACK_MS) {
            logStore.setPostPending(log.id, false);
            continue;
        }
        if (!out.has(versionId)) out.set(versionId, []);
        out.get(versionId).push(log);
    }
    return out;
}

/**
 * The re-sort (run by logAutoLink's 10-minute sweep, after the auto link and the
 * fight lists): the logs of `guildId` the post still owes (pendingByVersion) get
 * their target again (wclGuildPost.targetFor: raid, raid category, size of the
 * instances their fights reached by now, of the title, Ausweichkanal once
 * wclGuildPost.fallbackAllowed) and are posted on a hit; without one they keep
 * the mark and wait in the log list (nothing in the intake). Needs no WCL guild
 * entry: a log intake alone is enough. The Ausweichkanal (fallbackFor): of the
 * entry whose fetch created the log (log.wclEntryKey) when it names one; else
 * the first entry of the version that names one - an intake log (and a log from
 * before the key was stored) shows no entry: the webhook posts no guild name.
 * The same post as the guild fetch (wclGuildPost.postGuildLogs: post lock,
 * the log read again before each post), so no double post. Discord offline or
 * the server unavailable: nothing. Never throws.
 * @returns {Promise<{ posted: number, skipped: number }>}
 */
async function resortPendingLogs(guildId, now = Date.now()) {
    const out = { posted: 0, skipped: 0 };
    try {
        const discord = require("../discord/discord");
        if (!guildId || !discord.isOnline() || !discord.isGuildAvailable(guildId)) return out;
        const entries = wclGuildsOf(guildId, { config: settingsStore().getConfig() });
        for (const [versionId, logs] of pendingByVersion(guildId, now)) {
            // one post per Ausweichkanal: the logs of one entry share theirs
            const byFallback = new Map();
            for (const log of logs) {
                const fb = fallbackFor(log, versionId, entries);
                if (!byFallback.has(fb)) byFallback.set(fb, []);
                byFallback.get(fb).push(log);
            }
            for (const [fallbackChannelId, group] of byFallback) {
                const entry = { versionId, fallbackChannelId };
                const r = await require("./wclGuildPost").postGuildLogs(guildId, entry, group, { now });
                out.posted += r.posted;
                out.skipped += r.skipped;
                if (r.error) logger.warn(`server ${guildId}: re-sort (${versionId}): ${r.error}`);
            }
        }
    } catch (e) {
        logger.warn(`server ${guildId}: re-sort of the pending logs failed: ${e.message}`);
    }
    return out;
}

/**
 * The Ausweichkanal a pending log of `versionId` may get: that of the wclGuilds
 * entry that fetched it (log.wclEntryKey) when it names one, else that of the
 * first entry of the version that names one, "" without.
 */
function fallbackFor(log, versionId, entries) {
    const own = log.wclEntryKey && entries.find((e) => entryKey(e) === log.wclEntryKey && e.versionId === versionId);
    if (own && own.fallbackChannelId) return own.fallbackChannelId;
    const first = entries.find((e) => e.versionId === versionId && e.fallbackChannelId);
    return first ? first.fallbackChannelId : "";
}

/**
 * The re-sort of every server the bot is in (resortPendingLogs each), run as
 * logAutoLink's `afterSweep` (wired in web/http/jobs.js, so logAutoLink needs no
 * require back to this module). Never throws.
 * @returns {Promise<number>} the logs posted
 */
async function resortAllGuilds(now = Date.now()) {
    let posted = 0;
    try {
        const discord = require("../discord/discord");
        for (const g of discord.listGuilds()) posted += (await resortPendingLogs(g.id, now)).posted;
    } catch (e) {
        logger.warn(`re-sort of the pending logs failed: ${(e && e.message) || e}`);
    }
    return posted;
}

/**
 * The version a marked log is posted under: a guild-fetch log its entry's
 * (channelVersionId), a log from a log intake of `guildId` the intake's, else its
 * link's host; any other log none ("" never matches an entry).
 */
function pendingVersion(log, guildId, config) {
    if (log.source === "guild") return log.channelVersionId || "";
    const ch = log.channelId && logChannelEntry(guildId, log.channelId, { config });
    if (!ch || !ch.intake) return "";
    return log.channelVersionId || linkVersion(log.link).hostVersionId || "";
}

/**
 * Post the marked logs into the server's log channel (wclGuildPost.js), after
 * the auto link so a log of a raid finds the raid's channel: the new ones of this
 * fetch plus the ones an earlier fetch could not post. Each log only once: the
 * fetch of an entry is joined (inFlight), the post re-reads every log right
 * before it posts and clears the mark. Never throws: a failure is only a note in
 * the result.
 */
async function postNew(guildId, entry, fresh, now) {
    if (!(Number(entry.lastSuccessAt) > 0)) return { posted: 0, postError: "" };
    const freshIds = new Set(fresh.map((f) => f.log.id));
    const recent = fresh.filter((f) => isPostable(entry, f.start, now)).map((f) => f.log);
    for (const log of pendingLogs(guildId, entry, now)) {
        if (!freshIds.has(log.id)) recent.push(log);
    }
    if (!recent.length) return { posted: 0, postError: "" };
    try {
        const r = await require("./wclGuildPost").postGuildLogs(guildId, entry, recent, { now });
        return { posted: r.posted, postError: r.error || "" };
    } catch (e) {
        logger.warn(`posting the guild logs failed for server ${guildId}: ${e.message}`);
        return { posted: 0, postError: "Logs nicht gepostet." };
    }
}

/**
 * Fetch one entry now and note the result. Joins a fetch of the same entry
 * that is already running. Resolves to { found, error, at, posted, postError } (never throws),
 * or null when the server has no such entry.
 */
function fetchEntry(guildId, key) {
    const id = `${guildId}#${key}`;
    if (inFlight.has(id)) return inFlight.get(id);
    const p = (async () => {
        const entry = wclGuildsOf(guildId, { config: settingsStore().getConfig() }).find((e) => entryKey(e) === key);
        if (!entry) return null;
        const now = Date.now();
        let result;
        try {
            const { found, posted, postError } = await fetchAndStore(guildId, entry, now);
            result = { found, error: "", at: now, posted, postError };
            if (found) logger.info(`server ${guildId}: ${found} new log(s) of WCL guild "${entry.guildName}" (${entry.versionId}), ${posted} posted`);
        } catch (e) {
            result = { found: 0, error: errorMessage(e, entry.versionId), at: now, posted: 0, postError: "" };
            logger.warn(`server ${guildId}: WCL guild "${entry.guildName}" (${entry.versionId}) failed: ${result.error}`);
        }
        writeResult(guildId, key, result);
        return result;
    })().finally(() => inFlight.delete(id));
    inFlight.set(id, p);
    return p;
}

async function runDueNow(now) {
    let fetched = 0;
    for (const entry of allWclGuilds({ config: settingsStore().getConfig() })) {
        if (!isDue(entry, now)) continue;
        await fetchEntry(entry.guildId, entry.key);
        fetched++;
    }
    return fetched;
}

/** One pass over all due entries; a pass still running is joined, not doubled. */
function runDue(now = Date.now()) {
    if (running) return running;
    running = runDueNow(now)
        .catch((e) => { logger.warn(`run failed: ${e.message}`); return 0; })
        .finally(() => { running = null; });
    return running;
}

/** Whether a fetch of that entry (or a whole pass) is going on. */
function isFetching(guildId, key) {
    return inFlight.has(`${guildId}#${key}`);
}

/**
 * Start the minute tick (idempotent; the timer is unref'd). Only on the live
 * bot: a test instance shares the WCL key and its copied settings would fetch
 * the same guilds again; there "Jetzt abrufen" (fetchEntry) still works.
 */
function startWclGuildSync({ intervalMs = TICK_MS, live = isLiveInstance() } = {}) {
    if (timer) return;
    if (!live) {
        logger.info("not the live bot: no automatic guild fetch (Jetzt abrufen still works)");
        return;
    }
    timer = setInterval(() => { runDue(); }, intervalMs);
    if (timer.unref) timer.unref();
}

function stopWclGuildSync() {
    if (timer) clearInterval(timer);
    timer = null;
}

function _resetForTests() {
    stopWclGuildSync();
    running = null;
    inFlight.clear();
    pausedSites.clear();
}

module.exports = {
    isDue, errorMessage, windowStart, fetchEntry, runDue, isFetching, startWclGuildSync, stopWclGuildSync,
    resortPendingLogs, resortAllGuilds, RATE_LIMIT_PAUSE_MS, FIRST_LOOKBACK_MS, LOOKBACK_MS, _resetForTests,
};
