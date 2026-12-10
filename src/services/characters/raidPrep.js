// The gear check of one's own character ("Gearcheck", /gearcheck and Mein Profil): what the armory says the
// character wears, which enchants could be better (services/characters/gearEnchants.js) and what to take to the
// next raid. Only WoW Forever has the data; any other version answers `supported: false`.
//
// foreverRaidPrep.json, as of 06.12.2026 (client 1.60.1):
//   items  item id -> kind flask | food | elixir | weapon | potion | other, name de/en, icon. Ids and
//          English names from foreverdb, German names from nether.wowhead.com/forever/de.
//          Icons: Wowhead Forever, 06.12.2026 (zamimg icon name; the bot posts them as app emojis eh_w_<icon>, shared with the enchants).
//   specs  "Class-Spec" -> flask, food, elixirs, weapon, potions, other, each { best, ok } item ids
//          ("other": what shares no potion cooldown, e.g. Thistle Tea).
//          Flask and food follow the log check's table (foreverConsumables.json); for rogues
//          (there and here) Method.gg (Flask of Natural Accuracy, Grilled Squid) is best, Wowhead's
//          choices and the Flask of the Titans (worn by rogues in real logs, 11.12.2026) are ok. Where Method.gg and Wowhead differ (poison
//          ranks, oils, foods) both stand, the more common one as best. Elixirs, weapon buffs and
//          potions from the Wowhead and Method.gg Forever guides.
//   raids  instance id -> its short name, items every raider takes there on top of the spec (`roles`
//          narrows one down to the spec's role), each with a reason de/en, and a note. Onyxia from
//          Method.gg and conquestcapped (they disagree when to drink the fire protection potion: both stand).
//   hints  per kind how long it lasts (no amounts: the guides name none).
// Left out on purpose: elixirs for arms and fury warriors (the guides name none that fit),
// a weapon buff for enhancement shamans (windfury), boss consumables for the Barrow and Hyjal
// (no guide yet), discipline priests (no guide), rogue foods whose name was not checked (Poached
// Sunscale Salmon, Flank au Poivre) and Deadly Poison V (20844, in foreverdb but in no guide).
//
// Whose gear: only the raider's own characters (the route and the command look them up in the raider's profile),
// so this is no way to look up any name.
const forever = require("../../config/data/foreverRaidPrep.json");
const profiles = require("../../stores/roster/raiderProfileStore");
const { listEvents } = require("../../stores/events/eventStore");
const { signupsOfUser } = require("../../stores/events/signupStore");
const { signupEventIdOf } = require("../../utils/raidGroup");
const { signupCharacters } = require("../../utils/setup/model");
const { versionOfEvent, isVersionVisible, mainVersionFor } = require("../versions/mainVersion");
const { instance, rulesFor } = require("../../config/gameVersions");
const { characterSheet } = require("./characterArmory");
const { gearEnchants } = require("./gearEnchants");
const { versionLinks } = require("../versions/versionSettings");

const TABLES = { forever };
/** The order the list is read in: what lasts the whole evening first. */
const KINDS = ["flask", "food", "elixirs", "weapon", "potions", "other"];
const DAY = 86400;
/** How far ahead a signup counts as "the next raid". */
const AHEAD_DAYS = 60;
/** A raid that started this long ago still counts: its extras must not vanish after the pull. */
const RUNNING_SECONDS = 4 * 3600;
const AS_OF = "2026-12-06";
const GUIDES = "method.gg/Wowhead";

const str = (v) => (v === null || v === undefined ? "" : String(v));

/** The prep table of a version, null where there is none. */
function prepTable(versionId) {
    return Object.prototype.hasOwnProperty.call(TABLES, str(versionId)) ? TABLES[versionId] : null;
}

/** One item of the table: `{ id, kind, de, en, icon }` (icon "" when the table names none), null for an id the table does not name. */
function prepItem(versionId, id) {
    const table = prepTable(versionId);
    const row = table && table.items[str(id)];
    return row ? { id: Number(id), kind: row.kind, de: row.de, en: row.en, icon: str(row.icon) } : null;
}

