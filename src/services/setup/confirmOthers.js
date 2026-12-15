// A raider who confirms their place in a raid is often still signed up for other
// raids of the same kind: the same category has several raids in one raid ID and
// everybody signs up for all of them. Right after the confirmation the bot asks
// whether to sign off there (setupConfirmBot.js) - this is the part without Discord:
// which raids those are, and the sign-off itself.
//
// What counts as "the same kind": an own event of the same category on the same
// server whose start falls in the same raid ID, with an instance in common that
// the raid ID locks (resetDaysOf 7 - a Zul'Aman with its three days can be played
// again, Onyxia beside Hyjal too). A raid without any instance counts by its category.
// The raider's signup there is any but "absence", with whichever character; a raid
// they confirmed as well is left alone, and so is one that started or was cancelled.
//
// The other raids of the raid's own group (#811) share its one signup, so they are never listed,
// and neither is a raid that continues the confirmed one or that it continues
// (event.continuationOf, raidIdContinuation.js): it plays the same raid ID on purpose.
// Per raid: the confirmed raid itself, on the other side the raids of that group the
// raider stands in - another raid of a group is not linked by its sibling's continuation.
//
// Per character, not per person: only one character may not play the same ID twice.
// The characters of the confirmation are the raider's places in the approved setups
// of the raid (and of its group's further raids); a place without a name is the
// first character of the version. Another raid is listed when the raider stands
// there with one of those characters - or stands nowhere there and every character
// of the signup is one of them. With another character in that setup, or a free one
// in the signup, the raider can still play it, so it is not listed.
const eventStore = require("../../stores/events/eventStore");
const signupStore = require("../../stores/events/signupStore");
const profiles = require("../../stores/roster/raiderProfileStore");
const { resetDaysOf } = require("../../config/gameVersions");
const { allowedStatuses, submitSignup } = require("../signups/signupService");
const { groupEvents } = require("../events/raidGroup");
const { signupEventIdOf } = require("../../utils/raidGroup");
const { raidIdOf, DAY_MS } = require("../../utils/time/raidId");
const { approvedSetupOf, confirmationsFor } = require("./setupCore");
const { linkedByContinuation } = require("./raidIdContinuation");
const { versionOfEvent } = require("../versions/mainVersion");
const { characterKeyOf } = require("../../utils/loot/lootImport");

const str = (v) => (v === undefined || v === null ? "" : String(v).trim());
const instancesOf = (event) => (Array.isArray(event && event.instanceIds) ? event.instanceIds : []).map(str).filter(Boolean);

/** Whether the raid ID allows only one of the two raids (see the head comment). */
function sameKind(a, b) {
    const mine = instancesOf(a);
    const theirs = instancesOf(b);
    if (!mine.length || !theirs.length) return true;
    return mine.some((i) => theirs.includes(i) && resetDaysOf(i) === 7);
}

/**
 * A reader "reference -> character key" for one raider in one raid: a profile key or a
 * name becomes the key of the character's name; "" (no name) the first character of
 * the raid's version.
 */
function keyReader(event, profile) {
    const versionId = versionOfEvent(event) || "";
    return (ref) => {
        const raw = str(ref);
        if (!raw) {
            const first = profile && profiles.firstCharacter(profile, versionId);
            return first ? characterKeyOf(first.name) : "";
        }
        const found = profile ? (profiles.findCharacter(profile, raw, versionId) || profiles.findCharacter(profile, raw)) : null;
        return characterKeyOf((found && found.name) || raw);
    };
}

/**
 * Where the raider stands in the approved setups of a raid (and of its group's further
 * raids), with the keys of the characters placed there.
 */
function standingIn(event, userId, profile) {
    let placed = false;
    let confirmed = false;
    const keys = new Set();
    for (const raid of groupEvents(event)) {
        const approved = approvedSetupOf(raid);
        if (!approved) continue;
        const keyOf = keyReader(raid, profile);
        for (const g of approved.groups || []) {
            for (const s of (g && g.slots) || []) {
                if (!s || str(s.userId) !== userId) continue;
                placed = true;
                const key = keyOf(s.character);
                if (key) keys.add(key);
            }
        }
        if (confirmationsFor(raid, approved)[userId] === "confirmed") confirmed = true;
    }
    return { placed, confirmed, keys };
}

/** The keys of the characters a signup names (none named: the first of the version). */
function signupKeys(event, signup, profile) {
    const keyOf = keyReader(event, profile);
    const refs = ((signup && signup.characters) || []).map((c) => str(c && c.character)).filter(Boolean);
    const all = refs.length ? refs : [str(signup && signup.character)];
    return [...new Set(all.map(keyOf).filter(Boolean))];
}

