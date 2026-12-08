// scripts/forever-items/formulas.js: stats, armor and weapon damage the client computes from DB2 tables.
const { SLOT, statValues, armorOf, weaponOf } = require("../../../scripts/forever-items/formulas");

const map = (entries) => new Map(entries);
const t = {
    rpp: map([[100, { Good_0: "50", Superior_0: "60", Superior_2: "40", Superior_4: "20", Epic_0: "80" }]]),
    armTot: map([[100, { Cloth: "100", Leather: "200", Mail: "300", Plate: "400" }]]),
    armQ: map([[100, { Qualitymod_3: "1.5" }]]),
    armLoc: map([[1, { Clothmodifier: "0.8", Platemodifier: "0.9" }], [5, { Platemodifier: "1.2" }], [16, { Clothmodifier: "0.5" }]]),
    shield: map([[100, { Quality_3: "1234.4" }]]),
    dmg: {
        one: map([[100, { Quality_3: "40" }]]),
        two: map([[100, { Quality_3: "60.456" }]]),
        oneC: map([[100, { Quality_3: "20" }]]),
        twoC: map([[100, { Quality_3: "30" }]]),
        wand: map([[100, { Quality_3: "70" }]]),
        thrown: map([[100, { Quality_3: "35" }]]),
    },
};
const sparse = (over = {}) => ({
    ItemLevel: 100, OverallQualityID: 3, StatModifier_bonusStat: [], StatPercentEditor: [], ItemDelay: 0,
    DmgVariance: 0.4, Flags: [0, 0, 0, 0, 0], ...over,
});

describe("SLOT", () => {
    it("maps robes to chest and keeps shirt/tabard for the filter", () => {
        expect([SLOT[5], SLOT[20], SLOT[4], SLOT[19], SLOT[18]]).toEqual(["chest", "chest", "shirt", "tabard", undefined]);
    });
});

describe("statValues", () => {
    it("shares the slot budget of quality and slot by the stat percentages", () => {
        const s = sparse({ StatModifier_bonusStat: [7, 4, 7, -1, 999], StatPercentEditor: [5000, 2500, 1000, 4000, 0] });
        expect(statValues(s, 1, t)).toEqual({ stamina: 36, strength: 15 });
        expect(statValues(sparse({ StatModifier_bonusStat: [7], StatPercentEditor: [10000] }), 11, t)).toEqual({ stamina: 40 });
    });

    it("takes the ranged column for thrown, wands and bows, column 0 for shirt and tabard", () => {
        const one = sparse({ StatModifier_bonusStat: [3], StatPercentEditor: [10000] });
        expect([25, 26, 15].map((inv) => statValues(one, inv, t))).toEqual([{ agility: 20 }, { agility: 20 }, { agility: 20 }]);
        expect([4, 19].map((inv) => statValues(one, inv, t))).toEqual([{ agility: 60 }, { agility: 60 }]);
    });

    it("names unknown stats stat_<id> and returns nothing without a budget row", () => {
        expect(statValues(sparse({ StatModifier_bonusStat: [135], StatPercentEditor: [10000] }), 1, t)).toEqual({ stat_135: 60 });
        expect(statValues(sparse({ ItemLevel: 1, StatModifier_bonusStat: [7], StatPercentEditor: [10000] }), 1, t)).toEqual({});
    });
});

describe("armorOf", () => {
    it("computes plate, robes, cloaks and shields", () => {
        expect(armorOf(sparse(), { ClassID: 4, SubclassID: 4 }, 1, t)).toBe(540);
        expect(armorOf(sparse(), { ClassID: 4, SubclassID: 4 }, 20, t)).toBe(720);
        expect(armorOf(sparse(), { ClassID: 4, SubclassID: 1 }, 16, t)).toBe(75);
        expect(armorOf(sparse(), { ClassID: 4, SubclassID: 6 }, 14, t)).toBe(1234);
    });

    it("gives no armor to weapons, jewelry or missing rows", () => {
        expect(armorOf(sparse(), { ClassID: 2, SubclassID: 7 }, 13, t)).toBe(0);
        expect(armorOf(sparse(), { ClassID: 4, SubclassID: 0 }, 11, t)).toBe(0);
        expect(armorOf(sparse(), { ClassID: 4, SubclassID: 4 }, 2, t)).toBe(0);
        expect(armorOf(sparse({ ItemLevel: 1 }), { ClassID: 4, SubclassID: 4 }, 1, t)).toBe(0);
        expect(armorOf(sparse({ ItemLevel: 1 }), { ClassID: 4, SubclassID: 6 }, 14, t)).toBe(0);
    });
});

describe("weaponOf", () => {
    it("computes damage, speed and dps from the damage table of the weapon type", () => {
        expect(weaponOf(sparse({ ItemDelay: 2000 }), { ClassID: 2, SubclassID: 7 }, t)).toEqual({ min: 64, max: 96, speed: 2, dps: 40 });
        expect(weaponOf(sparse({ ItemDelay: 3500 }), { ClassID: 2, SubclassID: 8 }, t)).toMatchObject({ speed: 3.5, dps: 60.46 });
        expect(weaponOf(sparse({ ItemDelay: 2000, Flags: [0, 0x200, 0, 0, 0] }), { ClassID: 2, SubclassID: 15 }, t).dps).toBe(20);
        expect(weaponOf(sparse({ ItemDelay: 2000, Flags: [0, 0x200, 0, 0, 0] }), { ClassID: 2, SubclassID: 10 }, t).dps).toBe(30);
        expect(weaponOf(sparse({ ItemDelay: 1500 }), { ClassID: 2, SubclassID: 19 }, t).dps).toBe(70);
        expect(weaponOf(sparse({ ItemDelay: 1500 }), { ClassID: 2, SubclassID: 16 }, t).dps).toBe(35);
        expect(weaponOf(sparse({ ItemDelay: 2800 }), { ClassID: 2, SubclassID: 3 }, t).dps).toBe(60.46);
    });

    it("is null for armor, items without speed and missing rows", () => {
        expect(weaponOf(sparse({ ItemDelay: 2000 }), { ClassID: 4, SubclassID: 6 }, t)).toBeNull();
        expect(weaponOf(sparse(), { ClassID: 2, SubclassID: 7 }, t)).toBeNull();
        expect(weaponOf(sparse({ ItemDelay: 2000, ItemLevel: 1 }), { ClassID: 2, SubclassID: 7 }, t)).toBeNull();
    });
});
