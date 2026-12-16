// An area's label that does not fit goes outside the area (lib/raidplan/board/zoneLabels.ts): never cut, on the first free side.
import { describe, expect, it } from "vitest";
import { placeZoneLabels, zoneLabelFits, zoneLabelRect, zoneLabelWidth, ZONE_LABEL_H, type ZoneLabelBox } from "../zoneLabels";

const box = (key: string, x: number, y: number, w = 40, h = 40, lw = 100): ZoneLabelBox => ({ key, x, y, w, h, lw, lh: ZONE_LABEL_H });

describe("does the label fit", () => {
    it("measures the name, the type's symbol and the icon on the safe side", () => {
        const plain = zoneLabelWidth("Heaven's Wrath", false);
        expect(zoneLabelWidth("Heaven's Wrath", true)).toBe(plain + 17);
        expect(zoneLabelWidth("", false)).toBe(26);
        expect(zoneLabelFits(200, plain)).toBe(true);
        expect(zoneLabelFits(plain + 11, plain)).toBe(false);
        expect(zoneLabelFits(plain + 12, plain)).toBe(true);
    });
});

describe("a label outside its area", () => {
    it("sits centred above, below, right or left with a gap", () => {
        const b = box("a", 100, 100);
        expect(zoneLabelRect(b, "above", 3)).toEqual({ x: 70, y: 100 - 3 - ZONE_LABEL_H, w: 100, h: ZONE_LABEL_H });
        expect(zoneLabelRect(b, "below", 3).y).toBe(143);
        expect(zoneLabelRect(b, "right", 3).x).toBe(143);
        expect(zoneLabelRect(b, "left", 3).x).toBe(100 - 3 - 100);
    });
    it("takes above when it is free, else the next free side", () => {
        expect(placeZoneLabels([box("a", 100, 100)], [])).toMatchObject({ a: { side: "above" } });
        // a figure right above the area: the label goes below
        expect(placeZoneLabels([box("a", 100, 100)], [{ x: 110, y: 85, w: 20, h: 14 }])).toMatchObject({ a: { side: "below" } });
    });
    it("dodges a label placed before it", () => {
        // two areas side by side: the second label's "above" would cover the first
        const r = placeZoneLabels([box("a", 100, 100), box("b", 150, 100)], []);
        expect(r.a.side).toBe("above");
        expect(r.b.side).not.toBe("above");
    });
    it("still shows above when every side is taken: a name is never dropped", () => {
        const wall = { x: -1000, y: -1000, w: 3000, h: 3000 };
        expect(placeZoneLabels([box("a", 100, 100)], [wall])).toMatchObject({ a: { side: "above" } });
    });
});
