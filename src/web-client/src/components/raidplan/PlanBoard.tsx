import { REF_W, boardScale, canvasStyle } from "../../lib/raidplan/board/boardScale";
import { HIDE_SCREEN_FONT, ICON_NAME_FACTOR, NAME_FACTOR, badgeMetrics, effectMetrics, labelMetrics } from "../../lib/raidplan/board/labelScale";
import { FIT, type BoardView } from "../../lib/raidplan/board/boardView";
import { ringShownFor, selectionDrawn } from "../../lib/raidplan/view/viewRules";
import { groupColor, groupFocusCls, groupMark, inkOn } from "../../lib/raidplan/board/groupStyle";
import { groupScales, rhNote } from "../../lib/raidplan";
import { useCallback, useEffect, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type MutableRefObject, type PointerEvent, type ReactNode, type RefObject } from "react";
import { AlertTriangle, Crosshair, RotateCw, Swords, Users } from "lucide-react";
import type { RaidplanAssignment, RaidplanAutoStyle, RaidplanBoard, RaidplanIcon, RaidplanLine, RaidplanMark, RaidplanPlayer, RaidplanSlot, RaidplanText, RaidplanToken, RaidplanZone } from "../../api";
import { classColorProps } from "../character/ClassSpec";
import Mentions from "./Mentions";
import WowIcon from "../ui/icons/WowIcon";
import RoleGlyph from "./RoleGlyph";
import { MarkIcon } from "./MarkIcon";
import { wowIconUrl } from "../../lib/wow/wowIcon";
import { SIZE_RANGES, autoBadgeGroup, canFace, groupListMembers, ownBadgeGroup, groupChipMode, groupTag, ringShown, badgeShown, groupBadgeLook, GROUP_PLACEHOLDERS, ringCover, iconBoardLabel, iconKeyType, memberId, portraitUrl, ringNameWidth, ringOffsets, ringUnit, roleZoneMetrics, areaStyleOf, arcSpanOf, arcWidthOf, arcPath, arcLayout, calmBadgeAt, areaBadgeMetrics, areaBadgeWidth, chipWidthOf, turnedBox, uprightInner, roleNamesLayout, roleTone, slotBoardLabel, slotTitle, splitMembers, textShown, zoneBoardLabel, conePath, zoneYardText, type Corner, type ObjectKind, type Selection } from "../../lib/raidplan";
import { useT } from "../../i18n";
import { classPlaceNameFor, classRefIcon, facingOf, linkClass, offRole, type AssignLink } from "../../lib/raidplan/assign/assign";
import { ANY } from "../../lib/raidplan/assign/classRefs";
import { autoFacing, mobIconNo, type AutoPlan, type AutoTank } from "../../lib/raidplan/assign/autoPlace";
import type { SceneFx, SceneTrail } from "../../lib/raidplan/anim/scene";
import { layerKey, layerZIndex } from "../../lib/raidplan/board/layers";
import { spriteClearAt } from "../../lib/raidplan/board/spriteAlpha";
import { HEADROOM, TILT_C, auraSize, boardMaxW, figureOf, objectThroughFigure, screenAngle, standZ, tiltAspect, tiltPlateFont, tiltSizeFactor, type Figure } from "../../lib/raidplan/board/stage3d";
import { badgeRect, NAME_PRIO, placeLabels, plateWidth, type NameLabel, type NameSide, type Rect } from "../../lib/raidplan/board/nameLabels";
import { ZONE_LABEL_H, placeZoneLabels, zoneLabelFits, zoneLabelWidth, type ZoneLabelBox, type ZoneLabelSide } from "../../lib/raidplan/board/zoneLabels";
import { useRaidplanModels } from "./useRaidplanModels";
import FigurePortrait from "./FigurePortrait";
import "../../styles/raidplan/index.css";

/** Presses a model picture handed on to the object behind it (see `handlers`): that object takes them as they are. */
const relayed = new WeakSet<Event>();

/** The type of a zone as a glyph, so it reads without its colour (danger, healthy, neutral, own). */
const PLACEHOLDER_ROLES = ["tank", "healer", "dps", "dps", "dps"];
/** The objects that stand on the floor and get a focus ring (areas, lines, marks and texts only stay undimmed). */
const FOCUS_KINDS = new Set(["token", "slot", "member", "icon", "auto"]);
/** Oblique: a focus ring lies just under every standing figure (stage3d.ts standZ starts at 20000). */
const FOCUS_TILT_Z = 19999;
export const ZONE_GLYPHS: Record<string, string> = { danger: "⚠", healthy: "✚", neutral: "○", custom: "◆" };

/**
 * A player's spec icon in a role-coloured ring (tank blue, healer cyan, damage
 * orange) on a tile tinted in the class colour — the game's own icon, never a
 * hand-drawn circle with letters. Used on the board, in the list of players not
 * placed yet and on the target rows.
 */
export function TokenIcon({ player, size = "md" }: { player: RaidplanPlayer; size?: "sm" | "md" }) {
    const style = (player.classColor ? { "--cc": player.classColor } : undefined) as CSSProperties | undefined;
    return (
        <span className={`rp-ico rp-ico-${size} rp-role-${roleTone(player.role)}`} style={style} aria-hidden="true">
            {player.iconUrl ? <img src={player.iconUrl} alt="" draggable={false} /> : <span className="rp-ico-ph" />}
        </span>
    );
}

/**
 * The player's name in the class colour. A Raid-Helper raider whose name no raider profile explains (a nickname, maybe) is set in
 * italics, one Raid-Helper no longer lists is dimmed ("nicht mehr im Setup", docs/raidplan.md).
 */
export function PlayerName({ player, className = "" }: { player: RaidplanPlayer; className?: string }) {
    const colored = classColorProps(player.classColor);
    const marks = [player.nameFromRh ? "rp-pname-rh" : "", player.gone ? "rp-pname-gone" : ""];
    return <span className={[colored.className, className, ...marks].filter(Boolean).join(" ")} style={colored.style}>{player.character || "?"}</span>;
}

/** One line of text describing a player for tooltips and screen readers: "Tanky, Protection Warrior" (+ what Raid-Helper calls him). */
export function playerLabel(player: RaidplanPlayer): string {
    const base = [player.character, [player.specLabel, player.className].filter(Boolean).join(" ")].filter(Boolean).join(", ");
    const note = rhNote(player);
    return note ? `${base} · ${note}` : base;
}

/** What a drag can grab on an object: a zone's corner, or one end of a line. */
export type Handle = Corner | "n" | "s" | "e" | "w" | "end1" | "end2" | "size" | "rot";
/** How the board reports a pointer or key event on one of its objects. */
export type ObjectDown = (e: PointerEvent<HTMLElement | SVGElement>, kind: ObjectKind, id: string, handle?: Handle) => void;
export type ObjectKey = (e: KeyboardEvent<HTMLElement>, kind: ObjectKind, id: string) => void;

type BoardProps = {
    boardRef?: RefObject<HTMLDivElement>;
    bossName: string;
    bossIcon: string;
    mapUrl: string;
    /** how strongly the map shows, 0.1..1 */
    mapOpacity?: number;
    tokens: RaidplanToken[];
    slots?: RaidplanSlot[];
    marks?: RaidplanMark[];
    icons?: RaidplanIcon[];
    /** the default size of tokens, slots, marks and icons (1 = as they are) */
    objectScale?: number;
    zones?: RaidplanZone[];
    lines?: RaidplanLine[];
    texts?: RaidplanText[];
    players: Map<string, RaidplanPlayer>;
    /** Everyone of the setup, for what a group marker names. */
    roster?: RaidplanPlayer[];
    /** The viewer's own userId: that token or slot is highlighted. */
    me?: string | string[];
    selected?: Selection;
    /** The object being dragged right now ("kind:id"). */
    dragKey?: string;
    onObjectDown?: ObjectDown;
    onObjectKey?: ObjectKey;
    onObjectOpen?: (kind: ObjectKind, id: string) => void;
    /** Right click on an object (target) or on the empty board (null). */
    onContext?: (e: MouseEvent<HTMLElement>, target: Selection) => void;
    /** Thin connection lines (who heals whom), in board fractions. */
    links?: AssignLink[];
    /** The section's assignments: an icon that follows its tank needs the tank rows (none = nothing turns by itself). */
    assignments?: RaidplanAssignment[];
    /** The rings round split groups: all shown (default) or all hidden. */
    showRings?: boolean;
    /** zoom and pan (a view setting; default = fit) and the frame element, for the code that zooms and pans it */
    view?: BoardView;
    frameRef?: MutableRefObject<HTMLDivElement | null> | ((el: HTMLDivElement | null) => void);
    /** what the board shows besides the icons: the names, the group number badges, the role rings (all default on) */
    showNames?: boolean;
    showBadges?: boolean;
    showRoleRings?: boolean;
    /** the highlight of the viewer's own character (default on) and the frame + grips of the selection (editor, default on) */
    highlightMe?: boolean;
    showSelection?: boolean;
    /** the colour / raid mark of the groups (by group number) and the group the others dim for */
    groupColors?: Record<string, string>;
    groupMarks?: Record<string, string>;
    focusGroup?: number;
    /** The other selected objects when several are selected (`selected` is then null). */
    multi?: { kind: ObjectKind; id: string }[];
    /** The frame round the whole multi selection and the rubber band, in board fractions. */
    multiBox?: { x0: number; y0: number; x1: number; y1: number } | null;
    band?: { x0: number; y0: number; x1: number; y1: number } | null;
    /** Pointer down on a corner grip of the shared frame: the workspace scales the whole selection. */
    onMultiScale?: (e: PointerEvent<HTMLElement>, corner: string) => void;
    /** Pointer down on an edge of the frame: the workspace drags the whole selection. */
    onMultiMove?: (e: PointerEvent<HTMLElement>) => void;
    /** The map's height in px (the board is as wide as its aspect ratio makes it); without it: what fits the window. */
    maxHeight?: number;
    /** The frame's width / height when it should not take the picture's shape (the oblique read view on a narrow screen: a taller frame, the picture zoomed into it; boardView.ts `ky`). */
    frameAspect?: number;
    /** Shown on the grid when there is no map. */
    emptyText?: string;
    /** what the tank rows put on the map (lib/raidplan/assign/autoPlace.ts): the mobs and tanks nobody placed by hand */
    auto?: AutoPlan;
    /** an animation's effects on objects ("<kind>:<id>" -> a WoW icon on it, a pulse) and the trails of its loops (lib/raidplan/anim/scene.ts) */
    fx?: Record<string, SceneFx>;
    trails?: SceneTrail[];
    /** more to draw on the canvas, in its coordinates (an editor's grips: the points of an animation's way) */
    overlay?: ReactNode;
    /**
     * The animation editor's picked actors ("<kind>:<id>", lib/raidplan/anim/scene.ts): they light up, everything else steps back (a picked
     * group lights all its raiders, a picked raider only himself). Empty or missing = nothing is lit or dimmed.
     */
    lit?: string[];
    /**
     * The actors of the step an animation plays ("<kind>:<id>", scene.ts actorsOf): a selection circle on the floor under each figure
     * (foes red, raiders with an aura yellow), everything else steps back a little. Ignored while `lit` picks actors.
     */
    focus?: string[];
    /** Hears the board's width / height once its map is known (16:10 without one): where a group's ring puts its raiders depends on it. */
    onAspect?: (aspect: number) => void;
    /** The oblique view (#1188, lib/raidplan/board/stage3d.ts): the floor tilted, players, bosses and adds standing on their floor point. */
    tilt?: boolean;
    /**
     * Few names (both views, default of editor and read view): a raider's name shows only for the viewer, the raiders his tasks link him
     * to (`namedIds`), the single selection, the lit and focused actors - everyone else on hover. Without it every raider carries a
     * plate. Either way a plate takes the first side of its disc that covers no boss, add, label or other plate (nameLabels.ts), or
     * falls back to hover. The names of bosses and adds always show.
     */
    fewNames?: boolean;
    /** The raiders tied to the viewer by a task (assign.ts linkedUsers): with few names they keep their plate. */
    namedIds?: string[];
};

/** The pixel size of an element, kept up to date (the lines are drawn in pixels so an arrow head never stretches). */
function useElementSize(): [(el: HTMLDivElement | null) => void, { w: number; h: number }] {
    const [el, setEl] = useState<HTMLDivElement | null>(null);
    const [size, setSize] = useState({ w: 0, h: 0 });
    useEffect(() => {
        if (!el) return undefined;
        const read = () => setSize({ w: el.clientWidth, h: el.clientHeight });
        read();
        const ro = new ResizeObserver(read);
        ro.observe(el);
        return () => ro.disconnect();
    }, [el]);
    return [setEl, size];
}

/** The head of an arrow at (x2, y2), for a line of a width, as an SVG polygon `points` string. */
function arrowHead(x1: number, y1: number, x2: number, y2: number, width: number): string {
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const len = Math.max(12, width * 4);
    const half = Math.max(6, width * 2);
    const bx = x2 - Math.cos(angle) * len;
    const by = y2 - Math.sin(angle) * len;
    const px = -Math.sin(angle) * half;
    const py = Math.cos(angle) * half;
    return `${x2},${y2} ${bx + px},${by + py} ${bx - px},${by - py}`;
}

