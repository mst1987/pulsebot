// Fetches the raiders' parses from Warcraft Logs for the setup editor (services/setup/raiderLogs.js
// says what a raid needs, stores/roster/raiderLogsStore.js keeps the answers).
//
// The budget rules everything here. Warcraft Logs counts points per hour for the API key, and a
// character's parses are dear: about 25 of them used up the hour (measured 2026-12-24, 429 "Database
// point limit exceeded"). The log check lives on the same key, so this takes at most PER_HOUR
// characters an hour, keeps an answer for a day and stops for an hour at a 429.
//
// Order: first the characters signed up, then the people's others; within both the raid whose editor
// was opened last, then the raids of the next three days by start; never asked before outdated.
//
// Only the live bot asks: test instances share the key. RAIDER_LOGS_FETCH=1 lets one ask anyway.
const { listEvents, getEvent } = require("../../stores/events/eventStore");
const store = require("../../stores/roster/raiderLogsStore");
const { encounterKey } = require("../../config/data/tbcContent");
const { isLiveInstance } = require("../../config/runMode");
const { lookupsFor, killsOf } = require("../setup/raiderLogs");
const { wclClientFor } = require("./logVersion");
const logger = require("../../logger").child("raiderLogsFetch");

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const TICK_MS = 5 * 60 * 1000;
const PER_HOUR = 10;
const ZONES_FRESH_MS = 7 * DAY_MS;
const AHEAD_MS = 3 * DAY_MS;
const OVER_MS = DAY_MS; // this long after its start a raid is over: nobody plans it any more
const GAP_MS = 2000;

let timer = null;
let running = null;
let openedId = ""; // the raid whose editor asked last
let pausedUntil = 0;
const failedAt = new Map(); // key or site -> ms of a failed request, left alone for an hour

const mayFetch = (env = process.env) => isLiveInstance(env) || env.RAIDER_LOGS_FETCH === "1";
const statusOf = (e) => Number(e && (e.status || (e.response && e.response.status))) || 0;
const isFresh = (entry, now, ms = DAY_MS) => !!entry && now - entry.fetchedAt < ms;
const rested = (key, now) => !failedAt.has(key) || now - failedAt.get(key) >= HOUR_MS;
const mayAsk = (now) => now >= pausedUntil && store.askedSince(now - HOUR_MS).length < PER_HOUR;

const isOver = (event, now) => event.startTime * 1000 < now - OVER_MS;

/** The raids worth asking for: the opened one first, then those of the next three days (and the one running now). */
function raidsOf(now) {
    const soon = listEvents("", { sinceSeconds: Math.floor((now - 6 * HOUR_MS) / 1000), untilSeconds: Math.floor((now + AHEAD_MS) / 1000), siblings: true })
        .sort((a, b) => a.startTime - b.startTime);
    const opened = openedId ? getEvent(openedId) : null;
    return opened && !isOver(opened, now) ? [opened, ...soon.filter((e) => e.id !== openedId)] : soon;
}

/** A 429 stops everything for an hour, any other failure only this one request. */
function failed(key, e, now) {
    failedAt.set(key, now);
    if (statusOf(e) === 429) {
        pausedUntil = now + HOUR_MS;
        logger.warn("Warcraft Logs drosselt (429), Raider-Logs pausieren eine Stunde");
    } else {
        logger.warn(`Raider-Logs: Abfrage fehlgeschlagen (${statusOf(e) || (e && e.code) || "Fehler"})`);
    }
}

function clientOf(versionId) {
    const client = wclClientFor(versionId);
    if (!client) throw new Error("no Warcraft Logs site");
    return client;
}

/** Read the site's zones with their bosses, once a week; without them a raid has no lookups. */
async function ensureZones(need, now) {
    const known = store.zonesOf(need.site);
    if (isFresh(known, now, ZONES_FRESH_MS) || !rested(need.site, now)) return;
    try {
        const zones = await clientOf(need.versionId).getZones(need.site);
        if (!Array.isArray(zones)) throw new Error("no zones");
        store.saveZones(need.site, zones.map((z) => ({ id: z.id, bosses: (z.encounters || []).map((x) => encounterKey(x.name)) })), now);
    } catch (e) {
        failed(need.site, e, now);
    }
}

