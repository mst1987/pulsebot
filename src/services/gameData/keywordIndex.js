"use strict";

// Sorts a hotfix line into the areas of EventHelper it may touch (raid plan,
// raid preparation, gear finder, enchants, phase, log check, TBC). The words come
// from our own data wherever we have it (bosses, raids, boss abilities,
// consumables, totems, buffs), plus a few generic words per area. Matching is
// case-insensitive on word boundaries; a line may land in several areas.
//
// Boss abilities are a trap: many share their name with a class spell
// (Starfall, Arcane Wrath, Shoot). They only count when the line sits under a
// raid category; a boss or raid name in the labels marks the line by itself.

const forever = require("../../config/gameVersions/forever");
const tbcContent = require("../../config/data/tbcContent");
const { TOTEMS } = require("../../config/data/totems");
const raidplanAbilities = require("../../config/generated/raidplanAbilities.json");
const foreverRaidPrep = require("../../config/data/foreverRaidPrep.json");
const foreverConsumables = require("../../config/data/foreverConsumables.json");
const foreverClosedSources = require("../../config/data/foreverClosedSources.json");

const AREAS = ["raidplan", "raidprep", "gearfinder", "enchants", "phase", "logcheck", "tbc"];

// English names of the TBC raids (tbcContent labels are German).
const TBC_RAIDS = ["Karazhan", "Gruul's Lair", "Magtheridon's Lair", "Serpentshrine Cavern", "Tempest Keep", "The Eye",
    "Zul'Aman", "Hyjal Summit", "Black Temple", "Sunwell Plateau"];

const TBC_CONTEXT = /burning crusade|\btbc\b|anniversary/i;
const RAID_CATEGORY = /\braids?\b/i;
const PREP_LABELS = /^(alchemy|cooking)$/i;
// Developer notes explain a change; the change itself is its own line.
const DEV_NOTE = /^developers?'? notes?:/;
// Crafting economy (reagents, recipes, prices, binding) is not raid preparation.
const CRAFT_NOISE = /(?<![a-z])(?:requires?|required|reagents?|recipes?|formula|sells?|sell value|bind-on-pickup|craft(?:ed|ing)?)(?![a-z])/;
// Under Alchemy/Cooking a line counts by its effect, not by the label alone.
const PREP_EFFECT = /(?<![a-z])(?:lasts?|duration|well[- ]fed|buffs?)(?![a-z])/;
const ENCHANT_NOISE = /(?<![a-z])(?:formula|disenchant\w*|bind-on-pickup)(?![a-z])/;
const QUEST = /(?<![a-z])quests?(?![a-z])/;
const QUEST_OR_ENEMY_CATEGORY = /^(?:quests?|enemies)$/i;
const GHOST = /(?<![a-z])(?:ghost\w*|spirits?|teleport\w*|graveyards?|corpses?)(?![a-z])/;

const GENERIC = {
    raidprep: ["elixirs?", "flasks?", "potions?", "consumables?", "weapon oils?", "sharpening stones?", "weightstones?", "food buffs?", "feasts?"],
    gearfinder: ["gear rewards?", "item levels?", "set bonus(?:es)?", "loot tables?", "drop (?:rates?|chances?)", "armor values?"],
    enchants: ["enchants?", "enchanted", "enchantments?"],
    phase: ["phase \\d+", "next phase", "now open", "now available", "world bosses?"],
};

