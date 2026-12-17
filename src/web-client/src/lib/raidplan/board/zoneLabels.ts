// An area's label when the area is too small for it (docs/raidplan/abilities.md "Beschriftung"):
//
// The flat label sits inside the area's top left corner at the canvas scale. When the name does not fit there it is never cut
// ("Heaven's Wr..."): it moves outside the area, upright and in screen size like the oblique area plates (#1193), and it takes the
// first side of the area (above, below, right, left) that covers no figure, no other label and no yard badge - the way the raiders'
// name plates dodge (nameLabels.ts). When no side is free it still shows above: a name is never dropped.

import { overlaps, type Rect } from "./nameLabels";

/** The label's font size and height (frame.css `.rp-zone-label`), px at the label's own scale. */
export const ZONE_LABEL_FONT = 11.5;
export const ZONE_LABEL_H = 17;

export type ZoneLabelSide = "above" | "below" | "right" | "left";
export const ZONE_LABEL_SIDES: readonly ZoneLabelSide[] = ["above", "below", "right", "left"];

/**
 * Width of an area's label in px at its own scale: padding, the type's symbol, the ability icon and the name. On the safe side
 * (0.62 x font per character), so a label judged to fit is never cut by the css ellipsis.
 */
export function zoneLabelWidth(label: string, icon: boolean): number {
    return 14 + 12 + (icon ? 17 : 0) + (label ? label.length * ZONE_LABEL_FONT * 0.62 + 4 : 0);
}

/** True when the label fits into the area: the flat label starts 6px in and keeps 6px to the right edge (frame.css). */
export function zoneLabelFits(zoneW: number, labelW: number): boolean {
    return labelW <= zoneW - 12;
}

/** One area whose label goes outside: its box and the label's size, all in canvas px. */
export interface ZoneLabelBox extends Rect {
    key: string;
    lw: number;
    lh: number;
}

/** The label's rectangle on one side of its area, `gap` away from the area's box. */
export function zoneLabelRect(b: ZoneLabelBox, side: ZoneLabelSide, gap = 3): Rect {
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    switch (side) {
        case "above": return { x: cx - b.lw / 2, y: b.y - gap - b.lh, w: b.lw, h: b.lh };
        case "below": return { x: cx - b.lw / 2, y: b.y + b.h + gap, w: b.lw, h: b.lh };
        case "right": return { x: b.x + b.w + gap, y: cy - b.lh / 2, w: b.lw, h: b.lh };
        case "left": return { x: b.x - gap - b.lw, y: cy - b.lh / 2, w: b.lw, h: b.lh };
    }
}

/**
 * Picks a side for every label that goes outside, in input order. A side is free when its rectangle covers no obstacle and no label
 * placed before; with no free side the label stays above. Returns the side and the rectangle (for the raiders' plates to dodge).
 */
export function placeZoneLabels(boxes: readonly ZoneLabelBox[], obstacles: readonly Rect[], gap = 3): Record<string, { side: ZoneLabelSide; rect: Rect }> {
    const placed: Rect[] = [];
    const out: Record<string, { side: ZoneLabelSide; rect: Rect }> = {};
    for (const b of boxes) {
        let side: ZoneLabelSide = "above";
        for (const s of ZONE_LABEL_SIDES) {
            const r = zoneLabelRect(b, s, gap);
            if (obstacles.some((o) => overlaps(r, o)) || placed.some((p) => overlaps(r, p))) continue;
            side = s;
            break;
        }
        const rect = zoneLabelRect(b, side, gap);
        placed.push(rect);
        out[b.key] = { side, rect };
    }
    return out;
}
