import { useLayoutEffect, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent, type ReactNode } from "react";
import { useZone } from "./useZone";
import { peekHandlers } from "./peek";
import type { SetupAttendance, SetupConfirmation, SetupEditorData, SetupEditorGroup, SetupPerson } from "../../../api";
import type { VermerkNotesMap, VermerkShortMap } from "../../../api/roster/vermerke";
import VermerkMark from "../../../components/vermerke/VermerkMark";
import { balancedColumns, placeGrid, withAllGroups, GROUP_SIZE, type SetupTarget } from "../../../lib/signups/setupEditor";
import { shownCharacterName } from "../../../lib/signups/characterName";
import { wowIconUrl } from "../../../lib/wow/wowIcon";
import { roleLabel } from "../../../lib/wow/wowNames";
import { useT } from "../../../i18n";
import WowIcon from "../../../components/ui/icons/WowIcon";
import { BenchIcon, CheckIcon, ClockIcon, CrownIcon, LockIcon, SignedIcon, TentativeIcon, XIcon } from "../../../components/ui/icons/icons";
import { classColorProps } from "../../../components/character/ClassSpec";
import SpecTile from "../SpecTile";
import { markedStatus, specText, statusWord } from "./setupText";
import RaidIdMark from "./RaidIdMark";
import PoolWhy from "./pool/PoolWhy";
import type { PoolBlock, PoolPart } from "./pool/poolTile";

/** Melee and ranged go without saying on a raider's line (the spec tells it); tank and healer are named. */
const showsRole = (role: string | undefined) => role === "tank" || role === "healer";

/**
 * A signup state as a square field in its --sig-* colour, with its icon and the app's
 * one word for it ("Vielleicht", "Spät", "Bank" — setupText.statusWord, the signup
 * page's vocabulary). `small`: the icon alone (a further character's line, the compact
 * view) — then the word is its name. No tooltip of its own: the raider's peek beside
 * the line names the state already, a second box over it would only repeat it.
 */
export function SigBadge({ status, small = false, className = "" }: { status: string | undefined; small?: boolean; className?: string }) {
    useT(); // redrawn in the new language
    const s = markedStatus(status) || "signed";
    const word = statusWord(s);
    const cls = `se-sig se-sigv-${s}${small ? " se-sig-sm" : ""}${className ? ` ${className}` : ""}`;
    if (small) return <span className={cls} role="img" aria-label={word}><SigIcon status={s} /></span>;
    return <span className={cls}><SigIcon status={s} /><span>{word}</span></span>;
}

/** The icon of a signup state: a clock for late, the question mark for tentative, the bench, the check for a plain signup. */
export function SigIcon({ status }: { status: string | undefined }) {
    const s = markedStatus(status);
    if (s === "late") return <ClockIcon />;
    if (s === "tentative") return <TentativeIcon />;
    if (s === "bench") return <BenchIcon />;
    return <SignedIcon />;
}

