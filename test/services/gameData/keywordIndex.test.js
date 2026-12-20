"use strict";

const fs = require("fs");
const path = require("path");
const { parseHotfixes } = require("../../../src/services/gameData/hotfixParser");
const { matchAreas, isTbcLine, normalize, _wordRegex: wordRegex, AREAS } = require("../../../src/services/gameData/keywordIndex");

const line = (text, category = "", labels = [], game = "") => ({ text, category, labels, game });

describe("keywordIndex", () => {
    test("words match on word boundaries only", () => {
        const re = wordRegex(["Shoot", "Lunar Mark"]);
        expect(re.test("shoot now deals more damage")).toBe(true);
        expect(re.test("shooting star")).toBe(false);
        expect(re.test("lunar marks")).toBe(false);
        expect(re.test("(lunar mark)")).toBe(true);
    });

    test("normalize lowercases and unifies apostrophes", () => {
        expect(normalize("Onyxia’s Lair")).toBe("onyxia's lair");
    });

    test("a raid and boss in the labels mark the line for the raid plan", () => {
        const areas = matchAreas(line("Lunar Mark now hits 3 targets (was 6).", "Dungeons and Raids", ["Hyjal Summit", "Anara Chillwind"]));
        expect(areas).toContain("raidplan");
        expect(areas).not.toContain("logcheck");
    });

    test("an ability name under a class category stays other", () => {
        expect(matchAreas(line("Arcane Wrath damage increased by 10%.", "Classes", ["Mage", "Arcane"]))).toEqual([]);
    });

    test("an ability name under a raid category counts", () => {
        expect(matchAreas(line("Lunar Mark now hits 3 targets.", "Dungeons and Raids"))).toEqual(["raidplan"]);
    });

    test("consumables, gear and enchants", () => {
        expect(matchAreas(line("All stat-increase Elixirs now last 1 hour.", "Professions", ["Alchemy"]))).toEqual(["raidprep"]);
        expect(matchAreas(line("Elixir of the Mongoose now has a duration of 1 hour.", "Items"))).toEqual(["raidprep"]);
        expect(matchAreas(line("Enchant Weapon - Mongoose now also works on two-handed weapons.", "Professions", ["Enchanting"]))).toEqual(["enchants"]);
    });

    test("crafting economy is not raid preparation", () => {
        expect(matchAreas(line("Recipes for flasks now drop more often.", "Professions"))).toEqual([]);
        expect(matchAreas(line("Flask of Supreme Power now requires 3 Mana Thistle.", "Professions", ["Alchemy"]))).toEqual([]);
        expect(matchAreas(line("Elixirs now sell for 10 silver.", "Items"))).toEqual([]);
        expect(matchAreas(line("Some fix.", "Professions", ["Alchemy"]))).toEqual([]);
    });

    test("enchanting recipes and disenchanting are no enchant changes", () => {
        expect(matchAreas(line("Formula: Enchant Bracer - Agility is no longer Bind-on-Pickup.", "Professions", ["Enchanting"]))).toEqual([]);
        expect(matchAreas(line("Disenchanting enchanted gear now yields more dust.", "Professions", ["Enchanting"]))).toEqual([]);
        expect(matchAreas(line("Some fix.", "Professions", ["Enchanting"]))).toEqual([]);
    });

    test("weapon damage alone is no gear-finder line", () => {
        expect(matchAreas(line("Shadowstrike weapon damage increased by 5%.", "Classes", ["Rogue"]))).toEqual([]);
        expect(matchAreas(line("Fixed an issue where the gear tab did not open.", "User Interface"))).toEqual([]);
    });

    test("developer notes, quests and ghost lines stay out of the raid plan", () => {
        expect(matchAreas(line("Developers' notes: Lunar Mark was too punishing.", "Dungeons and Raids", ["Hyjal Summit", "Anara Chillwind"]))).toEqual([]);
        expect(matchAreas(line("The quest to enter Hyjal Summit now requires fewer kills.", "Dungeons and Raids", ["Hyjal Summit"]))).toEqual([]);
        expect(matchAreas(line("Fixed an issue with ghosts teleporting to the wrong graveyard.", "Dungeons and Raids", ["Hyjal Summit"]))).toEqual([]);
        expect(matchAreas(line("Players who die to Lunar Mark now teleport to the entrance as a ghost.", "Dungeons and Raids", ["Hyjal Summit", "Anara Chillwind"]))).toContain("raidplan");
    });

    test("a dungeon label under 'Dungeons and Raids' is no raid", () => {
        expect(matchAreas(line("Lunar Mark now hits 3 targets.", "Dungeons and Raids", ["The Deadmines"]))).toEqual([]);
    });

    test("bosses count by every spelling of the rule set (finalBossNames)", () => {
        expect(matchAreas(line("Sonya Darkhallow now casts Shadow Bolt less often.", "Dungeons and Raids"))).toEqual(["raidplan"]);
    });

    test("one line may land in several areas", () => {
        const areas = matchAreas(line("Most gear rewards from raid encounters in Hyjal Summit have been modestly improved.", "Items"));
        expect(areas).toContain("gearfinder");
        expect(areas).toEqual(AREAS.filter((a) => areas.includes(a)));
    });

    test("phase words", () => {
        expect(matchAreas(line("Phase 2 is now open.", "General"))).toContain("phase");
    });

    test("buffs and totems go to the log check outside raid headings", () => {
        expect(matchAreas(line("Windfury Totem now refreshes faster.", "Classes", ["Shaman"]))).toContain("logcheck");
    });

    test("TBC lines by game heading, category or label", () => {
        expect(isTbcLine(line("x", "Classes", [], "Burning Crusade Classic Anniversary"))).toBe(true);
        expect(isTbcLine(line("x", "TBC Anniversary Realms"))).toBe(true);
        expect(isTbcLine(line("x", "Classes", ["Mage"], "Mists of Pandaria Classic"))).toBe(false);
        expect(matchAreas(line("Fixed a bug.", "Classes", [], "Burning Crusade Classic"))).toEqual(["tbc"]);
    });

    test("everyday text stays other", () => {
        expect(matchAreas(line("Fixed an issue with the camera.", "User Interface"))).toEqual([]);
    });
});

