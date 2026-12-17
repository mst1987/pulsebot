import { describe, expect, it } from "vitest";
import { NAME_PRIO, badgeRect, nameRect, overlaps, placeLabels, plateWidth, type NameLabel, type Rect } from "../nameLabels";

const lbl = (key: string, x: number, y: number, prio: number = NAME_PRIO.rest): NameLabel => ({ key, x, y, r: 10, w: 40, h: 12, prio });

describe("name plates (placeLabels)", () => {
    it("puts a free plate above its disc", () => {
        expect(placeLabels([lbl("a", 100, 100)], [])).toEqual({ a: "above" });
    });

    it("never covers a boss: falls back below, right, left, then drops the plate", () => {
        const a = lbl("a", 100, 100);
        const boss = nameRect(a, "above");
        expect(placeLabels([a], [boss])).toEqual({ a: "below" });
        expect(placeLabels([a], [boss, nameRect(a, "below")])).toEqual({ a: "right" });
        expect(placeLabels([a], [boss, nameRect(a, "below"), nameRect(a, "right")])).toEqual({ a: "left" });
        const all: Rect[] = [{ x: 0, y: 0, w: 300, h: 300 }];
        expect(placeLabels([a], all)).toEqual({ a: "none" });
    });

    it("placed plates never overlap each other or an obstacle", () => {
        const labels: NameLabel[] = [];
        for (let i = 0; i < 30; i++) labels.push(lbl(`p${i}`, 50 + (i % 6) * 22, 50 + Math.floor(i / 6) * 18));
        const boss: Rect = { x: 90, y: 60, w: 30, h: 40 };
        const sides = placeLabels(labels, [boss]);
        const rects = labels.filter((l) => sides[l.key] !== "none").map((l) => nameRect(l, sides[l.key] as "above"));
        for (const r of rects) expect(overlaps(r, boss)).toBe(false);
        for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) expect(overlaps(rects[i], rects[j])).toBe(false);
    });

    it("the more important plate wins the contested spot, whatever the input order", () => {
        const linked = lbl("linked", 100, 100, NAME_PRIO.linked);
        const me = lbl("me", 100, 100, NAME_PRIO.me);
        const sides = placeLabels([linked, me], []);
        expect(sides.me).toBe("above");
        expect(sides.linked).toBe("below");
        const sel = lbl("sel", 100, 100, NAME_PRIO.selected);
        expect(placeLabels([linked, sel, me], []).sel).toBe("below");
    });

    it("has no hover priority: hovering is pure CSS and takes no part in the placement", () => {
        expect(Object.keys(NAME_PRIO)).toEqual(["me", "selected", "focus", "linked", "rest"]);
    });

    it("a group badge is an obstacle: the plate never touches it, the raider's own badge included", () => {
        // disc of 38 px at (100, 100), badge of 19 px at its upper right
        const a: NameLabel = { key: "a", x: 100, y: 100, r: 20, w: 50, h: 14, prio: NAME_PRIO.rest };
        const own = badgeRect(100, 100, 38, 19);
        expect(own.x + own.w / 2).toBeCloseTo(100 + 38 * 0.42);
        expect(own.y + own.h / 2).toBeCloseTo(100 - 38 * 0.42);
        expect(placeLabels([a], [])).toEqual({ a: "above" });
        const sides = placeLabels([a], [own]);
        expect(sides.a).toBe("below");
        expect(overlaps(nameRect(a, "below"), own)).toBe(false);
        // a neighbour's badge right under the disc pushes the plate on to the next free side
        const neighbour = badgeRect(100, 140, 38, 19);
        const side = placeLabels([a], [own, neighbour]).a;
        expect(side).not.toBe("above");
        expect(side).not.toBe("none");
        for (const b of [own, neighbour]) expect(overlaps(nameRect(a, side as "below"), b)).toBe(false);
    });

    it("equal priorities keep input order", () => {
        const sides = placeLabels([lbl("x", 100, 100), lbl("y", 100, 100)], []);
        expect(sides).toEqual({ x: "above", y: "below" });
    });

    it("touching edges are not an overlap", () => {
        expect(overlaps({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 0, w: 10, h: 10 })).toBe(false);
        expect(overlaps({ x: 0, y: 0, w: 10, h: 10 }, { x: 9, y: 9, w: 10, h: 10 })).toBe(true);
    });

    it("estimates plate width and caps it", () => {
        expect(plateWidth("Selia", 10, 100)).toBeCloseTo(5 * 5.8 + 8);
        expect(plateWidth("x".repeat(100), 10, 60)).toBe(60);
    });
});
