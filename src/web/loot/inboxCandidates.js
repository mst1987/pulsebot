// Which raid an addon upload belongs to, when the upload names its game
// version (#1002). A personal sync key works on all of its owner's servers
// (#1000), so the day alone no longer decides: two servers may raid the same
// evening. The candidates are the raids of that day on the key's servers whose
// game version and realm fit; the people who got loot (the upload's recipients)
// are then compared with each raid's signups. One raid where at least 60 % of
// them signed up, and no second one, is the match - its server's inbox gets the
// card. Where the loot dropped comes first (inboxInstances.js): a raid of another
// instance is never suggested, whoever signed up for it. Everything else waits for the orga of every candidate's server, and
// whoever assigns it first decides.
//
// An upload without a game version (an older addon) never comes here: it keeps
// the plain day match of ingest.js.

const { candidatesForDay } = require("./lootEventMatch");
const { nameKeyOf } = require("../../utils/loot/lootImport");
const { versionOfEvent } = require("../../services/versions/mainVersion");
const { settingsForVersion } = require("../../services/versions/versionSettings");
const { signupStatus } = require("../../utils/attendance");
const raiderProfiles = require("../../stores/roster/raiderProfileStore");
const eventStore = require("../../stores/events/eventStore");
const { sessionContents, eventContents, instanceFit } = require("./inboxInstances");

/** The share of recipients that must have signed up for a raid to be the clear match. */
const MATCH_SHARE = 0.6;

const str = (v) => String(v === null || v === undefined ? "" : v).trim();

