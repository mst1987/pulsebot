const { settingsPath } = require("../../config/paths");
const { createJsonStore } = require("../jsonStore");

// Records which Raid-Helper events have a softres.it soft-reserve list created
// via the admin menu (POST /admin/raids/softres). Keyed by event id, this is the
// only local trace of the created list, so the event page can link back to it
// (view + edit URLs) instead of re-creating one every time.
const store = createJsonStore({ file: settingsPath("event-softres.json"), defaults: { events: [] } });

/** All recorded softres lists, newest first. */
function listEventSoftres() {
    const data = store.read();
    const events = Array.isArray(data.events) ? data.events : [];
    return events.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

/** The softres record for a single event id, or null. */
function getEventSoftres(eventId) {
    const id = String(eventId || "").trim();
    if (!id) return null;
    return listEventSoftres().find((e) => e.eventId === id) || null;
}

const POSTED_FIELDS = ["postedChannelId", "postedMessageId", "postedMessage", "postedAt"];

/**
 * Record (or replace) the softres list created for an event. Keyed by eventId so
 * re-creating just overwrites the previous link. The posted card (posted* fields)
 * stays unless `data` sets it — a new list keeps editing the same message (#811,
 * a raid group's card sits on its first raid, maybe before that raid had a list);
 * the last count stays while the list is the same softres.it raid. Returns the saved record.
 */
function saveEventSoftres(eventId, data = {}) {
    const id = String(eventId || "").trim();
    if (!id) return null;
    const all = listEventSoftres();
    const prev = all.find((e) => e.eventId === id) || {};
    const events = all.filter((e) => e.eventId !== id);
    const posted = {};
    for (const key of POSTED_FIELDS) posted[key] = Object.prototype.hasOwnProperty.call(data, key) ? data[key] : prev[key];
    const raidId = String(data.raidId || "").trim();
    const saved = {
        eventId: id,
        raidId,
        token: String(data.token || "").trim(),
        url: String(data.url || "").trim(),
        editUrl: String(data.editUrl || "").trim(),
        edition: String(data.edition || "").trim(),
        instances: Array.isArray(data.instances) ? data.instances.map(String) : [],
        amount: Number(data.amount || 1),
        hardReserveCount: Number(data.hardReserveCount || 0),
        postedChannelId: String(posted.postedChannelId || "").trim(),
        postedMessageId: String(posted.postedMessageId || "").trim(),
        postedMessage: String(posted.postedMessage || "").trim(),
        postedAt: Number(posted.postedAt || 0),
        createdAt: Date.now(),
    };
    const status = Object.prototype.hasOwnProperty.call(data, "status") ? data.status : (prev.raidId === raidId ? prev.status : undefined);
    if (status) saved.status = status;
    events.push(saved);
    store.write({ events });
    return saved;
}

/**
 * Record that the softres link was posted (or re-posted) as a Discord
 * message, so the event page can later edit that same message in place
 * instead of posting a new one every time. Called after
 * `discord.postLink`/`editLink`. `create`: an event without a record gets one
 * holding only the card — a raid group's first raid carries the group's card
 * even without a list of its own (#811).
 */
function markEventSoftresPosted(eventId, { channelId, messageId, message, create = false } = {}) {
    const id = String(eventId || "").trim();
    if (!id) return null;
    if (create && !getEventSoftres(id)) saveEventSoftres(id, {});
    const events = listEventSoftres();
    const match = events.find((e) => e.eventId === id);
    if (!match) return null;
    Object.assign(match, {
        postedChannelId: String(channelId || "").trim(),
        postedMessageId: String(messageId || "").trim(),
        postedMessage: String(message || "").trim(),
        postedAt: Date.now(),
    });
    store.write({ events });
    return match;
}

/**
 * Forget a posted card of an event (the message stays in Discord). A raid group
 * shares ONE card (#811): when the group's card is posted, the other raids'
 * records drop the ids of a card they posted on their own before.
 */
function clearEventSoftresPosted(eventId) {
    const id = String(eventId || "").trim();
    const events = listEventSoftres();
    const match = events.find((e) => e.eventId === id);
    if (!match || (!match.postedChannelId && !match.postedMessageId)) return null;
    Object.assign(match, { postedChannelId: "", postedMessageId: "", postedMessage: "", postedAt: 0 });
    store.write({ events });
    return match;
}

/**
 * Remember the last fill count read from softres.it for the posted card
 * (`{ ok, filled, expected, missingKey, checkedAt }`), so the status job only
 * edits the Discord message when the count or the missing names changed.
 */
function setEventSoftresStatus(eventId, status = {}) {
    const id = String(eventId || "").trim();
    if (!id) return null;
    const events = listEventSoftres();
    const match = events.find((e) => e.eventId === id);
    if (!match) return null;
    match.status = {
        ok: Boolean(status.ok),
        filled: Number(status.filled || 0),
        expected: Number(status.expected || 0),
        missingKey: String(status.missingKey || ""),
        checkedAt: Number(status.checkedAt || Date.now()),
    };
    store.write({ events });
    return match;
}

/**
 * Point an event at a manually chosen softres.it link instead of one created
 * via the API — e.g. a list already set up directly on softres.it. Keeps any
 * existing metadata (instances/amount/edition/hardReserveCount) and only
 * overwrites the url/editUrl (+ the raidId/token parsed back out of them, so
 * "Softres posten" and future edits still resolve to the new list).
 */
function setEventSoftresLink(eventId, { url, editUrl } = {}) {
    const id = String(eventId || "").trim();
    if (!id) return null;
    // the last count stays only while the link points at the same softres.it raid (saveEventSoftres)
    const existing = { ...(getEventSoftres(id) || {}) };
    delete existing.status;
    const u = String(url || "").trim();
    const eu = String(editUrl || "").trim() || u;
    const raidMatch = u.match(/\/raid\/([a-zA-Z0-9]+)/);
    const tokenMatch = eu.match(/\/raid\/[a-zA-Z0-9]+\/([a-zA-Z0-9]+)/);
    return saveEventSoftres(id, {
        ...existing,
        raidId: raidMatch ? raidMatch[1] : existing.raidId,
        token: tokenMatch ? tokenMatch[1] : existing.token,
        url: u,
        editUrl: eu,
    });
}

/** Remove the record for an event id. Returns true if one was removed. */
function deleteEventSoftres(eventId) {
    const id = String(eventId || "").trim();
    const events = listEventSoftres();
    const next = events.filter((e) => e.eventId !== id);
    if (next.length === events.length) return false;
    store.write({ events: next });
    return true;
}

module.exports = {
    listEventSoftres, getEventSoftres, saveEventSoftres, setEventSoftresLink,
    markEventSoftresPosted, clearEventSoftresPosted, setEventSoftresStatus, deleteEventSoftres, useFile: store.useFile,
};
