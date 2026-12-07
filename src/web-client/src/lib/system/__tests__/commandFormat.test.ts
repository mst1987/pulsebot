import { describe, expect, it } from "vitest";
import { commandLabel, shownFrom } from "../commandFormat";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 7, 12);

describe("commandLabel", () => {
    it("puts a slash before slash commands only", () => {
        expect(commandLabel({ command: "gearcheck", kind: "slash" })).toBe("/gearcheck");
        expect(commandLabel({ command: "Event verwalten", kind: "context" })).toBe("Event verwalten");
    });
});

describe("shownFrom", () => {
    it("starts at the range, but never before counting began", () => {
        expect(shownFrom({ now: NOW, days: 7, since: NOW - 40 * DAY })).toBe(NOW - 7 * DAY);
        expect(shownFrom({ now: NOW, days: 90, since: NOW - 40 * DAY })).toBe(NOW - 40 * DAY);
        expect(shownFrom({ now: NOW, days: "all", since: NOW - 40 * DAY })).toBe(NOW - 40 * DAY);
    });

    it("is 0 when nothing was counted yet", () => {
        expect(shownFrom({ now: NOW, days: 30, since: 0 })).toBe(0);
    });
});
