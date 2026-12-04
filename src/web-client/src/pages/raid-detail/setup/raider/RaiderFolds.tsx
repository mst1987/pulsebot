// The raider panel's second level: three lines that say the gist folded and the
// rest open - "Verlauf" (last raids and loot), "Vorbereitung" (what to do about the
// enchants, with the message for the raider) and "Einsatz" (why the proposal put
// them here, extra roles, leading). What is open stays open from raider to raider.
import type { ReactNode } from "react";
import type { SetupGear, SetupHistory } from "../../../../api/events/setupGear";
import type { SetupPerson } from "../../../../api";
import { Button } from "../../../../components/ui/Button";
import WowIcon from "../../../../components/ui/icons/WowIcon";
import { CheckIcon, ChevronRightIcon, CopyIcon, CrownIcon } from "../../../../components/ui/icons/icons";
import { LeadChips } from "../../../../components/roster/LeadChips";
import { useT } from "../../../../i18n";
import { formatDayMonth } from "../../../../lib/format";
import { statusLabel as nightLabel, statusOf, verdictTip } from "../../../../lib/roster/attendanceStatus";
import { leadList } from "../../../../lib/roster/leaders";
import { SLOT_LABELS } from "../../../../lib/roster/rosterView";
import { itemQualityProps } from "../../../../lib/wow/itemQuality";
import { roleLabel } from "../../../../lib/wow/wowNames";
import type { SlotLead } from "../SlotTip";
import { enchantLine, enchantMessage, enchantTodos } from "./raiderInfo";

function Fold({ title, gist, open, onToggle, children }: { title: string; gist: string; open: boolean; onToggle: () => void; children: ReactNode }) {
    return (
        <div className={`rdr-fold${open ? " is-open" : ""}`}>
            <button type="button" aria-expanded={open} onClick={onToggle}>
                <ChevronRightIcon /><b>{title}</b><span className="rdr-muted">{gist}</span>
            </button>
            {open && <div className="rdr-fold-body">{children}</div>}
        </div>
    );
}

function History({ history }: { history: SetupHistory }) {
    const t = useT();
    const { nights, loot } = history;
    return (
        <>
            {nights.length > 0 && (
                <ul className="rdr-list">
                    {nights.map((n) => (
                        <li key={n.eventId} data-tip={nightLabel(statusOf(n))} data-tip-sub={verdictTip(n)}>
                            <span className="rdr-list-date">{formatDayMonth(n.startTime * 1000)}</span>
                            <span className="rdr-list-name">{n.title}</span>
                            <span className={n.attended ? "rdr-muted" : "rdr-warn"}>{nightLabel(statusOf(n))}</span>
                        </li>
                    ))}
                </ul>
            )}
            {loot && loot.items.length > 0 && (
                <ul className="rdr-list">
                    {loot.items.map((i, n) => (
                        <li key={`${i.itemId}-${i.awardedAt}-${n}`}>
                            <span className="rdr-list-date">{i.awardedAt ? formatDayMonth(i.awardedAt) : ""}</span>
                            {i.iconUrl && <img src={i.iconUrl} alt="" width={20} height={20} loading="lazy" />}
                            {i.link
                                ? <a {...itemQualityProps(i.quality, "rdr-list-name")} href={i.link} target="_blank" rel="noopener noreferrer">{i.name}</a>
                                : <span {...itemQualityProps(i.quality, "rdr-list-name")}>{i.name}</span>}
                            {i.reasonLabel && <span className="rdr-muted">{i.reasonLabel}</span>}
                        </li>
                    ))}
                </ul>
            )}
            {!nights.length && !loot?.items.length && <p className="rdr-muted">{t("setup.panel.historyNone")}</p>}
        </>
    );
}

function Preparation({ p, gear, raid, onCopied }: { p: SetupPerson; gear: SetupGear; raid: string; onCopied: (ok: boolean) => void }) {
    const t = useT();
    const todos = enchantTodos(gear.enchants);
    if (!gear.enchants || !todos.length) return <p className="rdr-muted">{t("setup.panel.enchantsNothing")}</p>;
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(enchantMessage(p, gear.enchants!, raid));
            onCopied(true);
        } catch {
            onCopied(false);
        }
    };
    return (
        <>
            <ul className="rdr-list">
                {todos.map((d) => (
                    <li key={d.slot}>
                        <span className={`rdr-list-slot rdr-${d.tone}`}>{SLOT_LABELS[d.slot] || d.slot}</span>
                        <span className="rdr-list-words">
                            <span className="rdr-good">{d.better}</span>
                            {d.worn && <> <span className="rdr-muted">{t("setup.panel.instead")}</span> <span className="rdr-warn">{d.worn}</span></>}
                        </span>
                    </li>
                ))}
            </ul>
            <Button variant="ghost" size="sm" icon={<CopyIcon />} data-tip={t("setup.panel.copy")} data-tip-sub={t("setup.panel.copySub")} onClick={() => void copy()}>{t("setup.panel.copy")}</Button>
        </>
    );
}

