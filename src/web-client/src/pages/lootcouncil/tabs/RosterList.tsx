// "Wer ist dran?" — one compact line per raider. Everything that used to sit in
// the raider's block at once (the gear band with sixteen icons, the source
// pill, the log panel, the export) lives in the raider's details now; the line
// keeps what a council compares down the list: need, wait, loot, BiS, DPS, and
// a few marks for what makes a raider's numbers special. What an icon already
// says is not written beside it (the spec, the loot), and a column nobody in the
// list has a value for is left out (BiS without lists, DPS without a sim).
import type { CSSProperties, MouseEvent } from "react";
import type { CouncilRaider, SimResult } from "../../../api";
import { Badge, Bar, IconButton } from "../../../components/ui";
import { ChevronRightIcon } from "../../../components/ui/icons/icons";
import { SortLabel, ariaSort } from "../../../components/ui/table/SortTh";
import { tParts, useT } from "../../../i18n";
import { fmtMs } from "../../../lib/format";
import type { TableSort } from "../../../lib/ui/tableSort";
import { gearCounts, otherSetLabel, raiderHref, waitedTip, type RosterSortKey } from "../model/council";
import { LootCount, RaiderIdent } from "../ItemBits";
import { NeedBar } from "../NeedBar";
import { needSubject } from "../model/needWeights";

/** A sortable column head of the list, with its meaning in the tooltip. */
function Head({ sortKey, label, tipSub, sort }: {
    sortKey: RosterSortKey;
    label: string;
    tipSub: string;
    sort: TableSort<RosterSortKey>;
}) {
    return (
        <span role="columnheader" aria-sort={ariaSort(sortKey, sort.sort, sort.dir)}>
            <SortLabel sortKey={sortKey} label={label} tip={label} tipSub={tipSub} sort={sort.sort} dir={sort.dir} onSort={sort.onSort} />
        </span>
    );
}

/**
 * The roster status as information (#667): Probe or Ersatz as a badge. Stamm is
 * the normal case and gets none; without a roster there is no status at all.
 */
export function StatusBadge({ status }: { status?: CouncilRaider["status"] }) {
    const t = useT();
    if (status !== "trial" && status !== "bench") return null;
    return (
        <Badge tone={status === "trial" ? "accent" : undefined} tip={t(`roster.status.${status}`)} tipSub={t(`lootcouncil.status.${status}TipSub`)}>
            {t(`roster.status.${status}`)}
        </Badge>
    );
}

/**
 * The badges that make a raider's numbers special — where the gear comes from
 * when it is not the evaluation, what is wrong with it, whose list they are
 * measured against. At most a handful; the details say the rest.
 */
export function RaiderHints({ raider }: { raider: CouncilRaider }) {
    const t = useT();
    const g = raider.gear;
    const out: JSX.Element[] = [];
    if (raider.status === "trial" || raider.status === "bench") out.push(<StatusBadge key="status" status={raider.status} />);
    if (!g) {
        out.push(<Badge key="nogear" tip={t("lootcouncil.candidates.noGearTip")} tipSub={t("lootcouncil.list.noGearTipSub")}>{t("lootcouncil.candidates.noGear")}</Badge>);
    } else {
        if (g.source === "armory") {
            out.push(<Badge key="src" tone="accent" icon="armory" tip={t("lootcouncil.list.armoryTip")} tipSub={t("lootcouncil.list.armoryTipSub", { date: fmtMs(g.armoryAt, true) })}><span className="sr-only">Armory</span></Badge>);
        } else if (g.source === "wcl") {
            out.push(<Badge key="src" tone="accent" icon="warcraftLogs" tip={t("lootcouncil.list.logTip")} tipSub={t("lootcouncil.list.logTipSub", { title: t("common.quoted", { text: g.reportTitle }), date: fmtMs(g.wclAt, true) })}><span className="sr-only">Log</span></Badge>);
        }
        if (g.pvpGear) {
            out.push(<Badge key="pvp" tone="bad" tip={t("lootcouncil.gear.pvpGear")} tipSub={t("lootcouncil.list.pvpTipSub")}>{t("lootcouncil.gear.pvpGear")}</Badge>);
        }
        if (g.roleMismatch) {
            const label = otherSetLabel(g.setRole);
            out.push(<Badge key="role" tone="bad" icon="spell_nature_magicimmunity" tip={label} tipSub={t("lootcouncil.list.roleTipSub", { title: t("common.quoted", { text: g.reportTitle }) })}>{label}</Badge>);
        }
        const { noench } = gearCounts(g.items);
        if (noench) {
            out.push(<Badge key="noench" tone="mid" icon="trade_engraving" tip={t("lootcouncil.gear.noEnchTip")} tipSub={t("lootcouncil.list.noEnchTipSub", { count: noench })}>{noench}<span className="sr-only"> {t("lootcouncil.gear.noEnchTip")}</span></Badge>);
        }
        if (g.situational) {
            out.push(<Badge key="sit" tone="mid" tip={t("lootcouncil.list.sitTip")} tipSub={t("lootcouncil.list.sitTipSub", { count: g.situational })}>{tParts("lootcouncil.gear.situationalCount", { count: g.situational })}</Badge>);
        }
    }
    if (raider.bis.borrowedFrom) {
        out.push(<Badge key="list" tip={t("lootcouncil.list.borrowedTip")} tipSub={t("lootcouncil.list.borrowedTipSub", { spec: raider.specLabel, from: raider.bis.borrowedFrom })}>{tParts("lootcouncil.list.borrowed", { from: raider.bis.borrowedFrom })}</Badge>);
    }
    return <span className="lc-hints">{out}</span>;
}

