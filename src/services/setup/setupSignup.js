// The orga changes a raider's signup from the setup editor (#521): status
// ("Bank" → "Dabei", "Spät", signed off), character and spec — without going to
// the signup page. One path for everything else that follows a signup:
//
//   * the signup is saved through signupService.submitSignup with `byOrga`
//     (deadline, closed signup, raider role and the waiting list do not bind
//     the orga) and `offProfile` (a spec of the character's class the raider's
//     profile lacks is taken, and a raider without a profile keeps the
//     characters they signed up with; a new name with its class — a raider who
//     offers another character — is taken too, the profile is never changed) —
//     so the signup message, the talk
//     overview and every other listener of signupStore follow as always;
//   * the event log gets one entry ("Anmeldung geändert (Orga)": who, before → after);
//   * a stored setup is saved again with the raider where they stood: a placed
//     raider keeps their place and shows the new character/spec (the role
//     follows the spec — a role that no longer fits is the checks' business,
//     never a refusal), a raider signed off leaves groups and bench (an absence
//     is in no part of the setup, not even "Angemeldet"). The save goes through
//     setupEditor.saveEventSetup, so checks, reasons, the pool and the version
//     (a changed lineup turns an approval back into a draft) follow its rules.
//     In a raid group (#811) the raider may stand in another raid than the one
//     the orga has open: that raid's setup follows as well.
//
// The orga also takes things away here (removeSignupFromSetup): one character of
// a signup with several, or the whole signup — unlike an absence nothing is left
// of it, the raider counts as "no reaction" again and may sign up anew.
const eventStore = require("../../stores/events/eventStore");
const signupStore = require("../../stores/events/signupStore");
const profiles = require("../../stores/roster/raiderProfileStore");
const signupService = require("../signups/signupService");
const { STATUS_LABELS } = require("../events/eventManage");
const setupEditor = require("./setupEditor");
const { benchAndPool } = require("./setupCore");
const { rulesForEvent, versionOfEvent } = require("../versions/mainVersion");
const { signupCharacters } = require("../../utils/setup/model");
const { SIGNUP_STATUSES } = require("../../utils/attendance");
const { str } = require("../../utils/text");
const { signupEventIdOf } = require("../../utils/raidGroup");
const { groupEvents, lineupMembers } = require("../events/raidGroup");

const fail = (status, code, error) => ({ status, code, error });

// By name: the signup keeps "Devi Res", the profile key of a Forever character is "forever~devi res" (#543).
const keyOf = (name) => profiles.nameKey(name) || str(name).toLowerCase();

/** The event's rule set; without a version the one its category plays (#541). */
function rulesOf(event) {
    return rulesForEvent(event);
}

/** The own event and the raider's signup, or a failure. */
function signupOf(eventId, userId) {
    const id = str(eventId);
    if (!eventStore.isOwnEventId(id)) return { failed: fail(409, "raidhelper", "Das Setup dieses Events liegt bei Raid-Helper.") };
    const event = eventStore.getEvent(id);
    if (!event) return { failed: fail(404, "not_found", "Event nicht gefunden.") };
    // a raid of a group (#811): the raider signed up at its first raid
    const signup = signupStore.getSignup(signupEventIdOf(event), str(userId));
    if (!signup) return { failed: fail(404, "not_signed_up", "Dieser Raider ist nicht angemeldet.") };
    return { event, signup };
}

/**
 * What the dialog offers for one raider: the signup as it stands and every
 * character to choose from — the profile's characters, then the signup's own
 * ones the profile lacks — each with every spec of its class in the event's
 * rule set, the profile's specs first and the others marked `inProfile: false`.
 * Only the profile characters of the event's game version are offered (#543).
 * @returns {{ failed?: object, view?: object }}
 */
