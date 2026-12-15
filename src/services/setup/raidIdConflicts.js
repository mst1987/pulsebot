// One instance per raid ID: a character that stands in a group of another raid
// of the same instance in the same raid ID (lockout week) is saved there — the
// setup editor marks it and the proposal leaves it in the pool. A hint only:
// the orga can still drag it in.
//
// What counts: a slot in a group (not the bench, not the pool) of another event
// whose instanceIds overlap and whose start falls in the same raid ID — past or
// upcoming, any server of the Verbund, the other raids of a raid group too.
// Cancelled events do not count, deleted ones are gone from the store.
// Only weekly instances: one whose lockout resets on another rhythm (Classic
// Era ZG/AQ20 3 days, Onyxia 5, TBC's Zul'Aman 3 - gameVersions.resetDaysOf)
// has no raid ID to check, so it neither gets a hint nor counts for one.
// Another server counts only when it plays on the same realm: region and realm
// of the raid's version (settingsForVersion with that server's overrides) must
// match - a guild on another realm has its own lockouts. A version without
// realms (Forever, gameVersions.hasRealms) compares the region only.
//
// Logs and loot count too, without any setup entry (raidIdHistory.js): a
// character in a report or with loot of the instance this raid ID is saved
// there ("laut Log" / "laut Loot"). A setup entry wins over them. Their names are
// what the game wrote - a Forever character often only by its first name
// ("Devi" for "Devi Res"): such a name counts only when exactly one character of
// the raid's signups has that first name, never on a guess.
//
// Per character (characterKeyOf), never per person. A raid of another server
// only says "another raid of this ID" — no title, no id, no person (Daten je
// Server): the payload never carries a foreign event's id or name.
//
// A continuation (raidIdContinuation.js) shares the lockout: when raid B goes on in
// raid A's ID, A's characters (its setup groups, and the logs/loot "from A" -
// recordFrom; one without an event id only when no other raid fits it, ownerOf) are no conflict in B but its "home" - `raidIdHome` { title, startTime,
// raidNo }, and the proposal prefers them. The same for the raids A continues itself, and the
// other way round: B's characters are no conflict in A either (no home there - A
// plays first). Only third raids still mark `raidIdTaken`. B counts as linked even
// without a setup of its own (only a log recorded for it): weekPass reads the raids
// with a continuation along with the ones with a setup, in the same store pass.
//
// Cheap: listEvents filters the frozen cached index by start time, instance,
// status and raid ID before it clones - only the matching raids of that week
// are copied. takenKeysFor asks once per raid ID, not once per raid.
const eventStore = require("../../stores/events/eventStore");
const { raidIdOf, DAY_MS } = require("../../utils/time/raidId");
const { characterKeyOf } = require("../../utils/loot/lootImport");
const { inRaidGroup, raidIndexOf } = require("../../utils/raidGroup");
const profileStore = require("../../stores/roster/raiderProfileStore");
const { versionOfEvent } = require("../versions/mainVersion");
const { settingsForVersion } = require("../versions/versionSettings");
const { resetDaysOf, instanceById, hasRealms } = require("../../config/gameVersions");
const signupStore = require("../../stores/events/signupStore");
const { signupEventIdOf } = require("../../utils/raidGroup");
const { historyOfRaidId } = require("./raidIdHistory");
const { continuationChain } = require("./raidIdContinuation");

const str = (v) => (v === undefined || v === null ? "" : String(v).trim());

/** The event's weekly instances - the ones a raid ID locks (resetDaysOf 7). */
function instancesOf(event) {
    return new Set((Array.isArray(event && event.instanceIds) ? event.instanceIds : []).map(str).filter((i) => i && resetDaysOf(i) === 7));
}

/** The raid ID of an event (its start in seconds), null without a start. */
function raidIdOfEvent(event) {
    const start = Number(event && event.startTime);
    return Number.isFinite(start) && start > 0 ? raidIdOf(start * 1000) : null;
}

const overlaps = (a, b) => [...a].some((i) => b.has(i));
const HOUR = 3600;

