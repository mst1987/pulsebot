// The Vermerke with their text beside a raider where a raid is planned (docs/vermerke.md):
// the setup editor shows the exact reason, not only its word. For the area "vermerke"
// (read) ONLY - whoever puts this into an answer checks that right first; the short form
// (vermerkeShort.js) stays what every other orga gets. Never into an answer for a raider
// (test/services/vermerke/vermerkeNeverToPerson.routes.test.js).
const notes = require("../../stores/roster/userNotesStore");
const { serverLabel } = require("../discord/roles/guildRoles");
const discord = require("../discord/discord");
const { getConfig } = require("../../stores/settings/settingsStore");

/** The name of a server for a shared entry: its label in the settings, else the Discord name. */
function serverNameOf(guildId, config) {
    const label = serverLabel(guildId, config);
    if (label) return label;
    const guild = typeof discord.getGuild === "function" ? discord.getGuild(String(guildId || "")) : null;
    return (guild && String(guild.name || "").trim()) || "";
}

/** `serverNameOf` with every server looked up once. */
function serverNamer() {
    const config = getConfig();
    const cache = new Map();
    return (guildId) => {
        if (!cache.has(guildId)) cache.set(guildId, serverNameOf(guildId, config));
        return cache.get(guildId);
    };
}

/** The entries that weigh most first: the highest level, among equals the newest. */
function byWeight(entries) {
    return [...entries].sort((a, b) => notes.levelRank(b.level) - notes.levelRank(a.level) || (b.at || 0) - (a.at || 0));
}

/**
 * The counting entries of `userIds` on `guildId`, one store read:
 * `{ [userId]: [{ id, level, reason, text, at, byName, expiresAt, originName? }] }`, the weightiest
 * first; persons without one are left out. `originName` names the linked server of a shared entry.
 */
function notesFor(guildId, userIds, { now = Date.now() } = {}) {
    const names = serverNamer();
    const out = {};
    for (const [uid, entries] of Object.entries(notes.activeEntriesMany(guildId, userIds, { now }))) {
        out[uid] = byWeight(entries).map((e) => ({
            id: e.id, level: e.level, reason: e.reason, text: e.text || "", at: e.at || 0, byName: e.byName || "", expiresAt: e.expiresAt || null,
            ...(e.own ? {} : { originName: names(e.originGuildId) }),
        }));
    }
    return out;
}

module.exports = { notesFor, byWeight, serverNameOf, serverNamer };
