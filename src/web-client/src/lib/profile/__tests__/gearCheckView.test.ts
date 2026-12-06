// The gear check's logic without React: the one-line summaries, the enchant
// colours, the "+n weitere" split and the Discord text of the raid preparation,
// in German and in English.
import { describe, expect, it } from "vitest";
import {
    armoryText, enchantTone, fittingSlots, gearSummary, KIND_ORDER, kindRank, prepSummary, raidPrepText, slotRank,
    specLabel, splitAlternatives, todoSlots, wornLabel,
} from "../gearCheckView";
import { t } from "../../../i18n";
import { inLang } from "../../../test/i18n";
import { ROGUE_ENCHANTS, ROGUE_GROUPS, rogueCheck } from "../../../test/fixtures/gearCheck";

describe("gearSummary", () => {
    it("counts the slots where more is possible, in words", async () => {
        expect(gearSummary(rogueCheck())).toBe("Bei 3 Plätzen geht mehr");
        expect(await inLang("en", () => gearSummary(rogueCheck()))).toMatch(/3/);
    });

    it("says all fit when nothing is missing or weak", () => {
        const items = ROGUE_ENCHANTS.filter((i) => i.status === "best" || i.status === "ok");
        expect(gearSummary(rogueCheck({ enchants: { items, missing: 0, weak: 0, good: 2 } }))).toBe("Alle Verzauberungen passen");
    });

    it("explains why there is nothing to judge", () => {
        expect(gearSummary(rogueCheck({ supported: false }))).toBe("Für diese Spielversion gibt es keinen Gearcheck.");
        expect(gearSummary(rogueCheck({ spec: "" }))).toBe("keine Spezialisierung bekannt");
        expect(gearSummary(rogueCheck({ sheet: { state: "not_found", armoryUrl: "", summary: null } }))).toBe("Armory kennt den Charakter nicht");
        expect(gearSummary(rogueCheck({ sheet: null }))).toBe("Armory nicht eingerichtet");
        expect(gearSummary(rogueCheck({ enchants: null }))).toBe("nichts zu prüfen");
    });
});

describe("prepSummary", () => {
    it("names the first flask and food", async () => {
        expect(prepSummary(rogueCheck())).toBe("Fläschchen der natürlichen Genauigkeit · Gegrillter Kalmar");
        expect(await inLang("en", () => prepSummary(rogueCheck()))).toBe("Flask of Natural Accuracy · Grilled Squid");
    });

    it("says when the spec has no list, and what it is about without a prep", () => {
        const check = rogueCheck();
        expect(prepSummary({ ...check, prep: { ...check.prep!, hasSpecList: false } })).toBe("noch keine Liste für Kampf");
        expect(prepSummary(rogueCheck({ prep: null }))).toBe("Fläschchen, Essen, Tränke");
    });
});

describe("enchants", () => {
    it("colours missing red, weak and a missing extra amber, fitting green", () => {
        expect(ROGUE_ENCHANTS.map(enchantTone)).toEqual(["good", "warn", "good", "bad", "warn"]);
    });

    it("names what is worn in the menu language, else the armory's words without their prefix", async () => {
        expect(wornLabel(ROGUE_ENCHANTS[0])).toBe("Arkanum des Eifers");
        expect(await inLang("en", () => wornLabel(ROGUE_ENCHANTS[0]))).toBe("Arcanum of Focus");
        expect(wornLabel({ worn: null, name: "Enchanted: Crusader" })).toBe("Crusader");
        expect(wornLabel({ worn: null })).toBe("");
        expect(armoryText("Verzaubern: +4 Werte")).toBe("+4 Werte");
    });

    it("splits the slots into to-do and fitting, the fitting ones in sheet order", () => {
        expect(todoSlots(ROGUE_ENCHANTS).map((i) => i.slot)).toEqual(["CHEST", "HANDS", "LEGS"]);
        expect(fittingSlots([...ROGUE_ENCHANTS].reverse()).map((i) => i.slot)).toEqual(["HEAD", "BACK"]);
        expect(slotRank("HEAD")).toBeLessThan(slotRank("LEGS"));
        expect(slotRank("SOMETHING")).toBeGreaterThan(slotRank("RANGED"));
        expect(kindRank("flask")).toBeLessThan(kindRank("potions"));
        expect(kindRank("potions")).toBeLessThan(kindRank("other"));
    });

    it("names every group in German and English, \"Sonstiges\" included", async () => {
        const labels = () => KIND_ORDER.map((kind) => t(`profile.gearCheck.kind.${kind}`));
        expect(labels()).toContain("Sonstiges");
        const en = await inLang("en", labels);
        expect(en).toContain("Other");
        for (const list of [labels(), en]) expect(list.every((l) => !l.startsWith("profile."))).toBe(true);
    });
});

describe("splitAlternatives", () => {
    it("shows three and keeps the rest for the tooltip", () => {
        expect(splitAlternatives([1, 2, 3, 4, 5])).toEqual({ shown: [1, 2, 3], rest: [4, 5] });
        expect(splitAlternatives([1])).toEqual({ shown: [1], rest: [] });
    });
});

describe("specLabel", () => {
    it("names the spec in the menu language, the key when the character does not list it", async () => {
        expect(specLabel(rogueCheck())).toBe("Kampf");
        expect(specLabel(rogueCheck(), "Rogue-Assassination")).toBe("Meucheln");
        expect(await inLang("en", () => specLabel(rogueCheck()))).toBe("Combat");
        expect(specLabel(rogueCheck(), "Rogue-Subtlety")).toBe("Rogue-Subtlety");
    });
});

describe("raidPrepText", () => {
    it("writes the bot's lines for a raid: heading, groups with +n weitere, the raid's items and its note", () => {
        expect(raidPrepText(rogueCheck()).split("\n")).toEqual([
            "**Mitnehmen**",
            "**Fläschchen**: Fläschchen der natürlichen Genauigkeit · oder Fläschchen der natürlichen Aggression",
            "**Essen**: Gegrillter Kalmar",
            "**Elixiere**: Elixier des Mungos · oder Elixier der großen Beweglichkeit · oder Elixier der großen Stärke · oder Kraft des Juju · +2 weitere",
            "**Für Onyxia:** Großer Feuerschutztrank",
            "-# Die natürlichen Fläschchen geben hier nur +30 Ausdauer.",
        ]);
    });

    it("writes English in English", async () => {
        const text = await inLang("en", () => raidPrepText(rogueCheck()));
        expect(text).toContain("Flask of Natural Accuracy");
        expect(text).toContain("Greater Fire Protection Potion");
        expect(text).not.toContain("Fläschchen");
    });

    it("gives the general list without a raid", () => {
        const check = rogueCheck({ nextRaid: null });
        const lines = raidPrepText({ ...check, prep: { ...check.prep!, raid: null } }).split("\n");
        expect(lines[0]).toBe("Du bist für keinen Raid angemeldet. Das brauchst du als Kampf allgemein:");
        expect(lines).toHaveLength(1 + ROGUE_GROUPS.length);
    });

    it("without a list for the spec still names what the raid wants", () => {
        const check = rogueCheck();
        expect(raidPrepText({ ...check, prep: { ...check.prep!, hasSpecList: false } }).split("\n")).toEqual([
            "Für die Spezialisierung Kampf gibt es noch keine Liste.",
            "Für Onyxia brauchst du trotzdem:",
            "Großer Feuerschutztrank",
            "-# Die natürlichen Fläschchen geben hier nur +30 Ausdauer.",
        ]);
    });

    it("is empty without a prep", () => {
        expect(raidPrepText(rogueCheck({ prep: null }))).toBe("");
    });
});
