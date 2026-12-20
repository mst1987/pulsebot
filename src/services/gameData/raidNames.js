"use strict";

// Folds the raid and boss labels of hotfix lines onto our own Forever names, so
// the raid plan groups of the report hold one entry per instance and boss.
// Blizzard writes the same thing several ways: "The Barrow Deeps" and "Barrow
// Deeps", "Khalith" and "Khalith the Dreadspinner", curly and straight
// apostrophes. A boss decides its instance: "Onyxia" filed under the Hyjal
// heading belongs to Onyxia's Lair. Unknown names stay as written.

const forever = require("../../config/gameVersions/forever");

const QUOTES = new RegExp(`[${String.fromCharCode(0x2018, 0x2019, 0x02bc)}\`]`, "g");
const MIN_SHORT = 4;

/** Straight apostrophes, single spaces, trimmed. */
function cleanName(text) {
    return String(text || "").replace(QUOTES, "'").replace(/\s+/g, " ").trim();
}

/** Comparison key: lower case, no leading "The", no "(…)" suffix. */
function nameKey(text) {
    return cleanName(text).toLowerCase().replace(/\s*\([^)]*\)/g, "").replace(/^the /, "").trim();
}

function titleCase(text) {
    return text.replace(/(^|\s)([a-z])/g, (m, space, c) => space + c.toUpperCase());
}

/** English display name of an instance ("Onyxia's Lair", not "Onyxias Hort (Forever)"). */
function displayName(inst) {
    const zone = (inst.zoneNames || []).find((z) => / /.test(z));
    return zone ? titleCase(zone) : cleanName(inst.name).replace(/\s*\([^)]*\)/g, "");
}

let index = null;

function buildIndex() {
    const byKey = new Map();
    const bosses = [];
    for (const inst of forever.instances || []) {
        const raid = displayName(inst);
        for (const name of [inst.name, ...(inst.zoneNames || [])]) {
            const key = nameKey(name);
            if (key && !byKey.has(key)) byKey.set(key, raid);
        }
        const own = inst.bosses || [];
        const finals = (inst.finalBossNames || []).filter((n) => !own.includes(n));
        for (const name of own) bosses.push({ raid, full: name, keys: bossKeys(name) });
        for (const name of finals) bosses.push({ raid, full: inst.finalBoss || name, keys: bossKeys(name) });
    }
    return { byKey, bosses };
}

/** The full name and, for a pair ("Ravus and Darlissa"), each half. */
function bossKeys(name) {
    const keys = [nameKey(name)];
    if (/ and /.test(name)) keys.push(...name.split(/ and /).map(nameKey));
    return keys;
}

function getIndex() {
    if (!index) index = buildIndex();
    return index;
}

/** Exact name or a short form the full name starts with ("Kathris" → "Kathris the Haunted"). */
function matchesBoss(entry, key) {
    return entry.keys.some((k) => k === key || (key.length >= MIN_SHORT && (k.startsWith(`${key} `) || k.startsWith(`${key},`))));
}

function findBoss(label, raid) {
    const key = nameKey(label);
    if (!key) return null;
    const { bosses } = getIndex();
    const exact = (list) => list.find((e) => e.keys.includes(key)) || list.find((e) => matchesBoss(e, key));
    return (raid && exact(bosses.filter((e) => e.raid === raid))) || exact(bosses);
}

/**
 * Our raid and boss for a raid heading and a boss label of one hotfix line.
 * @returns {{ raid: string, boss: string }}
 */
function resolveRaidBoss(rawRaid, rawBoss) {
    const raidLabel = cleanName(rawRaid);
    const bossLabel = cleanName(rawBoss);
    const raid = getIndex().byKey.get(nameKey(raidLabel)) || null;
    if (bossLabel) {
        const hit = findBoss(bossLabel, raid);
        if (hit) return { raid: hit.raid, boss: hit.full };
        return { raid: raid || raidLabel, boss: bossLabel };
    }
    if (!raid) {
        const hit = findBoss(raidLabel, null);
        if (hit) return { raid: hit.raid, boss: hit.full };
    }
    return { raid: raid || raidLabel, boss: "" };
}

module.exports = { resolveRaidBoss, cleanName, nameKey, _resetForTests: () => { index = null; } };