/**
 * Whether a log or loot record (raidIdHistory.js) is "from" `raid`: recorded for its event id,
 * or - recorded without one - on the same server, of one of its instances, started from an
 * hour before the raid to eight hours after its start.
 */
function recordFrom(rec, raid) {
    if (!rec || !raid) return false;
    if (str(rec.eventId)) return str(rec.eventId) === str(raid.id);
    if (!str(raid.guildId) || str(rec.guildId) !== str(raid.guildId)) return false;
    if (!overlaps(rec.contentIds || [], instancesOf(raid))) return false;
    const start = Number(raid.startTime) || 0;
    const at = Number(rec.startTime) || 0;
    return start > 0 && at >= start - HOUR && at <= start + 8 * HOUR;
}

/**
 * The records without an event id (logs a match left open, raidIdHistory.js) of one of `instances`.
 * A log stays without one exactly when several raids fit it (logEventMatch.js: a raid group's raids
 * at the same start, parallel raids) - so it only belongs to a raid when no other raid fits it.
 */
function looseRecords(records, instances) {
    return (records || []).filter((rec) => rec && !str(rec.eventId) && overlaps(rec.contentIds || [], instances));
}

/** Whether `raw` (a stored raid) fits one of the loose records - a rival owner (recordFrom). */
const fitsLoose = (raw, loose) => !!loose.length && raw.status !== "cancelled" && loose.some((rec) => recordFrom(rec, raw));

/**
 * The raid of `linked` a record comes from (recordFrom) - for a record without an event id only
 * when no raid outside `linked` and other than `selfId` fits it as well (`rivals`: the stored,
 * not cancelled raids that fit a loose record, fitsLoose). Otherwise null: it stays a raid of its own.
 */
function ownerOf(rec, linked, rivals, selfId = "") {
    const raid = linked.find((e) => recordFrom(rec, e));
    if (!raid || str(rec.eventId)) return raid || null;
    const mine = new Set([str(selfId), ...linked.map((e) => str(e.id))]);
    return (rivals || []).some((o) => o && !mine.has(str(o.id)) && o.status !== "cancelled" && recordFrom(rec, o)) ? null : raid;
}

/**
 * The stored raids (every server, not cancelled) that fit one of the `loose` records - one store
 * pass, only when there is one; the window of a record is its start -8 h to +1 h (recordFrom).
 */
function rivalsOf(loose) {
    const times = loose.map((rec) => Number(rec.startTime) || 0).filter((t) => t > 0);
    if (!times.length) return [];
    const where = (raw) => fitsLoose(raw, loose);
    const opts = { sinceSeconds: Math.min(...times) - 8 * HOUR, untilSeconds: Math.max(...times) + HOUR, siblings: true, where };
    return (eventStore.listEvents("", opts) || []).filter((e) => e && where(e));
}

/**
 * One store pass over raid ID `id`'s raids with an instance in `instances` (not cancelled),
 * filtered on the stored record, so only these are cloned:
 * - `placed`: the ones with a group setup, not in `exclude`
 * - `continuers`: the ones with a stored continuation - with or without a setup, for linkedOf
 * - `rivals`: the ones that fit a record of `loose` (looseRecords) - for ownerOf
 */
function weekPass(id, instances, exclude, loose = []) {
    if (!instances.size || id === null) return { placed: [], continuers: [], rivals: [] };
    // a day of margin either side: the week starts Wednesday 05:00 server time, raidIdOf decides exactly
    // (a rival starts at most 8 h before a record of the ID - inside the margin)
    const sinceSeconds = Math.floor((id - DAY_MS) / 1000);
    const untilSeconds = Math.floor((id + 8 * DAY_MS) / 1000);
    const isPlaced = (raw) => !exclude.has(str(raw.id)) && !!(raw.setup && Array.isArray(raw.setup.groups) && raw.setup.groups.length);
    const isContinuer = (raw) => !!str(raw.continuationOf);
    const inWeek = (raw) => raw.status !== "cancelled"
        && (isPlaced(raw) || isContinuer(raw))
        && overlaps(instancesOf(raw), instances)
        && raidIdOfEvent(raw) === id;
    const isRival = (raw) => fitsLoose(raw, loose);
    const where = (raw) => inWeek(raw) || isRival(raw);
    // (checked again on the copies: a store without `where` must not hand the raid itself back)
    const found = (eventStore.listEvents("", { sinceSeconds, untilSeconds, siblings: true, where }) || []).filter((e) => e && where(e));
    const week = found.filter(inWeek);
    return { placed: week.filter(isPlaced), continuers: week.filter(isContinuer), rivals: found.filter(isRival) };
}

