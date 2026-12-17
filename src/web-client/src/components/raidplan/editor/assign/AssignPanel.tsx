import { ANY } from "../../../../lib/raidplan/assign/classRefs";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Flyout from "../../Flyout";
import AssignModal from "./AssignModal";
import TypeBadge from "../inspector/TypeBadge";
import AssignLine from "./AssignLine";
import CollapseToggle from "../../CollapseToggle";
import { useCollapseSet } from "../../../../hooks/useCollapse";
import { Copy, RotateCcw, EyeOff, Swords, Users, Plus, Redo2, Trash2, Undo2, X } from "lucide-react";
import { suggestRaidplan, type ApiError, type RaidplanAssignment, type Catalog, type RaidplanAssignTarget, type RaidplanBoard, type RaidplanMobRef, type RaidplanPlayer } from "../../../../api";
import { Badge, IconButton, useConfirm, Switch } from "../../../ui";
import WowIcon from "../../../ui/icons/WowIcon";
import RoleGlyph from "../../RoleGlyph";
import { useToast } from "../../../shell/Jobs";
import { MarkIcon } from "../../MarkIcon";
import { PlayerName, TokenIcon } from "../../PlanBoard";
import {
    ALL_MARKS, CARD_ORDER, SCOPE_TYPES, playersByClass, mobTarget, spellRef, spellsFor, iconForText, SUGGESTABLE, addRowOfType, addableCards, applySuggestions, cardTypes, fitsType, hideCard, isDefaultCard, removeCard, showCard, rowsOfType, patchAssignment, removeAssignment,
    resolveAssignee, resolveTarget, slotChoices, toggleTarget, ROLE_TONE, type AssignCtx, type Resolved,
} from "../../../../lib/raidplan/assign/assign";
import { assigneeItems, cardSummary, lineState } from "../../../../lib/raidplan/assign/assignLine";
import { targetKey } from "../../../../lib/raidplan/assign/assignModal";
import { canPutOnMap, mobTargetsFor, sameTargetAs, setRowOnMap } from "../../../../lib/raidplan/assign/autoPlace";
import { wowIconUrl } from "../../../../lib/wow/wowIcon";
import { canRestore, deviate, hideInherited, isDeviation, restoreInherited } from "../../../../lib/raidplan/inherit";
import { NPC_KEY, portraitUrl } from "../../../../lib/raidplan";
import { effectiveClasses } from "../../../../lib/raidplan/assign/rosterAssign";
import { carryClasses, expandClassRefs } from "../../../../lib/raidplan/assign/classRefs";
import { groupColor } from "../../../../lib/raidplan/board/groupStyle";
import { useT } from "../../../../i18n";

/** A mob's icon: a boss image (boss:N), a portrait (mob:N, only when the client ships it), a WoW icon by name, or the generic enemy symbol. */
export function MobIcon({ icon, size = 18 }: { icon: string; size?: number }) {
    if (portraitUrl(icon)) return <img className="rp-mobicon" src={portraitUrl(icon)} alt="" width={size} height={size} draggable={false} />;
    if (icon && !NPC_KEY.test(icon)) return <img className="rp-mobicon" src={wowIconUrl(icon, size > 24 ? 56 : 36)} alt="" width={size} height={size} draggable={false} />;
    return <span className="rp-mobicon rp-mobicon-generic" style={{ "--rp-mob": `${size}px` } as React.CSSProperties} aria-hidden="true"><Swords size={Math.round(size * 0.66)} /></span>;
}

