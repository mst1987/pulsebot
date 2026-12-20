// "Spieldaten" (docs/game-data-watch.md): the daily check of the game data
// sources against what the bot ships. Full admins only - the menu entry, the
// route guard in App.tsx and, for real, the API (adminOnly).
//
// One line on top (last and next run, "Jetzt prüfen", the report channel), then
// the newest report as the one main element: a table of the sources, the hits
// grouped by the area of ours they touch, versions and open data PRs. Older
// reports are a compact list that opens one at a time. Colour only for an
// error and for something new.
import { useState, type ReactNode } from "react";
import {
    getDiscordServers, getGameData, runGameData, saveGameDataChannel,
    type ApiError, type GameDataReport, type GameDataSource, type GameDataView, type TextChannel,
} from "../../api";
import { useApi } from "../../hooks/useApi";
import { useTableSort } from "../../lib/ui/tableSort";
import AsyncView from "../../components/ui/layout/AsyncView";
import PageHead from "../../components/ui/layout/PageHead";
import RaidLoader from "../../components/ui/layout/RaidLoader";
import DataTable, { type Column } from "../../components/ui/table/DataTable";
import { Button } from "../../components/ui/Button";
import { ChevronDownIcon, ChevronRightIcon, ExternalIcon, RefreshIcon } from "../../components/ui/icons/icons";
import { ChannelPicker } from "../../components/settings/settingsUi";
import { useToast } from "../../components/shell/Jobs";
import { useT } from "../../i18n";
import { formatDate, formatDateTime } from "../../lib/format";
import { backupAgo } from "../../lib/system/backupFormat";
import {
    STATUS_RANK, areaGroups, errorCount, hitCount, lineParts, otherCount, processedDays, raidplanTree, sourceRank,
    staleVersions, toMs, type AreaGroup, type AreaHit,
} from "../../lib/system/gameDataFormat";
import "../../styles/system.css";

type T = ReturnType<typeof useT>;

/** A known source by name, an unknown one as its id. */
function sourceName(t: T, id: string): string {
    const key = `system.gameData.source.${id}`;
    const name = t(key);
    return name === key ? id : name;
}

function areaName(t: T, area: string): string {
    const key = `system.gameData.area.${area}`;
    const name = t(key);
    return name === key ? area : name;
}

function Ext({ href, children, className = "" }: { href: string; children: ReactNode; className?: string }) {
    if (!href) return <>{children}</>;
    return (
        <a className={`sy-gd-ext ${className}`.trim()} href={href} target="_blank" rel="noreferrer noopener">
            {children}
            <ExternalIcon />
        </a>
    );
}

function Status({ status }: { status: string }) {
    const t = useT();
    const known = status in STATUS_RANK;
    const tone = status === "error" ? "sy-gd-bad" : status === "changed" ? "sy-gd-new" : "sy-gd-quiet";
    return <span className={tone}>{known ? t(`system.gameData.status.${status}`) : status}</span>;
}

/** The summary of a report in words: errors, hits, points without a match - or "nothing new". */
function Summary({ report }: { report: GameDataReport }) {
    const t = useT();
    const errors = errorCount(report);
    const hits = hitCount(report);
    const other = otherCount(report);
    const stale = staleVersions(report).length;
    const rest: string[] = [];
    if (hits) rest.push(t("system.gameData.sum.hits", { count: hits }));
    if (other) rest.push(t("system.gameData.sum.other", { count: other }));
    if (stale) rest.push(t("system.gameData.sum.versions", { count: stale }));
    if (report.openPrs?.length) rest.push(t("system.gameData.sum.prs", { count: report.openPrs.length }));
    // posted: false = the post to the channel failed (null = no channel, not a fault)
    const notPosted = report.posted === false && (
        <span className="sy-gd-bad" data-tip={t("system.gameData.notPostedTip")}>{t("system.gameData.notPosted")}</span>
    );
    if (!errors && !rest.length) {
        return (
            <span>
                <span className="sy-gd-quiet">{t("system.gameData.sum.quiet")}</span>
                {notPosted && <> · {notPosted}</>}
            </span>
        );
    }
    return (
        <span>
            {errors > 0 && <span className="sy-gd-bad">{t("system.gameData.sum.errors", { count: errors })}</span>}
            {errors > 0 && rest.length > 0 && " · "}
            {rest.join(" · ")}
            {notPosted && <> · {notPosted}</>}
        </span>
    );
}

type SourceKey = "source" | "status" | "processed";
const SOURCE_SORTS: Record<SourceKey, "asc" | "desc"> = { source: "asc", status: "asc", processed: "desc" };

