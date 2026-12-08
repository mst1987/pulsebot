// The Gear Finder (WoW Forever, docs/gear-finder.md): which items of the uploaded item file a
// class can wear, and what one of the caller's own characters wears right now.
// The API contract is at web/apiRoutes/roster/gearFinder.js.
const profiles = require("../../stores/roster/raiderProfileStore");
const foreverItems = require("../../stores/loot/foreverItemsStore");
const { pickCharacter, specsOfCharacter } = require("./raidPrep");
const { characterSheet } = require("./characterArmory");
const { versionLinks } = require("../versions/versionSettings");
const { rulesFor } = require("../../config/gameVersions");
const closedSources = require("../../config/data/foreverClosedSources.json");
const { str } = require("../../utils/text");

const VERSION = "forever";

/**
 * The group of every item that only comes from content the version has not opened yet:
 * item id -> group key ("aq40"). Built from the version's `closedSources` (its phase) and the
 * researched item lists of those groups.
 * @param {string[]} [closed] the closed groups, the version's phase by default
 * @param {object} [lists] `{ groups: { <key>: { itemIds } } }`
 */
function closedIndex(closed = (rulesFor(VERSION) || {}).closedSources || [], lists = closedSources) {
    const index = new Map();
    for (const key of closed) {
        const group = lists.groups && lists.groups[key];
        for (const id of (group && group.itemIds) || []) index.set(Number(id), key);
    }
    return index;
}

const CLOSED = closedIndex();
// Items that never came into the game (placeholders, game-master items): never listed.
const UNUSED = new Set((closedSources.unused || []).map(Number));

// Item classes and subclasses of the client's item tables (ItemClass/ItemSubClass).
const ARMOR = 4;
const WEAPON = 2;
// Armour of these slots counts whatever its material: cloaks are cloth, the rest has none.
const ANY_MATERIAL = new Set(["back", "neck", "finger", "trinket"]);
const NEVER = new Set(["shirt", "tabard"]);

// Per class: its bit in the item's AllowableClass mask and the armour and weapon subclasses it
// may use. Warrior source: wago.tools build 1.60.1.71309 (SkillRaceClassInfo, SkillLine) and
// the Warcraft Tavern guide for WoW Forever. Armour: cloth 1, leather 2, mail 3, shield 6 from
// level 1, plate 4 from level 40; not the relics 7/8/9. Weapons: axes 0/1, maces 4/5,
// swords 7/8, daggers 15, thrown 16 from the start, polearms 6 from level 20, staves 10,
// fist weapons 13, bows 2, guns 3, crossbows 18 from a trainer; not: 9 glaives (absent in
// Forever), 11/12 exotic, 14 misc, 17 spear, 19 wand, 20 fishing pole.
const CLASSES = {
    warrior: {
        mask: 1,
        armor: new Set([1, 2, 3, 4, 6]),
        weapons: new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 13, 15, 16, 18]),
    },
};

/** Whether `item` is a piece a character of `cls` (an entry of CLASSES) can wear. */
function wearable(item, cls) {
    if (!item || !item.slot || NEVER.has(item.slot) || !(item.q >= 2)) return false;
    const mask = Number(item.classes);
    if (mask !== -1 && mask !== 0 && Number.isFinite(mask) && !(mask & cls.mask)) return false;
    if (item.cls === ARMOR) return cls.armor.has(item.sub) || ANY_MATERIAL.has(item.slot);
    if (item.cls === WEAPON) return cls.weapons.has(item.sub);
    return false;
}

const pickText = (t) => ({ en: str(t && t.en), de: str(t && t.de) });

/**
 * An item as the API hands it on: the contract's fields only, copied out of the frozen cache.
 * `closed` (the group's key) marks an item that only comes from content not open yet.
 */
function itemOut(item, closed = CLOSED) {
    const group = closed.get(Number(item.id));
    return {
        ...(group ? { closed: group } : {}),
        id: item.id,
        name: pickText(item.name),
        slot: item.slot,
        inv: item.inv,
        cls: item.cls,
        sub: item.sub,
        ilvl: item.ilvl,
        q: item.q,
        reqLevel: item.reqLevel,
        icon: item.icon || "",
        set: item.set || 0,
        stats: { ...(item.stats || {}) },
        armor: item.armor || 0,
        weapon: item.weapon ? { ...item.weapon } : null,
        effects: (item.effects || []).map((e) => ({
            cat: e.cat,
            value: e.value,
            unit: e.unit,
            proc: !!e.proc,
            conditional: !!e.conditional,
            asStat: !!e.asStat,
            text: pickText(e.text),
        })),
    };
}

