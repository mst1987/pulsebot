// Where a popover goes (#439): the pure half of components/ui/overlay/Popover.tsx.
// Every function takes the anchor's rectangle, the box's measured size and the
// viewport, and returns fixed coordinates — so they are tested
// without a browser (src/web-client/src/lib/ui/__tests__/popoverPosition.popover.test.ts).

/** The part of a DOMRect the placements read. */
export type Rect = { left: number; top: number; right: number; bottom: number; width: number; height: number };
export type Size = { width: number; height: number };
/** Fixed coordinates of the box (CSS pixels), as a style object takes them. */
export type PopoverStyle = { left?: number; top?: number; right?: number; bottom?: number; width?: number; maxHeight?: number };
/** A placement: anchor rectangle (null when there is none), box size, viewport size -> coordinates. */
export type Placement = (anchor: Rect | null, box: Size, viewport: Size) => PopoverStyle;

/** How far a box stays away from the viewport's edge. */
export const VIEWPORT_MARGIN = 8;

/**
 * The area fixed coordinates refer to: without a classic scrollbar's width,
 * since `right` counts from the scrollbar's inner edge (innerWidth includes
 * it, which put a right-aligned menu that far past the left edge). Falls back
 * to the window where the root reports no size (jsdom).
 */
export function fixedViewport(
    root: { clientWidth: number; clientHeight: number } = document.documentElement,
    win: { innerWidth: number; innerHeight: number } = window,
): Size {
    return { width: root.clientWidth || win.innerWidth, height: root.clientHeight || win.innerHeight };
}

/** Where a box of w x h opened at (x, y) sits so it stays inside the viewport (opens up / left when there is no room). */
export function clampToViewport(x: number, y: number, w: number, h: number, vw: number, vh: number): { x: number; y: number } {
    const margin = VIEWPORT_MARGIN;
    return {
        x: Math.max(margin, x + w + margin > vw ? Math.max(margin, vw - w - margin) : x),
        y: Math.max(margin, y + h + margin > vh ? Math.max(margin, vh - h - margin) : y),
    };
}

/**
 * A tooltip: centred above the anchor, below it when there is no room above, never past
 * the left or right edge. A box too tall for either side is moved up until its lower edge
 * keeps the margin (over the anchor: a tooltip takes no pointer events).
 */
export function tipPosition(anchor: Rect, box: Size, viewport: Size, gap = 9): { left: number; top: number } {
    const x = anchor.left + anchor.width / 2 - box.width / 2;
    let y = anchor.top - box.height - gap;
    if (y < VIEWPORT_MARGIN) y = Math.max(VIEWPORT_MARGIN, Math.min(anchor.bottom + gap, viewport.height - box.height - VIEWPORT_MARGIN));
    return { left: Math.max(VIEWPORT_MARGIN, Math.min(x, viewport.width - box.width - VIEWPORT_MARGIN)), top: y };
}

/**
 * A tooltip to the right of its anchor, vertically centred on it — for a narrow
 * column of icon buttons (components/ui/layout/SectionRail.tsx), where a box above would
 * cover the button before it. Without room on the right it falls back to
 * tipPosition.
 */
export function tipPositionRight(anchor: Rect, box: Size, viewport: Size, gap = 9): { left: number; top: number } {
    const left = anchor.right + gap;
    if (left + box.width > viewport.width - VIEWPORT_MARGIN) return tipPosition(anchor, box, viewport, gap);
    const top = anchor.top + anchor.height / 2 - box.height / 2;
    return { left, top: Math.max(VIEWPORT_MARGIN, Math.min(top, viewport.height - box.height - VIEWPORT_MARGIN)) };
}

/**
 * A peek beside its anchor — the setup editor's raider info on hover: right of
 * the anchor, else left of it, top aligned and kept inside the viewport; with
 * room on neither side (a phone) the box above or below (tipPosition). Never
 * over the anchor itself, so the line under the pointer stays draggable.
 */
export function besidePosition(anchor: Rect, box: Size, viewport: Size, gap = 10): { left: number; top: number } {
    const top = Math.max(VIEWPORT_MARGIN, Math.min(anchor.top, viewport.height - box.height - VIEWPORT_MARGIN));
    if (anchor.right + gap + box.width <= viewport.width - VIEWPORT_MARGIN) return { left: anchor.right + gap, top };
    if (anchor.left - gap - box.width >= VIEWPORT_MARGIN) return { left: anchor.left - gap - box.width, top };
    return tipPosition(anchor, box, viewport, gap);
}

/**
 * A menu under its button, its right edge on the button's right edge, kept
 * inside the viewport on both sides: with the box measured, a button near the
 * left edge (a phone row that wrapped) moves the menu right until its left edge
 * keeps the margin; a box wider than the viewport keeps the right margin.
 */