function signupEditView(eventId, userId) {
    const { event, signup, failed } = signupOf(eventId, userId);
    if (failed) return { failed };
    const rules = rulesOf(event);
    const classes = new Map(rules.classes.map((c) => [c.id, c]));
    const specClass = new Map();
    for (const c of rules.classes) for (const s of c.specs) specClass.set(s.key, c.id);
    const profile = profiles.getProfile(signup.userId);
    const options = [];
    const seen = new Set();
    const add = (name, classId, profileSpecs, inProfile) => {
        const cls = classes.get(classId);
        const key = keyOf(name);
        if (!cls || !key || seen.has(key)) return;
        seen.add(key);
        const own = new Map((profileSpecs || []).map((s) => [s.key, s]));
        const specs = cls.specs
            .map((s) => ({ key: s.key, label: s.label, icon: s.icon || "", role: s.role, inProfile: own.has(s.key), gear: (own.get(s.key) || {}).gear || "" }))
            .sort((a, b) => Number(b.inProfile) - Number(a.inProfile));
        options.push({ character: name, key, classId: cls.id, classLabel: cls.label, classColor: cls.color || "", classIcon: cls.icon || "", inProfile, specs });
    };
    for (const c of profiles.charactersOfVersion(profile, versionOfEvent(event))) add(c.name, c.className, c.specs, true);
    for (const c of signupCharacters(signup)) add(str(c.character), specClass.get(str(c.spec)), [], false);
    return {
        view: {
            userId: signup.userId,
            status: signup.status,
            characters: signupCharacters(signup).map((c) => ({ character: str(c.character), spec: str(c.spec), status: str(c.status) })),
            statuses: SIGNUP_STATUSES.slice(),
            options,
            // "Anderer Charakter ...": every class of the rule set with its specs
            classes: rules.classes.map((c) => ({ id: c.id, label: c.label, color: c.color || "", icon: c.icon || "", specs: c.specs.map((sp) => ({ key: sp.key, label: sp.label, icon: sp.icon || "", role: sp.role })) })),
        },
    };
}

/** "Brokk · Bank → Dabei · Verstärkung → Elementar" — the log line of one change. */
function changeLine(before, after, beforeEntry, afterEntry) {
    const specText = (key) => (profiles.specInfo(key) || {}).label || key || "–";
    const parts = [afterEntry.character || beforeEntry.character || ""];
    if (before.status !== after.status) parts.push(`${STATUS_LABELS[before.status] || before.status} → ${STATUS_LABELS[after.status] || after.status}`);
    if (keyOf(beforeEntry.character) !== keyOf(afterEntry.character)) parts.push(`${beforeEntry.character} → ${afterEntry.character}`);
    if (beforeEntry.spec !== afterEntry.spec && after.status !== "absence") parts.push(`${specText(beforeEntry.spec)} → ${specText(afterEntry.spec)}`);
    if (parts.length === 1) parts.push("unverändert");
    return parts.filter(Boolean).join(" · ");
}

/**
 * The stored setup again, with the changed raider where they stood: the shown
 * character/spec follows the change (a status alone leaves an "im Setup als"
 * spec alone), an absence leaves groups and bench. Raiders who signed off or
 * whose signup is gone are left out too — the save would refuse them, and a
 * proposal ignores them the same way.
 */
function placementAfter(setup, uid, { absent, from, to, playChanged }) {
    const signups = new Map(signupStore.listSignups(setup.signupEventId || setup.eventId || "").map((s) => [s.userId, s]));
    const keep = (id) => !(absent && id === uid);
    const groups = (setup.groups || []).map((g) => ({
        index: g.index,
        slots: (g.slots || []).filter((s) => keep(str(s.userId))).map((s) => {
            const slot = { userId: str(s.userId), character: s.character || "", spec: s.spec || "", role: s.role || "", locked: s.locked === true, pos: s.pos };
            if (slot.userId === uid && playChanged && keyOf(slot.character) === keyOf(from.character)) {
                slot.character = to.character;
                slot.spec = to.spec;
                slot.role = (profiles.specInfo(to.spec) || {}).role || "";
            }
            return slot;
        }),
    }));
    // the bench keeps the character the orga chose (#293): without it everybody there would fall back to their first one
    const bench = benchAndPool(setup).bench.filter((b) => keep(str(b.userId))).map((b) => {
        const swapped = str(b.userId) === uid && playChanged && keyOf(b.character) === keyOf(from.character);
        const character = b.character && swapped ? to.character : b.character;
        return { userId: str(b.userId), ...(character ? { character } : {}), locked: b.locked === true };
    });
    return { groups, bench, signups };
}