/**
 * The board of one boss: the room map (or a neutral grid with the boss icon) and
 * on it, back to front, the zones, the lines and arrows, the raid marks, the slots,
 * the texts and the player tokens at their relative positions. Presentational and
 * shared by the event editor, the template editor and the read view — the editors
 * own the drag (Pointer Events, no HTML5 drag and drop, so it works with a finger
 * too) and pass the handlers; the read view passes none.
 *
 * The board takes the aspect of its map (a nearly square room fills a nearly
 * square board; without a map it is 16:10), so any map fits as a whole.
 */
export default function PlanBoard({
    boardRef, bossName, bossIcon, mapUrl, mapOpacity = 1, tokens, slots = [], marks = [], icons = [], objectScale = 1, zones = [], lines = [], texts = [], players, roster = [],
    me = "", assignments, maxHeight, frameAspect, showRings = true, view = FIT, frameRef, showNames = true, showBadges = true, showRoleRings = true, highlightMe = true, showSelection = true, groupColors, groupMarks, focusGroup = 0, multi = [], multiBox = null, band = null, onMultiScale, onMultiMove, selected = null, dragKey = "", onObjectDown, onObjectKey, onObjectOpen, onContext, links, emptyText, auto, fx, trails, overlay, lit, focus, onAspect, tilt = false, fewNames = false, namedIds,
}: BoardProps) {
    const t = useT();
    const [aspect, setAspect] = useState(0);
    const [setEl, outer] = useElementSize();
    const attach = useCallback((el: HTMLDivElement | null) => {
        setEl(el);
        if (typeof frameRef === "function") frameRef(el);
        else if (frameRef) frameRef.current = el;
    }, [frameRef, setEl]);
    // the canvas is what the code that drags things measures: its rectangle is the picture as it is shown, at any zoom and pan
    const attachCanvas = useCallback((el: HTMLDivElement | null) => {
        if (boardRef) (boardRef as MutableRefObject<HTMLDivElement | null>).current = el;
    }, [boardRef]);
    useEffect(() => { setAspect(0); }, [mapUrl]);
    useEffect(() => { if (onAspect) onAspect(aspect || 16 / 10); }, [aspect, onAspect]);
    // the animation editor's picked actors (lit); a raider counts as picked when his whole group is
    const litSet = new Set(lit || []);
    const litCls = (kind: ObjectKind, id: string) => {
        if (litSet.size === 0) return "";
        const on = litSet.has(`${kind}:${id}`) || (kind === "member" && litSet.has(`slot:${id.slice(0, Math.max(0, id.indexOf("~")))}`));
        return on ? " rp-lit" : " rp-unlit";
    };
    // the actors of the step an animation plays (focus): a group counts through any of its raiders, a raider through his group
    const focusSet = new Set(litSet.size > 0 ? [] : focus || []);
    const inFocus = (kind: string, id: string) => focusSet.has(`${kind}:${id}`)
        || (kind === "member" && focusSet.has(`slot:${id.slice(0, Math.max(0, id.indexOf("~")))}`))
        || (kind === "slot" && [...focusSet].some((k) => k.startsWith(`member:${id}~`)));
    const focusCls = (kind: string, id: string) => (focusSet.size > 0 && !inFocus(kind, id) ? "rp-unfocus" : "");

    const mineIds = !highlightMe ? [] : Array.isArray(me) ? me : me ? [me] : [];
    const isMe = (id: string) => mineIds.indexOf(id) >= 0;
    const editable = !!onObjectDown;
    /** the names of the visitor's own characters (a text on the map that names them is marked) */
    const mineNames = mineIds.map((id) => (players.get(id) || { character: "" }).character).filter((n) => n.length > 1);
    const isSel = (kind: ObjectKind, id: string) => !!selected && selected.kind === kind && selected.id === id;
    const picked = (kind: ObjectKind, id: string) => multi.some((m) => m.kind === kind && m.id === id);
    const cls = (base: string, kind: ObjectKind, id: string, extra = "", locked = false) => [base + litCls(kind, id), editable ? "is-editable" : "", selectionDrawn(editable, isSel(kind, id) || picked(kind, id), showSelection) ? "is-selected" : "", picked(kind, id) ? "is-multi" : "", dragKey === `${kind}:${id}` ? "is-drag" : "", locked ? "is-locked" : "", hasAura(kind, id) ? "is-auras" : "", focusCls(kind, id), extra].filter(Boolean).join(" ");
    // a highlighted group (the "Groups" bar, #512): the raiders of the other groups dim, a mark / boss / open slot never ("rp-gdim" in objects.css)
    const gf = (group: number | null | undefined) => { const c = groupFocusCls(focusGroup, group); return c ? ` ${c}` : ""; };
    const handlers = (kind: ObjectKind, id: string) => (editable ? {
        onPointerDown: (e: PointerEvent<HTMLElement>) => {
            // oblique (#1188): the see-through part of a model picture does not hide the raider or the model standing behind it - the press goes to him
            // again, so his own handler selects, focuses and grabs him (Delete then means him, not the boss)
            // a press handed on from the model in front is taken as it is (else the two would hand it back and forth)
            const below = !relayed.has(e.nativeEvent) && e.target instanceof Element && e.target.classList.contains("rp-sprite") && typeof document.elementsFromPoint === "function"
                ? objectThroughFigure(document.elementsFromPoint(e.clientX, e.clientY), (img) => spriteClearAt(img, e.clientX, e.clientY)) : null;
            if (!below) { onObjectDown!(e, kind, id); return; }
            e.preventDefault();
            e.stopPropagation();
            const Ev = typeof PointerEvent === "function" ? PointerEvent : MouseEvent;
            const again = new Ev("pointerdown", { bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY, button: e.button, buttons: e.buttons, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey });
            relayed.add(again);
            below.dispatchEvent(again);
        },
        onKeyDown: onObjectKey ? (e: KeyboardEvent<HTMLElement>) => onObjectKey(e, kind, id) : undefined,
        onDoubleClick: onObjectOpen ? () => onObjectOpen(kind, id) : undefined,
    } : {});
    /**
     * A Ctrl / Cmd / Shift click on the selection frame's edges or corners means the object under them (adding it to the selection or taking it
     * out), not the frame: oblique, standing figures reach into the frame's edges. Hands the press to that object; false when there is none.
     */
    const toObjectBelow = (e: PointerEvent<HTMLElement>): boolean => {
        if (!(e.shiftKey || e.ctrlKey || e.metaKey) || !onObjectDown || typeof document.elementsFromPoint !== "function") return false;
        for (const el of document.elementsFromPoint(e.clientX, e.clientY)) {
            if (el.closest(".rp-multibox")) continue;
            const ref = el.closest("[data-obj]")?.getAttribute("data-obj") || "";
            const at = ref.indexOf(":");
            if (at < 1) continue;
            const kind = ref.slice(0, at) as ObjectKind;
            if (kind === "member") return false;
            onObjectDown(e, kind, ref.slice(at + 1));
            return true;
        }
        return false;
    };
    const ar = aspect || 16 / 10;
    // an area's label: the type's symbol, a boss ability's icon (docs/raidplan/abilities.md) and the name
    const zoneLabelOf = (z: RaidplanZone, zoneLabel: string) => (
        <span className={`rp-zone-label${zoneLabel ? "" : " is-glyph"}`}>
            <span aria-hidden="true">{ZONE_GLYPHS[z.type]}</span>
            {z.icon && <img className="rp-zone-ic" src={wowIconUrl(z.icon, 36)} alt="" width={14} height={14} draggable={false} />}
            {zoneLabel ? ` ${zoneLabel}` : ""}
        </span>
    );
    // ONE coordinate space for everything on the board: the content is laid out at a fixed reference width and the whole canvas is scaled to the
    // board's real width, so editor, template preview and read view look the same at any size (see lib/raidplan/board/boardScale.ts)
    const size = outer.w > 0 ? { w: REF_W, h: REF_W / ar } : { w: 0, h: 0 };
    // the canvas's size and pan/zoom as custom properties, read by .rp-canvas (#441)
    // oblique (#1188): the floor is squashed by cos 45 (TILT_C) below some headroom, a plain scale, so the screen -> board mapping stays exact
    const cs = canvasStyle(outer.w, outer.h, ar, view.z, view.ox, view.oy, tilt ? { c: TILT_C, head: HEADROOM } : undefined) as { width: number; height: number; transform: string; "--rp-k": string };
    const canvas = { "--rp-canvas-w": `${cs.width}px`, "--rp-canvas-h": `${cs.height}px`, "--rp-canvas-tf": cs.transform, "--rp-k": cs["--rp-k"] } as CSSProperties;
    const frameAr = frameAspect && frameAspect > 0 ? frameAspect : tilt ? tiltAspect(ar) : ar;
    const style = { "--rp-aspect": String(frameAr), "--rp-maxw": boardMaxW(maxHeight, frameAr, tilt), ...(tilt ? { "--rp-tk": String(1 / TILT_C), "--rp-tiltc": String(TILT_C) } : {}) } as CSSProperties;
    // the top view needs them too: a mob without a portrait file shows a crop of its model (FigurePortrait)
    const models = useRaidplanModels();
    const px = (v: number, of: number) => v * of;
    /** oblique (#1188): player discs shrink, bosses and adds grow (stage3d.ts tiltSizeFactor); marks lie flat and keep their size */
    const tiltOf = (def: number) => (!tilt ? 1 : tiltSizeFactor(def === SIZE_RANGES.icon.def ? "figure" : def === SIZE_RANGES.token.def ? "disc" : "flat"));
    /** The size of a token-like object as from above (what its name label is measured on, so a shrunk disc keeps a legible name). */
    const plain = (size: number | undefined, def: number) => Math.round((size || def) * objectScale);
    /** The size of a token-like object on screen, in px. */
    const scaled = (size: number | undefined, def: number) => Math.round((size || def) * objectScale * tiltOf(def));
    // the name label follows the icon (lib/raidplan/board/labelScale.ts): its font is set here in reference units, and it is hidden when legibility would blow it up
    const screenScale = boardScale(outer.w) * view.z;
    const factorOf = (def: number) => (def === SIZE_RANGES.icon.def ? ICON_NAME_FACTOR : NAME_FACTOR);
    const labelOf = (px: number, def: number) => labelMetrics(px, factorOf(def), screenScale);
    /** the group badge at the icon's upper right (lib/raidplan/board/labelScale.ts badgeMetrics, #511): its diameter, digit and rim as reference-unit variables */
    const badgeVars = (px: number, scale = 1) => { const b = badgeMetrics(px, scale); return { "--rp-badge": `${b.size}px`, "--rp-bf": `${b.font}px`, "--rp-bb": `${b.border}px` }; };
    /** the effects round an icon (me ring and glow, selection glow, shadow, outline) as reference-unit variables: shares of the icon's size, like the label */
    const effectVars = (px: number, badgeScale = 1) => { const e = effectMetrics(px); return { "--rp-ring": `${e.ring}px`, "--rp-glow": `${e.glow}px`, "--rp-gsp": `${e.spread}px`, "--rp-sel": `${e.select}px`, "--rp-shd": `${e.shadow}px`, "--rp-out": `${e.outline}px`, ...badgeVars(px, badgeScale) }; };
    /** the group badge of a raider outside his ring (a slot, a free or an auto token of `px`): its colour, and the size and switch of his group's marker (#528) */
    const groupBadge = (n: number, px: number) => {
        const look = groupBadgeLook(slots, n);
        if (!look.show) return null;
        const c = groupColor(groupColors, n);
        return <span className="rp-token-gbadge" aria-hidden="true" style={{ "--gc": c, "--gi": inkOn(c), ...(look.scale !== 1 ? badgeVars(px, look.scale) : {}) } as CSSProperties}>{n}</span>;
    };
    const sizeStyle = (size: number | undefined, def: number) => ({ "--rp-s": `${scaled(size, def)}px`, "--rp-nf": `${labelOf(plain(size, def), def).font}px`, ...effectVars(scaled(size, def)) }) as CSSProperties;
    /** " is-noname" when the object's name is off or would not fit its icon */
    const noName = (size: number | undefined, def: number, mult: number, show: boolean | undefined) => (show === false || !labelOf(plain(size, def) * mult, def).show ? " is-noname" : "");
    /** The grip that scales a selected object (drag it away from / towards the object). */
    const sizeHandle = (kind: ObjectKind, id: string, locked: boolean) => (editable && !locked && isSel(kind, id) ? (
        <span className="rp-handle rp-h-size" data-handle="size" onPointerDown={(e) => { e.stopPropagation(); onObjectDown!(e, kind, id, "size"); }} />
    ) : null);
    // a model (#1188) turns by a grip at its selection frame's top-right corner: the floor dot in its facing lay under the picture or far below it
    const turnHandle = (kind: ObjectKind, id: string, locked: boolean) => (editable && !locked && isSel(kind, id) ? (
        <span className="rp-handle rp-h-turn" data-handle="rot" data-tip={t("raidBoard.tool.turnTip")} onPointerDown={(e) => { e.stopPropagation(); onObjectDown!(e, kind, id, "rot"); }}><RotateCw aria-hidden="true" /></span>
    ) : null);
    // a raider the tank rows put on the map stands there on his own: his group ring closes up
    const boardOwn = { tokens, slots, assignments: assignments || [], autoUsers: auto ? auto.users : [] } as unknown as RaidplanBoard;
    // where the raiders of split group markers stand (the ring the board draws), so an icon that faces "its tank" also finds a tank who is in a ring
    const places: Record<string, { x: number; y: number }> = {};
    if (size.w > 0) {
        for (const s of slots) {
            if (s.kind !== "group" || s.hidden || s.placed === false || !s.split || s.hideMembers) continue;
            const members = splitMembers(boardOwn, s, roster);
            const { gs, sp } = groupScales(s);
            const { ts } = groupScales(s);
            const base = scaled(s.size, SIZE_RANGES.member.def) * gs;
            const ring = ringOffsets(members.length, size.w, size.h, ringUnit(base * sp, base * ts));
            members.forEach((p, i) => {
                const off = s.offsets ? s.offsets[p.userId] : undefined;
                const d = off ? { dx: off.dx * gs * sp, dy: off.dy * gs * sp } : ring[i] || { dx: 0, dy: 0 };
                places[p.userId] = { x: s.x + d.dx, y: s.y + d.dy };
            });
        }
    }
    const boardLike = { tokens, slots, icons, assignments: assignments || [], places } as unknown as RaidplanBoard;
    // one layer order over every kind (lib/raidplan/board/layers.ts): each object's z-index in the one stacking context .rp-stack
    const autoMobs = auto ? auto.mobs.filter((m) => !m.iconId) : [];
    const autoTanks = auto ? auto.tanks.filter((k) => !k.existing) : [];
    const autoLooks: Record<string, RaidplanAutoStyle> = {};
    [...autoMobs, ...autoTanks].forEach((o) => { autoLooks[o.key] = o.style; });
    const layers = layerZIndex({ zones, lines, marks, icons, slots, tokens, texts, autoStyle: autoLooks } as unknown as RaidplanBoard, Object.keys(autoLooks));
    /** an object's place in that order as the CSS variable the stylesheets read (plus = a part of it drawn just above it) */
    const zi = (kind: string, id: string, plus = 0) => ({ "--rp-zi": String((layers.of.get(layerKey(kind, id)) || 0) + plus) });
    /** a pseudo layer's place (the upright content of a role area, a group's ring or raiders) */
    const zp = (at: Map<string, number>, id: string) => ({ "--rp-zi": String(at.get(id) || 0) });
    /** a standing object's place (raiders, bosses, adds, texts): oblique, the one further front always lies above (stage3d.ts standZ) */
    const zst = (base: { "--rp-zi": string }, y: number) => (tilt ? { "--rp-zi": String(standZ(y, Number(base["--rp-zi"]) || 0)) } : base);
    /** a boss or add oblique: the rendered model turned to its facing, else its portrait on a stand */
    const figure = (iconKey: string, ipx: number, angle: number): Figure => (tilt ? figureOf(iconKey, models, ipx, angle) : { kind: "portrait" });
    /** oblique: how high a boss or add reaches over its floor point (reference px): its sprite's foot height, else the portrait on the stick */
    const figTop = (f: Figure, px: number) => (f.kind === "sprite" ? f.fy : px * 1.35);
    /** oblique: a boss's or add's name plate standing `up` reference units over its floor point (above its sprite or its portrait on the stick) */
    // the plate font follows a default raider name (stage3d.ts tiltPlateFont), so a big boss does not get a big plate
    const plateFont = tiltPlateFont(labelOf(plain(undefined, SIZE_RANGES.token.def), SIZE_RANGES.token.def).font);
    const figPlate = (key: string, x: number, y: number, text: string, up: number, sz: CSSProperties) => (
        <div key={`plate:${key}`} className="rp-figname" aria-hidden="true" style={{ "--rp-x": `${x * 100}%`, "--rp-y": `${y * 100}%`, "--rp-up": `${Math.round(up)}px`, ...sz, "--rp-pf": `${plateFont}px` } as CSSProperties}><span>{text}</span></div>
    );
    const sprite = (f: Figure) => (f.kind === "sprite" ? <img className="rp-sprite" src={f.url} alt="" draggable={false} style={{ "--rp-spx": `${f.fx}px`, "--rp-spy": `${f.fy}px`, "--rp-spw": `${f.w}px`, "--rp-sph": `${f.h}px` } as CSSProperties} /> : null);
    /** An icon's facing: the tank rows' tank of its mob when they know it (auto placement), else the older rule (lib/raidplan/assign/assign.ts facingOf). */
    const faceOf = (i: { id: string; x: number; y: number; rotation: number; autoFace?: boolean; mobId?: string; iconKey?: string }) => {
        if (auto && i.autoFace !== false) {
            const a = autoFacing(auto, i.id, i, boardLike, places, ar);
            if (a >= 0) return a;
            if (a === -2) return i.rotation || 0;
        }
        return facingOf(boardLike, i, ar);
    };
    /** A mob of the tank rows' facing: its tank's direction unless turned by hand (one rule for its body, its facing wedge and its name plate). */
    const autoFaceOf = (m: AutoPlan["mobs"][number]) => {
        const st = m.style;
        const a = st.autoFace === false ? st.rotation || 0 : autoFacing(auto!, `auto:${m.key}`, m, boardLike, places, ar);
        return a >= 0 ? a : st.rotation || 0;
    };
    /** What a tank of the rows is called: the class place ("Tank (Paladin)", "Magier-Tank", "Tank") or the slot. */
    const ruleName = (k: AutoTank) => (k.classId ? (k.classId === ANY ? t(`raidBoard.class.roles.${k.role || "tank"}`) : classPlaceNameFor(k.classId, k.role, k.type)) : k.slotKind ? t(`raidBoard.slot.${k.slotKind}`, { n: k.slotN }) : "");
    /**
     * Where an animation's effect sits on an object (its middle, and its size in reference px): a split group's effect sits on each of
     * its raiders (a group gets Bloodboil: every member shows it), an auto object where the tank rows put it, a zone / line in its middle.
     */
    const fxAnchors = (key: string): { x: number; y: number; px: number; top: number }[] => fxSpots(key).map((a) => ({ ...a, top: a.top ?? (tilt ? a.px : a.px / 2) }));
    /** fxAnchors without the default `top` (reference px over the anchor where an aura row sits: a standing disc's top, a figure's head) */
    const fxSpots = (key: string): { x: number; y: number; px: number; top?: number }[] => {
        const i = key.indexOf(":");
        const kind = key.slice(0, i);
        const id = key.slice(i + 1);
        if (kind === "token") { const o = tokens.find((x) => x.userId === id); return o && !o.hidden ? [{ x: o.x, y: o.y, px: scaled(o.size, SIZE_RANGES.token.def) }] : []; }
        if (kind === "slot") {
            const o = slots.find((x) => x.id === id);
            if (!o || o.hidden || o.placed === false) return [];
            const members = o.kind === "group" ? splitMembers(boardOwn, o, roster).filter((p) => places[p.userId]) : [];
            if (o.kind === "group" && o.split && !o.hideMembers && members.length > 0) return members.map((p) => ({ ...places[p.userId], px: scaled(o.size, SIZE_RANGES.member.def) * groupScales(o).gs * groupScales(o).ts }));
            return [{ x: o.x, y: o.y, px: scaled(o.size, SIZE_RANGES.slot.def) }];
        }
        if (kind === "member") {
            const at = id.indexOf("~");
            const o = slots.find((x) => x.id === id.slice(0, at));
            const place = places[id.slice(at + 1)];
            return o && place ? [{ ...place, px: scaled(o.size, SIZE_RANGES.member.def) * groupScales(o).gs * groupScales(o).ts }] : [];
        }
        if (kind === "icon") {
            const o = icons.find((x) => x.id === id);
            if (!o || o.hidden) return [];
            const px = scaled(o.size, SIZE_RANGES.icon.def);
            return [{ x: o.x, y: o.y, px, top: tilt ? figTop(canFace(o.iconKey) ? figure(o.iconKey, px, faceOf(o)) : figure("", px, 0), px) : undefined }];
        }
        if (kind === "mark") { const o = marks.find((x) => x.id === id); return o && !o.hidden ? [{ x: o.x, y: o.y, px: scaled(o.size, SIZE_RANGES.mark.def), top: scaled(o.size, SIZE_RANGES.mark.def) / 2 }] : []; }
        if (kind === "text") { const o = texts.find((x) => x.id === id); return o && !o.hidden ? [{ x: o.x, y: o.y, px: 30, top: 15 }] : []; }
        if (kind === "zone") { const o = zones.find((x) => x.id === id); return o && !o.hidden ? [{ x: o.x + o.w / 2, y: o.y + o.h / 2, px: Math.min(o.w * size.w, o.h * size.h), top: Math.min(o.w * size.w, o.h * size.h) / 2 }] : []; }
        if (kind === "line") { const o = lines.find((x) => x.id === id); return o && !o.hidden ? [{ x: (o.x1 + o.x2) / 2, y: (o.y1 + o.y2) / 2, px: 24, top: 12 }] : []; }
        if (kind === "auto" && auto) {
            const k = auto.tanks.find((x) => x.key === id && !x.existing);
            if (k) return k.style.hidden ? [] : [{ x: k.x, y: k.y, px: scaled(k.size, SIZE_RANGES.token.def) }];
            const m = auto.mobs.find((x) => x.key === id);
            if (m && !m.iconId) {
                if (m.style.hidden) return [];
                const px = scaled(m.size, SIZE_RANGES.icon.def);
                return [{ x: m.x, y: m.y, px, top: tilt ? figTop(canFace(m.iconKey) ? figure(m.iconKey, px, autoFaceOf(m)) : figure("", px, 0), px) : undefined }];
            }
        }
        return [];
    };
    /** Whether an animation shows auras on this object right now (a group member also through its group), so its name moves above the row. */
    const hasAura = (kind: string, id: string): boolean => {
        const on = (key: string) => !!fx?.[key]?.auras?.length;
        return on(`${kind}:${id}`) || (kind === "member" && on(`slot:${id.slice(0, id.indexOf("~"))}`));
    };
    /** The extra lift of an icon's name plate over its aura row (0 without auras). */
    const auraUp = (key: string, px: number) => (fx?.[key]?.auras?.length ? auraSize(px) + 3 : 0);
    /** A focus ring's colour: a foe (boss, add, a mob of the tank rows) red, a raider with an aura yellow, else neutral. */
    const focusTone = (key: string): "foe" | "aura" | "ally" => {
        const i = key.indexOf(":");
        const kind = key.slice(0, i);
        const id = key.slice(i + 1);
        if (kind === "icon" || (kind === "auto" && autoMobs.some((m) => m.key === id))) return "foe";
        return hasAura(kind, id) ? "aura" : "ally";
    };
    /** Top view: the layer of the figure a focus ring lies under (a group's raiders draw on their group's body layer). */
    const focusZ = (key: string): number => {
        const i = key.indexOf(":");
        const kind = key.slice(0, i);
        const id = key.slice(i + 1);
        if (kind === "member") return layers.groupBodies.get(id.slice(0, id.indexOf("~"))) || 0;
        if (kind === "slot") { const o = slots.find((x) => x.id === id); if (o && o.kind === "group" && o.split && !o.hideMembers) return layers.groupBodies.get(id) || 0; }
        return layers.of.get(layerKey(kind, id)) || 0;
    };
    /** changes with the step, so the rings of a new step mount again and pulse once */
    const focusStep = [...focusSet].join("|");
    /** The facing wedge of an icon: its own size factor (--rp-ar), hidden, colour and opacity ("Pfeilgröße", "Pfeil ausblenden"). */
    const arrowVars = (o: { arrowScale?: number }) => ({ "--rp-ar": String(o.arrowScale || 1) }) as CSSProperties;
    const wedge = (o: { arrowHidden?: boolean; arrowColor?: string; arrowOpacity?: number }) => (o.arrowHidden ? null : (
        <svg className="rp-wedge" viewBox="0 0 22 20" aria-hidden="true" style={o.arrowOpacity !== undefined ? ({ "--rp-wo": o.arrowOpacity } as CSSProperties) : undefined}><path d="M11 1.5 L20.5 18.5 L1.5 18.5 Z" fill={o.arrowColor || "#ffb020"} stroke="#1c1305" strokeWidth="2.4" strokeLinejoin="round" /></svg>
    ));
    /**
     * A role group placeholder ("Melees", "Ranged" ...): the role's icon (a cluster of them for the shape "Symbole"), the label only when one
     * was written, the count badge when set; with "Namen anzeigen" the setup's players of that role (spec role) below it - never needed, so the
     * sheet shows it without anybody known.
     */
    const roleBody = (z: RaidplanZone) => (z.shape === "cluster" ? clusterBody(z) : areaBody(z));
    /** the setup's players of a role group's role, when it shows names (spec role; "dps" = neither tank nor healer) */
    const roleMembers = (z: RaidplanZone) => {
        const role = z.role || "melee";
        return z.showNames ? roster.filter((p) => (role === "dps" ? p.role !== "tank" && p.role !== "healer" : p.role === role)) : [];
    };
    /** a name chip on the map is not shown when its font would be too small on screen (never enlarged) */
    const tooSmall = (font: number) => screenScale > 0 && font * screenScale < HIDE_SCREEN_FONT;
    /**
     * A role group AREA (#559, docs/raidplan/board.md "Role group areas: calm or arc"): its badge (role symbol, label - the role's name when
     * none was written - and the count) and the names. Calm: the badge on the top edge of the upright box, the names inside. Arc: the badge
     * on the band's outer edge, the names as chips along the band. Both upright over the turned outline, the same in editor and sheet.
     */
    const areaBody = (z: RaidplanZone) => {
        const role = z.role || "melee";
        const zw = z.w * size.w;
        const zh = z.h * size.h;
        const deg = z.rotation || 0;
        const arc = areaStyleOf(z) === "arc";
        const box = turnedBox(zw, zh, deg, arc ? "ellipse" : z.shape);
        const bm = areaBadgeMetrics(zw, zh, z.iconScale || 1);
        const label = zoneBoardLabel(z) || t(`raidBoard.roleGroup.${role}`);
        const count = z.count || 0;
        const members = roleMembers(z);
        const names = members.map((p) => p.character);
        const vars: Record<string, string> = {
            "--rp-x": `${(z.x + z.w / 2) * 100}%`, "--rp-y": `${(z.y + z.h / 2) * 100}%`, "--rp-w": `${(box.w / (size.w || 1)) * 100}%`, "--rp-h": `${(box.h / (size.h || 1)) * 100}%`,
            "--zc": z.color, "--rp-bf": `${bm.font}px`, "--rp-bi": `${bm.icon}px`,
        };
        const at = (p: { dx: number; dy: number }) => ({ "--rp-dx": `${p.dx}px`, "--rp-dy": `${p.dy}px` }) as CSSProperties;
        const badge = (pos?: { dx: number; dy: number }) => (
            <span className="rp-rg-badge" style={pos ? at(pos) : undefined}>
                <span className="rp-rg-bico"><RoleGlyph role={role} size={Math.max(8, Math.round(bm.icon))} /></span>
                <span className="rp-rg-btext">{label}</span>
                {count > 0 && <span className="rp-rg-bcount">{count}</span>}
            </span>
        );
        if (arc) {
            const lay = arcLayout(zw, zh, arcSpanOf(z), arcWidthOf(z), deg, names, areaBadgeWidth(label, count, bm.font));
            const shown = names.length > 0 && !tooSmall(lay.font);
            const rest = members.slice(lay.shown);
            return (
                <div key={`up-${z.id}`} className="rp-rg-up is-arc" style={{ ...vars, ...zp(layers.roleUps, z.id), "--rp-zn": `${lay.font}px` } as CSSProperties} aria-hidden="true">
                    {shown && members.slice(0, lay.shown).map((p, k) => <span key={p.userId} className="rp-rg-at" style={at(lay.spots[k])}><PlayerName player={p} className={isMe(p.userId) ? "is-me" : ""} /></span>)}
                    {shown && rest.length > 0 && <span className="rp-rg-at rp-rg-more" style={at(lay.spots[lay.shown])} data-tip={rest.map((p) => p.character).join(", ")}>{lay.shown > 0 ? `+${rest.length}` : rest.length}</span>}
                    {badge(lay.badge)}
                </div>
            );
        }
        const inner = uprightInner(zw, zh, deg, z.shape);
        // the badge on the edge that lies on top; when its lower half reaches into the names' area, they start below it
        const at0 = calmBadgeAt(zw, zh, deg);
        const under = at0.dy + bm.height / 2 > -inner.h / 2;
        const innerH = Math.max(0, inner.h - (under ? bm.height / 2 : 0));
        const lay = names.length > 0 ? roleNamesLayout(inner.w, innerH, names, 1, false) : null;
        const namesShown = !!lay && lay.shown > 0 && !tooSmall(lay.font);
        const noRoom = !!lay && lay.shown === 0 && !tooSmall(lay.font);
        const rest = lay && namesShown ? members.slice(lay.shown) : [];
        return (
            <div key={`up-${z.id}`} className="rp-rg-up is-calm" style={{ ...vars, ...zp(layers.roleUps, z.id), "--rp-iw": `${Math.round(inner.w)}px`, "--rp-ih": `${Math.round(innerH)}px`, "--rp-bh": `${under ? Math.round(bm.height / 2) : 0}px`, "--rp-zn": `${lay ? lay.font : 11}px` } as CSSProperties} aria-hidden="true">
                <div className="rp-rg-inner">
                    {noRoom && <span className="rp-rg-names"><span className="rp-rg-more" data-tip={names.join(", ")}>{members.length}</span></span>}
                    {namesShown && lay && (
                        <span className="rp-rg-names">
                            {members.slice(0, lay.shown).map((p) => <PlayerName key={p.userId} player={p} className={isMe(p.userId) ? "is-me" : ""} />)}
                            {rest.length > 0 && <span className="rp-rg-more" data-tip={rest.map((p) => p.character).join(", ")}>+{rest.length}</span>}
                        </span>
                    )}
                </div>
                {badge(at0)}
            </div>
        );
    };
    /** a role group of the shape "Symbole" (several role icons, no area): as before, with its label inside or outside */
    const clusterBody = (z: RaidplanZone) => {
        const role = z.role || "melee";
        const cluster = z.shape === "cluster";
        const n = cluster ? Math.max(3, Math.min(8, z.count || 5)) : 1;
        const zw = z.w * size.w;
        const zh = z.h * size.h;
        const deg = z.rotation || 0;
        // the content stands upright over the (turned) outline: the upright box of the turned zone, the area inside it for the content
        const box = turnedBox(zw, zh, deg, z.shape);
        const inner = uprightInner(zw, zh, deg, z.shape);
        const iconScale = z.iconScale && z.iconScale > 0 ? z.iconScale : 1;
        // everything of the placeholder is a share of the zone (lib/raidplan/): it scales as one piece, never distorted
        const m = roleZoneMetrics(inner.w, inner.h, cluster, z.count || 0);
        const members = z.showNames ? roster.filter((p) => (role === "dps" ? p.role !== "tank" && p.role !== "healer" : p.role === role)) : [];
        // the names INSIDE the zone, packed in lines; what does not fit is one "+N" chip (all names in its tooltip); too small on screen = not shown
        const lay = members.length > 0 ? roleNamesLayout(inner.w, inner.h, members.map((p) => p.character), iconScale) : null;
        const namesShown = !!lay && lay.shown > 0 && !(screenScale > 0 && lay.font * screenScale < HIDE_SCREEN_FONT);
        const icon = namesShown && lay ? lay.icon : Math.min(m.icon * iconScale, Math.min(inner.w, inner.h) * 0.95);
        const label = zoneBoardLabel(z);
        const pos = z.labelPos || "in";
        const rest = lay && namesShown ? members.slice(lay.shown) : [];
        // the names do not fit at all (a thin strip turned diagonally): one chip with their number, the names in its tooltip - never silently gone
        const noRoom = !!lay && lay.shown === 0 && !(screenScale > 0 && lay.font * screenScale < HIDE_SCREEN_FONT);
        const style = {
            "--rp-x": `${(z.x + z.w / 2) * 100}%`, "--rp-y": `${(z.y + z.h / 2) * 100}%`, "--rp-w": `${(box.w / (size.w || 1)) * 100}%`, "--rp-h": `${(box.h / (size.h || 1)) * 100}%`,
            "--zc": z.color, "--rp-iw": `${Math.round(inner.w)}px`, "--rp-ih": `${Math.round(inner.h)}px`, "--rp-rg": `${Math.round(cluster ? m.icon * iconScale : icon)}px`,
            "--rp-zl": `${m.label}px`, "--rp-zk": `${m.badge}px`, "--rp-zn": `${lay ? lay.font : m.names}px`, ...zp(layers.roleUps, z.id),
        } as CSSProperties;
        return (
            <div key={`up-${z.id}`} className="rp-rg-up" style={style} aria-hidden="true">
                <div className="rp-rg-inner">
                    <span className="rp-rg-head">
                        {Array.from({ length: n }, (_, k) => <span key={k} className="rp-rg-ico"><RoleGlyph role={role} size={Math.max(8, Math.round(cluster ? m.icon * iconScale : icon))} /></span>)}
                        {(z.count || 0) > 0 && <span className="rp-rg-count">{z.count}</span>}
                    </span>
                    {label && pos === "in" && <span className="rp-rg-label">{label}</span>}
                    {noRoom && <span className="rp-rg-names"><span className="rp-rg-more" data-tip={members.map((p) => p.character).join(", ")}>{members.length}</span></span>}
                    {namesShown && lay && (
                        <span className="rp-rg-names">
                            {members.slice(0, lay.shown).map((p) => <PlayerName key={p.userId} player={p} className={isMe(p.userId) ? "is-me" : ""} />)}
                            {rest.length > 0 && <span className="rp-rg-more" data-tip={rest.map((p) => p.character).join(", ")}>+{rest.length}</span>}
                        </span>
                    )}
                </div>
                {label && pos !== "in" && <span className={`rp-rg-label is-out is-${pos}`}>{label}</span>}
            </div>
        );
    };
    // ---- an area too small for its name (top view): the label stands outside it, upright and in screen size, on the first side that
    // covers no boss, add, other label or yard badge (lib/raidplan/board/zoneLabels.ts); the raiders' plates then dodge it in turn
    const zoneOut: Record<string, { side: ZoneLabelSide; rect: Rect }> = {};
    if (!tilt && size.w > 0) {
        const k = Number(cs["--rp-k"]) || 1;
        const boxes: ZoneLabelBox[] = [];
        const blocks: Rect[] = [];
        for (const z of zones) {
            if (z.hidden || z.type === "role") continue;
            const label = zoneBoardLabel(z);
            const lw = zoneLabelWidth(label, !!z.icon);
            const box = { x: z.x * size.w, y: z.y * size.h, w: z.w * size.w, h: z.h * size.h };
            if (zoneLabelFits(box.w, lw)) blocks.push({ x: box.x + 6, y: box.y + 4, w: lw, h: ZONE_LABEL_H });
            else boxes.push({ key: z.id, ...box, lw: lw / k, lh: ZONE_LABEL_H / k });
            if (editable && isSel("zone", z.id)) blocks.push({ x: box.x + box.w / 2 - 40 / k, y: box.y + box.h + 12 / k, w: 80 / k, h: ZONE_LABEL_H / k });
        }
        for (const f of [...icons.filter((i) => !i.hidden).map((i) => ({ x: i.x, y: i.y, s: scaled(i.size, SIZE_RANGES.icon.def) })), ...autoMobs.filter((m) => !m.style.hidden).map((m) => ({ x: m.x, y: m.y, s: scaled(m.size, SIZE_RANGES.icon.def) }))]) {
            blocks.push({ x: f.x * size.w - f.s / 2, y: f.y * size.h - f.s / 2, w: f.s, h: f.s });
        }
        if (boxes.length > 0) Object.assign(zoneOut, placeZoneLabels(boxes, blocks));
    }
    // ---- raider names (lib/raidplan/board/nameLabels.ts, docs/raidplan/stage3d.md "Namen"): with few names only the viewer, the raiders his
    // tasks link him to, the single selection and the lit / focused actors carry a plate; every plate takes the first free side of its disc
    // (above, below, right, left) that covers no boss, add, figure plate, zone label, group badge or other plate - else it only shows on hover;
    // this holds in the top view and the oblique view alike
    const namedSet = new Set(namedIds || []);
    const nameSides: Record<string, NameSide> = {};
    const nameWanted = new Set<string>();
    if (size.w > 0 && showNames) {
        const c = tilt ? TILT_C : 1;
        const sx = (x: number) => x * size.w;
        const sy = (y: number) => y * size.h * c;
        const labels: NameLabel[] = [];
        const obstacles: Rect[] = [];
        const wantPrio = (kind: ObjectKind, id: string, userId: string): number => {
            if (isMe(userId)) return NAME_PRIO.me;
            if (isSel(kind, id) || (picked(kind, id) && multi.length === 1)) return NAME_PRIO.selected;
            if (litCls(kind, id) === " rp-lit" || (focusSet.size > 0 && inFocus(kind, id))) return NAME_PRIO.focus;
            if (namedSet.has(userId)) return NAME_PRIO.linked;
            return fewNames ? -1 : NAME_PRIO.rest;
        };
        const addLabel = (kind: ObjectKind, id: string, userId: string, x: number, y: number, s: number, font: number, text: string, maxW: number) => {
            const prio = wantPrio(kind, id, userId);
            if (prio < 0) return;
            const key = `${kind}:${id}`;
            const f = tilt ? font * 0.82 : font;
            nameWanted.add(key);
            labels.push({ key, x: sx(x), y: sy(y) - (tilt ? s / 2 : 0), r: tilt ? s / 2 + 1 + auraUp(key, s) : s * 0.58 - 2, w: plateWidth(text, f, maxW), h: f * 1.4, prio });
        };
        const tokenFont = (sz: number | undefined, def: number, mult = 1) => labelOf(plain(sz, def) * mult, def).font;
        // a shown group badge (the `groupBadge` above) is an obstacle too: no plate ever touches one, the raider's own included
        const badgeAt = (x: number, y: number, s: number, n: number) => {
            if (!showBadges || n <= 0) return;
            const look = groupBadgeLook(slots, n);
            if (look.show) obstacles.push(badgeRect(sx(x), sy(y) - (tilt ? s / 2 : 0), s, badgeMetrics(s, look.scale).size));
        };
        for (const tok of tokens) {
            const p = players.get(tok.userId);
            if (tok.hidden || !p) continue;
            const s = scaled(tok.size, SIZE_RANGES.token.def);
            if (ownBadgeGroup(boardOwn, p) > 0) badgeAt(tok.x, tok.y, s, p.group);
            if (noName(tok.size, SIZE_RANGES.token.def, 1, tok.showName)) continue;
            addLabel("token", tok.userId, tok.userId, tok.x, tok.y, s, tokenFont(tok.size, SIZE_RANGES.token.def), p.character, s * (tilt ? 4.5 : 2.6));
        }
        for (const sl of slots) {
            if (sl.hidden || sl.placed === false) continue;
            if (sl.kind === "group") {
                const { gs, ts, sp } = groupScales(sl);
                const around = splitMembers(boardOwn, sl, roster);
                const memberBase = scaled(sl.size, SIZE_RANGES.member.def);
                const nameRoom = ringNameWidth(Math.max(around.length, 1), ringUnit(memberBase * gs * sp, memberBase * gs * ts), memberBase * gs * ts);
                for (const p of around) {
                    const at = places[p.userId];
                    const off = sl.offsets ? sl.offsets[p.userId] : undefined;
                    const sz = off && off.size ? off.size : sl.size;
                    if (!at || noName(sz, SIZE_RANGES.member.def, gs * ts, sl.showName)) continue;
                    const s = scaled(sz, SIZE_RANGES.member.def) * gs * ts;
                    addLabel("member", memberId(sl.id, p.userId), p.userId, at.x, at.y, s, tokenFont(sz, SIZE_RANGES.member.def, gs * ts), p.character, nameRoom);
                }
                continue;
            }
            const p = sl.userId ? players.get(sl.userId) : undefined;
            if (!p) continue;
            const s = scaled(sl.size, SIZE_RANGES.slot.def);
            if (ownBadgeGroup(boardOwn, p) > 0) badgeAt(sl.x, sl.y, s, p.group);
            if (noName(sl.size, SIZE_RANGES.slot.def, 1, sl.showName)) continue;
            addLabel("slot", sl.id, p.userId, sl.x, sl.y, s, tokenFont(sl.size, SIZE_RANGES.slot.def), `${slotBoardLabel(sl)} ${p.character}`.trim(), s * (tilt ? 4.5 : 2.6));
        }
        for (const k of autoTanks) {
            const p = k.state === "player" && k.userId ? players.get(k.userId) : undefined;
            if (k.style.hidden || !p) continue;
            const s = scaled(k.size, SIZE_RANGES.token.def);
            badgeAt(k.x, k.y, s, autoBadgeGroup(boardOwn, p));
            if (noName(k.size, SIZE_RANGES.token.def, 1, k.style.showName)) continue;
            addLabel("auto", k.key, p.userId, k.x, k.y, s, tokenFont(k.size, SIZE_RANGES.token.def), `${k.style.label || ""} ${p.character}`.trim(), s * (tilt ? 4.5 : 2.6));
        }
        // what a plate never covers: bosses and adds (their model, or the portrait on its stick), their plates, the zones' labels
        const figureRects = (key: string, x: number, y: number, s: number, fig: Figure, label: string) => {
            const X = sx(x);
            const Y = sy(y);
            if (fig.kind === "sprite") obstacles.push({ x: X - fig.fx + fig.w * 0.15, y: Y - fig.fy + fig.h * 0.08, w: fig.w * 0.7, h: fig.h * 0.92 });
            else obstacles.push({ x: X - s / 2, y: Y - s / 2 - (tilt ? s * 0.85 : 0), w: s, h: s });
            if (!label) return;
            if (tilt) {
                const w = plateWidth(label, plateFont, s * 4);
                const bottom = Y - figTop(fig, s) - auraUp(key, s) - 4;
                obstacles.push({ x: X - w / 2, y: bottom - plateFont * 1.2, w, h: plateFont * 1.2 });
            } else {
                const f = labelOf(plain(undefined, SIZE_RANGES.icon.def), SIZE_RANGES.icon.def).font;
                const w = plateWidth(label, f, s * 2.6);
                obstacles.push({ x: X - w / 2, y: Y + s * 0.58, w, h: f * 1.4 });
            }
        };
        for (const i of icons) {
            if (i.hidden) continue;
            const s = scaled(i.size, SIZE_RANGES.icon.def);
            const fig = canFace(i.iconKey) ? figure(i.iconKey, s, faceOf(i)) : figure("", s, 0);
            figureRects(`icon:${i.id}`, i.x, i.y, s, fig, noName(i.size, SIZE_RANGES.icon.def, 1, i.showName) ? "" : iconBoardLabel(i));
        }
        for (const m of autoMobs) {
            if (m.style.hidden) continue;
            const s = scaled(m.size, SIZE_RANGES.icon.def);
            const fig = canFace(m.iconKey) ? figure(m.iconKey, s, autoFaceOf(m)) : figure("", s, 0);
            figureRects(`auto:${m.key}`, m.x, m.y, s, fig, m.style.showLabel && m.style.label && !noName(m.size, SIZE_RANGES.icon.def, 1, m.style.showName) ? m.style.label : "");
        }
        for (const z of zones) {
            const label = z.hidden || z.type === "role" ? "" : zoneBoardLabel(z);
            if (zoneOut[z.id]) obstacles.push(zoneOut[z.id].rect);
            else if (label) obstacles.push({ x: sx(z.x) + 6, y: sy(z.y) + 4, w: plateWidth(label, 11.5, Math.max(20, z.w * size.w - 12)) + 14, h: 17 });
        }
        // the corner grips of a multi-selection (drawn over everything): a plate never hides under one
        if (editable && onMultiScale && multiBox && multi.length > 1) {
            for (const [gx, gy] of [[multiBox.x0, multiBox.y0], [multiBox.x1, multiBox.y0], [multiBox.x0, multiBox.y1], [multiBox.x1, multiBox.y1]]) {
                obstacles.push({ x: sx(gx) - 9, y: sy(gy) - 9, w: 18, h: 18 });
            }
        }
        Object.assign(nameSides, placeLabels(labels, obstacles));
    }
    /** a raider's name plate as classes: its side ("rp-nm-above" ...) or, not wanted / no free side, only on hover ("rp-nm-hover") */
    const nameCls = (kind: ObjectKind, id: string) => {
        if (size.w === 0 || !showNames) return "";
        const key = `${kind}:${id}`;
        const side = nameSides[key];
        return nameWanted.has(key) && side && side !== "none" ? ` rp-nm-${side}` : " rp-nm-hover";
    };
    // A raider's shown name plate is its own element in .rp-stack above every standing object (frame.css "rp-rplate"): a disc is a
    // stacking context of its own (z-index, oblique its scale), so a name inside it could never rise over a disc further front.
    // Only a dragged or hovered disc and the grips lie above the plates. A name only on hover stays inside its disc.
    const plates: ReactNode[] = [];
    /** puts the plate of a raider with a free side into the plate layer and says so (true); false = the name stays inside the disc */
    const plateOut = (kind: ObjectKind, id: string, at: CSSProperties, extra: string, name: ReactNode, nameClass = "") => {
        if (size.w === 0 || !showNames) return false;
        const key = `${kind}:${id}`;
        const side = nameSides[key];
        if (!nameWanted.has(key) || !side || side === "none") return false;
        const classes = `rp-token rp-rplate is-stand rp-nm-${side}${litCls(kind, id)}${hasAura(kind, id) ? " is-auras" : ""}${focusCls(kind, id) ? ` ${focusCls(kind, id)}` : ""}${extra}`;
        plates.push(<div key={`rplate:${key}`} data-plate={key} className={classes} aria-hidden="true" style={at}><span className={`rp-token-name${nameClass}`}>{name}</span></div>);
        return true;
    };
    const mobName = (key: string) => { const m = auto ? auto.mobs.find((x) => x.key === key) : undefined; return m ? (m.count > 1 ? `${m.name} ${m.inst}` : m.name) : ""; };
    // a tank: "who -> mob"; a raider of a task row put on the map: "who · Unterbrechen" (the task, no target, no arrow)
    const autoTip = (k: AutoTank, who: string) => `${who}${k.task ? ` · ${t(`raidBoard.assign.type.${k.type}`)}` : k.mobKey ? ` → ${mobName(k.mobKey)}` : ""} · ${t("raidBoard.auto.fromRow")}`;

    return (
        <div
            className={`rp-board${mapUrl ? " has-map" : ""}${showNames ? "" : " is-nonames"}${showBadges ? "" : " is-nobadges"}${showRoleRings ? "" : " is-noroles"}${view.z !== 1 ? " is-zoomed" : ""}${showSelection ? "" : " is-nosel"}${tilt ? " is-tilt" : ""}${fewNames ? " is-fewnames" : ""}`} ref={attach} style={style} data-rp-board
            onContextMenu={onContext ? (e) => {
                e.preventDefault();
                const el = (e.target as HTMLElement).closest("[data-obj]");
                const raw = el ? el.getAttribute("data-obj") || "" : "";
                const at = raw.indexOf(":");
                onContext(e, at > 0 ? { kind: raw.slice(0, at) as ObjectKind, id: raw.slice(at + 1) } : null);
            } : undefined}
        >
            <div className="rp-canvas" style={canvas} ref={attachCanvas}>
            {mapUrl ? (
                <img
                    className="rp-map" src={mapUrl} alt={t("raidBoard.board.mapAlt", { boss: bossName })} draggable={false}
                    style={{ "--rp-mo": mapOpacity } as CSSProperties}
                    onLoad={(e) => { const i = e.currentTarget; if (i.naturalWidth && i.naturalHeight) setAspect(i.naturalWidth / i.naturalHeight); }}
                />
            ) : (
                <div className="rp-grid" aria-hidden="true">
                    <img className="rp-grid-icon" src={bossIcon} alt="" draggable={false} />
                    {emptyText && <span className="rp-grid-text">{emptyText}</span>}
                </div>
            )}

            {/* every board object in one stacking context, drawn in the board's layer order (--rp-zi); grips, effects and frames lie above it */}
            <div className="rp-stack">
            {zones.filter((z) => !z.hidden).map((z) => {
                // a role group can be turned about its middle (degrees)
                const rm = z.type === "role" ? roleZoneMetrics(z.w * size.w, z.h * size.h, z.shape === "cluster", z.count || 0) : null;
                const zs = { "--rp-x": `${z.x * 100}%`, "--rp-y": `${z.y * 100}%`, "--rp-w": `${z.w * 100}%`, "--rp-h": `${z.h * 100}%`, "--zc": z.color, "--zo": z.opacity, ...(rm ? { "--rp-rg": `${rm.icon}px`, "--rp-zb": `${rm.border}px`, "--rp-zl": `${rm.label}px`, "--rp-zk": `${rm.badge}px`, "--rp-zn": `${rm.names}px` } : {}), ...(z.type === "role" && z.rotation ? { transform: `rotate(${z.rotation}deg)` } : {}) } as CSSProperties;
                const name = z.label || (z.type === "role" ? t(`raidBoard.roleGroup.${z.role || "melee"}`) : t(`raidBoard.zone.${z.type}`));
                const zoneLabel = zoneBoardLabel(z);
                // a role group area: calm or arc (#559), a ranged one with a dashed line
                const area = z.type === "role" && z.shape !== "cluster" ? areaStyleOf(z) : "";
                const areaCls = area ? ` is-${area}${z.role === "ranged" ? " is-dashed" : ""}` : "";
                const zw = z.w * size.w;
                const zh = z.h * size.h;
                return (
                    <div
                        key={z.id} style={{ ...zs, ...zi("zone", z.id) } as CSSProperties} data-zone={z.id} data-obj={`zone:${z.id}`} tabIndex={editable ? 0 : undefined}
                        className={cls(`rp-zone rp-zone-${z.type} rp-shape-${z.shape}${areaCls}`, "zone", z.id, ringShownFor(true, z.ring) ? "" : "is-noborder", z.lock)}
                        aria-label={`${t(`raidBoard.zone.${z.type}`)}: ${name}`}
                        {...handlers("zone", z.id)}
                    >
                        {z.shape === "cone" && <svg className="rp-cone" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d={conePath(z.arcSpan ?? 90, z.rotation ?? 0)} /></svg>}
                        {area === "arc" && zw > 0 && <svg className="rp-arc" viewBox={`0 0 ${zw} ${zh}`} aria-hidden="true"><path className="rp-arc-band" d={arcPath(zw, zh, arcSpanOf(z), arcWidthOf(z))} /></svg>}
                        {z.type === "role" || zoneOut[z.id] ? null : zoneLabelOf(z, zoneLabel)}
                    </div>
                );
            })}
            {/* the content of the role groups, upright over their outlines (after all zones, so a turned neighbour never covers it) */}
            {size.w > 0 && zones.filter((z) => !z.hidden && z.type === "role").map((z) => roleBody(z))}

            {size.w > 0 && links && links.length > 0 && (
                <svg className="rp-links" width={size.w} height={size.h} viewBox={`0 0 ${size.w} ${size.h}`} aria-hidden="true" style={{ "--rp-zi": String(layers.links) } as CSSProperties}>
                    {links.map((k) => <line key={k.key} className={k.mine ? `${linkClass(k.type)} is-yours` : linkClass(k.type)} x1={px(k.x1, size.w)} y1={px(k.y1, size.h)} x2={px(k.x2, size.w)} y2={px(k.y2, size.h)} />)}
                </svg>
            )}
            {/* one picture per line, so each line has its own place in the layer order */}
            {size.w > 0 && lines.filter((l) => !l.hidden).map((l) => {
                const x1 = px(l.x1, size.w);
                const y1 = px(l.y1, size.h);
                const x2 = px(l.x2, size.w);
                const y2 = px(l.y2, size.h);
                return (
                    <svg key={l.id} className="rp-lines" width={size.w} height={size.h} viewBox={`0 0 ${size.w} ${size.h}`} aria-hidden="true" style={zi("line", l.id) as CSSProperties}>
                        <g className={cls("rp-line", "line", l.id, "", l.lock)} style={{ "--rp-o": l.opacity } as CSSProperties}>
                            <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#0f1115" strokeWidth={l.width + 2.5} strokeLinecap="round" />
                            <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={l.color} strokeWidth={l.width} strokeLinecap="round" />
                            {l.kind === "arrow" && <polygon points={arrowHead(x1, y1, x2, y2, l.width)} fill={l.color} stroke="#0f1115" strokeWidth={1.2} strokeLinejoin="round" />}
                            {editable && (
                                <line
                                    className="rp-line-hit" x1={x1} y1={y1} x2={x2} y2={y2} data-obj={`line:${l.id}`}
                                    stroke="transparent" strokeWidth={Math.max(16, l.width + 10)} strokeLinecap="round"
                                    onPointerDown={(e) => onObjectDown!(e, "line", l.id)}
                                    onDoubleClick={onObjectOpen ? () => onObjectOpen("line", l.id) : undefined}
                                />
                            )}
                        </g>
                    </svg>
                );
            })}

            {marks.filter((m) => !m.hidden).map((m) => (
                <div key={m.id} data-obj={`mark:${m.id}`} className={cls("rp-token rp-markobj", "mark", m.id, "", m.lock)} style={{ "--rp-x": `${m.x * 100}%`, "--rp-y": `${m.y * 100}%`, "--rp-o": m.opacity, ...sizeStyle(m.size, SIZE_RANGES.mark.def), ...zi("mark", m.id) } as CSSProperties}>
                    <button
                        type="button" className="rp-token-btn rp-mark-btn" tabIndex={editable ? 0 : -1}
                        aria-label={t(`raidBoard.mark.${m.mark}`)} data-tip={t(`raidBoard.mark.${m.mark}`)}
                        {...handlers("mark", m.id)}
                    >
                        <MarkIcon mark={m.mark} size={scaled(m.size, SIZE_RANGES.mark.def)} />
                    </button>
                    {sizeHandle("mark", m.id, m.lock)}
                </div>
            ))}

            {icons.filter((i) => !i.hidden).map((i) => {
                const type = iconKeyType(i.iconKey);
                const px = scaled(i.size, SIZE_RANGES.icon.def);
                // one of several icons of a mob: its number, as the assignments call it ("Flame 2")
                const no = mobIconNo(boardLike, i.id);
                const name = `${i.label || t(`raidBoard.icon.${type}`)}${no ? ` ${no}` : ""}`;
                const face = canFace(i.iconKey);
                const src = type === "boss" ? portraitUrl(i.iconKey) : type === "wow" ? wowIconUrl(i.iconKey.slice(4), px) : "";
                const fig = face ? figure(i.iconKey, px, faceOf(i)) : figure("", px, 0);
                return (
                    <div key={i.id} data-obj={`icon:${i.id}`} className={cls(`rp-token rp-iconobj is-stand${fig.kind === "sprite" ? " is-sprite" : ""}`, "icon", i.id, `${ringShownFor(showRoleRings, i.ring) ? "" : "is-noring"}${noName(i.size, SIZE_RANGES.icon.def, 1, i.showName)}`, i.lock)} style={{ "--rp-x": `${i.x * 100}%`, "--rp-y": `${i.y * 100}%`, "--rp-o": i.opacity, ...sizeStyle(i.size, SIZE_RANGES.icon.def), ...zst(zi("icon", i.id), i.y) } as CSSProperties}>
                        <button type="button" className="rp-token-btn rp-icon-btn" tabIndex={editable ? 0 : -1} aria-label={name} data-tip={name} {...handlers("icon", i.id)}>
                            {sprite(fig)}
                            <span className={`rp-icon-face${face ? " is-round" : ""}`}>
                                {/* a model sprite replaces the portrait: no request for a picture that is not shown (or not there) */}
                                {/* a boss / mob: its portrait, else a crop of its model, else the enemy symbol (FigurePortrait) */}
                                {fig.kind === "sprite" ? null : type === "wow" && src ? <img src={src} alt="" draggable={false} /> : (
                                    <FigurePortrait iconKey={type === "boss" ? i.iconKey : ""} models={models} fallback={(
                                        <span className={`rp-icon-builtin rp-icon-${type}`} aria-hidden="true">
                                            {type === "bosspos" ? <Crosshair size={Math.round(px * 0.62)} /> : <Swords size={Math.round(px * 0.62)} />}
                                        </span>
                                    )} />
                                )}
                                {face && (
                                    <span className="rp-facing" style={{ "--rp-face": `${faceOf(i)}deg`, ...arrowVars(i) } as CSSProperties} aria-hidden="true">
                                        {fig.kind === "sprite" ? null : wedge(i)}
                                        {fig.kind !== "sprite" && editable && !i.lock && isSel("icon", i.id) && (
                                            <span className="rp-handle rp-h-rot" data-handle="rot" onPointerDown={(e) => { e.stopPropagation(); onObjectDown!(e, "icon", i.id, "rot"); }} />
                                        )}
                                    </span>
                                )}
                            </span>
                        </button>
                        {iconBoardLabel(i) && <span className="rp-token-name">{iconBoardLabel(i)}</span>}
                        {sizeHandle("icon", i.id, i.lock)}
                        {fig.kind === "sprite" && turnHandle("icon", i.id, i.lock)}
                    </div>
                );
            })}

            {autoMobs.filter((m) => !m.style.hidden).map((m) => {
                // a mob the tank rows put on the map: like a hand-placed icon (size, opacity, ring, label, facing of its own look), marked as coming from the rows
                const st = m.style;
                const type = iconKeyType(m.iconKey);
                const ipx = scaled(m.size, SIZE_RANGES.icon.def);
                const face = canFace(m.iconKey);
                const src = type === "boss" ? portraitUrl(m.iconKey) : type === "wow" ? wowIconUrl(m.iconKey.slice(4), ipx) : "";
                const name = m.count > 1 ? `${m.name} ${m.inst}` : m.name;
                const a = autoFaceOf(m);
                const label = st.showLabel && st.label ? st.label : "";
                const fig = face ? figure(m.iconKey, ipx, a) : figure("", ipx, 0);
                return (
                    <div key={`auto:${m.key}`} data-obj={`auto:${m.key}`} className={cls(`rp-token rp-iconobj is-auto is-stand${fig.kind === "sprite" ? " is-sprite" : ""}`, "auto", m.key, `${ringShownFor(showRoleRings, st.ring) ? "" : "is-noring"}${label ? noName(m.size, SIZE_RANGES.icon.def, 1, st.showName) : " is-noname"}`, !!st.lock)} style={{ "--rp-x": `${m.x * 100}%`, "--rp-y": `${m.y * 100}%`, "--rp-o": st.opacity === undefined ? 1 : st.opacity, ...sizeStyle(m.size, SIZE_RANGES.icon.def), ...zst(zi("auto", m.key), m.y) } as CSSProperties}>
                        <button type="button" className="rp-token-btn rp-icon-btn" tabIndex={editable ? 0 : -1} aria-label={`${label || name} · ${t("raidBoard.auto.fromRow")}`} data-tip={`${label || name} · ${t("raidBoard.auto.fromRow")}`} {...handlers("auto", m.key)}>
                            {sprite(fig)}
                            <span className={`rp-icon-face${face ? " is-round" : ""}`}>
                                {fig.kind === "sprite" ? null : type === "wow" && src ? <img src={src} alt="" draggable={false} /> : <FigurePortrait iconKey={type === "boss" ? m.iconKey : ""} models={models} fallback={<span className="rp-icon-builtin rp-icon-enemy" aria-hidden="true"><Swords size={Math.round(ipx * 0.62)} /></span>} />}
                                {face && (
                                    <span className="rp-facing" style={{ "--rp-face": `${a}deg`, ...arrowVars(st) } as CSSProperties} aria-hidden="true">
                                        {fig.kind === "sprite" ? null : wedge(st)}
                                        {fig.kind !== "sprite" && editable && !st.lock && isSel("auto", m.key) && (
                                            <span className="rp-handle rp-h-rot" data-handle="rot" onPointerDown={(e) => { e.stopPropagation(); onObjectDown!(e, "auto", m.key, "rot"); }} />
                                        )}
                                    </span>
                                )}
                            </span>
                        </button>
                        {label && <span className="rp-token-name">{label}</span>}
                        {sizeHandle("auto", m.key, !!st.lock)}
                        {fig.kind === "sprite" && turnHandle("auto", m.key, !!st.lock)}
                    </div>
                );
            })}

            {slots.filter((s) => !s.hidden && s.placed !== false).map((s) => {
                const player = s.userId ? players.get(s.userId) || null : null;
                const tone = s.kind === "tank" || s.kind === "healer" || s.kind === "melee" || s.kind === "ranged" || s.kind === "dps" ? s.kind : "";
                const mine = isMe(s.userId);
                const title = slotTitle(s);
                const boardLabel = slotBoardLabel(s);
                const anchor = { "--rp-x": `${s.x * 100}%`, "--rp-y": `${s.y * 100}%`, "--rp-o": s.opacity, ...sizeStyle(s.size, SIZE_RANGES.slot.def) } as CSSProperties;
                if (s.kind === "group") {
                    // who is shown in this group: its setup group minus everyone who has a place of his own (a free token, a role slot on the map): the ring closes up, the name list drops him
                    const members = groupListMembers(boardOwn, s, roster);
                    const showList = !s.hideMembers && !s.split;
                    const around = splitMembers(boardOwn, s, roster);
                    const everyone = around;
                    // the group's own scales: as a whole (gs), the spacing of its ring (sp) and its member tokens (ts); effective size = the board's symbol size x these
                    const { gs, sp, ts } = groupScales(s);
                    const memberBase = scaled(s.size, SIZE_RANGES.member.def);
                    const memberPx = memberBase * gs * ts;
                    // the ring is laid out for the tokens it really carries: never tighter than their size (lib/raidplan/board/labels.ts ringUnit)
                    const spacePx = ringUnit(memberBase * gs * sp, memberPx);
                    const spread = gs * sp;
                    // a name under a ring member is never wider than the room to its neighbour (lib/raidplan/board/labels.ts ringNameWidth): a long one ends in "…"
                    const nameRoom = ringNameWidth(Math.max(around.length, 1), spacePx, memberPx);
                    const memberSize = (sz: number | undefined) => ({ "--rp-s": `${Math.round(scaled(sz, SIZE_RANGES.member.def) * gs * ts)}px`, "--rp-nf": `${labelOf(plain(sz, SIZE_RANGES.member.def) * gs * ts, SIZE_RANGES.member.def).font}px`, "--rp-nw": `${Math.round(nameRoom)}px`, ...effectVars(Math.round(scaled(sz, SIZE_RANGES.member.def) * gs * ts), s.badgeScale) }) as CSSProperties;
                    // the group's own badge switch (#528); the board's "Badges" hides all of them by its class
                    const ownBadge = badgeShown(true, s);
                    const gcol = groupColor(groupColors, s.n);
                    const gmark = groupMark(groupMarks, s.n);
                    const ring = ringOffsets(everyone.length, size.w, size.h, spacePx);
                    const tag = groupTag(s, roster.filter((p) => p.group === s.n).length, roster.length > 0);
                    const chipMode = groupChipMode(editable, tag.badges, boardLabel);
                    const holders = ringOffsets(tag.placeholders, size.w, size.h, spacePx);
                    const shownOffsets = [...around.map((p) => { const off = s.offsets ? s.offsets[p.userId] : undefined; const at = everyone.findIndex((x) => x.userId === p.userId); return off ? { dx: off.dx * spread, dy: off.dy * spread } : ring[at] || { dx: 0, dy: 0 }; }), ...holders];
                    // a raider an animation sent off on his own (offset `away`) does not stretch the ring
                    const inRing = [...around.filter((p) => !(s.offsets && s.offsets[p.userId] && s.offsets[p.userId].away)).map((p) => shownOffsets[around.indexOf(p)]), ...shownOffsets.slice(around.length)];
                    const cover = ringCover(inRing.length > 0 ? inRing : shownOffsets, (memberPx * 0.9) / size.w, (memberPx * 0.9) / size.h);
                    return (
                        <div key={s.id} className={`rp-groupwrap${gf(s.n)}`} style={{ "--gc": gcol, "--gi": inkOn(gcol), "--rp-gs": String(gs * objectScale) } as CSSProperties}>
                            {tag.ring && ringShown(showRings, s) && shownOffsets.length > 0 && (
                                <div className={`rp-groupring${everyone.some((p) => isMe(p.userId)) ? " is-yours" : ""}${s.ringColor ? " is-colored" : ""}${litSet.size > 0 && !litSet.has(`slot:${s.id}`) && !everyone.some((p) => litSet.has(`member:${memberId(s.id, p.userId)}`)) ? " rp-unlit" : ""}`} aria-hidden="true" style={{ "--rp-x": `${s.x * 100}%`, "--rp-y": `${s.y * 100}%`, "--rp-w": `${cover.rx * 200}%`, "--rp-h": `${cover.ry * 200}%`, "--rp-o": s.opacity * (s.ringOpacity === undefined ? 0.55 : s.ringOpacity) / 0.55, ...(s.ringColor ? { "--rp-ringc": s.ringColor } : {}), ...zp(layers.groupRings, s.id) } as CSSProperties} />
                            )}
                            <div data-obj={`slot:${s.id}`} className={cls("rp-token rp-slotobj", "slot", s.id, `${members.some((p) => isMe(p.userId)) ? "is-me" : ""}${ringShownFor(showRoleRings, s.ring) ? "" : " is-noring"}${noName(s.size, SIZE_RANGES.slot.def, 1, s.showName)}`, s.lock)} style={{ ...anchor, ...zst(chipMode === "chip" ? zi("slot", s.id) : zp(layers.groupBodies, s.id), s.y) } as CSSProperties} data-slot={s.id}>
                                {chipMode === "text" && <span className="rp-grouptext">{gmark && <MarkIcon mark={gmark as never} size={16} />}{boardLabel}</span>}
                                {chipMode === "chip" && (
                                <button type="button" className={`rp-token-btn rp-groupchip${tag.dim ? " is-gempty" : ""}${chipWidthOf(s) ? " is-sized" : ""}`} tabIndex={editable ? 0 : -1} aria-label={title} style={chipWidthOf(s) ? ({ "--rp-cw": `${chipWidthOf(s)}px` } as CSSProperties) : undefined} {...handlers("slot", s.id)}>
                                    <span className="rp-groupchip-head">
                                        <Users size={15} aria-hidden="true" />
                                        <span className="rp-groupchip-n">{tag.number}</span>
                                        {gmark && <MarkIcon mark={gmark as never} size={16} />}
                                        {boardLabel && <span className="rp-groupchip-title">{boardLabel}</span>}
                                    </span>
                                    {showList && members.length > 0 && (
                                        <span className="rp-groupchip-names">
                                            {members.map((p) => <PlayerName key={p.userId} player={p} className={isMe(p.userId) ? "is-me" : ""} />)}
                                        </span>
                                    )}
                                </button>
                                )}
                            </div>
                            {holders.map((h, i) => (
                                <div key={`ph-${i}`} className="rp-token rp-member rp-member-ph is-stand" aria-hidden="true" style={{ "--rp-x": `${(s.x + h.dx) * 100}%`, "--rp-y": `${(s.y + h.dy) * 100}%`, "--rp-o": s.opacity, ...memberSize(s.size), ...zst(zp(layers.groupBodies, s.id), s.y + h.dy) } as CSSProperties}>
                                    <span className="rp-token-btn"><span className={`rp-ico rp-ico-open rp-role-${PLACEHOLDER_ROLES[i % GROUP_PLACEHOLDERS]}`}>
                                        <RoleGlyph bare role={PLACEHOLDER_ROLES[i % GROUP_PLACEHOLDERS]} size={Math.max(12, Math.round(memberPx * 0.58))} />
                                    </span></span>{ownBadge && <span className="rp-token-gbadge">{tag.number}</span>}
                                </div>
                            ))}
                            {around.map((p) => {
                                const at = everyone.findIndex((x) => x.userId === p.userId);
                                const off = s.offsets ? s.offsets[p.userId] : undefined;
                                const dx = off ? off.dx * spread : ring[at] ? ring[at].dx : 0;
                                const dy = off ? off.dy * spread : ring[at] ? ring[at].dy : 0;
                                const id = memberId(s.id, p.userId);
                                const mineHere = isMe(p.userId);
                                const pos = { "--rp-x": `${(s.x + dx) * 100}%`, "--rp-y": `${(s.y + dy) * 100}%`, "--rp-o": s.opacity, ...memberSize(off && off.size ? off.size : s.size) } as CSSProperties;
                                const plated = plateOut("member", id, pos, `${mineHere ? " is-me" : ""}${gf(s.n)}`, <PlayerName player={p} />);
                                return (
                                    <div
                                        key={id} data-obj={`member:${id}`} className={cls("rp-token rp-member is-stand", "member", id, `${mineHere ? "is-me" : ""}${ringShownFor(showRoleRings, s.ring) ? "" : " is-noring"}${noName(off && off.size ? off.size : s.size, SIZE_RANGES.member.def, gs * ts, s.showName)}${nameCls("member", id)}`, s.lock)}
                                        style={{ ...pos, ...zst(zp(layers.groupBodies, s.id), s.y + dy) } as CSSProperties}
                                    >
                                        <button
                                            type="button" className="rp-token-btn" tabIndex={editable ? 0 : -1}
                                            aria-label={t("raidBoard.board.tokenLabel", { name: p.character, spec: [p.specLabel, p.className].filter(Boolean).join(" ") })}
                                            data-tip={playerLabel(p)} {...handlers("member", id)}
                                        >
                                            <TokenIcon player={p} />
                                        </button>
                                        {tag.badges && ownBadge && <span className="rp-token-gbadge" aria-hidden="true">{tag.number}</span>}
                                        {!plated && <span className="rp-token-name"><PlayerName player={p} /></span>}
                                        {mineHere && <span className="rp-token-me">{t("raidBoard.board.you")}</span>}
                                        {sizeHandle("member", id, s.lock)}
                                    </div>
                                );
                            })}
                        </div>
                    );
                }
                return (
                    <div key={s.id} data-obj={`slot:${s.id}`} className={cls(`rp-token rp-slotobj rp-slot-${s.kind} is-stand`, "slot", s.id, `${mine ? "is-me" : ""}${player ? gf(player.group) : " is-open"}${ringShownFor(showRoleRings, s.ring) ? "" : " is-noring"}${noName(s.size, SIZE_RANGES.slot.def, 1, s.showName)}${player ? nameCls("slot", s.id) : ""}`, s.lock)} style={{ ...anchor, ...zst(zi("slot", s.id), s.y) } as CSSProperties} data-slot={s.id}>
                        <button
                            type="button" className="rp-token-btn" tabIndex={editable ? 0 : -1}
                            aria-label={player ? `${title}: ${playerLabel(player)}` : `${title} (${t("raidBoard.slot.open")})`}
                            data-tip={player ? playerLabel(player) : t("raidBoard.slot.open")}
                            {...handlers("slot", s.id)}
                        >
                            {player ? <TokenIcon player={player} /> : (
                                <span className={`rp-ico rp-ico-open${tone ? ` rp-role-${tone}` : ""}`} aria-hidden="true">
                                    {tone ? <RoleGlyph bare role={tone} size={Math.max(14, Math.round(scaled(s.size, SIZE_RANGES.slot.def) * 0.58))} /> : <span className="rp-ico-ph" />}
                                </span>
                            )}
                        </button>
                        {(boardLabel || player) && !(player && plateOut("slot", s.id, anchor as CSSProperties, `${mine ? " is-me" : ""}${gf(player.group)}`, <>{boardLabel && <span className="rp-slot-title">{boardLabel}</span>}<PlayerName player={player} /></>, " rp-slot-name")) && (
                            <span className="rp-token-name rp-slot-name">
                                {boardLabel && <span className="rp-slot-title">{boardLabel}</span>}
                                {player && <PlayerName player={player} />}
                            </span>
                        )}
                        {player && showBadges && ownBadgeGroup(boardOwn, player) > 0 && groupBadge(player.group, scaled(s.size, SIZE_RANGES.slot.def))}
                        {sizeHandle("slot", s.id, s.lock)}
                    </div>
                );
            })}

            {texts.filter((x) => !x.hidden && textShown(x, isSel("text", x.id))).map((x) => (
                <div
                    key={x.id} data-obj={`text:${x.id}`} tabIndex={editable ? 0 : undefined}
                    className={cls("rp-text", "text", x.id, "", x.lock)}
                    style={{ "--rp-x": `${x.x * 100}%`, "--rp-y": `${x.y * 100}%`, "--rp-tc": x.color || undefined, "--rp-fs": `${x.size}px`, "--rp-o": x.opacity, ...zst(zi("text", x.id), x.y) } as CSSProperties}
                    {...handlers("text", x.id)}
                >
                    {x.text ? <Mentions text={x.text} names={mineNames} /> : "\u2026"}
                    {sizeHandle("text", x.id, x.lock)}
                </div>
            ))}

            {tokens.filter((k) => !k.hidden).map((tok) => {
                const p = players.get(tok.userId);
                if (!p) return null;
                const mine = isMe(tok.userId);
                return (
                    <div key={tok.userId} data-obj={`token:${tok.userId}`} className={cls("rp-token is-stand", "token", tok.userId, `${mine ? "is-me" : ""}${gf(p.group)}${ringShownFor(showRoleRings, tok.ring) ? "" : " is-noring"}${noName(tok.size, SIZE_RANGES.token.def, 1, tok.showName)}${nameCls("token", tok.userId)}`, tok.lock)} style={{ "--rp-x": `${tok.x * 100}%`, "--rp-y": `${tok.y * 100}%`, "--rp-o": tok.opacity, ...sizeStyle(tok.size, SIZE_RANGES.token.def), ...zst(zi("token", tok.userId), tok.y) } as CSSProperties}>
                        <button
                            type="button" className="rp-token-btn" tabIndex={editable ? 0 : -1}
                            aria-label={t("raidBoard.board.tokenLabel", { name: p.character, spec: [p.specLabel, p.className].filter(Boolean).join(" ") })}
                            data-tip={playerLabel(p)}
                            {...handlers("token", tok.userId)}
                        >
                            <TokenIcon player={p} />
                        </button>
                        {!plateOut("token", tok.userId, { "--rp-x": `${tok.x * 100}%`, "--rp-y": `${tok.y * 100}%`, "--rp-o": tok.opacity, ...sizeStyle(tok.size, SIZE_RANGES.token.def) } as CSSProperties, `${mine ? " is-me" : ""}${gf(p.group)}`, <PlayerName player={p} />) && <span className="rp-token-name"><PlayerName player={p} /></span>}
                        {mine && <span className="rp-token-me">{t("raidBoard.board.you")}</span>}
                        {showBadges && ownBadgeGroup(boardOwn, p) > 0 && groupBadge(p.group, scaled(tok.size, SIZE_RANGES.token.def))}
                        {sizeHandle("token", tok.userId, tok.lock)}
                    </div>
                );
            })}

            {autoTanks.filter((k) => !k.style.hidden).map((k) => {
                // a tank the tank rows put on the map: the raider (like his own token), the class place of a template ("Tank (Paladin)"), a
                // class nobody in the raid has ("Paladin fehlt", dimmed, never another class) or an open slot; size, opacity, ring, name and label of its own look
                const st = k.style;
                const p = k.state === "player" && k.userId ? players.get(k.userId) || null : null;
                const mine = !!p && isMe(p.userId);
                const base = `rp-token rp-autotank is-stand is-${k.state}${k.task ? " is-task" : ""}${mine ? " is-me" : ""}`;
                const style = { "--rp-x": `${k.x * 100}%`, "--rp-y": `${k.y * 100}%`, "--rp-o": st.opacity === undefined ? 1 : st.opacity, ...sizeStyle(k.size, SIZE_RANGES.token.def), ...zst(zi("auto", k.key), k.y) } as CSSProperties;
                const ring = ringShownFor(showRoleRings, st.ring) ? "" : " is-noring";
                const label = st.label || "";
                if (p) {
                    const tip = autoTip(k, `${playerLabel(p)}${offRole(k.type, p) ? ` (${t("raidBoard.class.asTank")})` : ""}`);
                    // his group's badge when a marker of his group stands on the map (split or not): taken out of the chip, he still shows where he belongs
                    const badge = showBadges ? autoBadgeGroup(boardOwn, p) : 0;
                    return (
                        <div key={`auto:${k.key}`} data-obj={`auto:${k.key}`} className={cls(`${base} is-auto`, "auto", k.key, `${ring}${gf(p.group)}${noName(k.size, SIZE_RANGES.token.def, 1, st.showName)}${nameCls("auto", k.key)}`, !!st.lock)} style={style}>
                            <button type="button" className="rp-token-btn" tabIndex={editable ? 0 : -1} aria-label={tip} data-tip={tip} {...handlers("auto", k.key)}>
                                <TokenIcon player={p} />
                            </button>
                            {!plateOut("auto", k.key, { ...style, "--rp-zi": undefined } as CSSProperties, `${mine ? " is-me" : ""}${gf(p.group)}`, <>{label && <span className="rp-slot-title">{label}</span>}<PlayerName player={p} /></>, " rp-slot-name") && <span className="rp-token-name rp-slot-name">{label && <span className="rp-slot-title">{label}</span>}<PlayerName player={p} /></span>}
                            {mine && <span className="rp-token-me">{t("raidBoard.board.you")}</span>}
                            {badge > 0 && groupBadge(badge, scaled(k.size, SIZE_RANGES.token.def))}
                            {sizeHandle("auto", k.key, !!st.lock)}
                        </div>
                    );
                }
                const who = ruleName(k);
                const missing = k.state === "missing";
                const miss = missing ? t("raidBoard.auto.missing", { cls: k.classId === ANY ? who : t(`wow.class.${k.classId}`) }) : "";
                const tip = autoTip(k, missing ? miss : who);
                // a task row's place: the role of its class / slot (no tank shield by default)
                // a real class keeps its class icon; any other open place (a slot, "any <role>") shows its role as a glyph
                const classIcon = k.classId && k.classId !== ANY ? classRefIcon(k.classId, "dps") : "";
                const glyphRole = k.classId ? k.role || (k.task ? "dps" : "tank") : k.slotKind || (k.task ? "dps" : "tank");
                const glyphPx = Math.max(14, Math.round(scaled(k.size, SIZE_RANGES.token.def) * 0.58));
                const shown = missing || !!label;
                return (
                    <div key={`auto:${k.key}`} data-obj={`auto:${k.key}`} className={cls(`${base} is-auto is-open`, "auto", k.key, `${ring}${shown ? noName(k.size, SIZE_RANGES.token.def, 1, st.showName) : " is-noname"}`, !!st.lock)} style={style}>
                        <button type="button" className="rp-token-btn" tabIndex={editable ? 0 : -1} aria-label={tip} data-tip={tip} {...handlers("auto", k.key)}>
                            <span className={`rp-ico rp-ico-open rp-role-${k.task ? k.slotKind || k.role || "dps" : "tank"}`} aria-hidden="true">{classIcon ? <WowIcon name={classIcon} size={glyphPx} /> : <RoleGlyph bare role={glyphRole} size={glyphPx} />}</span>
                            {missing && <span className="rp-autowarn" aria-hidden="true"><AlertTriangle size={11} /></span>}
                        </button>
                        {shown && <span className={`rp-token-name${missing ? " rp-autotank-miss" : ""}`}>{label && <span className="rp-slot-title">{label}</span>}{miss}</span>}
                        {sizeHandle("auto", k.key, !!st.lock)}
                    </div>
                );
            })}

            {trails && trails.map((tr) => tr.points.map((p, i) => (
                <span key={`trail:${tr.obj}:${i}`} className={`rp-trail${tr.hint ? " is-hint" : ""}`} aria-hidden="true" style={{ "--rp-x": `${p.x * 100}%`, "--rp-y": `${p.y * 100}%`, "--rp-to": String((i + 1) / (tr.points.length + 1)), "--rp-zi": String(layers.trails) } as CSSProperties} />
            )))}
            {/* the actors of the step an animation plays: a selection circle on the floor under each figure (flat on the tilted floor),
                just under the figure itself; it pulses once when the step starts (a new key per step) */}
            {[...focusSet].filter((key) => FOCUS_KINDS.has(key.slice(0, key.indexOf(":")))).flatMap((key) => fxAnchors(key).map((a, i) => (
                <span key={`focus:${key}:${i}:${focusStep}`} data-focus={key} className={`rp-focusring is-${focusTone(key)}`} aria-hidden="true" style={{ "--rp-x": `${a.x * 100}%`, "--rp-y": `${a.y * 100}%`, "--rp-s": `${Math.round(a.px * 1.3)}px`, "--rp-zi": String(tilt ? FOCUS_TILT_Z : Math.max(0, focusZ(key) - 1)) } as CSSProperties} />
            )))}
            {plates}
            </div>
            {/* the grips of a selected line's ends: above every object, so a line sent to the back stays editable */}
            {editable && lines.filter((l) => !l.hidden && !l.lock && isSel("line", l.id)).map((l) => (
                ["end1", "end2"].map((end) => (
                    <span
                        key={`${l.id}-${end}`} className="rp-handle rp-h-end" data-handle={end}
                        style={{ "--rp-x": `${(end === "end1" ? l.x1 : l.x2) * 100}%`, "--rp-y": `${(end === "end1" ? l.y1 : l.y2) * 100}%` } as CSSProperties}
                        onPointerDown={(e) => { e.stopPropagation(); onObjectDown!(e, "line", l.id, end as Handle); }}
                    />
                ))
            ))}
            {/* the grips of a selected area: a frame over it outside .rp-stack (same place, same turn), so an icon or a token
                lying on a corner never takes the grip (#raidplan-16) */}
            {editable && zones.filter((z) => !z.hidden && !z.lock && isSel("zone", z.id)).map((z) => (
                <div
                    key={`grips-${z.id}`} className="rp-zone-grips" data-obj={`zone:${z.id}`}
                    style={{ "--rp-x": `${z.x * 100}%`, "--rp-y": `${z.y * 100}%`, "--rp-w": `${z.w * 100}%`, "--rp-h": `${z.h * 100}%`, ...(z.type === "role" && z.rotation ? { transform: `rotate(${z.rotation}deg)` } : {}) } as CSSProperties}
                >
                    {(z.type === "role" || z.shape === "cone") && <span className="rp-handle rp-h-zrot" data-handle="rot" onPointerDown={(e) => { e.stopPropagation(); onObjectDown!(e, "zone", z.id, "rot"); }} />}
                    {(["nw", "ne", "sw", "se", "n", "e", "s", "w"] as Handle[]).map((c) => (
                        <span key={c} className={`rp-handle rp-h-${c}`} data-handle={c} onPointerDown={(e) => { e.stopPropagation(); onObjectDown!(e, "zone", z.id, c); }} />
                    ))}
                </div>
            ))}
            {/* the size of a selected area in yards, under it (docs/raidplan/abilities.md): upright and in screen size like the plates */}
            {editable && zones.filter((z) => !z.hidden && z.type !== "role" && isSel("zone", z.id)).map((z) => (
                <div key={`yd-${z.id}`} className="rp-zone-yd" style={{ "--rp-x": `${(z.x + z.w / 2) * 100}%`, "--rp-y": `${(z.y + z.h) * 100}%` } as CSSProperties}>
                    <span>{zoneYardText(z, ar)}</span>
                </div>
            ))}
            {/* oblique: the name plates of bosses and adds over their figures, outside .rp-stack, so no raider in front ever covers them */}
            {tilt && icons.filter((i) => !i.hidden && iconBoardLabel(i) && !noName(i.size, SIZE_RANGES.icon.def, 1, i.showName)).map((i) => {
                const px = scaled(i.size, SIZE_RANGES.icon.def);
                const fig = canFace(i.iconKey) ? figure(i.iconKey, px, faceOf(i)) : figure("", px, 0);
                return figPlate(`icon:${i.id}`, i.x, i.y, iconBoardLabel(i), figTop(fig, px) + auraUp(`icon:${i.id}`, px), sizeStyle(i.size, SIZE_RANGES.icon.def));
            })}
            {/* top view: the label of an area too small for its name, outside it on its free side (zoneOut above) */}
            {zones.filter((z) => zoneOut[z.id]).map((z) => {
                const side = zoneOut[z.id].side;
                const ax = side === "right" ? z.x + z.w : side === "left" ? z.x : z.x + z.w / 2;
                const ay = side === "above" ? z.y : side === "below" ? z.y + z.h : z.y + z.h / 2;
                return (
                    <div key={`zout:${z.id}`} data-zone-out={z.id} className={`rp-zoneout is-${side}`} aria-hidden="true" style={{ "--rp-x": `${ax * 100}%`, "--rp-y": `${ay * 100}%` } as CSSProperties}>
                        {zoneLabelOf(z, zoneBoardLabel(z))}
                    </div>
                );
            })}
            {/* oblique: an area's label stands upright at its corner, over every figure (a treant standing in "Frostfalle" never hides
                the word); the flat label inside the area is hidden then (stage3d.css) */}
            {tilt && size.w > 0 && zones.filter((z) => !z.hidden && z.type !== "role").map((z) => {
                const zoneLabel = zoneBoardLabel(z);
                return (
                    <div key={`zplate:${z.id}`} className="rp-zoneplate" aria-hidden="true" style={{ "--rp-x": `${z.x * 100}%`, "--rp-y": `${z.y * 100}%` } as CSSProperties}>
                        {zoneLabelOf(z, zoneLabel)}
                    </div>
                );
            })}
            {tilt && autoMobs.filter((m) => !m.style.hidden && m.style.showLabel && m.style.label && !noName(m.size, SIZE_RANGES.icon.def, 1, m.style.showName)).map((m) => {
                const px = scaled(m.size, SIZE_RANGES.icon.def);
                // the same facing as the body above (autoFaceOf), so the plate sits over the sprite's actual direction frame
                const fig = canFace(m.iconKey) ? figure(m.iconKey, px, autoFaceOf(m)) : figure("", px, 0);
                return figPlate(`auto:${m.key}`, m.x, m.y, m.style.label || "", figTop(fig, px) + auraUp(`auto:${m.key}`, px), sizeStyle(m.size, SIZE_RANGES.icon.def));
            })}
            {/* an animation's effects on an object: its auras as a small row over its top left (they move with it), a pulse ring, and the
                arrows of a "show the direction first" movement lying on the floor towards where it walks */}
            {fx && Object.entries(fx).flatMap(([key, f]) => fxAnchors(key).map((a, i) => (
                <div key={`fx:${key}:${i}`} data-fx={key} className={`rp-fx${f.pulse ? " is-pulse" : ""}`} aria-hidden="true" style={{ "--rp-x": `${a.x * 100}%`, "--rp-y": `${a.y * 100}%`, "--rp-s": `${a.px}px`, "--rp-ft": `${Math.round(a.top)}px`, "--rp-as": `${auraSize(a.px)}px` } as CSSProperties}>
                    {f.pulse && <span className="rp-fx-pulse" />}
                    {f.warn && (
                        <span className="rp-fx-warn" style={{ "--rp-wa": `${screenAngle(f.warn[0], f.warn[1], ar)}deg` } as CSSProperties}>
                            {[0, 1, 2].map((n) => <svg key={n} viewBox="0 0 12 12"><path d="M3.5 1.5 L9 6 L3.5 10.5" /></svg>)}
                        </span>
                    )}
                    {f.auras && f.auras.length > 0 && (
                        <span className="rp-fx-auras">{f.auras.map((name) => <span key={name} className="rp-fx-aura"><WowIcon name={name} size={auraSize(a.px)} /></span>)}</span>
                    )}
                </div>
            )))}

            {overlay}

            {band && (
                <div className="rp-band" aria-hidden="true" style={{ "--rp-x": `${band.x0 * 100}%`, "--rp-y": `${band.y0 * 100}%`, "--rp-w": `${(band.x1 - band.x0) * 100}%`, "--rp-h": `${(band.y1 - band.y0) * 100}%` } as CSSProperties} />
            )}
            {multiBox && multi.length > 1 && (
                <div className="rp-multibox" style={{ "--rp-x": `${multiBox.x0 * 100}%`, "--rp-y": `${multiBox.y0 * 100}%`, "--rp-w": `${(multiBox.x1 - multiBox.x0) * 100}%`, "--rp-h": `${(multiBox.y1 - multiBox.y0) * 100}%` } as CSSProperties}>
                    <span className="rp-multi-count">{t("raidBoard.multi.count", { n: multi.length })}</span>
                    {editable && onMultiMove && ["n", "s", "w", "e"].map((s) => <span key={s} className={`rp-multi-edge rp-me-${s}`} onPointerDown={(e) => { e.stopPropagation(); if (!toObjectBelow(e)) onMultiMove(e); }} />)}
                    {editable && onMultiScale && (["nw", "ne", "sw", "se"] as Corner[]).map((c) => (
                        <span key={c} className={`rp-handle rp-h-${c}`} data-handle={c} onPointerDown={(e) => { e.stopPropagation(); if (!toObjectBelow(e)) onMultiScale(e, c); }} />
                    ))}
                </div>
            )}
            </div>
        </div>
    );
}
