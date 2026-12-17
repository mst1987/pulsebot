// Whether a model picture (stage3d.ts, oblique view #1188) is see-through at a screen point: its box is large and mostly empty, so a
// treant standing behind the boss would otherwise be hidden from the pointer by the boss's empty corners. The picture's alpha is read
// once per file (same origin, /rp-model/...) and kept for the session.

type Alpha = { w: number; h: number; a: Uint8ClampedArray };
const cache = new Map<string, Alpha | null>();
const MAX_FILES = 64;
/** Below this alpha (0..255) a pixel counts as empty; the soft contour of a model is solid enough to grab it by. */
const SOLID = 40;

function alphaOf(img: HTMLImageElement): Alpha | null {
    const src = img.currentSrc || img.src;
    const known = cache.get(src);
    if (known !== undefined) return known;
    let out: Alpha | null = null;
    try {
        const c = document.createElement("canvas");
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        const ctx = c.getContext("2d", { willReadFrequently: true });
        if (ctx) {
            ctx.drawImage(img, 0, 0);
            out = { w: c.width, h: c.height, a: ctx.getImageData(0, 0, c.width, c.height).data };
        }
    } catch {
        out = null;
    }
    if (cache.size >= MAX_FILES) cache.delete(cache.keys().next().value as string);
    cache.set(src, out);
    return out;
}

/**
 * True when the model picture `img` shows nothing at the screen point (x, y) - neither there nor in the pixels right round it -,
 * false when it shows the model there, null when it cannot tell (not loaded yet, no canvas): then the press stays with the model.
 */
export function spriteClearAt(img: Element, x: number, y: number): boolean | null {
    if (typeof HTMLImageElement === "undefined" || !(img instanceof HTMLImageElement) || !img.complete || !img.naturalWidth || !img.naturalHeight) return null;
    const r = img.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    const d = alphaOf(img);
    if (!d) return null;
    const u = Math.floor(((x - r.left) / r.width) * d.w);
    const v = Math.floor(((y - r.top) / r.height) * d.h);
    for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
            const px = u + dx;
            const py = v + dy;
            if (px < 0 || py < 0 || px >= d.w || py >= d.h) continue;
            if (d.a[(py * d.w + px) * 4 + 3] >= SOLID) return false;
        }
    }
    return true;
}

/** Test hook: forgets the read pictures. */
export function clearSpriteAlpha(): void {
    cache.clear();
}
