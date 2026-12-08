import { useEffect, type ReactNode } from "react";
import { type GearCheck, type GearCheckEnchant, type GearCheckGear, type PrepGroup } from "../../api";
import { Button, DataTable, IconButton, Segment, WowIcon, type Column } from "../../components/ui";
import { useToast } from "../../components/shell/Jobs";
import { ItemIcon } from "../../components/loot/LootBadges";
import { CopyIcon } from "../../components/ui/icons/icons";
import { useTableSort } from "../../lib/ui/tableSort";
import { itemQualityProps } from "../../lib/wow/itemQuality";
import { WowheadPathProvider, useWowheadPath } from "../../lib/settings/versionLinks";
import { wowheadItemUrl } from "../../lib/wow/wowheadItems";
import { queueWowheadRefresh } from "../../lib/wow/wowheadTooltips";
import {
    enchantTone, fittingSlots, gearSummary, kindRank, prepSummary, raidPrepText, slotLabel, slotRank,
    specLabel, splitAlternatives, textOf, todoSlots, wornLabel, enchantChoice, itemChoice, type Choice,
} from "../../lib/profile/gearCheckView";
import { useT } from "../../i18n";
import { isReady, type GearCheckState } from "./useGearCheck";
import { type Fold, FoldPart } from "./ProfileParts";

// "Gearcheck" and "Raidvorbereitung" on a character's tab of "Mein Profil" -
// what the armory says the character wears (which enchants could be better) and
// what to take to a raid, from GET /api/profile/gearcheck. Both parts read one
// answer: it is asked for the first time either part opens, once, and again only
// when the raider picks another spec. Calm on purpose: no counters, no bars - a
// table of what could be better, one line for what already fits.
// A cell stays one line: the best choice with its icon and name, the others only
// as icons (their name in the tooltip), the rest as "+n weitere" - as the bot's card.
// Items (consumables, worn gear) link to Forever's Wowhead section: hovering their
// icon or name shows Wowhead's item tooltip, as in the gear finder and loot views.

/**
 * The Wowhead page of an item in the version's section ("" without an id or without Wowhead links for the version).
 * Wowhead's widget (power.js) shows the full item tooltip on such a link; it scans the page once, so links that
 * render later (a fold opening, another spec) ask for a rescan.
 */
function useItemHref(itemId?: number): string {
    const path = useWowheadPath();
    const href = itemId ? wowheadItemUrl(itemId, [], path) : "";
    useEffect(() => { if (href) queueWowheadRefresh(); }, [href]);
    return href;
}

/** A link to the item's Wowhead page (its tooltip on hover), the children as they are without one. */
function ItemLink({ itemId, className, label, children }: { itemId?: number; className?: string; label?: string; children: ReactNode }) {
    const href = useItemHref(itemId);
    if (!href) return <>{children}</>;
    return <a className={className} href={href} target="_blank" rel="noreferrer" aria-label={label}>{children}</a>;
}

/**
 * A WoW icon; nothing at all when the table names no icon (never a "?"). An item's icon links to Wowhead, whose
 * tooltip shows the item; any other icon (an enchant) has its name as our tooltip when given.
 */
function GcIcon({ icon, tip, itemId }: { icon: string; tip?: string; itemId?: number }) {
    const href = useItemHref(itemId);
    if (!icon) return null;
    if (href) {
        return (
            <a className="pf-gc-icon" href={href} target="_blank" rel="noreferrer" aria-label={tip}>
                <WowIcon name={icon} size={18} alt={tip} />
            </a>
        );
    }
    if (!tip) return <WowIcon name={icon} size={18} className="pf-gc-icon" />;
    return (
        <span className="pf-gc-icon tipped" tabIndex={0} data-tip={tip} aria-label={tip}>
            <WowIcon name={icon} size={18} alt={tip} />
        </span>
    );
}

/** Choices as icons in one row (a choice without an icon by its name), the rest behind "+n weitere" with their names. */
function IconRow({ choices }: { choices: Choice[] }) {
    const t = useT();
    const { shown, rest } = splitAlternatives(choices);
    if (!shown.length) return null;
    return (
        <span className="pf-gc-icons">
            {shown.map((c, k) => (c.icon
                ? <GcIcon key={k} icon={c.icon} tip={c.name} itemId={c.itemId} />
                : <ItemLink key={k} itemId={c.itemId} className="pf-gc-link"><span className="pf-gc-plain">{c.name}</span></ItemLink>))}
            {rest.length > 0 && (
                <span className="pf-gc-more tipped" tabIndex={0} data-tip={rest.map((c) => c.name).join(" · ")}>
                    {t("profile.gearCheck.more", { count: rest.length })}
                </span>
            )}
        </span>
    );
}

