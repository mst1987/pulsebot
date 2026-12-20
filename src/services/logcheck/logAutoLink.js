// Persisting the automatic log->event assignment.
//
// logEventMatch.js only *computes* which raid a detected Warcraft-Log belongs
// to; until this module ran, that verdict lived nowhere. That was the source of
// the "the raid list shows a log, the event detail page says none is assigned"
// mismatch: the list re-derived the time match on every render while the detail
// page (rightly) only ever read the stored `eventId`.
//
// So the match is applied and written to the log store as soon as a log is
// detected, plus periodically as a safety net (a log posted while Raid-Helper is
// down, or before its event exists, gets picked up on the next sweep). Admins
// still correct a wrong assignment on the event detail page — the automatic pass
// never touches a log that already carries an `eventId`.

const logStore = require("../../stores/loot/logStore");
const discord = require("../discord/discord");
const { autoMatches } = require("./logEventMatch");
const { loadMatchableEvents, eventLinkFields } = require("./matchableEvents");
const { backfillAllLogTitles } = require("./logTitles");

/** The live channel → category join, {} when Discord cannot give one right now. */
function categoryMap(guildId) {
    try {
        return (typeof discord.getChannelCategoryMap === "function" && discord.getChannelCategoryMap(guildId)) || {};
    } catch {
        return {};
    }
}

/**
 * Assign every still-unlinked log of one guild to its unambiguous event.
 * Best-effort: a Raid-Helper failure is reported, never thrown, so neither the
 * message listener nor the background timer can be taken down by it.
 * @returns {Promise<{ linked: number, remaining: number, error: string|null }>}
 *   `remaining` counts the logs left without an event (nothing in the window, or
 *   two equally plausible raids — those stay for an admin to decide).
 */
async function autoLinkLogs(guildId) {
    if (!guildId) return { linked: 0, remaining: 0, error: null };
    // Copies with the category of their channel: the category ranks the
    // candidates, and its version breaks a tie for a log whose host told none (#746).
    const catMap = categoryMap(guildId);
    const logs = logStore.listLogs()
        .filter((l) => l.guildId === guildId && !l.eventId)
        .map((l) => ({ ...l, categoryId: (catMap[l.channelId] && catMap[l.channelId].categoryId) || l.categoryId || "" }));
    if (!logs.length) return { linked: 0, remaining: 0, error: null };

    // A reported error is not fatal here: loadMatchableEvents falls back to the
    // locally persisted event snapshot, which carries everything a time match
    // needs. Only an empty list means there is genuinely nothing to match against.
    const { events, error } = await loadMatchableEvents(guildId);
    if (!events.length) return { linked: 0, remaining: logs.length, error };

    const matches = autoMatches(logs, events);
    for (const m of matches) logStore.linkEvent(m.log.id, eventLinkFields(m.event, "auto"));
    return { linked: matches.length, remaining: logs.length - matches.length, error: null };
}

/** Run the assignment for every guild the bot is currently in. Best-effort per guild. */
async function autoLinkAllGuilds() {
    let linked = 0;
    for (const g of discord.listGuilds()) {
        const result = await autoLinkLogs(g.id);
        if (result.error) console.error(`[logAutoLink] ${g.name || g.id}: ${result.error}`);
        linked += result.linked;
    }
    return linked;
}

let timer = null;

/**
 * Start the periodic assignment sweep (idempotent). Runs once on boot, then on
 * an interval, so a log whose event could not be resolved at detection time
 * (Raid-Helper hiccup) still ends up assigned without anyone clicking anything.
 * The timer is unref'd so it never keeps the process alive on its own.
 * `afterSweep` runs last in each pass, with the raid links and fight lists
 * fresh — web/http/jobs.js hands in wclGuildSync.resortAllGuilds (the logs
 * still owed a log channel); injected, because wclGuildSync requires this
 * module and a require back would close a cycle (test/web/noCycles.test.js).
 */
function startLogAutoLink({ intervalMs = 10 * 60 * 1000, afterSweep = null } = {}) {
    if (timer) return timer;
    const run = () => autoLinkAllGuilds()
        .catch((e) => console.error("[logAutoLink]", e.message))
        // The log titles a page did not wait for (logTitles.backfillLogTitles reads only a few per view). Never throws.
        .then(() => backfillAllLogTitles())
        .then(() => (afterSweep ? afterSweep() : null))
        .catch((e) => console.error("[logAutoLink] after the sweep:", (e && e.message) || e));
    run();
    timer = setInterval(run, intervalMs);
    if (timer.unref) timer.unref();
    return timer;
}

/** Stop the periodic sweep (idempotent); a later start begins afresh. */
function stopLogAutoLink() {
    if (timer) clearInterval(timer);
    timer = null;
}

/** Test-only: forget the running timer so a suite can start a fresh one. */
function _resetTimerForTests() {
    stopLogAutoLink();
}

module.exports = { autoLinkLogs, autoLinkAllGuilds, startLogAutoLink, stopLogAutoLink, _resetTimerForTests };