/**
 * The character keys standing in a group of the event's stored setup (the bench
 * and the pool do not count). A slot without a character name plays the
 * raider's first character of the event's version - as setupInput reads such a signup.
 */
function placedKeys(event) {
    const slots = [];
    for (const g of (event.setup && event.setup.groups) || []) slots.push(...((g && g.slots) || []));
    return keysOfSlots(event, slots);
}

/** The character keys on the bench of the event's stored setup (not the pool) - read like placedKeys. */
function benchKeys(event) {
    const bench = event.setup && Array.isArray(event.setup.bench) ? event.setup.bench : [];
    return keysOfSlots(event, bench);
}

function keysOfSlots(event, slots) {
    const keys = new Set();
    let versionId = null;
    for (const s of slots) {
        if (!s) continue;
        let name = str(s.character);
        if (!name && str(s.userId)) {
            if (versionId === null) versionId = versionOfEvent(event) || "";
            name = (profileStore.firstCharacter(profileStore.getProfile(s.userId), versionId) || {}).name || "";
        }
        const key = name ? characterKeyOf(name) : "";
        if (key) keys.add(key);
    }
    return keys;
}

/**
 * What the hint may say about the other raid: details on the same server,
 * nothing elsewhere. A raid without a server is never "the same" - not even
 * against an event without one (Daten je Server).
 */
function entryOf(other, guildId) {
    if (!str(guildId) || str(other.guildId) !== str(guildId)) return { other: true };
    return {
        local: true,
        title: str(other.title),
        raidNo: inRaidGroup(other) ? raidIndexOf(other) : 0,
        startTime: Number(other.startTime) || 0,
    };
}

/** A local entry beats a foreign one; a setup entry one from a log or loot; then the earlier raid. */
function better(a, b) {
    if (!a) return b;
    if (!!a.local !== !!b.local) return a.local ? a : b;
    if (!a.source !== !b.source) return a.source ? b : a;
    return (b.startTime || 0) < (a.startTime || 0) ? b : a;
}

/**
 * The characters already placed in another raid of this event's instance and
 * raid ID: Map<characterKey, { local, title, raidNo, startTime, source? } | { other: true }>
 * (`source`: "log" | "loot" for an entry without a setup place).
 * @param {object} event
 * @param {{ excludeIds?: string[] }} [opts] further event ids that do not count (the proposal's own raids)
 */
function takenInRaidId(event, { excludeIds = [] } = {}) {
    if (!event) return new Map();
    const exclude = new Set([str(event.id), ...excludeIds.map(str)]);
    const id = raidIdOfEvent(event);
    const instances = instancesOf(event);
    const history = instances.size && id !== null ? historyOfRaidId(id) : [];
    const { placed: week, continuers, rivals } = weekPass(id, instances, exclude, looseRecords(history, instances));
    const linked = linkedOf(event, continuers);
    const placed = week.filter((other) => !linked.has(str(other.id))).map((other) => ({ other, keys: placedKeys(other) }));
    const sameRealm = realmReader();
    const taken = collect(event, placed, sameRealm);
    if (instances.size) collectHistory(event, history, new Set([...exclude, ...linked.keys()]), sameRealm, taken, [...linked.values()], rivals);
    return taken;
}

/**
 * The raids that share `event`'s lockout by a continuation, by id: the chain it continues
 * and the raids of `continuers` (weekPass) that continue it, directly or further down a chain.
 * @returns {Map<string, object>}
 */
function linkedOf(event, continuers) {
    const own = str(event && event.id);
    const linked = new Map(continuationChain(event).map((e) => [str(e.id), e]));
    for (const other of continuers || []) {
        if (str(other.id) !== own && continuationChain(other).some((e) => str(e.id) === own)) linked.set(str(other.id), other);
    }
    return linked;
}