function SourceTable({ report, processed }: { report: GameDataReport; processed: Record<string, string> }) {
    const t = useT();
    const sort = useTableSort<SourceKey>("system-gamedata-sources-sort", SOURCE_SORTS, "source");
    const columns: Column<GameDataSource, SourceKey>[] = [
        {
            id: "source", label: t("system.gameData.col.source"), sortKey: "source", className: "sy-gd-src",
            cell: (s) => <Ext href={s.url}>{sourceName(t, s.id)}</Ext>,
        },
        { id: "status", label: t("system.gameData.col.status"), sortKey: "status", className: "sy-gd-status", cell: (s) => <Status status={s.status} /> },
        { id: "detail", label: t("system.gameData.col.detail"), className: "sy-gd-detail", cell: (s) => s.detail || <span className="sy-gd-quiet">–</span> },
    ];
    // Only a source the data routine works on has a day; without any the column is left out.
    if (Object.keys(processed).length) {
        columns.push({
            id: "processed", label: t("system.gameData.col.processed"), sortKey: "processed", className: "sy-gd-processed",
            // On a phone the table stacks without its head, so the cell names itself there.
            cell: (s) => (processed[s.id]
                ? <><span className="sy-gd-cell-label">{t("system.gameData.col.processed")} </span>{formatDate(toMs(processed[s.id]))}</>
                : <span className="sy-gd-quiet">–</span>),
        });
    }
    return (
        <DataTable
            rows={report.sources || []}
            columns={columns}
            rowKey={(s) => s.id}
            sort={sort}
            sortValue={(s, key) => (key === "source" ? sourceRank(s.id) : key === "processed" ? processed[s.id] || "" : STATUS_RANK[s.status] ?? 9)}
            className="idx sy-gd-sources"
            empty={<p className="hint sy-empty">{t("system.gameData.noSources")}</p>}
        />
    );
}

/** One hit: the line (a feed entry's description below it) and where it came from. */
function HitLines({ hits }: { hits: AreaHit[] }) {
    const t = useT();
    return (
        <ul className="sy-gd-lines">
            {hits.map((h, i) => {
                const { main, sub } = lineParts(h.line, h.item);
                return (
                    <li key={`${h.item.source}-${h.item.date}-${i}`}>
                        <span className="sy-gd-line">
                            {main}
                            {sub && <span className="sy-gd-desc">{sub}</span>}
                        </span>
                        <Ext href={h.item.url} className="sy-gd-origin">
                            {formatDate(toMs(h.item.date))} · {sourceName(t, h.item.source)}
                        </Ext>
                    </li>
                );
            })}
        </ul>
    );
}

/** Up to this many raid-plan hits every boss starts open; above it all start closed. */
const RAIDPLAN_OPEN_MAX = 8;

/** The raid-plan hits by instance, each boss a row with its count that opens its lines. */
function RaidplanTree({ report }: { report: GameDataReport }) {
    const t = useT();
    const tree = raidplanTree(report);
    const total = tree.reduce((n, r) => n + r.count, 0);
    const [open, setOpen] = useState<Set<string>>(() => new Set(total <= RAIDPLAN_OPEN_MAX
        ? tree.flatMap((r) => r.bosses.map((b) => `${r.raid}\n${b.boss}`)) : []));
    const toggle = (key: string) => setOpen((prev) => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key); else next.add(key);
        return next;
    });
    return (
        <div className="sy-gd-tree">
            {tree.map((r) => (
                <div key={r.raid} className="sy-gd-raid">
                    <h5 className="sy-gd-raid-head">
                        {r.raid || t("system.gameData.noGroup")}
                        <span className="sy-gd-fig">{t("system.gameData.lines", { count: r.count })}</span>
                    </h5>
                    <ul className="sy-gd-bosses">
                        {r.bosses.map((b) => {
                            const key = `${r.raid}\n${b.boss}`;
                            const isOpen = open.has(key);
                            return (
                                <li key={key} className={isOpen ? "is-open" : ""}>
                                    <button
                                        type="button"
                                        className="sy-gd-boss"
                                        aria-expanded={isOpen}
                                        data-tip={t("system.gameData.bossTip")}
                                        onClick={() => toggle(key)}
                                    >
                                        {isOpen ? <ChevronDownIcon /> : <ChevronRightIcon />}
                                        <span className="sy-gd-boss-name">{b.boss || t("system.gameData.general")}</span>
                                        <span className="sy-gd-fig">{t("system.gameData.lines", { count: b.hits.length })}</span>
                                    </button>
                                    {isOpen && <HitLines hits={b.hits} />}
                                </li>
                            );
                        })}
                    </ul>
                </div>
            ))}
        </div>
    );
}