/** The first choice with its icon and name, the next ones as an icon row; "–" when there is none. */
function Choices({ choices, strong = false }: { choices: Choice[]; strong?: boolean }) {
    const [first, ...others] = choices.filter((c) => c.name);
    if (!first) return <span className="pf-muted">–</span>;
    const Name = strong ? "b" : "span";
    return (
        <span className="pf-gc-choice">
            <GcIcon icon={first.icon} itemId={first.itemId} />
            <ItemLink itemId={first.itemId} className="pf-gc-link"><Name className="pf-gc-text">{first.name}</Name></ItemLink>
            <IconRow choices={others} />
        </span>
    );
}

/** The spec choice inside a part: only when the character has more than one. */
function SpecChoice({ check, spec, onSpec }: { check: GearCheck; spec: string; onSpec: (spec: string) => void }) {
    const t = useT();
    if (check.character.specs.length < 2) return null;
    return (
        <Segment
            size="sm" ariaLabel={t("profile.gearCheck.specAria")} value={spec} onChange={onSpec}
            options={check.character.specs.map((s) => ({ value: s.key, label: specLabel(check, s.key) }))}
        />
    );
}

/** Loading, failed (with "load again") or the part's body. */
function Body({ state, children }: { state: GearCheckState; children: (check: GearCheck) => ReactNode }) {
    const t = useT();
    const { check } = state;
    if (check === null || check === "loading") return <p className="pf-muted">{t("profile.fold.loading")}</p>;
    if (check === "failed") {
        return (
            <div className="pf-gc-state">
                <p className="pf-muted">{t("profile.fold.loadError")}</p>
                <Button variant="ghost" size="sm" onClick={state.retry}>{t("profile.gearCheck.retry")}</Button>
            </div>
        );
    }
    // items link into the version's Wowhead section; an answer without one (another version) links nothing
    return <WowheadPathProvider path={check.wowheadPath ?? ""}>{children(check)}</WowheadPathProvider>;
}

/** The fold's line before and while loading, else the answer's own. */
function summaryOf(state: GearCheckState, idle: string, done: (check: GearCheck) => string, t: ReturnType<typeof useT>): string {
    const { check } = state;
    if (check === null) return idle;
    if (check === "loading") return t("profile.fold.loading");
    if (check === "failed") return t("profile.fold.loadError");
    return done(check);
}

/** "Maßstab: method.gg · Stand 2026-11" in small print. */
function SourceLine({ check }: { check: GearCheck }) {
    const t = useT();
    const { guides, asOf } = check.source;
    if (!guides) return null;
    return <p className="pf-gc-source">{t("profile.gearCheck.source", { guides, asOf })}</p>;
}

type GearSort = "slot" | "item" | "enchant";
const TONE_RANK = { bad: 0, warn: 1, good: 2 } as const;

/** The armory's answer in words, with "load again" where trying again can help. */
function SheetState({ check, onRetry }: { check: GearCheck; onRetry: () => void }) {
    const t = useT();
    const state = check.sheet?.state || "not_configured";
    return (
        <div className="pf-gc-state">
            <p className="pf-muted">{t(`profile.gearCheck.sheet.${state === "found" ? "not_configured" : state}`)}</p>
            <p className="pf-muted">{t("profile.gearCheck.prepAnyway")}</p>
            {state === "unavailable" && <Button variant="ghost" size="sm" onClick={onRetry}>{t("profile.gearCheck.retry")}</Button>}
        </div>
    );
}

