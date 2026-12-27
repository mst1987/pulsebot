import type { CSSProperties } from "react";
import type { RaidLogs, SetupAttendance, SetupPerson } from "../../../api";
import { wowIconUrl } from "../../../lib/wow/wowIcon";
import { roleLabel } from "../../../lib/wow/wowNames";
import { useT } from "../../../i18n";
import WowIcon from "../../../components/ui/icons/WowIcon";
import { BenchIcon, CheckIcon, CrownIcon, SignedIcon } from "../../../components/ui/icons/icons";
import { classColorProps } from "../../../components/character/ClassSpec";
import SpecTile from "../SpecTile";
import { attendanceTone, benchText, dateTime, raidIdText, reasonsOf, specText, statusLabel } from "./setupText";
import { SigBadge } from "./Board";
import { LogsPeek } from "./raider/RaiderLogs";
import type { VermerkNote, VermerkShort } from "../../../api/roster/vermerke";
import LevelMark from "../../../components/vermerke/LevelMark";
import NoteList from "../../../components/vermerke/NoteList";
import { reasonSummary } from "../../../components/vermerke/markText";
import type { LeadInstance } from "../../../api/roster/leaders";
import { leadList } from "../../../lib/roster/leaders";

/** The header's attendance — the important number: big percentage, how sure the character link is (check = confirmed, "Auto" = guessed) and a bar. */
function AttendanceHead({ a }: { a: SetupAttendance | undefined }) {
    const t = useT();
    if (!a || a.pct === null) {
        return (
            <div className="se-tip-attn">
                <span className="se-tip-k">{t("setup.person.tip.attendance")}</span>
                <span className="se-tip-sub">{t("setup.person.tip.attendanceNone")}</span>
            </div>
        );
    }
    return (
        <div className="se-tip-attn">
            <span className="se-tip-k">{t("setup.person.tip.attendance")}</span>
            <span className="se-tip-att">
                <b className="se-num">{a.pct} %</b>
                {a.link === "manual"
                    ? <span className="se-tip-link se-tip-linked"><CheckIcon /></span>
                    : <span className="se-tip-link se-tip-auto">{t("setup.person.tip.autoBadge")}</span>}
            </span>
            <span className={`se-tip-bar se-tip-${attendanceTone(a.pct)}`}><i style={{ "--fill": `${a.pct}%` } as CSSProperties} /></span>
        </div>
    );
}

/** The attendance details: how many raids, how sure the character link is, when the raider last stood on the bench. */
function AttendanceDetails({ a }: { a: SetupAttendance | undefined }) {
    const t = useT();
    if (!a) return null;
    const bench = benchText(a);
    if (a.pct === null && !bench) return null;
    return (
        <div className="se-tip-body">
            <span className="se-tip-k">{t("setup.person.tip.attendanceDetails")}</span>
            {a.pct !== null && (
                <span className="se-tip-row" data-tip={t("setup.person.tip.attendanceCount", { attended: a.attended, total: a.total })}>
                    <SignedIcon />{a.attended}/{a.total}
                    {a.link === "manual"
                        ? <span className="se-tip-link se-tip-linked" data-tip={t("setup.person.tip.linkManual")}><CheckIcon /></span>
                        : <span className="se-tip-link se-tip-auto" data-tip={t("setup.person.tip.linkAuto")}>{t("setup.person.tip.autoBadge")}</span>}
                </span>
            )}
            {bench && (
                <span className="se-tip-row" data-tip={a.lastBench ? t("setup.person.tip.lastBench", { date: bench }) : t("setup.person.tip.benchNever", { count: a.benchNights })}>
                    <BenchIcon />{bench}
                </span>
            )}
        </div>
    );
}

/** The instances the person may lead (#1034); with `onChange` the orga may switch them (the drawer, raider/RaiderFolds.tsx). */
export type SlotLead = { instances: LeadInstance[]; ids: string[]; onChange?: (next: string[]) => void; busy?: boolean; editable?: string[] };

/** Notes the peek shows; the panel has all of them. */
const PEEK_NOTES = 3;

/**
 * The peek: a raider's short info beside the line the mouse rests on or the focus is on
 * (SetupEditor.tsx, peek.ts) - read only, with a hint that a click opens the panel with
 * everything and the actions (raider/RaiderPanel.tsx; `removable`: in a group or on the bench, a
 * double click takes them out). Who it is, how often they come, what they bring and why they stand here.
 * The crown beside the name means one thing only (#1036): the raider leads this raid
 * (`p.leader`), the same as the crown at the place on the board.
 */
