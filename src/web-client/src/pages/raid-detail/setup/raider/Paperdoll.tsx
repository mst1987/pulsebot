// The character window of the raider panel: the worn items where the game shows
// them, the enchant beside each, the few numbers of the role in the middle and the
// weapons underneath (modelled on the game's character frame and the armory page).
//
// The item's name stands in its quality colour, the enchant under it in the game's
// green - in amber where there is a better one, in red where it is missing
// (src/utils/gear/enchantCheck.js). A character the armory does not know is mostly
// a wrong name: then the middle says so, with the way out for who may change the
// profile. The window keeps its height through loading, gear and hint.
import { useEffect, type CSSProperties } from "react";
import type { GearItem, SetupPerson } from "../../../../api";
import type { EnchantItem, SetupGear } from "../../../../api/events/setupGear";
import { useT } from "../../../../i18n";
import { fmtMs } from "../../../../lib/format";
import { SLOT_LABELS } from "../../../../lib/roster/rosterView";
import { formatStat, statsForRole } from "../../../../lib/wow/charStats";
import { itemQualityColor, itemQualityProps } from "../../../../lib/wow/itemQuality";
import { refreshWowheadLinks } from "../../../../lib/wow/wowheadTooltips";
import { wowIconUrl } from "../../../../lib/wow/wowIcon";
import { Button } from "../../../../components/ui/Button";
import { EditIcon, ExternalIcon } from "../../../../components/ui/icons/icons";
import RichTip from "../../../../components/ui/overlay/RichTip";
import { GEAR_BOTTOM, GEAR_LEFT, GEAR_RIGHT, gearWowheadUrl } from "../../../history/charGear";
import { armoryText, enchantText, wornText, enchantTone } from "./raiderInfo";

function Slot({ slot, item, enchant, path, right = false }: { slot: string; item?: GearItem; enchant?: EnchantItem; path: string; right?: boolean }) {
    const t = useT();
    const label = SLOT_LABELS[slot] || slot;
    const cls = `rdr-slot${right ? " rdr-slot-right" : ""}`;
    if (!item) return <div className={cls}><span className="rdr-slot-icon rdr-slot-none" /><span className="rdr-slot-text"><small>{label}</small></span></div>;

    const name = item.name || label;
    const missing = enchant?.status === "missing";
    const tone = enchantTone(enchant) || "good";
    const worn = enchant ? wornText(enchant, true) : armoryText(item.enchants[0] || "");
    const line = missing ? t("setup.panel.noEnchant") : worn;
    const better = (enchant?.better || []).map((b) => enchantText(b)).join(t("setup.panel.or"));
    const full = missing ? t("setup.panel.enchantMissing") : enchant ? wornText(enchant) : worn;
    const quality = itemQualityProps(item.quality);

    const style = { "--gq": itemQualityColor(item.quality) || "var(--line)" } as CSSProperties;
    const icon = <img src={item.iconUrl || wowIconUrl("")} alt="" loading="lazy" />;
    const aria = [`${label}: ${name}`, line].filter(Boolean).join(", ");
    // with a link Wowhead's own tooltip opens on the icon, so ours stays on the text; an item without an icon is one Wowhead does not know
    const href = item.iconUrl ? gearWowheadUrl(item, path) : "";
    return (
        <div className={cls}>
            {href
                ? <a className="rdr-slot-icon" style={style} href={href} target="_blank" rel="noopener noreferrer" aria-label={aria}>{icon}</a>
                : <span className="rdr-slot-icon" style={style} role="img" aria-label={aria} data-tip={name} data-tip-sub={item.enchants.join("\n") || label}>{icon}</span>}
            <RichTip
                anchorClass="rdr-slot-text" className="rdr-tip" width={270} tabStop={false} edge={itemQualityColor(item.quality) || undefined}
                trigger={<><small {...quality}>{name}</small>{line && <span className={`rdr-${tone}`}>{line}</span>}</>}
            >
                <b {...quality}>{name}</b>
                <small>{[label, item.level ? `${t("setup.gear.itemLevel")} ${item.level}` : ""].filter(Boolean).join(" · ")}</small>
                <p className={full ? `rdr-${tone}` : "rdr-muted"}>{full || t("setup.panel.nothingOnIt")}</p>
                {better && tone !== "good" && <p><small>{t(missing ? "setup.panel.fits" : "setup.panel.better")}</small><span className="rdr-good">{better}</span></p>}
            </RichTip>
        </div>
    );
}

