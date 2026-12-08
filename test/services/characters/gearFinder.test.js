// The Gear Finder (services/characters/gearFinder.js): which items a warrior can wear, what the API hands
// on of an item, and what one of the caller's own Forever characters wears. Made-up items only.
jest.mock("../../../src/services/characters/characterArmory", () => ({
    ...jest.requireActual("../../../src/services/characters/characterArmory"),
    characterSheet: jest.fn(),
}));

const profiles = require("../../../src/stores/roster/raiderProfileStore");
const foreverItems = require("../../../src/stores/loot/foreverItemsStore");
const { characterSheet } = require("../../../src/services/characters/characterArmory");
const finder = require("../../../src/services/characters/gearFinder");
const { tempStoreFile } = require("../../helpers/tempStore");

const U = "400000000000000001";
const NOW = Date.UTC(2026, 11, 8, 12, 0, 0);
const WARRIOR = finder.CLASSES.warrior;

const item = (id, over = {}) => ({
    id, name: { en: `Item ${id}`, de: `Gegenstand ${id}` }, slot: "chest", inv: 5, cls: 4, sub: 4, ilvl: 60, q: 3, reqLevel: 55,
    icon: "inv_chest_plate01", iconId: 1, classes: -1, set: 0, stats: { strength: 10 }, armor: 500, weapon: null, effects: [], ...over,
});
const upload = (items, now = 1) => foreverItems.saveUpload({ format: 3, game: "forever", build: "1.60.1.71309", items }, { by: "Admin", now });

beforeAll(() => {
    profiles.useFile(tempStoreFile("eh-profiles-gearfinder.json"));
    foreverItems.store.useFile(tempStoreFile("forever-items.json"));
});
afterAll(() => {
    profiles.useFile(null);
    foreverItems.store.useFile(null);
});
beforeEach(() => {
    jest.clearAllMocks();
    foreverItems.store.useFile(tempStoreFile("forever-items.json"));
});
afterEach(() => profiles.reset());

