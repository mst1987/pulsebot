"use strict";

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
        expect(matchAreas(line("Recipes for flasks now drop more often.", "Professions"))).toContain("raidprep");
        expect(matchAreas(line("Formula: Enchant Bracer - Agility is no longer Bind-on-Pickup.", "Professions", ["Enchanting"]))).toEqual(["enchants"]);
        expect(matchAreas(line("Some fix.", "Professions", ["Enchanting"]))).toEqual(["enchants"]);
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
