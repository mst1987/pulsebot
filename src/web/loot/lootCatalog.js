// Which items can drop in which raid — the pick list behind "Item nachtragen".
//
// A loot import knows what dropped because the export says so. Adding a piece
// by hand has to work the other way round: the raid lead picks a raid, a boss
// and an item, and the only trustworthy list of what is even possible there is
// the drop table the loot classifier already uses (config/data/tbcContent.js's
// RAID_LOOT), named by config/data/tbcLootNames.js. Offering a free Wowhead search
// instead would let a Karazhan night be credited with a Sunwell weapon.
// WoW Forever has its own table (config/data/forever/foreverLoot.js); a Forever
// raid is offered only its drops, a TBC raid only TBC's.
//
// The catalogue is static data, so it is built once and reused; the picker
// filters it client-side (a raid is 30-200 items — small enough to hand over in
// one response, and searching it then costs no round trip).
const { CONTENTS, RAID_LOOT, contentsForText: tbcContentsForText, tier, bossOrder } = require("../../config/data/tbcContent");
const { RAID_ITEMS } = require("../../config/data/tbcLootNames");
const { iconUrl, itemLink } = require("../../utils/loot/wowhead");
const foreverLoot = require("../../config/data/forever/foreverLoot");
const { contentsOf, contentsForText } = require("../../config/data/raidContent");
const { versionLinks } = require("../../services/versions/versionSettings");
const foreverItemsStore = require("../../stores/loot/foreverItemsStore");

const FOREVER = "forever";

// Bosses sort in the order the raid actually meets them (BOSS_ORDER in
// config/data/tbcContent.js), with the non-encounter buckets last: the timed chest,
// "Trash" and the nameless one ("" — an item no single kill can be pinned on).
// Whoever fills this in walked the instance an hour ago and reads the list that
// way, so alphabetical order — Gurtogg Bloodboil ahead of the Black Temple's
// first boss — is exactly wrong. Within one boss, the items sort by name.
function byBossThenName(contentId) {
    return (a, b) => bossOrder(contentId, a.boss) - bossOrder(contentId, b.boss)
        || a.boss.localeCompare(b.boss)
        || a.name.localeCompare(b.name);
}

/**
 * Every drop of one raid as the picker renders it. An id the name table doesn't
 * know keeps its id as the label rather than being dropped — it is still a
 * legitimate pick, it just looks unfinished until the names are regenerated.
 * @param {string} contentId
 * @returns {{id:number, name:string, iconUrl:string, itemLink:string, quality:number|null, boss:string}[]}
 */
function itemsForContent(contentId) {
    const byBoss = RAID_LOOT[String(contentId || "")] || null;
    if (!byBoss) return [];
    const items = [];
    for (const [boss, ids] of Object.entries(byBoss)) {
        for (const rawId of ids) {
            const id = Number(rawId);
            const meta = RAID_ITEMS[id] || null;
            items.push({
                id,
                name: meta ? meta[0] : `Item ${id}`,
                iconUrl: meta ? iconUrl(meta[1]) : "",
                itemLink: itemLink(id),
                quality: meta ? meta[2] : null,
                boss,
            });
        }
    }
    return items.sort(byBossThenName(contentId));
}

let cached = null;

/**
 * The full catalogue of a game version: every raid with its drops, in release
 * order. Forever has its own table (config/data/forever/foreverLoot.js); every
 * other version gets TBC's, as before Forever had one.
 * @param {string} [versionId]
 * @returns {{id:string, label:string, short:string, tier:string, tierLabel:string, items:object[]}[]}
 */
function lootCatalog(versionId) {
    if (versionId === FOREVER) return foreverCatalog();
    if (!cached) {
        cached = CONTENTS.map((c) => {
            const t = tier(c.tier);
            return {
                id: c.id,
                label: c.label,
                short: c.short,
                tier: c.tier,
                tierLabel: t ? t.label : "",
                items: itemsForContent(c.id),
            };
        });
    }
    return cached;
}

/**
 * Which raids to preselect for an event: what its loot already says it was,
 * else what its title names. The already-imported loot wins — an item id is
 * evidence, a title is a plan ("SSC/TK" nights that never left SSC are the
 * normal case). Returns [] when neither says anything, and the picker then
 * offers every raid.
 * @param {{title?:string, items?:object[]}} param0
 * @returns {string[]} content ids, in CONTENTS order
 */
function suggestedContents({ title = "", items = [], versionId = "" } = {}) {
    const order = versionId === FOREVER ? foreverCatalog().map((c) => c.id) : CONTENTS.map((c) => c.id);
    const fromLoot = new Set((items || []).map((it) => it && it.contentId).filter(Boolean));
    if (fromLoot.size) return order.filter((id) => fromLoot.has(id));
    if (versionId === FOREVER) return contentsForText(title, { versionId: FOREVER }).filter((id) => order.includes(id));
    return tbcContentsForText(title);
}

// ---- WoW Forever ----

/** The icon of a Forever item: from the Gear Finder upload (stores/loot/foreverItemsStore), else "". */
function foreverIconUrl(itemId) {
    const item = foreverItemsStore.itemById(itemId);
    return item && item.icon ? iconUrl(item.icon) : "";
}

/**
 * Every drop of one Forever raid as the picker renders it, bosses in kill order
 * (then "Trash", then ""), one row per item and boss. Names and qualities come
 * from the loot table, icons from the Gear Finder upload when there is one.
 */
function foreverItemsForContent(contentId) {
    const links = versionLinks(FOREVER);
    const seen = new Set();
    const items = [];
    for (const it of foreverLoot.itemsOf(contentId)) {
        const key = `${it.boss}|${it.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        items.push({
            id: it.id,
            name: it.name || `Item ${it.id}`,
            iconUrl: foreverIconUrl(it.id),
            itemLink: links.wowheadItem(it.id),
            quality: Number.isFinite(it.quality) ? it.quality : null,
            boss: it.boss,
        });
    }
    return items.sort((a, b) => foreverLoot.bossOrder(contentId, a.boss) - foreverLoot.bossOrder(contentId, b.boss)
        || a.name.localeCompare(b.name));
}

/**
 * The Forever catalogue: every Forever raid of the rule set the table knows,
 * in release order. Not cached - the icons follow the Gear Finder upload, and
 * a few hundred rows cost nothing to build.
 */
function foreverCatalog() {
    const known = new Set(foreverLoot.raidIds());
    return contentsOf(FOREVER).filter((c) => known.has(c.id)).map((c) => ({
        id: c.id,
        label: c.label,
        short: c.short,
        tier: "",
        tierLabel: "",
        items: foreverItemsForContent(c.id),
    }));
}

module.exports = { lootCatalog, itemsForContent, suggestedContents, foreverItemsForContent, foreverIconUrl };
