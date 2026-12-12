import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
    deleteEventSeries, getEventSeries, previewEventSeries, runEventSeries, saveEventSeries,
    type ApiError, type EventSeriesData, type EventSeriesInput, type SeriesCategory, type SeriesDate, type SeriesEntry, type SeriesPreview } from "../api";
import { useApi } from "../hooks/useApi";
import { useContentVersion } from "../hooks/useContentVersion";
import AsyncView from "../components/ui/layout/AsyncView";
import { useCollectionEditor } from "../lib/ui/collectionEditor";
import { usePersistedState } from "../lib/ui/persistedState";
import {
    NO_FILTER, WEEKDAYS, channelOf, dateLine, dayLabel, draftOf, editTarget, filterCategories, filterOptions, lastCreatedLine, newSeriesKey, nextDate, previewQuery,
    seriesProblems, seriesRaids, seriesRuns, stateBadge, toggleSkip, toggleWeekday, weekdayLong, weekdayShort, type SeriesFilter } from "../lib/raids/eventSeries";
import { raidLabel } from "../lib/wow/raidIcons";
import { tParts, useT } from "../i18n";
import { useToast } from "../components/shell/Jobs";
import { Modal, useConfirm } from "../components/ui/overlay/Modal";
import { Button, IconButton } from "../components/ui/Button";
import PageHead from "../components/ui/layout/PageHead";
import Badge from "../components/ui/Badge";
import RaidLoader from "../components/ui/layout/RaidLoader";
import NamingBadge from "../components/channels/NamingBadge";
import { SwitchRow } from "../components/raid/RaidFields";
import Switch from "../components/ui/form/Switch";
import RaidIcon from "../components/raid/RaidIcon";
import SeriesFilterBar from "../components/raid/SeriesFilterBar";
import { PenIcon, PlusIcon, RefreshIcon, SaveIcon, TrashIcon, WarnIcon } from "../components/ui/icons/icons";
import "../styles/series.css";

// Wiederkehrende Events (#289): per event category its series — several raid
// leaders may each have their own —, one compact line each:
// "Mi 19:30 · SSC + TK 25er · 6 Tage vorher", who leads it and, on the right, the
// next date with what will happen to it ("wird am Do 17.09. um 19:30 angelegt" or
// "angelegt am … als #…"). Everything else sits in the modal (?edit=<series>),
// which previews the next four dates with the channel each would get, so the
// logic is visible before anything is saved. The scheduler is src/web/events/eventSeries.js.
// Each row leads with the raid picture of its template (an own upload, else Blizzard's zone art), and
// a filter line above the list narrows it once there are more series than fit at a glance.

const ICON = "raids";

/** The name of a leader as the page lists them, else the id. */
const leaderName = (data: EventSeriesData, id: string) => (data.leaders.find((l) => l.id === id) || { name: "" }).name || id;

function DateRow({ o, draft, canWrite, onSkip, onRetry }: {
    o: SeriesDate;
    draft: EventSeriesInput | null;
    canWrite: boolean;
    onSkip?: (date: string) => void;
    onRetry?: (date: string) => void;
}) {
    const t = useT();
    const badge = stateBadge(o.state);
    const channel = channelOf(o);
    // Only a date that has not happened yet can be skipped (or un-skipped).
    const skippable = !!draft && ["planned", "due", "skipped", "off"].includes(o.state);
    const retry = canWrite && onRetry && (o.state === "failed" || o.state === "interrupted");
    return (
        <li className={`sr-date sr-st-${o.state}`}>
            <div className="sr-when">
                <span className="sr-day">{dayLabel(o.date)}</span>
                <Badge tone={badge.tone || undefined}>{badge.label}</Badge>
            </div>
            <div className="sr-what">
                {channel && (
                    <div className="sr-channel">
                        <span className="mono">#{channel}</span>
                        {o.naming && <NamingBadge naming={o.naming} short />}
                    </div>
                )}
                <div className="sr-line">{dateLine(o)}</div>
            </div>
            {retry && <Button size="sm" variant="ghost" onClick={() => onRetry(o.date)}>{t("series.date.retry")}</Button>}
            {skippable && onSkip && (
                <Switch className="sr-skip" label={t("series.date.skip")} tipHead={t("series.date.skipTip")} tip={t("series.date.skipSub")}
                    checked={draft.skipDates.includes(o.date)} onChange={() => onSkip(o.date)} disabled={!canWrite} />
            )}
        </li>
    );
}

