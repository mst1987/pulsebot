// Placement of player name plates on the map (top and oblique view alike).
//
// A plate tries the sides of its disc in a fixed order: above (default), below, right, left. The first side whose
// rectangle hits neither an obstacle (boss, add, model figure, zone label, group badge) nor an already placed plate
// wins. When no side is free the plate is dropped ("none") and only shows on hover. Plates are placed by priority, so
// the own player and the selection claim their spot before raiders that are only linked by a task. Hovering is pure
// CSS and takes no part here: a hovered name may briefly lie over a boss.

export type NameSide = "above" | "below" | "right" | "left" | "none";

/** Axis-aligned rectangle in screen reference units, y pointing down. */
export interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
}

/** One plate: disc centre (x, y), disc radius r, plate size w×h, priority (lower = more important). */
export interface NameLabel {
    key: string;
    x: number;
    y: number;
    r: number;
    w: number;
    h: number;
    prio: number;
}

/** Priority order: own player, selection, focus, linked by a task, the rest. */
export const NAME_PRIO = { me: 0, selected: 1, focus: 2, linked: 3, rest: 4 } as const;

export const NAME_SIDES: readonly Exclude<NameSide, "none">[] = ["above", "below", "right", "left"];

/** Rectangle of a plate on the given side of its disc, `gap` away from the disc edge. */
export function nameRect(l: NameLabel, side: Exclude<NameSide, "none">, gap = 2): Rect {
    switch (side) {
        case "above": return { x: l.x - l.w / 2, y: l.y - l.r - gap - l.h, w: l.w, h: l.h };
        case "below": return { x: l.x - l.w / 2, y: l.y + l.r + gap, w: l.w, h: l.h };
        case "right": return { x: l.x + l.r + gap, y: l.y - l.h / 2, w: l.w, h: l.h };
        case "left": return { x: l.x - l.r - gap - l.w, y: l.y - l.h / 2, w: l.w, h: l.h };
    }
}

/**
 * Rectangle of a raider's group badge: it sits on the upper right of his disc (centre at 0.42 × the disc size right of and above the
 * disc centre, canvas.css `.rp-token > .rp-token-gbadge`), `badge` wide and high. Handed to placeLabels as an obstacle, so a plate
 * never covers or touches a badge, his own included.
 */
export function badgeRect(x: number, y: number, size: number, badge: number): Rect {
    return { x: x + size * 0.42 - badge / 2, y: y - size * 0.42 - badge / 2, w: badge, h: badge };
}

/** True when two rectangles overlap with positive area (touching edges do not count). */
export function overlaps(a: Rect, b: Rect): boolean {
    return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/**
 * Picks a side for every plate. Obstacles are never covered, placed plates never overlap each other.
 * Equal priorities keep their input order (stable sort).
 */
export function placeLabels(labels: readonly NameLabel[], obstacles: readonly Rect[], gap = 2): Record<string, NameSide> {
    const order = labels.map((l, i) => ({ l, i })).sort((a, b) => a.l.prio - b.l.prio || a.i - b.i);
    const placed: Rect[] = [];
    const out: Record<string, NameSide> = {};
    for (const { l } of order) {
        let side: NameSide = "none";
        for (const s of NAME_SIDES) {
            const r = nameRect(l, s, gap);
            if (obstacles.some((o) => overlaps(r, o)) || placed.some((p) => overlaps(r, p))) continue;
            side = s;
            placed.push(r);
            break;
        }
        out[l.key] = side;
    }
    return out;
}

/** Rough plate width for a name: characters × font × 0.58 plus padding, capped at maxW. */
export function plateWidth(name: string, font: number, maxW: number): number {
    return Math.min(maxW, name.length * font * 0.58 + 8);
}
