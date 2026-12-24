// How a raider did on this raid's bosses in the last four weeks, from Warcraft Logs
// (src/services/setup/raiderLogs.js on the server): the boss row in the tooltip (SlotTip.tsx)
// and the table with the links in the panel (RaiderFolds.tsx). The colours are Warcraft Logs' own.
import type { CharacterLogs, RaidLogs, SetupPerson } from "../../../../api";
import "../../../../styles/parse-colors.css";
import { classColorProps } from "../../../../components/character/ClassSpec";
import WowIcon from "../../../../components/ui/icons/WowIcon";
import { useT } from "../../../../i18n";
import { formatDateTime, formatDayMonth } from "../../../../lib/format";
import { specLabel } from "../../../../lib/wow/wowNames";
import { parseClass, standing, whyNone } from "./raiderLogsText";
import { logsOf } from "./useRaidLogs";

/** Other characters the tooltip lists; the panel has all of them. */
const OTHERS_SHOWN = 3;

/** The person's other characters: spec, name, how many of the bosses they have. */
function OtherChars({ others, bosses, max, linked = false }: { others: CharacterLogs[]; bosses: number; max?: number; linked?: boolean }) {
    const t = useT();
    if (!others.length) return null;
    const shown = max ? others.slice(0, max) : others;
    const more = others.length - shown.length;
    return (
        <div className="se-logs-others">
            <span className="se-tip-k">{t("setup.logs.others")}</span>
            <ul>
                {shown.map((c) => {
                    const color = classColorProps(c.classColor);
                    return (
                        <li key={c.character}>
                            <WowIcon name={c.specIcon || "inv_misc_questionmark"} size={18} alt={specLabel(c.spec, c.specLabel)} />
                            {linked
                                ? <a className={color.className} style={color.style} href={c.url} target="_blank" rel="noopener noreferrer">{c.character}</a>
                                : <span className={color.className} style={color.style}>{c.character}</span>}
                            <span className="se-logs-standing">{standing(t, c, bosses)}</span>
                        </li>
                    );
                })}
            </ul>
            {more > 0 && <span className="se-logs-note">{t("setup.logs.moreOthers", { count: more })}</span>}
        </div>
    );
}

/** The tooltip's block: every boss of the raid as its picture with the best value under it, a boss not killed greyed out. */
export function LogsPeek({ logs, p }: { logs: RaidLogs | null | undefined; p: SetupPerson }) {
    const t = useT();
    const { own, others } = logsOf(logs, p);
    if (!logs || (!own && !others.length)) return null;
    const total = logs.bosses.length;
    return (
        <section className="se-logs" aria-label={t("setup.logs.title", { raid: logs.title })}>
            <div className="se-logs-head">
                <span className="se-tip-k">{t("setup.logs.title", { raid: logs.title })}</span>
                {own?.lastAt && <span className="se-logs-note">{t("setup.logs.last", { date: formatDayMonth(own.lastAt) })}</span>}
            </div>
            {own?.state === "ok" && (
                <>
                    <ul className={`se-logs-row${total > 8 ? " se-logs-row-7" : ""}`}>
                        {logs.bosses.map((b, i) => {
                            const best = own.best[i];
                            return (
                                <li key={b.name} className={best === null ? "se-logs-open" : undefined}>
                                    {b.icon ? <img src={b.icon} alt={b.name} width={32} height={32} /> : <span className="se-logs-word">{b.name}</span>}
                                    <b className={best === null ? undefined : parseClass(best)}>{best ?? "–"}</b>
                                </li>
                            );
                        })}
                    </ul>
                    <span className="se-logs-note">{t("setup.logs.killed", { killed: own.killed, total })} · {t("setup.logs.number", { metric: own.metric.toUpperCase() })}</span>
                </>
            )}
            {own && own.state !== "ok" && <span className="se-logs-why">{whyNone(t, own)}</span>}
            <OtherChars others={others} bosses={total} max={OTHERS_SHOWN} />
        </section>
    );
}

/** The panel's section: the bosses as a table, the raids behind them with their logs, the character's page. */
export function LogsDetails({ logs, p }: { logs: RaidLogs; p: SetupPerson }) {
    const t = useT();
    const { own, others } = logsOf(logs, p);
    const total = logs.bosses.length;
    return (
        <>
            {own?.state === "ok" && (
                <>
                    <table className="rdr-logs">
                        <caption className="sr-only">{t("setup.logs.title", { raid: logs.title })}</caption>
                        <thead><tr><th scope="col">{t("setup.logs.boss")}</th><th scope="col">{t("setup.logs.kills")}</th><th scope="col">{own.metric.toUpperCase()} %</th></tr></thead>
                        <tbody>
                            {logs.bosses.map((b, i) => {
                                const best = own.best[i];
                                return (
                                    <tr key={b.name} className={best === null ? "is-open" : undefined}>
                                        <th scope="row">{b.icon && <img src={b.icon} alt="" width={22} height={22} loading="lazy" />}<span>{b.name}</span></th>
                                        <td>{own.kills[i] || "–"}</td>
                                        <td>{best === null ? "–" : <b className={parseClass(best)}>{best}</b>}</td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                    <div className="rdr-part">
                        <h4>{t("setup.logs.raids")}</h4>
                        <ul className="rdr-list">
                            {own.raids.map((r) => (
                                <li key={r.url}>
                                    <span className="rdr-list-date">{formatDayMonth(r.at)}</span>
                                    <span className="rdr-list-name">{t("setup.logs.killedOf", { killed: r.killed, total })}</span>
                                    <span className="rdr-muted" data-tip={t("setup.logs.averageSub", { metric: own.metric.toUpperCase() })}>{t("setup.logs.average")} <b className={parseClass(r.average)}>{r.average}</b></span>
                                    <a href={r.url} target="_blank" rel="noopener noreferrer">{t("setup.logs.log")}</a>
                                </li>
                            ))}
                        </ul>
                    </div>
                </>
            )}
            {own && own.state !== "ok" && <p className="rdr-muted">{whyNone(t, own)}</p>}
            <OtherChars others={others} bosses={total} linked />
            {own && (
                <p className="rdr-logs-foot">
                    <a href={own.url} target="_blank" rel="noopener noreferrer">{t("setup.logs.open")}</a>
                    {own.fetchedAt && <span className="rdr-muted">{t("setup.logs.asOf", { date: formatDateTime(own.fetchedAt), days: logs.days })}</span>}
                </p>
            )}
        </>
    );
}
