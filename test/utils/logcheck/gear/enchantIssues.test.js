// Enchants of a log's gear by the table per spec (src/utils/logcheck/gear/enchantIssues.js).
const { enchantIssue, armoryEnchant, SLOT_NAMES } = require("../../../../src/utils/logcheck/gear/enchantIssues");
const { enchantTable } = require("../../../../src/config/data/enchants");

const table = enchantTable("forever");
const item = (slot, permanentEnchant) => ({ slot, id: 1000 + slot, permanentEnchant });
const fury = (...gear) => ({ name: "Brokk", type: "Warrior", icon: "Warrior-Fury", gear });
const label = (id) => table.enchants[id].de;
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
        expect(armoryEnchant(table, fury(chest), chest)).toEqual({ status: "missing", enchantId: null, reason: "", better: expect.any(String) });
    });

    it("reports a weak enchant with the better one", () => {
        const chest = item(4, 24);
        const issue = judge(fury(chest), chest);
        expect(issue).toMatchObject({ kind: "badEnchant", severity: "medium" });
        expect(issue.label).toMatch(/^besser: \S/);
        expect(armoryEnchant(table, fury(chest), chest)).toEqual({ status: "bad", enchantId: "24", reason: issue.label, better: expect.any(String) });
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

    it("names no better weapon enchant where one-hander and two-hander want different ones", () => {
        const staff = item(15, 24);
        const shaman = { name: "Ayla", type: "Shaman", icon: "Shaman-Elemental", gear: [staff] };
        expect(judge(shaman, staff)).toEqual({ kind: "badEnchant", label: "nicht die beste für diesen Spec", severity: "medium" });
        // fury wants the same on both
        expect(judge(fury(staff), staff).label).toBe(`besser: ${label(1900)}`);
    });

    describe("off hand, told by its icon", () => {
        const off = (icon, permanentEnchant) => ({ ...item(16, permanentEnchant), icon });
        const who = (type, spec, it) => ({ name: "X", type, icon: `${type}-${spec}`, gear: [item(15, 1), it] });
        const of = (type, spec, it) => judge(who(type, spec, it), it);

        it("has no verdict on a kind the spec has no rule for", () => {
            const shield = off("inv_shield_05.jpg", 7603);
            expect(of("Shaman", "Elemental", shield)).toBeNull();
            expect(armoryEnchant(table, who("Shaman", "Elemental", shield), shield)).toEqual({ status: "na", enchantId: "7603", reason: "" });
            expect(of("Shaman", "Elemental", off("inv_shield_05.jpg"))).toBeNull();
        });

        it("recommends the enchant of the same kind of item", () => {
            expect(of("Paladin", "Holy", off("inv_misc_book_01.jpg", 7660)).label).toBe(`besser: ${label(7661)}`);
            expect(of("Shaman", "Restoration", off("INV_Misc_Orb_01.jpg", 7660)).label).toBe(`besser: ${label(7661)}`);
            expect(of("Paladin", "Holy", off("inv_offhand_naxxramas_d_01.jpg", 7660)).label).toBe(`besser: ${label(7661)}`);
            expect(of("Paladin", "Holy", off("inv_shield_05.jpg", 7660)).label).toBe(`besser: ${label(7664)}`);
            for (const icon of ["inv_sword_39", "inv_axe_09", "inv_mace_25", "inv_hammer_04", "inv_weapon_shortblade_15", "inv_knife_1h_stratholme_d_03"]) {
                expect(of("Warrior", "Fury", off(`${icon}.jpg`, 24)).label).toBe(`besser: ${label(1900)}`);
            }
        });

        it("reports a missing enchant where the kind is told", () => {
            expect(of("Paladin", "Holy", off("inv_shield_05.jpg"))).toMatchObject({ kind: "noEnchant" });
            expect(of("Warrior", "Fury", off("inv_sword_39.jpg"))).toMatchObject({ kind: "noEnchant" });
        });

        it("calls nothing weak or missing where the kind stays open, but knows a right one", () => {
            for (const icon of [undefined, "", "inv_jewelry_ring_01.jpg", "inv_misc_monsterclaw_04.jpg", "inv_misc_bone_01.jpg"]) {
                expect(of("Paladin", "Holy", off(icon, 7660))).toBeNull();
                expect(of("Paladin", "Holy", off(icon))).toBeNull();
                const right = off(icon, 7661);
                expect(armoryEnchant(table, who("Paladin", "Holy", right), right).status).toBe("ok");
            }
        });
    });

    it("maps every gear slot of a log but shirt and tabard", () => {
        expect(Object.keys(SLOT_NAMES).map(Number)).toEqual([0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]);
    });
});

describe("enchantIssue on the gear of a real Forever report (test/fixtures/wcl/forever-consumables.json)", () => {
    const report = require("../../../fixtures/wcl/forever-consumables.json");
    const gear = report.players.flatMap((p) => p.gear);

    it("reads permanentEnchant as the number a log gives, and knows every enchant worn", () => {
        const enchanted = gear.filter((g) => g.permanentEnchant);
        expect(enchanted.length).toBeGreaterThan(10);
        for (const g of enchanted) {
            expect(typeof g.permanentEnchant).toBe("number");
            expect([g.permanentEnchantName, Boolean(table.enchants[String(g.permanentEnchant)])]).toEqual([g.permanentEnchantName, true]);
        }
    });

    it("calls no off hand weak whose icon it cannot tell (orbs, books, flowers ...)", () => {
        const kinds = /^inv_(shield|sword|axe|mace|hammer|knife|weapon)_/;
        for (const player of report.players) {
            const off = player.gear.find((g) => g.slot === 16);
            if (!off || kinds.test(off.icon)) continue;
            expect([off.icon, armoryEnchant(table, player, off).status]).not.toEqual([off.icon, "bad"]);
        }
    });

    it("judges a real shield as a shield", () => {
        const prot = report.players.find((p) => p.icon === "Paladin-Protection");
        const shield = prot.gear.find((g) => g.slot === 16);
        expect(shield.icon).toBe("inv_shield_20.jpg");
        const bare = { ...shield, permanentEnchant: undefined };
        expect(enchantIssue(table, { ...prot, gear: [bare] }, bare)).toMatchObject({ kind: "noEnchant" });
    });
});