export type Interaction = {
    editable: boolean;
    selected: string | null;
    /** The character picked with `selected` (#293: a "kann auch mit" line in "Angemeldet"); empty = as they stand. */
    selectedCharacter?: string | null;
    dragging: string | null;
    /** Attendance by user id, for the tooltips. */
    attendance: Record<string, SetupAttendance>;
    /** The group that suits the raider being dragged or picked — glows softly. */
    suggest: number | null;
    /**
     * The pointer rests on a raider or the focus reached them (`el`: their line;
     * `character`: a further character's line, #293) — their info shows beside it
     * after a short delay (the peek). Not for a touch, never during a drag.
     */
    onInspect: (userId: string, el?: HTMLElement | null, character?: string) => void;
    /** The pointer or focus left the raider's line — the peek goes. */
    onLeave?: () => void;
    /** `character`: which of the raider's characters the pick is for (#293) — empty = as they stand. */
    onPick: (userId: string, character?: string) => void;
    onDrop: (target: SetupTarget, userId?: string) => void;
    onDrag: (userId: string | null, character?: string) => void;
    /** raiders marked as an extra tank / healer, by user id */
    extraRoles: Record<string, string[]>;
    /** A right click on a raider: the menu at the pointer (SlotMenu.tsx) for the character of that line; missing = read-only. */
    onMenu?: (userId: string, at: { x: number; y: number }, character?: string) => void;
    /** Confirm/Cancel by user id (the raiders' clicks under the setup message and the orga's marks) — drawn on group slots only. */
    confirmations?: Record<string, SetupConfirmation>;
    /** The raider the panel holds on to (clicked last, no move pending) — framed, so it is clear whose panel it is. */
    pinned?: string | null;
    /** Raiders another orga member holds right now (drags, picks or edits — setupPresence): ringed in their colour, not to be taken. */
    held?: Record<string, { name: string; color: string; kind: "drag" | "edit" }>;
    /** Raiders another orga member just moved: a short glow with their name. */
    flash?: Record<string, { name: string; color: string }>;
    /** A click or drop on a raider somebody else holds. */
    onHeld?: (userId: string) => void;
    /** Vermerke (#981): the short form by user id - only in an answer past maySeeShort, else absent and no mark drawn. */
    vermerke?: VermerkShortMap;
    /** the notes with their text (area "vermerke" only): the exact reason on the tile in "Angemeldet" */
    vermerkeNotes?: VermerkNotesMap;
    /** Characters have a last name (WoW Forever): a long one is shortened on the line, the whole name stays in the tooltip. */
    shortNames?: boolean;
};

/** A raider's order number for one of their characters (#293): 1 = their choice, 2 and up (as many as the category allows, at most 8) = "kann auch mit". */
export function CharacterNumber({ order }: { order: number }) {
    const t = useT();
    return (
        <span className="se-char-no" data-tip={order <= 1 ? t("setup.chars.first") : t("setup.chars.also", { n: order })}>
            {order}
        </span>
    );
}

/**
 * One raider line — nothing on it to click but the line itself (pick, drag,
 * double click out of the raid, right click): fixing, the check and "Anmeldung bearbeiten" are buttons in the
 * raider panel (raider/RaiderActions), so they can never sit under the name or the mark.
 * `inPool` (#517): signed up, not in the setup, a "Bank" signup marked.
 * `inGroup`: a place in a group — there Confirm/Cancel is drawn (green resp. red); on the bench only a cancel.
 * `as` (#293): the character this line stands for when it is not the one the raider stands as — a drag or pick takes it.
 * In "Angemeldet" the line is a tile without the spec (the icon and the peek say it): the name, under it `why` - only what
 * sets the raider apart (poolTile.ts) -, and a colour with `block` (their ID is used up, they cancelled, a shadowban).
 * `order`: their order number (1 = their choice, 2 and up = "kann auch mit"), drawn for somebody with several characters.
 */
