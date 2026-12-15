import { useMemo } from "react";
import { useT } from "../../i18n";
import type { Role, TextChannel, TwitchStreamer, TwitchView } from "../../api";
import { Button, IconButton } from "../../components/ui/Button";
import DataTable, { type Column } from "../../components/ui/table/DataTable";
import { PenIcon, TrashIcon } from "../../components/ui/icons/icons";
import WowIcon from "../../components/ui/icons/WowIcon";
import { messageLink } from "../../lib/discord/discordLinks";
import { useTableSort, type Dir } from "../../lib/ui/tableSort";
import {
    twitchFilterText, twitchLiveFor, twitchRequestsBand, twitchRoleWontPing, twitchStatusRank, twitchStatusWords, twitchUrl,
} from "../../lib/settings/twitch";

type SortKey = "login" | "status" | "announce";
const SORT_DEFAULTS: Record<SortKey, Dir> = { login: "asc", status: "asc", announce: "asc" };

/**
 * The first tab of the Twitch page (docs/twitch.md): waiting requests as one line, who is
 * live right now as the main element, streams the filter kept back as grey lines, and the
 * whole list as one sortable table. The live data is the job's last check, nothing more.
 */
export default function TwitchOverview({ view, guildId, writable, channels, roles, onEdit, onAssign, onRemove, onOpenRequests }: {
    view: TwitchView;
    guildId: string;
    writable: boolean;
    channels: TextChannel[];
    roles: Role[];
    onEdit: (streamer: TwitchStreamer) => void;
    onAssign: (streamer: TwitchStreamer) => void;
    onRemove: (login: string) => void;
    onOpenRequests: () => void;
}) {
    const t = useT();
    const sort = useTableSort<SortKey>("twitch-overview-sort", SORT_DEFAULTS, "status");
    const channelName = useMemo(() => new Map(channels.map((c) => [c.id, c.name])), [channels]);
    const roleName = useMemo(() => new Map(roles.map((r) => [r.id, r.name])), [roles]);
    const channelText = (id: string) => (channelName.has(id) ? `#${channelName.get(id)}` : t("settings.twitch.channelUnknown"));
    const pingText = (id: string) => (id ? t("twitch.live.ping", { role: roleName.has(id) ? `@${roleName.get(id)}` : t("settings.twitch.roleUnknown") }) : t("twitch.live.noPing"));
    const raiderName = (s: TwitchStreamer) => (s.owner ? s.owner.userName || s.owner.userId : "");

    const live = view.streamers.filter((s) => s.status.state === "live");
    const filtered = view.streamers.filter((s) => s.status.state === "filtered");
    const band = twitchRequestsBand(view.requests.map((r) => r.userName || r.userId));
    const now = Date.now();

    const columns: Column<TwitchStreamer, SortKey>[] = [
        {
            id: "login", label: t("twitch.table.col.streamer"), sortKey: "login", className: "tws-who-cell",
            cell: (s) => (
                <span className="tws-who">
                    <a className="tws-name" href={twitchUrl(s.login)} target="_blank" rel="noopener noreferrer" data-tip={t("settings.twitch.openOnTwitch")} data-tip-sub={s.login}>
                        {s.login}
                    </a>
                    {s.owner ? (
                        <span className="tws-raider tws-cut">{raiderName(s)}</span>
                    ) : writable ? (
                        <button type="button" className="tws-assign" data-tip={t("twitch.table.assignTip")} onClick={() => onAssign(s)}>{t("twitch.table.assign")}</button>
                    ) : (
                        <span className="tws-raider tws-none">{t("twitch.live.noRaider")}</span>
                    )}
                </span>
            ),
        },
        {
            id: "status", label: t("twitch.table.col.status"), sortKey: "status", tip: t("settings.twitch.col.statusTip"),
            cell: (s) => {
                const words = twitchStatusWords(s.status, now, channelName.has(s.channelId) ? channelText(s.channelId) : "");
                return (
                    <>
                        <span
                            className={`tws-status tws-tone-${words.tone}${words.details.length ? " tipped" : ""}`}
                            data-tip={words.details.length ? words.text : undefined}
                            data-tip-sub={words.details.length ? words.details.join(" · ") : undefined}
                        >
                            {words.text}
                        </span>
                        {s.status.postedChannelId && (
                            <span className="tws-note">{t("settings.twitch.movedChannel", { channel: channelText(s.status.postedChannelId) })}</span>
                        )}
                        {s.status.messageGone && s.status.state !== "offline" && <span className="tws-note">{t("settings.twitch.messageGone")}</span>}
                    </>
                );
            },
        },
        {
            id: "announce", label: t("twitch.table.col.announce"), sortKey: "announce", tip: t("twitch.table.announceTip"),
            cell: (s) => {
                const wontPing = twitchRoleWontPing(view.mention, s.roleId);
                return (
                    <span className="tws-announce">
                        <span className="tws-cut">{channelText(s.channelId)}</span>
                        <span className="tws-sep" aria-hidden="true">·</span>
                        <span
                            className={`tws-cut${s.roleId ? "" : " tws-none"}${wontPing ? " tipped tws-noping" : ""}`}
                            data-tip={wontPing ? pingText(s.roleId) : undefined}
                            data-tip-sub={wontPing ? t("settings.twitch.roleNoPingTip") : undefined}
                        >
                            {pingText(s.roleId)}
                        </span>
                        <span className="tws-sep" aria-hidden="true">·</span>
                        <span className={`tws-cut${s.games.length > 1 ? " tipped" : ""}${s.games.length ? "" : " tws-none"}`} data-tip={s.games.length ? s.games.join(", ") : undefined}>
                            {twitchFilterText(s.games)}
                        </span>
                    </span>
                );
            },
        },
    ];
    if (writable) {
        columns.push({
            id: "actions", className: "tws-act", actions: true,
            cell: (s) => (
                <span className="tws-actions">
                    <IconButton size="sm" icon={<PenIcon />} tip={t("settings.twitch.editTip")} onClick={() => onEdit(s)} />
                    <IconButton size="sm" tone="danger" icon={<TrashIcon />} tip={t("settings.twitch.removeTip")} onClick={() => onRemove(s.login)} />
                </span>
            ),
        });
    }

    const sortValue = (s: TwitchStreamer, key: SortKey) => {
        switch (key) {
            case "status": return twitchStatusRank(s.status);
            case "announce": return channelText(s.channelId).toLowerCase();
            default: return s.login;
        }
    };

    return (
        <div className="tws-overview">
            {band && (
                <p className="tws-band" role="status">
                    <span>{band}</span>
                    <Button size="sm" variant="ghost" onClick={onOpenRequests}>{t("twitch.band.link")}</Button>
                </p>
            )}

            <section className="tws-live" aria-labelledby="tws-live-title">
                <h2 id="tws-live-title" className="tws-h2">{t("twitch.live.title", { count: live.length })}</h2>
                {live.length === 0 && <p className="tws-empty">{t("twitch.live.none")}</p>}
                {live.length > 0 && (
                    <ul className="tws-tiles">
                        {live.map((s) => {
                            const st = s.status;
                            const since = twitchLiveFor(st.since, now);
                            const posted = st.messageId && st.channelId ? messageLink(guildId, st.channelId, st.messageId) : "";
                            return (
                                <li key={s.login} className="tws-tile">
                                    <a className="tws-thumb" href={twitchUrl(s.login)} target="_blank" rel="noopener noreferrer" data-tip={t("settings.twitch.openOnTwitch")} data-tip-sub={s.login}>
                                        {st.thumbnail
                                            ? <img src={st.thumbnail} alt={t("twitch.live.previewAlt", { login: s.login })} width={440} height={248} loading="lazy" referrerPolicy="no-referrer" />
                                            : <span className="tws-thumb-none"><WowIcon name="twitch" size={32} /></span>}
                                    </a>
                                    <div className="tws-tile-body">
                                        <p className="tws-tile-meta">
                                            <span className="tws-live-dot" aria-hidden="true" />
                                            {since ? t("twitch.live.since", { duration: since }) : t("settings.twitch.status.live")}
                                            <span className="tws-sep" aria-hidden="true">·</span>
                                            {t("settings.twitch.status.viewers", { count: st.viewers || 0 })}
                                        </p>
                                        <p className="tws-tile-title" data-tip={st.title || undefined}>{st.title || s.login}</p>
                                        <p className="tws-tile-who">
                                            <span className="tws-name-plain">{s.login}</span>
                                            <span className="tws-sep" aria-hidden="true">·</span>
                                            <span className={s.owner ? "" : "tws-none"}>{raiderName(s) || t("twitch.live.noRaider")}</span>
                                        </p>
                                        <p className="tws-tile-game">{st.game || t("twitch.live.noGame")}</p>
                                        <p className="tws-tile-post">
                                            {posted ? (
                                                <>
                                                    {t("twitch.live.announced", { channel: channelText(st.channelId || s.channelId) })}
                                                    <span className="tws-sep" aria-hidden="true">·</span>
                                                    {pingText(s.roleId)}
                                                    <span className="tws-sep" aria-hidden="true">·</span>
                                                    <a href={posted} target="_blank" rel="noopener noreferrer" data-tip={t("twitch.live.messageTip")}>{t("twitch.live.message")}</a>
                                                </>
                                            ) : (
                                                <span className="tws-none">{t("twitch.live.notAnnounced")}</span>
                                            )}
                                        </p>
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                )}
                {filtered.map((s) => (
                    <p key={s.login} className="tws-filtered">
                        {t("twitch.live.filtered", { login: s.login, game: s.status.game || t("twitch.live.noGame"), filter: twitchFilterText(s.games) })}
                    </p>
                ))}
            </section>

            <section className="tws-all" aria-labelledby="tws-all-title">
                <h2 id="tws-all-title" className="tws-h2">{t("twitch.table.title", { count: view.streamers.length, max: view.limits.streamers })}</h2>
                <DataTable
                    rows={view.streamers}
                    columns={columns}
                    rowKey={(s) => s.login}
                    sort={sort}
                    sortValue={sortValue}
                    className="idx tws-table"
                    wrapClassName="tws-scroll"
                    empty={<p className="tws-empty">{t("settings.twitch.empty")}</p>}
                />
            </section>
        </div>
    );
}

