// Zoom and pan of a board (lib/raidplan/board/boardView.ts): view only, the board points stay where they are.
import { describe, expect, it } from "vitest";
import * as bv from "../boardView";

const close = (a, b) => expect(a).toBeCloseTo(b, 9);

describe("limits", () => {
    it("zoom is kept between 50 % and 400 %", () => {
        expect(bv.clampZoom(0.1)).toBe(0.5);
        expect(bv.clampZoom(9)).toBe(4);
        expect(bv.clampZoom(NaN)).toBe(1);
        expect(bv.FIT).toEqual({ z: 1, ox: 0, oy: 0 });
    });
    it("zoomed in the picture cannot leave the frame, zoomed out it sits in the middle", () => {
        expect(bv.clampView({ z: 2, ox: 0.4, oy: -3 })).toEqual({ z: 2, ox: 0, oy: -1 });
        expect(bv.clampView({ z: 2, ox: -0.5, oy: -0.5 })).toEqual({ z: 2, ox: -0.5, oy: -0.5 });
        expect(bv.clampView({ z: 0.5, ox: 0.9, oy: -0.2 })).toEqual({ z: 0.5, ox: 0.25, oy: 0.25 });
    });
});

describe("zoom to the pointer", () => {
    it("the board point under the pointer stays under it, a frame that is not at the window's origin included", () => {
        const v = { z: 1, ox: 0, oy: 0 };
        const left = 240;
        const top = 96;
        const w = 800;
        const h = 500;
        const b = { x: 0.375, y: 0.24 };
        const before = bv.boardToScreen(v, b.x, b.y, left, top, w, h);
        const z2 = bv.zoomAt(v, 2.5, (before.x - left) / w, (before.y - top) / h);
        const after = bv.boardToScreen(z2, b.x, b.y, left, top, w, h);
        close(after.x, before.x);
        close(after.y, before.y);
        expect(z2.z).toBe(2.5);
    });
    it("zooming at a corner stays clamped (no gap) and zooming back to fit restores the origin", () => {
        const v = bv.zoomAt({ z: 1, ox: 0, oy: 0 }, 3, 1, 1);
        expect(v.ox).toBeCloseTo(-2, 9);
        expect(v.oy).toBeCloseTo(-2, 9);
        const back = bv.zoomAt(v, 1, 0.5, 0.5);
        expect(back).toEqual({ z: 1, ox: 0, oy: 0 });
    });
});

describe("pan, wheel, buttons and pinch", () => {
    it("pans by a distance of the frame and stays inside", () => {
        expect(bv.panBy({ z: 2, ox: -0.5, oy: -0.5 }, 0.2, -0.2)).toEqual({ z: 2, ox: -0.3, oy: -0.7 });
        expect(bv.panBy({ z: 2, ox: -0.5, oy: -0.5 }, 5, 5)).toEqual({ z: 2, ox: 0, oy: 0 });
        expect(bv.panBy({ z: 1, ox: 0, oy: 0 }, 0.3, 0.3)).toEqual({ z: 1, ox: 0, oy: 0 });
    });
    it("the wheel zooms smoothly (up = in) and the buttons step by a quarter", () => {
        expect(bv.wheelZoom(1, -100)).toBeGreaterThan(1);
        expect(bv.wheelZoom(1, 100)).toBeLessThan(1);
        expect(bv.wheelZoom(3.9, -1000)).toBe(4);
        expect(bv.stepZoom(1, 1)).toBe(1.25);
        expect(bv.stepZoom(1.25, -1)).toBe(1);
        expect(bv.stepZoom(4, 1)).toBe(4);
        expect(bv.stepZoom(0.5, -1)).toBe(0.5);
    });
    it("a pinch zooms by the ratio about its centre and follows the centre's move", () => {
        const v = bv.pinchView({ z: 1, ox: 0, oy: 0 }, 0.2, 0.5, 0.5, 0.4, 0.5, 0.5);
        expect(v.z).toBe(2);
        close(v.ox, -0.5);
        const moved = bv.pinchView({ z: 2, ox: -0.5, oy: -0.5 }, 0.2, 0.5, 0.5, 0.2, 0.6, 0.5);
        expect(moved).toEqual({ z: 2, ox: -0.4, oy: -0.5 });
        expect(bv.pinchView({ z: 2, ox: -0.5, oy: -0.5 }, 0, 0.5, 0.5, 0.3, 0.5, 0.5)).toEqual({ z: 2, ox: -0.5, oy: -0.5 });
    });
});

describe("saved default view", () => {
    it("centre and visible rectangle agree, the centre is where the frame's middle is", () => {
        const v = bv.centerOn(2.5, 0.3, 0.6);
        const c = bv.centerOf(v);
        close(c.cx, 0.3);
        close(c.cy, 0.6);
        const r = bv.visibleRect(v);
        close(r.w, 0.4);
        close(r.x + r.w / 2, 0.3);
        expect(bv.visibleRect(bv.FIT)).toMatchObject({ w: 1, h: 1 });
    });
    it("a centre near the edge is kept inside the picture (no gap)", () => {
        const v = bv.centerOn(2, 0.02, 0.98);
        const r = bv.visibleRect(v);
        expect(r.x).toBeGreaterThanOrEqual(-1e-9);
        expect(r.y + r.h).toBeLessThanOrEqual(1 + 1e-9);
    });
    it("stores nothing for the whole picture, rounds the rest, and opens the same view again", () => {
        expect(bv.savedView(bv.FIT)).toBe(null);
        expect(bv.savedView({ z: 0.7, ox: 0.15, oy: 0.15 })).toBe(null);
        const s = bv.savedView(bv.centerOn(2.5, 0.3, 0.6));
        expect(s).toEqual({ zoom: 2.5, cx: 0.3, cy: 0.6 });
        const back = bv.viewFromSaved(s);
        close(bv.centerOf(back).cx, 0.3);
        expect(back.z).toBe(2.5);
    });
    it("an unusable saved view opens the whole picture", () => {
        expect(bv.viewFromSaved(null)).toEqual(bv.FIT);
        expect(bv.viewFromSaved({ zoom: 1, cx: 0.5, cy: 0.5 })).toEqual(bv.FIT);
        expect(bv.viewFromSaved({ zoom: 2, cx: NaN, cy: 0.5 })).toEqual(bv.FIT);
        expect(bv.viewFromSaved({ zoom: 99, cx: 5, cy: -1 }).z).toBe(4);
    });
});

