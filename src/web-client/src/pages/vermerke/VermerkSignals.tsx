import { useState } from "react";
import { ignoreVermerkSignal, reasonOfSignal, type SignalKind, type SignalList, type VermerkSignal } from "../../api/roster/vermerke";
import type { UseApi } from "../../hooks/useApi";
import { Button, IconButton, Segment } from "../../components/ui";
import RaidLoader from "../../components/ui/layout/RaidLoader";
import Pager from "../../components/ui/table/Pager";
import { SortTh } from "../../components/ui/table/SortTh";
import { PlusIcon, EyeOffIcon, SlidersIcon } from "../../components/ui/icons/icons";
import ReasonIcon from "../../components/vermerke/ReasonIcon";
import VermerkAvatar from "../../components/vermerke/VermerkAvatar";
import type { VermerkDialogPreset } from "../../components/vermerke/VermerkDialog";
import { formatDate, formatDayMonth } from "../../lib/format";
import { pageSlice } from "../../lib/ui/dataTable";
import { useTableSort } from "../../lib/ui/tableSort";
import SignalSettingsDialog from "./SignalSettingsDialog";
import { useT } from "../../i18n";

// Tab "Hinweise" (#982): what the signups and logs suggest (late signoff, no
// show, left early, left the server) — never a note until someone adds one. A
// table like the notes: person, what, how often, in which raids, when last, the
// two actions; a filter by kind once there is more than one. The settings button
// (thresholds) is there with no hints too.

type SortKey = "name" | "kind" | "count" | "last";
const SORT_DEFAULTS: Record<SortKey, "asc" | "desc"> = { name: "asc", kind: "asc", count: "desc", last: "desc" };
const KINDS: SignalKind[] = ["late_signoff", "signoff_after_setup", "no_show", "left_early", "left_server"];
/** Raids named in a row, the rest as "+2" with its tooltip. */
const RAIDS_SHOWN = 3;
const keyOf = (s: VermerkSignal) => `${s.userId}:${s.kind}`;
const raidText = (e: VermerkSignal["events"][number]) => [e.title, e.startTime ? formatDayMonth(e.startTime * 1000) : ""].filter(Boolean).join(" ");

