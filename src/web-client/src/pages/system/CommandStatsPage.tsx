// "Befehle" (docs/system-status.md "Befehlsstatistik"): which Discord commands
// were used in the last 7/30/90 days or since counting began, how often and by
// how many people. Full admins only - the menu entry, the route guard in App.tsx
// and, for real, the API (adminOnly).
//
// One table like a Warcraft Logs ranking, most calls first; a click on a row
// shows below it who used the command and which subcommands. Denied and failed
// calls are only a quiet figure, coloured when there are any.
import { useEffect, useRef, useState } from "react";
import { getCommandUsage, type CommandUsage, type CommandUsageRange, type CommandUsageRow, type CommandUsageUser } from "../../api";
import { useApi } from "../../hooks/useApi";
import { usePersistedState } from "../../lib/ui/persistedState";
import { useTableSort } from "../../lib/ui/tableSort";
import AsyncView from "../../components/ui/layout/AsyncView";
import PageHead from "../../components/ui/layout/PageHead";
import RaidLoader from "../../components/ui/layout/RaidLoader";
import Segment from "../../components/ui/form/Segment";
import DataTable, { type Column } from "../../components/ui/table/DataTable";
import { useT } from "../../i18n";
import { formatDate, formatDateTime } from "../../lib/format";
import { num } from "../../lib/system/systemFormat";
import { backupAgo } from "../../lib/system/backupFormat";
import { commandLabel, shownFrom } from "../../lib/system/commandFormat";
import "../../styles/system.css";

type SortKey = "command" | "calls" | "people" | "last" | "denied" | "errors";

const SORTS: Record<SortKey, "asc" | "desc"> = { command: "asc", calls: "desc", people: "desc", last: "desc", denied: "desc", errors: "desc" };

function Quiet({ value, tone }: { value: number; tone?: "bad" }) {
    if (!value) return <span className="sy-cmd-zero">0</span>;
    return <span className={tone === "bad" ? "sy-cmd-bad" : "sy-cmd-warn"}>{num(value)}</span>;
}

function Ago({ at, now }: { at: number; now: number }) {
    return <span data-tip={formatDateTime(at)}>{backupAgo(at, now)}</span>;
}

type PersonKey = "person" | "calls" | "last";
type SubKey = "name" | "calls";
const PERSON_SORTS: Record<PersonKey, "asc" | "desc"> = { person: "asc", calls: "desc", last: "desc" };
const SUB_SORTS: Record<SubKey, "asc" | "desc"> = { name: "asc", calls: "desc" };

function CommandDetail({ row, now }: { row: CommandUsageRow; now: number }) {
    const t = useT();
    const peopleSort = useTableSort<PersonKey>("system-commands-people-sort", PERSON_SORTS, "calls");
    const subSort = useTableSort<SubKey>("system-commands-subs-sort", SUB_SORTS, "calls");
    const peopleColumns: Column<CommandUsageUser, PersonKey>[] = [
        {
            id: "person", label: t("system.commands.detail.person"), sortKey: "person", className: "sy-cmd-person",
            cell: (u) => u.name || <code className="sy-cmd-id">{u.userId}</code>,
        },
        { id: "calls", label: t("system.commands.calls"), sortKey: "calls", className: "sy-num", cell: (u) => num(u.calls) },
        { id: "last", label: t("system.commands.last"), sortKey: "last", className: "sy-num", cell: (u) => <Ago at={u.last} now={now} /> },
    ];
    const subColumns: Column<CommandUsageRow["subcommands"][number], SubKey>[] = [
        { id: "name", label: t("system.commands.detail.subcommand"), sortKey: "name", cell: (s) => <code>{s.name}</code> },
        { id: "calls", label: t("system.commands.calls"), sortKey: "calls", className: "sy-num", cell: (s) => num(s.calls) },
    ];
    return (
        <div className="sy-cmd-detail" aria-live="polite">
            <h3 className="sy-cmd-detail-head">
                <code>{commandLabel(row)}</code>
                <span className="sy-cmd-detail-fig">
                    {t("system.commands.detail.calls", { count: row.calls, n: num(row.calls) })}{" "}
                    {t("system.commands.detail.byPeople", { count: row.people, n: num(row.people) })}
                    {row.denied > 0 && <> · <span className="sy-cmd-warn">{t("system.commands.detail.denied", { count: row.denied })}</span></>}
                    {row.errors > 0 && <> · <span className="sy-cmd-bad">{t("system.commands.detail.errors", { count: row.errors })}</span></>}
                </span>
            </h3>
            <div className="sy-cmd-detail-body">
                <DataTable
                    rows={row.users}
                    columns={peopleColumns}
                    rowKey={(u) => u.userId}
                    sort={peopleSort}
                    sortValue={(u, key) => (key === "person" ? (u.name || u.userId).toLowerCase() : u[key])}
                    className="idx sy-cmd-people"
                    pageSize={25}
                />
                {row.subcommands.length > 0 && (
                    <DataTable
                        rows={row.subcommands}
                        columns={subColumns}
                        rowKey={(s) => s.name}
                        sort={subSort}
                        sortValue={(s, key) => (key === "name" ? s.name.toLowerCase() : s.calls)}
                        className="idx sy-cmd-subs"
                    />
                )}
            </div>
        </div>
    );
}