/** The hint "has the ID from": the raid of the chain the character played in (always the same server). */
function homeEntryOf(prev) {
    return { title: str(prev.title), startTime: Number(prev.startTime) || 0, raidNo: inRaidGroup(prev) ? raidIndexOf(prev) : 0 };
}

/**
 * The characters that carry `event`'s lockout from the raids it continues
 * (raidIdContinuation.continuationChain): Map<characterKey, { title, startTime, raidNo }>.
 * A setup group place first, the nearest raid of the chain first; then the logs and loot
 * from a raid of the chain (recordFrom) that share an instance with `event`, on its realm - one
 * without an event id only when no other raid fits it (ownerOf; read in one more store pass, only then).
 * @param {object} event
 * @param {object[]} [history] the raid ID's records when the caller already read them
 */
function homeInRaidId(event, history) {
    const home = new Map();
    if (!event) return home;
    const chain = continuationChain(event);
    if (!chain.length) return home;
    for (const prev of chain) {
        const entry = homeEntryOf(prev);
        for (const key of placedKeys(prev)) if (!home.has(key)) home.set(key, entry);
    }
    const instances = instancesOf(event);
    const records = (history || historyOfRaidId(raidIdOfEvent(event)) || []).filter((rec) => rec && overlaps(rec.contentIds || [], instances));
    const loose = looseRecords(records, instances).filter((rec) => chain.some((e) => recordFrom(rec, e)));
    const rivals = loose.length ? rivalsOf(loose) : [];
    const sameRealm = realmReader();
    let versionId = null;
    let keyOf = null;
    for (const rec of records) {
        const prev = ownerOf(rec, chain, rivals, event.id);
        if (!prev) continue;
        if (versionId === null) versionId = versionOfEvent(event) || "";
        if (!sameRealm(versionId, rec.guildId, event.guildId)) continue;
        if (keyOf === null) keyOf = firstNameResolver(event);
        const entry = homeEntryOf(prev);
        for (const raw of rec.keys) {
            const key = keyOf(raw);
            if (key && !home.has(key)) home.set(key, entry);
        }
    }
    return home;
}

/**
 * A reader "same realm?" for one pass: region + realm slug of a version on a
 * server (its overrides win), read once per server and version. Two empty
 * realms are the same (an install without realm settings); a version without
 * realms has none to compare, whatever is still stored there.
 */
function realmReader() {
    let config = null;
    const cache = new Map();
    const realmOf = (versionId, guildId) => {
        const k = `${versionId}|${guildId}`;
        if (!cache.has(k)) {
            if (config === null) {
                try {
                    config = require("../../stores/settings/configStore").getConfig() || {};
                } catch {
                    config = {};
                }
            }
            const s = settingsForVersion(versionId, { config, guildId: guildId || undefined });
            const realm = hasRealms(versionId) ? str(s.blizzardRealmSlug).toLowerCase() : "";
            cache.set(k, `${str(s.blizzardRegion).toLowerCase()}|${realm}`);
        }
        return cache.get(k);
    };
    return (versionId, a, b) => str(a) === str(b) || realmOf(versionId, str(a)) === realmOf(versionId, str(b));
}

/** Folds the placed characters of the other raids that share `event`'s instance (and realm) into one map. */
function collect(event, placed, sameRealm = realmReader()) {
    const taken = new Map();
    const instances = instancesOf(event);
    let versionId = null;
    for (const { other, keys } of placed) {
        if (!keys.size || !overlaps(instancesOf(other), instances)) continue;
        if (versionId === null) versionId = versionOfEvent(event) || "";
        if (!sameRealm(versionId, other.guildId, event.guildId)) continue;
        const entry = entryOf(other, event.guildId);
        for (const key of keys) taken.set(key, better(taken.get(key), entry));
    }
    return taken;
}

/**
 * The first names of the characters signed up for `event` (its version): first
 * name -> the full character keys. "devi" -> {"devi res"}. Only names of two words or more.
 */
