// The upcoming raids the loot-sync tool pulls (GET /api/ingest/events) and
// writes into EventsData.lua, from which the EventHelperSync addon creates
// guild signup events in the in-game calendar.
//
// Format "eventhelper-events". The sync tool (repo eventhelper-addon) and its
// addon read the same shape: when a field changes, the version grows on both
// sides (docs/loot-import.md, "Events für den Spielkalender"). The reader asks
// for its version (`?v=2`); without it the answer stays exactly version 1 — a
// published tool that knows version 1 rejects any higher one.
//
// Both sources, as loadEventGroups() lists them: own events keep their id
// ("eh-…"), Raid-Helper ids get the prefix "rh-" so an id never stands for two
// raids. Only what the event channel shows anyway goes out: no signup names,
// no user ids — the leader's display name and the number of signups.
//
// Version 2 (only on `?v=2`): an own event may carry `invites` — the characters
// of the raid's approved setup, so the addon can add them to the calendar event
// with one button. Only for a personal key whose owner leads that very raid (a
// further raid of a raid group, #811, is a row of its own); never for a server
// key, an old key or a Raid-Helper event. Character names and class tokens
// only, no user ids.
//
// Pure: the rows come in, the lookups that read stores or Discord (leader
// names, version, server label, public link) are passed in, so the mapping is
// tested with plain object literals.
const { signupStatus } = require("../../utils/attendance");
const { eventEndTime } = require("../../utils/time");
const { inRaidGroup, raidIndexOf } = require("../../utils/raidGroup");
const { classFileOf } = require("../../services/guildbank/handouts");

const FORMAT = "eventhelper-events";
/** The version a reader gets without asking for more. */
const VERSION = 1;
/** The version with `invites`, sent only to a reader asking for it (`?v=2`). */
const INVITES_VERSION = 2;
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

const text = (v) => (v === null || v === undefined ? "" : String(v)).trim();

/** A setup slot's class as the game's token ("MAGE"); from the spec key ("Mage-Fire") without a class id; "" when unknown. */
function classTokenOf(slot) {
    return classFileOf(text(slot && slot.classId) || text(slot && slot.spec).split("-")[0]);
}

/** How many setup groups are invited: `groupsOf(raid)`, every group without the lookup or when it fails. */
function invitedGroups(raid, groupsOf) {
    if (typeof groupsOf !== "function") return Infinity;
    try {
        return Number(groupsOf(raid)) || Infinity;
    } catch {
        return Infinity;
    }
}

/** The user ids that still count as signed up at the row (an absence or a declined signup does not). */
function signedUpUsers(ev) {
    return new Set((Array.isArray(ev && ev.signUps) ? ev.signUps : [])
        .filter((s) => s && s.userId && signupStatus(s) !== "absence")
        .map((s) => String(s.userId)));
}

/**
 * The invite list of one raid row for the key's owner, or null.
 *
 * `raid` is the stored record of the row itself (a further raid of a raid
 * group, #811, is a row of its own with its own leader and setup). Only when
 * the owner leads that raid and it is not cancelled: its approved setup's
 * groups 1 … `groupsOf(raid)` (all without the lookup) give the characters in
 * order. Left out: the bench, a slot whose raider has no active signup at the
 * row (signed off or gone), and the owner's own characters — the in-game
 * calendar event already has its creator. null without owner, without an
 * approved setup or when no character is left.
 *
 * @param {object} ev  the row; its signUps are the raid group's
 * @param {object|null} raid  the row's stored raid
 * @param {{ ownerId?: string, groupsOf?: (raid: object) => number }} [opts]
 * @returns {{ group: string, chars: { name: string, class: string }[] } | null}
 */
function setupInvites(ev, raid, { ownerId = "", groupsOf } = {}) {
    const owner = text(ownerId);
    if (!owner || !raid || text(raid.leaderId) !== owner || raid.status === "cancelled") return null;
    const approved = raid.setup && raid.setup.approved;
    if (!approved || !Array.isArray(approved.groups)) return null;
    const upTo = invitedGroups(raid, groupsOf);
    const signedUp = signedUpUsers(ev);
    const seen = new Set();
    const chars = [];
    const groups = approved.groups
        .filter((g) => g && Number(g.index) >= 1 && Number(g.index) <= upTo)
        .sort((a, b) => Number(a.index) - Number(b.index));
    for (const g of groups) {
        for (const slot of Array.isArray(g.slots) ? g.slots : []) {
            const name = text(slot && slot.character);
            const userId = text(slot && slot.userId);
            if (!name || userId === owner || !signedUp.has(userId) || seen.has(name.toLowerCase())) continue;
            seen.add(name.toLowerCase());
            chars.push({ name, class: classTokenOf(slot) });
        }
    }
    if (!chars.length) return null;
    return { group: inRaidGroup(raid) ? `Raid ${raidIndexOf(raid)}` : "", chars };
}

/** `invites` of a row: own, not cancelled events of a personal key only; a failing lookup costs only the field. */
function invitesOfRow(ev, { ownerId, raidOf, groupsOf }) {
    if (!text(ownerId) || typeof raidOf !== "function" || ev.source !== "eventhelper" || isCancelled(ev)) return null;
    if (text(ev.leaderId) !== text(ownerId)) return null;
    try {
        return setupInvites(ev, raidOf(ev), { ownerId, groupsOf });
    } catch {
        return null;
    }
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
 * @param {number} [opts.version]  the version the reader asked for (`?v=`); below 2 the answer is version 1
 * @param {string} [opts.ownerId]  the personal key's owner; "" (server or old key) = no `invites`
 * @param {(row: object) => object|null} [opts.raidOf]  the stored raid of an own row
 * @param {(raid: object) => number} [opts.groupsOf]  how many setup groups are invited
 */
function eventsSyncPayload(found, { now = Date.now(), leaderNames = {}, versionOf, labelOf, urlOf, version = VERSION, ownerId = "", raidOf, groupsOf } = {}) {
    const nowSeconds = Math.floor(now / 1000);
    const withInvites = Number(version) >= INVITES_VERSION;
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
            const invites = withInvites ? invitesOfRow(ev, { ownerId, raidOf, groupsOf }) : null;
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
                ...(invites ? { invites } : {}),
            };
        })
        .sort((a, b) => a.startTime - b.startTime || a.id.localeCompare(b.id));
    return { format: FORMAT, version: withInvites ? INVITES_VERSION : VERSION, generatedAt: new Date(now).toISOString(), events };
}

module.exports = {
    eventsSyncPayload, setupInvites, classTokenOf, plainTitle, syncEventId, activeSignups, isCancelled, categoryOf, inWindow,
    FORMAT, VERSION, INVITES_VERSION, PAST_SECONDS, AHEAD_SECONDS,
};