function CommandTable({ data }: { data: CommandUsage }) {
    const t = useT();
    const sort = useTableSort<SortKey>("system-commands-sort", SORTS, "calls");
    const [picked, setPicked] = useState("");
    const detailRef = useRef<HTMLElement>(null);
    const [scrollTo, setScrollTo] = useState(false);
    const selected = data.commands.find((c) => c.command === picked) || data.commands[0];

    useEffect(() => {
        if (!scrollTo) return;
        setScrollTo(false);
        detailRef.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
    }, [scrollTo]);

    const pick = (row: CommandUsageRow) => {
        setPicked(row.command);
        setScrollTo(true);
    };
    const columns: Column<CommandUsageRow, SortKey>[] = [
        {
            id: "command", label: t("system.commands.command"), sortKey: "command", className: "sy-cmd-name",
            cell: (r) => (
                <button type="button" className="sy-cmd-pick" aria-pressed={r === selected} onClick={() => pick(r)}>
                    <code>{commandLabel(r)}</code>
                </button>
            ),
            actions: true,
        },
        { id: "calls", label: t("system.commands.calls"), sortKey: "calls", className: "sy-num", cell: (r) => <strong>{num(r.calls)}</strong> },
        { id: "people", label: t("system.commands.people"), sortKey: "people", className: "sy-num", tip: t("system.commands.peopleTip"), cell: (r) => num(r.people) },
        { id: "last", label: t("system.commands.last"), sortKey: "last", className: "sy-num sy-cmd-last", cell: (r) => <Ago at={r.last} now={data.now} /> },
        { id: "denied", label: t("system.commands.denied"), sortKey: "denied", className: "sy-num sy-cmd-wide", tip: t("system.commands.deniedTip"), cell: (r) => <Quiet value={r.denied} /> },
        { id: "errors", label: t("system.commands.errors"), sortKey: "errors", className: "sy-num sy-cmd-wide", tip: t("system.commands.errorsTip"), cell: (r) => <Quiet value={r.errors} tone="bad" /> },
    ];
    const value = (r: CommandUsageRow, key: SortKey) => (key === "command" ? r.command.toLowerCase() : r[key]);
    const from = shownFrom(data);
    return (
        <>
            <section className="sy-section">
                <DataTable
                    rows={data.commands}
                    columns={columns}
                    rowKey={(r) => r.command}
                    sort={sort}
                    sortValue={value}
                    onRowClick={pick}
                    rowClassName={(r) => (r === selected ? "sy-cmd-row sy-cmd-selected" : "sy-cmd-row")}
                    className="idx sy-cmd-table"
                    pageSize={25}
                    empty={(
                        <p className="hint sy-empty">
                            {from ? t("system.commands.empty", { date: formatDate(from) }) : t("system.commands.emptyNever")}
                        </p>
                    )}
                />
            </section>
            {selected && (
                <section className="sy-section" ref={detailRef}>
                    <CommandDetail key={selected.command} row={selected} now={data.now} />
                </section>
            )}
        </>
    );
}

export default function CommandStatsPage() {
    const t = useT();
    const [days, setDays] = usePersistedState<CommandUsageRange>("system-commands-range", "30");
    const [guild, setGuild] = useState("");
    const usage = useApi(() => getCommandUsage({ days, guild }), [days, guild]);
    const data = usage.data;
    const guilds = data?.guilds || [];

    return (
        <div className="sy-page">
            <PageHead
                icon="commands"
                tone="system"
                kicker={t("system.kicker")}
                title={t("system.commands.title")}
                meta={data && (
                    <span
                        className="sy-cmd-meta"
                        data-tip={t("system.commands.keepTip", { days: data.keepDays })}
                    >
                        {t("system.commands.total", { count: data.total })}
                        {data.since > 0 && <> · {t("system.commands.since", { date: formatDate(data.since) })}</>}
                    </span>
                )}
            />
            <div className="sy-cmd-filters">
                <Segment<CommandUsageRange>
                    ariaLabel={t("system.commands.range")}
                    size="sm"
                    value={days}
                    onChange={setDays}
                    options={[
                        { value: "7", label: t("system.commands.days", { count: 7 }) },
                        { value: "30", label: t("system.commands.days", { count: 30 }) },
                        { value: "90", label: t("system.commands.days", { count: 90 }) },
                        { value: "all", label: t("system.commands.all") },
                    ]}
                />
                {guilds.length > 1 && (
                    <select className="sy-cmd-guild" value={guild} onChange={(e) => setGuild(e.target.value)} aria-label={t("system.commands.server")}>
                        <option value="">{t("system.commands.allServers")}</option>
                        {guilds.map((g) => <option key={g.id} value={g.id}>{g.name || g.id}</option>)}
                    </select>
                )}
            </div>
            <AsyncView state={usage} loading={<RaidLoader text={t("system.commands.loading")} />}>
                {(d) => <CommandTable data={d} />}
            </AsyncView>
        </div>
    );
}
