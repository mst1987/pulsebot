// What the Twitch page shows of a running stream right now (docs/twitch.md, "Seite Twitch"):
// title, game, viewers and the preview picture of the last check. Memory only and filled by
// the job alone, so opening the page never asks Twitch; after a restart it is empty until
// the next check. The state file keeps `display` too, but refreshes it only with an edit of
// the message, so its viewers may be minutes old.
const THUMB_WIDTH = 440;
const THUMB_HEIGHT = 248;

const live = new Map();

const keyOf = (guildId, login) => `${guildId}:${login}`;

/**
 * Twitch's picture address with its size filled in. Only addresses of Twitch's picture host
 * pass: the page puts it into an <img>, and nothing else may come through this field.
 */
function thumbnailOf(url) {
    const text = String(url || "");
    if (!/^https:\/\/static-cdn\.jtvnw\.net\//.test(text)) return "";
    return text.replace("{width}", String(THUMB_WIDTH)).replace("{height}", String(THUMB_HEIGHT));
}

/** A check saw this stream running. */
function noteLive(guildId, login, stream, now) {
    live.set(keyOf(guildId, login), {
        title: String(stream.title || ""),
        game: String(stream.game_name || ""),
        viewers: Number(stream.viewer_count) || 0,
        thumbnail: thumbnailOf(stream.thumbnail_url),
        seenAt: now,
    });
}

/** A check saw it offline (or the entry is gone): no picture of an ended stream stays. */
function noteOffline(guildId, login) {
    live.delete(keyOf(guildId, login));
}

/** What the last check saw, or null. */
function liveOf(guildId, login) {
    return live.get(keyOf(guildId, login)) || null;
}

function _resetForTests() {
    live.clear();
}

module.exports = { noteLive, noteOffline, liveOf, thumbnailOf, THUMB_WIDTH, THUMB_HEIGHT, _resetForTests };