function SeriesModal({ category, series, data, canWrite, onChanged, onClose }: {
    category: SeriesCategory;
    /** null = a new series */
    series: SeriesEntry | null;
    data: EventSeriesData;
    canWrite: boolean;
    onChanged: (msg: string, close: boolean) => void;
    onClose: () => void;
}) {
    const t = useT();
    const toast = useToast();
    const ask = useConfirm();
    const [draft, setDraft] = useState<EventSeriesInput>(() => draftOf(series, category.id, data.leaders.length ? data.leaders[0].id : ""));
    const [preview, setPreview] = useState<SeriesPreview | null>(null);
    const [saving, setSaving] = useState(false);
    const [reload, setReload] = useState(0);
    const query = previewQuery(draft);

    useEffect(() => {
        let alive = true;
        const timer = setTimeout(() => {
            previewEventSeries(query)
                .then((p) => { if (alive) setPreview(p); })
                .catch((err: ApiError) => { if (alive) setPreview({ error: err.message, summary: "", upcoming: [], template: null }); });
        }, 250);
        return () => { alive = false; clearTimeout(timer); };
    }, [query, reload]);

    const patch = (fields: Partial<EventSeriesInput>) => setDraft((d) => ({ ...d, ...fields }));
    const defaultTemplate = category.template;
    const leaders = data.leaders.some((l) => l.id === draft.leaderId) ? data.leaders : [{ id: draft.leaderId, name: "" }, ...data.leaders];
    const raidHelper = category.source !== "eventhelper";

    const save = async () => {
        setSaving(true);
        try {
            const r = await saveEventSeries(draft);
            onChanged(r.message, true);
        } catch (err) {
            toast((err as ApiError).message, "err");
        } finally {
            setSaving(false);
        }
    };

    const remove = async () => {
        if (!series) return;
        if (!(await ask({ title: t("series.modal.deleteTitle"), text: t("series.modal.deleteText"), action: t("common.delete") }))) return;
        try {
            const r = await deleteEventSeries(category.id, series.id);
            onChanged(r.message, true);
        } catch (err) {
            toast((err as ApiError).message, "err");
        }
    };

    const retry = async (date: string) => {
        if (!series) return;
        try {
            const r = await runEventSeries({ categoryId: category.id, id: series.id, retryDate: date });
            onChanged(r.message, false);
            setPreview(null);
            setReload((n) => n + 1);
        } catch (err) {
            toast((err as ApiError).message, "err");
        }
    };

    const problem = preview ? preview.error : "";

    return (
        <Modal
            open
            onClose={onClose}
            icon={ICON}
            tone="raids"
            kicker={t(series ? "series.modal.kicker" : "series.modal.kickerNew")}
            title={category.name || t("series.row.unknownCategory")}
            width={720}
            hint={series && canWrite ? <Button variant="danger" size="sm" icon={<TrashIcon />} onClick={remove}>{t("common.delete")}</Button> : undefined}
            footer={(
                <>
                    <Button variant="ghost" onClick={onClose}>{t("common.cancel")}</Button>
                    {canWrite && <Button variant="go" icon={<SaveIcon />} running={saving} disabled={!!problem || !preview} onClick={save} data-tip={problem || undefined}>{t("common.save")}</Button>}
                </>
            )}
        >
            {raidHelper && (
                <div className="sr-warn" role="note"><WarnIcon /> {t("series.modal.raidHelperBefore")}<Link to="/settings?section=kategorien">{t("series.modal.settingsLink")}</Link>{t("series.modal.raidHelperAfter")}</div>
            )}
            <div className="sr-top">
                <SwitchRow label={t("series.modal.active")} tip={t("series.modal.activeTip")} checked={draft.enabled} onChange={(enabled) => patch({ enabled })} />
                <div className="sr-summary" data-tip={t("series.modal.summaryTip")}>{preview && preview.summary ? preview.summary : "…"}</div>
            </div>

            <div className="sr-field">
                <span className="sr-label">{t("series.modal.weekdays")}</span>
                <div className="sr-days" role="group" aria-label={t("series.modal.weekdays")}>
                    {WEEKDAYS.map((d) => {
                        const on = draft.weekdays.includes(d.value);
                        return (
                            <button key={d.value} type="button" className={`sr-daychip${on ? " on" : ""}`} aria-pressed={on} data-tip={weekdayLong(d.value)}
                                onClick={() => setDraft((x) => toggleWeekday(x, d.value))} disabled={!canWrite}>
                                {weekdayShort(d.value)}
                            </button>
                        );
                    })}
                </div>
            </div>

            <div className="sr-grid">
                <div className="sr-field">
                    <label className="sr-label" htmlFor="sr-time">{t("series.modal.time")}</label>
                    <input id="sr-time" className="inp-sm" type="time" value={draft.time} onChange={(e) => patch({ time: e.target.value })} disabled={!canWrite} />
                </div>
                <div className="sr-field">
                    <label className="sr-label" htmlFor="sr-before" data-tip={t("series.modal.daysBefore")} data-tip-sub={t("series.modal.daysBeforeSub")}>{t("series.modal.daysBefore")}</label>
                    <input id="sr-before" className="inp-sm" type="number" min={data.limits.minDaysBefore} max={data.limits.maxDaysBefore} value={draft.daysBefore}
                        onChange={(e) => patch({ daysBefore: Number(e.target.value) })} disabled={!canWrite} />
                </div>
                <div className="sr-field">
                    <label className="sr-label" htmlFor="sr-template">{t("series.modal.template")}</label>
                    <select id="sr-template" value={draft.raidTemplateId} onChange={(e) => patch({ raidTemplateId: e.target.value })} disabled={!canWrite}>
                        <option value="">{defaultTemplate ? t("series.modal.templateDefault", { name: defaultTemplate.name }) : t("series.modal.templatePick")}</option>
                        {data.templates.map((tpl) => <option key={tpl.id} value={tpl.id}>{tpl.name || t("series.modal.noName")}</option>)}
                    </select>
                </div>
            </div>
            <div className="sr-grid sr-who">
                <div className="sr-field">
                    <label className="sr-label" htmlFor="sr-leader" data-tip={t("series.modal.leader")} data-tip-sub={t("series.modal.leaderSub")}>{t("series.modal.leader")}</label>
                    <select id="sr-leader" value={draft.leaderId} onChange={(e) => patch({ leaderId: e.target.value })} disabled={!canWrite}>
                        {leaders.map((l) => <option key={l.id} value={l.id}>{l.name || l.id || t("series.modal.templatePick")}</option>)}
                    </select>
                </div>
                <div className="sr-field">
                    <label className="sr-label" htmlFor="sr-title" data-tip={t("series.modal.title")} data-tip-sub={t("series.modal.titleSub")}>{t("series.modal.title")}</label>
                    <input id="sr-title" className="inp-sm" type="text" value={draft.title} placeholder={(preview && preview.template && preview.template.name) || t("series.modal.titlePlaceholder")}
                        onChange={(e) => patch({ title: e.target.value })} disabled={!canWrite} />
                </div>
            </div>

            <div className="sr-part">
                <div className="sr-part-head">
                    <span className="sr-label">{t("series.modal.next")}</span>
                    <span className="sr-muted">{t("series.modal.nextHint")}</span>
                </div>
                {problem && <div className="sr-problem" role="alert">{problem}</div>}
                {!preview && <RaidLoader compact text={t("series.modal.computing")} />}
                {preview && !problem && (
                    <ul className="sr-dates">
                        {preview.upcoming.map((o) => (
                            <DateRow key={o.date} o={o} draft={draft} canWrite={canWrite}
                                onSkip={(date) => setDraft((x) => toggleSkip(x, date))} onRetry={series ? retry : undefined} />
                        ))}
                    </ul>
                )}
            </div>
        </Modal>
    );
}

