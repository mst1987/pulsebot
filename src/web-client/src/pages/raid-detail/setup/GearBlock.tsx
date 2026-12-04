// "Ausrüstung" in the raider panel (SlotTip): what the armory says the character
// wears — the item level, the items as icons in their quality's colour (the game's
// order, Wowhead's tooltip on them) and the few numbers that matter for the role.
//
// A character the armory does not know is mostly a wrong name. Then the block says
// so, with the way out for who may change the profile: "Namen korrigieren"
// (RenameCharacter). It keeps its height through loading, gear and hint, so what
// stands under it does not jump. Only in the drawer a click opened — the peek the
// mouse passes by asks nobody.
import { useEffect, type CSSProperties } from "react";
import { getSetupGear, type SetupGear } from "../../../api/events/setupGear";
import type { GearItem, SetupPerson } from "../../../api";
import { useApi } from "../../../hooks/useApi";
import { fmtMs } from "../../../lib/format";
import { SLOT_LABELS } from "../../../lib/roster/rosterView";
import { formatStat, statsForRole } from "../../../lib/wow/charStats";
import { itemQualityColor } from "../../../lib/wow/itemQuality";
import { refreshWowheadLinks } from "../../../lib/wow/wowheadTooltips";
import { wowIconUrl } from "../../../lib/wow/wowIcon";
import { classLabel } from "../../../lib/wow/wowNames";
import { useT } from "../../../i18n";
import { Button } from "../../../components/ui/Button";
import { EditIcon, ExternalIcon } from "../../../components/ui/icons/icons";
import { GEAR_BOTTOM, GEAR_LEFT, GEAR_RIGHT, gearWowheadUrl } from "../../history/charGear";

const SLOTS = [...GEAR_LEFT, ...GEAR_RIGHT, ...GEAR_BOTTOM];

/** What was found in this visit, so coming back to a raider draws at once. */
const seen = new Map<string, SetupGear>();

function GearIcon({ slot, item, path }: { slot: string; item?: GearItem; path: string }) {
    const t = useT();
    const label = SLOT_LABELS[slot] || slot;
    if (!item) return <span className="se-gear-slot se-gear-none" data-tip={label} data-tip-sub={t("setup.gear.emptySlot")} />;
    const style = { "--gq": itemQualityColor(item.quality) || "var(--line)" } as CSSProperties;
    const name = [item.name || label, item.level ? t("setup.gear.itemLevelShort", { level: item.level }) : ""].filter(Boolean).join(" · ");
    const icon = <img src={item.iconUrl || wowIconUrl("")} alt="" loading="lazy" />;
    // with a link Wowhead's own tooltip opens, so ours stays away; an item without an icon is one Wowhead does not know
    const href = item.iconUrl ? gearWowheadUrl(item, path) : "";
    return href
        ? <a className="se-gear-slot" style={style} href={href} target="_blank" rel="noopener noreferrer" aria-label={`${label}: ${name}`}>{icon}</a>
        : <span className="se-gear-slot" style={style} role="img" aria-label={`${label}: ${name}`} data-tip={name} data-tip-sub={[label, ...item.enchants].join("\n")}>{icon}</span>;
}