function firstNamesOf(event) {
    const versionId = versionOfEvent(event) || "";
    const byFirst = new Map();
    const add = (name) => {
        const key = characterKeyOf(name);
        const space = key.indexOf(" ");
        if (space <= 0) return;
        const first = key.slice(0, space);
        if (!byFirst.has(first)) byFirst.set(first, new Set());
        byFirst.get(first).add(key);
    };
    let signups;
    try {
        signups = signupStore.listSignups(signupEventIdOf(event)) || [];
    } catch {
        signups = [];
    }
    for (const s of signups) {
        if (!s) continue;
        add(s.character);
        for (const c of profileStore.charactersOfVersion(profileStore.getProfile(s.userId), versionId)) add(c && c.name);
    }
    return byFirst;
}

/**
 * A record name -> character key for `event`: a full name as it is, a one-word name the one
 * signed-up character with that first name ("" when several have it). Reads the signups once, lazily.
 */
function firstNameResolver(event) {
    let firstNames = null;
    return (key) => {
        if (key.includes(" ")) return key;
        if (firstNames === null) firstNames = firstNamesOf(event);
        const full = firstNames.get(key);
        if (full) return full.size === 1 ? [...full][0] : "";
        return key;
    };
}

/**
 * Folds the log and loot records of the raid ID into `taken`: same instance,
 * not one of the raids planned here, same realm. A one-word name stands for the
 * one signed-up character with that first name - or for nobody. A record without
 * an event id from one of `linked` (recordFrom) shares the lockout and does not count - unless
 * another raid of `rivals` fits it as well (ownerOf): then it stays a conflict.
 */
function collectHistory(event, records, exclude, sameRealm, taken, linked = [], rivals = []) {
    const instances = instancesOf(event);
    let versionId = null;
    const keyOf = firstNameResolver(event);
    for (const rec of records || []) {
        if (str(rec.eventId) && exclude.has(str(rec.eventId))) continue;
        if (!str(rec.eventId) && linked.length && ownerOf(rec, linked, rivals, event.id)) continue;
        const shared = [...rec.contentIds].filter((i) => instances.has(i));
        if (!shared.length) continue;
        if (versionId === null) versionId = versionOfEvent(event) || "";
        if (!sameRealm(versionId, rec.guildId, event.guildId)) continue;
        const local = !!str(event.guildId) && str(rec.guildId) === str(event.guildId);
        const inst = instanceById(shared[0]);
        const entry = local
            ? { local: true, title: str(inst && (inst.short || inst.name)) || shared[0], startTime: rec.startTime || 0, source: rec.source }
            : { other: true };
        for (const raw of rec.keys) {
            const key = keyOf(raw);
            if (key) taken.set(key, better(taken.get(key), entry));
        }
    }
    return taken;
}

/**
 * The editor's lineup with `raidIdTaken` on every person and character choice that is saved
 * elsewhere, and `raidIdHome` on every one that carries the ID from a raid this one continues.
 * @param {object|null} lineup
 * @param {Map<string, object>} taken  takenInRaidId
 * @param {Map<string, { title: string, startTime: number, raidNo: number }>} [home]  homeInRaidId
 */
function markLineup(lineup, taken, home) {
    const hasTaken = !!(taken && taken.size);
    const hasHome = !!(home && home.size);
    if (!lineup || (!hasTaken && !hasHome)) return lineup;
    const flagsOf = (name) => {
        if (!name) return null;
        const key = characterKeyOf(name);
        const t = hasTaken ? taken.get(key) : undefined;
        const h = hasHome ? home.get(key) : undefined;
        if (!t && !h) return null;
        return { ...(t ? { raidIdTaken: t } : {}), ...(h ? { raidIdHome: h } : {}) };
    };
    const mark = (p) => {
        if (!p) return p;
        const own = flagsOf(p.character);
        let changed = false;
        const characters = Array.isArray(p.characters)
            ? p.characters.map((c) => {
                const flags = flagsOf(c && c.character);
                if (!flags) return c;
                changed = true;
                return { ...c, ...flags };
            })
            : p.characters;
        if (!own && !changed) return p;
        return { ...p, ...(own || {}), ...(changed ? { characters } : {}) };
    };
    return {
        ...lineup,
        groups: (lineup.groups || []).map((g) => ({ ...g, slots: (g.slots || []).map(mark) })),
        bench: (lineup.bench || []).map(mark),
        pool: (lineup.pool || []).map(mark),
    };
}

