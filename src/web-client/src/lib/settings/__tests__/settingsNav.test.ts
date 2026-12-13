// The badges of the settings sections in the page's text navigation (settingsNav.ts).
import { describe, expect, it } from "vitest";
import { sectionBadge } from "../settingsNav";

describe("sectionBadge", () => {
    const counts = { zugangsdaten: 2, verbund: 1, kategorien: 3, auftritt: 2 };

    it("counts the waiting Twitch requests in words on Bot-Auftritt", () => {
        expect(sectionBadge("auftritt", counts)).toEqual({ count: 2, tone: "mid", tip: "2 offene Twitch-Anfragen" });
        expect(sectionBadge("auftritt", { ...counts, auftritt: 1 })?.tip).toBe("1 offene Twitch-Anfrage");
    });

    it("gives the counted sections their badge and tone, the rest none", () => {
        expect(sectionBadge("zugangsdaten", counts)).toEqual({ count: 2, tone: "mid", tip: "2 Verbindungen nicht eingerichtet" });
        expect(sectionBadge("verbund", counts)).toMatchObject({ count: 1, tone: "mid" });
        expect(sectionBadge("kategorien", counts)).toEqual({ count: 3, tip: "3 aktive Raid-Kategorien" });
        expect(sectionBadge("kanaele", counts)).toBeNull();
        expect(sectionBadge("zugangsdaten", null)).toBeNull();
    });
});
