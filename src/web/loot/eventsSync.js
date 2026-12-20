// The upcoming raids the loot-sync tool pulls (GET /api/ingest/events) and
// writes into EventsData.lua, from which the EventHelperSync addon creates
// guild signup events in the in-game calendar.
//
// Format "eventhelper-events" version 1. The sync tool (repo eventhelper-addon)
// and its addon read the same shape: when a field changes, the version grows on
// both sides (docs/loot-import.md, "Events für den Spielkalender").
//
// Both sources, as loadEventGroups() lists them: own events keep their id
// ("eh-…"), Raid-Helper ids get the prefix "rh-" so an id never stands for two
// raids. Only what the event channel shows anyway goes out: no signup names,
// no user ids — the leader's display name and the number of signups.
//
// Pure: the rows come in, the lookups that read stores or Discord (leader
// names, version, server label, public link) are passed in, so the mapping is
// tested with plain object literals.
const { signupStatus } = require("../../utils/attendance");
const { eventEndTime } = require("../../utils/time");

const FORMAT = "eventhelper-events";
const VERSION = 1;
/** The window: raids that started up to 6 h ago (still running) … */
const PAST_SECONDS = 6 * 3600;
/** … up to 28 days ahead. */
const AHEAD_SECONDS = 28 * 86400;
const RH_PREFIX = "rh-";

/**
 * A title as plain text: Discord markup (custom emojis, mentions, timestamps,
 * bold/italic/strike/code/spoiler marks, escapes) and emojis taken out, spaces
 * collapsed. "Raid" when nothing is left.
 */
function plainTitle(value) {
    const text = String(value === null || value === undefined ? "" : value)
        .replace(/<a?:\w+:\d+>/g, "")
        .replace(/<(?:@[!&]?|#)\d+>/g, "")
        .replace(/<t:\d+(?::\w)?>/g, "")
        .replace(/\p{Extended_Pictographic}|\p{Regional_Indicator}|\u{FE0F}|\u{200D}|\u{20E3}/gu, "")
        .replace(/\*\*|__|~~|\|\||[*`\\]/g, "")
        .replace(/\s+/g, " ")
        .trim();
    return text || "Raid";
}

/** The id the calendar marks the raid with: own ids as they are, Raid-Helper ids with "rh-". */
function syncEventId(row) {
    const id = String((row && row.id) || "");
    return row && row.source === "eventhelper" ? id : `${RH_PREFIX}${id}`;
}

/** Signups that still count: everything but an absence (a declined signup is read as one). */
function activeSignups(signUps) {
    if (!Array.isArray(signUps)) return null;
    return signUps.filter((s) => s && signupStatus(s) !== "absence").length;
}

/** Whether a source says the raid is cancelled — only own events can be (#288). */
function isCancelled(row) {
    return !!row && row.source === "eventhelper" && row.status === "cancelled";
}

/** The raid's Discord category name, "" for a raid without one ("Ohne Kategorie" is the list's stand-in). */
function categoryOf(row, group) {
    const id = String((row && row.categoryId) || (group && group.categoryId) || "");
    if (!id) return "";
    return String((row && row.categoryName) || (group && group.categoryName) || "");
}

/** Whether a start time (unix s) falls inside the window around `nowSeconds`. */
function inWindow(startTime, nowSeconds) {
    const start = Number(startTime) || 0;
    return start > 0 && start >= nowSeconds - PAST_SECONDS && start <= nowSeconds + AHEAD_SECONDS;
}

/**
 * The answer of GET /api/ingest/events.
 *
 * @param {{ ev: object, g: object, guildId: string }[]} found  eventsOfServers()' rows
 * @param {object} opts
 * @param {number} [opts.now]  ms
 * @param {Object<string, string>} [opts.leaderNames]  "guildId:userId" -> display name
 * @param {(row: object, guildId: string) => string} [opts.versionOf]  the raid's game version id
 * @param {(guildId: string) => string} [opts.labelOf]  the server label
 * @param {(row: object) => string} [opts.urlOf]  the public page of the raid
 */
function eventsSyncPayload(found, { now = Date.now(), leaderNames = {}, versionOf, labelOf, urlOf } = {}) {
    const nowSeconds = Math.floor(now / 1000);
    const call = (fn, ...args) => {
        if (typeof fn !== "function") return "";
        try {
            return String(fn(...args) || "");
        } catch {
            return "";
        }
    };
    const events = (Array.isArray(found) ? found : [])
        .filter((f) => f && f.ev && f.ev.id && inWindow(f.ev.startTime, nowSeconds))
        .map(({ ev, g, guildId }) => {
            const end = ev.source === "eventhelper" ? eventEndTime(ev) : 0;
            return {
                id: syncEventId(ev),
                title: plainTitle(ev.title),
                startTime: Number(ev.startTime),
                endTime: end || null,
                leader: (ev.leaderId && leaderNames[`${guildId}:${ev.leaderId}`]) || "",
                signups: activeSignups(ev.signUps),
                cancelled: isCancelled(ev),
                category: categoryOf(ev, g),
                server: call(labelOf, guildId),
                gameVersion: call(versionOf, ev, guildId),
                url: ev.source === "eventhelper" ? call(urlOf, ev) : "",
            };
        })
        .sort((a, b) => a.startTime - b.startTime || a.id.localeCompare(b.id));
    return { format: FORMAT, version: VERSION, generatedAt: new Date(now).toISOString(), events };
}

module.exports = {
    eventsSyncPayload, plainTitle, syncEventId, activeSignups, isCancelled, categoryOf, inWindow,
    FORMAT, VERSION, PAST_SECONDS, AHEAD_SECONDS,
};
