// Which numbers of a character sheet the setup panel shows per role (lib/wow/charStats.ts).
import { describe, expect, it } from "vitest";
import type { CharStats } from "../../../api/events/setupGear";
import { formatStat, statsForRole, STATS_SHOWN } from "../charStats";

const ALL: CharStats = {
    health: 8000, mana: 5000, stamina: 500, strength: 200, agility: 150, intellect: 120, spirit: 100, armor: 9000, defense: 380,
    attackPower: 900, rangedAttackPower: 950, spellPower: 400, manaRegen: 60, meleeCrit: 20, rangedCrit: 22, spellCrit: 14, dodge: 11, parry: 12, block: 15,
};
const keys = (role: string, classId = "") => statsForRole(ALL, role, classId).map((s) => s.key);

describe("statsForRole", () => {
    it("picks what says something about the role", () => {
        expect(keys("tank")).toEqual(["health", "armor", "stamina", "dodge", "parry", "block"]);
        expect(keys("healer").slice(0, 2)).toEqual(["spellPower", "manaRegen"]);
        expect(keys("melee").slice(0, 2)).toEqual(["attackPower", "meleeCrit"]);
        expect(keys("ranged", "Mage").slice(0, 2)).toEqual(["spellPower", "spellCrit"]);
        expect(keys("ranged", "Hunter").slice(0, 1)).toEqual(["rangedAttackPower"]);
        for (const role of ["tank", "healer", "melee", "ranged"]) expect(keys(role).length).toBeLessThanOrEqual(STATS_SHOWN);
    });

    it("leaves out what is not there", () => {
        expect(statsForRole({ health: 100, dodge: 0 }, "tank")).toEqual([{ key: "health", value: 100 }]);
        expect(statsForRole({}, "healer")).toEqual([]);
    });
});

it("formatStat writes percentages as such", () => {
    expect(formatStat("health", 8420)).toBe("8.420");
    expect(formatStat("dodge", 11.4)).toBe("11,4 %");
});
