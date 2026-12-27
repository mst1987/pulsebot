// The raider panel's facts as a fixed table - the same cells in the same order for
// every raider, so a raid lead finds each one without reading - and what the raider
// brings into the raid, with whether anybody else does.
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { SetupAttendance, SetupConfirmation, SetupPerson, StoredSetup } from "../../../../api";
import type { SetupHistory } from "../../../../api/events/setupGear";
import type { VermerkNote, VermerkShort } from "../../../../api/roster/vermerke";
import WowIcon from "../../../../components/ui/icons/WowIcon";
import LevelMark from "../../../../components/vermerke/LevelMark";
import NoteList from "../../../../components/vermerke/NoteList";
import { reasonSummary, vermerkeHref } from "../../../../components/vermerke/markText";
import { useT } from "../../../../i18n";
import { formatDayDate, formatDayMonth } from "../../../../lib/format";
import { attendanceTone, benchText, dateTime, markedStatus, raidIdText, statusWord } from "../setupText";
import { othersWith, type Tone } from "./raiderInfo";

/** One cell: label, value, and the rest of it in the tooltip. */
function Fact({ label, tone = "", tip, tipSub, children }: { label: string; tone?: Tone | "muted"; tip?: string; tipSub?: string; children: ReactNode }) {
    return (
        <div data-tip={tip} data-tip-sub={tipSub}>
            <dt>{label}</dt>
            <dd className={tone ? `rdr-${tone}` : undefined}>{children}</dd>
        </div>
    );
}

const ATTENDANCE_TONE: Record<string, Tone> = { ok: "", mid: "warn", bad: "bad" };

export type Place = { group: number } | "bench" | "pool";