/** Whether the Gear Finder knows this class (lower case, "warrior"). */
function knownClass(className) {
    return Object.prototype.hasOwnProperty.call(CLASSES, str(className).toLowerCase());
}

// payload per (uploaded document, class): the list is built once per upload, not per request
const cache = new WeakMap();

/**
 * The wearable items of a class: `{ build, uploadedAt, items }`, `{ build: null, uploadedAt: null, items: [] }`
 * without an upload, null for a class the Gear Finder does not know. The same object for the same upload -
 * callers must not change it.
 */
function itemsFor(className) {
    const key = str(className).toLowerCase();
    if (!knownClass(key)) return null;
    const doc = foreverItems.peekData();
    if (!doc) return { build: null, uploadedAt: null, items: [] };
    let perClass = cache.get(doc);
    if (!perClass) {
        perClass = {};
        cache.set(doc, perClass);
    }
    if (!perClass[key]) {
        const cls = CLASSES[key];
        perClass[key] = {
            build: doc.build,
            uploadedAt: doc.uploadedAt,
            items: doc.items.filter((item) => !UNUSED.has(Number(item.id)) && wearable(item, cls)).map((item) => itemOut(item)),
        };
    }
    return perClass[key];
}

// The armory's slot names; the hands and the ranged slot take the slot of the item they hold
// (a two-hander in MAIN_HAND is "twohand"), the rest have one name. Shirt and tabard are left out.
const SLOT_OF = {
    HEAD: "head", NECK: "neck", SHOULDER: "shoulder", BACK: "back", CHEST: "chest",
    WRIST: "wrist", HANDS: "hands", WAIST: "waist", LEGS: "legs", FEET: "feet",
    FINGER_1: "finger", FINGER_2: "finger", TRINKET_1: "trinket", TRINKET_2: "trinket",
};
const FROM_ITEM = { MAIN_HAND: "mainhand", OFF_HAND: "offhand", RANGED: "ranged" };
// Which hand a weapon slot is: the item slot alone loses it (a one-hander can sit in either hand).
const HAND_OF = { MAIN_HAND: "main", OFF_HAND: "off", RANGED: "ranged" };

/** The hand of one armory entry ("main", "off", "ranged"), or "" for the armour slots. */
const handOf = (armorySlot) => HAND_OF[str(armorySlot).toUpperCase()] || "";

/** The Gear Finder slot of one armory entry, or "" for a slot it does not show. */
function slotOf(armorySlot, itemId) {
    const name = str(armorySlot).toUpperCase();
    if (SLOT_OF[name]) return SLOT_OF[name];
    if (!FROM_ITEM[name]) return "";
    const item = foreverItems.itemById(itemId);
    return (item && item.slot) || FROM_ITEM[name];
}

/**
 * What one of the caller's own Forever characters wears (contract at apiRoutes/roster/gearFinder.js).
 * @returns {Promise<object>} `{ error }` (no_character, unknown_character, not_forever) or the answer
 */
async function equippedFor(userId, { characterKey = "", guildId = "", now = Date.now() } = {}) {
    const profile = profiles.getProfile(str(userId));
    let character;
    if (characterKey) {
        const picked = pickCharacter(profile, { characterKey });
        if (picked.error) return { error: picked.error };
        ({ character } = picked);
    } else {
        // without a choice: the first Forever character, not the first of the caller's main version
        character = profiles.firstCharacter(profile, "", { preferVersion: VERSION });
        if (!character) return { error: "no_character" };
    }
    const versionId = profiles.characterVersion(character.versionId);
    if (versionId !== VERSION) return { error: "not_forever" };
    const sheet = await characterSheet(character.name, versionId, { realm: character.realm || "", guildId, now });
    const equipped = [];
    for (const g of sheet.gear || []) {
        const itemId = Number(g && g.itemId);
        if (!itemId) continue;
        const slot = slotOf(g.slot, itemId);
        if (!slot) continue;
        const entry = { slot, itemId, enchant: str((g.enchants && g.enchants[0]) || "") };
        const hand = handOf(g.slot);
        if (hand) entry.hand = hand;
        equipped.push(entry);
    }
    return {
        character: {
            key: character.key, name: character.name, className: character.className, versionId,
            specs: specsOfCharacter(character),
        },
        sheet: { state: sheet.state, armoryUrl: sheet.armoryUrl, checkedAt: sheet.fetchedAt || now },
        equipped,
        // the version's Wowhead section ("" while its Wowhead links are off): the item names link
        // there and Wowhead's widget (power.js) shows its item tooltip on them
        wowheadPath: versionLinks(VERSION, { guildId }).wowheadPath || "",
    };
}

module.exports = { itemsFor, equippedFor, knownClass, wearable, itemOut, slotOf, handOf, closedIndex, CLASSES };
