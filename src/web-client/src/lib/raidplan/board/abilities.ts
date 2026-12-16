import type { CatalogAbility, RaidplanBoard, RaidplanZone, RaidplanZoneType } from "../../../api";
import { t } from "../../../i18n";
import { MIN_ZONE, newLook, type Rect, type ZoneGrip, ZONE_COLORS } from "../model";

// Boss abilities on the board (docs/raidplan/abilities.md): a catalog ability is put on the map in its true size in yards. The board is
// BOARD_YARDS wide (a fixed scale, a proposal: a raid room is about that wide); its height in yards follows from its aspect (width / height).
// A circle of radius r is a zone 2r / BOARD_YARDS wide and that times the aspect high, so it stays round on every board. What the catalog does
// not know (radius, length, angle: null) is filled with a default that the inspector marks as such.

/** How many yards the board is wide. */
export const BOARD_YARDS = 100;
/** The aspect (width / height) of a board whose map has not reported its own yet. */
export const DEFAULT_ASPECT = 16 / 10;
/** The values used where the catalog has none (marked as default in the inspector). */
export const ABILITY_DEFAULTS = { radius: 10, cone: 20, angle: 90, lineLength: 40, lineWidth: 6 };
/** The opening of a cone: 15 .. 360 degrees. */
export const CONE_SPAN = { min: 15, max: 360, step: 15 };

/** Yards as a share of the board's width / height, and back. */
export const yardsToW = (yd: number): number => yd / BOARD_YARDS;
export const yardsToH = (yd: number, aspect: number): number => (yd * aspect) / BOARD_YARDS;
export const wToYards = (w: number): number => w * BOARD_YARDS;
export const hToYards = (h: number, aspect: number): number => (h * BOARD_YARDS) / aspect;

const aspectOf = (aspect: number | undefined): number => (aspect && aspect > 0 ? aspect : DEFAULT_ASPECT);

/** The largest radius in yards that still fits on the board (the shorter side). */
export function maxRadius(aspect: number): number {
    const a = aspectOf(aspect);
    return Math.floor(Math.min(BOARD_YARDS, BOARD_YARDS / a) / 2);
}

/** A size of an ability that the catalog may not know (then ABILITY_DEFAULTS stands in, the size is estimated). */
export type AbilityPart = "radius" | "length" | "angle" | "width";

/**
 * Which of an ability's sizes are estimated (no catalog value; a band's width always is, the sources give one number) and, when the
 * catalog's size is larger than the board allows (maxRadius round, BOARD_YARDS for a band), that catalog size in yards (else null).
 */
export function abilitySize(a: Pick<CatalogAbility, "shape" | "radius" | "length" | "angle">, aspect?: number): { estimated: AbilityPart[]; capped: number | null } {
    const form = abilityForm(a);
    if (form === "icon") return { estimated: [], capped: null };
    const max = maxRadius(aspectOf(aspect));
    if (form === "ellipse") return { estimated: a.radius == null ? ["radius"] : [], capped: a.radius != null && a.radius > max ? a.radius : null };
    const reach = a.length ?? a.radius;
    const estimated: AbilityPart[] = reach == null ? ["length"] : [];
    if (form === "cone") {
        if (a.angle == null) estimated.push("angle");
        return { estimated, capped: reach != null && reach > max ? reach : null };
    }
    estimated.push("width");
    return { estimated, capped: reach != null && reach > BOARD_YARDS ? reach : null };
}

/** An ability's notes for the palette and the inspector: "Größe geschätzt: Öffnung", "auf 31 yd gekappt, Katalog 50 yd". */
export function abilityNotes(a: Pick<CatalogAbility, "shape" | "radius" | "length" | "angle">, aspect?: number): string[] {
    const { estimated, capped } = abilitySize(a, aspect);
    const notes: string[] = [];
    if (estimated.length > 0) notes.push(t("raidBoard.ability.estimatedTip", { parts: estimated.map((p) => t(`raidBoard.ability.part.${p}`)).join(", ") }));
    if (capped != null) notes.push(t("raidBoard.ability.cappedTip", { max: abilityForm(a) === "rect" ? BOARD_YARDS : maxRadius(aspectOf(aspect)), n: capped }));
    return notes;
}