export default function VermerkSignals({ state, pageSize, canWrite, onAdd }: {
    state: UseApi<SignalList | null>; pageSize: number; canWrite: boolean; onAdd: (preset: VermerkDialogPreset) => void;
}) {
    const t = useT();
    const [kind, setKind] = useState<SignalKind | "all">("all");
    const [page, setPage] = useState(1);
    const [busy, setBusy] = useState("");
    const [settings, setSettings] = useState(false);
    const sort = useTableSort<SortKey>("vermerke-hints-sort", SORT_DEFAULTS, "last");
    const onSort = (key: SortKey) => { sort.onSort(key); setPage(1); };
    if (!state.data) return <RaidLoader compact text={t("vermerke.signals.loading")} />;
    const signals = state.data.signals;
    const kinds = KINDS.filter((k) => signals.some((s) => s.kind === k));
    // the last hint of the picked kind was hidden: back to all
    const picked = kind !== "all" && kinds.includes(kind) ? kind : "all";
    const sorted = sort.apply(picked === "all" ? signals : signals.filter((s) => s.kind === picked), (s, key) => {
        if (key === "name") return s.name.toLowerCase();
        if (key === "kind") return t(`vermerke.signals.kind.${s.kind}`).toLowerCase();
        return key === "count" ? s.count : s.lastAt;
    });
    const slice = pageSlice(sorted, page, pageSize);
    const hasRaids = signals.some((s) => s.events.length > 0);

    const ignore = async (s: VermerkSignal) => {
        setBusy(keyOf(s));
        try {
            await ignoreVermerkSignal(s.userId, s.kind);
            state.setData((d) => (d ? { ...d, signals: d.signals.filter((x) => keyOf(x) !== keyOf(s)) } : d));
        } catch {
            // stays in the list; a second try is one click away
        } finally {
            setBusy("");
        }
    };
    const add = (s: VermerkSignal) => onAdd({
        person: { userId: s.userId, name: s.name }, reason: reasonOfSignal(s.kind),
        eventIds: s.events.map((e) => e.eventId), eventTitles: Object.fromEntries(s.events.map((e) => [e.eventId, e.title])),
    });
    const th = (sortKey: SortKey, label: string, className?: string) => <SortTh sortKey={sortKey} label={label} sort={sort.sort} dir={sort.dir} onSort={onSort} className={className} />;

    return (
        <section className="vmk-signals" aria-label={t("vermerke.signals.title")}>
            <div className="vmk-controls">
                {kinds.length > 1 && (
                    <Segment<SignalKind | "all">
                        ariaLabel={t("vermerke.signals.filterAria")} value={picked} onChange={(v) => { setKind(v); setPage(1); }} size="sm"
                        options={[{ value: "all", label: t("vermerke.signals.all") }, ...kinds.map((k) => ({ value: k, label: t(`vermerke.signals.kind.${k}`) }))]}
                    />
                )}
                <IconButton
                    className="vmk-signals-set" size="sm" icon={<SlidersIcon />}
                    tip={t("vermerke.thresholds.open")} tipSub={t("vermerke.thresholds.openSub")}
                    onClick={() => setSettings(true)}
                />
            </div>
            {signals.length === 0 ? <p className="vmk-empty">{t("vermerke.signals.empty")}</p> : (
                <>
                    <div className="vmk-wrap">
                        <table className="idx vmk-table">
                            <thead>
                                <tr>
                                    {th("name", t("vermerke.col.person"))}
                                    {th("kind", t("vermerke.signals.col.kind"), "vmk-c-kind")}
                                    {th("count", t("vermerke.signals.col.count"), "vmk-c-often")}
                                    {hasRaids && <th className="vmk-c-text">{t("vermerke.signals.col.raids")}</th>}
                                    {th("last", t("vermerke.col.last"), "vmk-c-when")}
                                    {canWrite && <th className="vmk-c-acts"><span className="sr-only">{t("vermerke.signals.col.acts")}</span></th>}
                                </tr>
                            </thead>
                            <tbody>
                                {slice.rows.map((s) => {
                                    const often = s.kind === "left_server" ? "" : t("vermerke.signals.count", { count: s.count, days: s.windowDays });
                                    const rest = s.events.slice(RAIDS_SHOWN);
                                    const raids = s.events.length > 0 && (
                                        <>
                                            {s.events.slice(0, RAIDS_SHOWN).map(raidText).join(", ")}
                                            {rest.length > 0 && <> <span className="vmk-muted" tabIndex={0} data-tip={rest.map(raidText).join(" · ")}>+{rest.length}</span></>}
                                        </>
                                    );
                                    return (
                                        <tr key={keyOf(s)} className="vmk-sig" data-user={s.userId}>
                                            <td className="vmk-c-who">
                                                <span className="vmk-who">
                                                    <VermerkAvatar name={s.name} url={s.avatarUrl} />
                                                    <span className="vmk-names">
                                                        <span className="vmk-sig-name">{s.name}</span>
                                                        {/* narrow: what and how often under the name; phone: the raids too */}
                                                        <span className="vmk-meta">{[t(`vermerke.signals.kind.${s.kind}`), often].filter(Boolean).join(" · ")}</span>
                                                        {raids && <span className="vmk-meta vmk-meta-text vmk-muted">{raids}</span>}
                                                    </span>
                                                </span>
                                            </td>
                                            <td className="vmk-c-kind">
                                                <span className="nm-reason"><ReasonIcon reason={reasonOfSignal(s.kind)} decorative /><span className="nm-reason-word">{t(`vermerke.signals.kind.${s.kind}`)}</span></span>
                                            </td>
                                            <td className="vmk-c-often">{often || <span className="vmk-muted">–</span>}</td>
                                            {hasRaids && <td className="vmk-c-text">{raids || <span className="vmk-muted">–</span>}</td>}
                                            <td className="vmk-c-when">{s.lastAt > 0 ? <span data-tip={formatDate(s.lastAt)}>{formatDayMonth(s.lastAt)}</span> : "–"}</td>
                                            {canWrite && (
                                                <td className="vmk-c-acts">
                                                    <span className="vmk-sig-acts">
                                                        <Button variant="ghost" size="sm" icon={<PlusIcon />} aria-label={t("vermerke.signals.add")} onClick={() => add(s)}><span className="vmk-add-word">{t("vermerke.signals.add")}</span></Button>
                                                        <IconButton
                                                            size="sm" icon={<EyeOffIcon />} disabled={busy === keyOf(s)}
                                                            tip={t("vermerke.signals.ignore")} tipSub={t("vermerke.signals.ignoreSub")} onClick={() => ignore(s)}
                                                        />
                                                    </span>
                                                </td>
                                            )}
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                    {slice.totalPages > 1 && <Pager page={slice} onPage={setPage} />}
                </>
            )}
            {settings && <SignalSettingsDialog canWrite={canWrite} onClose={() => setSettings(false)} onSaved={() => state.reload()} />}
        </section>
    );
}
