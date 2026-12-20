"use strict";

// The daily game-data check as a background job (docs/game-data-watch.md).
//
// When: every day from RUN_TIME (07:00) in TIMEZONE. The job looks every CHECK_MS whether the last run (lastRun in
// data/game-data-watch.json) lies before today's 07:00; if so and it is 07:00 or later, it runs. Like the backup jobs it
// looks at the store, not at its own memory, so a restart neither runs it twice nor skips the day; a manual run after
// 07:00 counts as the day's run. Only on the live instance (isLiveInstance) - a dev instance has "Jetzt prüfen" only.
// Timers are unref'd. On the ticks in between it posts the newest report late if posting it failed (postPending).
const { DateTime } = require("luxon");
const { TIMEZONE } = require("../../config/timezone");
const { isLiveInstance } = require("../../config/runMode");
const store = require("../../stores/settings/gameDataWatchStore");
const { runGameDataCheck, postPending } = require("./gameDataRun");
const logger = require("../../logger").child("gameDataWatch");

/** The time of day of the daily run, in TIMEZONE. */
const RUN_TIME = "07:00";
/** How often the job asks whether the day's run is due. */
const CHECK_MS = 10 * 60 * 1000;
/** The first look after the start: the web server and the Discord login go first. */
const FIRST_DELAY_MS = 5 * 60 * 1000;

let firstTimer = null;
let timer = null;
let options = {};
let running = false;

/** Today's RUN_TIME (DateTime) of the day `now` lies in. */
function windowStart(now, time = RUN_TIME, zone = TIMEZONE) {
    const [hour, minute] = String(time).split(":").map(Number);
    return DateTime.fromMillis(now, { zone }).set({ hour, minute, second: 0, millisecond: 0 });
}

/** Whether the day's run is due at `now` (ms), given the last run (ISO string or null). */
function isDue(now, lastRun, zone = TIMEZONE) {
    const start = windowStart(now, RUN_TIME, zone).toMillis();
    if (now < start) return false;
    const last = lastRun ? new Date(lastRun).getTime() : NaN;
    return !Number.isFinite(last) || last < start;
}

/** The next scheduled run as an ISO string, or null where the job does not run (dev instance). */
function nextRun({ now = Date.now(), lastRun, env = process.env, zone = TIMEZONE } = {}) {
    if (!isLiveInstance(env)) return null;
    const last = lastRun === undefined ? store.readAll().lastRun : lastRun;
    const start = windowStart(now, RUN_TIME, zone);
    if (now < start.toMillis()) return start.toISO();
    if (isDue(now, last, zone)) return DateTime.fromMillis(now, { zone }).toISO();
    return start.plus({ days: 1 }).toISO();
}

async function tick() {
    if (running) return null;
    running = true;
    try {
        const now = (options.now || Date.now)();
        if (!isDue(now, store.readAll().lastRun)) {
            // A report whose post failed (Discord away, bot not logged in yet) is posted on a later tick.
            await (options.postPending || postPending)({ now: new Date(now) });
            return null;
        }
        logger.info("daily game-data check starts");
        return await (options.run || runGameDataCheck)({ trigger: "schedule" });
    } catch (e) {
        if (e && e.code === "busy") return null; // a manual run is going on; it counts as the day's run
        logger.error(`game-data job: ${(e && e.message) || e}`);
        return null;
    } finally {
        running = false;
    }
}

/**
 * Start the job (idempotent). Returns whether it runs: false on a dev instance.
 * @param {object} [o]
 * @param {object} [o.env]          process.env
 * @param {Function} [o.now]        clock (ms)
 * @param {Function} [o.run]        instead of runGameDataCheck
 * @param {Function} [o.postPending] instead of postPending
 * @param {number} [o.checkMs]      CHECK_MS
 * @param {number} [o.firstDelayMs] FIRST_DELAY_MS
 */
function startGameDataJob(o = {}) {
    if (timer) return true;
    options = { ...o };
    if (!isLiveInstance(o.env || process.env)) return false;
    firstTimer = setTimeout(tick, o.firstDelayMs === undefined ? FIRST_DELAY_MS : o.firstDelayMs);
    timer = setInterval(tick, o.checkMs || CHECK_MS);
    if (firstTimer.unref) firstTimer.unref();
    if (timer.unref) timer.unref();
    return true;
}

/** Stop the job (idempotent). A run in progress finishes on its own. */
function stopGameDataJob() {
    if (firstTimer) clearTimeout(firstTimer);
    if (timer) clearInterval(timer);
    firstTimer = null;
    timer = null;
}

/** Tests: set the options without starting timers and run the due check once. */
const _tickForTests = (o) => {
    if (o) options = { ...o };
    return tick();
};

module.exports = { startGameDataJob, stopGameDataJob, nextRun, isDue, windowStart, _tickForTests, RUN_TIME, CHECK_MS, FIRST_DELAY_MS };