/** The names of the characters of a signup as the profile spells them. */
function characterNames(signup, profile) {
    const keys = (signup.characters || []).map((c) => str(c.character));
    const all = keys.length ? keys : [str(signup.character)];
    return [...new Set(all.filter(Boolean).map((key) => (profiles.findCharacter(profile, key) || {}).name || key))];
}

/**
 * The raids of `event`'s group the raider stands in (approved setup) - the whole group when
 * nowhere: a continuation links single raids, not a group (B2 of a group is not linked by B1).
 */
function raidsOf(event, userId) {
    const group = groupEvents(event);
    const placed = group.filter((raid) => {
        const approved = approvedSetupOf(raid);
        return !!approved && (approved.groups || []).some((g) => ((g && g.slots) || []).some((s) => s && str(s.userId) === userId));
    });
    return placed.length ? placed : group;
}

/** Whether the raider's answer for this raid still is "confirmed". */
function hasConfirmed(event, userId) {
    return confirmationsFor(event, approvedSetupOf(event))[str(userId)] === "confirmed";
}

/**
 * The raids of the same kind and raid ID the raider is still signed up for, by start.
 * @returns {{ id: string, title: string, startTime: number, characters: string[], placed: boolean }[]}
 */
function otherSignups(event, userId, { now = Date.now() } = {}) {
    const uid = str(userId);
    const categoryId = str(event && event.categoryId);
    const start = (Number(event && event.startTime) || 0) * 1000;
    if (!uid || !categoryId || !start) return [];
    const mine = signupStore.signupsOfUser(uid);
    const own = signupEventIdOf(event);
    const raidId = raidIdOf(start);
    const where = (e) => str(e.id) !== own
        && str(e.categoryId) === categoryId
        && !!mine[e.id] && mine[e.id].status !== "absence"
        && raidIdOf((Number(e.startTime) || 0) * 1000) === raidId
        && sameKind(event, e);
    // a day of margin either side of the week, raidIdOf decides exactly
    const list = eventStore.listEvents(str(event.guildId), {
        sinceSeconds: Math.floor((raidId - DAY_MS) / 1000), untilSeconds: Math.floor((raidId + 8 * DAY_MS) / 1000), where,
    });
    const profile = profiles.getProfile(uid);
    // the characters of this confirmation; without a place (an old answer) those of the signup
    let myKeys = standingIn(event, uid, profile).keys;
    if (!myKeys.size) myKeys = new Set(signupKeys(event, signupStore.getSignup(own, uid), profile));
    const sameCharacter = ({ e, placed, keys }) => {
        if (!myKeys.size) return true;
        if (placed) return [...keys].some((k) => myKeys.has(k));
        const theirs = signupKeys(e, mine[e.id], profile);
        return theirs.length > 0 && theirs.every((k) => myKeys.has(k));
    };
    return list
        .filter((e) => allowedStatuses(e, { now }).includes("absence"))
        .filter((e) => !linkedByContinuation([event], raidsOf(e, uid)))
        .map((e) => ({ e, ...standingIn(e, uid, profile) }))
        .filter((r) => !r.confirmed && sameCharacter(r))
        .sort((a, b) => a.e.startTime - b.e.startTime)
        .map(({ e, placed }) => ({
            id: e.id, title: str(e.title), startTime: Number(e.startTime) || 0, characters: characterNames(mine[e.id], profile), placed,
        }));
}

/**
 * Signs the raider off from the raids in `ids`, as "Abmelden" under the event message
 * does: the characters stay on record, `comment` is the reason (undefined = the stored
 * comment stays). Only raids otherSignups still lists are touched, so an old message
 * cannot sign anybody off from something else.
 * @returns {Promise<{ id: string, title: string, startTime: number, error?: string }[]>}
 */
async function signOffOthers(event, userId, ids, { comment, now = Date.now() } = {}) {
    const uid = str(userId);
    const wanted = new Set((ids || []).map(str));
    const results = [];
    for (const raid of otherSignups(event, uid, { now }).filter((r) => wanted.has(r.id))) {
        const mine = signupStore.getSignup(raid.id, uid) || {};
        const saved = await submitSignup(raid.id, uid, {
            characters: (mine.characters || []).map((c) => ({ character: c.character, spec: c.spec })),
            character: mine.character || "",
            status: "absence",
            canAlso: mine.canAlso || [],
            comment: comment === undefined ? mine.comment || "" : comment,
        }, { now, roleCheck: false, playsElsewhere: true });
        results.push({ id: raid.id, title: raid.title, startTime: raid.startTime, ...(saved.error ? { error: saved.error } : {}) });
    }
    return results;
}

module.exports = { otherSignups, signOffOthers, hasConfirmed };