/** What a raid still misses or has outdated and may be asked for now. */
function openOf(event, now) {
    const need = lookupsFor(event);
    if (!need) return [];
    return need.lookups
        .filter((l) => !isFresh(store.entryOf(l.key), now) && rested(l.key, now))
        .map((l) => ({ ...l, versionId: need.versionId }));
}

/** The next character to ask for, or null. Read anew each time: an editor opened meanwhile comes first. */
function nextOf(now) {
    const rank = (l) => (l.signed ? 0 : 1);
    const outdated = (l) => (store.entryOf(l.key) ? 1 : 0);
    return raidsOf(now)
        .flatMap((event, raid) => openOf(event, now).map((l) => ({ ...l, raid })))
        .sort((a, b) => rank(a) - rank(b) || a.raid - b.raid || outdated(a) - outdated(b))[0] || null;
}

async function fetchOne(l, now) {
    store.noteAsked(now, now - HOUR_MS);
    try {
        const rows = await clientOf(l.versionId).getParses(l.name, l.server, l.region, l.metric, { site: l.site, zone: l.zone });
        store.saveEntry(l.key, { fetchedAt: now, state: "ok", kills: killsOf(rows, now) }, now);
    } catch (e) {
        // 400 "Invalid character name/server/region specified." is an answer about the name
        if ([400, 404].includes(statusOf(e))) store.saveEntry(l.key, { fetchedAt: now, state: "not_found", kills: [] }, now);
        else failed(l.key, e, now);
    }
}

async function runNow({ gapMs = GAP_MS, clock = Date.now } = {}) {
    let asked = 0;
    for (;;) {
        for (const event of raidsOf(clock())) {
            const need = mayAsk(clock()) ? lookupsFor(event) : null;
            if (need) await ensureZones(need, clock());
        }
        const next = mayAsk(clock()) ? nextOf(clock()) : null;
        if (!next) return asked;
        await fetchOne(next, clock());
        asked += 1;
        if (gapMs) await new Promise((r) => { setTimeout(r, gapMs).unref(); });
    }
}

/** One run at a time; a run still going is joined. Never throws. */
function run(opts) {
    if (!running) {
        running = runNow(opts)
            .catch((e) => { logger.warn(`Raider-Logs: ${e.message}`); return 0; })
            .finally(() => { running = null; });
    }
    return running;
}

/** Whether a raid still misses something that can be asked for now. */
function hasWork(event, now) {
    if (!mayAsk(now)) return false;
    const need = lookupsFor(event);
    return !!need && (need.zones === null ? rested(need.site, now) : openOf(event, now).length > 0);
}

/**
 * The editor of a raid was opened: that raid comes first from now on, and a run starts.
 * @returns {boolean} whether values may arrive in the next moments (the page asks again)
 */
function wantRaid(event, { allowed = mayFetch(), clock = Date.now, gapMs = GAP_MS } = {}) {
    const now = clock();
    if (!allowed || isOver(event, now)) return false;
    openedId = event.id;
    if (!hasWork(event, now)) return false;
    run({ gapMs, clock });
    return true;
}

/** Start the background run (idempotent, unref'd), only where asking is allowed. */
function startRaiderLogsFetch({ intervalMs = TICK_MS, allowed = mayFetch() } = {}) {
    if (timer || !allowed) return;
    timer = setInterval(() => { run(); }, intervalMs);
    if (timer.unref) timer.unref();
}

function stopRaiderLogsFetch() {
    if (timer) clearInterval(timer);
    timer = null;
}

function _resetForTests() {
    stopRaiderLogsFetch();
    running = null;
    openedId = "";
    pausedUntil = 0;
    failedAt.clear();
}

module.exports = { run, wantRaid, mayFetch, startRaiderLogsFetch, stopRaiderLogsFetch, PER_HOUR, _resetForTests };
