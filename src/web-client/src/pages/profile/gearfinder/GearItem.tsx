import type { GearFinderItem } from "../../../api";
import { ItemIcon } from "../../../components/loot/LootBadges";
import { useLang, useT } from "../../../i18n";
import { itemName } from "../../../lib/gearfinder/format";
import { itemQualityProps } from "../../../lib/wow/itemQuality";
import { wowIconUrl } from "../../../lib/wow/wowIcon";

// One item as the gear finder shows it: icon framed in its quality, the name in
// the quality colour, the item level in the tooltip. Items without an icon name
// show the empty frame.

export default function GearItem({ item, missingId, note }: {
    item: GearFinderItem | null;
    /** The id of a worn item the table does not know. */
    missingId?: number;
    /** A second line under the name (e.g. "kein Prot-Upgrade"). */
    note?: string;
}) {
    const t = useT();
    const lang = useLang();
    if (!item) {
        return (
            <span className="gf-item gf-item-none">
                <ItemIcon />
                <span className="gf-item-name">{missingId ? t("gearfinder.unknownItem", { id: missingId }) : t("gearfinder.emptySlot")}</span>
            </span>
        );
    }
    const url = typeof item.icon === "string" && item.icon ? wowIconUrl(item.icon) : undefined;
    const quality = itemQualityProps(item.q, "gf-item-name");
    return (
        <span className="gf-item" data-tip={itemName(item, lang)} data-tip-sub={t("gearfinder.ilvl", { value: item.ilvl })}>
            <ItemIcon url={url} quality={item.q} />
            <span className="gf-item-text">
                <span className={quality.className || "gf-item-name"} style={quality.style}>{itemName(item, lang)}</span>
                {note && <span className="gf-item-note">{note}</span>}
            </span>
        </span>
    );
}