export function belowEndPosition(anchor: Rect, viewport: Size, gap = 6, box?: Size): { top: number; right: number } {
    let right = viewport.width - anchor.right;
    if (box) right = Math.min(right, viewport.width - box.width - VIEWPORT_MARGIN);
    return { top: anchor.bottom + gap, right: Math.max(VIEWPORT_MARGIN, right) };
}

/**
 * A menu under its button, left edges aligned (a button at the start of a row
 * or cell), kept inside the viewport; above the button when there is no room
 * below and enough above.
 */
export function belowStartPosition(anchor: Rect, box: Size, viewport: Size, gap = 6): { left: number; top: number } {
    const left = Math.max(VIEWPORT_MARGIN, Math.min(anchor.left, viewport.width - box.width - VIEWPORT_MARGIN));
    const fitsBelow = viewport.height - anchor.bottom - VIEWPORT_MARGIN >= box.height + gap;
    return { left, top: fitsBelow || anchor.top < box.height + gap ? anchor.bottom + gap : anchor.top - box.height - gap };
}

/**
 * A hover panel of a fixed width: its right edge on the anchor's, below the
 * anchor, flipped above it when there is more room up there and not enough
 * below; its height is capped to the room it has.
 */
export function panelPosition(anchor: Rect, viewport: Size, width = 340, maxHeight = 340): PopoverStyle {
    const w = Math.min(width, viewport.width - 16);
    const left = Math.max(VIEWPORT_MARGIN, Math.min(anchor.right - w, viewport.width - w - VIEWPORT_MARGIN));
    const below = viewport.height - anchor.bottom - 14;
    const above = anchor.top - 14;
    return above > below && below < maxHeight
        ? { left, width: w, bottom: viewport.height - anchor.top + 6, maxHeight: Math.min(maxHeight, above) }
        : { left, width: w, top: anchor.bottom + 6, maxHeight: Math.min(maxHeight, below) };
}

/** Placement: a tooltip over the anchor (see tipPosition). */
export function tipPlacement(gap = 9): Placement {
    return (anchor, box, viewport) => (anchor ? tipPosition(anchor, box, viewport, gap) : {});
}

/** Placement: a peek beside the anchor, right or left of it (see besidePosition). */
export function besidePlacement(gap = 10): Placement {
    return (anchor, box, viewport) => (anchor ? besidePosition(anchor, box, viewport, gap) : {});
}

/** Placement: a menu under its button, right-aligned, kept inside the viewport (see belowEndPosition). */
export function belowEndPlacement(gap = 6): Placement {
    return (anchor, box, viewport) => (anchor ? belowEndPosition(anchor, viewport, gap, box) : {});
}

/** Placement: a menu under its button, left-aligned, flipped above when it must (see belowStartPosition). */
export function belowStartPlacement(gap = 6): Placement {
    return (anchor, box, viewport) => (anchor ? belowStartPosition(anchor, box, viewport, gap) : {});
}

/** Placement: a hover panel of a fixed width (see panelPosition). */
export function panelPlacement(width = 340, maxHeight = 340): Placement {
    return (anchor, _box, viewport) => (anchor ? panelPosition(anchor, viewport, width, maxHeight) : {});
}

/** Placement: a menu at a point (the pointer of a right click), moved back into the viewport. */
export function pointPlacement(x: number, y: number): Placement {
    return (_anchor, box, viewport) => {
        const p = clampToViewport(x, y, box.width, box.height, viewport.width, viewport.height);
        return { left: p.x, top: p.y };
    };
}

/** Whether two placements put the box in the same spot (so a re-measure does not render again). */
export function samePosition(a: PopoverStyle | null, b: PopoverStyle | null): boolean {
    if (!a || !b) return a === b;
    return a.left === b.left && a.top === b.top && a.right === b.right && a.bottom === b.bottom && a.width === b.width && a.maxHeight === b.maxHeight;
}

/**
 * A placement as custom properties (--pop-left, --pop-top, ... #441): the box
 * reads them in the stylesheet (.ui-pop in index.css for the coordinates, the
 * box's own rule for width and height), so no coordinate is an inline style.
 */
export function popoverVars(pos: PopoverStyle | null): Record<string, string> {
    const out: Record<string, string> = {};
    if (!pos) return out;
    const names: Record<keyof PopoverStyle, string> = { left: "--pop-left", top: "--pop-top", right: "--pop-right", bottom: "--pop-bottom", width: "--pop-width", maxHeight: "--pop-max-h" };
    for (const key of Object.keys(names) as (keyof PopoverStyle)[]) {
        const v = pos[key];
        if (v !== undefined) out[names[key]] = `${v}px`;
    }
    return out;
}