export function RaiderFolds({ p, raid, gear, history, reasons, extra, onExtra, lead, onCopied, open, onToggle }: {
    p: SetupPerson;
    /** "So 06.12., Barrow Deeps" - the raid in the message about the enchants */
    raid: string;
    gear: SetupGear | null; history: SetupHistory | null;
    /** why the proposal put them here, in the page's words */
    reasons: string[];
    extra: string[]; onExtra?: (role: "tank" | "healer", on: boolean) => void;
    lead?: SlotLead;
    onCopied: (ok: boolean) => void;
    open: Record<string, boolean>; onToggle: (key: string) => void;
}) {
    const t = useT();
    const fold = (key: string) => ({ open: !!open[key], onToggle: () => onToggle(key) });

    const lastNight = history?.nights.find((n) => n.attended);
    const lastLoot = history?.loot?.items[0];
    const historyGist = !history ? "…" : [
        lastNight ? t("setup.panel.lastRaid", { date: formatDayMonth(lastNight.startTime * 1000) }) : t("setup.panel.noRaid"),
        history.loot ? (lastLoot?.awardedAt ? t("setup.panel.lastLoot", { date: formatDayMonth(lastLoot.awardedAt) }) : t("setup.panel.noLoot")) : "",
    ].filter(Boolean).join(", ");

    // the roles this raider could take on besides the one in the setup: a tank or a healer spec of the class
    const offers = onExtra ? (["tank", "healer"] as const).filter((r) => r !== p.role && (p.classSpecs || []).some((sp) => sp.role === r)) : [];
    const leads = lead && lead.ids.length ? leadList(lead.instances, lead.ids) : "";
    const canSetLead = !!lead?.onChange && (lead.editable || lead.instances).length > 0;
    const roleGist = [
        leads ? t("setup.panel.leads", { list: leads }) : "",
        ...extra.map((r) => t("setup.panel.alsoAs", { role: roleLabel(r) })),
    ].filter(Boolean).join(", ") || reasons[0] || t("setup.panel.roleNone");

    return (
        <div className="rdr-folds">
            <Fold title={t("setup.panel.history")} gist={historyGist} {...fold("history")}>
                {history ? <History history={history} /> : <p className="rdr-muted">…</p>}
            </Fold>
            {gear?.enchants && (
                <Fold title={t("setup.panel.preparation")} gist={enchantLine(gear.enchants)} {...fold("preparation")}>
                    <Preparation p={p} gear={gear} raid={raid} onCopied={onCopied} />
                </Fold>
            )}
            <Fold title={t("setup.panel.role")} gist={roleGist} {...fold("role")}>
                {reasons.length > 0 && (
                    <div className="rdr-part">
                        <h4>{t("setup.person.tip.why")}</h4>
                        <ul className="rdr-reasons">{reasons.map((r) => <li key={r}>{r}</li>)}</ul>
                    </div>
                )}
                {offers.length > 0 && (
                    <div className="rdr-part">
                        <h4 data-tip={t("setup.person.tip.extra")} data-tip-sub={t("setup.person.tip.extraSub")}>{t("setup.person.tip.extra")}</h4>
                        <div className="rdr-chips">
                            {offers.map((r) => {
                                const on = extra.includes(r);
                                const spec = (p.classSpecs || []).find((sp) => sp.role === r);
                                return (
                                    <button
                                        key={r} type="button" className={`se-tip-extra${on ? " is-on" : ""}`} aria-pressed={on}
                                        data-tip={t("setup.extra.tip", { role: roleLabel(r) })} onClick={() => onExtra!(r, !on)}
                                    >
                                        {on ? <CheckIcon /> : <WowIcon name={(spec && spec.icon) || "inv_misc_questionmark"} size={20} />}
                                        <span>{roleLabel(r)}</span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                )}
                {canSetLead && (
                    <div className="rdr-part">
                        <h4 data-tip={t("setup.person.tip.leads")} data-tip-sub={t("setup.person.tip.leadsSub")}>{t("setup.person.tip.leads")}</h4>
                        <LeadChips instances={lead!.instances} value={lead!.ids} onChange={lead!.onChange!} disabled={lead!.busy} editable={lead!.editable} />
                    </div>
                )}
                {!canSetLead && leads && (
                    <div className="rdr-part">
                        <h4 data-tip={t("setup.leader.canLead")} data-tip-sub={t("setup.leader.canLeadSub")}>{t("setup.leader.canLead")}</h4>
                        <span className="se-tip-row"><CrownIcon />{leads}</span>
                    </div>
                )}
                {!reasons.length && !offers.length && !canSetLead && !leads && <p className="rdr-muted">{t("setup.panel.roleNone")}</p>}
            </Fold>
        </div>
    );
}
