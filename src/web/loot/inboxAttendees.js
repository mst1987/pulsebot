// Who took part in a candidate raid of the Addon-Inbox, for the list the orga
// opens while assigning an upload. Read on every view and never stored with the
// card, so a card that already waits has it too, and a log that arrives later counts.
//
// The best source a raid has wins, and the answer names it (`source`):
//   "log"    - the evaluated logs assigned to the raid: who really was there
//   "setup"  - an own event's setup (the approved one first): who was placed
//   "signup" - the signups, without absences
// `reserve` marks who is on the list without a place: benched, tentative, or
// signed up but not placed by the setup.
const { nameKeyOf } = require("../../utils/loot/lootImport");
const { signupStatus } = require("../../utils/attendance");
const { specProfile, characterProfile, CLASS_COLORS } = require("../../utils/setup/setupView");
const { specNameFor } = require("../../services/events/eventSources");
const { loggedRaiders } = require("../../services/characters/rosterAttendance");
const { characterMap } = require("../../stores/roster/characterStore");
const raiderProfiles = require("../../stores/roster/raiderProfileStore");
const { recipientKeys, storedSetupOf } = require("./inboxCandidates");
const { eventsOfServers } = require("./inboxRaids");

/** How long the inbox waits for the raids of a slow Raid-Helper; the cards then come without their lists. */
const ATTENDEES_WAIT_MS = 2500;

const list = (v) => (Array.isArray(v) ? v : []);

/** "druid" -> "Druid", "" for anything that is no class. */
function classNameOf(value) {
    const raw = String(value || "").trim().toLowerCase();
    const name = raw ? raw[0].toUpperCase() + raw.slice(1) : "";
    return CLASS_COLORS[name] ? name : "";
}

/** The placed and benched slots of a setup (the approved lineup, else the draft); null when nobody is placed. */
function lineupOf(setup) {
    if (!setup || typeof setup !== "object") return null;
    for (const lineup of [setup.approved, setup]) {
        if (!lineup) continue;
        const parts = [lineup, ...list(lineup.events)].filter(Boolean);
        const placed = parts.flatMap((p) => list(p.groups)).flatMap((g) => list(g && g.slots)).filter((s) => s && s.character);
        if (placed.length) return { placed, bench: parts.flatMap((p) => list(p.bench)).filter((s) => s && s.character) };
    }
    return null;
}

/**
 * The characters a signup may stand for, in the raider's order: [{ name, spec, className }].
 * A Raid-Helper signup names none, so the account's profile characters of the version count.
 */
function charactersOf(signup, versionId) {
    const named = list(signup.characters).filter((c) => c && c.character)
        .map((c) => ({ name: c.character, spec: specNameFor(c.spec), className: "" }));
    if (named.length) return named;
    if (signup.character) return [{ name: signup.character, spec: signup.specName || "", className: signup.className || "" }];
    const profile = signup.userId ? raiderProfiles.getProfile(signup.userId) : null;
    return raiderProfiles.charactersOfVersion(profile, versionId).map((c) => ({ name: c.name, spec: "", className: c.className || "" }));
}

/** Everybody on the raid's list from its setup and signups: { source, entries, unnamed }. */
function plannedRaiders(ev, versionId, recipients) {
    const entries = new Map();
    const add = (c, reserve) => {
        const key = nameKeyOf(c.name);
        if (key && !entries.has(key)) entries.set(key, { ...c, key, reserve });
    };
    const lineup = lineupOf(ev.setup && !Array.isArray(ev.setup) ? ev.setup : storedSetupOf(ev.id));
    const seated = new Set();
    for (const [slots, reserve] of lineup ? [[lineup.placed, false], [lineup.bench, true]] : []) {
        for (const s of slots) {
            add({ name: s.character, spec: specNameFor(s.spec), className: "" }, reserve);
            if (s.userId) seated.add(String(s.userId));
        }
    }
    let unnamed = 0;
    for (const s of list(ev.signUps)) {
        if (!s) continue;
        const status = signupStatus(s);
        if (status === "absence" || (s.userId && seated.has(String(s.userId)))) continue;
        const characters = charactersOf(s, versionId);
        // One person is listed once: as the character that got loot, else as their first choice.
        const pick = characters.find((c) => recipients.has(nameKeyOf(c.name))) || characters[0];
        if (pick) add(pick, !!lineup || status === "bench" || status === "tentative");
        else unnamed += 1;
    }
    return { source: lineup ? "setup" : "signup", entries: [...entries.values()], unnamed };
}