export function Slot({ p, ui, inPool = false, inGroup = false, as, order, why = [], block = "", label }: { p: SetupPerson; ui: Interaction; inPool?: boolean; inGroup?: boolean; as?: string; order?: number; why?: PoolPart[]; block?: PoolBlock | ""; label?: string }) {
    const t = useT();
    // late, tentative or bench: a labelled square field on the line (#setup-bar), not a dot
    const sig = markedStatus(p.status);
    const color = classColorProps(p.classColor);
    const shownName = shownCharacterName(p.character, ui.shortNames);
    // a shortened name needs its whole form somewhere: the editor's peek shows it (onLeave: there is a peek), else a tooltip
    const nameTip = shownName !== p.character && !ui.onLeave ? p.character : undefined;
    const selected = ui.selected === p.userId && (ui.selectedCharacter || "") === (as || "");
    // on the bench only a "Cancel"; in "Angemeldet" the tile says it in words
    const confirmation = inGroup ? (ui.confirmations || {})[p.userId] : !inPool && p.declinedAt ? "declined" : undefined;
    // another orga member holds this raider: drawn in their colour, nobody else takes them meanwhile
    const held = ui.held?.[p.userId];
    const flash = held ? undefined : ui.flash?.[p.userId];
    const movable = ui.editable && !held;
    const who = held || flash;
    const keyDown = (e: KeyboardEvent<HTMLDivElement>) => {
        if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            ui.onPick(p.userId, as);
        }
    };
    const drop = (e: DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        e.stopPropagation();
        if (held) return ui.onHeld?.(p.userId);
        ui.onDrop({ userId: p.userId }, e.dataTransfer.getData("text/plain"));
    };
    return (
        <div
            className={`se-slot${selected ? " se-picked" : ""}${!selected && ui.pinned === p.userId ? " se-pinned" : ""}${p.locked ? " se-locked" : ""}${ui.dragging === p.userId ? " se-dragging" : ""}${confirmation ? ` se-${confirmation}` : ""}${held ? " se-held" : ""}${flash ? " se-flash" : ""}${sig ? ` se-has-sig se-sigv-${sig}` : ""}${block ? ` se-block-${block}` : ""}`}
            style={who ? ({ "--se-who": who.color } as CSSProperties) : undefined}
            role={ui.editable ? "button" : undefined}
            tabIndex={ui.editable ? 0 : undefined}
            aria-pressed={ui.editable ? selected : undefined}
            draggable={movable}
            data-user={p.userId}
            data-character={as}
            aria-label={label}
            // the raider's info beside the line while the mouse rests on it or the focus is here (peek.ts)
            {...peekHandlers(ui, p.userId, as)}
            onClick={ui.editable ? () => (held ? ui.onHeld?.(p.userId) : ui.onPick(p.userId, as)) : undefined}
            // a double click on somebody in a group or on the bench takes them out of the raid, back into "Angemeldet"
            onDoubleClick={movable && !inPool ? () => ui.onDrop({ pool: true }, p.userId) : undefined}
            onKeyDown={movable ? keyDown : undefined}
            // the dimmed look is set a tick later: changing the dragged element inside dragstart makes Chrome cancel the drag;
            // the peek goes at once, so it never covers where the raider is dropped
            onDragStart={movable ? (e) => { ui.onLeave?.(); e.dataTransfer.setData("text/plain", p.userId); e.dataTransfer.effectAllowed = "move"; setTimeout(() => ui.onDrag(p.userId, as), 0); } : undefined}
            onDragEnd={ui.editable ? () => ui.onDrag(null) : undefined}
            onDragOver={ui.editable ? (e) => e.preventDefault() : undefined}
            onDrop={ui.editable ? drop : undefined}
            onContextMenu={ui.editable && ui.onMenu ? (e) => {
                e.preventDefault();
                if (held) return ui.onHeld?.(p.userId);
                // opened by the keyboard there is no pointer: the menu goes to the line itself
                const box = e.currentTarget.getBoundingClientRect();
                ui.onMenu?.(p.userId, e.clientX || e.clientY ? { x: e.clientX, y: e.clientY } : { x: box.left + 24, y: box.bottom }, as);
            } : undefined}
        >
            {/* Confirm/Cancel as a small badge on the spec icon's corner, like an online status — the line's right stays free */}
            <span className="se-slot-tile">
                <SpecTile iconUrl={p.specIcon ? wowIconUrl(p.specIcon, 36) : undefined} classColor={p.classColor} />
                {confirmation && (
                    <span className="se-confirm-mark" role="img" aria-label={t(`setup.slot.${confirmation}`)}>
                        {confirmation === "confirmed" ? <CheckIcon /> : <XIcon />}
                    </span>
                )}
            </span>
            <span className="se-slot-text">
                {/* the note's mark (#981) right after the name - the line is a button, so no link;
                    that is in the panel (raider/). In "Angemeldet" both hints stand under the name, in words */}
                <span className="se-nameline">
                    <span className={`se-name ${color.className || ""}`} style={color.style} data-tip={nameTip}>{shownName}</span>
                    {!inPool && <VermerkMark short={ui.vermerke?.[p.userId]} userId={p.userId} link={false} className="se-vmark" />}
                    {/* one instance per raid ID: already in another raid of this ID - a hint, the line stays movable */}
                    {!inPool && <RaidIdMark taken={p.raidIdTaken} />}
                </span>
                {inPool ? <PoolWhy parts={why} /> : <span className="se-sub">
                    {/* their order number (#293), first: which of their characters this is */}
                    {order !== undefined && <CharacterNumber order={order} />}
                    {/* the signup state first, so a long spec text never cuts it off (#517) */}
                    {sig && <SigBadge status={sig} />}
                    {/* the role only where the spec does not say it on its own: tank and healer, never melee/ranged.
                        An off-spec is tinted — the role where it is shown, else the spec; "Zweitspec" itself is in the tooltip */}
                    {showsRole(p.role)
                        ? <>{specText(p)} · <span className={p.main === false ? "se-offrole" : undefined}>{roleLabel(p.role)}</span></>
                        : <span className={p.main === false ? "se-offrole" : undefined}>{specText(p)}</span>}
                    {(ui.extraRoles[p.userId] || []).map((r) => (
                        <span key={r} className="se-extra" data-tip={t("setup.extra.tip", { role: roleLabel(r) })}>{t(`setup.extra.short.${r}`)}</span>
                    ))}
                </span>}
            </span>
            {/* the compact view hides the spec line: there the state is a small field at the line's end */}
            {sig && !inPool && <SigBadge status={sig} small className="se-sig-end" />}
            {/* a fixed place only shows it — the panel's button changes it */}
            {p.locked && !inPool && <span className="se-lock-mark" role="img" aria-label={t("setup.slot.locked")}><LockIcon /></span>}
            {/* #1036: the raid's leader — exactly one slot of a raid with a leader rule */}
            {p.leader && !inPool && <span className="se-lead-mark" role="img" aria-label={t("setup.leader.is")} data-tip={t("setup.leader.is")} data-tip-sub={t("setup.leader.isSub")}><CrownIcon /></span>}
            {/* who holds or just moved this raider */}
            {who && (
                <span className="se-who-tag">
                    {held ? t(held.kind === "edit" ? "setup.live.editsTag" : "setup.live.holdsTag", { name: held.name }) : who.name}
                </span>
            )}
        </div>
    );
}

