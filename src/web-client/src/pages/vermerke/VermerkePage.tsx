import { useCallback, useState } from "react";
import { useOutletContext, useSearchParams } from "react-router-dom";
import { getVermerke, getVermerkSignals, NOTE_LEVELS, type NoteLevel, type VermerkPerson } from "../../api/roster/vermerke";
import { useApi } from "../../hooks/useApi";
import type { ShellContext } from "../../components/shell/Shell";
import { Badge, Button, PageHead, Segment, type SegmentOption } from "../../components/ui";
import RaidLoader from "../../components/ui/layout/RaidLoader";
import Pager from "../../components/ui/table/Pager";
import { SortTh } from "../../components/ui/table/SortTh";
import Icon from "../../components/ui/icons/Icon";
import { LockIcon, PlusIcon } from "../../components/ui/icons/icons";
import LevelMark from "../../components/vermerke/LevelMark";
import { ReasonIcons } from "../../components/vermerke/ReasonIcon";
import VermerkAvatar from "../../components/vermerke/VermerkAvatar";
import VermerkDialog, { type VermerkDialogPreset } from "../../components/vermerke/VermerkDialog";
import { pageSlice } from "../../lib/ui/dataTable";
import { useTableSort } from "../../lib/ui/tableSort";
import { canAccess } from "../../lib/app/access";
import { formatDate, formatDayMonth } from "../../lib/format";
import VermerkDrawer from "./VermerkDrawer";
import VermerkSignals from "./VermerkSignals";
import "../../styles/vermerke.css";
import { useT } from "../../i18n";

// Gilde › Vermerke (docs/vermerke.md, #980): every person with notes on the
// active server, one line each like a moderation log (A2) — Discord picture and
// name, level as symbol and word, the reasons, what is written in the entry that
// weighs most, the count, the expiry (only when somebody has one), date and
// author, and one icon for "left the server" or "shared". Three tabs, in the URL
// (`?tab=`): "Aktiv", "Hinweise" (the hints from the data, #982, gone when the
// server does not know them) and "Archiv" (people whose notes no longer count);
// each pages by 25. A click opens the drawer with the entries (`?user=<id>`,
// also the link from the member list).

type SortKey = "name" | "level" | "reasons" | "text" | "entries" | "expires" | "last";
const SORT_DEFAULTS: Record<SortKey, "asc" | "desc"> = { name: "asc", level: "desc", reasons: "desc", text: "asc", entries: "desc", expires: "asc", last: "desc" };
type Tab = "active" | "hints" | "archive";
type LevelFilter = "all" | NoteLevel;
/** Lines of a page, in every tab. */
const PAGE_SIZE = 25;
const LEVEL_RANK: Record<NoteLevel, number> = { hint: 1, warning: 2, shadowban: 3 };
const tabOf = (v: string | null): Tab => (v === "hints" || v === "archive" ? v : "active");