/**
 * What to take along: the spec's list in reading order, and what the raid wants on top.
 * @param {string} versionId
 * @param {string} specKey  "Rogue-Combat"; "" or a spec without a list gives `groups: []`
 * @param {string} [instanceId]  the next raid's instance, "" for none
 * @returns {null | { spec: string, hasSpecList: boolean, groups: object[], raid: object|null }} null without data for the
 *   version. `groups`: `[{ kind, best: [item], ok: [item], hint: {de,en}|null }]`; `raid`:
 *   `{ instanceId, name: {de,en}, items: [{ ...item, why: {de,en} }], note: {de,en}|null }`, null when the raid has no entry
 */
function prepList(versionId, specKey, instanceId = "") {
    const table = prepTable(versionId);
    if (!table) return null;
    const spec = str(specKey);
    const row = Object.prototype.hasOwnProperty.call(table.specs, spec) ? table.specs[spec] : null;
    const itemsOf = (ids) => (ids || []).map((id) => prepItem(versionId, id)).filter(Boolean);
    const groups = row ? KINDS.filter((k) => row[k]).map((kind) => ({
        kind,
        best: itemsOf(row[kind].best),
        ok: itemsOf(row[kind].ok),
        hint: table.hints[kind] || null,
    })).filter((g) => g.best.length || g.ok.length) : [];
    const raidRow = instanceId && Object.prototype.hasOwnProperty.call(table.raids, str(instanceId)) ? table.raids[instanceId] : null;
    const info = profiles.specInfo(spec);
    const role = info ? str(info.role) : "";
    const raid = raidRow ? {
        instanceId: str(instanceId),
        name: raidRow.name,
        items: raidRow.items
            .filter((it) => !it.roles || it.roles.includes(role))
            .map((it) => ({ ...prepItem(versionId, it.itemId), why: it.why }))
            .filter((it) => it.id),
        note: raidRow.note || null,
    } : null;
    return { spec, hasSpecList: !!row, groups, raid };
}

/** Whether two names mean the same character. */
const sameName = (a, b) => !!profiles.nameKey(a) && profiles.nameKey(a) === profiles.nameKey(b);

/**
 * The raider's next raid they are signed up for (absence does not count): own events only, cancelled ones left out;
 * one that started up to RUNNING_SECONDS ago still counts.
 * @param {string} userId
 * @param {{ now?: number, character?: object, config?: object }} [opts]  `character`: only raids this character
 *   of the profile plays (same version, same name)
 * @returns {null | { event: object, versionId: string, instanceId: string, character: string, spec: string }}
 */
function nextRaidOf(userId, { now = Date.now(), character = null, config } = {}) {
    const mine = signupsOfUser(str(userId));
    if (!Object.keys(mine).length) return null;
    const seconds = Math.floor(now / 1000);
    const events = listEvents("", { sinceSeconds: seconds - RUNNING_SECONDS, untilSeconds: seconds + AHEAD_DAYS * DAY })
        .filter((e) => e.startTime && e.status !== "cancelled")
        .sort((a, b) => a.startTime - b.startTime);
    for (const event of events) {
        const signup = mine[signupEventIdOf(event)] || mine[event.id];
        if (!signup || str(signup.status) === "absence") continue;
        const versionId = versionOfEvent(event, { config });
        if (!isVersionVisible(versionId, config)) continue;
        if (character && profiles.characterVersion(character.versionId) !== versionId) continue;
        const chars = signupCharacters(signup).filter((c) => str(c.character));
        const hit = character ? chars.find((c) => sameName(c.character, character.name)) : chars[0];
        if (!hit) continue;
        return {
            event, versionId,
            instanceId: str((event.instanceIds || [])[0]),
            character: str(hit.character),
            spec: str(hit.spec),
        };
    }
    return null;
}

/** The specs a character's class has in its version (key + labels), for a spec picker. */
function specsOfCharacter(character) {
    const rules = rulesFor(profiles.characterVersion(character && character.versionId));
    const cls = rules && rules.classes.find((c) => c.id === (character && character.className));
    return cls ? cls.specs.map((s) => ({ key: s.key, label: s.label, labelEn: s.labelEn || s.label })) : [];
}

/** `spec` when the character's class has it, else "". */
function validSpec(character, spec) {
    const key = str(spec);
    return key && specsOfCharacter(character).some((s) => s.key === key) ? key : "";
}

/**
 * Which character and spec the check is about: the asked one of the profile, else the one of the next raid, else
 * the first of the main version with its first spec (there is no "main").
 * @returns {{ error: "no_character"|"unknown_character" } | { character: object, spec: string }}
 */
