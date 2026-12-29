// The loot council's building blocks that both routes draw (the page,
// LootCouncilPage.tsx, and the drop check, DropCheckPage.tsx), so a raider looks
// the same wherever the council meets them: here a raider's identity, an item
// line and the loot count; the need bar (NeedBar.tsx), a worn item with its
// marks (GearBadges.tsx) and the candidate table of a drop (CandidateTable.tsx)
// sit next to it.
import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router-dom";
import type { BisSpec, CouncilLootItem } from "../../api";
import { Badge, Expand, RichTip, WowIcon } from "../../components/ui";
import { classColorProps } from "../../components/character/ClassSpec";
import { ItemIcon } from "../../components/loot/LootBadges";
import { tParts, useT } from "../../i18n";
import { fmtMs } from "../../lib/format";
import { reasonColor } from "../../lib/loot/reasonTone";
import { itemQualityProps } from "../../lib/wow/itemQuality";
import { instanceName, specClassLabel } from "../../lib/wow/wowNames";
import { WOWHEAD } from "./model/council";
import { fmtPoints, lootLabel } from "./model/needWeights";
import { useWowheadPath } from "../../lib/settings/versionLinks";

/**
 * A raider as spec icon on a tile in their class colour, name and spec — the
 * same identity in the list, the dialog and the drop check. With `to` the name
 * is a link (into the raider's details).
 */
export function RaiderIdent({ name, classColor, specIconUrl, className, sub, tip, tipSub, size = 34, to, big = false }: {
    name: string;
    classColor: string;
    specIconUrl?: string;
    /** The WoW class ("Warlock"), for the class icon when no spec icon is known. */
    className?: string;
    sub?: ReactNode;
    /** The spec in words, for a dense row where the icon stands alone. */
    tip?: string;
    tipSub?: string;
    size?: number;
    to?: string;
    big?: boolean;
}) {
    const colored = classColorProps(classColor);
    const nameNode = to
        ? <Link to={to} className={`lc-id-name ${colored.className || ""}`} style={colored.style}>{name}</Link>
        : <span className={`lc-id-name ${colored.className || ""}`} style={colored.style}>{name}</span>;
    return (
        <span className={`lc-id${big ? " big" : ""}`} data-tip={tip} data-tip-sub={tip ? tipSub : undefined}>
            <span className="lc-id-tile" style={{ "--cc": classColor || "var(--muted)", "--lc-tile": `${size}px`, "--lc-tile-img": `${Math.round(size * 0.7)}px` } as CSSProperties}>
                {specIconUrl
                    ? <img className="lc-id-spec" src={specIconUrl} alt="" loading="lazy" />
                    : className ? <WowIcon name={`classicon_${className.toLowerCase().replace(/\s+/g, "")}`} size={Math.round(size * 0.7)} /> : null}
            </span>
            <span className="lc-id-text">
                {nameNode}
                {sub ? <span className="lc-id-sub">{sub}</span> : null}
            </span>
        </span>
    );
}

/**
 * Which raid a drop comes from, as a badge in that raid's own colour — the same
 * hue (`lc-h-<id>` in index.css) the content filter's buttons carry, so a raid
 * has one colour whether you switch it on or read it off a row.
 */
export function ContentBadge({ contentId, tier, label }: { contentId: string; tier?: string; label?: string }) {
    if (!contentId) return null;
    return (
        <span
            className={`lc-cbadge lc-h-${contentId}`}
            data-tip={[label || contentId.toUpperCase(), tier ? tier.toUpperCase() : ""].filter(Boolean).join(" · ")}
        >
            {contentId.replace(/^forever-/, "").toUpperCase()}
        </span>
    );
}

/** An item as icon + quality-coloured name, linked to Wowhead. */
export function ItemLink({ id, name, iconUrl, quality }: { id: number; name: string; iconUrl?: string; quality?: number | null }) {
    const href = WOWHEAD(id, useWowheadPath());
    const inner = (
        <>
            {iconUrl ? <img src={iconUrl} alt="" loading="lazy" /> : null}
            <span {...itemQualityProps(quality ?? null)}>{name || `Item ${id}`}</span>
        </>
    );
    // No Wowhead path for the council's version (#542): the item stays, the link goes.
    return href ? <a className="lc-item" href={href} target="_blank" rel="noreferrer">{inner}</a> : <span className="lc-item">{inner}</span>;
}