function withoutGone(placement) {
    const present = (id) => {
        const s = placement.signups.get(id);
        return !!s && s.status !== "absence";
    };
    return {
        groups: placement.groups.map((g) => ({ ...g, slots: g.slots.filter((s) => present(s.userId)) })),
        bench: placement.bench.filter((b) => present(b.userId)),
    };
}

/**
 * Save the setups again after a raider's signup changed: the raid the orga has
 * open and, in a raid group, the one the raider stands in.
 * `change` = `{ absent, from, to, playChanged }` (placementAfter).
 * @returns {{ event: object, warning: string, live: boolean, others: { event: object, live: boolean }[] }}
 *   `live`: the posted setup changed with it (setupEditor.storeSetup) — the caller brings its message up to date
 */
function followSetups(event, uid, change, { user, now }) {
    const out = { event, warning: "", live: false, others: [] };
    const raids = groupEvents(eventStore.getEvent(event.id) || event).filter((e) => e.setup && (e.id === event.id || lineupMembers(e.setup).has(uid)));
    for (const raid of raids) {
        const placement = withoutGone(placementAfter({ ...raid.setup, eventId: raid.id, signupEventId: signupEventIdOf(raid) }, uid, change));
        const saved = setupEditor.saveEventSetup(raid.id, placement, { userId: str(user && user.id), now });
        if (saved.error) out.warning = [out.warning, `Setup${raid.id === event.id ? "" : ` von „${raid.title}“`} nicht angepasst: ${saved.error}`].filter(Boolean).join(" ");
        if (raid.id === event.id) out.live = !!saved.live;
        else if (saved.live) out.others.push({ event: eventStore.getEvent(raid.id) || raid, live: true });
    }
    out.event = eventStore.getEvent(event.id) || event;
    return out;
}

/** One entry in the event log, by the orga member. */
function logAs(eventId, action, detail, { user, byName, now }) {
    eventStore.appendEventLog(eventId, {
        action,
        by: str(user && user.id),
        byName: str(byName || (user && (user.name || user.username))),
        detail,
        at: now,
    });
}

/**
 * Change one raider's signup as the orga. Body: `{ status, character?, spec?, className?, from? }` —
 * `from` is the character the setup shows (one of the signup's, #293), the one
 * `character`/`spec` replace; the signup's other characters stay. With
 * `className` ("Anderer Charakter …") `character` may be a name neither the
 * profile nor the signup has: the class must be one of the event's rule set and
 * the spec one of that class; the profile stays as it is.
 * @returns {Promise<{ status?: number, code?: string, error?: string, event?: object, signup?: object, message?: string, warning?: string }>}
 */
async function changeSignupFromSetup(eventId, userId, body = {}, { user = null, byName = "", now = Date.now() } = {}) {
    const uid = str(userId);
    const { event, signup: before, failed } = signupOf(eventId, uid);
    if (failed) return failed;
    const status = str(body.status) || before.status;
    if (!SIGNUP_STATUSES.includes(status)) return fail(400, "status", `Unbekannter Anmeldestatus „${status}“.`);

    const entries = signupCharacters(before).map((c) => ({ character: str(c.character), spec: str(c.spec) }));
    const fromKey = keyOf(body.from || before.character);
    let at = entries.findIndex((c) => keyOf(c.character) === fromKey);
    if (at < 0) at = 0;
    const from = entries[at] || { character: before.character || "", spec: before.spec || "" };
    // a typed name without stray spaces — "  Bruno   Stahl " is "Bruno Stahl" in the signup, the log and the setup
    const typed = str(body.character).replace(/\s+/g, " ");
    const to = { character: typed || from.character, spec: str(body.spec) || from.spec };
    const className = str(body.className);
    if (className && status !== "absence") {
        // "Anderer Charakter …": a name outside the profile with a class of the event's rule set
        const cls = rulesOf(event).classes.find((c) => c.id === className);
        if (!cls) return fail(400, "class", `Die Klasse „${className}“ gibt es in diesem Raid nicht.`);
        if (!str(body.character)) return fail(400, "character", "Bitte einen Namen eingeben.");
        if (!cls.specs.some((s) => s.key === to.spec)) return fail(400, "spec", `Bitte eine Spezialisierung der Klasse ${cls.label} wählen.`);
        to.className = cls.id;
    }
    const list = entries.slice();
    list[at] = to;
    // the same character twice would count once anyway — keep the changed one where it stands
    const characters = list.filter((c, i) => i === at || keyOf(c.character) !== keyOf(to.character));

    const result = await signupService.submitSignup(signupEventIdOf(event), uid, {
        characters,
        status,
        canAlso: Array.isArray(before.canAlso) ? before.canAlso : undefined,
        comment: before.comment || "",
    }, { byOrga: true, offProfile: true, actorId: str(user && user.id), now });
    if (result.error) return fail(signupService.httpStatusFor(result.code), result.code, result.error);
    const after = result.signup;
    // a typed name is saved as written by the check (capitalised): the log and the setup show that one
    const savedAs = signupCharacters(after).find((c) => keyOf(c.character) === keyOf(to.character));
    if (savedAs) to.character = str(savedAs.character);
    delete to.className;

    logAs(event.id, "signupEdit", changeLine(before, after, from, to), { user, byName, now });
    const playChanged = keyOf(from.character) !== keyOf(to.character) || from.spec !== to.spec;
    const followed = followSetups(event, uid, { absent: after.status === "absence", from, to, playChanged }, { user, now });
    const who = after.character || to.character || uid;
    return {
        ...followed,
        signup: after,
        message: `Anmeldung von ${who} geändert.${followed.warning ? ` ${followed.warning}` : ""}`,
    };
}

