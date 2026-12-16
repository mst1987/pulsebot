import type { RaidplanBoard } from "../../../api";
import type { ObjectKind } from "../model";
import { autoStyleOf, patchAutoStyle } from "./autoStyle";

// ---- one layer order over every kind of board object (docs/raidplan/board.md "Ebenen") ----
//
// Every object has an optional `z` (an auto object in its autoStyle). Its level is the base of its kind
// plus that z; the board is drawn and listed by (level, kind, place in its list). The bases are the order
// the board always had, so a board without any z looks as before: areas at the back, then lines, marks,
// icons (a boss), the mobs of the tank rows, slots, player tokens, the tanks of the tank rows, texts, the
// chips of the groups on top. What the orga cannot order itself (the upright content of the role areas, links,
// trails, the rings and raiders of the groups) sits in PSEUDO_LAYERS between them. "In den Vordergrund" / "In den Hintergrund" put an object above / below everything,
// whatever its kind; "eine Ebene vor / zurück" swaps it with its neighbour in that order.

/** The highest |z| that is stored (the server clamps to the same). */
export const Z_LIMIT = 100000;

// a group (slot kind "group") is ordered by its chip, which always lay above the texts; its raiders and its ring keep the
// places they had (groupBodies / groupRings below)
const BASE = { zone: 100, line: 200, mark: 300, icon: 400, autoMob: 500, slot: 600, token: 700, autoTank: 800, text: 900, group: 950 };
const RANK = { zone: 0, line: 1, mark: 2, icon: 3, autoMob: 4, slot: 5, token: 6, autoTank: 7, text: 8, group: 9 };

/**
 * Drawn between the kinds but not ordered by the orga, each where it always lay: the upright content of the role areas (above
 * every area), the assignment links (above the areas), the animation trails (above the lines), the dashed rings of the groups
 * (above the trails, below every mark, icon and token) and the raiders of a group (among the slots, below the tokens).
 */
export const PSEUDO_LAYERS = {
    roleUps: { level: 149, rank: 0.4 },
    links: { level: 150, rank: 0.5 },
    trails: { level: 250, rank: 1.5 },
    groupRings: { level: 250, rank: 1.6 },
    groupBodies: { level: BASE.slot, rank: RANK.slot },
};

export type LayerKind = "zone" | "line" | "mark" | "icon" | "slot" | "token" | "text" | "auto";
export type LayerEntry = { kind: LayerKind; id: string; level: number; rank: number; index: number; base: number };

/** A stored z as it counts: an integer within ±Z_LIMIT, 0 when missing or broken (a number in a string counts, as on the server). */
export function clampZ(z: unknown): number {
    const v = typeof z === "string" && z.trim() !== "" ? Number(z) : z;
    const n = typeof v === "number" && Number.isFinite(v) ? Math.round(v) : 0;
    return Math.max(-Z_LIMIT, Math.min(Z_LIMIT, n)) || 0;
}

function slotOf(kind: string, id: string, group?: boolean): keyof typeof BASE {
    if (kind === "auto") return id.indexOf("t:") === 0 ? "autoTank" : "autoMob";
    if (kind === "slot" && group) return "group";
    return kind as keyof typeof BASE;
}

/** The auto objects that take part: those standing on the map now (autoAt), else those with a look of their own. */
function autoKeysOf(board: RaidplanBoard): string[] {
    return Object.keys(board.autoAt || board.autoStyle || {});
}

function cmp(a: { level: number; rank: number; index: number }, b: { level: number; rank: number; index: number }): number {
    return a.level - b.level || a.rank - b.rank || a.index - b.index;
}

/**
 * Every object of the board from back to front. Hidden objects are in it (the layer list shows them), a role slot
 * that is not on the map is not. `autoKeys` = the auto objects to include (default: see autoKeysOf).
 */
