// The consumables of a version whose elixirs stack (src/config/data/consumables.js).
const { consumableTable } = require("../../../src/config/data/consumables");

const table = consumableTable("forever");

describe("config/data/consumables", () => {
    it("has a table for Forever only", () => {
        expect(table).toEqual({ auras: expect.any(Object), specs: expect.any(Object), potions: expect.any(Object) });
        for (const id of ["tbc", "classic", "", undefined, "__proto__"]) expect(consumableTable(id)).toBeNull();
    });

    it("names every aura in German and says what it is; an elixir says which stat it raises", () => {
        for (const [id, aura] of Object.entries(table.auras)) {
            expect(id).toMatch(/^\d+$/);
            expect(["flask", "elixir", "food"]).toContain(aura.kind);
            expect(aura.de).toEqual(expect.any(String));
            expect(aura.de).not.toBe("");
            if (aura.kind === "elixir") expect(aura.stat).toEqual(expect.any(String));
        }
    });

    it("recommends only auras it knows, of the right kind", () => {
        for (const [spec, rules] of Object.entries(table.specs)) {
            for (const [kind, rule] of Object.entries(rules)) {
                expect(["flask", "food"]).toContain(kind);
                for (const id of [...rule.best, ...rule.ok]) expect([spec, id, (table.auras[id] || {}).kind]).toEqual([spec, id, kind]);
            }
        }
    });

    it("judges no spec whose flask and food nothing settles", () => {
        expect(table.specs["Priest-Discipline"]).toBeUndefined();
    });

    it("judges rogues by Method.gg's natural flask, with the Flask of the Titans real rogues wear as ok", () => {
        expect(Object.keys(table.specs).filter((k) => k.startsWith("Rogue-"))).toEqual(["Rogue-Assassination", "Rogue-Combat", "Rogue-Subtlety"]);
        for (const spec of ["Rogue-Assassination", "Rogue-Combat", "Rogue-Subtlety"]) {
            expect(table.specs[spec].flask.best).toEqual(["1293740"]);
            expect(table.specs[spec].flask.ok).toContain("17626");
            expect(table.specs[spec].food.best).toEqual(["1249523"]);
        }
    });

    it("lists Forever's own potions of every rank seen in logs, each with its item", () => {
        const byId = (id) => Object.values(table.potions).find((p) => p.ids.map(String).includes(id));
        for (const [id, itemId] of [["1251924", 250935], ["1251931", 250936], ["1251932", 250937], ["1251936", 250940], ["1251937", 250941], ["1251938", 250942], ["1251940", 250943]]) {
            expect([id, byId(id) && byId(id).itemId, byId(id) && byId(id).group]).toEqual([id, itemId, "combat"]);
        }
    });

    it("puts every potion into one of the four groups, no cast twice", () => {
        const ids = Object.values(table.potions).flatMap((p) => p.ids.map(String));
        expect(new Set(ids).size).toBe(ids.length);
        expect(new Set(Object.values(table.potions).map((p) => p.group))).toEqual(new Set(["combat", "mana", "healing", "protection"]));
    });

    it("counts the Dark Rune with the Demonic one, and the healthstone in all its talent ranks", () => {
        const idsOf = (label) => Object.values(table.potions).find((p) => p.label === label).ids.map(String);
        expect(idsOf("Dämonische oder Dunkle Rune")).toEqual(["16666", "27869"]);
        expect(idsOf("Erheblicher Gesundheitsstein")).toEqual(["11732", "23476", "23477"]);
    });
});