export function RaiderFacts({ p, place, confirmation, attendance, signup, history, historyFailed, vermerk, vermerkNotes, mayVermerke, canOpenVermerke }: {
    p: SetupPerson; place: Place; confirmation?: SetupConfirmation;
    /** undefined = nothing counted for them */
    attendance: SetupAttendance | undefined;
    signup?: { at: number; comment: string };
    history: SetupHistory | null; historyFailed: boolean;
    vermerk?: VermerkShort; vermerkNotes?: VermerkNote[]; mayVermerke: boolean; canOpenVermerke: boolean;
}) {
    const t = useT();
    const none = <span className="rdr-muted">{t("setup.panel.none")}</span>;
    const bench = benchText(attendance);
    const raidId = raidIdText(p.raidIdTaken);
    const signoffs = history?.signoffs || [];
    const missed = (attendance?.missed || []).slice(0, 5).map((m) => `${formatDayMonth(m.startTime * 1000)} ${m.title}`).join("\n");
    const reasons = vermerk ? reasonSummary(t, vermerk.reasons || {}) : "";
    return (
        <>
            <dl className="rdr-facts">
                <Fact
                    label={t("setup.panel.signup")} tone={confirmation === "declined" ? "bad" : markedStatus(p.status) ? "warn" : ""}
                    tip={confirmation === "declined" && p.declinedAt ? t("setup.slot.declinedOn", { date: dateTime(p.declinedAt) }) : undefined}
                >
                    {confirmation ? t(`setup.slot.${confirmation}`) : statusWord(p.status)}
                </Fact>
                <Fact label={t("setup.panel.signedAt")} tip={signup?.at ? t("setup.panel.signedAtTip", { date: dateTime(signup.at) }) : undefined}>
                    {signup?.at ? formatDayDate(signup.at) : none}
                </Fact>
                {attendance && attendance.pct !== null ? (
                    <Fact
                        label={t("setup.person.tip.attendance")} tone={ATTENDANCE_TONE[attendanceTone(attendance.pct)]}
                        tip={t(attendance.link === "manual" ? "setup.person.tip.linkManual" : "setup.person.tip.linkAuto")}
                        tipSub={missed ? t("setup.panel.missed", { list: missed }) : undefined}
                    >
                        <b>{attendance.pct} %</b> {t("setup.panel.ofRaids", { attended: attendance.attended, total: attendance.total })}
                        {attendance.link !== "manual" && <small className="rdr-muted">{t("setup.person.tip.autoBadge")}</small>}
                    </Fact>
                ) : <Fact label={t("setup.person.tip.attendance")} tip={t("setup.person.tip.attendanceNone")}>{none}</Fact>}
                <Fact
                    label={t("setup.panel.lastBench")}
                    tip={bench && attendance ? (attendance.lastBench ? t("setup.person.tip.lastBench", { date: bench }) : t("setup.person.tip.benchNever", { count: attendance.benchNights || 0 })) : undefined}
                >
                    {bench && attendance?.lastBench ? bench : none}
                </Fact>
                <Fact label={t("setup.panel.raidId")} tone={raidId ? "bad" : ""} tip={raidId || undefined} tipSub={raidId ? t("setup.raidId.sub") : undefined}>
                    {t(raidId ? "setup.panel.raidIdTaken" : "setup.panel.raidIdFree")}
                </Fact>
                <Fact label={t("setup.panel.place")}>
                    {place === "pool" ? none : place === "bench" ? t("setup.bench.title") : t("setup.group.title", { index: place.group })}
                </Fact>
                {mayVermerke && (
                    <>
                        <Fact
                            label={t("setup.panel.signoffs")} tone={signoffs.length > 1 ? "warn" : ""} tip={t("setup.panel.signoffsTip")}
                            tipSub={signoffs.slice(0, 5).map((s) => `${formatDayMonth(s.startTime * 1000)} ${s.title}${s.afterSetup ? ` (${t("setup.panel.afterSetup")})` : ""}`).join("\n") || undefined}
                        >
                            {history ? (signoffs.length ? t("setup.panel.signoffsCount", { count: signoffs.length }) : none) : <span className="rdr-muted">{historyFailed ? "?" : "…"}</span>}
                        </Fact>
                        <Fact label={t("vermerke.mark.slotHead")}>
                            {vermerk?.level ? <LevelMark level={vermerk.level} size={15} tipSub={reasons || undefined} /> : none}
                        </Fact>
                    </>
                )}
            </dl>
            {vermerkNotes && vermerkNotes.length > 0 ? (
                <section className="rdr-notes">
                    <h3><span>{t("setup.panel.vermerkWhy")}</span>{canOpenVermerke && <Link to={vermerkeHref(p.userId)}>{t("vermerke.mark.open")}</Link>}</h3>
                    <NoteList notes={vermerkNotes} />
                </section>
            ) : vermerk?.level && (reasons || canOpenVermerke) && (
                <p className="rdr-words">
                    <span>{t("setup.panel.vermerkWhy")}</span><span>{reasons}</span>
                    {canOpenVermerke && <Link to={vermerkeHref(p.userId)}>{t("vermerke.mark.open")}</Link>}
                </p>
            )}
            {signup?.comment && <p className="rdr-words"><span>{t("setup.panel.note")}</span><span>{t("setup.panel.quote", { text: signup.comment })}</span></p>}
        </>
    );
}

/** What they bring: the buff, whether it is only for the group, and how many others in the raid bring it too. */
export function RaiderBrings({ p, setup }: { p: SetupPerson; setup: StoredSetup }) {
    const t = useT();
    const brings = p.brings || [];
    return (
        <section className="rdr-brings">
            <h3>{t("setup.person.tip.brings")}</h3>
            {!brings.length && <p className="rdr-muted">{t("setup.panel.bringsNothing")}</p>}
            {brings.length > 0 && (
                <ul>
                    {brings.map((b) => {
                        const others = othersWith(setup, p.userId, b);
                        return (
                            <li
                                key={`${b.scope}-${b.key}`} data-tip={b.label}
                                data-tip-sub={b.scope === "party" ? t("setup.person.tip.bringsGroup", { count: b.count }) : t("setup.person.tip.bringsRaid")}
                            >
                                <WowIcon name={b.icon} size={22} />
                                <span>{b.label}</span>
                                {b.scope === "party" && <small>{t("setup.person.tip.bringsGroupShort", { count: b.count })}</small>}
                                <span className={`rdr-brings-others${others ? " rdr-muted" : ""}`}>{others ? t("setup.panel.othersToo", { count: others }) : t("setup.panel.nobodyElse")}</span>
                            </li>
                        );
                    })}
                </ul>
            )}
        </section>
    );
}