/**
 * An item as the head of a card: big icon in its quality colour, the name
 * linked to Wowhead, and under the name where it comes from.
 */
export function ItemHead({ id, name, iconUrl, quality, meta }: {
    id: number;
    name: string;
    iconUrl?: string;
    quality?: number | null;
    meta: ReactNode;
}) {
    const href = WOWHEAD(id, useWowheadPath());
    return (
        <span className="lc-itemhead">
            {iconUrl
                ? <img src={iconUrl} alt="" loading="lazy" {...itemQualityProps(quality ?? null, "lc-itemhead-icon")} />
                : <span className="lc-itemhead-icon lc-worn-blank" />}
            <span className="lc-itemhead-text">
                {href ? (
                    <a href={href} target="_blank" rel="noreferrer" {...itemQualityProps(quality ?? null, "lc-itemhead-name")}>
                        {name || `Item ${id}`}
                    </a>
                ) : <span {...itemQualityProps(quality ?? null, "lc-itemhead-name")}>{name || `Item ${id}`}</span>}
                <span className="lc-gap-meta">{meta}</span>
            </span>
        </span>
    );
}

/**
 * For which specs an item is BiS — the question "BiS" alone never answers.
 * One badge per list; a spec that borrows another's list (Fire/Frost from
 * Arcane) is folded into it as "+2" and named in the tooltip, otherwise a
 * contested item would show nine badges carrying five claims.
 */
export function BisSpecs({ specs }: { specs: BisSpec[] }) {
    const t = useT();
    if (!specs.length) return null;
    return (
        <span className="lc-bisspecs">
            {specs.map((s) => {
                const colored = classColorProps(s.classColor);
                return (
                    <Badge
                        key={s.specKey}
                        icon={s.iconUrl ? <img className="wi" src={s.iconUrl} alt="" loading="lazy" /> : undefined}
                        tip={t("lootcouncil.items.bisForTip", { spec: specClassLabel(s.specKey, s.label) })}
                        tipSub={s.alsoFor.length
                            ? t("lootcouncil.items.alsoFor", { specs: s.alsoFor.join(` ${t("lootcouncil.word.and")} `) })
                            : undefined}
                    >
                        <span className={colored.className} style={colored.style}>{specClassLabel(s.specKey, s.label)}</span>
                        {s.alsoFor.length ? <span className="lc-muted">+{s.alsoFor.length}</span> : null}
                    </Badge>
                );
            })}
        </span>
    );
}

// How many awards the loot tooltip shows. A peek, not the full history — the
// raider's details carry the complete list.
const TIP_ITEMS = 6;
// How many of them stand in the row as icons; the rest is "+n".
const ROW_ITEMS = 4;

/**
 * What one award counts as (#668): its loot points, with the class in the
 * tooltip ("Trinket — zählt doppelt"). Calm unless it differs from 1.
 */
export function WeightChip({ item }: { item: CouncilLootItem }) {
    const t = useT();
    if (item.weight === undefined) return <span />;
    const cls = item.weightClass || "normal";
    const tone = item.weight > 1 ? "accent" : item.weight < 1 ? "mid" : undefined;
    return (
        <Badge size="sm" tone={tone} tip={t(`lootcouncil.weights.class.${cls}`)} tipSub={t("lootcouncil.weights.chipTip", { points: fmtPoints(item.weight) })}>
            {t("lootcouncil.weights.chip", { points: fmtPoints(item.weight) })}
        </Badge>
    );
}

/** The raid's name without its version: a council only ever holds the loot of one. */
function raidName(contentId: string): string {
    return contentId ? instanceName(contentId).replace(/ \(Forever\)$/, "") : "";
}

