// The party and raid buffs of a rule set: who can bring each buff (providers),
// who profits (beneficiaries), and what a version leaves out.
const { buildBuffs, SPEC_PROVIDERS, TOTEM_BUFFS } = require("../../../src/config/gameVersions/buffs");
const { buildClasses, CLASSES } = require("../../../src/config/gameVersions/classes");
const tbc = require("../../../src/config/gameVersions/tbc");
const classic = require("../../../src/config/gameVersions/classic");
const forever = require("../../../src/config/gameVersions/forever");

const all = buildBuffs(buildClasses());
const find = (list, key) => list.find((b) => b.key === key);

describe("config/gameVersions/buffs", () => {
    it("splits the buffs by reach: auras, shouts, totems in the party, blessings and prayers raid-wide", () => {
        expect(find(all.partyBuffs, "windfury").scope).toBe("party");
        expect(find(all.partyBuffs, "bloodPact").scope).toBe("party");
        expect(find(all.raidBuffs, "kings").scope).toBe("raid");
        expect(find(all.raidBuffs, "fortitude").scope).toBe("raid");
        expect(all.partyBuffs.every((b) => b.scope === "party")).toBe(true);
        expect(all.raidBuffs.every((b) => b.scope === "raid")).toBe(true);
    });

    it("puts the two shouts and every totem element into one slot per provider", () => {
        expect(find(all.partyBuffs, "battleShout").slot).toBe("shout");
        expect(find(all.partyBuffs, "commandingShout").slot).toBe("shout");
        expect(find(all.partyBuffs, "windfury").slot).toBe("air");
        expect(find(all.partyBuffs, "strengthOfEarth").slot).toBe("earth");
        expect(find(all.partyBuffs, "manaSpring").slot).toBe("water");
        expect(find(all.partyBuffs, "trueshot").slot).toBe("");
    });

    it("lets every spec of the class provide a class buff, and only the named specs a talent buff", () => {
        expect(find(all.partyBuffs, "windfury").providers).toEqual(["Shaman-Elemental", "Shaman-Enhancement", "Shaman-Restoration"]);
        expect(find(all.partyBuffs, "trueshot").providers).toEqual(SPEC_PROVIDERS.trueshot);
        expect(find(all.partyBuffs, "vampiricTouch").providers).toEqual(["Priest-Shadow"]);
        expect(find(all.partyBuffs, "totemOfWrath").providers).toEqual(["Shaman-Elemental"]);
    });

    it("gives a buff to the roles it helps, plus the classes named for mana", () => {
        const wf = find(all.partyBuffs, "windfury");
        expect(wf.beneficiaries).toContain("Warrior-Fury");
        expect(wf.beneficiaries).toContain("Rogue-Combat");
        expect(wf.beneficiaries).not.toContain("Mage-Fire");
        const spring = find(all.partyBuffs, "manaSpring");
        expect(spring.beneficiaries).toContain("Mage-Fire");
        // a mana-using melee class profits although it is not a caster
        expect(spring.beneficiaries).toContain("Paladin-Retribution");
        expect(TOTEM_BUFFS.manaSpring.classes).toEqual(["Hunter", "Shaman", "Paladin"]);
    });

    it("leaves out what a version excludes and every buff nobody in it can bring", () => {
        const noShout = buildBuffs(buildClasses(), { exclude: ["commandingShout"] });
        expect(find(noShout.partyBuffs, "commandingShout")).toBeUndefined();
        expect(find(noShout.partyBuffs, "battleShout")).toBeDefined();

        const noShaman = buildBuffs(buildClasses(CLASSES.filter((c) => c.id !== "Shaman")));
        expect(noShaman.partyBuffs.filter((b) => b.slot === "air" || b.slot === "water" || b.slot === "earth")).toEqual([]);
        expect(find(noShaman.raidBuffs, "kings")).toBeDefined();
    });

    it("shapes every entry the same way", () => {
        for (const b of [...all.partyBuffs, ...all.raidBuffs]) {
            expect(Object.keys(b).sort()).toEqual(["beneficiaries", "icon", "key", "label", "labelEn", "providers", "scope", "slot"]);
            expect(b.providers.length).toBeGreaterThan(0);
        }
    });

    it("names every buff in English as well: the totem's, the spell's or the setup-only buff's own name", () => {
        expect(find(all.partyBuffs, "manaSpring")).toMatchObject({ label: "Totem der Manaquelle", labelEn: "Mana Spring Totem" });
        expect(find(all.partyBuffs, "trueshot").labelEn).toBe("Trueshot Aura");
        expect(find(all.partyBuffs, "vampiricTouch").labelEn).toBe("Vampiric Touch");
        // the German names the group spell, raidBuffs.js knows the single one in English
        expect(find(all.raidBuffs, "motw")).toMatchObject({ label: "Gabe der Wildnis", labelEn: "Mark of the Wild" });
        for (const b of [...all.partyBuffs, ...all.raidBuffs]) expect(b.labelEn).toMatch(/^[A-Za-z' :-]+$/);
    });

    describe("the versions built on it", () => {
        it("gives TBC every buff", () => {
            expect(tbc.id).toBe("tbc");
            expect(tbc.partyBuffs.map((b) => b.key)).toEqual(all.partyBuffs.map((b) => b.key));
            expect(tbc.raidBuffs.map((b) => b.key)).toEqual(all.raidBuffs.map((b) => b.key));
        });

        it("drops the TBC-only buffs from Classic", () => {
            expect(classic.EXCLUDED_BUFFS).toEqual(["commandingShout", "wrathOfAir", "totemOfWrath", "vampiricTouch"]);
            const keys = [...classic.partyBuffs, ...classic.raidBuffs].map((b) => b.key);
            for (const key of classic.EXCLUDED_BUFFS) expect(keys).not.toContain(key);
            expect(keys).toContain("battleShout");
        });

        it("has Leader of the Pack and Moonkin Aura as one buff in Forever, brought by either druid", () => {
            expect(find(forever.raidBuffs, "lotp").providers).toEqual(["Druid-Balance", "Druid-Feral", "Druid-Guardian"]);
            expect(find(forever.raidBuffs, "lotp").beneficiaries).toEqual(expect.arrayContaining(["Mage-Fire", "Rogue-Combat"]));
            expect(find(forever.raidBuffs, "moonkinAura")).toBeUndefined();
            expect(find(classic.partyBuffs, "lotp").providers).toEqual(["Druid-Feral", "Druid-Guardian"]);
            expect(find(classic.partyBuffs, "moonkinAura").providers).toEqual(["Druid-Balance"]);
        });

        it("gives Forever its own names where the client has them, and leaves the other versions alone", () => {
            expect(forever.id).toBe("forever");
            expect(find(forever.raidBuffs, "lotp").label).toBe("Rudelführer / Moonkin");
            expect(find(classic.partyBuffs, "lotp").label).toBe("Anführer des Rudels");
            expect(find(forever.raidBuffs, "spirit")).toMatchObject({ label: "Gebet der Willenskraft", labelEn: "Divine Spirit" });
        });
    });
});
