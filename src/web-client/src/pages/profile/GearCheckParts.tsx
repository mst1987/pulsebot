import { useState, type ReactNode } from "react";
import { getGearCheck, type GearCheck, type GearCheckEnchant, type GearCheckGear, type PrepGroup } from "../../api";
import { Button, DataTable, IconButton, Segment, type Column } from "../../components/ui";
import { useToast } from "../../components/shell/Jobs";
import { ItemIcon } from "../../components/loot/LootBadges";
import { CopyIcon } from "../../components/ui/icons/icons";
import { useApi } from "../../hooks/useApi";
import { useTableSort } from "../../lib/ui/tableSort";
import { itemQualityProps } from "../../lib/wow/itemQuality";
import {
    enchantTone, fittingSlots, gearSummary, kindRank, prepSummary, raidPrepText, slotLabel, slotRank,
    specLabel, splitAlternatives, textOf, todoSlots, wornLabel, enchantLabel,
} from "../../lib/profile/gearCheckView";
import { useT } from "../../i18n";
import type { Loaded } from "./CharacterTab";
import { type Fold, FoldPart } from "./ProfileParts";

// "Gearcheck" and "Raidvorbereitung" on a character's tab of "Mein Profil" -
// what the armory says the character wears (which enchants could be better) and
// what to take to a raid, from GET /api/profile/gearcheck. Both parts read one
// answer: it is asked for the first time either part opens, once, and again only
// when the raider picks another spec. Calm on purpose: no counters, no bars - a
// table of what could be better, one line for what already fits.

const isReady = <T,>(v: Loaded<T>): v is T => v !== "loading" && v !== "failed";

export type GearCheckState = {
    /** null until a part was opened once for this character. */
    check: Loaded<GearCheck> | null;
    /** The spec the answer is for (the raider's pick, else the server's choice). */
    spec: string;
    setSpec: (spec: string) => void;
    retry: () => void;
};

/**
 * The gear check of one own character, shared by both parts. `wanted` = one of
 * them is open; once it was, the answer stays (closing a part sends nothing).
 */
export function useGearCheck(charKey: string, wanted: boolean): GearCheckState {
    const [askedFor, setAskedFor] = useState("");
    const [chosen, setChosen] = useState({ key: "", spec: "" });
    // derived state: the first open of a part asks, for this character only
    if (wanted && charKey && askedFor !== charKey) setAskedFor(charKey);
    const enabled = !!charKey && askedFor === charKey;
    const spec = chosen.key === charKey ? chosen.spec : "";
    const id = `${charKey}|${spec}`;
    const res = useApi(() => getGearCheck(charKey, spec).then((check) => ({ id, check })), [charKey, spec], { enabled });

    let check: Loaded<GearCheck> | null = null;
    if (enabled) {
        if (res.loading) check = "loading";
        else if (res.error) check = "failed";
        else check = res.data && res.data.id === id ? res.data.check : "loading";
    }
    return {
        check,
        spec: spec || (check && isReady(check) ? check.spec : ""),
        setSpec: (next) => setChosen({ key: charKey, spec: next }),
        retry: () => { void res.reload(); },
    };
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
    return <>{children(check)}</>;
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
                        <span {...itemQualityProps(g.item.quality, "pf-gc-name")}>{g.item.name}</span>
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
                return i.extra
                    ? <span className={`pf-gc-${tone} tipped`} tabIndex={0} data-tip={t("profile.gearCheck.extraTip")} data-tip-sub={t("profile.gearCheck.extraSub")}>{text}</span>
                    : <span className={`pf-gc-${tone}`}>{text}</span>;
            },
        },
        {
            id: "better", label: t("profile.gearCheck.col.better"),
            cell: (i) => <span className="pf-gc-better">{i.better.map(enchantLabel).join(` ${t("profile.gearCheck.or")} `) || "–"}</span>,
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

/** "Auch gut": up to three names, the rest behind "+n weitere" with them in the tooltip. */
function Alternatives({ group }: { group: PrepGroup }) {
    const t = useT();
    const { shown, rest } = splitAlternatives(group.ok);
    if (!shown.length) return <span className="pf-muted">–</span>;
    return (
        <span className="pf-gc-alts">
            {shown.map(textOf).join(" · ")}
            {rest.length > 0 && (
                <span className="pf-gc-more tipped" tabIndex={0} data-tip={rest.map(textOf).join(" · ")}>
                    {t("profile.gearCheck.more", { count: rest.length })}
                </span>
            )}
        </span>
    );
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
        { id: "best", label: t("profile.gearCheck.col.best"), sortKey: "best", cell: (g) => <b className="pf-gc-best">{g.best.map(textOf).join(` ${t("profile.gearCheck.or")} `) || "–"}</b> },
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
                                                <b>{textOf(i)}</b>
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
