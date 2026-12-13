import { Link } from "react-router-dom";
import type { ProfileLoot, ProfileRosterMembership } from "../../api";
import { buttonClass, WowIcon } from "../../components/ui";
import { ItemIcon } from "../../components/loot/LootBadges";
import { LootResponseBadge } from "../../components/loot/LootTable";
import { formatDayDate } from "../../lib/format";
import { itemQualityProps } from "../../lib/wow/itemQuality";
import { useT } from "../../i18n";
import { type Fold, FoldPart } from "./ProfileParts";

// The parts under a character's card on its tab of "Mein Profil": the roster
// and the loot. Each a calm fold with a one-line summary; the
// data comes from GET /api/profile/raiding (services/characters/profileRaiding.js),
// read only. What the character wears and what to take to a raid are the
// "Gearcheck" and "Raidvorbereitung" parts (GearCheckParts.tsx), only where the
// version has a gear check (WoW Forever); the card's "Armory" button stays the
// way to the whole sheet.

/** "loading" while the request runs, "failed" when it did not come back, else the data. */
export type Loaded<T> = T | "loading" | "failed";

const isReady = <T,>(v: Loaded<T>): v is T => v !== "loading" && v !== "failed";

const dateOf = (iso: string | null) => (iso ? formatDayDate(Date.parse(iso)) : "");

function useStateLine() {
    const t = useT();
    return (v: Loaded<unknown>) => (v === "loading" ? t("profile.fold.loading") : t("profile.fold.loadError"));
}

/** "Im Roster": the status per roster of the version, this character's or another of the raider's. */
export function RosterPart({ charKey, rosters, fold, onFold }: { charKey: string; rosters: Loaded<ProfileRosterMembership[]>; fold: Fold[]; onFold: (id: Fold) => void }) {
    const t = useT();
    const stateLine = useStateLine();
    const list = isReady(rosters) ? rosters : [];
    const own = list.filter((r) => r.chars.includes(charKey));
    const others = list.filter((r) => !r.chars.includes(charKey));
    const summary = !isReady(rosters) ? stateLine(rosters)
        : own.length ? own.map((r) => `${t(`roster.status.${r.status}`)} · ${r.name}`).join(", ")
            : others.length ? t("profile.roster.sumOther") : t("profile.roster.none");
    return (
        <FoldPart id="roster" open={fold} onToggle={onFold} title={t("profile.fold.roster")} summary={summary}>
            {!isReady(rosters) ? <p className="pf-muted">{stateLine(rosters)}</p> : list.length === 0 ? <p className="pf-muted">{t("profile.roster.none")}</p> : (
                <>
                    {[...own, ...others].map((r) => {
                        const mine = r.chars.includes(charKey);
                        const names = r.chars.map((k) => r.charNames[k] || k).join(", ");
                        const meta = [
                            r.since ? t("profile.roster.since", { date: dateOf(r.since) }) : "",
                            r.status === "trial" && r.trialUntil ? t("profile.roster.trialUntil", { date: dateOf(r.trialUntil) }) : "",
                            mine ? t("profile.roster.thisChar") : names ? t("profile.roster.otherChar", { names }) : "",
                        ].filter(Boolean).join(" · ");
                        return (
                            <div key={r.id} className={`pf-roster${mine ? "" : " is-other"}`}>
                                <span className="kicker">{r.name}</span>
                                <div className="pf-roster-line">
                                    <b className="pf-roster-status tipped" tabIndex={0} data-tip={t(`roster.status.${r.status}`)} data-tip-sub={t(`roster.statusSub.${r.status}`)}>
                                        {t(`roster.status.${r.status}`)}
                                    </b>
                                    {mine && r.spec && (
                                        <span className="pf-roster-spec">
                                            <WowIcon name={r.spec.icon || "inv_misc_questionmark"} size={20} />
                                            {t("profile.roster.spec", { spec: r.spec.label })}
                                        </span>
                                    )}
                                </div>
                                {meta && <span className="pf-muted">{meta}</span>}
                            </div>
                        );
                    })}
                    <p className="pf-muted pf-roster-note">{t("profile.roster.readOnly")}</p>
                </>
            )}
        </FoldPart>
    );
}

/** "Loot": what this character received in raids of the version, the newest few, the rest in the history. */
export function LootPart({ name, loot, fold, onFold, historyLink }: {
    name: string;
    loot: Loaded<ProfileLoot>;
    fold: Fold[];
    onFold: (id: Fold) => void;
    /** Whether the caller may open the loot history (areas history or loot). */
    historyLink: boolean;
}) {
    const t = useT();
    const stateLine = useStateLine();
    const summary = !isReady(loot) ? stateLine(loot)
        : loot.count ? t("profile.loot.sum", { count: loot.count, date: formatDayDate(loot.lastAt) }) : t("profile.loot.none");
    return (
        <FoldPart id="loot" open={fold} onToggle={onFold} title={t("profile.fold.loot")} summary={summary}>
            {!isReady(loot) ? <p className="pf-muted">{stateLine(loot)}</p> : !loot.count ? <p className="pf-muted">{t("profile.loot.none")}</p> : (
                <>
                    <ul className="pf-loot">
                        {loot.items.map((it, i) => {
                            const label = it.itemName || t("profile.loot.itemFallback", { id: it.itemId });
                            const where = [it.boss, it.eventLabel, it.awardedAt ? formatDayDate(it.awardedAt) : ""].filter(Boolean).join(" · ");
                            return (
                                <li key={`${it.itemId}-${it.awardedAt}-${i}`} className="pf-loot-row">
                                    <ItemIcon url={it.itemIconUrl} quality={it.itemQuality} />
                                    <span className="pf-loot-main">
                                        {it.itemLink
                                            ? <a {...itemQualityProps(it.itemQuality, "pf-loot-name")} href={it.itemLink} target="_blank" rel="noopener noreferrer">{label}</a>
                                            : <span {...itemQualityProps(it.itemQuality, "pf-loot-name")}>{label}</span>}
                                        {where && <span className="pf-muted">{where}</span>}
                                    </span>
                                    <LootResponseBadge response={it.response} offspec={it.offspec} reasonLabel={it.reasonLabel} reasonTone={it.reasonTone} />
                                </li>
                            );
                        })}
                    </ul>
                    {historyLink && (
                        <Link className={buttonClass("ghost", "sm", false, "pf-fold-link")} to={`/history/char?name=${encodeURIComponent(name)}`}>
                            {t("profile.loot.history", { count: loot.count })}
                        </Link>
                    )}
                </>
            )}
        </FoldPart>
    );
}