/** The zone type of an ability: stack in it = safe, a tool = neutral, everything else = danger. */
export function abilityZoneType(a: Pick<CatalogAbility, "action" | "tool">): RaidplanZoneType {
    if (a.tool) return "neutral";
    return a.action === "stack" ? "healthy" : "danger";
}

/** How an ability goes on the board: an area (round, a cone or a band) or, without a size, an icon with its name. */
export function abilityForm(a: Pick<CatalogAbility, "shape" | "radius">): "ellipse" | "cone" | "rect" | "icon" {
    if (a.shape === "cone") return "cone";
    if (a.shape === "line") return "rect";
    if (a.shape === "circle-boss" || a.shape === "circle-target" || a.shape === "puddle") return "ellipse";
    // an aura on a player, or an "other" ability whose source gives a radius (Malady 100 yd round the boss): a circle as well
    if ((a.shape === "aura-player" || a.shape === "other") && a.radius != null) return "ellipse";
    return "icon";
}

/** Where the boss stands on the board: a boss icon placed by hand, else one the tank rows put there (null = none). */
export function bossPoint(board: RaidplanBoard): { x: number; y: number } | null {
    const icon = board.icons.find((i) => !i.hidden && ((i.mobId || "").slice(0, 2) === "b:" || i.iconKey.slice(0, 5) === "boss:"));
    if (icon) return { x: icon.x, y: icon.y };
    const at = board.autoAt || {};
    const key = Object.keys(at).find((k) => k.slice(0, 4) === "m:b:");
    return key ? at[key] : null;
}

/** A round area (or a cone's box) of radius r yards round a point, kept on the board. */
export function circleRect(cx: number, cy: number, radius: number, aspect: number): Rect {
    const a = aspectOf(aspect);
    const r = Math.max(1, Math.min(maxRadius(a), radius));
    const w = yardsToW(2 * r);
    const h = yardsToH(2 * r, a);
    return { x: Math.max(0, Math.min(1 - w, cx - w / 2)), y: Math.max(0, Math.min(1 - h, cy - h / 2)), w, h };
}

/** The zone an ability becomes, centred on `p` (the boss for an area round the boss when nothing else was given); null = it is an icon. */
export function abilityZone(a: CatalogAbility, id: string, p: { x: number; y: number }, aspect: number): RaidplanZone | null {
    const form = abilityForm(a);
    if (form === "icon") return null;
    const asp = aspectOf(aspect);
    const type = abilityZoneType(a);
    let rect: Rect;
    let extra: Partial<RaidplanZone> = {};
    if (form === "rect") {
        const len = Math.min(BOARD_YARDS, a.length ?? a.radius ?? ABILITY_DEFAULTS.lineLength);
        const w = yardsToW(len);
        const h = Math.min(1, yardsToH(ABILITY_DEFAULTS.lineWidth, asp));
        rect = { x: Math.max(0, Math.min(1 - w, p.x - w / 2)), y: Math.max(0, Math.min(1 - h, p.y - h / 2)), w, h };
    } else if (form === "cone") {
        rect = circleRect(p.x, p.y, a.length ?? a.radius ?? ABILITY_DEFAULTS.cone, asp);
        extra = { rotation: 0, arcSpan: a.angle ?? ABILITY_DEFAULTS.angle };
    } else {
        rect = circleRect(p.x, p.y, a.radius ?? ABILITY_DEFAULTS.radius, asp);
    }
    return {
        id, shape: form, type, label: a.name, color: ZONE_COLORS[type], ...rect, ...extra, ability: a.id, icon: a.areaIcon || a.icon, ...newLook(0.3),
    };
}

/** Whether a zone keeps its round outline when it is sized (an ability's circle or cone). */
export function isRoundAbility(z: Pick<RaidplanZone, "ability" | "shape">): boolean {
    return !!z.ability && (z.shape === "ellipse" || z.shape === "cone");
}

/** The radius in yards of a round zone (half its width). */
export function zoneRadius(z: Pick<RaidplanZone, "w">): number {
    return Math.round(wToYards(z.w) / 2);
}

/** A round zone with a new radius in yards, about the same middle. */
export function withRadius(z: Rect, radius: number, aspect: number): Rect {
    return circleRect(z.x + z.w / 2, z.y + z.h / 2, radius, aspect);
}

