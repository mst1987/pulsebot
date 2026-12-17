// The oblique view of a board (epic #1188, stage 1): ONE fixed camera 45 degrees above the floor, the floor tilted by 45 degrees. Orthographic:
// the floor is only squashed vertically (cos 45) and the frame is exactly as high as the squashed floor (no empty band on top). Zones, lines and
// marks lie flat on the floor; players, bosses and adds stand on their floor point (billboards). Because the projection is a plain scale of the
// canvas, the existing screen -> board mapping (fractions of the canvas' screen rect) stays the exact inverse — drag, draw, rubber band, context
// menu and grips need no second code path. Written with function declarations and one-line signatures only.

import { angleTo, NPC_KEY, portraitUrl } from "./facing";

/**
 * The tilt of the floor in degrees (the camera looks 45 degrees down onto it). Was 55 until 17.12.2026: the map kept only 57 % of its height
 * and read as a thin strip; 45 keeps 71 %. The model sprites are rendered from 35 degrees (scripts/forever-models/raster.js ELEVATION), seen
 * a little flatter than the floor - hardly visible at their size.
 */
export const TILT_DEG = 45;

/** The vertical squash of the floor: cos 45 degrees. */
export const TILT_C = Math.cos((TILT_DEG * Math.PI) / 180);

/**
 * The headroom above the floor as a share of the board's reference height. 0: the frame is exactly the projected floor, so no dead band sits
 * above the map; a figure on the very back edge may reach over the frame's top (the frame clips it, like a zoomed-in view does).
 */
export const HEADROOM = 0;

/** Oblique, the player discs are drawn smaller than from above (a share of their size), so they read as small markers on the floor. */
export const TILT_DISC = 0.66;

/** Oblique, bosses and adds stand a bit larger than from above: with the discs shrunk, the boss stays the biggest figure on the floor. */
export const TILT_FIGURE = 1.16;

/** The size factor of an object on a tilted board: discs (players, groups) shrink, figures (bosses, adds) grow, flat things (marks) stay. */
export function tiltSizeFactor(kind: "disc" | "figure" | "flat"): number {
    return kind === "disc" ? TILT_DISC : kind === "figure" ? TILT_FIGURE : 1;
}

/** Oblique, a raider's name plate over the disc uses this share of the name font from above (stage3d.css keeps the same .82). */
export const TILT_NAME = 0.82;
/** A boss's or add's plate is only a little larger than a raider's, whatever the boss's own size. */
export const TILT_PLATE = 1.15;

/** The font (reference units) of a boss's or add's name plate: from the name font of a default raider disc, not from the boss's size. */
export function tiltPlateFont(raiderNameFont: number): number {
    return raiderNameFont * TILT_NAME * TILT_PLATE;
}

/**
 * The angle (degrees, 0 = right, clockwise) a way of (dx, dy) on the board (0..1 of its width and height) has on the screen: the board's
 * aspect stretches x, the oblique view squeezes y (c = TILT_C, 1 in the top view). The warn arrows of an animation point along it.
 */
export function screenAngle(dx: number, dy: number, aspect: number, c = 1): number {
    const a = (Math.atan2(dy * c, dx * (aspect > 0 ? aspect : 16 / 10)) * 180) / Math.PI;
    return Math.round(((a % 360) + 360) % 360);
}

/** The edge (reference px) of one aura icon on an object of size px: a quarter of it, never under 10. */
export function auraSize(px: number): number {
    return Math.max(10, Math.round(px / 4));
}

/** The aspect (width / height) of the frame of a tilted board whose floor has the aspect `aspect`. */
export function tiltAspect(aspect: number): number {
    return (aspect > 0 ? aspect : 16 / 10) / (TILT_C + HEADROOM);
}

/** Below this share of the stage's height the fitted oblique picture counts as too low (a phone held upright): the read view fills the stage. */
export const TILT_FILL_MIN = 0.45;