/** Character key -> the class colour and spec icon the upload's own loot rows show (withUploadClassLook). */
function uploadLooks(session) {
    const looks = new Map();
    for (const item of list(session && session.items)) {
        const key = nameKeyOf(item.character || item.player || "");
        if (key && item.classColor && !looks.has(key)) looks.set(key, { classColor: item.classColor, iconUrl: item.specIconUrl || "" });
    }
    return looks;
}

/**
 * Colour and spec icon: the spec played in this raid, else what the character store knows,
 * else the class alone, else what the upload's loot rows show.
 */
function lookOf(entry, known, looks) {
    const stored = known[entry.key] || {};
    const look = (entry.spec && specProfile(entry.spec))
        || characterProfile(stored.className, stored.spec)
        || characterProfile(classNameOf(entry.className), "")
        || looks.get(entry.key);
    return { classColor: (look && look.classColor) || "", specIconUrl: (look && look.iconUrl) || "" };
}

/**
 * The participants of one raid as the inbox shows them, null when nothing is known.
 * @param {object} ev  the raid's row (eventsOfServers)
 * @param {Map<string, string>} recipients  recipientKeys() of the upload
 * @returns {null | { source: string, people: { name, classColor, specIconUrl, loot, reserve }[], missing: { name, classColor, specIconUrl }[], unnamed: number }}
 *   `loot`: got loot in this upload. `missing`: got loot but is not on the raid's list.
 *   `unnamed`: signups of accounts without a known character.
 */
function attendeesOf(ev, recipients, { versionId = "", known = characterMap(), looks = new Map() } = {}) {
    const logged = loggedRaiders(ev.id);
    const { source, entries, unnamed } = logged.length
        ? { source: "log", unnamed: 0, entries: logged.map((r) => ({ ...r, key: nameKeyOf(r.name), spec: "", reserve: false })) }
        : plannedRaiders(ev, versionId, recipients);
    if (!entries.length && !unnamed) return null;
    const people = entries
        .map((e) => ({ name: e.name, ...lookOf(e, known, looks), loot: recipients.has(e.key), reserve: e.reserve }))
        .sort((a, b) => a.name.localeCompare(b.name, "de"));
    const there = new Set(entries.map((e) => e.key));
    const missing = [...recipients].filter(([key]) => !there.has(key))
        .map(([key, name]) => ({ name, ...lookOf({ key, spec: "", className: "" }, known, looks) }));
    return { source, people, missing, unnamed };
}

/** `promise`, or `fallback` after `ms`. */
async function within(promise, ms, fallback) {
    let timer = null;
    const late = new Promise((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
        if (timer.unref) timer.unref();
    });
    try {
        return await Promise.race([promise, late]);
    } finally {
        clearTimeout(timer);
    }
}

/**
 * The raids of these servers by event id, for withAttendees(). Only servers whose raids the viewer
 * may assign belong in `guildIds`: a signup list never crosses to another server's orga.
 */
async function raidsById(guildIds) {
    const load = eventsOfServers([...new Set(guildIds.filter(Boolean))]).catch((e) => {
        console.error("inbox: raids for the participants failed:", (e && e.message) || e);
        return [];
    });
    const rows = await within(load, ATTENDEES_WAIT_MS, []);
    return new Map(rows.map(({ ev }) => [String(ev.id), ev]));
}

/** The candidates of `session`, each raid found in `raids` with its `attendees`. */
function withAttendees(session, candidates, raids, { versionId = "", known } = {}) {
    if (!raids.size) return candidates;
    const recipients = recipientKeys(session);
    const looks = uploadLooks(session);
    return candidates.map((c) => {
        const ev = raids.get(String(c.eventId));
        const attendees = ev ? attendeesOf(ev, recipients, { versionId, known, looks }) : null;
        return attendees ? { ...c, attendees } : c;
    });
}

module.exports = { ATTENDEES_WAIT_MS, attendeesOf, raidsById, withAttendees };