function normalize(text) {
    return String(text || "").replace(/[\u2018\u2019\u02bc`]/g, "'").toLowerCase();
}

function escapeRe(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** One regex for a list of literal names and raw patterns, on word boundaries. */
function wordRegex(names, patterns = []) {
    const literal = [...new Set(names.map(normalize).map((n) => n.trim()).filter((n) => n.length >= 3))]
        .sort((a, b) => b.length - a.length)
        .map(escapeRe);
    const all = [...literal, ...patterns];
    if (!all.length) return null;
    return new RegExp(`(?<![a-z0-9])(?:${all.join("|")})(?![a-z0-9])`, "i");
}

/** A boss name plus its short forms ("Kathris the Haunted" → "Kathris"). */
function bossNames(name) {
    const out = [name];
    const short = name.split(/,| the /)[0].trim();
    if (short && short !== name) out.push(short);
    if (/ and /.test(name)) out.push(...name.split(/ and /).map((p) => p.trim()));
    return out;
}

function foreverRaidNames() {
    const names = [];
    for (const inst of forever.instances || []) {
        names.push(String(inst.name || "").replace(/\s*\(Forever\)\s*$/, ""));
        names.push(...(inst.zoneNames || []).filter((z) => /\s/.test(z)));
    }
    return names;
}

/** Bosses of the Forever rule set, with the spellings it already lists (finalBossNames, bossHints). */
function foreverBossNames() {
    const names = [];
    for (const inst of forever.instances || []) {
        const all = [...(inst.bosses || []), ...(inst.finalBossNames || []), ...(inst.bossHints || [])];
        for (const boss of all) names.push(...bossNames(typeof boss === "string" ? boss : boss.name));
    }
    return names;
}

function tbcBossNames() {
    return Object.values(tbcContent.BOSS_ORDER || {}).flat().filter((n) => typeof n === "string").flatMap(bossNames);
}

function buffNames() {
    const lists = [forever.raidBuffs, forever.raidDebuffs, forever.partyBuffs].filter(Array.isArray);
    return lists.flat().flatMap((b) => String(b.labelEn || "").split(" / ")).map((n) => n.trim()).filter(Boolean);
}

let cache = null;

function buildIndex() {
    if (cache) return cache;
    const consumables = [
        ...Object.values(foreverRaidPrep.items || {}).map((i) => i.en),
        ...Object.values(foreverConsumables.auras || {}).map((a) => a.en),
    ].filter(Boolean);
    const phaseNames = Object.values(foreverClosedSources.groups || {}).map((g) => g.name).filter(Boolean);
    cache = {
        bosses: wordRegex([...foreverBossNames(), ...tbcBossNames()]),
        raids: wordRegex([...foreverRaidNames(), ...TBC_RAIDS]),
        abilities: wordRegex(raidplanAbilities.abilities.map((a) => a.name)),
        raidprep: wordRegex(consumables, GENERIC.raidprep),
        gearfinder: wordRegex([], GENERIC.gearfinder),
        enchants: wordRegex([], GENERIC.enchants),
        phase: wordRegex(phaseNames, GENERIC.phase),
        logcheck: wordRegex([...TOTEMS.map((t) => t.name), ...buffNames(), "Sunder Armor"]),
    };
    return cache;
}

const test = (re, text) => Boolean(re && re.test(normalize(text)));

/** True when the line belongs to Burning Crusade (game set by the source, e.g. the TBC Blue Tracker; category or label). */
function isTbcLine(line) {
    return [line.game, line.category, ...(line.labels || [])].some((t) => TBC_CONTEXT.test(String(t || "")));
}

/**
 * Raid plan: a boss or raid in the headings, or a boss/ability named in a
 * line under a raid category ("Dungeons and Raids") without a dungeon label.
 * Quest lines and ghost/teleport lines without a boss reference stay out.
 */
function raidplanMatch(idx, line, text, quest) {
    const labels = line.labels || [];
    const heads = [line.category, ...labels].filter(Boolean).join(" | ");
    const bossHeading = test(idx.bosses, heads);
    const raidHeading = bossHeading || test(idx.raids, heads);
    const raidCategory = RAID_CATEGORY.test(line.category || "") && (raidHeading || !labels.length);
    const bossText = test(idx.bosses, text) || test(idx.abilities, text);
    const ghost = GHOST.test(text) && !bossHeading && !bossText;
    return { raidHeading, raidplan: (raidHeading || (raidCategory && bossText)) && !quest && !ghost };
}

/**
 * The areas a parsed hotfix line touches, in AREAS order; [] means "other".
 * `line` is a parser line ({ text, category, labels }) or a feed entry with `game` set.
 */
function matchAreas(line) {
    const idx = buildIndex();
    const labels = line.labels || [];
    const text = normalize(line.text);
    const areas = new Set();
    const tbc = isTbcLine(line);
    if (DEV_NOTE.test(text)) return tbc ? ["tbc"] : [];
    const quest = QUEST.test(text) || QUEST_OR_ENEMY_CATEGORY.test(line.category || "");

    const { raidHeading, raidplan } = raidplanMatch(idx, line, text, quest);
    if (raidplan) areas.add("raidplan");

    const prepLabel = labels.some((l) => PREP_LABELS.test(l));
    if ((test(idx.raidprep, text) || (prepLabel && PREP_EFFECT.test(text))) && !CRAFT_NOISE.test(text) && !quest) areas.add("raidprep");
    if (test(idx.gearfinder, text) && !quest) areas.add("gearfinder");
    if (test(idx.enchants, text) && !ENCHANT_NOISE.test(text)) areas.add("enchants");
    if (test(idx.phase, line.text)) areas.add("phase");
    // Boss abilities often share a buff's name (Thorns, Insect Swarm): no log check under a raid heading.
    if (!raidHeading && test(idx.logcheck, line.text)) areas.add("logcheck");
    if (tbc) areas.add("tbc");
    return AREAS.filter((a) => areas.has(a));
}

module.exports = { AREAS, matchAreas, isTbcLine, normalize, _wordRegex: wordRegex, _resetForTests: () => { cache = null; } };