/**
 * The zoom the oblique picture then starts with: its width this many times the frame's width (boardView.ts fillZoom; at most 400 %). From the
 * width, not the height, so editor and read view match on the same phone (2.5 = map 975 px wide on 390 px; a proposal).
 */
export const TILT_FILL = 2.5;

/**
 * The oblique read view on a stage of w x h px (docs/raidplan/stage3d.md): null while the fitted picture is at least TILT_FILL_MIN of the height
 * (the frame then takes the picture's shape), else a frame of the whole stage (`aspect`) and the picture's height share of it at zoom 1 (`ky`,
 * boardView.ts) — the view then starts zoomed in instead of showing a thin strip.
 */
export function tiltFrame(w: number, h: number, aspect: number): { aspect: number; ky: number } | null {
    if (!(w > 0) || !(h > 0)) return null;
    const ky = w / tiltAspect(aspect) / h;
    return ky < TILT_FILL_MIN ? { aspect: w / h, ky } : null;
}

/** From this height of the fitted oblique picture (px) and this width of the stage on, the read view cuts the stage to the picture; below it fills. */
export const TILT_CUT_MIN_H = 300;
export const TILT_CUT_MIN_W = 720;

/** The room over the picture's back edge for the figures standing there: this share of the picture's height (a caption's row comes on top of it). */
export const TILT_TOP_SHARE = 0.16;

/**
 * The oblique board is never wider than this (px), in the editor and in the read view alike (PlanBoard caps `--rp-maxw`): on a wide window the
 * picture stops growing instead of the objects shrinking against the floor - a disc, a model, a name keep the same share of the floor in both
 * views at any size (WYSIWYG, docs/raidplan/stage3d.md).
 */
export const TILT_MAX_W = 1600;

/** The board's CSS max width (`--rp-maxw`): what the given height allows at the frame's aspect, oblique never over TILT_MAX_W. */
export function boardMaxW(maxHeight: number | undefined, frameAspect: number, tilt: boolean): string {
    if (maxHeight) return `${Math.round(tilt ? Math.min(maxHeight * frameAspect, TILT_MAX_W) : maxHeight * frameAspect)}px`;
    const byWindow = `calc((100vh - 420px) * ${frameAspect})`;
    return tilt ? `min(${byWindow}, ${TILT_MAX_W}px)` : byWindow;
}

/**
 * On a stage of w x h px, whether the oblique picture fills it zoomed in (a phone, a small window: narrower than TILT_CUT_MIN_W or a fitted
 * picture lower than TILT_CUT_MIN_H, and that picture under TILT_FILL_MIN of the height) - the editor and the read view decide it alike.
 */
export function tiltFill(w: number, h: number, aspect: number): { aspect: number; ky: number } | null {
    if (!(w > 0) || !(h > 0)) return null;
    const fitH = Math.min(w, TILT_MAX_W) / tiltAspect(aspect);
    return w < TILT_CUT_MIN_W || fitH < TILT_CUT_MIN_H ? tiltFrame(w, h, aspect) : null;
}

/** The beat caption's height (anim.css .rp-anim-caption: the count "Takt 2 von 4" and one line of text, its padding and border). */
export const CAPTION_H = 52;

/**
 * The row the read view keeps free over the picture for the beat caption and the "Animation" button (anim.css: 14 px under the stage's top,
 * 52 px on a phone where the zoom sits at the top): the caption stands in its own row and never covers a figure, a name or the map.
 */
export function captionRow(phone: boolean): number {
    return (phone ? 52 : 14) + CAPTION_H + 6;
}

export type TiltLayout = { kind: "cut"; top: number; picH: number; cutH: number } | { kind: "fill"; aspect: number; ky: number };