/** The DPS a raider's current gear is worth, once simulated — never a placeholder number. */
function DpsCell({ raider, sim }: { raider: CouncilRaider; sim: SimResult | null }) {
    const t = useT();
    const entry = sim && sim[raider.key];
    if (!raider.simSupported) return <span className="lc-muted" data-tip={t("lootcouncil.sim.noSim")} data-tip-sub={t("lootcouncil.list.dpsNoSimTipSub")}>—</span>;
    if (!raider.gear) return <span className="lc-muted" data-tip={t("lootcouncil.candidates.noGearTip")} data-tip-sub={t("lootcouncil.list.dpsNoGearTipSub")}>—</span>;
    if (!entry) return <span className="lc-muted" data-tip={t("lootcouncil.list.dpsNotSimTip")} data-tip-sub={t("lootcouncil.list.dpsNotSimTipSub")}>—</span>;
    if (entry.baseline === null) return <span className="lc-muted" data-tip={t("lootcouncil.sim.failedTip")} data-tip-sub={entry.error || ""}>{t("common.error")}</span>;
    return <span className="lc-num">{Math.round(entry.baseline)}</span>;
}

/** The BiS share as a bar, with the notes about the list in the tooltip. */
export function BisBar({ raider }: { raider: CouncilRaider }) {
    const t = useT();
    if (!raider.bis.total) {
        return <span className="lc-muted" data-tip={t("lootcouncil.list.noBisTip")} data-tip-sub={t("lootcouncil.dialog.noBisList")}>{t("lootcouncil.word.noList")}</span>;
    }
    const notes = [
        raider.bis.source === "wowhead" ? t("lootcouncil.dialog.wowheadNote") : raider.bis.source === "manual" ? t("lootcouncil.dialog.manualNote") : "",
        raider.bis.borrowedFrom ? t("lootcouncil.list.bisBorrowed", { from: raider.bis.borrowedFrom }) : "",
        !raider.bis.exact && raider.bis.tier ? t("lootcouncil.list.bisOlder", { tier: raider.bis.tier.toUpperCase() }) : "",
    ].filter(Boolean);
    return (
        <span className="lc-bisbar" data-tip={t("lootcouncil.list.bisTip", { owned: raider.bis.owned, total: raider.bis.total })} data-tip-sub={notes.join(" ") || t("lootcouncil.list.bisTipSub")}>
            <Bar value={raider.bis.owned} max={raider.bis.total} label={t("lootcouncil.list.bisBar", { owned: raider.bis.owned, total: raider.bis.total })} />
        </span>
    );
}