/** One assignee or target as a small chip: who it is now (icon and name), or the placeholder / mark / text. */
export function AssignChip({ r, mine, onRemove, extra, ctx }: { r: Resolved; mine?: boolean; onRemove?: () => void; extra?: ReactNode; ctx?: AssignCtx }) {
    const t = useT();
    const body = r.player ? (
        <>
            <TokenIcon player={r.player} size="sm" />
            <PlayerName player={r.player} />
        </>
    ) : r.kind === "role" ? (
        <><RoleGlyph role={r.role} size={18} /><span>{r.label}</span></>
    ) : r.kind === "class" ? (
        <>{r.classId === ANY ? <RoleGlyph role={r.role} size={18} /> : <WowIcon name={r.icon} size={18} />}<span className="rp-achip-open">{r.label} ({t("raidBoard.class.missing")})</span></>
    ) : r.kind === "mark" ? (
        <><MarkIcon mark={r.mark as never} size={18} /><span>{r.label}</span></>
    ) : r.kind === "mob" ? (
        <><MobIcon icon={r.icon} size={18} /><span>{r.label}</span></>
    ) : r.kind === "group" ? (
        <><span className="rp-gdot" aria-hidden="true" style={{ "--rp-gdot": groupColor(ctx ? ctx.groupColors : undefined, r.group) } as React.CSSProperties} /><Users size={15} aria-hidden="true" /><span>{r.label}</span></>
    ) : r.kind === "text" ? (
        <><WowIcon name={iconForText(r.label) || "tasks"} size={18} /><span>{r.label}</span></>
    ) : (
        <>
            {r.kind === "slot" && ROLE_TONE[r.role] && <RoleGlyph role={r.role} size={18} />}
            <span className={r.open ? "rp-achip-open" : ""}>{r.label}{r.open && r.kind === "slot" ? ` (${t("raidBoard.slot.open")})` : ""}</span>
        </>
    );
    return (
        <span className={`rp-achip rp-achip-${r.kind}${mine ? " is-own" : ""}`} style={r.kind === "group" ? ({ "--rp-gline": groupColor(ctx ? ctx.groupColors : undefined, r.group) } as React.CSSProperties) : undefined} data-tip={r.kind === "slot" && r.player ? r.label : r.kind === "group" && ctx ? groupMembersTip(ctx, r.group) : undefined}>
            {extra}{body}
            {onRemove && <button type="button" className="rp-achip-x" aria-label={t("raidBoard.assign.remove")} onClick={onRemove}><X size={12} /></button>}
        </span>
    );
}

export type Option = { key: string; label: string; node: ReactNode; on: boolean; group: string };

/** A "+" that opens the picker beside the card (Flyout.tsx): a grid of chips in sections, several can be ticked, nothing scrolls. */
export function ChipPicker({ options, onToggle, textPlaceholder, onText, label, multi = true }: {
    options: Option[];
    onToggle: (key: string) => void;
    textPlaceholder?: string;
    onText?: (text: string) => void;
    label: string;
    multi?: boolean;
}) {
    const [open, setOpen] = useState(false);
    const btn = useRef<HTMLButtonElement>(null);
    return (
        <span className="rp-picker">
            <button ref={btn} type="button" className="rp-achip rp-achip-add" aria-label={label} aria-expanded={open} aria-haspopup="dialog" data-tip={label} onClick={() => setOpen((v) => !v)}><Plus size={14} /></button>
            {open && <Flyout anchor={btn.current} title={label} options={options} onToggle={onToggle} onClose={() => setOpen(false)} multi={multi} onText={onText} textPlaceholder={textPlaceholder} />}
        </span>
    );
}

/** A slot as a compact chip of a picker: the role's icon (the player's spec icon when somebody stands in it) and its number. */
export function SlotPickChip({ r, n }: { r: Resolved; n: number }) {
    return (
        <span className="rp-pchip">
            {r.player ? <TokenIcon player={r.player} size="sm" /> : <RoleGlyph role={r.role} size={18} />}
            <b>{n}</b>
        </span>
    );
}

const MOB_TYPES = ["tank", "trashtank", "special", "cc", "kick", "dispel", "other"];

/**
 * "Einteilungen": one card per type, side by side in a grid (Tanken, Heilung, Unterbrecher ...). A
 * card has its head (type icon, name, count, suggest for this type, "+" for a row, fold) and compact
 * two-line rows. Every area has default cards that are there even when empty (boss: Tanken,
 * Heilung; trash: Tank -> Marker, Heilung; general: Flüche, Donnerknall, Demoralisierender Ruf);
 * the others appear with their first row or through "Karte hinzufügen". The old task rows are
 * rows of the type "other".
 */