export function Paperdoll({ p, gear, failed, loading, onRetry, onRename }: {
    p: SetupPerson; gear: SetupGear | null; failed: boolean; loading: boolean; onRetry: () => void;
    /** "Namen korrigieren", only for who may change the character and with one in the profile */
    onRename?: () => void;
}) {
    const t = useT();
    useEffect(() => { refreshWowheadLinks(); }, [gear]);
    const region = (className: string, children: React.ReactNode) => (
        <section className={className} aria-label={t("setup.gear.title")} aria-busy={loading}>{children}</section>
    );
    if (gear?.state === "not_configured") return region("rdr-doll-off", <p className="rdr-muted">{t("setup.gear.notConfigured")}</p>);

    const items = new Map((gear?.gear || []).map((g) => [g.slot, g]));
    const enchants = new Map((gear?.enchants?.items || []).map((e) => [e.slot, e]));
    const slots = (list: string[], right = false) => list.map((slot) => (
        <Slot key={slot} slot={slot} item={items.get(slot)} enchant={enchants.get(slot)} path={gear?.wowheadPath || ""} right={right} />
    ));
    const notFound = gear?.state === "not_found";
    const silent = !gear?.gear.length && (failed || gear?.state === "unavailable");
    const bare = gear?.state === "found" && !gear.gear.length;
    const retry = <Button variant="ghost" size="sm" onClick={onRetry}>{t("setup.gear.retry")}</Button>;
    const stats = gear?.state === "found" ? statsForRole(gear.stats, p.role, p.classId) : [];
    const s = gear?.state === "found" ? gear.summary : null;
    const fromItems = gear?.statsFrom === "items";

    return region("rdr-doll-wrap", (
        <>
            <div className={`rdr-doll${notFound || silent || bare ? " rdr-doll-hint" : ""}`}>
                <div className="rdr-doll-col">
                    {slots(GEAR_LEFT)}
                    <div className="rdr-doll-facts">
                        {!!s?.level && <span>{t("setup.gear.level", { level: s.level })}</span>}
                        {!!s?.itemLevel && <span>{t("setup.gear.itemLevel")} <b>{s.itemLevel}</b></span>}
                        {!!s?.lastLogin && <span data-tip={t("setup.gear.lastLogin", { date: fmtMs(s.lastLogin, false) })}>{t("setup.panel.online", { date: fmtMs(s.lastLogin, false) })}</span>}
                        {gear?.armoryUrl && !notFound && (
                            <a href={gear.armoryUrl} target="_blank" rel="noopener noreferrer">{t("setup.gear.armory")}<ExternalIcon /></a>
                        )}
                    </div>
                </div>
                {notFound || silent || bare ? (
                    <div className="rdr-doll-mid rdr-doll-say">
                        {notFound && (
                            <>
                                <p><b>{t("setup.gear.notFound", { character: p.character })}</b></p>
                                <p className="rdr-muted">{t("setup.gear.notFoundSub")}{!gear?.profileKey && ` ${t("setup.gear.notInProfile")}`}</p>
                                {onRename && <Button size="sm" icon={<EditIcon />} onClick={onRename}>{t("setup.gear.rename")}</Button>}
                            </>
                        )}
                        {silent && <p>{t("setup.gear.unavailable")}</p>}
                        {bare && <p className="rdr-muted">{t("setup.gear.noGear")}</p>}
                        {!bare && retry}
                    </div>
                ) : (
                    <dl className="rdr-doll-mid" data-tip={fromItems ? t("setup.gear.fromItems") : undefined} data-tip-sub={fromItems ? t("setup.gear.fromItemsSub") : undefined}>
                        {stats.map(({ key, value }) => <div key={key}><dt>{t(`setup.gear.stat.${key}`)}</dt><dd>{formatStat(key, value)}</dd></div>)}
                    </dl>
                )}
                <div className="rdr-doll-col">{slots(GEAR_RIGHT, true)}</div>
            </div>
            <div className="rdr-weapons">{slots(GEAR_BOTTOM)}</div>
        </>
    ));
}