export default function VermerkePage() {
    const { user } = useOutletContext<ShellContext>();
    const t = useT();
    const canWrite = canAccess(user, "vermerke", "write");
    const [params, setParams] = useSearchParams();
    const openId = params.get("user");
    const patch = useCallback((key: "user" | "tab", value: string, replace: boolean) => setParams((prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
    }, { replace }), [setParams]);
    const open = (id: string) => patch("user", id, false);
    const close = useCallback(() => patch("user", "", true), [patch]);
    const state = useApi(() => getVermerke(), []);
    const signals = useApi(() => getVermerkSignals(), []);
    // answered with nothing: a server that does not know the hints has no tab for them
    const noHints = !signals.loading && !signals.data;
    const asked = tabOf(params.get("tab"));
    const tab: Tab = asked === "hints" && noHints ? "active" : asked;
    const [dialog, setDialog] = useState<VermerkDialogPreset | null>(null);
    // bumped after every change, so the open drawer loads the person again
    const [version, setVersion] = useState(0);
    const changed = () => { state.reload(); signals.reload(); setVersion((v) => v + 1); };

    const data = state.data;
    const people = data ? data.people : [];
    const active = people.filter((p) => p.activeCount > 0);
    const archive = people.filter((p) => p.activeCount === 0);
    const openPerson = openId ? people.find((p) => p.userId === openId) : undefined;
    const tabs: SegmentOption<Tab>[] = [
        { value: "active", label: `${t("vermerke.tab.active")} · ${active.length}`, tip: t("vermerke.tab.activeTip") },
        ...(noHints ? [] : [{
            value: "hints" as const, tip: t("vermerke.signals.title"), tipSub: t("vermerke.signals.tip"),
            label: signals.data ? `${t("vermerke.tab.hints")} · ${signals.data.signals.length}` : t("vermerke.tab.hints"),
        }]),
        { value: "archive", label: `${t("vermerke.tab.archive")} · ${archive.length}`, tip: t("vermerke.tab.archiveTip") },
    ];

    return (
        <div className="vmk-page">
            <PageHead
                icon="vermerke" tone="vermerke"
                kicker={data && data.guildName ? `${t("vermerke.page.kicker")} · ${data.guildName}` : t("vermerke.page.kicker")}
                title={t("vermerke.page.title")}
                meta={data ? <Badge>{t("vermerke.page.people", { count: active.length })}</Badge> : undefined}
                action={canWrite && data ? <Button variant="primary" icon={<PlusIcon />} onClick={() => setDialog({})}>{t("vermerke.page.add")}</Button> : undefined}
            />

            {state.error && !data && (
                <p className="empty">{state.error.code === "no_server" ? t("vermerke.page.noServer") : t("vermerke.page.loadError", { message: state.error.message })}</p>
            )}
            {!data && !state.error && <RaidLoader text={t("vermerke.page.loading")} />}
            {data && (
                <>
                    <div className="vmk-tabs">
                        <Segment<Tab> ariaLabel={t("vermerke.tab.aria")} value={tab} onChange={(v) => patch("tab", v === "active" ? "" : v, true)} options={tabs} />
                    </div>
                    {tab === "hints"
                        ? <VermerkSignals state={signals} pageSize={PAGE_SIZE} canWrite={canWrite} onAdd={(preset) => setDialog(preset)} />
                        : <List key={tab} people={tab === "archive" ? archive : active} archive={tab === "archive"} openId={openId} onOpen={open} />}
                    <p className="vmk-foot">{t("vermerke.page.foot")}</p>
                </>
            )}

            {data && openId && (
                <VermerkDrawer
                    key={openId} userId={openId} guildId={data.guildId} guildName={data.guildName}
                    fallbackName={openPerson ? openPerson.name : ""} fallbackAvatar={openPerson?.avatarUrl}
                    canWrite={canWrite} version={version} onClose={close} onChanged={changed}
                    onAdd={(person) => setDialog({ person })}
                    onEdit={(person, entry) => setDialog({ person, entry })}
                />
            )}
            {dialog && (
                <VermerkDialog
                    guildId={data ? data.guildId : ""} hasSharingServers={data ? data.hasSharingServers : undefined} preset={dialog} onClose={() => setDialog(null)}
                    onSaved={(userId) => { setDialog(null); changed(); if (userId !== openId) open(userId); }}
                />
            )}
        </div>
    );
}

function List({ people, archive, openId, onOpen }: { people: VermerkPerson[]; archive: boolean; openId: string | null; onOpen: (id: string) => void }) {
    const t = useT();
    const [level, setLevel] = useState<LevelFilter>("all");
    const [page, setPage] = useState(1);
    const sort = useTableSort<SortKey>("vermerke-sort", SORT_DEFAULTS, "last");
    const onSort = (key: SortKey) => { sort.onSort(key); setPage(1); };
    const shown = archive || level === "all" ? people : people.filter((p) => p.level === level);
    const sorted = sort.apply(shown, (p, key) => {
        if (key === "name") return p.name.toLowerCase();
        if (key === "level") return p.level ? LEVEL_RANK[p.level] : 0;
        if (key === "reasons") return Object.values(p.reasons).reduce((a, n) => a + (n || 0), 0);
        if (key === "text") return p.text ? p.text.toLowerCase() : "\uffff";
        if (key === "entries") return archive ? p.totalCount : p.activeCount;
        if (key === "expires") return p.expiresAt || Number.MAX_SAFE_INTEGER;
        return p.lastAt;
    });
    const slice = pageSlice(sorted, page, PAGE_SIZE);
    // a column nobody has a value for only takes room
    const has = { reasons: people.some((p) => Object.keys(p.reasons).length > 0), text: people.some((p) => p.text), expires: people.some((p) => p.expiresAt) };
    const th = (sortKey: SortKey, className?: string, tip?: string) => (
        <SortTh sortKey={sortKey} label={t(`vermerke.col.${sortKey === "name" ? "person" : sortKey}`)} sort={sort.sort} dir={sort.dir} onSort={onSort} className={className} tip={tip} />
    );

    return (
        <>
            {!archive && (
                <div className="vmk-controls">
                    <Segment<LevelFilter>
                        ariaLabel={t("vermerke.filter.aria")} value={level} onChange={(v) => { setLevel(v); setPage(1); }} size="sm"
                        options={[
                            { value: "all", label: t("vermerke.filter.all") },
                            ...NOTE_LEVELS.map((l) => ({ value: l, label: t(`vermerke.level.${l}`), tip: t(`vermerke.levelTip.${l}`) })),
                        ]}
                    />
                </div>
            )}
            {slice.total === 0 ? (
                <p className="vmk-empty">{archive ? t("vermerke.page.emptyArchive") : people.length ? t("vermerke.page.emptyFilter") : t("vermerke.page.empty")}</p>
            ) : (
                <>
                    <div className="vmk-wrap">
                        <table className="idx vmk-table">
                            <thead>
                                <tr>
                                    {th("name")}
                                    {!archive && th("level", "vmk-c-level")}
                                    {has.reasons && th("reasons", "vmk-c-reasons")}
                                    {has.text && th("text", "vmk-c-text", t(archive ? "vermerke.col.textArchiveTip" : "vermerke.col.textTip"))}
                                    {th("entries", "vmk-c-n", archive ? t("vermerke.col.entriesArchiveTip") : t("vermerke.col.entriesTip"))}
                                    {has.expires && th("expires", "vmk-c-exp", t("vermerke.col.expiresTip"))}
                                    {th("last", undefined, t("vermerke.col.lastTip"))}
                                    <th className="vmk-c-state"><span className="sr-only">{t("vermerke.col.state")}</span></th>
                                </tr>
                            </thead>
                            <tbody>
                                {slice.rows.map((p) => <Row key={p.userId} person={p} archive={archive} has={has} open={p.userId === openId} onOpen={onOpen} />)}
                            </tbody>
                        </table>
                    </div>
                    {slice.totalPages > 1 && <Pager page={slice} onPage={setPage} />}
                </>
            )}
        </>
    );
}

