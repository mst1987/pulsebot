// The raider panel's second level: lines that say the gist folded and the rest
// open - "Logs" (Warcraft Logs on this raid's bosses, RaiderLogs.tsx), "Verlauf" (last raids and loot), "Vorbereitung" (what to do about the
// enchants, with the message for the raider) and "Einsatz" (why the proposal put
// them here, extra roles, leading). What is open stays open from raider to raider.
// Whoever may correct attendance (`history.canEdit`) clicks a night of "Verlauf" and gets the attendance grid's own
// menu (AttendanceEditMenu) - above all for a night signed up for but missing from the log, which counts as bench
// until the orga decides; the fold's gist says how many of those are open.
import { useRef, useState, type ReactNode } from "react";
import type { SetupGear, SetupHistory } from "../../../../api/events/setupGear";
import type { RaidLogs, SetupPerson } from "../../../../api";
import { AttendanceEditMenu } from "../../../../components/roster/AttendanceCell";
import { Button } from "../../../../components/ui/Button";
import WowIcon from "../../../../components/ui/icons/WowIcon";
import { CheckIcon, ChevronRightIcon, CopyIcon, CrownIcon } from "../../../../components/ui/icons/icons";
import { LeadChips } from "../../../../components/roster/LeadChips";
import { useT } from "../../../../i18n";
import { formatDayDate, formatDayMonth } from "../../../../lib/format";
import { isOpenNotInLog, nightStatusLabel, statusOf, verdictTip } from "../../../../lib/roster/attendanceStatus";
import { leadList } from "../../../../lib/roster/leaders";
import { SLOT_LABELS } from "../../../../lib/roster/rosterView";
import { itemQualityProps } from "../../../../lib/wow/itemQuality";
import { roleLabel } from "../../../../lib/wow/wowNames";
import type { SlotLead } from "../SlotTip";
import { LogsDetails } from "./RaiderLogs";
import { logsGist } from "./raiderLogsText";
import { logsOf } from "./useRaidLogs";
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

type HistoryNight = SetupHistory["nights"][number];

/** One night of "Verlauf": date, raid, status - a button that opens the attendance menu for whoever may correct it. */
function NightLine({ night, userId, name, canEdit, onChanged }: { night: HistoryNight; userId: string; name: string; canEdit: boolean; onChanged?: () => void }) {
    const t = useT();
    const [menu, setMenu] = useState(false);
    const anchor = useRef<HTMLButtonElement>(null);
    // the warning colour is the call to decide - only for whoever may decide
    const open = canEdit && isOpenNotInLog(night);
    const label = nightStatusLabel(night);
    const parts = (
        <>
            <span className="rdr-list-date">{formatDayMonth(night.startTime * 1000)}</span>
            <span className="rdr-list-name">{night.title}</span>
            <span className={night.attended && !open ? "rdr-muted" : "rdr-warn"}>{label}</span>
        </>
    );
    if (!canEdit) return <li data-tip={label} data-tip-sub={verdictTip(night)}>{parts}</li>;
    const date = formatDayDate(night.startTime * 1000);
    return (
        <li>
            <button
                ref={anchor} type="button" className={`rdr-night${open ? " is-open" : ""}`} aria-haspopup="dialog" aria-expanded={menu}
                aria-label={`${t("attendance.edit.aria", { date })} · ${label}`}
                data-tip={menu ? undefined : label} data-tip-sub={menu ? undefined : `${verdictTip(night, { decide: true })}\n${t("attendance.grid.editHint")}`}
                onClick={() => setMenu((o) => !o)}
            >
                {parts}
            </button>
            {menu && (
                <AttendanceEditMenu
                    anchor={anchor} night={night} status={statusOf(night)} userId={userId} name={name} date={date}
                    onClose={() => setMenu(false)} onSaved={() => { setMenu(false); onChanged?.(); }}
                />
            )}
        </li>
    );
}

function History({ history, name, onChanged }: { history: SetupHistory; name: string; onChanged?: () => void }) {
    const t = useT();
    const { nights, loot } = history;
    return (
        <>
            {nights.length > 0 && (
                <ul className="rdr-list">
                    {nights.map((n) => (
                        <NightLine key={n.eventId} night={n} userId={history.userId} name={name} canEdit={!!history.canEdit} onChanged={onChanged} />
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

export function RaiderFolds({ p, raid, logs, gear, history, onHistoryChanged, reasons, extra, onExtra, lead, onCopied, open, onToggle }: {
    p: SetupPerson;
    /** "So 06.12., Barrow Deeps" - the raid in the message about the enchants */
    raid: string;
    /** what Warcraft Logs says, null = nothing to show for this raid */
    logs?: RaidLogs | null;
    gear: SetupGear | null; history: SetupHistory | null;
    /** a night of "Verlauf" was set by hand - load the history again */
    onHistoryChanged?: () => void;
    /** why the proposal put them here, in the page's words */
    reasons: string[];
    extra: string[]; onExtra?: (role: "tank" | "healer", on: boolean) => void;
    lead?: SlotLead;
    onCopied: (ok: boolean) => void;
    open: Record<string, boolean>; onToggle: (key: string) => void;
}) {
    const t = useT();
    const fold = (key: string) => ({ open: !!open[key], onToggle: () => onToggle(key) });

    // an open "not in log" night counts as bench for now, but nobody saw the raider there: not their last raid
    const lastNight = history?.nights.find((n) => n.attended && !isOpenNotInLog(n));
    const lastLoot = history?.loot?.items[0];
    const openNights = history?.canEdit ? history.nights.filter(isOpenNotInLog).length : 0;
    const historyGist = !history ? "…" : [
        openNights ? t("setup.panel.historyOpen", { count: openNights }) : "",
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

    const mine = logsOf(logs, p);

    return (
        <div className="rdr-folds">
            {logs && (mine.own || mine.others.length > 0) && (
                <Fold title={t("setup.logs.fold")} gist={logsGist(t, logs, mine.own)} {...fold("logs")}>
                    <LogsDetails logs={logs} p={p} />
                </Fold>
            )}
            <Fold title={t("setup.panel.history")} gist={historyGist} {...fold("history")}>
                {history ? <History history={history} name={p.character} onChanged={onHistoryChanged} /> : <p className="rdr-muted">…</p>}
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