/**
 * Shared header for GroupCard and BenchChunk (#358 feedback): title centered and a bit
 * bigger on its own row (with the count badge to the side, styled like the summary's
 * big-number stats), party buffs — if any were passed at all — on a second row below,
 * full width. That second row can wrap within itself without ever pushing the title
 * off-center or making one card's title row taller than its neighbors'. Passing `buffs`
 * as `undefined` (BenchChunk) omits the row entirely; passing `[]` (an empty real group)
 * still reserves it, so every real group card's header is the same height regardless of
 * how many buffs that particular group happens to have.
 */
function GroupHeader({ title, count, full, buffs }: { title: string; count: number; full: boolean; buffs?: { key: string; label: string; icon: string }[] }) {
    const t = useT();
    return (
        <header className="se-group-head">
            <div className="se-group-head-top">
                <span className="se-group-title">{title}</span>
                <span className={`se-count se-num${full ? " se-full" : ""}`}>{count}<small>/{GROUP_SIZE}</small></span>
            </div>
            {buffs && (
                <div className="se-group-buffs-row">
                    <span className="se-group-buffs">
                        {buffs.map((b) => (
                            <span key={b.key} className="se-buff" data-tip={b.label} data-tip-sub={t("setup.group.buffSub")}>
                                <WowIcon name={b.icon} size={18} />
                            </span>
                        ))}
                    </span>
                </div>
            )}
        </header>
    );
}

/**
 * One free place of a group. A raider dropped on it (or picked and then chosen
 * with "Hierher") stands exactly there — not just somewhere in the group.
 */
