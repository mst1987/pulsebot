const { buildDebuffs, SETUP_DEBUFFS } = require("../../../src/config/gameVersions/debuffs");
const { rulesFor } = require("../../../src/config/gameVersions");
const { DEBUFFS } = require("../../../src/config/data/raidDebuffs");

const keys = (version) => rulesFor(version).raidDebuffs.map((d) => d.key);
const of = (version, key) => rulesFor(version).raidDebuffs.find((d) => d.key === key);

describe("boss debuffs of a game version", () => {
    it("takes names and icons from the log analysis' list, each with somebody who brings it", () => {
        const known = new Set(DEBUFFS.map((d) => d.key));
        for (const d of SETUP_DEBUFFS) for (const key of d.from) expect(known.has(key)).toBe(true);
        for (const version of ["tbc", "classic", "forever"]) {
            for (const d of rulesFor(version).raidDebuffs) {
                expect(d.label).toBeTruthy();
                expect(d.labelEn).toMatch(/^[A-Za-z' /]+$/);
                expect(d.icon).toMatch(/^[a-z0-9_]+$/);
                expect(d.providers.length).toBeGreaterThan(0);
            }
        }
    });

    it("draws one line for what overwrites each other, from both classes", () => {
        expect(new Set(of("tbc", "armor").providers.map((p) => p.split("-")[0]))).toEqual(new Set(["Warrior", "Rogue"]));
        expect(new Set(of("tbc", "demoralize").providers.map((p) => p.split("-")[0]))).toEqual(new Set(["Warrior", "Druid"]));
        expect(of("tbc", "armor")).toMatchObject({ label: "Rüstung zerreißen / schwächen", labelEn: "Sunder / Expose Armor" });
    });

    it("names only the talent's spec where a talent brings it", () => {
        expect(of("tbc", "misery").providers).toEqual(["Priest-Shadow"]);
        expect(of("tbc", "isb").providers).toEqual(["Warlock-Destruction"]);
        expect(of("tbc", "huntersMark").providers).toHaveLength(3);
    });

    it("gives each version what it has", () => {
        expect(keys("tbc")).toEqual(expect.arrayContaining(["misery", "mangle", "bloodFrenzy", "exposeWeakness", "wintersChill"]));
        expect(keys("tbc")).not.toContain("cos");
        for (const version of ["classic", "forever"]) for (const key of ["misery", "mangle", "bloodFrenzy", "exposeWeakness"]) expect(keys(version)).not.toContain(key);
        expect(keys("classic")).toEqual(expect.arrayContaining(["cos", "wintersChill"]));
    });

    it("lists for Forever only what helps the whole raid, not what raises the caster's own damage", () => {
        expect(keys("forever")).toEqual([
            "armor", "faerieFire", "coe", "recklessness", "huntersMark", "jow", "jol", "joc", "demoralize", "thunderClap", "insectSwarm",
        ]);
        expect(keys("classic")).toEqual(expect.arrayContaining(["shadowWeaving", "isb", "impScorch"]));
        expect(of("forever", "coe").icon).toBe("warlock_curse_shadow");
        expect(of("tbc", "coe").icon).toBe("spell_shadow_chilltouch");
    });

    it("knows that Insect Swarm sits in another tree in Classic", () => {
        expect(of("tbc", "insectSwarm").providers).toEqual(["Druid-Balance"]);
        expect(of("classic", "insectSwarm").providers).toEqual(["Druid-Restoration"]);
        expect(of("forever", "insectSwarm").providers).toEqual(["Druid-Balance"]);
    });

    it("leaves out what is excluded", () => {
        expect(buildDebuffs(rulesFor("tbc").classes, { exclude: ["armor"] }).some((d) => d.key === "armor")).toBe(false);
    });
});