/**
 * The oblique read view on a stage of w x h px (docs/raidplan/stage3d.md). A narrow stage (a phone, a small window) where the fitted picture would
 * be a thin strip: "fill" - the frame takes the whole stage and the view starts zoomed in (tiltFrame). Else "cut": the picture as a whole,
 * `top` px under the stage's top (`room.top` for the beat caption's own row, then the room for the figures on the back edge - the caption never
 * covers a figure or a name there), `picH` px high, and `room.under` px under it for the zoom and the animation bar; `cutH` is where the stage ends - no empty band above or below the picture.
 */
export function tiltLayout(w: number, h: number, aspect: number, room: { top: number; under: number }): TiltLayout | null {
    if (!(w > 0) || !(h > 0)) return null;
    const fill = tiltFill(w, h - room.top, aspect);
    if (fill) return { kind: "fill", ...fill };
    const fitH = Math.min(w, TILT_MAX_W) / tiltAspect(aspect);
    const top = Math.round(room.top + fitH * TILT_TOP_SHARE);
    const picH = Math.round(Math.max(120, Math.min(fitH, h - top - room.under)));
    return { kind: "cut", top, picH, cutH: top + picH + room.under };
}

/** Where a floor point (fractions 0..1) lands in the frame of the tilted board (fractions 0..1 of the frame). */
export function projectFloor(x: number, y: number): { x: number; y: number } {
    return { x, y: (HEADROOM + y * TILT_C) / (HEADROOM + TILT_C) };
}

/** The floor point under a point of the frame (the inverse of projectFloor). */
export function unprojectFloor(x: number, y: number): { x: number; y: number } {
    return { x, y: (y * (HEADROOM + TILT_C) - HEADROOM) / TILT_C };
}

/** The screen point of a pointer turned into the floor's own (unsquashed) space around a centre, for angles: dy is stretched by 1/cos. */
export function floorDelta(dx: number, dy: number): { x: number; y: number } {
    return { x: dx, y: dy / TILT_C };
}

/** The angle (degrees, 0 = up, clockwise) of a screen point around a screen centre, measured on the floor when the board is oblique. */
export function floorAngle(c: { x: number; y: number }, px: number, py: number, tilt: boolean): number {
    if (!tilt) return angleTo(c.x, c.y, px, py);
    const f = floorDelta(px - c.x, py - c.y);
    return angleTo(0, 0, f.x, f.y);
}

/** The distance of a screen point from a screen centre, measured on the floor when the board is oblique (the size grips scale by it). */
export function floorDistance(c: { x: number; y: number }, px: number, py: number, tilt: boolean): number {
    const f = tilt ? floorDelta(px - c.x, py - c.y) : { x: px - c.x, y: py - c.y };
    return Math.hypot(f.x, f.y);
}

/**
 * The board's size on the floor from its canvas' screen size: oblique, the canvas is squashed by TILT_C, so its floor is h / TILT_C high.
 * Everything measured in yards or turned on the floor (an ability's radius, a turned role group's grips) takes this, not the squashed rect.
 */
export function groundPx(px: { w: number; h: number }, tilt: boolean): { w: number; h: number } {
    return tilt ? { w: px.w, h: px.h / TILT_C } : px;
}

/** The sprite direction (0..7) a figure turned to `angle` (degrees, 0 = up/north, clockwise) shows: 0 faces the viewer, 2 screen left, 4 away, 6 right. */
export function spriteDir(angle: number): number {
    const a = ((((angle || 0) - 180) % 360) + 360) % 360;
    return Math.round(a / 45) % 8;
}

/** One rendered model as the API lists it. */
export interface ModelMeta { key?: string; v?: string | number; height?: number; dirs?: number; size?: { width: number; height: number }; foot?: { x: number; y: number }; pxPerYard?: number }

/** The model key of a board icon key (`boss:3337` -> `boss-3337`, `mob:249823` -> `mob-249823`), else "". */
export function modelKeyOf(iconKey: string): string {
    const m = String(iconKey || "").match(NPC_KEY);
    return m ? `${m[1]}-${m[2]}` : "";
}

/** One picture a figure's portrait may show: the portrait file, or direction 0 of the model sprite cut to its upper part (`crop`). */
export type PortraitSource = { url: string; crop: boolean };