function Row({ person: p, archive, has, open, onOpen }: {
    person: VermerkPerson; archive: boolean; has: { reasons: boolean; text: boolean; expires: boolean }; open: boolean; onOpen: (id: string) => void;
}) {
    const t = useT();
    return (
        <tr className={`vmk-row${open ? " vmk-open" : ""}`} onClick={() => onOpen(p.userId)} data-user={p.userId}>
            <td className="vmk-c-who">
                <span className="vmk-who">
                    <VermerkAvatar name={p.name} url={p.avatarUrl} />
                    <span className="vmk-names">
                        <button type="button" className="vmk-name" aria-expanded={open} onClick={(e) => { e.stopPropagation(); onOpen(p.userId); }}>{p.name}</button>
                        {/* narrow: level and reasons under the name; phone: the text too */}
                        <span className="vmk-meta">{!archive && <LevelMark level={p.level} size={14} />}<ReasonIcons reasons={p.reasons} /></span>
                        {p.text && <span className="vmk-meta vmk-meta-text vmk-text">{p.text}</span>}
                    </span>
                </span>
            </td>
            {!archive && <td className="vmk-c-level"><LevelMark level={p.level} /></td>}
            {has.reasons && <td className="vmk-c-reasons"><ReasonIcons reasons={p.reasons} withWord /></td>}
            {has.text && <td className="vmk-c-text">{p.text ? <span className="vmk-text">{p.text}</span> : <span className="vmk-muted">–</span>}</td>}
            <td className="vmk-c-n">{archive ? p.totalCount : p.activeCount}</td>
            {has.expires && <td className="vmk-c-exp">{p.expiresAt ? formatDate(p.expiresAt) : <span className="vmk-muted">–</span>}</td>}
            <td className="vmk-c-last">
                {p.lastAt > 0 ? <span data-tip={formatDate(p.lastAt)}>{formatDayMonth(p.lastAt)}</span> : "–"}
                {p.lastByName && <span className="vmk-by">{t("vermerke.cell.lastBy", { name: p.lastByName })}</span>}
            </td>
            <td className="vmk-c-state">
                <span className="vmk-state">
                    {p.left && (
                        <span role="img" aria-label={t("vermerke.cell.left")} data-tip={t("vermerke.cell.left")} data-tip-sub={t("vermerke.cell.leftSub")}>
                            <Icon name="leftServer" size={16} />
                        </span>
                    )}
                    {p.sharedCount > 0 && (
                        <span role="img" aria-label={t("vermerke.cell.shared", { count: p.sharedCount })} data-tip={t("vermerke.cell.shared", { count: p.sharedCount })} data-tip-sub={t("vermerke.cell.sharedSub")}>
                            <LockIcon />
                        </span>
                    )}
                </span>
            </td>
        </tr>
    );
}