/** The list's columns; BiS only while somebody has a list, DPS once somebody was simulated. */
function listColumns(hasBis: boolean, hasDps: boolean): string {
    return [
        "28px", "minmax(170px, 1.2fr)", "140px", "112px", "minmax(150px, 1fr)",
        ...(hasBis ? ["136px"] : []), ...(hasDps ? ["64px"] : []), "minmax(110px, .8fr)", "auto",
    ].join(" ");
}

export default function RosterList({ rows, sim, sort, openKey, onOpen }: {
    /** The roster in display order; the rank is the position. */
    rows: CouncilRaider[];
    sim: SimResult | null;
    sort: TableSort<RosterSortKey>;
    /** The raider whose details are open, highlighted in the list. */
    openKey: string;
    onOpen: (character: string) => void;
}) {
    const t = useT();
    const hasBis = rows.some((r) => r.bis.total > 0);
    const hasDps = !!sim && rows.some((r) => sim[r.key]);
    // The whole row opens the details; its links and the button keep their own click.
    const openRow = (e: MouseEvent, character: string) => {
        if (!(e.target as HTMLElement).closest("a, button")) onOpen(character);
    };
    return (
        <div className="lc-list" role="table" aria-label={t("lootcouncil.word.raider")} style={{ "--lc-cols": listColumns(hasBis, hasDps) } as CSSProperties}>
            <div className="lc-lrow lc-lhead" role="row">
                <span role="columnheader">#</span>
                <Head sortKey="character" label={t("lootcouncil.word.raider")} tipSub={t("lootcouncil.list.characterTipSub")} sort={sort} />
                <Head sortKey="need" label={t("lootcouncil.word.need")} tipSub={t("lootcouncil.list.needTipSub")} sort={sort} />
                <Head sortKey="last" label={t("lootcouncil.list.lastItem")} tipSub={t("lootcouncil.list.lastTipSub")} sort={sort} />
                <Head sortKey="loot" label={t("lootcouncil.word.items")} tipSub={t("lootcouncil.list.lootTipSub")} sort={sort} />
                {hasBis ? <Head sortKey="bis" label="BiS" tipSub={t("lootcouncil.list.bisTipSub")} sort={sort} /> : null}
                {hasDps ? <Head sortKey="dps" label="DPS" tipSub={t("lootcouncil.list.dpsTipSub")} sort={sort} /> : null}
                <span role="columnheader">{t("lootcouncil.list.hints")}</span>
                <span role="columnheader" aria-label={t("lootcouncil.list.action")} />
            </div>
            {rows.map((r, i) => (
                <div key={r.key} className={`lc-lrow lc-lrow-click${r.key === openKey ? " open" : ""}`} role="row" onClick={(e) => openRow(e, r.character)}>
                    <span className={`lc-rank${i === 0 ? " top" : ""}`}>{i + 1}</span>
                    <RaiderIdent
                        name={r.character}
                        classColor={r.classColor}
                        specIconUrl={r.specIconUrl}
                        className={r.className}
                        tip={r.specLabel}
                        tipSub={r.specAssumed ? t("lootcouncil.list.specAssumedSub") : undefined}
                        size={30}
                        to={raiderHref(r.character)}
                    />
                    <NeedBar subject={needSubject(r)} width={132} />
                    <span
                        className={r.lastAwardAt ? "lc-ago" : "lc-ago lc-muted"}
                        data-tip={r.lastAwardAt ? t("lootcouncil.waited.lastAward", { date: fmtMs(r.lastAwardAt, false) }) : waitedTip(null)}
                    >
                        {r.lastAwardAt ? t("lootcouncil.list.ago", { count: r.daysSinceLoot ?? 0 }) : t("lootcouncil.word.never")}
                    </span>
                    <LootCount items={r.items} total={r.lootCount} other={r.otherCount} points={r.lootPoints} />
                    {hasBis ? <BisBar raider={r} /> : null}
                    {hasDps ? <DpsCell raider={r} sim={sim} /> : null}
                    <RaiderHints raider={r} />
                    <span className="lc-lrow-act">
                        <IconButton
                            icon={<ChevronRightIcon />} size="sm" tip={t("lootcouncil.list.details")}
                            aria-label={t("lootcouncil.list.detailsAria", { character: r.character })}
                            onClick={() => onOpen(r.character)}
                        />
                    </span>
                </div>
            ))}
        </div>
    );
}
