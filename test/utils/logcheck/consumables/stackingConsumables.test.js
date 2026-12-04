// Consumables where elixirs stack (Forever): src/utils/logcheck/consumables/stackingConsumables.js.
const { stackingPlayer, weaponState } = require("../../../../src/utils/logcheck/consumables/stackingConsumables");
const { consumableTable } = require("../../../../src/config/data/consumables");

const table = consumableTable("forever");
const FIGHTS = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }];
// bands are simply the ids of the fights the aura was up in
const fightsOf = (bands, fights) => new Set(fights.map((f) => f.id).filter((id) => bands.includes(id)));
const aura = (guid, bands, over = {}) => ({ guid, bands, ...over });
const warrior = (over = {}) => ({ name: "Brokk", type: "Warrior", icon: "Warrior-Fury", gear: [], ...over });
const row = (player, auras, icons = {}) => stackingPlayer(table, player, auras, FIGHTS, fightsOf, icons);

describe("stackingPlayer", () => {
    it("counts a flask or a single elixir as buffed", () => {
        const r = row(warrior(), [aura(1293742, [1, 2]), aura(11405, [3]), aura(99, [1, 2, 3, 4])]);
        expect(r).toMatchObject({ name: "Brokk", type: "Warrior", flask: 50, elixir: 25, buffed: 75, food: 0 });
    });

    it("counts two elixirs of one stat once per fight, of different stats both", () => {
        // strength twice, agility once, in every fight
        const r = row(warrior(), [aura(11405, [1, 2, 3, 4]), aura(10667, [1, 2, 3, 4]), aura(17538, [1, 2, 3, 4])]);
        expect(r.elixirAvg).toBe(2);
        expect(r.buffed).toBe(100);
    });

    it("takes a food it does not know by its name, and judges nothing about it", () => {
        for (const name of ["Well Fed", "Satt"]) {
            const r = row(warrior(), [aura(123456, [1, 2, 3, 4], { name })]);
            expect(r).toMatchObject({ food: 100, wrong: [] });
        }
    });

    it("measures against the fights the raider was in", () => {
        // in two of four fights, both with a flask
        expect(row(warrior(), [aura(99, [1, 2]), aura(17626, [1, 2])]).flask).toBe(100);
        expect(row(warrior(), [])).toMatchObject({ flask: 0, elixir: 0, buffed: 0, food: 0, elixirAvg: 0 });
    });

    it("names a flask and a food the spec's guides do not, with the better one", () => {
        const mage = { name: "Ayla", type: "Mage", icon: "Mage-Fire", gear: [] };
        expect(row(mage, [aura(17626, [1]), aura(1249519, [1])]).wrong).toEqual([
            { kind: "flask", name: "Fläschchen der Titanen", better: "Fläschchen mit oberster Macht" },
            { kind: "food", name: "Machtfischsteak", better: "Gebackener Lachs" },
        ]);
        // named second by the guides: fine
        expect(row(warrior(), [aura(17626, [1]), aura(25661, [1])]).wrong).toEqual([]);
    });

    it("names one only if it was up in at least half of the raider's boss fights", () => {
        const mage = { name: "Ayla", type: "Mage", icon: "Mage-Fire", gear: [] };
        const kinds = (...auras) => row(mage, [aura(99, [1, 2, 3, 4]), ...auras]).wrong.map((w) => w.kind);
        expect(kinds(aura(17626, [1]), aura(1249519, [4]))).toEqual([]);
        expect(kinds(aura(17626, [1, 2]), aura(1249519, [4]))).toEqual(["flask"]);
        // the same aura listed twice counts each fight once
        expect(kinds(aura(17626, [1]), aura(17626, [1]))).toEqual([]);
        expect(kinds(aura(17626, [1]), aura(17626, [2]))).toEqual(["flask"]);
    });

    it("never calls the resistance flask wrong, nor anything of a spec without a rule", () => {
        const all = [aura(17629, [1]), aura(17628, [1])];
        expect(row({ name: "A", type: "Mage", icon: "Mage-Fire" }, all).wrong).toEqual([]);
        for (const icon of ["Rogue-Combat", "Priest-Discipline", "Mage", undefined]) {
            expect(row({ name: "A", type: "Mage", icon }, [aura(17626, [1]), aura(1249519, [1])]).wrong).toEqual([]);
        }
    });

    it("collects one icon per column", () => {
        const icons = {};
        row(warrior(), [aura(17626, [1], { abilityIcon: "f.jpg" }), aura(17628, [1], { abilityIcon: "f2.jpg" }), aura(11405, [1], { abilityIcon: "e.jpg" }), aura(5, [1], { name: "Satt", abilityIcon: "w.jpg" })], icons);
        expect(icons).toEqual({ flask: "f.jpg", battle: "e.jpg", food: "w.jpg" });
    });
});

describe("weaponState", () => {
    const weapon = (over = {}) => [{ slot: 15, id: 19019, ...over }];

    it("says whether the main hand carries oil, stone or poison", () => {
        expect(weaponState({ type: "Rogue", gear: weapon({ temporaryEnchant: 2506 }) })).toBe(true);
        expect(weaponState({ type: "Rogue", gear: weapon() })).toBe(false);
        expect(weaponState({ type: "Rogue", gear: weapon({ temporaryEnchant: "0" }) })).toBe(false);
    });

    it("says nothing without a weapon, or of a hunter's bare one", () => {
        expect(weaponState({ type: "Rogue" })).toBeNull();
        expect(weaponState({ type: "Rogue", gear: [{ slot: 15, id: 0 }] })).toBeNull();
        expect(weaponState({ type: "Hunter", gear: weapon() })).toBeNull();
        expect(weaponState({ type: "Hunter", gear: weapon({ temporaryEnchant: 2506 }) })).toBe(true);
    });
});
