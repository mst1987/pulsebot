// Judging one item's enchant for a spec (utils/gear/enchantCheck.js) and the data behind it.
const { checkEnchant, enchantInfo, enchantSource, ruleSlots } = require("../../../src/utils/gear/enchantCheck");
const { enchantTable, enchantSources } = require("../../../src/config/data/enchants");
const gameVersions = require("../../../src/config/gameVersions");

const TABLE = {
    enchants: { 1: { de: "Eins", en: "One" }, 2: { de: "Zwei", en: "Two" }, 3: { de: "Drei", en: "Three" } },
    specs: {
        "Rogue-Combat": { slots: { BACK: { best: ["1"], ok: ["2"], later: ["3"] }, MAIN_HAND: { best: ["1"] }, OFF_HAND_WEAPON: { best: ["2"] }, SHOULDER: { best: ["1"] }, HEAD: { best: ["1"] }, HANDS: { best: [], later: ["3"] } } },
        "Rogue-Subtlety": { slots: { BACK: { best: ["9"] }, TWO_HAND: { best: ["3"] } } },
    },
};
const WHO = { classId: "Rogue", specKey: "Rogue-Combat" };
const check = (slot, enchantId, kind, who = WHO) => checkEnchant(TABLE, { slot, enchantId, kind }, who);

describe("enchantSource", () => {
    const sources = { 1: { spell: 11 }, 2: { item: 22 }, 3: { WRIST: { spell: 33 }, OFF_HAND_SHIELD: { spell: 34 } } };

    it("names the spell or the item, per slot where one enchant has several", () => {
        expect(enchantSource(sources, 1, "CHEST")).toEqual({ spell: 11 });
        expect(enchantSource(sources, "2", "HEAD")).toEqual({ item: 22 });
        expect(enchantSource(sources, 3, "WRIST")).toEqual({ spell: 33 });
        expect(enchantSource(sources, 3, "CHEST")).toBeNull();
        expect(enchantSource(sources, 9, "CHEST")).toBeNull();
        expect(enchantSource(null, 1, "CHEST")).toBeNull();
    });

    it("knows a source for every enchant Forever's table recommends", () => {
        const table = enchantTable("forever");
        const sources2 = enchantSources("forever");
        const missing = [];
        for (const [spec, { slots }] of Object.entries(table.specs)) {
            for (const [slot, rule] of Object.entries(slots)) {
                for (const id of rule.best || []) if (!sources2[id]) missing.push(`${spec} ${slot} ${id}`);
            }
        }
        expect(missing).toEqual([]);
        expect(enchantSources("tbc")).toBeNull();
    });
});

describe("checkEnchant", () => {
    it("tells best, ok, weak and missing apart and names the better one", () => {
        expect(check("BACK", 1)).toMatchObject({ status: "best", better: [] });
        expect(check("BACK", "2")).toMatchObject({ status: "ok", better: [] });
        expect(check("BACK", 77)).toMatchObject({ status: "weak", better: ["1"], enchantId: "77" });
        expect(check("BACK", null)).toMatchObject({ status: "missing", better: ["1"] });
        expect(check("BACK", 0)).toMatchObject({ status: "missing" });
    });

    it("takes an enchant that is not to be had yet as best once worn, and never asks for it", () => {
        expect(check("BACK", 3).status).toBe("best");
        expect(check("HANDS", 3).status).toBe("best");
        expect(check("HANDS", null).status).toBe("na");
        expect(check("HANDS", 1).status).toBe("na");
    });

    it("judges nothing without a rule, and no missing resistance on the shoulders", () => {
        expect(check("FINGER_1", null).status).toBe("na");
        expect(check("SHOULDER", null).status).toBe("na");
        expect(check("SHOULDER", 1).status).toBe("best");
        expect(check("HEAD", null)).toMatchObject({ status: "missing", extra: true });
        expect(checkEnchant(null, { slot: "BACK" }, WHO).status).toBe("na");
    });

    it("knows the hands by what is in them", () => {
        expect(ruleSlots("MAIN_HAND", "twoHand")).toEqual(["TWO_HAND"]);
        expect(ruleSlots("MAIN_HAND")).toEqual(["MAIN_HAND", "TWO_HAND"]);
        expect(check("OFF_HAND", 2, "offWeapon").status).toBe("best");
        expect(check("OFF_HAND", null, "offWeapon").status).toBe("missing");
        expect(check("OFF_HAND", null, "shield").status).toBe("na");
        // a log does not say what it is: an orb without an enchant is no finding
        expect(check("OFF_HAND", null).status).toBe("na");
    });

    it("is right with any spec of the class when the spec is not known", () => {
        const who = { classId: "Rogue", specKey: "" };
        expect(check("BACK", 1, "", who).status).toBe("best");
        expect(check("BACK", 9, "", who).status).toBe("best");
        expect(check("BACK", 9).status).toBe("weak");
    });

    it("enchantInfo names it in both languages", () => {
        expect(enchantInfo(TABLE, 2)).toEqual({ id: "2", label: "Zwei", labelEn: "Two", icon: "" });
        expect(enchantInfo({ enchants: { 7: { de: "S", en: "S", icon: "inv_misc_orb_01" } } }, 7).icon).toBe("inv_misc_orb_01");
        expect(enchantInfo(TABLE, 99)).toBeNull();
    });
});

describe("the data of WoW Forever", () => {
    const table = enchantTable("forever");

    it("has rules for every spec of the version and only for these", () => {
        const specs = gameVersions.rulesFor("forever").classes.flatMap((c) => c.specs.map((s) => `${c.id}-${s.id}`));
        expect(Object.keys(table.specs).sort()).toEqual(specs.sort());
    });

    it("knows every enchant it recommends, each in one list only", () => {
        for (const [key, spec] of Object.entries(table.specs)) {
            expect(spec.source).toMatch(/^https:/);
            for (const [slot, r] of Object.entries(spec.slots)) {
                const ids = [...(r.best || []), ...(r.ok || []), ...(r.later || [])];
                expect([key, slot, ids.filter((id) => !table.enchants[id])]).toEqual([key, slot, []]);
                expect([key, slot, new Set(ids).size]).toEqual([key, slot, ids.length]);
            }
        }
    });

    it("has a WoW icon for every enchant it recommends", () => {
        const recommended = new Set(Object.values(table.specs).flatMap((spec) => Object.values(spec.slots)
            .flatMap((r) => [...(r.best || []), ...(r.ok || []), ...(r.later || [])])));
        expect([...recommended].filter((id) => !/^[a-z0-9_]+$/.test(table.enchants[id].icon || ""))).toEqual([]);
    });

    it("judges a rogue's gear as the guide does", () => {
        const at = (slot, enchantId, kind) => checkEnchant(table, { slot, enchantId, kind }, WHO).status;
        expect([at("MAIN_HAND", 1900, "oneHand"), at("CHEST", 1891), at("BACK", 7667), at("BACK", 849), at("WRIST", null), at("FINGER_1", null)])
            .toEqual(["best", "best", "best", "weak", "missing", "na"]);
    });

    it("is there for Forever only", () => {
        expect(enchantTable("tbc")).toBeNull();
        expect(enchantTable("")).toBeNull();
    });
});
