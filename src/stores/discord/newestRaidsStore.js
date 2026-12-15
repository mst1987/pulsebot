// The "Newest raids" message per channel (services/talk/newestRaids.js,
// docs/discord-servers.md "Neueste Raids").
//
// `data/settings/newest-raids.json` = { channels: { [channelId]: entry } }
//
//   entry = { guildId, channelId, messageId, postedAt, since, eventIds, shownIds, announced, hash, error }
//
// At most one message per channel: the channel id is the key. `messageId` is ""
// while none stands (expired after 48 hours, or nothing to show). `postedAt` is
// when the standing message went up (ms), `since` when the channel became a
// target (ms) - a raid created before it never makes a new post there, so
// neither the first run after a deploy nor a newly linked channel posts a
// burst of raids that are already known. `eventIds` are the raids the standing
// message lists, `shownIds` the (at most three) of them it shows in full - their
// fill is drawn, so only their signups change it -, `announced` every raid ever posted there `{ eventId: createdAt }`
// (ms; the sync drops what is older than 72 hours), `hash` fingerprints the
// standing message, `error` the last failure ("" = none, logged once).
const { settingsPath } = require("../../config/paths");
const { createJsonStore } = require("../jsonStore");

const str = (v) => String(v === undefined || v === null ? "" : v).trim();
const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : 0;
};

function cleanAnnounced(raw) {
    const out = {};
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
    for (const [id, at] of Object.entries(raw)) if (str(id)) out[str(id)] = num(at);
    return out;
}

function cleanEntry(channelId, raw) {
    const e = raw && typeof raw === "object" ? raw : {};
    return {
        guildId: str(e.guildId),
        channelId: str(channelId),
        messageId: str(e.messageId),
        postedAt: num(e.postedAt),
        since: num(e.since),
        eventIds: Array.isArray(e.eventIds) ? e.eventIds.map(str).filter(Boolean) : [],
        shownIds: Array.isArray(e.shownIds) ? e.shownIds.map(str).filter(Boolean) : [],
        announced: cleanAnnounced(e.announced),
        hash: str(e.hash),
        error: String(e.error || ""),
    };
}

const store = createJsonStore({
    file: settingsPath("newest-raids.json"),
    defaults: () => ({ channels: {} }),
    normalize: (data) => {
        const raw = data && data.channels && typeof data.channels === "object" && !Array.isArray(data.channels) ? data.channels : {};
        const channels = {};
        for (const [id, entry] of Object.entries(raw)) if (str(id)) channels[str(id)] = cleanEntry(id, entry);
        return { channels };
    },
});

/** Tests point the store at a file of their own; null = the default again. */
const useFile = store.useFile;

/** Every channel with a record, as copies. */
function listChannels() {
    return Object.values(store.read().channels).map((e) => cleanEntry(e.channelId, e));
}

/** The record of a channel, or null. */
function getChannel(channelId) {
    const hit = store.read().channels[str(channelId)];
    return hit ? cleanEntry(hit.channelId, hit) : null;
}

/** Create or change a channel's record (only the fields in `patch`); returns the stored record. */
function setChannel(channelId, patch = {}) {
    const id = str(channelId);
    if (!id) return null;
    const data = store.read();
    const next = cleanEntry(id, { ...(data.channels[id] || {}), ...patch });
    data.channels[id] = next;
    store.write(data);
    return { ...next };
}

/** Forget a channel's record. */
function removeChannel(channelId) {
    const id = str(channelId);
    const data = store.read();
    if (!data.channels[id]) return false;
    delete data.channels[id];
    store.write(data);
    return true;
}

module.exports = { listChannels, getChannel, setChannel, removeChannel, useFile };
