// The Twitch page's "Verlauf" (docs/twitch.md): which stream ran when, how long, with how many
// viewers at most, and where it was announced. The job hands over its sightings once per
// check; a failed write is logged and nothing else: the history must never touch the job,
// its messages or its once-only ping.
const store = require("../../stores/discord/twitchHistoryStore");
const stateStore = require("../../stores/discord/twitchStateStore");
const { matchesGameFilter } = require("./twitchSettings");
const logger = require("../../logger").child("twitchHistory");

const DAY_MS = 24 * 60 * 60 * 1000;
const KEEP_DAYS = 90;
const MAX_ROWS = 5000; // per server
const TEXT_LENGTH = 140;

const str = (v, max = TEXT_LENGTH) => (v === undefined || v === null ? "" : String(v)).slice(0, max);

/** What became of a stream so far; once announced it stays announced. */
function outcomeOf(before, sighting) {
    if ((before && before.outcome === "announced") || sighting.announced) return "announced";
    return sighting.filtered ? "filtered" : "failed";
}

function rowOf(before, s) {
    return {
        guildId: s.guildId,
        login: s.login,
        streamId: s.streamId,
        userId: before ? before.userId : str(s.userId, 32),
        startedAt: (before && before.startedAt) || str(s.startedAt, 40),
        firstSeenAt: before ? before.firstSeenAt : s.now,
        lastSeenAt: s.now,
        title: str(s.title),
        game: str(s.game, 80),
        channelId: s.channelId || (before && before.channelId) || "",
        messageId: s.messageId || (before && before.messageId) || "",
        outcome: outcomeOf(before, s),
        peakViewers: Math.max((before && before.peakViewers) || 0, s.viewers || 0),
    };
}

/**
 * What one check saw of one running stream, read after the job handled it: the state then
 * says whether it is announced and where. `ownerId` is the raider of the entry, kept from
 * the first sighting on.
 */
function sightingOf(entry, stream, now, ownerId = "") {
    const state = stateStore.getTwitchState(entry.guildId, entry.login);
    const game = String(stream.game_name || "");
    return {
        guildId: entry.guildId,
        login: entry.login,
        streamId: String(stream.id),
        userId: ownerId,
        startedAt: String(stream.started_at || ""),
        title: String(stream.title || ""),
        game,
        viewers: Number(stream.viewer_count) || 0,
        announced: state.streamId === String(stream.id) && !!state.announced,
        filtered: !matchesGameFilter(entry.games, game),
        channelId: state.streamId === String(stream.id) ? String(state.channelId || "") : "",
        messageId: state.streamId === String(stream.id) ? String(state.messageId || "") : "",
        now,
    };
}

/** Write one check's sightings and drop what is older than 90 days; false when it failed. */
function recordRun(sightings, now = Date.now()) {
    const cutoff = now - KEEP_DAYS * DAY_MS;
    try {
        store.applyRun(sightings || [], rowOf, { keep: (row) => (row.lastSeenAt || 0) >= cutoff, max: MAX_ROWS });
        return true;
    } catch (e) {
        logger.warn(`history not written (${(e && e.code) || "error"}): the announcements are not affected`);
        return false;
    }
}

/**
 * The rows of one server, newest first, each with `running` (the state still holds this
 * stream, not ended) and `durationMs` (until now while it runs, else until the last sighting).
 */
function historyOf(guildId, { now = Date.now() } = {}) {
    const cutoff = now - KEEP_DAYS * DAY_MS;
    // the state file once, not once per row
    const states = new Map(stateStore.listTwitchStates()
        .filter((s) => s.guildId === guildId)
        .map((s) => [s.login, s.state]));
    return store.rowsOfGuild(guildId)
        .filter((row) => (row.lastSeenAt || 0) >= cutoff)
        .map((row) => {
            const state = states.get(row.login);
            const running = !!state && state.streamId === row.streamId && !state.endedAt;
            const begin = Date.parse(row.startedAt) || row.firstSeenAt || 0;
            const end = running ? now : row.lastSeenAt || begin;
            return { ...row, running, durationMs: Math.max(0, end - begin) };
        })
        .sort((a, b) => (Date.parse(b.startedAt) || b.firstSeenAt) - (Date.parse(a.startedAt) || a.firstSeenAt));
}

module.exports = { sightingOf, recordRun, historyOf, KEEP_DAYS, MAX_ROWS };
