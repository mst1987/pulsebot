// The upcoming raids the loot-sync tool pulls (GET /api/ingest/events) and
// writes into EventsData.lua, from which the EventHelperSync addon creates
// guild signup events in the in-game calendar.
//
// Format "eventhelper-events" version 2. The sync tool (repo eventhelper-addon)
// and its addon read the same shape: when a field changes, the version grows on
// both sides (docs/loot-import.md, "Events für den Spielkalender").
//
// Both sources, as loadEventGroups() lists them: own events keep their id
// ("eh-…"), Raid-Helper ids get the prefix "rh-" so an id never stands for two
// raids. Only what the event channel shows anyway goes out: no signup names,
// no user ids — the leader's display name and the number of signups.
//
// Version 2 (additive): an own event may carry `invites` — the characters of the
// approved setup of the raid the key's owner leads, so the addon can invite them
// with one button. Only for a personal key whose owner leads the raid (or one
// raid of its raid group, #811); never for a server key, an old key or a
// Raid-Helper event. Character names and class tokens only, no user ids.
//
// Pure: the rows come in, the lookups that read stores or Discord (leader
// names, version, server label, public link) are passed in, so the mapping is
// tested with plain object literals.
const { signupStatus } = require("../../utils/attendance");
const { eventEndTime } = require("../../utils/time");

const FORMAT = "eventhelper-events";
const VERSION = 2;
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

/** The profile's class ids ("DK" for the Death Knight) as the game's class tokens. */
const CLASS_TOKENS = {
    Warrior: "WARRIOR", Paladin: "PALADIN", Hunter: "HUNTER", Rogue: "ROGUE", Priest: "PRIEST",
    Shaman: "SHAMAN", Mage: "MAGE", Warlock: "WARLOCK", Druid: "DRUID", DK: "DEATHKNIGHT",
};

const text = (v) => (v === null || v === undefined ? "" : String(v)).trim();

/** A setup slot's class as the game's token ("MAGE"); from the spec key ("Mage-Fire") without a class id; "" when unknown. */
function classTokenOf(slot) {
    const id = text(slot && slot.classId) || text(slot && slot.spec).split("-")[0];
    return CLASS_TOKENS[id] || "";
}

/** The raid's place in its raid group: 1 for the first raid (or none), 2, 3 … for the further ones. */
function raidIndex(raid) {
    const n = Number(raid && raid.raidGroupIndex);
    return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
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

/** The user ids the row marks as signed off (an absence or a declined signup). */
function absentUsers(ev) {
    return new Set((Array.isArray(ev && ev.signUps) ? ev.signUps : [])
        .filter((s) => s && s.userId && signupStatus(s) === "absence")
        .map((s) => String(s.userId)));
}

/**
 * The invite list of one raid row for the key's owner, or null.
 *
 * `raids` are the stored records of the row's raid group (just the event outside
 * one), each with its own leader and approved setup. The owner's raid is the one
 * they lead (the lowest place when they lead several); its approved setup's
 * groups 1 … `groupsOf(raid)` (all without the lookup) give the characters in
 * order — the bench is never part of it, a signup the row marks as absence is
 * left out. null without owner, without a raid the owner leads, without an
 * approved setup or when no character is left.
 *
 * @param {object} ev  the row (the group's first raid; its signUps are the group's)
 * @param {object[]} raids  the group's stored raids
 * @param {{ ownerId?: string, groupsOf?: (raid: object) => number }} [opts]
 * @returns {{ group: string, chars: { name: string, class: string }[] } | null}
 */
function setupInvites(ev, raids, { ownerId = "", groupsOf } = {}) {
    const owner = text(ownerId);
    const list = Array.isArray(raids) ? raids.filter(Boolean) : [];
    if (!owner || !list.length) return null;
    const raid = list
        .filter((r) => text(r.leaderId) === owner)
        .sort((a, b) => raidIndex(a) - raidIndex(b))[0];
    const approved = raid && raid.setup && raid.setup.approved;
    if (!approved || !Array.isArray(approved.groups)) return null;
    const upTo = invitedGroups(raid, groupsOf);
    const absent = absentUsers(ev);
    const seen = new Set();
    const chars = [];
    const groups = approved.groups
        .filter((g) => g && Number(g.index) >= 1 && Number(g.index) <= upTo)
        .sort((a, b) => Number(a.index) - Number(b.index));
    for (const g of groups) {
        for (const slot of Array.isArray(g.slots) ? g.slots : []) {
            const name = text(slot && slot.character);
            if (!name || absent.has(String(slot.userId)) || seen.has(name.toLowerCase())) continue;
            seen.add(name.toLowerCase());
            chars.push({ name, class: classTokenOf(slot) });
        }
    }
    if (!chars.length) return null;
    return { group: list.length > 1 ? `Raid ${raidIndex(raid)}` : "", chars };
}

/** `invites` of a row: own, not cancelled events of a personal key only; a failing lookup costs only the field. */
function invitesOfRow(ev, { ownerId, raidsOf, groupsOf }) {
    if (!text(ownerId) || typeof raidsOf !== "function" || ev.source !== "eventhelper" || isCancelled(ev)) return null;
    try {
        return setupInvites(ev, raidsOf(ev), { ownerId, groupsOf });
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
 * @param {string} [opts.ownerId]  the personal key's owner; "" (server or old key) = no `invites`
 * @param {(row: object) => object[]} [opts.raidsOf]  the stored raids of an own row's raid group
 * @param {(raid: object) => number} [opts.groupsOf]  how many setup groups are invited
 */
function eventsSyncPayload(found, { now = Date.now(), leaderNames = {}, versionOf, labelOf, urlOf, ownerId = "", raidsOf, groupsOf } = {}) {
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
            const invites = invitesOfRow(ev, { ownerId, raidsOf, groupsOf });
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
    return { format: FORMAT, version: VERSION, generatedAt: new Date(now).toISOString(), events };
}

module.exports = {
    eventsSyncPayload, setupInvites, classTokenOf, plainTitle, syncEventId, activeSignups, isCancelled, categoryOf, inWindow,
    FORMAT, VERSION, PAST_SECONDS, AHEAD_SECONDS,
};