// The whole Forever fixture (six real hotfix days): counts per area in plausible bounds, the changes the watch
// exists for found, the noise (recipes, developer notes, ghost teleports) not.
describe("keywordIndex on the Forever fixture", () => {
    const html = fs.readFileSync(path.join(__dirname, "../../fixtures/gameData/forever-hotfixes.html"), "utf8");
    const lines = parseHotfixes(html).flatMap((s) => s.lines);
    const byArea = {};
    for (const l of lines) for (const a of matchAreas(l)) (byArea[a] = byArea[a] || []).push(l.text);
    const has = (area, re) => (byArea[area] || []).some((t) => re.test(t));

    test("counts stay in plausible bounds", () => {
        expect(lines.length).toBeGreaterThan(250);
        expect(byArea.raidplan.length).toBeGreaterThan(120);
        expect(byArea.raidplan.length).toBeLessThan(lines.length * 0.8);
        expect(byArea.raidprep.length).toBeGreaterThanOrEqual(2);
        expect(byArea.raidprep.length).toBeLessThanOrEqual(6);
        expect(byArea.gearfinder.length).toBeLessThanOrEqual(4);
        expect((byArea.enchants || []).length).toBeLessThanOrEqual(2);
        expect((byArea.logcheck || []).length).toBeLessThanOrEqual(5);
    });

    test("finds the changes that matter", () => {
        expect(has("raidplan", /^Lunar Mark now hits 3 targets/)).toBe(true);
        expect(has("raidplan", /^Reduced the number of targets for Ruination/)).toBe(true);
        expect(has("raidprep", /Elixirs with a 30-minute duration have had their duration increased to 1 hour/)).toBe(true);
        expect(has("raidprep", /Firewater now last 30 minutes/)).toBe(true);
        expect(has("gearfinder", /^Most gear rewards from raid encounters/)).toBe(true);
    });

    test("leaves out the noise", () => {
        expect(has("raidprep", /requires|recipes|Bind-on-Pickup/i)).toBe(false);
        expect(has("enchants", /^Formula:/)).toBe(false);
        expect(has("raidplan", /^Developers/)).toBe(false);
        expect(has("raidplan", /ghost form to teleport/)).toBe(false);
    });
});