describe("services/characters/gearFinder", () => {
    describe("wearable (warrior)", () => {
        it.each([
            ["plate", item(1), true],
            ["a shield", item(2, { slot: "shield", sub: 6 }), true],
            ["a cloth cloak", item(3, { slot: "back", sub: 1 }), true],
            ["a neck",item(4, { slot: "neck", sub: 0 }), true],
            ["a ring", item(5, { slot: "finger", sub: 0 }), true],
            ["a trinket", item(6, { slot: "trinket", sub: 0 }), true],
            ["a sword", item(7, { slot: "onehand", cls: 2, sub: 7 }), true],
            ["a crossbow", item(8, { slot: "ranged", cls: 2, sub: 18 }), true],
            ["mail", item(9, { sub: 3 }), true],
            ["cloth on the chest", item(10, { sub: 1 }), true],
            ["leather", item(23, { sub: 2 }), true],
            ["a libram", item(24, { slot: "relic", sub: 7 }), false],
            ["an idol", item(25, { slot: "relic", sub: 8 }), false],
            ["a totem", item(26, { slot: "relic", sub: 9 }), false],
            ["a glaive", item(27, { slot: "onehand", cls: 2, sub: 9 }), false],
            ["a polearm", item(28, { slot: "twohand", cls: 2, sub: 6 }), true],
            ["a wand", item(11, { slot: "ranged", cls: 2, sub: 19 }), false],
            ["a fishing pole", item(12, { slot: "twohand", cls: 2, sub: 20 }), false],
            ["a held-in-off-hand item", item(13, { slot: "holdable", sub: 0 }), false],
            ["a shirt", item(14, { slot: "shirt", sub: 0 }), false],
            ["a tabard", item(15, { slot: "tabard", sub: 0 }), false],
            ["a grey item", item(16, { q: 0 }), false],
            ["a white item", item(17, { q: 1 }), false],
            ["no slot", item(18, { slot: "" }), false],
            ["a consumable", item(19, { cls: 0, sub: 0 }), false],
            ["plate for paladins only", item(20, { classes: 2 }), false],
            ["plate for warriors and paladins", item(21, { classes: 3 }), true],
            ["plate with mask 0", item(22, { classes: 0 }), true],
            ["no item", null, false],
        ])("%s: %s", (_label, value, expected) => {
            expect(finder.wearable(value, WARRIOR)).toBe(expected);
        });
    });

    describe("itemOut", () => {
        it("hands on the contract's fields only, effects reduced and flags as booleans", () => {
            const out = finder.itemOut(item(1, {
                set: 499,
                weapon: { min: 10, max: 20, speed: 2.6 },
                effects: [{ cat: "hit", value: 1, unit: "%", proc: 0, asStat: 1, spellId: 7, text: { en: "Hit +1%" } }],
            }));
            expect(out).toEqual({
                id: 1, name: { en: "Item 1", de: "Gegenstand 1" }, slot: "chest", inv: 5, cls: 4, sub: 4, ilvl: 60, q: 3, reqLevel: 55,
                icon: "inv_chest_plate01", set: 499, stats: { strength: 10 }, armor: 500, weapon: { min: 10, max: 20, speed: 2.6 },
                effects: [{ cat: "hit", value: 1, unit: "%", proc: false, conditional: false, asStat: true, text: { en: "Hit +1%", de: "" } }],
            });
            expect(out).not.toHaveProperty("iconId");
            expect(out).not.toHaveProperty("classes");
        });

        it("fills missing optional fields", () => {
            const out = finder.itemOut({ id: 2, name: { en: "X" }, slot: "neck", cls: 4, sub: 0, ilvl: 1, q: 2 });
            expect(out).toMatchObject({ name: { en: "X", de: "" }, icon: "", set: 0, stats: {}, armor: 0, weapon: null, effects: [] });
        });
    });

    describe("itemsFor", () => {
        it("knows only the warrior so far, in any case", () => {
            expect(finder.knownClass("warrior")).toBe(true);
            expect(finder.knownClass("Warrior")).toBe(true);
            expect(finder.knownClass("mage")).toBe(false);
            expect(finder.knownClass("")).toBe(false);
            expect(finder.knownClass("toString")).toBe(false);
            expect(finder.itemsFor("mage")).toBeNull();
        });

        it("answers an empty list before the first upload", () => {
            expect(finder.itemsFor("warrior")).toEqual({ build: null, uploadedAt: null, items: [] });
        });

        it("lists what the class can wear, with build and upload time", () => {
            upload([item(1), item(2, { slot: "relic", sub: 7 }), item(3, { slot: "onehand", cls: 2, sub: 7 })], 1700000000000);
            const out = finder.itemsFor("Warrior");
            expect(out.build).toBe("1.60.1.71309");
            expect(out.uploadedAt).toBe(1700000000000);
            expect(out.items.map((i) => i.id)).toEqual([1, 3]);
        });

        it("builds the list once per upload and anew after the next one", () => {
            upload([item(1)]);
            const first = finder.itemsFor("warrior");
            expect(finder.itemsFor("warrior")).toBe(first);
            upload([item(1), item(5, { slot: "legs" })], 2);
            const second = finder.itemsFor("warrior");
            expect(second).not.toBe(first);
            expect(second.items.map((i) => i.id)).toEqual([1, 5]);
        });
    });

    describe("slotOf", () => {
        it("names the fixed slots and leaves shirt and tabard out", () => {
            expect(finder.slotOf("HEAD", 1)).toBe("head");
            expect(finder.slotOf("finger_2", 1)).toBe("finger");
            expect(finder.slotOf("TRINKET_1", 1)).toBe("trinket");
            expect(finder.slotOf("SHIRT", 1)).toBe("");
            expect(finder.slotOf("TABARD", 1)).toBe("");
            expect(finder.slotOf("", 1)).toBe("");
        });

        it("takes the slot of the held item for the hands and ranged, a fallback when the file does not know it", () => {
            upload([item(10, { slot: "twohand", cls: 2, sub: 1 }), item(11, { slot: "shield", sub: 6 })]);
            expect(finder.slotOf("MAIN_HAND", 10)).toBe("twohand");
            expect(finder.slotOf("OFF_HAND", 11)).toBe("shield");
            expect(finder.slotOf("MAIN_HAND", 999)).toBe("mainhand");
            expect(finder.slotOf("OFF_HAND", 999)).toBe("offhand");
            expect(finder.slotOf("RANGED", 999)).toBe("ranged");
        });
    });

    describe("handOf", () => {
        it("names the hand of the weapon slots and nothing for armour", () => {
            expect(finder.handOf("MAIN_HAND")).toBe("main");
            expect(finder.handOf("off_hand")).toBe("off");
            expect(finder.handOf("RANGED")).toBe("ranged");
            expect(finder.handOf("HEAD")).toBe("");
            expect(finder.handOf(undefined)).toBe("");
        });
    });

    describe("equippedFor", () => {
        const addWarrior = (versionId = "forever") => {
            // Forever names have a surname, TBC names are one word
            const name = versionId === "forever" ? "Gorm Eisenfaust" : "Gorm";
            profiles.addCharacter(U, { name, className: "Warrior", specs: ["Warrior-Protection"], versionId });
            return profiles.getProfile(U).characters[0];
        };

        it("refuses without a character, for a stranger's key and for another version", async () => {
            expect(await finder.equippedFor(U, { characterKey: "forever~x" })).toEqual({ error: "no_character" });
            addWarrior();
            expect(await finder.equippedFor(U, { characterKey: "forever~somebody" })).toEqual({ error: "unknown_character" });
            profiles.reset();
            const tbc = addWarrior("tbc");
            expect(await finder.equippedFor(U, { characterKey: tbc.key })).toEqual({ error: "not_forever" });
            expect(characterSheet).not.toHaveBeenCalled();
        });

        it("without a key takes the first Forever character, even behind one of another version", async () => {
            expect(await finder.equippedFor(U)).toEqual({ error: "no_character" });
            addWarrior("tbc");
            expect(await finder.equippedFor(U)).toEqual({ error: "not_forever" });
            profiles.addCharacter(U, { name: "Hilda Sturmbart", className: "Warrior", specs: ["Warrior-Fury"], versionId: "forever" });
            characterSheet.mockResolvedValue({ state: "found", armoryUrl: "https://armory/hilda", gear: [] });
            const out = await finder.equippedFor(U, { now: NOW });
            expect(profiles.getProfile(U).characters[0].name).toBe("Gorm");
            expect(out.character).toMatchObject({ name: "Hilda Sturmbart", versionId: "forever" });
            expect(characterSheet).toHaveBeenCalledWith("Hilda Sturmbart", "forever", { realm: "", guildId: "", now: NOW });
        });

        it("answers the character, the sheet and the worn items with slot and first enchant", async () => {
            const warrior = addWarrior();
            upload([item(10, { slot: "onehand", cls: 2, sub: 7 }), item(12, { slot: "onehand", cls: 2, sub: 7 })]);
            characterSheet.mockResolvedValue({
                state: "found", armoryUrl: "https://armory/gorm", fetchedAt: 1700000000000,
                gear: [
                    { slot: "HEAD", itemId: "7938", enchants: ["+8 Stamina", "x"] },
                    { slot: "SHIRT", itemId: 45 },
                    { slot: "MAIN_HAND", itemId: 10, enchants: [] },
                    { slot: "OFF_HAND", itemId: 12 },
                    { slot: "RANGED", itemId: 999 },
                    { slot: "FINGER_1", itemId: 0 },
                    { slot: "TRINKET_2", itemId: 11 },
                ],
            });
            const out = await finder.equippedFor(U, { characterKey: warrior.key, guildId: "g1", now: NOW });
            expect(characterSheet).toHaveBeenCalledWith("Gorm Eisenfaust", "forever", { realm: "", guildId: "g1", now: NOW });
            expect(out.character).toMatchObject({ key: warrior.key, name: "Gorm Eisenfaust", className: "Warrior", versionId: "forever" });
            expect(out.character.specs.map((s) => s.key)).toContain("Warrior-Protection");
            expect(out.sheet).toEqual({ state: "found", armoryUrl: "https://armory/gorm", checkedAt: 1700000000000 });
            expect(out.equipped).toEqual([
                { slot: "head", itemId: 7938, enchant: "+8 Stamina" },
                // a one-hander in either hand: only `hand` tells them apart
                { slot: "onehand", hand: "main", itemId: 10, enchant: "" },
                { slot: "onehand", hand: "off", itemId: 12, enchant: "" },
                { slot: "ranged", hand: "ranged", itemId: 999, enchant: "" },
                { slot: "trinket", itemId: 11, enchant: "" },
            ]);
        });

        it("passes an unfound sheet on with no items and the check time", async () => {
            const warrior = addWarrior();
            characterSheet.mockResolvedValue({ state: "not_found", armoryUrl: "https://armory/gorm" });
            const out = await finder.equippedFor(U, { characterKey: warrior.key, now: NOW });
            expect(out.sheet).toEqual({ state: "not_found", armoryUrl: "https://armory/gorm", checkedAt: NOW });
            expect(out.equipped).toEqual([]);
        });

        it("names Forever's Wowhead section for the item links, as the version's links of the server say", async () => {
            const { versionLinks } = require("../../../src/services/versions/versionSettings");
            const warrior = addWarrior();
            characterSheet.mockResolvedValue({ state: "found", armoryUrl: "", gear: [] });
            const out = await finder.equippedFor(U, { characterKey: warrior.key, guildId: "g1", now: NOW });
            expect(typeof out.wowheadPath).toBe("string");
            expect(out.wowheadPath).toBe(versionLinks("forever", { guildId: "g1" }).wowheadPath || "");
        });
    });
});
