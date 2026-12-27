import { Fragment, useRef, useState } from "react";
import type { SetupPerson } from "../../../../api";
import { useT } from "../../../../i18n";
import { ChevronDownIcon, SearchIcon } from "../../../../components/ui/icons/icons";
import Switch from "../../../../components/ui/form/Switch";
import { shownCharacterName } from "../../../../lib/signups/characterName";
import { asCharacter, poolRole } from "../../../../lib/signups/setupEditor";
import LevelMark from "../../../../components/vermerke/LevelMark";
import { SigIcon, Slot, type Interaction } from "../Board";
import { isBlock, poolBlock, poolParts, poolRank, poolSection, sectionWord, type PoolPart, type PoolSection } from "./poolTile";
import { usePoolHeights } from "./usePoolHeights";
import { useZone } from "../useZone";
import { MARKED_STATUSES, markedStatus, matchesQuery, specText, statusLabel, type MarkedStatus } from "../setupText";

// "Angemeldet" (#517): everybody signed up who is neither in a group nor on the
// bench — where the setup starts from. The whole panel is a drop zone: a raider
// dropped here leaves the setup again. Never posted.
//
// A (default, head variant B of the setup canvas): four role columns tanks |
// healer | melee | ranged under the groups and the bench — one tile per
// raider: spec icon and name, the spec itself only in the peek. A second line only
// for what sets somebody apart (poolTile.ts). The count in the column head, an empty column shows "–". One head line: "Angemeldet" N, "2 mit Shadowban", the
// status segment (Alle / Spät / Vielleicht / Ersatz), "Nur Leader", the search and
// the fold arrow. Nothing here moves while a raider is picked, dragged or placed: the
// list is as long as its raiders (the page scrolls, never the list) and keeps its height
// while they are placed one by one (usePoolHeights). It never folds by itself — the page would jump.
// B ("Ansicht › Angemeldet als Seitenleiste", `side`): a 300px column left of the
// groups, as long as its raiders; below 1280px it falls
// back to A (setup-editor.css).
// Narrow (a phone): a sheet docked at the bottom with role tabs ("Tanks 3"), out of the
// way while one of its raiders is picked or dragged (moved, never folded); it opens
// on the first role somebody stands in (all empty: tanks), a tab picked by hand stays.
//
// Order: plain signups first in each column, then Spät, Vielleicht, Ersatz as word
// sections (a stripe in the state's colour), then who cannot simply come: "ID
// vergeben" (amber tiles), "Abgesagt" (cancelled their place, red) and last "Shadowban" (red tiles) — still to be placed by hand. Signed-off raiders never come into the setup — only a line
// "N abgemeldet · kommen nicht ins Setup" with "zeigen".
//
// Several characters (#293): every character stands in its own role's column —
// the one the raider stands as as a plain line, a further one marked "2. Char von
// <first char>" (a drag or pick takes exactly that character). Further characters
// do not count twice: the column head says "+1 Zweitchar".

const SECTIONS = ["tank", "healer", "melee", "ranged"] as const;
type Role = (typeof SECTIONS)[number];

const sameName = (a: string | undefined, b: string | undefined) => String(a || "").toLowerCase() === String(b || "").toLowerCase();

/** Whether a person signed up with this state — as they stand or with any of their characters. */
const hasStatus = (p: SetupPerson, status: MarkedStatus | null) => !status
    || markedStatus(p.status) === status || (p.characters || []).some((c) => markedStatus(c.status) === status);

type Line = { key: string; p: SetupPerson; userId: string; as?: string; note?: { text: string; tip?: string }; label: string; alt: boolean; st: MarkedStatus | "" };
type AltText = { plain: (p: SetupPerson) => string; note: (n: number, character: string) => string; noteTip: (n: number, character: string) => string | undefined; label: (shown: SetupPerson, n: number) => string };

