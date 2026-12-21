// The Items count with the actual loot behind it: hovering (or tabbing to) the
// number opens a list of every piece the character won — icon, name and the
// award reason from the loot tool ("BiS", "Mainspec", …) — so "5 Items" can be
// checked without opening the character page. The list already travels with the
// character row (lootStore's charLootPreview), so no request happens here.
//
// Shared by the Historie tab's Charaktere table and the Roster overview.
import type { CharLootPreview } from "../../api";
import { fmtMs } from "../../lib/format";
import { itemQualityProps } from "../../lib/wow/itemQuality";
import { HoverPanel } from "../../components/ui/overlay/HoverPanel";
import { LootResponseBadge } from "../../components/loot/LootTable";
import { ItemIcon } from "../../components/loot/LootBadges";
import { useT } from "../../i18n";

// How many pieces stand in the row as icons; the rest is "+n".
const ROW_ICONS = 6;

export function CharLootHover({ items, count, categoryNameById, showCategory, icons = false }: {
    items: CharLootPreview[];
    count: number;
    categoryNameById: Map<string, string>;
    /** Only shown for characters raiding under more than one category, where
     *  the count alone wouldn't say which raid a piece came from. */
    showCategory: boolean;
    /** The newest pieces as icons after the count, instead of the count alone. */
    icons?: boolean;
}) {
    const t = useT();
    if (!items.length) return <>{count}</>;
    return (
        <HoverPanel
            trigger={icons ? (
                <span className="item-icons hl-looticons">
                    <b>{count}</b>
                    {items.slice(0, ROW_ICONS).map((it, i) => <ItemIcon key={`${it.itemId}-${it.awardedAt}-${i}`} url={it.itemIconUrl} quality={it.itemQuality} />)}
                    {items.length > ROW_ICONS && <small>+{items.length - ROW_ICONS}</small>}
                </span>
            ) : count}
            className={icons ? "plain" : undefined}
            head={t("history.shared.itemCount", { count: items.length })}>
            {items.map((it, i) => (
                <div className="loot-pop-row" key={`${it.itemId}-${it.awardedAt}-${i}`}>
                    {it.itemIconUrl
                        ? <img className="loot-pop-ico" src={it.itemIconUrl} alt="" loading="lazy" />
                        : <span className="loot-pop-ico loot-pop-ico-ph" />}
                    <div className="loot-pop-body">
                        <div {...itemQualityProps(it.itemQuality, "loot-pop-name")} data-tip={it.itemName || t("history.shared.itemFallback", { id: it.itemId })}>{it.itemName || t("history.shared.itemFallback", { id: it.itemId })}</div>
                        <div className="loot-pop-meta">
                            <LootResponseBadge response={it.response} offspec={it.offspec} reasonLabel={it.reasonLabel} reasonTone={it.reasonTone} />
                            {showCategory && !!it.categoryId && (
                                <span className="lbadge lbadge-neutral">{categoryNameById.get(it.categoryId) || it.categoryId}</span>
                            )}
                            {!!it.awardedAt && <span className="sub">{fmtMs(it.awardedAt, false)}</span>}
                        </div>
                    </div>
                </div>
            ))}
        </HoverPanel>
    );
}
