// What the raider panel says in words (raiderInfo.ts): the order of what matters,
// the enchants in the page's language and the message for the raider.
import { describe, expect, it } from "vitest";
import type { SetupGear } from "../../../../../api";
import type { EnchantItem, GearEnchants } from "../../../../../api/events/setupGear";
import { inLang } from "../../../../../test/i18n";
import { MAGE, PRIEST, person, storedSetup } from "../../../../../test/fixtures/setupEditor";
import { armoryText, enchantLine, enchantMessage, enchantText, enchantTodos, othersWith, otherClassOf, pointsOf, qualityCounts, wornText } from "../raiderInfo";

const STR9 = { id: "1885", label: "Stärke +9", labelEn: "Strength +9" };
const STR5 = { id: "856", label: "Stärke +5", labelEn: "Strength +5" };
const ARCANUM = { id: "1506", label: "Geringes Arkanum (Stärke +8)", labelEn: "Lesser Arcanum (Strength +8)" };
const SPIKE = { id: "1704", label: "Thoriumschildstachel (20-30)", labelEn: "Thorium Shield Spike (20-30)" };
const CRUSADER = { id: "1900", label: "Kreuzfahrer", labelEn: "Crusader" };
const item = (slot: string, status: EnchantItem["status"], over: Partial<EnchantItem> = {}): EnchantItem => ({ slot, status, extra: false, name: "", worn: null, better: [], ...over });
const WRIST = item("WRIST", "weak", { name: "Enchanted: Strength +5", worn: STR5, better: [STR9] });
const FEET = item("FEET", "missing", { better: [STR9, CRUSADER] });
const checked = (items: EnchantItem[]): GearEnchants => ({
    items, missing: items.filter((i) => i.status === "missing").length, weak: items.filter((i) => i.status === "weak").length, good: items.filter((i) => i.status === "best" || i.status === "ok").length,
});
const gearOf = (over: Partial<SetupGear> = {}): SetupGear => ({
    userId: "u", character: "X", spec: "", versionId: "forever", profileKey: "x", state: "found", armoryUrl: "", wowheadPath: "forever",
    summary: { name: "X", realm: "", level: 60, itemLevel: 60, lastLogin: null, guild: "", className: "Mage" }, gear: [], stats: {}, statsFrom: "", enchants: null, ...over,
});

describe("enchants in words", () => {
    it("gives the label in the page's language, short only what it does", async () => {
        expect(enchantText(ARCANUM)).toBe("Geringes Arkanum (Stärke +8)");
        expect(enchantText(ARCANUM, true)).toBe("Stärke +8");
        expect(enchantText(SPIKE, true)).toBe("Thoriumschildstachel (20-30)");
        expect(enchantText(CRUSADER, true)).toBe("Kreuzfahrer");
        expect(await inLang("en", () => enchantText(ARCANUM, true))).toBe("Strength +8");
    });

    it("takes the armory's words for an enchant the table does not know", () => {
        expect(wornText(WRIST)).toBe("Stärke +5");
        expect(wornText({ name: "Enchanted: +3 Fishing", worn: null })).toBe("+3 Fishing");
        expect(armoryText("+8 Agility")).toBe("+8 Agility");
    });

    it("sums them up, and says what to do", () => {
        expect(enchantLine(null)).toBe("");
        expect(enchantLine(checked([item("CHEST", "best"), item("BACK", "ok")]))).toBe("Alle 2 Enchants passen");
        expect(enchantLine(checked([FEET, WRIST]))).toBe("1 Enchant fehlt · 1 ist schwach");
        expect(enchantTodos(checked([item("CHEST", "best"), FEET, WRIST]))).toEqual([
            { slot: "FEET", tone: "bad", better: "Stärke +9 oder Kreuzfahrer", worn: "" },
            { slot: "WRIST", tone: "warn", better: "Stärke +9", worn: "Stärke +5" },
        ]);
    });

    it("writes the message for the raider", () => {
        expect(enchantMessage(person("u", "Berserker"), checked([FEET, WRIST]), "So 06.12., Barrow Deeps")).toBe([
            "Hi Berserker, schau bitte vor dem Raid (So 06.12., Barrow Deeps) noch auf deine Enchants:",
            "Füße: Stärke +9 oder Kreuzfahrer",
            "Handgelenk: Stärke +9 statt Stärke +5",
        ].join("\n"));
    });
});