/** The lines of one person in one role column: the character they stand as, then each further character of that role. */
function linesOf(p: SetupPerson, role: Role, alt: AltText): Line[] {
    const lines: Line[] = [];
    if (poolRole(p.role) === role) lines.push({ key: p.userId, p, userId: p.userId, label: alt.plain(p), alt: false, st: markedStatus(p.status) });
    for (const c of p.characters || []) {
        if (sameName(c.character, p.character) || poolRole(c.role) !== role) continue;
        const shown = asCharacter(p, c);
        const n = c.priority + 1;
        lines.push({ key: `${p.userId}:${c.character}`, p: shown, userId: p.userId, as: c.character, note: { text: alt.note(n, p.character), tip: alt.noteTip(n, p.character) }, label: alt.label(shown, n), alt: true, st: markedStatus(c.status) });
    }
    return lines;
}

/** The tile's name for a screen reader: character and spec, then its second line (a further character's number is in the label already). */
const spoken = (label: string, why: PoolPart[]) => [label, ...why.filter((w) => w.key !== "alt").map((w) => w.text)].join(" · ");

/** "Vielleicht · 2", "ID vergeben · 1", "Shadowban · 1": where a section of a column begins. */
function SectionHead({ section, count }: { section: PoolSection; count: number }) {
    const t = useT();
    const label = t("setup.poolPanel.statusHead", { status: sectionWord(section), count });
    return (
        <div
            className={`se-pp-divider ${isBlock(section) ? `se-block-${section}` : `se-sigv-${section}`}`} role="separator" aria-label={label}
            data-tip={section === "raidId" ? sectionWord(section) : undefined} data-tip-sub={section === "raidId" ? t("setup.raidId.sub") : undefined}
        >
            {section === "shadowban" && <LevelMark level="shadowban" iconOnly size={13} />}
            {!isBlock(section) && <SigIcon status={section} />}
            <span>{label}</span>
        </div>
    );
}

/**
 * `leaders` (#1036): who may lead this raid (`checks.leader.candidates`) — a "Nur Leader" switch filters to them;
 * without a leader rule (undefined) there is no switch. `shadowbans` (#981, only past maySeeShort): who of the pool the
 * proposal leaves out — a count in the head that leads to their tiles. `absentNames`: the characters of those signed off, shown on demand.
 */