/**
 * For the proposal over `events` (one raid or the raids of a group): per event
 * id the character keys it must leave out. The events planned together do not
 * count against each other — the proposal splits them itself.
 * @returns {Record<string, string[]>}
 */
function takenKeysFor(events) {
    const list = (events || []).filter(Boolean);
    const exclude = new Set(list.map((e) => str(e.id)));
    // one store pass per raid ID (a raid group shares one), with every instance the raids of it play
    const byId = new Map();
    for (const event of list) {
        const id = raidIdOfEvent(event);
        if (id === null || !instancesOf(event).size) continue;
        if (!byId.has(id)) byId.set(id, { events: [], instances: new Set() });
        const week = byId.get(id);
        week.events.push(event);
        for (const i of instancesOf(event)) week.instances.add(i);
    }
    const out = {};
    const sameRealm = realmReader();
    for (const [id, week] of byId) {
        const history = historyOfRaidId(id);
        const { placed: others, continuers, rivals } = weekPass(id, week.instances, exclude, looseRecords(history, week.instances));
        const placed = others.map((other) => ({ other, keys: placedKeys(other) }));
        for (const event of week.events) {
            // the raids linked to this one by a continuation share its lockout - no conflict
            const linked = linkedOf(event, continuers);
            const mine = linked.size ? placed.filter(({ other }) => !linked.has(str(other.id))) : placed;
            const skip = linked.size ? new Set([...exclude, ...linked.keys()]) : exclude;
            const taken = collectHistory(event, history, skip, sameRealm, collect(event, mine, sameRealm), [...linked.values()], rivals);
            const keys = [...taken.keys()];
            if (keys.length) out[str(event.id)] = keys;
        }
    }
    return out;
}

/**
 * For the proposal over `events`: per event id the characters that carry its lockout from a
 * raid it continues, `{ characterKey: title of that raid }` - the proposal prefers them.
 * Only events with a continuation are read; none -> {}.
 * @returns {Record<string, Record<string, string>>}
 */
function homeKeysFor(events) {
    const out = {};
    for (const event of (events || []).filter(Boolean)) {
        if (!str(event.continuationOf) || !instancesOf(event).size) continue;
        const home = homeInRaidId(event);
        if (!home.size) continue;
        out[str(event.id)] = Object.fromEntries([...home].map(([key, entry]) => [key, entry.title]));
    }
    return out;
}

/**
 * For the proposal over `events`: per event id the characters that stood on the bench
 * (setup.bench, not the pool) of a raid it continues, `{ characterKey: title of that raid }` -
 * the proposal prefers them a little less than the ID's characters (score.js RAID_ID_BENCH).
 * They do not carry the lockout: no raidIdHome, never a conflict. A character that has the ID
 * from the chain (homeInRaidId) is left out here. Only events with a continuation are read.
 * @returns {Record<string, Record<string, string>>}
 */
function benchKeysFor(events, home = null) {
    const out = {};
    for (const event of (events || []).filter(Boolean)) {
        if (!str(event.continuationOf) || !instancesOf(event).size) continue;
        const chain = continuationChain(event);
        if (!chain.length) continue;
        // a given map (homeKeysFor) leaves out events without home characters: none, not "unknown"
        const homeKeys = new Set(home ? Object.keys(home[str(event.id)] || {}) : homeInRaidId(event).keys());
        const bench = new Map();
        for (const prev of chain) {
            for (const key of benchKeys(prev)) {
                if (!homeKeys.has(key) && !bench.has(key)) bench.set(key, str(prev.title));
            }
        }
        if (bench.size) out[str(event.id)] = Object.fromEntries(bench);
    }
    return out;
}

module.exports = { takenInRaidId, homeInRaidId, markLineup, takenKeysFor, homeKeysFor, benchKeysFor, recordFrom };
