// The spec key of a Warcraft Logs player entry (src/utils/logcheck/gear/specKey.js).
const { specKeyOf } = require("../../../../src/utils/logcheck/gear/specKey");

describe("specKeyOf", () => {
    const table = { specs: { "Warrior-Fury": {} } };

    it("is the entry's icon when the table has that spec", () => {
        expect(specKeyOf(table, { icon: "Warrior-Fury" })).toBe("Warrior-Fury");
    });

    it("is empty for a bare class, an unknown spec, and nothing at all", () => {
        for (const icon of ["Warrior", "Warrior-Gladiator", "", undefined, "__proto__", "constructor"]) expect(specKeyOf(table, { icon })).toBe("");
        expect(specKeyOf(table, null)).toBe("");
        expect(specKeyOf(null, { icon: "Warrior-Fury" })).toBe("");
        expect(specKeyOf({}, { icon: "Warrior-Fury" })).toBe("");
    });
});
