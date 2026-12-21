// The WoW Forever raid loot table (foreverRaidLoot.json): which boss of which
// Forever raid drops which item - the Forever counterpart of TBC's
// config/generated/tbcRaidLoot.json, read only for Forever (raidContent.js picks
// the table by game version; a Forever raid never reads TBC's table and back).
//
// The file is hand-researched from public loot lists (its `sources`); the bosses
// stand in kill order, then "Trash", then "" (no confirmed boss). An item two
// sources place differently is listed under both bosses, an item only one
// source knows carries `uncertain`. The boss names are those of
// config/gameVersions/forever.js (one extra Barrow boss, Umbrinoth, is in the
// table but not yet in the rule set).
const DATA = require("./foreverRaidLoot.json");
const { encounterKey } = require("../tbcContent");

/** The buckets that are no encounter, in the order they follow the bosses. */
const NON_BOSSES = ["Trash", ""];

// contentId -> [{ name, items }] (the file's order), and itemId -> [{ content, boss }]
const RAIDS = new Map(Object.entries(DATA.raids || {}).map(([id, raid]) => [id, raid.bosses || []]));
const SOURCES = new Map();
const META = new Map();
for (const [content, bosses] of RAIDS) {
    for (const boss of bosses) {
        for (const item of boss.items || []) {
            if (!SOURCES.has(item.id)) SOURCES.set(item.id, []);
            SOURCES.get(item.id).push({ content, boss: boss.name });
            if (!META.has(item.id)) META.set(item.id, item);
        }
    }
}

/** The Forever raids the table knows (instance ids of forever.js), in the file's order. */
function raidIds() {
    return [...RAIDS.keys()];
}

/** The bosses of a raid with their items, in kill order (then "Trash", then ""); [] for an unknown raid. */
function bossesOf(contentId) {
    return RAIDS.get(String(contentId || "")) || [];
}

/** Every drop of a raid as `{ ...item, boss }` (an item under two bosses comes twice). */
function itemsOf(contentId) {
    const out = [];
    for (const boss of bossesOf(contentId)) {
        for (const item of boss.items || []) out.push({ ...item, boss: boss.name });
    }
    return out;
}

/**
 * Where a boss stands in its raid: its place in the table, an unknown name after
 * every boss but before "Trash" and "".
 */
function bossOrder(contentId, boss) {
    const name = String(boss || "");
    const bosses = bossesOf(contentId);
    const at = bosses.findIndex((b) => b.name === name);
    if (at >= 0) return at;
    const nonBoss = NON_BOSSES.indexOf(name);
    return nonBoss >= 0 ? 1000 + nonBoss : 999;
}

/** The table entry of an item: { id, name, quality, slot, kind, uncertain? }, or null. */
function itemMeta(itemId) {
    return META.get(Number(itemId)) || null;
}

/** Every place an item drops: [{ content, boss }] ([] when the table does not know it). */
function sourcesForItem(itemId) {
    return SOURCES.get(Number(itemId)) || [];
}

/** The bosses (and "Trash") of one raid that drop an item - without the nameless bucket "". */
function namedSources(itemId, contentId) {
    return sourcesForItem(itemId).filter((s) => s.content === contentId && s.boss !== "").map((s) => s.boss);
}

/**
 * The drop-table entry of an item: `{ content, boss }`, the boss "" unless one
 * boss (or "Trash") of the raid is the only one listed; null for an unknown item.
 */
function sourceForItem(itemId) {
    const sources = sourcesForItem(itemId);
    if (!sources.length) return null;
    const content = sources[0].content;
    const named = namedSources(itemId, content);
    return { content, boss: named.length === 1 ? named[0] : "" };
}

/**
 * Where a Forever loot row came from, the table checked against the export.
 * The raid is the table's (the instance string only decides between two raids
 * that both list the item). The boss:
 *   - the item drops from exactly one boss (or "Trash") of that raid: that one,
 *     whatever the export says - RCLC stamps the encounter current at award time
 *     (a whole night on "The Wild King"), Gargul often none;
 *   - several bosses list it: the export's when it is one of them, else "";
 *   - only the nameless bucket lists it: the export's boss.
 * Returns null for an item the table does not know (the caller keeps the export).
 * @param {{ itemId?: number|string, boss?: string }} item
 * @param {{ instanceContent?: string }} [opts] the content the instance string names
 * @returns {{ contentId: string, boss: string }|null}
 */
function contentForLoot(item, { instanceContent = "" } = {}) {
    const it = item || {};
    const sources = sourcesForItem(it.itemId);
    if (!sources.length) return null;
    const contents = [...new Set(sources.map((s) => s.content))];
    const contentId = contents.includes(instanceContent) ? instanceContent : contents[0];
    const exported = String(it.boss || "").trim();
    const named = namedSources(it.itemId, contentId);
    if (named.length === 1) return { contentId, boss: named[0] };
    if (!named.length) return { contentId, boss: exported };
    const key = encounterKey(exported);
    const hit = named.find((b) => encounterKey(b) === key);
    return { contentId, boss: exported && hit ? hit : "" };
}

module.exports = {
    NON_BOSSES, raidIds, bossesOf, itemsOf, bossOrder, itemMeta, sourcesForItem, sourceForItem, contentForLoot,
    ABOUT: { researchedAt: DATA.researchedAt, sources: DATA.sources || [] },
};