/**
 * One award in the loot tooltip: the item's name over the whole width, under it
 * the reason in its colour and the raid; the date on the right, and below it the
 * points — only when the piece counts other than 1, the sum is in the head.
 */
function LootTipRow({ item }: { item: CouncilLootItem }) {
    const t = useT();
    const raid = raidName(item.contentId);
    return (
        <span className="lc-loot-row">
            <ItemIcon url={item.itemIconUrl} quality={item.itemQuality} />
            <span className="lc-loot-text">
                <span {...itemQualityProps(item.itemQuality ?? null, "lc-loot-name")}>{item.itemName || `Item ${item.itemId}`}</span>
                <span className="lc-loot-meta">
                    {item.reasonLabel ? <span className="lc-loot-reason" style={{ "--lc-reason": reasonColor(item.reasonTone) } as CSSProperties}>{item.reasonLabel}</span> : null}
                    {item.reasonLabel && raid ? " · " : ""}{raid}
                </span>
            </span>
            <span className="lc-loot-side">
                {item.awardedAt ? <span>{fmtMs(item.awardedAt, false)}</span> : null}
                {item.weight !== undefined && item.weight !== 1
                    ? <span className="lc-loot-points">{t("lootcouncil.weights.chip", { points: fmtPoints(item.weight) })}</span>
                    : null}
            </span>
        </span>
    );
}

/**
 * The loot a raider got: the newest pieces as icons in their quality frame,
 * "+n" for the rest. The count, the loot points and every piece with its reason
 * and date are the tooltip. `total` is the real count; off-spec rolls, shards
 * and bank items are named there, never counted.
 */
export function LootCount({ items, total, other = 0, points }: { items: CouncilLootItem[]; total: number; other?: number; points?: number }) {
    const t = useT();
    if (!total) {
        return other
            ? <span className="lc-num lc-muted" data-tip={t("lootcouncil.items.noLootTip")} data-tip-sub={t("lootcouncil.items.otherTipSub", { count: other })}>—</span>
            : <span className="lc-num lc-muted">—</span>;
    }
    const shown = items.slice(0, TIP_ITEMS);
    const weighed = points !== undefined;
    const icons = items.slice(0, Math.min(ROW_ITEMS, total));
    return (
        <RichTip
            className="lc-rtip"
            width={380}
            label={weighed ? lootLabel(t, total, points) : t("lootcouncil.word.itemCount", { count: total })}
            trigger={(
                <span className="item-icons lc-looticons">
                    {icons.map((item, i) => <ItemIcon key={`${item.itemId}-${item.awardedAt}-${i}`} url={item.itemIconUrl} quality={item.itemQuality} />)}
                    {total > icons.length ? <span className="lc-num">{icons.length ? `+${total - icons.length}` : total}</span> : null}
                </span>
            )}
        >
            <b>{weighed ? lootLabel(t, total, points) : t("lootcouncil.items.recent")}</b>
            <span className="lc-loot-list">
                {shown.map((item, i) => <LootTipRow key={`${item.itemId}-${item.awardedAt}-${i}`} item={item} />)}
            </span>
            {total > shown.length ? <i>{tParts("lootcouncil.items.more", { count: total - shown.length })}</i> : null}
            {other ? <i>{tParts("lootcouncil.items.otherNote", { count: other })}</i> : null}
        </RichTip>
    );
}

/** A folded line with a tile, a count and names — "Nicht eingeplant", "Können es nicht tragen". */
export function FoldRow({ icon, title, count, names, open, onToggle, children }: {
    icon: string;
    title: string;
    count: number;
    names: string;
    open: boolean;
    onToggle: () => void;
    children: ReactNode;
}) {
    return (
        <div className="lc-panel lc-fold">
            <div className="lc-fold-head">
                <span className="itile t-none" aria-hidden="true"><WowIcon name={icon} size={22} /></span>
                <b>{title}</b>
                <Badge count>{count}</Badge>
                <span className="lc-fold-names">{names}</span>
                <Expand open={open} onToggle={onToggle} />
            </div>
            {open ? <div className="lc-fold-body">{children}</div> : null}
        </div>
    );
}