/**
 * Sizing a round ability by a grip: the radius follows the pointer's distance from the middle (a corner grip sits r * sqrt 2 away, an
 * edge grip r), the outline stays round and keeps its middle. `p` is the pointer on the board (0..1), `px` the board's size in pixels.
 */
export function resizeRound(start: Rect, grip: ZoneGrip, p: { x: number; y: number }, px: { w: number; h: number }): Rect {
    const cx = start.x + start.w / 2;
    const cy = start.y + start.h / 2;
    const dist = Math.hypot((p.x - cx) * px.w, (p.y - cy) * px.h);
    const r = Math.max(MIN_ZONE * px.w / 2, grip.length === 2 ? dist / Math.SQRT2 : dist);
    const aspect = px.h > 0 ? px.w / px.h : DEFAULT_ASPECT;
    return circleRect(cx, cy, wToYards((2 * r) / px.w) / 2, aspect);
}

/** The size of a zone in yards for its badge at the grips: "Radius 10 yd", "Kegel 20 yd, 90°" or "6 × 40 yd". */
export function zoneYardText(z: Pick<RaidplanZone, "shape" | "w" | "h" | "arcSpan">, aspect: number): string {
    const asp = aspectOf(aspect);
    const wy = Math.round(wToYards(z.w));
    const hy = Math.round(hToYards(z.h, asp));
    if (z.shape === "cone") return t("raidBoard.ability.yardsCone", { n: Math.round(wy / 2), a: Math.round(z.arcSpan ?? ABILITY_DEFAULTS.angle) });
    if (z.shape === "ellipse" && Math.abs(wy - hy) <= 1) return t("raidBoard.ability.yardsRadius", { n: Math.round(wy / 2) });
    return t("raidBoard.ability.yardsBox", { w: wy, h: hy });
}

/** An ability's size as it goes on the board (defaults filled in, capped to the board) with its notes, for the palette's tooltip; "" = an icon. */
export function abilitySizeText(a: CatalogAbility): string {
    const form = abilityForm(a);
    if (form === "icon") return "";
    const max = maxRadius(DEFAULT_ASPECT);
    let base: string;
    if (form === "cone") base = t("raidBoard.ability.yardsCone", { n: Math.min(max, a.length ?? a.radius ?? ABILITY_DEFAULTS.cone), a: a.angle ?? ABILITY_DEFAULTS.angle });
    else if (form === "rect") base = t("raidBoard.ability.yardsBox", { w: Math.min(BOARD_YARDS, a.length ?? a.radius ?? ABILITY_DEFAULTS.lineLength), h: ABILITY_DEFAULTS.lineWidth });
    else base = t("raidBoard.ability.yardsRadius", { n: Math.min(max, a.radius ?? ABILITY_DEFAULTS.radius) });
    const notes = abilityNotes(a);
    return notes.length > 0 ? `${base} (${notes.join("; ")})` : base;
}

/** The wedge of a cone in a 100 x 100 box: the tip in the middle, `span` degrees wide, pointing `rotation` degrees (0 = up, clockwise). */
export function conePath(span: number, rotation: number): string {
    const s = Math.max(CONE_SPAN.min, Math.min(CONE_SPAN.max, span));
    if (s >= 360) return "M 50 0 A 50 50 0 1 1 49.99 0 Z";
    const at = (deg: number) => {
        const rad = ((deg - 90) * Math.PI) / 180;
        return `${(50 + 50 * Math.cos(rad)).toFixed(2)} ${(50 + 50 * Math.sin(rad)).toFixed(2)}`;
    };
    const a0 = rotation - s / 2;
    const a1 = rotation + s / 2;
    return `M 50 50 L ${at(a0)} A 50 50 0 ${s > 180 ? 1 : 0} 1 ${at(a1)} Z`;
}

/** The abilities of a boss for the palette (its own first by name), and the tools every boss of the version has. */
export function abilitiesFor(list: CatalogAbility[] | undefined, bossKey: string): { boss: CatalogAbility[]; tools: CatalogAbility[] } {
    const all = list || [];
    const byName = (x: CatalogAbility, y: CatalogAbility) => x.name.localeCompare(y.name);
    return {
        boss: all.filter((a) => !a.tool && a.bossKey === bossKey).sort(byName),
        tools: all.filter((a) => a.tool).sort(byName),
    };
}
