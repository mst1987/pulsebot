// A character in the armory (the Blizzard profile API of its game version): what
// it wears and its numbers for the setup panel, and the check behind "this is the
// right one" when the orga sets a wrong name right.
//
// Every answer carries one `state`, so a page never has to read an error text:
//   found           the armory knows the character
//   not_found       it does not (404): mostly a wrong name - or a new character, which
//                   shows up only from level 10 and after a logout
//   unavailable     the armory did not answer or refused; says nothing about the name
//   not_configured  this version has no armory access here (settings, switched off)
const { hasRealms } = require("../../config/gameVersions");
const profiles = require("../../stores/roster/raiderProfileStore");
const { versionLinks, blizzardFor, fillChar } = require("../versions/versionSettings");
const { parseArmoryInput } = require("../../utils/signup/armoryLink");
const { loadCharSheet } = require("./charGear");
const { charStats } = require("./charStats");
const { str } = require("../../utils/text");

/** "Die Aldor" → "die-aldor", the realm slug the profile API wants. */
function realmSlug(realm) {
    return str(realm).toLowerCase().replace(/['’]/g, "").replace(/\s+/g, "-");
}

/** The armory page of a character on its own realm, "" without a template. */
function armoryUrlOf(name, versionId, { realm = "", guildId = "" } = {}) {
    const { settings } = versionLinks(versionId, { guildId });
    return fillChar(settings.armoryUrlTemplate, name, { region: settings.blizzardRegion, realm: realmSlug(realm) || settings.blizzardRealmSlug });
}

/** The average of the worn items for a version whose summary has no item level (Forever); null when an item has none. */
function wornLevel(gear) {
    const levels = (gear || []).filter((g) => g.slot !== "SHIRT" && g.slot !== "TABARD").map((g) => Number(g.level) || 0);
    return levels.length && levels.every((l) => l > 0) ? Math.round(levels.reduce((a, b) => a + b, 0) / levels.length) : null;
}

/** A failed lookup's state: only a 404 speaks about the name. */
const stateOfError = (e) => (e && e.status === 404 ? "not_found" : "unavailable");

/**
 * What the armory says about one character.
 * @param {string} name
 * @param {string} versionId
 * @param {{ realm?: string, guildId?: string, now?: number }} [opts] `realm` = the character's own, "" = the version's
 * @returns {Promise<{ state: string, armoryUrl: string, wowheadPath: string, summary: object|null, gear: object[], stats: object, statsFrom: string, fetchedAt?: number|null }>}
 *   `fetchedAt` (only once the armory answered): when it was asked, earlier than `now` for a cached answer
 */
async function characterSheet(name, versionId, { realm = "", guildId = "", now = Date.now() } = {}) {
    const out = {
        state: "not_configured",
        armoryUrl: armoryUrlOf(name, versionId, { realm, guildId }),
        wowheadPath: versionLinks(versionId, { guildId }).wowheadPath,
        summary: null, gear: [], stats: {}, statsFrom: "",
    };
    const bz = blizzardFor(versionId, { guildId });
    if (!bz.client) return out;
    const slug = hasRealms(versionId) ? realmSlug(realm) : "";
    const loaded = await loadCharSheet(bz, name, now, { realmSlug: slug === bz.realmSlug ? "" : slug });
    if (!loaded.charSummary && loaded.gear === null) return { ...out, state: stateOfError(loaded.error) };
    const s = loaded.charSummary || {};
    // the character answered, its gear did not: "wears nothing" would be wrong, so the page offers to ask again
    const gearFailed = loaded.gear === null && stateOfError(loaded.error) !== "not_found";
    const { stats, from } = charStats(loaded.statistics, loaded.gear);
    return {
        ...out,
        state: gearFailed ? "unavailable" : "found",
        summary: {
            name: s.name || name,
            realm: s.realm || "",
            level: s.level || null,
            itemLevel: s.itemLevel || wornLevel(loaded.gear),
            lastLogin: s.lastLogin || null,
            guild: s.guild || "",
            className: profiles.normalizeClass(s.className),
        },
        gear: loaded.gear || [],
        stats,
        statsFrom: from,
        fetchedAt: Number(loaded.fetchedAt) || null,
    };
}

/**
 * Which character a typed name or a pasted link means, and what the armory says about it.
 * `character` is the profile's one that is being set right: a bare name is looked up on its realm.
 * @returns {Promise<{ error: string } | { state: string, name: string, realm: string, level: number|null, itemLevel: number|null, guild: string, className: string, armoryUrl: string }>}
 *   `name` as the game writes it once found; `realm` only when it is another than the version's own
 */
async function checkArmory(raw, character, { guildId = "", now = Date.now() } = {}) {
    const versionId = character.versionId;
    const asked = parseArmoryInput(raw, versionId);
    if (asked.error) return asked;
    const region = versionLinks(versionId, { guildId }).settings.blizzardRegion || "";
    if (asked.region && region && asked.region !== region.toLowerCase()) {
        return { error: `Der Link führt zu einem Charakter der Region ${asked.region.toUpperCase()}, hier wird in ${region.toUpperCase()} gespielt.` };
    }
    const realm = asked.realm || (asked.link ? "" : str(character.realm));
    const sheet = await characterSheet(asked.name, versionId, { realm, guildId, now });
    const s = sheet.summary || {};
    const home = versionLinks(versionId, { guildId }).settings.blizzardRealmSlug;
    const slug = hasRealms(versionId) ? realmSlug(realm) : "";
    return {
        state: sheet.summary ? "found" : sheet.state, // who it is needs no gear
        name: s.name || asked.name,
        realm: slug && slug !== home ? s.realm || realm : "",
        level: s.level || null,
        itemLevel: s.itemLevel || null,
        guild: s.guild || "",
        className: s.className || "",
        armoryUrl: sheet.armoryUrl,
    };
}

/**
 * The edit that takes the armory's character over (raiderProfileStore.editCharacter):
 * its name and realm. Only a found one, and only of the same class - another
 * class is another character, or the profile's class is wrong, which is an edit by hand.
 * @returns {Promise<{ input: object, armory: { level: number|null, guild: string } } | { status: number, code: string, error: string }>}
 */
async function armoryEdit(raw, character, opts = {}) {
    const hit = await checkArmory(raw, character, opts);
    if (hit.error) return { status: 400, code: "bad_name", error: hit.error };
    if (hit.state === "not_found") return { status: 404, code: "not_in_armory", error: `„${hit.name}“ ist in der Armory nicht zu finden.` };
    if (hit.state !== "found") return { status: 503, code: "armory_unavailable", error: "Die Armory antwortet gerade nicht – den Namen von Hand ändern geht trotzdem." };
    if (hit.className && hit.className !== character.className) {
        return { status: 409, code: "other_class", error: `„${hit.name}“ hat in der Armory eine andere Klasse als im Profil. Stimmt der Charakter, die Klasse erst von Hand ändern.` };
    }
    return { input: { name: hit.name, realm: hit.realm, source: "armory" }, armory: { level: hit.level, guild: hit.guild } };
}

module.exports = { characterSheet, checkArmory, armoryEdit, armoryUrlOf, realmSlug };