export default function AssignPanel({ scope, board, edit, roster, players, isEvent, canWrite, eventId, groupCount, links, onLinks, catalog, sectionMobs, inherited = [], effective, defaultRows = [], onCopyDefaults, openRequest = null, versionId, sectionKey = "", history, dialogOnly = false }: {
    scope: string;
    /** only the row dialog (the view "Karte" opens it from the map), nothing of the cards */
    dialogOnly?: boolean;
    /** the section shown (a change ends the "Anzeigen" filter) */
    sectionKey?: string;
    /** undo / redo beside the head's tools (the view "Aufgaben" has no tool row) */
    history?: { undo: () => void; redo: () => void; canUndo: boolean; canRedo: boolean };
    /** a template's game version (#544): the suggestions use that version's catalog; an event plan's comes from its event */
    versionId?: string;
    board: RaidplanBoard;
    edit: (fn: (b: RaidplanBoard) => RaidplanBoard) => void;
    roster: RaidplanPlayer[];
    players: Map<string, RaidplanPlayer>;
    isEvent: boolean;
    canWrite: boolean;
    eventId: string;
    groupCount: number;
    links: boolean;
    onLinks: (on: boolean) => void;
    /** kept for the callers: the tactic library moved to the "Taktik" card (StepsCard) */
    profileName?: string;
    onPickProfile?: () => void;
    catalog: Catalog | null;
    sectionMobs: RaidplanMobRef[];
    /** the rows this section inherits from the template's Standard (resolved for it), shown in their cards and not editable in place */
    inherited?: RaidplanAssignment[];
    /** the section's EFFECTIVE rows (own + inherited, in the order the read view uses); without it: own, then inherited */
    effective?: RaidplanAssignment[];
    /** the Standard's own rows (to restore a card) */
    defaultRows?: RaidplanAssignment[];
    /** in the Standard's own editor: writes its rows into every boss that does not differ (asks first) */
    onCopyDefaults?: () => void;
    /** the map asks for a row's dialog ("Tank wählen …", "Zeile bearbeiten …"); `n` makes the same row open again */
    openRequest?: { id: string; n: number } | null;
}) {
    const t = useT();
    const toast = useToast();
    const [busy, setBusy] = useState("");
    const [extra, setExtra] = useState<string[]>([]);
    // one card's fold state per type ("heal", "tank" …), remembered in this browser across a reload and every boss
    const [isFolded, toggleFold] = useCollapseSet("eh.raidplan.collapse.assign");
    const [editing, setEditing] = useState("");
    /** where the dialog opens: the note icon opens it on the free text (note) of the task */
    const [editAt, setEditAt] = useState<{ slot: string; cat: string }>({ slot: "who", cat: "" });
    const [addAnchor, setAddAnchor] = useState<HTMLElement | null>(null);
    // the section's own rows and the ones it inherits, resolved together (the same order the facing and the sheet use)
    const rowsAll = useMemo(() => effective || [...board.assignments, ...inherited], [effective, board.assignments, inherited]);
    const filled = useMemo(() => expandClassRefs(rowsAll, board.slots, roster, board.roles), [rowsAll, board.slots, board.roles, roster]);
    const filledOf = (a: RaidplanAssignment) => filled.find((x) => x.id === a.id) || a;
    const openRow = (id: string, slot = "who", cat = "") => { setEditAt({ slot, cat }); setEditing(id); };
    /** An inherited row becomes the section's own (a copy, the default switched off here) and opens in the dialog. */
    const deviateAndOpen = (a: RaidplanAssignment) => {
        const id = `a${Math.random().toString(36).slice(2, 9)}`;
        edit((b) => { const nb = deviate(b, a); const list = nb.assignments.slice(); list[list.length - 1] = { ...list[list.length - 1], id }; return { ...nb, assignments: list }; });
        openRow(id);
    };
    const deleteRow = async (id: string, confirmFirst: boolean) => {
        if (confirmFirst && !(await ask({ title: t("raidBoard.aline.deleteTitle"), text: t("raidBoard.aline.deleteText"), action: t("raidBoard.assign.delete"), tone: "danger" }))) return;
        edit((b) => removeAssignment(b, id));
    };
    const ctx: AssignCtx = useMemo(() => ({ slots: board.slots, players, catalog, filled, groupColors: board.groupColors, groupMarks: board.groupMarks, icons: board.icons }), [board.slots, players, catalog, filled, board.groupColors, board.groupMarks, board.icons]);
    const slots = useMemo(() => slotChoices(board.slots), [board.slots]);
    const spellRefOf = (id: string) => { const sp = (catalog ? catalog.spells : []).find((x) => x.id === id); return sp ? spellRef(sp) : null; };
    const groups = Array.from({ length: Math.max(1, groupCount) }, (_, i) => i + 1);
    // the map asked for a row's dialog ("Tank wählen …", "Zeile bearbeiten …")
    // (a request that was there before this panel came - the other view's - is not opened again)
    const seenRequest = useRef(openRequest ? openRequest.n : 0);
    useEffect(() => {
        if (!openRequest || !openRequest.id || openRequest.n === seenRequest.current) return;
        seenRequest.current = openRequest.n;
        openRow(openRequest.id);
    }, [openRequest]);
    // another boss brings its own hand-added cards (a card's fold state stays as it was: it is remembered per type, not per boss)
    useEffect(() => { setExtra([]); }, [scope, eventId]);

    const ask = useConfirm();
    const shown = cardTypes(scope, [...board.assignments, ...inherited], extra, !canWrite, board.hiddenCards);
    const addable = addableCards(scope, shown, catalog ? catalog.types : undefined);

    /** A task without a player (an event plan): nobody named yet, or a place the setup cannot fill ("Spieler fehlt", "Jäger 3 fehlt"). */
    const noPlayer = (a: RaidplanAssignment): boolean => {
        if (!isEvent) return false;
        const f = filledOf(a);
        return lineState(a, f, ctx, isEvent) !== "ok" || assigneeItems(a, f, ctx, [], false, isEvent).length === 0;
    };
    const noPlayerN = shown.reduce((n, type) => n + [...rowsOfType(inherited, type), ...rowsOfType(board.assignments, type)].filter(noPlayer).length, 0);
    // "Anzeigen": only those tasks, and the list scrolled to them; another section shows everything again
    const [onlyOpen, setOnlyOpen] = useState(false);
    const panelEl = useRef<HTMLElement>(null);
    useEffect(() => { setOnlyOpen(false); }, [scope, eventId, sectionKey]);
    const showOpen = () => {
        const next = !onlyOpen;
        setOnlyOpen(next);
        if (next && panelEl.current && typeof panelEl.current.scrollIntoView === "function") panelEl.current.scrollIntoView({ block: "start", behavior: "smooth" });
    };

    /**
     * A new row of a card's type; a tanking row of a boss starts with the boss as its target. The classes of the row before it come
     * along with the next running numbers (a second misdirect row asks for "Jäger 2", the next free hunter).
     */
    const newRow = (b: RaidplanBoard, type: string): RaidplanBoard => {
        const made = addRowOfType(b, type);
        const carried = { ...made.board, assignments: carryClasses(made.board.assignments, made.id) };
        const boss = (scope === "boss" || scope === "defaults") && type === "tank" ? sectionMobs.find((m) => m.id.indexOf("b:") === 0) : undefined;
        return boss ? toggleTarget(carried, made.id, mobTarget(boss)) : carried;
    };

    /**
     * Takes a card away: a default card is hidden (it comes back through "Karte hinzufügen"), an added one removed. An empty
     * one goes at once; with rows the orga is asked first — the rows go with it, Undo (Ctrl+Z) brings them back.
     */
    const dropCard = async (type: string, count: number) => {
        const isDefault = isDefaultCard(scope, type);
        if (count > 0) {
            const name = t(`raidBoard.assign.type.${type}`);
            if (!(await ask({ title: t(isDefault ? "raidBoard.assign.hideCardTitle" : "raidBoard.assign.removeCardTitle", { type: name }), text: t("raidBoard.assign.removeCardText", { count }), action: t(isDefault ? "raidBoard.assign.hide" : "raidBoard.assign.remove"), tone: "danger" }))) return;
        }
        setExtra(extra.filter((x) => x !== type));
        edit((b) => (isDefault ? hideCard(b, type) : removeCard(b, type)));
    };

    const suggest = async (type: string) => {
        setBusy(type);
        try {
            // the rows of this type made by hand stay: the suggestion goes round the raiders they already name
            const keep = board.assignments.filter((a) => a.type === type && !a.suggested);
            // the rows of the other kinds of task: the ranking knows who tanks here and who already has how many tasks (#501)
            const context = rowsAll.filter((a) => a.type !== type);
            const r = await suggestRaidplan({ event: isEvent ? eventId : undefined, ...(!isEvent && versionId ? { versionId } : {}), type, slots: board.slots.map((s) => ({ kind: s.kind, n: s.n, userId: s.userId })), roles: board.roles, keep, context });
            if (r.assignments.length === 0) toast(t("raidBoard.assign.noSuggestion"));
            else edit((b) => applySuggestions(b, type, r.assignments));
        } catch (err) {
            toast((err as ApiError).message, "err");
        } finally {
            setBusy("");
        }
    };

    const assigneeOptions = (a: RaidplanAssignment): Option[] => {
        const out: Option[] = [];
        for (const s of slots) {
            const ref = `slot:${s.ref}`;
            const r = resolveAssignee(ref, ctx);
            out.push({ key: ref, label: r.player ? `${r.label}: ${r.player.character}` : r.label, on: a.assignees.indexOf(ref) >= 0, group: t(`raidBoard.slot.kind.${s.kind}`), node: <SlotPickChip r={r} n={s.n} /> });
        }
        if (isEvent) {
            const wish = effectiveClasses(board, a);
            const fits = (p: RaidplanPlayer) => (wish.length > 0 ? wish.indexOf(p.classId) >= 0 : fitsType(a.type, p, catalog));
            const fit = playersByClass(roster.filter(fits), wish);
            const rest = roster.filter((p) => !fits(p));
            const add = (list: RaidplanPlayer[], group: string) => {
                for (const p of list) {
                    const ref = `user:${p.userId}`;
                    out.push({ key: ref, label: p.character, on: a.assignees.indexOf(ref) >= 0, group, node: <AssignChip r={resolveAssignee(ref, ctx)} /> });
                }
            };
            add(fit, fit.length === roster.length ? t("raidBoard.assign.pickPlayers") : t("raidBoard.assign.pickFitting"));
            add(rest, t("raidBoard.assign.pickOthers"));
        }
        return out;
    };

    /** The spells a row can pick: the catalog's of its type, the ones that fit the assignees' classes first. */
    const spellOptions = (a: RaidplanAssignment): Option[] => {
        const classIds = a.assignees.map((r) => resolveAssignee(r, ctx).player).filter((p) => !!p).map((p) => (p ? p.classId : ""));
        return spellsFor(a.type, catalog, classIds).map((sp) => ({
            key: sp.id, label: sp.name, on: !!a.spell && a.spell.id === sp.id, group: t("raidBoard.assign.pickSpells"),
            node: <><WowIcon name={sp.icon} size={22} /><span className="rp-amb-name">{sp.name}</span></>,
        }));
    };

    /** How many raiders of the setup are in a group (a group tile of the dialog shows it; none in a template). */
    const groupSize = (g: number): string => (isEvent ? String(roster.filter((p) => p.group === g).length) : "");
    const targetOptions = (a: RaidplanAssignment): Option[] => {
        const out: Option[] = [];
        const has = (tg: RaidplanAssignTarget) => a.targets.some((x) => sameTargetAs(x, tg));
        const push = (tg: RaidplanAssignTarget, group: string) => {
            const r = resolveTarget(tg, ctx);
            const node = tg.kind === "slot" ? <SlotPickChip r={r} n={Number(tg.ref.split(":")[1])} />
                : tg.kind === "group" ? <><span className="rp-gdot" aria-hidden="true" style={{ "--rp-gdot": groupColor(board.groupColors, Number(tg.ref)) } as React.CSSProperties} /><Users size={16} aria-hidden="true" /><b className="rp-amb-name">{t("raidBoard.slot.group", { n: Number(tg.ref) })}</b><span className="rp-amb-cnt">{groupSize(Number(tg.ref))}</span></>
                : tg.kind === "mark" ? <><MarkIcon mark={tg.ref as never} size={22} /><span className="rp-amb-name">{r.label}</span></>
                : tg.kind === "mob" ? <><MobIcon icon={r.icon} size={26} /><span className="rp-amb-name">{r.label}</span></>
                : <AssignChip r={r} />;
            out.push({ key: targetKey(tg), label: r.label, on: has(tg), group, node });
        };
        // a mob placed twice or more on the map: one tile per icon ("Flame 1", "Flame 2") - a row means that one, not the kind
        if (MOB_TYPES.indexOf(a.type) >= 0) for (const m of sectionMobs) for (const tg of mobTargetsFor(board, mobTarget(m))) push(tg, t("raidBoard.assign.pickMobs"));
        for (const s of slots) push({ kind: "slot", ref: s.ref }, t(`raidBoard.slot.kind.${s.kind}`));
        for (const g of groups) push({ kind: "group", ref: String(g) }, t("raidBoard.assign.pickGroups"));
        for (const m of ALL_MARKS) push({ kind: "mark", ref: m }, t("raidBoard.assign.pickMarks"));
        if (isEvent) for (const p of roster) push({ kind: "player", ref: p.userId }, t("raidBoard.assign.pickPlayers"));
        return out;
    };

    /** A target chip of the dialog: toggles it on the dialog's copy of the board. */
    const toggleTargetKey = (b: RaidplanBoard, id: string, k: string): RaidplanBoard => {
        const i = k.indexOf("|");
        const kind = k.slice(0, i) as RaidplanAssignTarget["kind"];
        const rest = k.slice(i + 1);
        const at = kind === "mob" ? rest.indexOf("@") : -1;
        const ref = at >= 0 ? rest.slice(0, at) : rest;
        const mob = kind === "mob" ? sectionMobs.find((m) => m.id === ref) : undefined;
        if (mob && at >= 0) {
            const one = mobTargetsFor(b, mobTarget(mob)).find((x) => x.oid === rest.slice(at + 1));
            return one ? toggleTarget(b, id, one) : b;
        }
        return toggleTarget(b, id, mob ? mobTarget(mob) : { kind, ref });
    };
    /** The dialog's "Vorschlag": the server picks the assignees for the row's type and classes (rows are not touched until "Fertig"). */
    const suggestAssignees = async (a: RaidplanAssignment): Promise<string[] | null> => {
        try {
            const keep = board.assignments.filter((x) => x.type === a.type && x.id !== a.id);
            const context = rowsAll.filter((x) => x.type !== a.type);
            const r = await suggestRaidplan({ event: isEvent ? eventId : undefined, ...(!isEvent && versionId ? { versionId } : {}), type: a.type, preferredClasses: effectiveClasses(board, a), allowOthers: !!a.allowOthers, preferredRole: a.preferredRole, spellId: a.spell ? a.spell.id : undefined, slots: board.slots.map((s) => ({ kind: s.kind, n: s.n, userId: s.userId })), roles: board.roles, keep, context });
            if (r.assignments.length === 0) { toast(t("raidBoard.assign.noSuggestion")); return null; }
            return r.assignments[0].assignees;
        } catch (err) {
            toast((err as ApiError).message, "err");
            return null;
        }
    };

    const dialog = editing && board.assignments.some((x) => x.id === editing) ? (
        <AssignModal
            board={board} rowId={editing} isEvent={isEvent} roster={roster} catalog={catalog} title={t(`raidBoard.assign.type.${(board.assignments.find((x) => x.id === editing) || { type: "other" }).type}`)}
            assigneeOptions={assigneeOptions} targetOptions={targetOptions} spellOptions={spellOptions}
            onTarget={toggleTargetKey}
            onText={(b, id, text) => (b.assignments.find((x) => x.id === id)?.targets.some((x) => x.kind === "text" && x.ref === text) ? b : toggleTarget(b, id, { kind: "text", ref: text }))}
            onSpell={(b, id, k) => patchAssignment(b, id, { spell: (b.assignments.find((x) => x.id === id)?.spell || { id: "" }).id === k ? null : spellRefOf(k) })}
            onSuggest={suggestAssignees}
            onDone={(row, slots) => { edit((b) => ({ ...b, slots: slots || b.slots, assignments: b.assignments.map((x) => (x.id === row.id ? { ...row, suggested: false } : x)) })); setEditing(""); }}
            onClose={() => setEditing("")}
            onRemove={() => { const id = editing; setEditing(""); edit((b) => removeAssignment(b, id)); }}
            players={players} initialSlot={editAt.slot} initialCat={editAt.cat}
        />
    ) : null;
    // the view "Karte": only the row dialog the map asks for ("Tank wählen …", "Zeile bearbeiten …"), no cards
    if (dialogOnly) return dialog;

    return (
        <section className={`rp-assign${onlyOpen ? " is-only-open" : ""}`} aria-label={t("raidBoard.views.tasksHead")} ref={panelEl}>
            {addAnchor && (
                <Flyout
                    anchor={addAnchor} title={t("raidBoard.assign.addCard")} multi={false} onClose={() => setAddAnchor(null)}
                    options={CARD_ORDER.filter((x) => (SCOPE_TYPES[scope] || SCOPE_TYPES.boss).indexOf(x) >= 0).map((x) => ({ key: x, label: t(`raidBoard.assign.type.${x}`), on: shown.indexOf(x) >= 0, group: t("raidBoard.assign.cardTypes"), node: <TypeBadge type={x} label={t(`raidBoard.assign.type.${x}`)} size={22} /> }))}
                    onToggle={(x) => { if (shown.indexOf(x) >= 0) return; if (board.hiddenCards.indexOf(x) >= 0) edit((b) => showCard(b, x)); else setExtra([...extra, x]); }}
                />
            )}
            {dialog}
            <div className="rp-assign-head">
                <h3 className="rp-kicker">{t("raidBoard.views.tasksHead")} · {rowsAll.length}</h3>
                {noPlayerN > 0 && <Badge tone="mid" tip={t("raidBoard.views.noPlayerTip")}>{noPlayerN === 1 ? t("raidBoard.views.noPlayerOne") : t("raidBoard.views.noPlayerN", { n: noPlayerN })}</Badge>}
                {(noPlayerN > 0 || onlyOpen) && (
                    <button type="button" className="btn btn-ghost btn-sm rp-assign-only" aria-pressed={onlyOpen} onClick={showOpen}>{onlyOpen ? t("raidBoard.views.showAll") : t("raidBoard.views.showOpen")}</button>
                )}
                <div className="rp-assign-tools">
                    {canWrite && scope === "defaults" && onCopyDefaults && (
                        <button type="button" className="rp-assign-btn" data-tip={t("raidBoard.defaults.copyTip")} onClick={onCopyDefaults}><Copy size={15} aria-hidden="true" /><span>{t("raidBoard.defaults.copy")}</span></button>
                    )}
                    {canWrite && addable.length > 0 && (
                        <button type="button" className="rp-assign-btn" aria-haspopup="dialog" data-tip={t("raidBoard.views.addTaskTip")} onClick={(e) => setAddAnchor(addAnchor ? null : e.currentTarget)}>
                            <Plus size={15} aria-hidden="true" /><span>{t("raidBoard.views.addTask")}</span>
                        </button>
                    )}
                    {scope !== "general" && board.assignments.some((a) => a.type === "heal") && (
                        <Switch className="rp-check rp-assign-links" checked={links} onChange={onLinks} label={t("raidBoard.assign.links")} />
                    )}
                    {history && (
                        <span className="rp-tool-group rp-assign-undo">
                            <IconButton size="sm" icon={<Undo2 size={16} />} tip={`${t("raidBoard.tool.undo")} (Ctrl+Z)`} disabled={!canWrite || !history.canUndo} onClick={history.undo} />
                            <IconButton size="sm" icon={<Redo2 size={16} />} tip={`${t("raidBoard.tool.redo")} (Ctrl+Y)`} disabled={!canWrite || !history.canRedo} onClick={history.redo} />
                        </span>
                    )}
                </div>
            </div>
            {scope === "defaults" && <p className="rp-muted rp-defaults-explain">{t("raidBoard.defaults.explain")}</p>}
            {scope === "defaults" && <p className="rp-muted rp-defaults-explain">{t("raidBoard.defaults.facingHint")}</p>}
            {shown.length === 0 && <p className="rp-muted rp-assign-empty">{t("raidBoard.assign.emptyRead")}</p>}
            {onlyOpen && noPlayerN === 0 && <p className="rp-muted rp-assign-empty">{t("raidBoard.views.noneOpen")}</p>}
            <div className="rp-cards">
                {shown.map((type) => {
                    const rowsOwn = rowsOfType(board.assignments, type);
                    const inhAll = rowsOfType(inherited, type);
                    // "Anzeigen": only the tasks without a player (the card goes when it has none)
                    const rows = onlyOpen ? rowsOwn.filter(noPlayer) : rowsOwn;
                    const inh = onlyOpen ? inhAll.filter(noPlayer) : inhAll;
                    if (onlyOpen && rows.length + inh.length === 0) return null;
                    const fold = isFolded(type) && !onlyOpen;
                    const sum0 = cardSummary([...inhAll, ...rowsOwn], filled, ctx, isEvent, rowsOwn);
                    // a row without a player counts as open in an event plan ("Spieler fehlt"), like a missing class
                    const sum = isEvent ? { ...sum0, open: [...inhAll, ...rowsOwn].filter(noPlayer).length } : sum0;
                    return (
                        <section key={type} className="rp-acard" aria-label={t(`raidBoard.assign.type.${type}`)}>
                            <header className="rp-acard-head">
                                <CollapseToggle collapsed={fold} onToggle={() => toggleFold(type)} label={t(`raidBoard.assign.type.${type}`)} />
                                <TypeBadge type={type} label={t(`raidBoard.assign.type.${type}`)} size={24} />
                                <span className="rp-acard-sum">{sum.rows === 1 ? t("raidBoard.aline.row") : t("raidBoard.aline.rows", { n: sum.rows })}{sum.deviating > 0 && <> · {t("raidBoard.aline.deviating", { n: sum.deviating })}</>}</span>
                                {sum.open > 0 && <span className="rp-acard-open">{t("raidBoard.aline.open", { n: sum.open })}</span>}
                                <span className="rp-acard-tools">
                                    {canWrite && defaultRows.length > 0 && canRestore(board, defaultRows, type) && (
                                        <IconButton size="sm" icon={<RotateCcw size={15} />} tip={t("raidBoard.defaults.restore")} onClick={() => edit((b) => restoreInherited(b, defaultRows, type))} />
                                    )}
                                    {canWrite && SUGGESTABLE.indexOf(type) >= 0 && (
                                        <button type="button" className="rp-acard-add" aria-label={t("raidBoard.assign.suggestOne", { type: t(`raidBoard.assign.type.${type}`) })} data-tip={t("raidBoard.assign.suggestOne", { type: t(`raidBoard.assign.type.${type}`) })} disabled={busy === type} onClick={() => suggest(type)}>{t("raidBoard.assign.autoFill")}</button>
                                    )}
                                    {canWrite && <button type="button" className="rp-acard-add" aria-label={t("raidBoard.assign.addRowTo", { type: t(`raidBoard.assign.type.${type}`) })} data-tip={t("raidBoard.assign.addRowTo", { type: t(`raidBoard.assign.type.${type}`) })} onClick={() => { edit((b) => newRow(b, type)); if (fold) toggleFold(type); }}><Plus size={13} aria-hidden="true" />{t("raidBoard.aline.add")}</button>}
                                    {canWrite && <IconButton size="sm" tone="danger" icon={isDefaultCard(scope, type) ? <EyeOff size={15} /> : <Trash2 size={15} />} tip={t(isDefaultCard(scope, type) ? "raidBoard.assign.hideCard" : "raidBoard.assign.removeCard", { type: t(`raidBoard.assign.type.${type}`) })} onClick={() => dropCard(type, rowsOwn.length)} />}
                                </span>
                            </header>
                            {!fold && (
                                <ul className="rp-alist rp-linelist rp-editlist">
                                    {rows.length === 0 && inh.length === 0 && <li className="rp-muted rp-acard-empty">{t(type === "heal" ? "raidBoard.assign.cardEmptyHeal" : "raidBoard.assign.cardEmpty")}</li>}
                                    {[...inh, ...rows].some((a) => lineState(a, filledOf(a), ctx, isEvent) !== "empty") && (
                                        <li className="rp-linehead" aria-hidden="true"><span className="rp-linehead-who">{t("raidBoard.aline.headWho")}</span><span className="rp-linehead-at">{t("raidBoard.aline.headAt")}</span></li>
                                    )}
                                    {inh.map((a) => (
                                        <AssignLine
                                            key={`inh-${a.id}`} a={a} filled={filledOf(a)} ctx={ctx} isEvent={isEvent} inherited readOnly={!canWrite}
                                            onOpen={canWrite ? () => deviateAndOpen(a) : undefined} onHide={canWrite ? () => edit((b) => hideInherited(b, a.origin || a.id)) : undefined}
                                        />
                                    ))}
                                    {rows.map((a) => (
                                        <AssignLine
                                            key={a.id} a={a} filled={filledOf(a)} ctx={ctx} isEvent={isEvent} readOnly={!canWrite} deviating={isDeviation(a)}
                                            onOpen={canWrite ? () => openRow(a.id) : undefined} onNote={canWrite ? () => openRow(a.id, "task", "text") : undefined}
                                            onDelete={canWrite ? (confirmFirst) => deleteRow(a.id, confirmFirst) : undefined}
                                            onMap={canWrite && canPutOnMap(a) ? () => edit((b) => setRowOnMap(b, a.id, !a.onMap)) : undefined}
                                        />
                                    ))}
                                </ul>
                            )}
                        </section>
                    );
                })}
            </div>
        </section>
    );
}

/** The members of a raid group for a tooltip: "Gruppe 3: A, B, C". */
function groupMembersTip(ctx: AssignCtx, group: number): string {
    const names = Array.from(ctx.players.values()).filter((p) => p.group === group).map((p) => p.character);
    return names.length > 0 ? names.join(", ") : "";
}
