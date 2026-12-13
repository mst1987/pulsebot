// The streams the Twitch job saw (docs/twitch.md, "Verlauf"): one row per server, login and
// stream, written once per check by services/twitch/twitchHistory.js, kept 90 days.
//
//   "<guildId>:<login>:<streamId>": { guildId, login, streamId, userId, startedAt, firstSeenAt,
//       lastSeenAt, title, game, channelId, messageId, outcome, peakViewers }
//
// outcome: "announced" | "filtered" | "failed". Holds Discord ids (docs/data-storage.md).
const { settingsPath } = require("../../config/paths");
const { createJsonStore } = require("../jsonStore");

const store = createJsonStore({
    file: settingsPath("twitch-history.json"),
    defaults: () => ({}),
    normalize: (data) => (data && typeof data === "object" && !Array.isArray(data) ? data : {}),
});

const keyOf = (row) => `${row.guildId}:${row.login}:${row.streamId}`;

/** All rows, every server. */
function allRows() {
    return Object.values(store.read());
}

/** The rows of one server. */
function rowsOfGuild(guildId) {
    return allRows().filter((r) => r.guildId === guildId);
}

/**
 * Apply one check's changes in a single write: `update(row | null, sighting)` gives the new
 * row of each sighting, `keep(row)` says which rows stay, at most `max` of them (the newest
 * by `lastSeenAt`).
 */
function applyRun(sightings, update, { keep, max }) {
    const data = store.read();
    for (const sighting of sightings) {
        const key = keyOf(sighting);
        data[key] = update(data[key] || null, sighting);
    }
    const all = Object.values(data);
    const kept = all.filter(keep)
        .sort((a, b) => (b.lastSeenAt || 0) - (a.lastSeenAt || 0))
        .slice(0, max);
    // a check that saw nothing and drops nothing leaves the file alone
    if (!sightings.length && kept.length === all.length) return kept.length;
    const out = {};
    for (const row of kept) out[keyOf(row)] = row;
    store.write(out);
    return kept.length;
}

module.exports = { allRows, rowsOfGuild, applyRun, useFile: store.useFile };