function GearTable({ check, items }: { check: GearCheck; items: GearCheckEnchant[] }) {
    const t = useT();
    const sort = useTableSort<GearSort>("profile-gearcheck-sort", { slot: "asc", item: "asc", enchant: "asc" }, "slot");
    const gearOf = (slot: string): GearCheckGear | undefined => check.gear.find((g) => g.slot === slot);
    const columns: Column<GearCheckEnchant, GearSort>[] = [
        { id: "slot", label: t("profile.gearCheck.col.slot"), sortKey: "slot", className: "pf-gc-slot", cell: (i) => slotLabel(i.slot) },
        {
            id: "item", label: t("profile.gearCheck.col.item"), sortKey: "item",
            cell: (i) => {
                const g = gearOf(i.slot);
                if (!g) return <span className="pf-muted">–</span>;
                return (
                    <span className="pf-gc-item">
                        <ItemIcon url={g.item.icon} quality={g.item.quality} />
                        <ItemLink itemId={g.item.id} className="pf-gc-link">
                            <span {...itemQualityProps(g.item.quality, "pf-gc-name")}>{g.item.name}</span>
                        </ItemLink>
                    </span>
                );
            },
        },
        {
            id: "enchant", label: t("profile.gearCheck.col.enchant"), sortKey: "enchant",
            cell: (i) => {
                const worn = wornLabel(i);
                const tone = enchantTone(i);
                const text = i.status === "missing" ? t("profile.gearCheck.missing") : worn || t("profile.gearCheck.missing");
                const label = i.extra
                    ? <span className={`pf-gc-${tone} tipped`} tabIndex={0} data-tip={t("profile.gearCheck.extraTip")} data-tip-sub={t("profile.gearCheck.extraSub")}>{text}</span>
                    : <span className={`pf-gc-${tone}`}>{text}</span>;
                const icon = i.status !== "missing" && i.worn ? i.worn.icon || "" : "";
                return icon ? <span className="pf-gc-choice"><GcIcon icon={icon} />{label}</span> : label;
            },
        },
        {
            id: "better", label: t("profile.gearCheck.col.better"),
            cell: (i) => <span className="pf-gc-better"><Choices choices={i.better.map(enchantChoice)} /></span>,
        },
    ];
    const sortValue = (i: GearCheckEnchant, key: GearSort) => (
        key === "slot" ? slotRank(i.slot)
            : key === "item" ? (gearOf(i.slot)?.item.name || "").toLowerCase()
                : TONE_RANK[enchantTone(i)] * 100 + slotRank(i.slot)
    );
    return <DataTable rows={items} columns={columns} rowKey={(i) => i.slot} sort={sort} sortValue={sortValue} wrapClassName="pf-gc-wrap" />;
}

/** "Gearcheck": the slots whose enchant could be better as a table, the fitting ones in one line. */
export function GearCheckPart({ state, fold, onFold }: { state: GearCheckState; fold: Fold[]; onFold: (id: Fold) => void }) {
    const t = useT();
    const summary = summaryOf(state, t("profile.gearCheck.gearIdle"), gearSummary, t);
    return (
        <FoldPart id="gearcheck" open={fold} onToggle={onFold} title={t("profile.fold.gearcheck")} summary={summary}>
            <Body state={state}>
                {(check) => {
                    if (!check.supported) return <p className="pf-muted">{t("profile.gearCheck.unsupported")}</p>;
                    const head = <SpecChoice check={check} spec={state.spec} onSpec={state.setSpec} />;
                    if (!check.spec) return <p className="pf-muted">{t("profile.gearCheck.noSpec")}</p>;
                    if (check.sheet?.state !== "found") return <>{head}<SheetState check={check} onRetry={state.retry} /></>;
                    const items = check.enchants?.items || [];
                    const todo = todoSlots(items);
                    const fitting = fittingSlots(items);
                    const itemLevel = check.sheet.summary?.itemLevel ?? null;
                    return (
                        <div className="pf-gc">
                            {head}
                            {!check.enchants
                                ? <p className="pf-muted">{t("profile.gearCheck.noEnchants", { spec: specLabel(check) })}</p>
                                : todo.length === 0
                                    ? <p className="pf-gc-allfit">{t("profile.gearCheck.allFit")}</p>
                                    : <GearTable check={check} items={todo} />}
                            {todo.length > 0 && fitting.length > 0 && (
                                <p className="pf-muted">
                                    {t("profile.gearCheck.fitting", { count: fitting.length, slots: fitting.map((i) => slotLabel(i.slot)).join(", ") })}
                                </p>
                            )}
                            {itemLevel !== null && <p className="pf-muted">{t("profile.gearCheck.itemLevel", { level: itemLevel })}</p>}
                            <SourceLine check={check} />
                        </div>
                    );
                }}
            </Body>
        </FoldPart>
    );
}

type PrepSort = "kind" | "best";

/**
 * "Auch gut": the other best ones and the good ones as up to three icons with their names in the tooltip, the rest
 * behind "+n weitere" - "Beste Wahl" names only the first, so a row stays one line (as the bot and the copy text).
 */
function Alternatives({ group }: { group: PrepGroup }) {
    const choices = [...group.best.slice(1), ...group.ok].map(itemChoice).filter((c) => c.name);
    if (!choices.length) return <span className="pf-muted">–</span>;
    return <span className="pf-gc-alts"><IconRow choices={choices} /></span>;
}