function AreaList({ group, report }: { group: AreaGroup; report: GameDataReport }) {
    const t = useT();
    return (
        <section className="sy-gd-area">
            <h4 className="sy-gd-area-head">
                {areaName(t, group.area)}
                <span className="sy-gd-fig">{t("system.gameData.lines", { count: group.hits.length })}</span>
            </h4>
            {group.area === "raidplan" ? <RaidplanTree report={report} /> : <HitLines hits={group.hits} />}
        </section>
    );
}

/** The body of one report: sources, hits by area, "Sonstiges", versions and open PRs. */
function ReportBody({ report, current }: { report: GameDataReport; current?: Record<string, string> }) {
    const t = useT();
    const groups = areaGroups(report);
    const other = otherCount(report);
    const versions = report.versions || [];
    const prs = report.openPrs || [];
    return (
        <div className="sy-gd-body">
            <SourceTable report={report} processed={processedDays(report, current)} />
            {groups.length > 0 && (
                <div className="sy-gd-areas">
                    {groups.map((g) => <AreaList key={g.area} group={g} report={report} />)}
                </div>
            )}
            {other > 0 && <p className="sy-gd-other">{t("system.gameData.other", { count: other })}</p>}
            {(versions.length > 0 || prs.length > 0) && (
                <dl className="sy-gd-facts">
                    {versions.length > 0 && (
                        <>
                            <dt>{t("system.gameData.versions")}</dt>
                            <dd>
                                <ul>
                                    {versions.map((v) => {
                                        const stale = !!v.latest && v.latest !== v.ours;
                                        return (
                                            <li key={v.source}>
                                                <Ext href={v.url}>{sourceName(t, v.source)}</Ext>{" "}
                                                <code>{v.ours || "–"}</code> → <code className={stale ? "sy-gd-new" : ""}>{v.latest || "–"}</code>{" "}
                                                <span className={stale ? "sy-gd-new" : "sy-gd-quiet"}>
                                                    {stale ? t("system.gameData.versionNew") : t("system.gameData.versionSame")}
                                                </span>
                                            </li>
                                        );
                                    })}
                                </ul>
                            </dd>
                        </>
                    )}
                    {prs.length > 0 && (
                        <>
                            <dt>{t("system.gameData.prs", { count: prs.length })}</dt>
                            <dd>
                                <ul>
                                    {prs.map((p) => (
                                        <li key={p.number}>
                                            <Ext href={p.url}><span className="sy-gd-prnum">#{p.number}</span> {p.title}</Ext>
                                        </li>
                                    ))}
                                </ul>
                            </dd>
                        </>
                    )}
                </dl>
            )}
        </div>
    );
}

function trigger(t: T, report: GameDataReport): string {
    return report.trigger === "manual" ? t("system.gameData.manual") : t("system.gameData.scheduled");
}