describe("what matters most", () => {
    it("keeps its order: signed off, raid ID, note, armory, state, enchants", () => {
        const p = person("u", "X", { status: "tentative", raidIdTaken: { other: true } });
        const all = pointsOf(p, { confirmation: "declined", vermerk: { level: "shadowban", reasons: {} } as never, gear: gearOf({ summary: { ...gearOf().summary!, className: "Priest" }, enchants: checked([FEET]) }) });
        expect(all.map((x) => x.key)).toEqual(["declined", "raidId", "vermerk", "class", "status", "enchants"]);
        expect(pointsOf(p, { gear: gearOf({ state: "not_found", summary: null }) }).map((x) => x.key)).toEqual(["raidId", "armory", "status"]);
    });

    it("does not count the ID of the continued raid as a point", () => {
        const p = person("u", "X", { raidIdTaken: { local: true, title: "BT" }, raidIdHome: { title: "BT", startTime: 0, raidNo: 0 } });
        expect(pointsOf(p, { gear: null })).toEqual([]);
    });

    it("has nothing to say about a raider in order, nor about a plain hint", () => {
        expect(pointsOf(MAGE, { confirmation: "confirmed", vermerk: { level: "hint", reasons: {} } as never, gear: gearOf({ enchants: checked([item("CHEST", "best")]) }) })).toEqual([]);
        expect(pointsOf(MAGE, { gear: null })).toEqual([]);
    });

    it("is red only for a real gap: a missing arcanum or a weak enchant is amber", () => {
        const tone = (items: EnchantItem[]) => pointsOf(MAGE, { gear: gearOf({ enchants: checked(items) }) })[0].tone;
        expect(tone([FEET])).toBe("bad");
        expect(tone([{ ...FEET, slot: "HEAD", extra: true }])).toBe("warn");
        expect(tone([WRIST])).toBe("warn");
        expect(enchantTodos(checked([{ ...FEET, slot: "HEAD", extra: true }]))[0].tone).toBe("warn");
    });

    it("knows another class in the armory, whatever the case", () => {
        expect(otherClassOf(gearOf(), MAGE)).toBe("");
        expect(otherClassOf(gearOf(), PRIEST)).toBe("Magier");
        expect(otherClassOf(gearOf({ state: "not_found" }), PRIEST)).toBe("");
    });
});

describe("the rest", () => {
    it("counts the quality of the worn items without shirt and tabard", () => {
        const g = (slot: string, quality: string) => ({ slot, itemId: 1, name: "", quality, level: 1, enchants: [], enchantIds: [], sockets: [], iconUrl: "" });
        expect(qualityCounts(gearOf({ gear: [g("HEAD", "RARE"), g("NECK", "EPIC"), g("LEGS", "RARE"), g("SHIRT", "COMMON")] }))).toEqual([{ quality: "EPIC", text: "1 episch" }, { quality: "RARE", text: "2 selten" }]);
    });

    it("counts who else in the groups brings a buff, not the bench and not themselves", () => {
        const buff = { key: "ai", label: "AI", icon: "", scope: "raid" as const, count: 5 };
        const other = person("u2", "Zwei", { brings: [buff] });
        const setup = storedSetup({ groups: [{ index: 1, slots: [{ ...MAGE, brings: [buff] }, other] }], bench: [person("u3", "Drei", { brings: [buff] })] });
        expect(othersWith(setup, MAGE.userId, buff)).toBe(1);
        expect(othersWith(setup, "u9", buff)).toBe(2);
    });
});