function FreePlace({ group, pos, pickable, ui }: { group: number; pos: number; pickable: boolean; ui: Interaction }) {
    const t = useT();
    const [over, setOver] = useState(false);
    if (pickable) {
        return (
            <button type="button" className="se-ph se-ph-take" onClick={() => ui.onDrop({ group, pos })}>
                {t("setup.group.here")} <small>{pos}</small>
            </button>
        );
    }
    if (!ui.editable) return <span className="se-ph" aria-hidden="true">{pos}</span>;
    return (
        <span
            className={`se-ph${over ? " se-ph-over" : ""}`}
            aria-hidden="true"
            onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setOver(true); }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setOver(false); ui.onDrop({ group, pos }, e.dataTransfer.getData("text/plain")); }}
        >
            {pos}
        </span>
    );
}

export function GroupCard({ group, buffs, ui }: { group: SetupEditorGroup; buffs: { key: string; label: string; icon: string }[]; ui: Interaction }) {
    const t = useT();
    const zone = useZone({ group: group.index }, ui);
    const full = group.slots.length >= GROUP_SIZE;
    const canTake = ui.editable && !!ui.selected && !group.slots.some((s) => s.userId === ui.selected);
    return (
        <section className={`se-group${zone.over ? " se-over" : ""}${canTake ? " se-target" : ""}${ui.suggest === group.index ? " se-suggest" : ""}`} {...zone.props} aria-label={t("setup.group.title", { index: group.index })}>
            <GroupHeader title={t("setup.group.title", { index: group.index })} count={group.slots.length} full={full} buffs={buffs} />
            {/* always five places, each where the orga put its raider — a free one takes a drop of its own (place 5 of a group of two) */}
            <div className="se-slots">
                {placeGrid(group.slots).map((p, i) => (p
                    ? <Slot key={p.userId} p={p} ui={ui} inGroup />
                    : <FreePlace key={`free-${i + 1}`} group={group.index} pos={i + 1} pickable={ui.editable && !!ui.selected} ui={ui} />))}
            </div>
        </section>
    );
}

/**
 * The grid of the group cards. `count` (the number of groups) caps its width at that many cards of
 * --se-group-max, so a 10er's two groups are wide cards and a 25er still shows five side by side;
 * every head in a row is as tall as the tallest, so all places start on one line (setup-editor.css).
 * Where not all fit in one row, the cards spread evenly over the rows (balancedColumns): 3 + 2, never 4 + 1.
 */
export function GroupGrid({ count, children }: { count: number; children: ReactNode }) {
    const ref = useRef<HTMLDivElement>(null);
    const [cols, setCols] = useState<number | null>(null);
    useLayoutEffect(() => {
        const el = ref.current;
        if (!el || typeof ResizeObserver === "undefined") return undefined;
        const fit = () => {
            const css = getComputedStyle(el);
            const min = parseFloat(css.getPropertyValue("--se-col-min")) || 188;
            const gap = parseFloat(css.columnGap) || 0;
            if (el.clientWidth > 0) setCols(balancedColumns(count, el.clientWidth, min, gap));
        };
        fit();
        const watch = new ResizeObserver(fit);
        watch.observe(el);
        return () => watch.disconnect();
    }, [count]);
    const style = { "--se-n": Math.max(1, count), ...(cols ? { "--se-cols": cols } : {}) } as CSSProperties;
    return <div ref={ref} className={`se-groups${cols ? " se-fit" : ""}`} style={style}>{children}</div>;
}

/** "Tank 1 · Heiler 1 · Schaden 1" — the bench's roles at a glance (melee and ranged count as damage). */
function benchRoles(people: SetupPerson[]): { tank: number; healer: number; dps: number } {
    const tank = people.filter((p) => p.role === "tank").length;
    const healer = people.filter((p) => p.role === "healer").length;
    return { tank, healer, dps: people.length - tank - healer };
}

/** Where the bench stands: a row under the groups (default) or a sixth column beside them ("Ansicht › Bank als Spalte"). */
export type BenchLayout = "row" | "column";