/** A realm compared loosely: "Thunderstrike", "thunderstrike" and "thunder-strike" are one. */
function realmKey(value) {
    return str(value).toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** The distinct people who got loot in a session: name key -> name as uploaded. */
function recipientKeys(session) {
    const keys = new Map();
    for (const item of (session && session.items) || []) {
        const name = item.character || item.player || "";
        const key = nameKeyOf(name);
        if (key && !keys.has(key)) keys.set(key, str(name));
    }
    return keys;
}

/** An own event's stored setup (the group rows carry none), null for a Raid-Helper raid. */
function storedSetupOf(eventId) {
    const ev = eventStore.isOwnEventId(eventId) ? eventStore.getEvent(eventId) : null;
    return (ev && ev.setup) || null;
}

/**
 * The characters a setup placed or benched: the current draft and the last
 * approved snapshot, across the events of a raid group.
 */
function setupCharacters(setup) {
    const names = [];
    if (!setup || typeof setup !== "object") return names;
    const parts = [setup, setup.approved, ...(Array.isArray(setup.events) ? setup.events : [])].filter((p) => p && typeof p === "object");
    for (const part of parts) {
        for (const g of Array.isArray(part.groups) ? part.groups : []) {
            for (const slot of Array.isArray(g && g.slots) ? g.slots : []) if (slot && slot.character) names.push(slot.character);
        }
        for (const b of Array.isArray(part.bench) ? part.bench : []) if (b && b.character) names.push(b.character);
    }
    return names;
}

/**
 * The characters a raid's participants stand for, as name keys - its signups
 * and its setup ("Anmeldungen bzw. Setup"): the characters an own event's
 * signup names, else (a Raid-Helper signup carries only the account) the
 * profile characters of that account in the raid's version; plus every
 * character the setup placed or benched (the orga may have swapped one in).
 * A signed-off signup does not count.
 */
function signupKeys(event, versionId, { profileOf = raiderProfiles.getProfile, setupOf = storedSetupOf } = {}) {
    const keys = new Set();
    for (const name of setupCharacters(event && (event.setup && !Array.isArray(event.setup) ? event.setup : setupOf(event.id)))) {
        const key = nameKeyOf(name);
        if (key) keys.add(key);
    }
    for (const s of (event && event.signUps) || []) {
        if (signupStatus(s) === "absence") continue;
        const named = (Array.isArray(s.characters) ? s.characters : []).map((c) => c && c.character).filter(Boolean);
        if (s.character && !named.length) named.push(s.character);
        if (!named.length && s.userId) {
            const profile = profileOf(s.userId);
            for (const c of raiderProfiles.charactersOfVersion(profile, versionId)) named.push(c.name);
        }
        for (const name of named) {
            const key = nameKeyOf(name);
            if (key) keys.add(key);
        }
    }
    return keys;
}

/**
 * The candidates of a session among `rows` ([{ ev, g, guildId }], the raids of
 * the key's servers): same day, same game version, same realm (when both are
 * known), each with how many recipients signed up (`matchedNames`: who) and
 * whether its instance fits the loot (`fits`). Best match first.
 */
function scoreCandidates(session, rows, { gameVersion, realm, at, config, profileOf, setupOf } = {}) {
    const recipients = recipientKeys(session);
    const total = recipients.size;
    const loot = sessionContents(session, gameVersion);
    const sameDay = new Set(candidatesForDay(at, (rows || []).map((r) => r.ev)));
    const uploadRealm = realmKey(realm);
    const out = [];
    for (const row of rows || []) {
        if (!sameDay.has(row.ev)) continue;
        const versionId = versionOfEvent({ id: row.ev.id, versionId: row.ev.versionId, categoryId: row.g.categoryId }, { config });
        if (versionId !== gameVersion) continue;
        const serverRealm = realmKey(settingsForVersion(versionId, { config, guildId: row.guildId }).blizzardRealmSlug);
        if (uploadRealm && serverRealm && uploadRealm !== serverRealm) continue;
        const signed = signupKeys(row.ev, versionId, { profileOf, ...(setupOf ? { setupOf } : {}) });
        const matchedNames = [...recipients].filter(([key]) => signed.has(key)).map(([, name]) => name);
        out.push({
            eventId: row.ev.id,
            eventLabel: row.ev.title || row.ev.id,
            startTime: Number(row.ev.startTime) || 0,
            categoryId: row.g.categoryId || "",
            categoryName: row.g.categoryName || "",
            guildId: row.guildId || "",
            leaderId: str(row.ev.leaderId),
            matched: matchedNames.length,
            matchedNames,
            total,
            fits: instanceFit(loot, eventContents(row.ev.id, row.ev.title, versionId)),
        });
    }
    return sortCandidates(out);
}

const FIT_ORDER = { yes: 0, unknown: 1, no: 2 };
const fitRank = (c) => FIT_ORDER[c.fits] ?? FIT_ORDER.unknown;

/** Raids of the loot's instance first, then by participants, then by start. */
function sortCandidates(list) {
    return list.slice().sort((a, b) => (fitRank(a) - fitRank(b)) || ((b.matched || 0) - (a.matched || 0)) || (a.startTime - b.startTime));
}

/**
 * Stored candidates with today's view of the instances: cards uploaded before
 * the instance counted (or before a raid named its instances) profit too.
 */
function refitCandidates(session, candidates, versionId = "") {
    const loot = sessionContents(session, versionId);
    return sortCandidates((candidates || []).map((c) => ({ ...c, fits: instanceFit(loot, eventContents(c.eventId, c.eventLabel, versionId)) })));
}

/** The raids that may be the one: all but those of another instance. */
const possibleOf = (candidates) => (candidates || []).filter((c) => c.fits !== "no");

/** Whether a candidate holds at least 60 % of the recipients. */
function isStrong(candidate) {
    return candidate.total > 0 && candidate.matched / candidate.total >= MATCH_SHARE;
}

/**
 * The one clear raid of a scored list, else null: the only raid of the loot's
 * instance holding 60 %, else the only one of an unknown instance that does,
 * else the only raid left when its instance fits and a participant signed up.
 */
function clearCandidate(candidates) {
    const possible = possibleOf(candidates);
    const strong = possible.filter(isStrong);
    const strongFit = strong.filter((c) => c.fits === "yes");
    if (strongFit.length) return strongFit.length === 1 ? strongFit[0] : null;
    if (strong.length) return strong.length === 1 ? strong[0] : null;
    const only = possible.length === 1 ? possible[0] : null;
    return only && only.fits === "yes" && only.matched > 0 ? only : null;
}

/**
 * The raid the tab marks "Vorschlag": the best possible one with a participant,
 * "" without - and "" on a tie, where marking the first would be a coin flip.
 */
function bestCandidate(candidates) {
    const [first, second] = sortCandidates(possibleOf(candidates));
    if (!first || !first.matched) return "";
    const tie = second && fitRank(second) === fitRank(first) && second.matched === first.matched;
    return tie ? "" : first.eventId;
}

/**
 * The decision for a scored candidate list: the one clear raid, or waiting.
 * `servers` are those whose orga sees a waiting upload: every possible raid's,
 * else the key's (`keyServers`, [] for an old key = every server).
 * @returns {{ waiting: boolean, servers: string[], match: { ambiguous, suggested, candidates, best } }}
 */
function decideCandidates(candidates, keyServers) {
    const list = candidates || [];
    const clear = clearCandidate(list);
    if (clear) {
        return {
            waiting: false,
            servers: [],
            match: { ambiguous: false, suggested: clear, candidates: list, best: clear.eventId },
        };
    }
    const possible = possibleOf(list);
    const fromCandidates = [...new Set((possible.length ? possible : list).map((c) => c.guildId).filter(Boolean))];
    const servers = fromCandidates.length ? fromCandidates : (Array.isArray(keyServers) ? keyServers.slice() : []);
    return {
        waiting: true,
        servers,
        // No "suggested": a waiting card belongs to no server's raid yet. `best`
        // is the one the tab marks "Vorschlag".
        match: { ambiguous: possible.length > 1, suggested: null, candidates: list, best: bestCandidate(list) },
    };
}

module.exports = {
    MATCH_SHARE, realmKey, recipientKeys, storedSetupOf, signupKeys, setupCharacters, scoreCandidates, refitCandidates, bestCandidate, decideCandidates, isStrong,
};
