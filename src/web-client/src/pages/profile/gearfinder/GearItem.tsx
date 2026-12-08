import { useEffect } from "react";
import type { GearFinderItem } from "../../../api";
import { ItemIcon } from "../../../components/loot/LootBadges";
import { useLang, useT } from "../../../i18n";
import { itemName } from "../../../lib/gearfinder/format";
import { useWowheadPath } from "../../../lib/settings/versionLinks";
import { itemQualityProps } from "../../../lib/wow/itemQuality";
import { wowheadItemUrl } from "../../../lib/wow/wowheadItems";
import { queueWowheadRefresh } from "../../../lib/wow/wowheadTooltips";
import { wowIconUrl } from "../../../lib/wow/wowIcon";

// One item as the gear finder shows it: icon framed in its quality, the name in
// the quality colour as a link to the item in Forever's Wowhead section, so
// Wowhead's widget (power.js) shows the full item tooltip on hover - as in the
// loot views and the guild bank. Without a Wowhead path (links switched off for
// the version) the name stays plain text with the item level as its tip. Items
// without an icon name show the empty frame.

export default function GearItem({ item, missingId, note }: {
    item: GearFinderItem | null;
    /** The id of a worn item the table does not know. */
    missingId?: number;
    /** A second line under the name (e.g. "kein Prot-Upgrade"). */
    note?: string;
}) {
    const t = useT();
    const lang = useLang();
    const path = useWowheadPath();
    const href = item ? wowheadItemUrl(item.id, [], path) : "";
    // the widget scans the page once; links that render later (a row opening) need a rescan
    useEffect(() => { if (href) queueWowheadRefresh(); }, [href]);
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
    const name = itemName(item, lang);
    return (
        <span className="gf-item">
            <ItemIcon url={url} quality={item.q} />
            <span className="gf-item-text">
                {href
                    ? <a className={quality.className || "gf-item-name"} style={quality.style} href={href} target="_blank" rel="noreferrer">{name}</a>
                    : (
                        <span className={quality.className || "gf-item-name"} style={quality.style} data-tip={name} data-tip-sub={t("gearfinder.ilvl", { value: item.ilvl })}>
                            {name}
                        </span>
                    )}
                {note && <span className="gf-item-note">{note}</span>}
            </span>
        </span>
    );
}