/**
 * The pictures a `boss:` / `mob:` icon key may show as its portrait (palette, top view), in the order they are tried when one fails to load:
 * the portrait file (/bosses/<id>.jpg, /mobs/<id>.png) when the client ships one (portraitFiles.ts), then direction 0 of its model sprite as
 * a crop when one is rendered. Empty for any other key; after the last the caller shows its fallback icon (most Forever mobs have no
 * portrait file, only a model; asking for one anyway would put a 404 in the console).
 */
export function portraitSources(iconKey: string, models: Record<string, ModelMeta>): PortraitSource[] {
    const out: PortraitSource[] = [];
    const m = String(iconKey || "").match(NPC_KEY);
    if (!m) return out;
    const file = portraitUrl(iconKey);
    if (file) out.push({ url: file, crop: false });
    const key = `${m[1]}-${m[2]}`;
    const meta = models[key];
    if (meta && meta.size) {
        const v = meta.v !== undefined && meta.v !== null ? `?v=${encodeURIComponent(String(meta.v))}` : "";
        out.push({ url: `/rp-model/${key}/0.png${v}`, crop: true });
    }
    return out;
}

/** The models of the API answer as a map by key; accepts an object by key and an array of entries with `key`. Entries without size are dropped. */
export function normalizeModels(raw: unknown): Record<string, ModelMeta> {
    const src = raw && typeof raw === "object" && "models" in (raw as object) ? (raw as { models: unknown }).models : raw;
    const list: [string, ModelMeta][] = Array.isArray(src) ? src.map((m: ModelMeta) => [String(m?.key || ""), m]) : src && typeof src === "object" ? Object.entries(src as Record<string, ModelMeta>) : [];
    return Object.fromEntries(list.filter(([k, m]) => k && m && m.size && m.size.width > 0 && m.size.height > 0));
}

/** Pixels of the sprite per yard: given by the model, else estimated from its height in yards (a small margin below the foot). */
export function modelPxPerYard(m: ModelMeta): number {
    if (m.pxPerYard && m.pxPerYard > 0) return m.pxPerYard;
    return m.height && m.height > 0 && m.size ? Math.max(1, m.size.height - 4) / m.height : 1;
}

/** Up to this height (yards) a model is drawn true to scale. */
export const FIGURE_TRUE_YD = 4;
/** No model is drawn taller than this (yards): a dragon of 36 yd or a titan of 72 yd would cover the whole board. */
export const FIGURE_MAX_YD = 8;
/** How softly the height above FIGURE_TRUE_YD approaches FIGURE_MAX_YD (yards): 12 yd is shown as about 7, 18 yd as about 7.6. */
const FIGURE_SOFT_YD = 6;
/** A boss stands a little taller than his adds (before the cap, so the largest bosses still end at FIGURE_MAX_YD). */
export const FIGURE_BOSS = 1.15;

/**
 * The height (yards) a model of `realYd` is drawn with, the same in the editor and the read view: true to scale up to FIGURE_TRUE_YD, above it
 * damped towards FIGURE_MAX_YD - a taller model always stays taller. A boss is lifted by FIGURE_BOSS first.
 */
export function shownHeight(realYd: number, boss = false): number {
    if (!(realYd > 0)) return 0;
    const h = realYd * (boss ? FIGURE_BOSS : 1);
    if (h <= FIGURE_TRUE_YD) return h;
    const room = FIGURE_MAX_YD - FIGURE_TRUE_YD;
    return FIGURE_TRUE_YD + room * (1 - Math.exp(-(h - FIGURE_TRUE_YD) / FIGURE_SOFT_YD));
}

/** How a figure stands on the board: a sprite of the rendered model, or the portrait on a stand when there is none. */
export type Figure = { kind: "sprite"; url: string; w: number; h: number; fx: number; fy: number } | { kind: "portrait" };

