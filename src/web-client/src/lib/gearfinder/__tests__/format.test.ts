import { describe, expect, it } from "vitest";
import { changedStats, formatNumber, formatSigned, itemName, statMeaning } from "../format";

describe("gear finder format", () => {
    it("formats numbers in the reader's locale", () => {
        expect(formatNumber(1.25, "de")).toBe("1,3");
        expect(formatNumber(1.25, "en")).toBe("1.3");
        expect(formatNumber(1200, "de", 0)).toBe("1.200");
    });

    it("signs a change with plus or a real minus", () => {
        expect(formatSigned(12, "de")).toBe("+12");
        expect(formatSigned(-3.5, "de")).toBe("−3,5");
        expect(formatSigned(0, "en")).toBe("0");
    });

    it("takes the name in the reader's language, else English", () => {
        expect(itemName({ name: { en: "Shield", de: "Schild" } }, "de")).toBe("Schild");
        expect(itemName({ name: { en: "Shield", de: "" } }, "de")).toBe("Shield");
        expect(itemName({ name: { en: "Shield", de: "Schild" } }, "fr")).toBe("Shield");
    });

    it("lists only changed stats in the fixed order", () => {
        expect(changedStats({ armor: 10, stamina: -4, hit_rating: 0 })).toEqual([["stamina", -4], ["armor", 10]]);
    });

    it("turns ratings into percent and strength into attack power", () => {
        expect(statMeaning("dodge_rating", 12)).toBe(1);
        expect(statMeaning("block_rating", 10)).toBe(2);
        expect(statMeaning("expertise_rating", 5)).toBe(0.5);
        expect(statMeaning("agility", 20)).toBe(1);
        expect(statMeaning("strength", 10)).toBe(20);
        expect(statMeaning("stamina", 10)).toBeNull();
    });
});