function pickCharacter(profile, { characterKey = "", spec = "", next = null } = {}) {
    const chars = (profile && profile.characters) || [];
    if (!chars.length) return { error: "no_character" };
    let character = null;
    if (characterKey) {
        character = chars.find((c) => c.key === str(characterKey)) || null;
        if (!character) return { error: "unknown_character" };
    } else if (next) {
        character = profiles.findCharacter(profile, next.character, next.versionId);
    }
    if (!character) character = profiles.firstCharacter(profile, "", { preferVersion: mainVersionFor() });
    const fromRaid = next && sameName(next.character, character.name) ? next.spec : "";
    const first = character.specs && character.specs[0] ? character.specs[0].key : "";
    return { character, spec: validSpec(character, spec) || validSpec(character, fromRaid) || validSpec(character, first) };
}

/** The raid as the answer shows it. */
function raidOf(next) {
    if (!next) return null;
    const inst = instance(next.versionId, next.instanceId);
    return {
        id: str(next.event.id),
        title: str(next.event.title),
        startTime: Number(next.event.startTime) || 0,
        instanceId: next.instanceId,
        instanceName: inst ? inst.name : "",
    };
}

/** The worn items without what only the setup editor needs. */
function gearOf(gear) {
    return (gear || []).filter((g) => g && g.itemId).map((g) => ({
        slot: str(g.slot),
        item: { id: g.itemId, name: str(g.name), quality: str(g.quality), icon: str(g.iconUrl) },
        enchant: (g.enchants && g.enchants[0]) || "",
    }));
}

/**
 * The whole check (see the API contract at apiRoutes/roster/gearCheck.js).
 * @param {string} userId
 * @param {{ characterKey?: string, spec?: string, now?: number, guildId?: string, config?: object, armory?: boolean }} [opts]
 *   `armory: false` leaves the armory out (the raid preparation alone: `sheet` null, `gear` [], `enchants` null)
 * @returns {Promise<object>} `{ error }` for no or a foreign character, else the check
 */
async function gearCheck(userId, { characterKey = "", spec = "", now = Date.now(), guildId = "", config, armory = true } = {}) {
    const profile = profiles.getProfile(str(userId));
    const anyNext = characterKey ? null : nextRaidOf(userId, { now, config });
    const picked = pickCharacter(profile, { characterKey, spec, next: anyNext });
    if (picked.error) return { error: picked.error };
    const { character } = picked;
    const versionId = profiles.characterVersion(character.versionId);
    const next = nextRaidOf(userId, { now, character, config });
    // the next raid of the character can name its spec when none was asked for
    const chosen = validSpec(character, spec) || (next && validSpec(character, next.spec)) || picked.spec;
    const out = {
        character: {
            key: character.key, name: character.name, realm: character.realm || "", className: character.className, versionId,
            specs: specsOfCharacter(character),
        },
        versionId,
        spec: chosen,
        nextRaid: raidOf(next),
        supported: !!prepTable(versionId),
        // the version's Wowhead section: the page links items there, so Wowhead's widget shows their tooltip
        wowheadPath: versionLinks(versionId, { guildId }).wowheadPath || "",
        sheet: null, gear: [], enchants: null, prep: null,
        source: { checkedAt: now, guides: GUIDES, asOf: AS_OF },
    };
    if (!out.supported) return out;
    if (!armory) {
        out.prep = prepList(versionId, chosen, next ? next.instanceId : "");
        return out;
    }
    const sheet = await characterSheet(character.name, versionId, { realm: character.realm || "", guildId, now });
    // the armory's answer may come from the cache: the footer names when it was asked
    if (sheet.fetchedAt) out.source.checkedAt = sheet.fetchedAt;
    out.sheet = {
        state: sheet.state,
        armoryUrl: sheet.armoryUrl,
        summary: sheet.summary ? { ...sheet.summary, itemLevel: sheet.summary.itemLevel || null } : null,
    };
    out.gear = gearOf(sheet.gear);
    out.enchants = chosen && sheet.state === "found" ? gearEnchants(sheet.gear, versionId, chosen) : null;
    out.prep = prepList(versionId, chosen, next ? next.instanceId : "");
    return out;
}

module.exports = { gearCheck, prepList, prepTable, prepItem, nextRaidOf, pickCharacter, specsOfCharacter, KINDS, AS_OF, GUIDES };
