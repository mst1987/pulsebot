// The enchant check over a whole character (services/characters/gearEnchants.js), on Forever's real data.
const { gearEnchants } = require("../../../src/services/characters/gearEnchants");

const item = (slot, enchantId, over = {}) => ({ slot, itemId: 1, kind: "", enchantId, enchants: enchantId ? [`Enchant ${enchantId}`] : [], ...over });
const GEAR = [
    item("CHEST", "1891"),
    item("BACK", "849"),
    item("WRIST", null),
    item("FINGER_1", null),
    item("MAIN_HAND", "1900", { kind: "oneHand" }),
    item("TABARD", null, { kind: "none" }),
];

describe("gearEnchants", () => {
    it("lists the judged items in the gear's order and counts them", () => {
        const r = gearEnchants(GEAR, "forever", "Rogue-Combat");
        expect(r.items.map((i) => [i.slot, i.status])).toEqual([["CHEST", "best"], ["BACK", "weak"], ["WRIST", "missing"], ["MAIN_HAND", "best"]]);
        expect([r.missing, r.weak, r.good]).toEqual([1, 1, 2]);
    });

    it("names what is on the item, and what to take only where there is something to do", () => {
        const [chest, back, wrist] = gearEnchants(GEAR, "forever", "Rogue-Combat").items;
        expect(chest).toMatchObject({ name: "Enchant 1891", better: [] });
        expect(back.name).toBe("Enchant 849");
        expect(wrist.name).toBe("");
        for (const i of [back, wrist]) {
            expect(i.better.length).toBeGreaterThan(0);
            for (const b of i.better) expect(b).toEqual({ id: expect.any(String), label: expect.any(String), labelEn: expect.any(String), icon: expect.stringMatching(/^[a-z0-9_]+$/) });
        }
    });

    it("has nothing to say without enchant data, a class, or gear", () => {
        expect(gearEnchants(GEAR, "tbc", "Rogue-Combat")).toBeNull();
        expect(gearEnchants(GEAR, "forever", "")).toBeNull();
        expect(gearEnchants([], "forever", "Rogue-Combat")).toBeNull();
        expect(gearEnchants(null, "forever", "Rogue-Combat")).toBeNull();
        expect(gearEnchants([item("FINGER_1", null)], "forever", "Rogue-Combat")).toBeNull();
    });
});