export function SlotTip({ p, attendance, removable = false, vermerk, vermerkNotes, lead, logs }: {
    p: SetupPerson; attendance: SetupAttendance | undefined | null; removable?: boolean;
    /** the person's note in short (#981) - only in an answer past maySeeShort */
    vermerk?: VermerkShort;
    /** the notes with their text - only with the area "vermerke"; else the short form's words */
    vermerkNotes?: VermerkNote[]; lead?: SlotLead;
    /** what Warcraft Logs says about the raid's bosses (raider/RaiderLogs.tsx) */
    logs?: RaidLogs | null;
}) {
    const t = useT();
    const color = classColorProps(p.classColor);
    const status = statusLabel(p.status);
    const brings = p.brings || [];
    const raidId = raidIdText(p.raidIdTaken);
    const reasons = reasonsOf(p);
    const noteReasons = vermerk ? reasonSummary(t, vermerk.reasons || {}) : "";
    return (
        <aside className="se-tip se-tip-peek" aria-label={t("setup.person.tip.peekAria")}>
            <header className="se-tip-top">
                <SpecTile iconUrl={p.specIcon ? wowIconUrl(p.specIcon, 36) : undefined} classColor={p.classColor} />
                <div className="se-tip-who">
                    <span className="se-tip-nameline">
                        <span className={`se-tip-name ${color.className || ""}`} style={color.style}>{p.character}</span>
                        {p.leader && <span className="se-tip-lead" role="img" aria-label={t("setup.leader.is")} data-tip={t("setup.leader.is")} data-tip-sub={t("setup.leader.isSub")}><CrownIcon /></span>}
                    </span>
                    <span className="se-tip-sub">
                        <span>{[specText(p), p.role ? roleLabel(p.role) : "", p.main === false ? t("setup.person.offSpec") : ""].filter(Boolean).join(" · ")}</span>
                        {p.name && <span>@{p.name}</span>}
                        {/* the same field and word as on the line ("Vielleicht", "Spät", "Bank") */}
                        {status && <SigBadge status={p.status} />}
                    </span>
                </div>
                {attendance !== null && <AttendanceHead a={attendance} />}
            </header>
            <LogsPeek logs={logs} p={p} />
            <div className="se-tip-col">
                {!!p.declinedAt && <p className="se-tip-declined">{t("setup.slot.declinedOn", { date: dateTime(p.declinedAt) })}</p>}
                {raidId && <p className="se-tip-raidid" data-tip-sub={t("setup.raidId.sub")}>{raidId}</p>}
                {brings.length > 0 && (
                    <div className="se-tip-body">
                        <span className="se-tip-k">{t("setup.person.tip.brings")}</span>
                        <div className="se-tip-buffs">
                        {brings.map((b) => (
                            <span
                                key={`${b.scope}-${b.key}`} className="se-tip-buff"
                                data-tip={b.label}
                                data-tip-sub={b.scope === "party" ? t("setup.person.tip.bringsGroup", { count: b.count }) : t("setup.person.tip.bringsRaid")}
                            >
                                <WowIcon name={b.icon} size={22} />
                                <span>
                                    {b.label}
                                    {b.scope === "party" && <small>{t("setup.person.tip.bringsGroupShort", { count: b.count })}</small>}
                                </span>
                            </span>
                        ))}
                        </div>
                    </div>
                )}
            </div>
            <div className="se-tip-col">
                {vermerk?.level && (
                    <div className="se-tip-body se-tip-vermerk">
                        <span className="se-tip-k">{t("vermerke.mark.slotHead")}</span>
                        {vermerkNotes && vermerkNotes.length > 0 ? <NoteList notes={vermerkNotes} max={PEEK_NOTES} /> : (
                            <span className="se-tip-vermerk-line">
                                <LevelMark level={vermerk.level} size={15} tipSub={noteReasons || undefined} />
                                {noteReasons && <span className="se-tip-vermerk-reasons">{noteReasons}</span>}
                            </span>
                        )}
                    </div>
                )}
                {reasons.length > 0 && (
                    <div className="se-tip-body">
                        <span className="se-tip-k">{t("setup.person.tip.why")}</span>
                        <ul className="se-tip-reasons">{reasons.map((r) => <li key={r}>{r}</li>)}</ul>
                    </div>
                )}
            </div>
            <div className="se-tip-col">
                {lead && lead.ids.length > 0 && (
                    <div className="se-tip-body">
                        <span className="se-tip-k" data-tip={t("setup.leader.canLead")} data-tip-sub={t("setup.leader.canLeadSub")}>{t("setup.leader.canLead")}</span>
                        <span className="se-tip-row"><CrownIcon />{leadList(lead.instances, lead.ids)}</span>
                    </div>
                )}
                {attendance !== null && <AttendanceDetails a={attendance} />}
            </div>
            <p className="se-tip-peekhint">{t(removable ? "setup.person.tip.peekHintPlaced" : "setup.person.tip.peekHint")}</p>
        </aside>
    );
}