function OlderReports({ reports }: { reports: GameDataReport[] }) {
    const t = useT();
    const [open, setOpen] = useState("");
    if (!reports.length) return null;
    return (
        <section className="sy-section">
            <h3 className="sy-gd-h">{t("system.gameData.older", { count: reports.length })}</h3>
            <ul className="sy-gd-older">
                {reports.map((r) => {
                    const isOpen = open === r.id;
                    return (
                        <li key={r.id} className={isOpen ? "is-open" : ""}>
                            <button type="button" className="sy-gd-older-row" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? "" : r.id)}>
                                <span className="sy-gd-older-at">{formatDateTime(toMs(r.at))}</span>
                                <Summary report={r} />
                                <span className="sy-gd-quiet sy-gd-older-trigger">{trigger(t, r)}</span>
                            </button>
                            {isOpen && <ReportBody report={r} />}
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}

/** The run shown next to the button; a failed run and the saved channel are toasts like every action result. */
type RunState = "idle" | "running" | "done" | "busy";

/** Every channel of every server the bot is on; with more than one server the category names the server too. */
function allChannels(guilds: { name: string; channels: TextChannel[] }[]): TextChannel[] {
    if (guilds.length <= 1) return guilds[0]?.channels || [];
    return guilds.flatMap((g) => (g.channels || []).map((c) => ({ ...c, category: c.category ? `${g.name} · ${c.category}` : g.name })));
}

function TopLine({ view, onView }: { view: GameDataView; onView: (next: GameDataView) => void }) {
    const t = useT();
    const toast = useToast();
    const [run, setRun] = useState<RunState>("idle");
    const [saving, setSaving] = useState(false);
    const servers = useApi(() => getDiscordServers(), []);
    const channels = allChannels(servers.data?.guilds || []);
    const now = Date.now();
    const last = toMs(view.lastRun);
    const next = toMs(view.nextRun);

    const start = async () => {
        setRun("running");
        try {
            const result = await runGameData();
            if (result.busy) {
                setRun("busy");
                return;
            }
            onView(result.view);
            setRun("done");
        } catch (err) {
            setRun("idle");
            toast(t("system.gameData.runFailed", { error: (err as ApiError)?.message || String(err) }), "err");
        }
    };

    // Without the bot's channel list the picker is a text field: keep the typed
    // ID as a draft and save it when the field is left, not on every key.
    const [draft, setDraft] = useState<string | null>(null);
    const pick = async (channelId: string) => {
        setDraft(null);
        if ((channelId || null) === (view.channelId || null)) return;
        setSaving(true);
        try {
            onView(await saveGameDataChannel(channelId || null));
            toast(t("system.gameData.saved"));
        } catch (err) {
            toast(t("system.gameData.saveFailed", { error: (err as ApiError)?.message || String(err) }), "err");
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="sy-gd-top">
            <dl className="sy-gd-runs">
                <div>
                    <dt>{t("system.gameData.lastRun")}</dt>
                    <dd>{last ? <span data-tip={formatDateTime(last)}>{backupAgo(last, now)}</span> : t("system.gameData.never")}</dd>
                </div>
                <div>
                    <dt>{t("system.gameData.nextRun")}</dt>
                    <dd>{next ? formatDateTime(next) : <span data-tip={t("system.gameData.noScheduleTip", { schedule: view.schedule })}>{t("system.gameData.noSchedule")}</span>}</dd>
                </div>
            </dl>
            <div className="sy-gd-run">
                <Button
                    variant="run"
                    icon={<RefreshIcon />}
                    running={run === "running"}
                    onClick={start}
                    data-tip={t("system.gameData.runTip")}
                >
                    {t("system.gameData.run")}
                </Button>
                <span className="sy-gd-runstate" role="status" aria-live="polite">
                    {run === "running" && t("system.gameData.running")}
                    {run === "done" && t("system.gameData.done")}
                    {run === "busy" && <span className="sy-gd-new">{t("system.gameData.busy")}</span>}
                </span>
            </div>
            <div className="sy-gd-channel" onBlur={() => draft !== null && void pick(draft.trim())}>
                <label htmlFor="sy-gd-channel">{t("system.gameData.channel")}</label>
                {servers.loading ? <span className="sy-gd-quiet">…</span> : <ChannelPicker
                    id="sy-gd-channel"
                    value={draft ?? view.channelId ?? ""}
                    channels={channels}
                    onChange={(next) => (channels.length ? void pick(next) : setDraft(next))}
                    placeholder={t("system.gameData.noChannel")}
                />}
                <span className="sy-gd-runstate" role="status" aria-live="polite">
                    {saving && t("system.gameData.saving")}
                </span>
            </div>
        </div>
    );
}

function ViewBody({ view, onView }: { view: GameDataView; onView: (next: GameDataView) => void }) {
    const t = useT();
    const [newest, ...older] = view.reports || [];
    return (
        <>
            <TopLine view={view} onView={onView} />
            {newest ? (
                <section className="sy-section sy-gd-main">
                    <h3 className="sy-gd-h">
                        {t("system.gameData.reportOf", { date: formatDateTime(toMs(newest.at)) })}
                        <span className="sy-gd-fig">{trigger(t, newest)} · <Summary report={newest} /></span>
                    </h3>
                    <ReportBody report={newest} current={view.processedThrough} />
                </section>
            ) : (
                <p className="hint sy-empty">{t("system.gameData.empty")}</p>
            )}
            <OlderReports reports={older} />
        </>
    );
}

function loadError(t: T, err: ApiError) {
    const missing = err.code === "not_found" || err.code === "http_404";
    return <div className="empty">{missing ? t("system.gameData.missing") : t("system.gameData.loadFailed", { error: err.message })}</div>;
}

export default function GameDataPage() {
    const t = useT();
    const state = useApi(() => getGameData(), []);
    return (
        <div className="sy-page sy-gd">
            <PageHead
                icon="catalog"
                tone="system"
                kicker={t("system.kicker")}
                title={t("system.gameData.title")}
                meta={state.data && <span>{t("system.gameData.schedule", { schedule: state.data.schedule || "07:00 Europe/Berlin" })}</span>}
            />
            <AsyncView state={state} loading={<RaidLoader text={t("system.gameData.loading")} />} error={(err) => loadError(t, err)}>
                {(view) => <ViewBody view={view} onView={state.setData} />}
            </AsyncView>
        </div>
    );
}