describe("frame taller than the picture (ky < 1, oblique read view)", () => {
    it("the fitted picture may not be pushed off its band and a zoomed one fills the frame", () => {
        // ky 0.25: the picture is a quarter of the frame high at zoom 1, so it stays centred there
        expect(bv.clampView({ z: 1, ox: 0, oy: 0.3 }, 0.25)).toEqual({ z: 1, ox: 0, oy: 0.375 });
        // at zoom 4 it fills the frame exactly: no room up or down
        const v = bv.clampView({ z: 4, ox: -1, oy: 0.4 }, 0.25);
        close(v.oy, 0);
    });
    it("centre and visible part use the band, round trip included", () => {
        const v = bv.centerOn(4, 0.4, 0.6, 0.5);
        const c = bv.centerOf(v, 0.5);
        close(c.cx, 0.4);
        close(c.cy, 0.6);
        const r = bv.visibleRect(v, 0.5);
        close(r.y + r.h / 2, 0.6);
        close(r.h, 0.5);
        // still lower than the frame: the band stays centred whatever centre was asked
        close(bv.centerOf(bv.centerOn(3, 0.4, 0.6, 0.3), 0.3).cy, 0.5);
    });
    it("the whole picture without a saved view is centred in the band", () => {
        expect(bv.viewFromSaved(null, 0.5)).toEqual({ z: 1, ox: 0, oy: 0.25 });
        expect(bv.viewFromSaved(null)).toEqual(bv.FIT);
    });
    it("fillZoom is the width multiple, never below the whole picture nor above MAX_Z", () => {
        close(bv.fillZoom(2), 2);
        expect(bv.fillZoom(0.7)).toBe(1);
        expect(bv.fillZoom(9)).toBe(4);
    });
    it("the fill zoom hangs on the width only: frames of any height (editor splitter, read stage) start alike", () => {
        expect(bv.baseZoom(0.338, 2.5)).toBe(bv.baseZoom(0.244, 2.5));
        close(bv.openView(null, 0.338, 2.5).z, 2.5);
        close(bv.openView(null, 0.244, 2.5).z, 2.5);
    });
});

describe("start view shared by editor and read view (openView)", () => {
    it("no fill: the saved view as it is", () => {
        expect(bv.openView(null, 1, null)).toEqual(bv.FIT);
        expect(bv.openView({ zoom: 2, cx: 0.3, cy: 0.6 }, 1, 2)).toEqual(bv.viewFromSaved({ zoom: 2, cx: 0.3, cy: 0.6 }));
    });
    it("a narrow frame zooms in to the fill share around the given point", () => {
        const v = bv.openView(null, 0.35, 2, { cx: 0.4, cy: 0.5 });
        close(v.z, 2);
        const c = bv.centerOf(v, 0.35);
        close(c.cx, 0.4);
    });
    it("a saved zoom is a share on top of the view's own fill, on its own centre", () => {
        // fill zoom 2 on this frame: saved 1.5 opens at 3
        const v = bv.openView({ zoom: 1.5, cx: 0.6, cy: 0.5 }, 0.35, 2);
        close(v.z, 3);
        close(bv.centerOf(v, 0.35).cx, 0.6);
        // a wide frame (no fill) opens the same share as it is
        close(bv.openView({ zoom: 1.5, cx: 0.6, cy: 0.5 }, 1, 2).z, 1.5);
    });
    it("the fill zoom alone is never stored and saving only takes the share beyond it", () => {
        const base = bv.baseZoom(0.35, 2);
        close(base, 2);
        expect(bv.baseZoom(0.35, null)).toBe(1);
        expect(bv.baseZoom(1, 2)).toBe(1);
        const start = bv.openView(null, 0.35, 2);
        expect(bv.canSaveView(start, base)).toBe(false);
        expect(bv.savedView(start, 0.35, base)).toBe(null);
        const zoomed = bv.centerOn(3, 0.4, 0.5, 0.35);
        expect(bv.canSaveView(zoomed, base)).toBe(true);
        const s = bv.savedView(zoomed, 0.35, base);
        expect(s && s.zoom).toBe(1.5);
        // opened again on the same frame: the same picture
        const back = bv.openView(s, 0.35, 2);
        close(back.z, 3);
        close(back.ox, zoomed.ox);
    });
    it("savedView stores the centre of a ky frame so it opens the same way", () => {
        const v = bv.centerOn(2.5, 0.3, 0.6, 0.5);
        const back = bv.viewFromSaved(bv.savedView(v, 0.5), 0.5);
        close(back.z, v.z);
        close(back.ox, v.ox);
        close(back.oy, v.oy);
    });
});
