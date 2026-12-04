// Enchants of a log's gear by the table per spec (src/utils/logcheck/gear/enchantIssues.js).
const { enchantIssue, armoryEnchant, SLOT_NAMES } = require("../../../../src/utils/logcheck/gear/enchantIssues");
const { enchantTable } = require("../../../../src/config/data/enchants");

const table = enchantTable("forever");
const item = (slot, permanentEnchant) => ({ slot, id: 1000 + slot, permanentEnchant });
const fury = (...gear) => ({ name: "Brokk", type: "Warrior", icon: "Warrior-Fury", gear });
const judge = (player, it) => enchantIssue(table, player, it);

describe("enchantIssue", () => {
    it("has nothing to say about the spec's enchant", () => {
        const chest = item(4, 1891);
        expect(judge(fury(chest), chest)).toBeNull();
        expect(armoryEnchant(table, fury(chest), chest)).toEqual({ status: "ok", enchantId: "1891", reason: "" });
    });

    it("reports a missing enchant: high, medium where it comes from a librarian's or a raid's extra", () => {
        const chest = item(4);
        const head = item(0);
        expect(judge(fury(chest), chest)).toEqual({ kind: "noEnchant", label: "keine Verzauberung", severity: "high" });
        expect(judge(fury(head), head)).toEqual({ kind: "noEnchant", label: "keine Verzauberung", severity: "medium" });
        expect(armoryEnchant(table, fury(chest), chest)).toEqual({ status: "missing", enchantId: null, reason: "" });
    });

    it("reports a weak enchant with the better one", () => {
        const chest = item(4, 24);
        const issue = judge(fury(chest), chest);
        expect(issue).toMatchObject({ kind: "badEnchant", severity: "medium" });
        expect(issue.label).toMatch(/^besser: \S/);
        expect(armoryEnchant(table, fury(chest), chest)).toEqual({ status: "bad", enchantId: "24", reason: issue.label });
    });

    it("does not judge slots that carry none", () => {
        for (const slot of [3, 5, 10, 12, 18]) {
            expect(judge(fury(item(slot)), item(slot))).toBeNull();
            expect(armoryEnchant(table, fury(item(slot)), item(slot))).toEqual({ status: "na", enchantId: null, reason: "" });
        }
    });

    it("takes a main hand beside a filled off hand for a one-hander", () => {
        const main = item(15, 2646); // two-hand weapon only
        expect(judge(fury(main), main)).toBeNull();
        expect(judge(fury(main, { slot: 16, id: 0 }), main)).toBeNull();
        expect(judge(fury(main, item(16, 1900)), main)).toMatchObject({ kind: "badEnchant" });
    });

    it("maps every gear slot of a log but shirt and tabard", () => {
        expect(Object.keys(SLOT_NAMES).map(Number)).toEqual([0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]);
    });
});