export function layerOrder(board: RaidplanBoard, autoKeys?: string[]): LayerEntry[] {
    const out: LayerEntry[] = [];
    const add = (kind: LayerKind, id: string, z: unknown, index: number, group?: boolean) => {
        const slot = slotOf(kind, id, group);
        out.push({ kind, id, level: BASE[slot] + clampZ(z), rank: RANK[slot], index, base: BASE[slot] });
    };
    board.zones.forEach((o, i) => add("zone", o.id, o.z, i));
    board.lines.forEach((o, i) => add("line", o.id, o.z, i));
    board.marks.forEach((o, i) => add("mark", o.id, o.z, i));
    board.icons.forEach((o, i) => add("icon", o.id, o.z, i));
    board.slots.forEach((o, i) => { if (o.placed !== false) add("slot", o.id, o.z, i, o.kind === "group"); });
    board.tokens.forEach((o, i) => add("token", o.userId, o.z, i));
    board.texts.forEach((o, i) => add("text", o.id, o.z, i));
    (autoKeys || autoKeysOf(board)).forEach((key, i) => add("auto", key, autoStyleOf(board, key).z, i));
    return out.sort(cmp);
}

export function layerKey(kind: string, id: string): string {
    return kind + ":" + id;
}

export type LayerZIndex = {
    /** every object (key layerKey(kind, id)) */
    of: Map<string, number>;
    links: number;
    trails: number;
    /** the upright content of a role area (key: zone id): above every area, above its own area when that one was moved further up */
    roleUps: Map<string, number>;
    /** a group's dashed ring and its raiders (key: slot id): where they lay before there was an order, moved by the group's z */
    groupRings: Map<string, number>;
    groupBodies: Map<string, number>;
};

/** The z-index step between two objects: an object draws parts of itself +1 / +2 above it, the pseudo layers get +3 … +7. */
const STEP = 8;

type Spot = { level: number; rank: number; index: number };

/**
 * The CSS z-index of every object in one stacking context: 8, 16, 24 ... in layer order, so an object may draw parts of
 * itself one or two above it, and the pseudo layers sit between two neighbours (+3 and up, in their own order when
 * several fall into the same gap). With no z anywhere this is exactly the order the board had before there was a layer
 * order (docs/raidplan/board.md "Layer order").
 */
export function layerZIndex(board: RaidplanBoard, autoKeys?: string[]): LayerZIndex {
    const order = layerOrder(board, autoKeys);
    const of = new Map<string, number>();
    order.forEach((e, i) => of.set(layerKey(e.kind, e.id), (i + 1) * STEP));
    // every pseudo layer: the gap it falls into, then within one gap its own order (level, rank; not the index, so the
    // upright content of all areas shares one z-index and the DOM order decides between them, as it always did)
    const spots: { put: (z: number) => void; p: Spot; gap: number }[] = [];
    const want = (p: Spot, put: (z: number) => void) => spots.push({ put, p, gap: order.filter((e) => cmp(e, p) < 0).length });
    const roleUps = new Map<string, number>();
    const groupRings = new Map<string, number>();
    const groupBodies = new Map<string, number>();
    const fixed = { links: 0, trails: 0 };
    order.forEach((e) => {
        if (e.kind === "zone") {
            const p = PSEUDO_LAYERS.roleUps;
            want({ level: Math.max(p.level, e.level), rank: p.rank, index: e.index }, (z) => roleUps.set(e.id, z));
        } else if (e.kind === "slot" && e.base === BASE.group) {
            const z = e.level - e.base;
            want({ level: PSEUDO_LAYERS.groupRings.level + z, rank: PSEUDO_LAYERS.groupRings.rank, index: e.index }, (v) => groupRings.set(e.id, v));
            want({ level: PSEUDO_LAYERS.groupBodies.level + z, rank: PSEUDO_LAYERS.groupBodies.rank, index: e.index }, (v) => groupBodies.set(e.id, v));
        }
    });
    want({ ...PSEUDO_LAYERS.links, index: 0 }, (z) => { fixed.links = z; });
    want({ ...PSEUDO_LAYERS.trails, index: 0 }, (z) => { fixed.trails = z; });
    const byGap = new Map<number, typeof spots>();
    spots.forEach((s) => byGap.set(s.gap, (byGap.get(s.gap) || []).concat([s])));
    byGap.forEach((list, gap) => {
        const keys = Array.from(new Set(list.map((s) => s.p.level + ":" + s.p.rank)))
            .map((k) => k.split(":").map(Number)).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((k) => k.join(":"));
        list.forEach((s) => s.put(gap * STEP + Math.min(STEP - 1, 3 + keys.indexOf(s.p.level + ":" + s.p.rank))));
    });
    return { of, links: fixed.links, trails: fixed.trails, roleUps, groupRings, groupBodies };
}

