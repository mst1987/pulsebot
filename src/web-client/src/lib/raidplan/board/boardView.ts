// Zoom and pan of a board: a view setting only (never stored in the plan), the same picture as at "fit", enlarged. The view is {z, ox, oy}: the zoom
// factor (1 = fit = what the read view shows) and where the canvas starts, as fractions of the visible frame. Board points stay where they are:
// converting a screen point to a board fraction is (px - rect.left) / rect.width on the canvas' own (transformed) rectangle, at any zoom.
// Pure and tested (src/web-client/src/lib/boardView.test.ts); written with function declarations and one-line signatures only.
// `ky` (default 1) is the picture's height on the frame at zoom 1 as a share of the frame's height: 1 when the frame has the picture's shape, less when
// the frame is taller than the picture (the oblique read view on a narrow screen, docs/raidplan/stage3d.md) - the picture then sits in the middle
// until it is zoomed taller than the frame.

export const MIN_Z = 0.5;
export const MAX_Z = 4;
export const FIT = { z: 1, ox: 0, oy: 0 };

export type BoardView = { z: number; ox: number; oy: number };

export function clampZoom(z: number): number {
    return Math.max(MIN_Z, Math.min(MAX_Z, isFinite(z) ? z : 1));
}

/** One axis of the offset: zoomed in the image may not leave the frame (its edges stay outside), zoomed out it sits in the middle. */
function clampAxis(o: number, z: number): number {
    return z >= 1 ? Math.max(1 - z, Math.min(0, o)) : (1 - z) / 2;
}

/** A view kept inside its limits. */
export function clampView(v: BoardView, ky = 1): BoardView {
    const z = clampZoom(v.z);
    return { z, ox: clampAxis(v.ox, z), oy: clampAxis(v.oy, z * ky) };
}

/** Zooms to `z` about a point of the frame (fractions of the frame, e.g. the pointer): the board point under it stays under it. */
export function zoomAt(v: BoardView, z: number, px: number, py: number, ky = 1): BoardView {
    const nz = clampZoom(z);
    const bx = (px - v.ox) / v.z;
    const by = (py - v.oy) / v.z;
    return clampView({ z: nz, ox: px - bx * nz, oy: py - by * nz }, ky);
}

/** Moves the picture by a distance given in fractions of the frame. */
export function panBy(v: BoardView, dx: number, dy: number, ky = 1): BoardView {
    return clampView({ z: v.z, ox: v.ox + dx, oy: v.oy + dy }, ky);
}

/** The zoom after a mouse wheel (ctrl + wheel): a smooth exponential step. */
export function wheelZoom(z: number, deltaY: number): number {
    return clampZoom(z * Math.exp(-deltaY * 0.0015));
}

/** The next zoom of the +/- buttons (a step of a quarter, snapped to it). */
export function stepZoom(z: number, dir: number): number {
    const next = dir > 0 ? z * 1.25 : z / 1.25;
    return clampZoom(Math.round(next * 100) / 100);
}

/** A pinch: the view after the two touches went from a distance/centre to another (frame fractions): zoom by the ratio about the centre, then follow the centre's move. */
export function pinchView(v: BoardView, fromDist: number, fromCx: number, fromCy: number, toDist: number, toCx: number, toCy: number, ky = 1): BoardView {
    if (!(fromDist > 0) || !(toDist > 0)) return v;
    const zoomed = zoomAt(v, v.z * (toDist / fromDist), fromCx, fromCy, ky);
    return panBy(zoomed, toCx - fromCx, toCy - fromCy, ky);
}

/** The screen point (client px) of a board point (fractions 0..1) for a frame at (left, top) of the size (w, h): what the canvas' transformed rectangle gives. */
export function boardToScreen(v: BoardView, bx: number, by: number, left: number, top: number, w: number, h: number): { x: number; y: number } {
    return { x: left + (v.ox + bx * v.z) * w, y: top + (v.oy + by * v.z) * h };
}

/** A saved default view of a board: the zoom and the board point (fractions 0..1) in the middle of the frame. */
export type SavedView = { zoom: number; cx: number; cy: number };