export function PoolPanel({ pool, ui, absent = 0, absentNames, leaders, shadowbans, side = false }: {
    pool: SetupPerson[]; ui: Interaction; absent?: number; absentNames?: string[]; leaders?: string[]; shadowbans?: { userId: string; name: string }[]; side?: boolean;
}) {
    const t = useT();
    const [query, setQuery] = useState("");
    const [status, setStatus] = useState<MarkedStatus | null>(null);
    const [leadOnly, setLeadOnly] = useState(false);
    const [collapsed, setCollapsed] = useState(false);
    const [showAbsent, setShowAbsent] = useState(false);
    // the tab picked by hand stays, whatever the list does; until then the first role somebody stands in
    const [picked, setTab] = useState<Role | null>(null);
    const leadSet = new Set(leaders || []);
    const leadCount = pool.filter((p) => leadSet.has(p.userId)).length;
    // the switch only while somebody in the pool may lead; switched on it stays (the count may drop to 0)
    const leadSwitch = !!leaders && (leadCount > 0 || leadOnly);
    const zone = useZone({ pool: true }, ui);
    const body = useRef<HTMLDivElement>(null);
    usePoolHeights(body, pool.length);
    const inPool = (userId: string | null | undefined) => !!userId && pool.some((p) => p.userId === userId);
    const canTake = ui.editable && !!ui.selected && !inPool(ui.selected);
    const picking = inPool(ui.selected);
    const dragging = inPool(ui.dragging);
    const statusCount = (s: MarkedStatus) => pool.filter((p) => hasStatus(p, s)).length;
    // a state only while somebody signed up so; a state switched on stays (its count may drop to 0 after a move)
    const statuses = MARKED_STATUSES.filter((s) => statusCount(s) > 0 || status === s);
    const shown = pool.filter((p) => matchesQuery(p, query) && (!leadOnly || leadSet.has(p.userId)));
    // a further character's line: "2. Char von Zibbo" under the name, its spec in the button's name
    const alt: AltText = {
        // the tile shows no spec: its name says it to a screen reader
        plain: (p) => [p.character, specText(p)].filter(Boolean).join(" · "),
        note: (n, character) => t("setup.poolPanel.altOf", { n, character: shownCharacterName(character, ui.shortNames) }),
        // the name shortened in that line, whole in its tooltip
        noteTip: (n, character) => (shownCharacterName(character, ui.shortNames) !== character ? t("setup.poolPanel.altOf", { n, character }) : undefined),
        label: (c, n) => t("setup.chars.lineAria", { character: c.character, spec: specText(c), n }),
    };
    // free first, then late, tentative, reserve, the used ID, who cancelled and the shadowbans last (stable: the server's order within each)
    const columns = SECTIONS.map((role) => {
        const lines = shown
            .flatMap((p) => linesOf(p, role, alt))
            .filter((l) => !status || l.st === status)
            .sort((a, b) => poolRank(a.p, ui.vermerke) - poolRank(b.p, ui.vermerke))
            .map((l) => ({ ...l, sec: poolSection(l.p, ui.vermerke), why: poolParts(l.p, ui.vermerke, l.note, ui.extraRoles[l.userId], ui.vermerkeNotes) }));
        return { role, lines, main: lines.filter((l) => !l.alt).length, alts: lines.filter((l) => l.alt).length };
    });
    const tab: Role = picked ?? columns.find((c) => c.lines.length > 0)?.role ?? "tank";
    const filtered = !!query.trim() || !!status || leadOnly;
    const nothing = pool.length > 0 && columns.every((c) => !c.lines.length);
    const absentList = absentNames || [];
    const banned = (shadowbans || []).filter((s) => inPool(s.userId));
    // to the first of them: unfolded, unfiltered, their role's tab open (a phone), once that is drawn
    const showBanned = () => {
        const { userId } = banned[0];
        const role = poolRole(pool.find((p) => p.userId === userId)?.role);
        setCollapsed(false);
        setQuery("");
        setStatus(null);
        setLeadOnly(false);
        setTab(SECTIONS.find((s) => s === role) ?? null);
        setTimeout(() => {
            const tile = Array.from(body.current?.querySelectorAll<HTMLElement>("[data-user]") ?? []).find((el) => el.dataset.user === userId);
            tile?.scrollIntoView?.({ block: "center" });
            tile?.focus({ preventScroll: true });
        });
    };
    return (
        <section
            className={`se-poolpanel${side ? " se-pp-side" : ""}${zone.over ? " se-over" : ""}${canTake ? " se-target" : ""}${collapsed ? " se-pp-collapsed" : ""}${picking ? " se-pp-picking" : ""}${dragging ? " se-pp-dragging" : ""}${pool.length ? "" : " se-pp-none"}`}
            {...zone.props}
            aria-label={t("setup.pool.aria")}
        >
            <header className="se-pp-head">
                <span className="se-pp-title" data-tip={t("setup.pool.title")} data-tip-sub={t("setup.pool.tip")}>
                    {t("setup.pool.title")} <b className="se-pp-count">{pool.length}</b>
                </span>
                {banned.length > 0 && (
                    <button type="button" className="se-pp-banned" data-tip={banned.map((s) => s.name).join(", ")} data-tip-sub={t("vermerke.poolLineTip")} onClick={showBanned}>
                        {t("vermerke.poolLine", { count: banned.length })}
                    </button>
                )}
                {pool.length > 0 && (
                    <div className="se-pp-tools">
                        {statuses.length > 0 && (
                            <div className="se-pp-seg" role="group" aria-label={t("setup.poolPanel.statusFilter")}>
                                <button type="button" className={`se-pp-segbtn${!status ? " is-on" : ""}`} aria-pressed={!status} onClick={() => setStatus(null)}>
                                    {t("setup.poolPanel.statusAll")} <small>{pool.length}</small>
                                </button>
                                {statuses.map((s) => (
                                    <button
                                        key={s} type="button" className={`se-pp-segbtn se-sigv-${s}${status === s ? " is-on" : ""}`} aria-pressed={status === s}
                                        onClick={() => setStatus((cur) => (cur === s ? null : s))}
                                    >
                                        {statusLabel(s)} <small>{statusCount(s)}</small>
                                    </button>
                                ))}
                            </div>
                        )}
                        {leadSwitch && (
                            <Switch
                                className="se-pp-lead" checked={leadOnly} onChange={setLeadOnly}
                                label={<>{t("setup.poolPanel.leadOnly")} <small>{leadCount}</small></>}
                                tipHead={t("setup.poolPanel.leadOnly")} tip={t("setup.poolPanel.leadOnlySub")}
                            />
                        )}
                        <label className="se-pp-search">
                            <SearchIcon />
                            <input type="search" value={query} placeholder={t("setup.poolPanel.search")} aria-label={t("setup.poolPanel.search")} onChange={(e) => setQuery(e.target.value)} />
                        </label>
                    </div>
                )}
                {/* laid over the search, so the head keeps its lines */}
                {canTake && (
                    <button type="button" className="se-ph se-ph-take se-pp-take" onClick={() => ui.onDrop({ pool: true })}>{t("setup.group.here")}</button>
                )}
                <button
                    type="button" className="se-pp-toggle" aria-expanded={!collapsed}
                    aria-label={collapsed ? t("setup.poolPanel.expand") : t("setup.poolPanel.collapse")}
                    data-tip={collapsed ? t("setup.poolPanel.expand") : t("setup.poolPanel.collapse")}
                    onClick={() => setCollapsed((c) => !c)}
                >
                    <ChevronDownIcon />
                </button>
            </header>
            <div className="se-pp-body" ref={body}>
                {pool.length > 0 && (
                    <div className="se-pp-tabs" role="group" aria-label={t("setup.poolPanel.tabs")}>
                        {columns.map((c) => (
                            <button key={c.role} type="button" className={`se-pp-tab${tab === c.role ? " is-on" : ""}`} aria-pressed={tab === c.role} onClick={() => setTab(c.role)}>
                                {t(`setup.poolPanel.sections.${c.role}`)} <small>{c.main}</small>
                            </button>
                        ))}
                    </div>
                )}
                {pool.length > 0 && !nothing && (
                    <div className="se-pp-cols">
                        {columns.map((c) => (
                            <div key={c.role} className={`se-pp-col${tab === c.role ? " se-tab" : ""}`} role="group" aria-label={t(`setup.poolPanel.sections.${c.role}`)}>
                                <div className="se-pp-col-head">
                                    <span>{t(`setup.poolPanel.sections.${c.role}`)}</span> <b>{c.main}</b>
                                    {c.alts > 0 && (
                                        <span className="se-pp-alts" data-tip={t("setup.poolPanel.altCount", { count: c.alts })} data-tip-sub={t("setup.poolPanel.altCountSub")}>
                                            {t("setup.poolPanel.altCount", { count: c.alts })}
                                        </span>
                                    )}
                                </div>
                                {!c.lines.length && <div className="se-pp-col-empty" aria-label={t("setup.poolPanel.emptyCol")}>–</div>}
                                {c.lines.map((l, i) => {
                                    // a word section where late / tentative / reserve, the used IDs, who cancelled and the shadowbans begin
                                    const starts = !!l.sec && (i === 0 || c.lines[i - 1].sec !== l.sec);
                                    return (
                                        <Fragment key={l.key}>
                                            {starts && <SectionHead section={l.sec} count={c.lines.filter((x) => x.sec === l.sec).length} />}
                                            <Slot p={l.p} ui={ui} inPool as={l.as} why={l.why} block={poolBlock(l.p, ui.vermerke)} label={spoken(l.label, l.why)} />
                                        </Fragment>
                                    );
                                })}
                            </div>
                        ))}
                    </div>
                )}
                {!pool.length && <p className="se-pp-empty">{t("setup.pool.empty")}</p>}
                {nothing && filtered && <p className="se-pp-empty">{t("setup.poolPanel.noMatch")}</p>}
                {absent > 0 && (
                    <p className="se-pp-absent">
                        <span>{t("setup.poolPanel.absent", { count: absent })}</span>
                        {absentList.length > 0 && (
                            <button type="button" className="se-pp-absent-btn" aria-expanded={showAbsent} onClick={() => setShowAbsent((s) => !s)}>
                                {showAbsent ? t("setup.poolPanel.hideAbsent") : t("setup.poolPanel.showAbsent")}
                            </button>
                        )}
                        {showAbsent && absentList.length > 0 && <span className="se-pp-absent-names">{absentList.join(", ")}</span>}
                    </p>
                )}
            </div>
        </section>
    );
}