function withZ<T extends { z?: number }>(o: T, z: number): T {
    const next = { ...o };
    if (z) next.z = z; else delete next.z;
    return next;
}

/** Writes the levels back as z (level − base), only where they changed. */
function writeLevels(board: RaidplanBoard, changed: LayerEntry[]): RaidplanBoard {
    if (!changed.length) return board;
    const zOf = new Map<string, number>();
    changed.forEach((e) => zOf.set(layerKey(e.kind, e.id), clampZ(e.level - e.base)));
    const map = <T extends { z?: number }>(kind: LayerKind, list: T[], idOf: (o: T) => string): T[] => {
        if (!changed.some((e) => e.kind === kind)) return list;
        return list.map((o) => {
            const z = zOf.get(layerKey(kind, idOf(o)));
            return z === undefined ? o : withZ(o, z);
        });
    };
    let next: RaidplanBoard = {
        ...board,
        zones: map("zone", board.zones, (o) => o.id),
        lines: map("line", board.lines, (o) => o.id),
        marks: map("mark", board.marks, (o) => o.id),
        icons: map("icon", board.icons, (o) => o.id),
        slots: map("slot", board.slots, (o) => o.id),
        tokens: map("token", board.tokens, (o) => o.userId),
        texts: map("text", board.texts, (o) => o.id),
    };
    changed.filter((e) => e.kind === "auto").forEach((e) => { next = patchAutoStyle(next, e.id, { z: zOf.get(layerKey("auto", e.id)) }); });
    return next;
}

/**
 * Moves one object in the layer order of the whole board: "front" / "back" = above / below everything (the map stays
 * at the back), "up" / "down" = one step past its neighbour. Only the z of the objects that have to give way changes;
 * an object already at the end stays as it is. A member counts as its group (the caller maps it).
 */
export function reorderLayer(board: RaidplanBoard, kind: ObjectKind, id: string, dir: string): RaidplanBoard {
    if (kind === "member") return board;
    const keys = kind === "auto" ? Array.from(new Set(autoKeysOf(board).concat([id]))) : undefined;
    const order = layerOrder(board, keys);
    const from = order.findIndex((e) => e.kind === kind && e.id === id);
    if (from < 0) return board;
    const last = order.length - 1;
    const to = dir === "front" ? last : dir === "back" ? 0 : dir === "up" ? Math.min(last, from + 1) : dir === "down" ? Math.max(0, from - 1) : from;
    if (to === from) return board;
    const list = order.map((e) => ({ ...e }));
    const item = list.splice(from, 1)[0];
    list.splice(to, 0, item);
    const before = new Map(order.map((e) => [layerKey(e.kind, e.id), e.level]));
    if (to > from) {
        // walking forward from the moved one: each must lie above the one before it
        for (let k = to; k <= last; k++) {
            if (k === 0 || cmp(list[k], list[k - 1]) > 0) { if (k > to) break; continue; }
            list[k].level = list[k - 1].level + 1;
        }
    } else {
        for (let k = to; k >= 0; k--) {
            if (k === last || cmp(list[k], list[k + 1]) < 0) { if (k < to) break; continue; }
            list[k].level = list[k + 1].level - 1;
        }
    }
    return writeLevels(board, list.filter((e) => before.get(layerKey(e.kind, e.id)) !== e.level));
}

/** Where an object stands in the layer order (0 = at the back), -1 when it is not in it. */
export function layerPosition(board: RaidplanBoard, kind: ObjectKind, id: string): number {
    return layerOrder(board).findIndex((e) => e.kind === kind && e.id === id);
}
