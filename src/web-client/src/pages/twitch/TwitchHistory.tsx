import { useMemo } from "react";
import { useT } from "../../i18n";
import { useApi } from "../../hooks/useApi";
import { getTwitchHistory, type TextChannel, type TwitchHistory as History, type TwitchHistoryRow } from "../../api";
import RaidLoader from "../../components/ui/layout/RaidLoader";
import DataTable, { type Column } from "../../components/ui/table/DataTable";
import { formatDateTime } from "../../lib/format";
import { messageLink } from "../../lib/discord/discordLinks";
import { useTableSort, type Dir } from "../../lib/ui/tableSort";
import { twitchDuration, twitchErrorText, twitchUrl } from "../../lib/settings/twitch";

type SortKey = "start" | "streamer" | "game" | "duration" | "peak" | "channel" | "message";
const SORT_DEFAULTS: Record<SortKey, Dir> = {
    start: "desc", streamer: "asc", game: "asc", duration: "desc", peak: "desc", channel: "asc", message: "asc",
};

const startOf = (r: TwitchHistoryRow) => Date.parse(r.startedAt) || r.firstSeenAt;

/**
 * The second tab of the Twitch page (docs/twitch.md): every stream of the last 90 days, one
 * row each, newest first. The server keeps the rows (twitch-history.json); a stream still
 * running counts up to the last check.
 */
export default function TwitchHistory({ guildId, channels }: { guildId: string; channels: TextChannel[] }) {
    const t = useT();
    const page = useApi<History>(() => getTwitchHistory(), [guildId]);
    const sort = useTableSort<SortKey>("twitch-history-sort", SORT_DEFAULTS, "start");
    const channelName = useMemo(() => new Map(channels.map((c) => [c.id, c.name])), [channels]);
    const channelText = (id: string) => (id ? (channelName.has(id) ? `#${channelName.get(id)}` : t("settings.twitch.channelUnknown")) : t("twitch.history.none"));

    if (page.error) return <p className="field-error" role="alert">{twitchErrorText(page.error)}</p>;
    if (!page.data) return <RaidLoader text={t("twitch.page.loading")} />;
    if (page.data.guildId !== guildId) return <p className="field-error" role="alert">{t("settings.serverSwitched")}</p>;
    const rows = page.data.rows;

    const columns: Column<TwitchHistoryRow, SortKey>[] = [
        { id: "start", label: t("twitch.history.col.start"), sortKey: "start", className: "tws-nowrap", cell: (r) => formatDateTime(startOf(r)) },
        {
            id: "streamer", label: t("twitch.table.col.streamer"), sortKey: "streamer", className: "tws-who-cell",
            // the raider below the login, as in the overview's table: one column less, no cut-off
            cell: (r) => (
                <span className="tws-who">
                    <a className="tws-name" href={twitchUrl(r.login)} target="_blank" rel="noopener noreferrer" data-tip={r.title || t("settings.twitch.openOnTwitch")} data-tip-sub={r.login}>
                        {r.login}
                    </a>
                    {r.userName && <span className="tws-raider tws-cut">{r.userName}</span>}
                </span>
            ),
        },
        {
            id: "game", label: t("twitch.history.col.game"), sortKey: "game",
            cell: (r) => <span className={`tws-cut${r.game ? "" : " tws-none"}`} data-tip={r.game || undefined}>{r.game || t("twitch.live.noGame")}</span>,
        },
        {
            id: "duration", label: t("twitch.history.col.duration"), sortKey: "duration", className: "tws-nowrap",
            cell: (r) => (r.running
                ? <span className="tws-running">{t("twitch.history.running", { duration: twitchDuration(r.durationMs) })}</span>
                : twitchDuration(r.durationMs)),
        },
        {
            id: "peak", label: t("twitch.history.col.peak"), sortKey: "peak", className: "tws-nowrap",
            cell: (r) => t("twitch.history.peak", { count: r.peakViewers }),
        },
        {
            id: "channel", label: t("twitch.history.col.channel"), sortKey: "channel",
            cell: (r) => <span className={`tws-cut${r.channelId ? "" : " tws-none"}`}>{channelText(r.channelId)}</span>,
        },
        {
            id: "message", label: t("twitch.history.col.message"), sortKey: "message",
            cell: (r) => {
                if (r.outcome === "filtered") return <span className="tws-none tipped" data-tip={t("twitch.history.filteredTip")}>{t("twitch.history.filtered")}</span>;
                if (r.outcome === "failed") return <span className="tws-status tws-tone-bad tipped" data-tip={t("twitch.history.failedTip")}>{t("twitch.history.failed")}</span>;
                if (!r.messageId || !r.channelId) return <span className="tws-none">{t("twitch.history.none")}</span>;
                return (
                    <a href={messageLink(guildId, r.channelId, r.messageId)} target="_blank" rel="noopener noreferrer" data-tip={t("twitch.history.openTip")}>
                        {t("twitch.history.open")}
                    </a>
                );
            },
        },
    ];

    const sortValue = (r: TwitchHistoryRow, key: SortKey) => {
        switch (key) {
            case "streamer": return r.login;
            case "game": return (r.game || "").toLowerCase();
            case "duration": return r.durationMs;
            case "peak": return r.peakViewers;
            case "channel": return channelText(r.channelId).toLowerCase();
            case "message": return r.outcome;
            default: return startOf(r);
        }
    };

    return (
        <section className="tws-history" aria-labelledby="tws-history-title">
            <h2 id="tws-history-title" className="tws-h2">
                {t("twitch.history.title", { count: rows.length })}
            </h2>
            <DataTable
                rows={rows}
                columns={columns}
                rowKey={(r) => `${r.login}:${r.streamId}`}
                sort={sort}
                sortValue={sortValue}
                className="idx tws-table tws-hist-table"
                pageSize={50}
                wrapClassName="tws-scroll"
                empty={<p className="tws-empty">{t("twitch.history.empty")}</p>}
            />
        </section>
    );
}
