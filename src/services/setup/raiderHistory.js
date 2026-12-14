// What the raid lead asks about one raider before placing them, beside the gear:
// the last raid nights, the last loot of the character and - only for who may see
// the Vermerke in short (vermerkeAccess.js, decided by the route) - the sign-offs
// shortly before a raid. Read for one raider when the panel opens, so the page load
// of the setup editor stays as it is.
const signals = require("../../stores/roster/userSignalsStore");
const { lootOf } = require("../characters/profileRaiding");
const { serverContext } = require("../loot/lootServer");
const { versionOfEvent } = require("../versions/mainVersion");
const { str } = require("../../utils/text");

const NIGHTS_SHOWN = 6;
const LOOT_SHOWN = 3;
const SIGNOFF_KINDS = new Set(["signoff_after_setup", "late_signoff"]);

/**
 * The raids `userId` signed off from after the setup was out, or shortly before the start: one entry per
 * raid (both can hold), newest first. Not this raid itself, and nothing the orga hid (the hints' "Ausblenden").
 * @returns {{ title: string, startTime: number, afterSetup: boolean, hoursBefore: number|null }[]}
 */
function signoffsOf(guildId, userId, exceptEventId = "") {
    const person = signals.eventsFor(guildId)[str(userId)];
    const ignored = signals.ignoredFor(guildId)[str(userId)] || {};
    const raids = new Map();
    for (const e of (person && person.events) || []) {
        if (!SIGNOFF_KINDS.has(e.kind) || !e.eventId || e.eventId === str(exceptEventId) || e.at <= (Number(ignored[e.kind]) || 0)) continue;
        const raid = raids.get(e.eventId) || { title: e.title, startTime: e.startTime, afterSetup: false, hoursBefore: null };
        if (e.kind === "signoff_after_setup") raid.afterSetup = true;
        if (typeof e.hoursBefore === "number") raid.hoursBefore = e.hoursBefore;
        raids.set(e.eventId, raid);
    }
    return [...raids.values()].sort((a, b) => b.startTime - a.startTime);
}

/** The character's last loot on the raid's server and in its version. */
function lastLoot(event, character) {
    const ctx = { eventCache: new Map(), server: serverContext() };
    const { count, items } = lootOf({ name: character }, versionOfEvent(event), ctx, event.guildId);
    return {
        count,
        items: items.slice(0, LOOT_SHOWN).map((i) => ({
            itemId: i.itemId, name: i.itemName, iconUrl: i.itemIconUrl, quality: i.itemQuality, link: i.itemLink,
            awardedAt: i.awardedAt, reasonLabel: i.reasonLabel, offspec: i.offspec,
        })),
    };
}

/**
 * @param {object} event  the stored own event
 * @param {{ userId: string, character: string }} raider
 * @param {{ attendance?: object|null, loot?: boolean, signoffs?: boolean }} may  `attendance` the raider's entry of
 *   setupAttendance with its nights; loot and sign-offs only with the caller's right to them (null otherwise)
 */
function raiderHistory(event, { userId, character }, { attendance = null, loot = false, signoffs = false } = {}) {
    const nights = ((attendance && attendance.raids) || []).slice(0, NIGHTS_SHOWN)
        .map((n) => ({
            eventId: n.eventId, title: n.title, startTime: n.startTime, status: n.status, attended: !!n.attended,
            detail: n.detail || "", reason: n.reason || "",
            ...(n.override ? { override: n.override } : {}),
            ...(n.pending ? { pending: n.pending } : {}),
        }));
    return {
        nights,
        loot: loot ? lastLoot(event, character) : null,
        signoffs: signoffs ? signoffsOf(event.guildId, userId, event.id) : null,
    };
}

module.exports = { raiderHistory, signoffsOf, NIGHTS_SHOWN, LOOT_SHOWN };