/** The items, the line above them and the role's numbers under them; `otherClass` takes the place of level and last login. */
function Found({ data, p, otherClass }: { data: SetupGear; p: SetupPerson; otherClass: string }) {
    const t = useT();
    const s = data.summary;
    const bySlot = new Map(data.gear.map((g) => [g.slot, g]));
    const stats = statsForRole(data.stats, p.role, p.classId);
    const facts = [
        s?.level ? t("setup.gear.level", { level: s.level }) : "",
        s?.lastLogin ? t("setup.gear.lastLogin", { date: fmtMs(s.lastLogin, false) }) : "",
    ].filter(Boolean).join(" · ");
    return (
        <>
            <span className="se-gear-line">
                {!!s?.itemLevel && <span><b>{s.itemLevel}</b> {t("setup.gear.itemLevel")}</span>}
                {otherClass
                    ? <span className="se-gear-other" data-tip={t("setup.gear.otherClass", { cls: otherClass })} data-tip-sub={t("setup.gear.otherClassSub")}>{t("setup.gear.otherClass", { cls: otherClass })}</span>
                    : facts && <span className="se-gear-facts">{facts}</span>}
            </span>
            {data.gear.length
                ? <div className="se-gear-icons">{SLOTS.map((slot) => <GearIcon key={slot} slot={slot} item={bySlot.get(slot)} path={data.wowheadPath} />)}</div>
                : <p className="se-gear-note">{t("setup.gear.noGear")}</p>}
            {stats.length > 0 && (
                <dl className="se-gear-stats" data-tip={data.statsFrom === "items" ? t("setup.gear.fromItems") : undefined} data-tip-sub={data.statsFrom === "items" ? t("setup.gear.fromItemsSub") : undefined}>
                    {stats.map(({ key, value }) => <div key={key}><dt>{t(`setup.gear.stat.${key}`)}</dt><dd>{formatStat(key, value)}</dd></div>)}
                </dl>
            )}
        </>
    );
}

export function GearBlock({ eventId, p, onRename, onProfileKey }: {
    eventId: string; p: SetupPerson;
    /** the character in the raider's profile ("" = it only stands in the signup), for the pencil beside the name */
    onProfileKey?: (profileKey: string) => void;
    /** "Namen korrigieren" with the character's profile key — only for who may change profiles */
    onRename?: (profileKey: string) => void;
}) {
    const t = useT();
    const key = `${eventId}|${p.userId}|${p.character}`;
    const gear = useApi(() => getSetupGear(eventId, p.userId, p.character), [key], { initial: seen.get(key) || null });
    const { data, error } = gear;
    useEffect(() => {
        if (data?.state === "found") seen.set(key, data);
        else if (data?.state === "not_found") seen.delete(key);
        refreshWowheadLinks();
    }, [data, key]);

    const profileKey = data?.profileKey;
    useEffect(() => {
        if (profileKey !== undefined) onProfileKey?.(profileKey);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once per answer, the callback is new on every render
    }, [profileKey]);

    const rename = onRename && data?.profileKey ? () => onRename(data.profileKey) : undefined;
    const otherClass = data?.state === "found" && data.summary?.className && data.summary.className.toLowerCase() !== (p.classId || "").toLowerCase()
        ? classLabel(data.summary.className, data.summary.className) : "";
    const silent = !!error || data?.state === "unavailable";
    const retry = <Button variant="ghost" size="sm" onClick={() => void gear.reload()}>{t("setup.gear.retry")}</Button>;
    return (
        <section className={`se-gear${data?.state === "not_configured" ? " se-gear-off" : ""}`} aria-label={t("setup.gear.title")} aria-busy={!data && !error}>
            <span className="se-gear-head">
                <span className="se-tip-k">{t("setup.gear.title")}</span>
                {data?.armoryUrl && data.state !== "not_found" && (
                    <a className="se-gear-link" href={data.armoryUrl} target="_blank" rel="noopener noreferrer">{t("setup.gear.armory")}<ExternalIcon /></a>
                )}
            </span>
            {!data && !error && <div className="se-gear-icons">{SLOTS.map((slot) => <span key={slot} className="se-gear-slot se-gear-none" />)}</div>}
            {silent && !data?.gear.length && <div className="se-gear-hint"><p>{t("setup.gear.unavailable")}</p>{retry}</div>}
            {data?.state === "not_configured" && <p className="se-gear-note">{t("setup.gear.notConfigured")}</p>}
            {data?.state === "not_found" && (
                <div className="se-gear-hint">
                    <p><b>{t("setup.gear.notFound", { character: p.character })}</b></p>
                    <p>{t("setup.gear.notFoundSub")}{!data.profileKey && ` ${t("setup.gear.notInProfile")}`}</p>
                    <span className="se-gear-acts">
                        {rename && <Button size="sm" icon={<EditIcon />} onClick={rename}>{t("setup.gear.rename")}</Button>}
                        {retry}
                    </span>
                </div>
            )}
            {data?.state === "found" && <Found data={data} p={p} otherClass={otherClass} />}
        </section>
    );
}