function SeriesRow({ c, s, leader, canWrite, onOpen }: { c: SeriesCategory; s: SeriesEntry; leader: string; canWrite: boolean; onOpen: () => void }) {
    const t = useT();
    const next = nextDate(s.upcoming);
    const failed = seriesProblems(s);
    const raids = seriesRaids(s);
    const art = (s.template && s.template.art) || "";
    const about = [s.title, leader ? t("series.row.leader", { name: leader }) : ""].filter(Boolean).join(" · ");

    return (
        <li className={`sr-row${seriesRuns(c, s) ? "" : " sr-off"}`} data-series={s.id}>
            <button type="button" className="sr-open" onClick={onOpen} aria-label={t("series.row.openAria", { name: s.title || s.summary })} />
            {art
                ? <span className="sr-art" data-tip={raidLabel(raids) || (s.template && s.template.name) || undefined}><img src={art} alt="" loading="lazy" /></span>
                : <span className="sr-art sr-art-none"><RaidIcon contentIds={raids} size="sm" /></span>}
            <div className="sr-main">
                <div className="sr-sum">
                    {s.summary}
                    {!s.enabled && <Badge>{t("series.row.off")}</Badge>}
                    {failed > 0 && <Badge tone="bad" icon={<WarnIcon />}>{t("series.row.errors", { count: failed })}</Badge>}
                </div>
                {about && <div className="sr-sub">{about}</div>}
            </div>
            <div className="sr-next">
                {next ? (
                    <>
                        <div className="sr-next-head">
                            <span className="sr-label">{t("series.row.next")}</span>
                            <span className="sr-day">{dayLabel(next.date)}</span>
                            {channelOf(next) && <span className="mono sr-chan">#{channelOf(next)}</span>}
                        </div>
                        <div className="sr-line">{dateLine(next)}</div>
                    </>
                ) : <div className="sr-line">{t("series.row.noDate")}</div>}
                {s.lastCreated && next && next.date !== s.lastCreated.date && (
                    <div className="sr-line sr-muted">{lastCreatedLine(s.lastCreated)}</div>
                )}
            </div>
            {canWrite && <IconButton size="sm" icon={<PenIcon />} tip={t("series.row.edit")} onClick={onOpen} />}
        </li>
    );
}

/** A category with its series; without one it is a single line that says so. */
function CategoryGroup({ c, data, canWrite, onOpen }: { c: SeriesCategory; data: EventSeriesData; canWrite: boolean; onOpen: (key: string) => void }) {
    const t = useT();
    const raidHelper = c.source !== "eventhelper";
    const running = c.series.some((s) => s.enabled);
    const add = () => onOpen(newSeriesKey(c.id));

    return (
        <li className="sr-cat" data-category={c.id}>
            <div className="sr-cat-head">
                <h2 className="sr-name">{c.name || t("series.row.unknownCategory")}</h2>
                {c.inactive && running && <Badge tone="mid" icon={<WarnIcon />} tip={t("series.row.inactiveTip")} tipSub={t("series.row.inactiveSub")}>{t("series.row.inactive")}</Badge>}
                {raidHelper && c.series.length > 0 && <Badge tone="mid" icon={<WarnIcon />} tip={t("series.row.restingTip")} tipSub={t("series.row.restingSub")}>Raid-Helper</Badge>}
                {!c.series.length && (
                    <span className="sr-muted">
                        {raidHelper
                            ? <>{t("series.row.raidHelperBefore")}<Link to="/settings?section=kategorien">{t("series.row.raidHelperLink")}</Link>{t("series.row.raidHelperAfter")}</>
                            : t("series.row.none")}
                    </span>
                )}
                {!raidHelper && canWrite && (
                    <Button className="sr-add" size="sm" variant="ghost" icon={<PlusIcon />} onClick={add}>{t(c.series.length ? "series.row.add" : "series.row.setUp")}</Button>
                )}
            </div>
            {c.series.length > 0 && (
                <ul className="sr-rows">
                    {c.series.map((s) => (
                        <SeriesRow key={s.id} c={c} s={s} leader={leaderName(data, s.leaderId)} canWrite={canWrite} onOpen={() => onOpen(s.id)} />
                    ))}
                </ul>
            )}
        </li>
    );
}

/** The filter line with the choices the loaded series offer (worked out once per load). */
function FilterLine({ data, filter, onChange, leaderName: nameOf, shown, total }: {
    data: EventSeriesData;
    filter: SeriesFilter;
    onChange: (f: SeriesFilter) => void;
    leaderName: (id: string) => string;
    shown: number;
    total: number;
}) {
    const options = useMemo(() => filterOptions(data.categories), [data.categories]);
    return <SeriesFilterBar filter={filter} onChange={onChange} options={options} leaderName={nameOf} shown={shown} total={total} />;
}

export default function EventSeriesPage() {
    const t = useT();
    const editor = useCollectionEditor("edit");
    const toast = useToast();
    // The series of the categories that play the menu's content version (#741).
    const { version } = useContentVersion();
    const series = useApi(() => (version ? getEventSeries(version) : getEventSeries()), [version]);
    const [running, setRunning] = useState(false);
    // remembered like every list filter; "n von m Serien · Zurücksetzen" shows while it narrows the list
    const [storedFilter, setFilter] = usePersistedState<SeriesFilter>("series-filter", NO_FILTER);
    const filter: SeriesFilter = { ...NO_FILTER, ...storedFilter };

    return (
        <AsyncView state={series} loading={<RaidLoader text={t("series.page.loading")} />} error={(err) => <div className="empty">{tParts("series.page.loadError", { message: err.message })}</div>}>
            {(data) => {
                const canWrite = data.canWrite;
                // per row (#728): the global orga reading only sees every series, writes those of its own categories
                const canWriteRow = (id: string) => canWrite && (!data.writableCategoryIds || data.writableCategoryIds.includes(id));
                const editing = editor.editId ? editTarget(data.categories, editor.editId) : null;
                const nameOf = (id: string) => leaderName(data, id);
                const list = filterCategories(data.categories, filter, nameOf);

                const runNow = async () => {
                    setRunning(true);
                    try {
                        const r = await runEventSeries();
                        toast(r.message, r.failed ? "err" : undefined);
                        series.reload();
                    } catch (err) {
                        toast((err as ApiError).message, "err");
                    } finally {
                        setRunning(false);
                    }
                };

                return (
                    <div className="sr-page">
                        <PageHead
                            icon={ICON}
                            tone="raids"
                            kicker={t("series.page.kicker")}
                            title={t("series.page.title")}
                            action={canWrite && data.canRunAll !== false ? (
                                <IconButton icon={<RefreshIcon />} tip={t("series.page.runNow")} tipSub={t("series.page.runNowSub")} disabled={running} onClick={runNow} />
                            ) : undefined}
                        />

                        {data.categories.length === 0
                            // the orga of a category (#729) manages a roster whose category is no event category yet:
                            // the settings are not theirs, so no pointer there
                            ? <div className="empty">{t(data.writableCategoryIds && data.writableCategoryIds.length ? "series.page.emptyManager" : "series.page.empty")}</div>
                            : (
                                <>
                                    {list.total > 0 && (
                                        <FilterLine data={data} filter={filter} onChange={setFilter} leaderName={nameOf} shown={list.shown} total={list.total} />
                                    )}
                                    {list.categories.length
                                        ? (
                                            <ul className="sr-list">
                                                {list.categories.map((c) => (
                                                    <CategoryGroup key={c.id} c={c} data={data} canWrite={canWriteRow(c.id)} onOpen={editor.startEdit} />
                                                ))}
                                            </ul>
                                        )
                                        : <div className="empty">{t("series.filter.none")}</div>}
                                </>
                            )}

                        {editing && (
                            <SeriesModal
                                key={editor.editId}
                                category={editing.category}
                                series={editing.series}
                                data={data}
                                canWrite={canWriteRow(editing.category.id)}
                                onClose={editor.close}
                                onChanged={(msg, close) => {
                                    toast(msg);
                                    if (close) editor.close();
                                    series.reload();
                                }}
                            />
                        )}
                    </div>
                );
            }}
        </AsyncView>
    );
}