/**
 * Take one character out of a raider's signup (`character` named), or the whole
 * signup (`character` undefined). The last character is refused: without one
 * there is no signup left, and that is the other question. A raider placed with
 * the removed character keeps the place and plays the first of the remaining ones;
 * without a signup they leave groups and bench of every raid of the group.
 * @returns {Promise<{ status?: number, code?: string, error?: string, event?: object, signup?: object|null, message?: string, warning?: string, live?: boolean, others?: object[] }>}
 */
async function removeSignupFromSetup(eventId, userId, { character } = {}, { user = null, byName = "", now = Date.now() } = {}) {
    const uid = str(userId);
    const { event, signup: before, failed } = signupOf(eventId, uid);
    if (failed) return failed;
    const ctx = { user, byName, now };

    if (character === undefined || character === null) {
        signupStore.removeSignup(signupEventIdOf(event), uid);
        const who = before.character || uid;
        logAs(event.id, "remove", who, ctx);
        const followed = followSetups(event, uid, { absent: true }, ctx);
        return { ...followed, signup: null, message: `Anmeldung von ${who} entfernt.${followed.warning ? ` ${followed.warning}` : ""}` };
    }

    const entries = signupCharacters(before).map((c) => ({ character: str(c.character), spec: str(c.spec), status: str(c.status) }));
    const from = entries.find((c) => keyOf(c.character) === keyOf(character));
    if (!from) return fail(404, "character", "Dieser Charakter steht nicht in der Anmeldung.");
    const rest = entries.filter((c) => c !== from);
    if (!rest.length) return fail(409, "last_character", "Das ist der einzige Charakter – entferne stattdessen die ganze Anmeldung.");

    const result = await signupService.submitSignup(signupEventIdOf(event), uid, {
        characters: rest,
        // the signup's status is its first character's
        status: before.status === "absence" ? before.status : rest[0].status || before.status,
        canAlso: Array.isArray(before.canAlso) ? before.canAlso : undefined,
        comment: before.comment || "",
    }, { byOrga: true, offProfile: true, actorId: str(user && user.id), now });
    if (result.error) return fail(signupService.httpStatusFor(result.code), result.code, result.error);
    const after = result.signup;
    logAs(event.id, "signupEdit", `${after.character} · ohne ${from.character}`, ctx);
    const followed = followSetups(event, uid, { absent: false, from, to: signupCharacters(after)[0] || rest[0], playChanged: true }, ctx);
    return { ...followed, signup: after, message: `${from.character} aus der Anmeldung entfernt.${followed.warning ? ` ${followed.warning}` : ""}` };
}

module.exports = { signupEditView, changeSignupFromSetup, removeSignupFromSetup };