/** The figure of an icon on a tilted board: `iconPx` is the icon's size in reference units (taken as two yards), `angle` its facing. */
export function figureOf(iconKey: string, models: Record<string, ModelMeta>, iconPx: number, angle: number): Figure {
    const key = modelKeyOf(iconKey);
    const m = key ? models[key] : undefined;
    if (!m || !m.size) return { kind: "portrait" };
    const dirs = m.dirs && m.dirs > 0 ? m.dirs : 8;
    const dir = dirs >= 8 ? spriteDir(angle) : 0;
    const perYard = modelPxPerYard(m);
    // the model's true height, damped for the board (shownHeight): a 72 yd titan must not cover the map
    const realYd = m.height && m.height > 0 ? m.height : Math.max(1, m.size.height - 4) / perYard;
    const k = ((iconPx * 0.5) / perYard) * (shownHeight(realYd, key.startsWith("boss-")) / realYd);
    const foot = m.foot || { x: m.size.width / 2, y: m.size.height };
    const v = m.v !== undefined && m.v !== null ? `?v=${encodeURIComponent(String(m.v))}` : "";
    return { kind: "sprite", url: `/rp-model/${key}/${dir}.png${v}`, w: m.size.width * k, h: m.size.height * k, fx: foot.x * k, fy: foot.y * k };
}

/** The objects a press on a model picture may mean instead of the model: small standing things, never an area or a line under the boss. */
const THROUGH_KINDS = new Set(["slot", "token", "mark", "icon", "auto", "text"]);

/**
 * A model picture is a large box, mostly see-through: a press on it that also lies on another small object (a raider right behind the boss)
 * means that object. With `seeThrough` (spriteAlpha.ts: is this model picture empty at the press?) a model behind gets the press too
 * where every model in front of it is empty there and it is not (a treant right behind the boss); without it, or where the front model
 * shows itself, the front model keeps it. `hits` is document.elementsFromPoint at the press, top first. Returns the element of the object
 * below that was hit (the press is sent there again, so its own handler grabs it by its own point), or null when the press stays.
 */
export function objectThroughFigure(hits: Element[], seeThrough?: (img: Element) => boolean | null): Element | null {
    let front = true;
    let covered = false;
    for (const el of hits) {
        const obj = el.closest("[data-obj]");
        if (!obj) continue;
        const ref = obj.getAttribute("data-obj") || "";
        const at = ref.indexOf(":");
        if (at < 1 || !THROUGH_KINDS.has(ref.slice(0, at))) continue;
        if (!obj.classList.contains("is-sprite")) return el;
        if (!seeThrough || !el.classList.contains("rp-sprite")) continue;
        const clear = seeThrough(el) === true;
        if (!clear && !front && !covered) return el;
        if (!clear) covered = true;
        front = false;
    }
    return null;
}

/** The z-index of a standing object on a tilted board: further front (bigger y) always above further back; at the same depth the layer order decides. */
export function standZ(y: number, layerZ: number): number {
    const d = Math.round(Math.min(1, Math.max(0, Number.isFinite(y) ? y : 0)) * 399);
    return Math.min(99999, 20000 + d * 200 + Math.min(199, Math.max(0, Math.round((layerZ || 0) / 8))));
}

/** The view a board is shown in: from above (the map as it is) or oblique. */
export type BoardTilt = "top" | "tilt";

/** The stored view of a board (localStorage), oblique by default; `fallback` decides when nothing is stored. */
export function readTilt(storageKey: string, fallback: BoardTilt): BoardTilt {
    try {
        const v = globalThis.localStorage?.getItem(storageKey);
        return v === "top" || v === "tilt" ? v : fallback;
    } catch {
        return fallback;
    }
}

/** Stores the chosen view of a board. */
export function writeTilt(storageKey: string, v: BoardTilt): void {
    try {
        globalThis.localStorage?.setItem(storageKey, v);
    } catch {
        /* private mode: the choice lasts this page only */
    }
}