function PrepTable({ groups }: { groups: PrepGroup[] }) {
    const t = useT();
    const sort = useTableSort<PrepSort>("profile-raidprep-sort", { kind: "asc", best: "asc" }, "kind");
    const columns: Column<PrepGroup, PrepSort>[] = [
        {
            id: "kind", label: t("profile.gearCheck.col.kind"), sortKey: "kind", className: "pf-gc-slot",
            cell: (g) => (g.hint
                ? <span className="tipped" tabIndex={0} data-tip={textOf(g.hint)}>{t(`profile.gearCheck.kind.${g.kind}`)}</span>
                : t(`profile.gearCheck.kind.${g.kind}`)),
        },
        { id: "best", label: t("profile.gearCheck.col.best"), sortKey: "best", cell: (g) => <span className="pf-gc-best"><Choices choices={g.best.slice(0, 1).map(itemChoice)} strong /></span> },
        { id: "ok", label: t("profile.gearCheck.col.alsoGood"), cell: (g) => <Alternatives group={g} /> },
    ];
    const sortValue = (g: PrepGroup, key: PrepSort) => (key === "kind" ? kindRank(g.kind) : (textOf(g.best[0]) || "").toLowerCase());
    return <DataTable rows={groups} columns={columns} rowKey={(g) => g.kind} sort={sort} sortValue={sortValue} wrapClassName="pf-gc-wrap" />;
}

/** The copy button in the head: the list as the bot's Discord text. */
function CopyPrep({ state }: { state: GearCheckState }) {
    const t = useT();
    const toast = useToast();
    const text = state.check && isReady(state.check) ? raidPrepText(state.check) : "";
    if (!text) return null;
    const copy = () => {
        const done = navigator.clipboard?.writeText(text);
        if (!done) { toast(t("profile.gearCheck.copyFailed"), "err"); return; }
        done.then(() => toast(t("profile.gearCheck.copied"), "ok"), () => toast(t("profile.gearCheck.copyFailed"), "err"));
    };
    return <IconButton icon={<CopyIcon />} tone="ghost" size="sm" tip={t("profile.gearCheck.copyTip")} tipSub={t("profile.gearCheck.copyTipSub")} onClick={copy} />;
}

/** "Raidvorbereitung": flask, food, elixirs, weapon, potions as a table; what the next raid wants on top below it. */
export function RaidPrepPart({ state, fold, onFold }: { state: GearCheckState; fold: Fold[]; onFold: (id: Fold) => void }) {
    const t = useT();
    const summary = summaryOf(state, t("profile.gearCheck.prepIdle"), prepSummary, t);
    return (
        <FoldPart id="raidPrep" open={fold} onToggle={onFold} title={t("profile.fold.raidPrep")} summary={summary} badge={<CopyPrep state={state} />}>
            <Body state={state}>
                {(check) => {
                    const prep = check.prep;
                    if (!check.supported || !prep) return <p className="pf-muted">{t("profile.gearCheck.unsupported")}</p>;
                    const raid = prep.raid && prep.raid.items.length ? prep.raid : null;
                    const groups = [...prep.groups].sort((a, b) => kindRank(a.kind) - kindRank(b.kind));
                    return (
                        <div className="pf-gc">
                            <SpecChoice check={check} spec={state.spec} onSpec={state.setSpec} />
                            {!prep.hasSpecList
                                ? <p className="pf-muted">{t("profile.gearCheck.copy.noList", { spec: specLabel(check) })}</p>
                                : (
                                    <>
                                        {!check.nextRaid && <p className="pf-muted">{t("profile.gearCheck.general", { spec: specLabel(check) })}</p>}
                                        <PrepTable groups={groups} />
                                    </>
                                )}
                            {raid && (
                                <div className="pf-gc-raid">
                                    <span className="kicker">{t("profile.gearCheck.forRaid", { raid: textOf(raid.name) })}</span>
                                    <ul className="pf-gc-list">
                                        {raid.items.map((i) => (
                                            <li key={i.id}>
                                                <span className="pf-gc-choice">
                                                    <GcIcon icon={i.icon || ""} itemId={i.id} />
                                                    <ItemLink itemId={i.id} className="pf-gc-link"><b>{textOf(i)}</b></ItemLink>
                                                </span>
                                                {textOf(i.why) && <span className="pf-muted">{textOf(i.why)}</span>}
                                            </li>
                                        ))}
                                    </ul>
                                    {raid.note && <p className="pf-muted">{textOf(raid.note)}</p>}
                                </div>
                            )}
                            {!check.nextRaid && <p className="pf-muted">{t("profile.gearCheck.noRaidHint")}</p>}
                            <SourceLine check={check} />
                        </div>
                    );
                }}
            </Body>
        </FoldPart>
    );
}