/** The view that has a board point in its middle at a zoom (kept inside the limits). */
export function centerOn(z: number, cx: number, cy: number, ky = 1): BoardView {
    const zz = clampZoom(z);
    return clampView({ z: zz, ox: 0.5 - cx * zz, oy: 0.5 - cy * zz * ky }, ky);
}

/** The board point in the middle of the frame. */
export function centerOf(v: BoardView, ky = 1): { cx: number; cy: number } {
    return { cx: (0.5 - v.ox) / v.z, cy: (0.5 - v.oy) / (v.z * ky) };
}

/** The part of the board the frame shows, as fractions of the board (zoomed out it is the whole board). */
export function visibleRect(v: BoardView, ky = 1): { x: number; y: number; w: number; h: number } {
    const w = Math.min(1, 1 / v.z);
    const zy = v.z * ky;
    return { x: v.z >= 1 ? 0 - v.ox / v.z : 0, y: zy >= 1 ? 0 - v.oy / zy : 0, w, h: Math.min(1, 1 / zy) };
}

/**
 * The zoom a frame taller than its picture starts with (the oblique view on a phone, docs/raidplan/stage3d.md): the picture `fill` times the
 * frame's width wide, never less than the whole picture (1) and never more than MAX_Z. It hangs on the width alone, not on the frame's height,
 * so the editor (its height is the splitter's) and the read view (the stage's) start equally wide on the same phone.
 */
export function fillZoom(fill: number): number {
    return fill > 0 ? clampZoom(Math.max(1, fill)) : 1;
}

/**
 * The zoom a view starts from before a saved cutout: the fill zoom on a frame the oblique picture fills (`fill` set and `ky` < 1), else 1.
 * A saved zoom is stored relative to it, so each view (wide, narrow, editor, read view) adds its own fill and the saved share on top.
 */
export function baseZoom(ky: number, fill: number | null): number {
    return fill === null || !(ky < 1) ? 1 : fillZoom(fill);
}

/** Whether a view is zoomed in beyond its base: only then there is a cutout to save. */
export function canSaveView(v: BoardView, base = 1): boolean {
    return v.z / (base > 0 ? base : 1) > 1.001;
}

/**
 * What is stored of a view: null for the whole picture (no zoom beyond `base`, the view's fill zoom), else the zoom relative to `base` and the
 * centre, rounded - so the fill of a narrow editor never ends up in the plan.
 */
export function savedView(v: BoardView, ky = 1, base = 1): SavedView | null {
    if (!canSaveView(v, base)) return null;
    const c = centerOf(clampView(v, ky), ky);
    const rel = clampZoom(v.z / (base > 0 ? base : 1));
    return { zoom: Math.round(rel * 100) / 100, cx: Math.round(c.cx * 10000) / 10000, cy: Math.round(c.cy * 10000) / 10000 };
}

function usable(s: SavedView | null | undefined): s is SavedView {
    return !!s && s.zoom > 1.001 && isFinite(s.cx) && isFinite(s.cy);
}

/** The view a saved one opens with on `base` (the whole picture when there is none or it is not usable). */
export function viewFromSaved(s: SavedView | null | undefined, ky = 1, base = 1): BoardView {
    if (!usable(s)) return clampView(FIT, ky);
    return centerOn(s.zoom * base, Math.max(0, Math.min(1, s.cx)), Math.max(0, Math.min(1, s.cy)), ky);
}

/**
 * The view a board opens with, the same in the editor and the read view (WYSIWYG): the view's own base zoom (`baseZoom`: on a frame the
 * oblique picture fills, `fill` of the frame's height tall) times the saved share, on the saved centre or else on `at`.
 */
export function openView(s: SavedView | null | undefined, ky: number, fill: number | null, at: { cx: number; cy: number } = { cx: 0.5, cy: 0.5 }): BoardView {
    const base = baseZoom(ky, fill);
    if (usable(s)) return viewFromSaved(s, ky, base);
    return base > 1 ? centerOn(base, at.cx, at.cy, ky) : clampView(FIT, ky);
}

/** Whether two views show the same picture (zoom and offset equal to a hair): the editor tells "as in the sheet" from a working zoom. */
export function sameView(a: BoardView, b: BoardView): boolean {
    return Math.abs(a.z - b.z) < 0.005 && Math.abs(a.ox - b.ox) < 0.002 && Math.abs(a.oy - b.oy) < 0.002;
}