/**
 * The bench (#354): under the groups as one row in their five columns, or — the
 * viewer's choice — as a sixth column beside them with compact name-only lines.
 * Never a real group: no buffs, and dropping anywhere on it just means "onto the
 * bench"; a double click takes a raider back to "Angemeldet" (Slot). Picked
 * somebody? A "Hierher" place takes them. The head says whether the bench goes
 * out with the post (`posted`: the ping split's bench toggle; missing = read-only,
 * then only the count). Empty, the drop area stays where it is, so the grid never
 * jumps on the first drag. "Angemeldet" (#517) has a panel of its own (PoolPanel.tsx).
 */
function SlotRow({ people, ui, layout, posted }: { people: SetupPerson[]; ui: Interaction; layout: BenchLayout; posted?: boolean }) {
    const t = useT();
    const target: SetupTarget = { bench: true };
    const zone = useZone(target, ui);
    const canTake = ui.editable && !!ui.selected && !people.some((s) => s.userId === ui.selected);
    const column = layout === "column";
    const roles = benchRoles(people);
    const reach = posted === undefined ? "" : t(posted ? "setup.bench.posted" : "setup.bench.notPosted");
    const count = t("setup.bench.count", { count: people.length });
    const state = column || !reach ? count : `${count} · ${reach}`;
    return (
        <section className={`se-bench se-row${column ? " se-col" : ""}${zone.over ? " se-over" : ""}${canTake ? " se-target" : ""}`} {...zone.props} aria-label={t("setup.bench.aria")}>
            <header className="se-bench-head" data-tip={t("setup.bench.title")} data-tip-sub={t("setup.bench.tip")}>
                <span className="se-group-title">{t("setup.bench.title")}</span>
                <span className="se-bench-state">{people.length || column ? state : t("setup.bench.empty")}</span>
                {!column && people.length > 0 && (
                    <span className="se-bench-roles">{t("setup.bench.roles", roles)}</span>
                )}
            </header>
            <div className="se-row-slots">
                {people.map((p) => <Slot key={p.userId} p={p} ui={ui} />)}
                {canTake && (
                    <button type="button" className="se-ph se-ph-take" onClick={() => ui.onDrop(target)}>{t("setup.group.here")}</button>
                )}
                {(ui.editable || posted !== undefined) && !canTake && (
                    <span className={`se-bench-drop${!people.length ? " se-empty" : ""}`} aria-hidden="true">
                        {column && !people.length
                            ? <>{t("setup.bench.dropHere")}{reach && <small>{reach}</small>}</>
                            : t("setup.bench.drop")}
                    </span>
                )}
                {!ui.editable && posted === undefined && !people.length && <span className="se-row-empty">{t("setup.bench.nobody")}</span>}
            </div>
        </section>
    );
}

export function BenchCard({ bench, ui, layout = "row", posted }: { bench: SetupPerson[]; ui: Interaction; layout?: BenchLayout; posted?: boolean }) {
    return <SlotRow people={bench} ui={ui} layout={layout} posted={posted} />;
}

/** The approved lineup, read-only — what someone without write access sees. */
export function ReadOnly({ data }: { data: SetupEditorData }) {
    const t = useT();
    const approved = data.approved;
    const ui: Interaction = { editable: false, selected: null, dragging: null, attendance: {}, extraRoles: {}, suggest: null, onInspect: () => {}, onPick: () => {}, onDrop: () => {}, onDrag: () => {}, vermerke: data.vermerke, shortNames: data.lastNames };
    if (!approved) return <p className="rd-empty">{t("setup.readOnly.notApproved")}</p>;
    const groupCount = Math.max(1, Math.ceil((data.event.size || 0) / GROUP_SIZE));
    return (
        <div className="se-layout se-readonly">
            <div className="se-main">
                <GroupGrid count={groupCount}>
                    {withAllGroups(approved.groups, groupCount).map((g) => <GroupCard key={g.index} group={g} buffs={[]} ui={ui} />)}
                </GroupGrid>
                <BenchCard bench={approved.bench} ui={ui} />
            </div>
        </div>
    );
}
