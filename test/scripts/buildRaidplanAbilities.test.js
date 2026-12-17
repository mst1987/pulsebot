// scripts/build-raidplan-abilities.js: only confirmed entries are shipped, with their confirming links as sources;
// a player tool becomes one entry per game version; the generated file is what the generator makes of the source.
const path = require("path");
const { buildAbilities, slugOf } = require("../../scripts/build-raidplan-abilities");

const SOURCE = require("../../scripts/data-sources/raidplan/encounter-abilities.json");
const GENERATED = require("../../src/config/generated/raidplanAbilities.json");

const ability = (over) => ({
    name: "Heaven's Wrath", spells: [1250387], shape: "circle-target", radius: 10, length: null, angle: null, duration: 6,
    action: "run-out", icon: "Ability_Vehicle_ElectroCharge", note: "Notiz", sources: ["https://a.example/x"], confirmed: true,
    confirmedBy: ["https://a.example/1", "https://b.example/2"], ...over,
});

describe("scripts/build-raidplan-abilities", () => {
    it("ships only confirmed entries, with confirmedBy as sources and without the research note", () => {
        const out = buildAbilities({
            "forever-hyjal/bandalar-summit-guardian": { wclEncounter: 3337, abilities: [ability(), ability({ name: "Moonfire", confirmed: false })] },
        });
        expect(out).toEqual([{
            id: "d:f-heavens-wrath", name: "Heaven's Wrath", spells: [1250387], shape: "circle-target", radius: 10, length: null, angle: null,
            duration: 6, action: "run-out", icon: "ability_vehicle_electrocharge", sources: ["https://a.example/1", "https://b.example/2"],
            bossKey: "forever-hyjal/bandalar-summit-guardian", versions: ["forever"],
        }]);
    });
    it("a player tool becomes one entry per version (d:f- for Forever, d: for TBC), with its area icon", () => {
        const out = buildAbilities({ playerTools: [ability({ name: "Frost Trap", areaIcon: "spell_frost_frostnova", versions: ["forever", "tbc"] })] });
        expect(out.map((a) => [a.id, a.versions, a.tool, a.bossKey, a.areaIcon])).toEqual([
            ["d:f-frost-trap", ["forever"], true, "", "spell_frost_frostnova"],
            ["d:frost-trap", ["tbc"], true, "", "spell_frost_frostnova"],
        ]);
    });
    it("a name two bosses share gets the boss appended; nonsense numbers become null", () => {
        const out = buildAbilities({
            "forever-hyjal/a-boss": { abilities: [ability({ name: "Fireball" })] },
            "forever-ony/onyxia": { abilities: [ability({ name: "Fireball", radius: 0, duration: "6" })] },
        });
        expect(out.map((a) => a.id)).toEqual(["d:f-fireball", "d:f-fireball-onyxia"]);
        expect([out[1].radius, out[1].duration]).toEqual([null, null]);
    });
    it("refuses what the board could not draw: unknown shape or action, no confirming link, a boss key of another version", () => {
        const boss = (a) => ({ "forever-hyjal/x": { abilities: [a] } });
        expect(() => buildAbilities(boss(ability({ shape: "donut" })))).toThrow(/unknown shape/);
        expect(() => buildAbilities(boss(ability({ action: "dance" })))).toThrow(/unknown action/);
        expect(() => buildAbilities(boss(ability({ confirmedBy: [] })))).toThrow(/confirming source/);
        // one link is a claim, two are a confirmation
        expect(() => buildAbilities(boss(ability({ confirmedBy: ["https://a.example/1"] })))).toThrow(/fewer than two/);
        expect(() => buildAbilities({ "bt/illidan": { abilities: [ability()] } })).toThrow(/forever-/);
        expect(() => buildAbilities({ playerTools: [ability({ versions: ["wotlk"] })] })).toThrow(/unknown version/);
    });
    it("slugs as the catalog does", () => {
        expect(slugOf("Heaven's Wrath")).toBe("heavens-wrath");
        expect(slugOf("Breath (neu)")).toBe("breath-neu");
    });
    it("the committed file is what the generator makes of the committed source (run npm run data:abilities after a change)", () => {
        expect(GENERATED).toEqual({ abilities: buildAbilities(SOURCE) });
        expect(path.basename(require.resolve("../../src/config/generated/raidplanAbilities.json"))).toBe("raidplanAbilities.json");
    });
});
