import { useState } from "react";
import { useOutletContext } from "react-router-dom";
import { useT } from "../../i18n";
import { useApi } from "../../hooks/useApi";
import {
    canAccess, checkTwitchStreamers, getSettings, getTwitchSettings, rejectTwitchRequest, removeTwitchStreamer,
    type ApiError, type SettingsData, type TwitchRequest, type TwitchStreamer, type TwitchView,
} from "../../api";
import type { ShellContext } from "../../components/shell/Shell";
import { useToast } from "../../components/shell/Jobs";
import { useConfirm } from "../../components/ui/overlay/Modal";
import { Button } from "../../components/ui/Button";
import { PlusIcon } from "../../components/ui/icons/icons";
import WowIcon from "../../components/ui/icons/WowIcon";
import PageHead from "../../components/ui/layout/PageHead";
import RaidLoader from "../../components/ui/layout/RaidLoader";
import AllSettingsLink from "../../components/settings/AllSettingsLink";
import { usePersistedSearchParam } from "../../lib/ui/persistedState";
import { twitchCheckText, twitchErrorText, twitchLastRunText, twitchRequestErrorText } from "../../lib/settings/twitch";
import TwitchOverview from "./TwitchOverview";
import TwitchHistory from "./TwitchHistory";
import TwitchRequests from "./TwitchRequests";
import StreamerDialog, { type StreamerDialogMode } from "./StreamerDialog";
import "../../styles/twitch.css";

type View = "overview" | "history" | "requests";
const VIEWS: readonly View[] = ["overview", "history", "requests"];

type Dialog = { mode: StreamerDialogMode; streamer?: TwitchStreamer; request?: TwitchRequest };

/**
 * Twitch announcements of the active server (Gilde › Twitch, docs/twitch.md): who is live,
 * the list of streamers with their raiders, the history of 90 days and the raiders' requests.
 * Everything saves on its own; a tab left open after a server switch gets 409 and stops.
 * The access data stays in the settings (Alle Server › Zugangsdaten).
 */
export default function TwitchPage() {
    const t = useT();
    const toast = useToast();
    const ask = useConfirm();
    const ctx = useOutletContext<ShellContext | undefined>();
    const guildId = ctx?.activeGuildId || "";
    const canWrite = !ctx?.user || canAccess(ctx.user, "settings", "write");
    const [view, setView] = usePersistedSearchParam<View>("twitch-view", "view", "overview", VIEWS);
    const page = useApi<TwitchView>(() => getTwitchSettings(), [guildId], { enabled: !!guildId });
    const server = useApi<SettingsData>(() => getSettings(), [guildId], { enabled: !!guildId });

    const [switched, setSwitched] = useState(false);
    const [checking, setChecking] = useState(false);
    const [dialog, setDialog] = useState<Dialog | null>(null);

    function failed(err: ApiError) {
        if (err.code === "server_switched") setSwitched(true);
        toast(twitchErrorText(err), "err");
    }

    async function check() {
        setChecking(true);
        try {
            const { result, ...next } = await checkTwitchStreamers(guildId);
            page.setData(next);
            const words = twitchCheckText(result);
            toast(words.text, words.ok ? "ok" : "warn");
        } catch (e) {
            failed(e as ApiError);
        } finally {
            setChecking(false);
        }
    }

    async function remove(login: string) {
        const sure = await ask({
            title: t("settings.twitch.removeTitle"),
            text: t("settings.twitch.removeText", { login }),
            action: t("settings.twitch.removeAction"),
            tone: "danger",
        });
        if (!sure) return;
        try {
            page.setData(await removeTwitchStreamer(guildId, login));
            toast(t("settings.twitch.removed", { login }));
        } catch (e) {
            failed(e as ApiError);
        }
    }

    async function reject(request: TwitchRequest) {
        const sure = await ask({
            title: t("settings.twitch.requests.rejectTitle"),
            text: t("settings.twitch.requests.rejectText", { name: request.userName || request.userId, login: request.login }),
            action: t("settings.twitch.requests.reject"),
            tone: "danger",
        });
        if (!sure) return;
        try {
            page.setData(await rejectTwitchRequest(guildId, request.userId, request.login));
            toast(t("settings.twitch.requests.rejected", { login: request.login }));
        } catch (e) {
            const err = e as ApiError;
            if (err.code === "server_switched") setSwitched(true);
            // withdrawn or asked anew in the meantime: the list on screen is out of date
            if (err.code === "not_found" || err.code === "request_changed") void page.reload();
            toast(twitchRequestErrorText(err), "err");
        }
    }

    const head = (action?: React.ReactNode, meta?: React.ReactNode) => (
        <PageHead icon="twitch" tone="settings" kicker={server.data?.bot?.guildName || t("twitch.page.kicker")} title={t("twitch.page.title")} meta={meta} action={action} />
    );

    if (!guildId) return <div className="tws-page">{head()}<p className="tws-empty">{t("twitch.page.noServer")}</p></div>;
    const err = page.error || server.error;
    if (err) return <div className="tws-page">{head()}<p className="field-error" role="alert">{twitchErrorText(err)}</p></div>;
    const data = page.data;
    if (!data || !server.data) return <RaidLoader text={t("twitch.page.loading")} />;
    // The list belongs to the session's active server: after a switch in another tab it is
    // the other server's, its channel ids would not resolve against this tab's names.
    if (data.guildId !== guildId) return <div className="tws-page">{head()}<p className="field-error" role="alert">{t("settings.serverSwitched")}</p></div>;

    const channels = server.data.channels || [];
    const roles = server.data.roles || [];
    const writable = canWrite && !switched;
    const full = data.streamers.length >= data.limits.streamers;
    const lastRun = twitchLastRunText(data.lastRun);
    const requestCount = data.requests.length;

    const action = (
        <span className="tws-head">
            {lastRun && <span className="tws-last">{lastRun}</span>}
            {writable && data.streamers.length > 0 && (
                <Button variant="ghost" disabled={checking || !data.hasCredentials} onClick={() => void check()}>
                    {checking ? t("settings.twitch.checking") : t("settings.twitch.check")}
                </Button>
            )}
            {writable && (
                <Button variant="go" icon={<PlusIcon />} disabled={full} onClick={() => setDialog({ mode: "add" })}>{t("twitch.page.add")}</Button>
            )}
        </span>
    );

    const tabs: { id: View; label: string; icon: string; count: number; accent?: boolean }[] = [
        { id: "overview", label: t("twitch.tabs.overview"), icon: "overview", count: 0 },
        { id: "history", label: t("twitch.tabs.history"), icon: "logs", count: 0 },
        { id: "requests", label: t("twitch.tabs.requests"), icon: "signups", count: requestCount, accent: requestCount > 0 },
    ];

    function closeDialog() {
        setDialog(null);
    }

    return (
        <div className="tws-page">
            {head(action)}
            {switched && <p className="field-error" role="alert">{t("settings.serverSwitched")}</p>}
            {!data.hasCredentials && (
                <p className="tws-missing" role="status">
                    {t("settings.twitch.noCredentials")}{" "}
                    <AllSettingsLink section="zugangsdaten" inline>{t("settings.twitch.noCredentialsLink")}</AllSettingsLink>
                </p>
            )}
            {data.hasCredentials && data.lastRun.error === "bad_credentials" && (
                <p className="tws-missing" role="status">
                    {t("settings.twitch.badCredentials")}{" "}
                    <AllSettingsLink section="zugangsdaten" inline>{t("settings.twitch.badCredentialsLink")}</AllSettingsLink>
                </p>
            )}
            {writable && full && <p className="tws-hint">{t("settings.twitch.limitReached", { max: data.limits.streamers })}</p>}

            <div className="subnav tws-subnav" role="tablist">
                {tabs.map((tab) => (
                    <button
                        key={tab.id} type="button" role="tab" aria-selected={view === tab.id}
                        className={`subnav-item${view === tab.id ? " active" : ""}`}
                        onClick={() => setView(tab.id)}
                    >
                        <WowIcon name={tab.icon} size={22} />
                        {tab.label}
                        {tab.count > 0 && <span className={`subnav-count${tab.accent ? " accent" : ""}`}>{tab.count}</span>}
                    </button>
                ))}
            </div>

            {view === "overview" && (
                <TwitchOverview
                    view={data}
                    guildId={guildId}
                    writable={writable}
                    channels={channels}
                    roles={roles}
                    onEdit={(s) => setDialog({ mode: "edit", streamer: s })}
                    onAssign={(s) => setDialog({ mode: "assign", streamer: s })}
                    onRemove={(login) => void remove(login)}
                    onOpenRequests={() => setView("requests")}
                />
            )}
            {view === "history" && <TwitchHistory guildId={guildId} channels={channels} />}
            {view === "requests" && (
                <TwitchRequests
                    requests={data.requests}
                    writable={writable}
                    full={full}
                    onApprove={(r) => setDialog({ mode: "approve", request: r })}
                    onReject={(r) => void reject(r)}
                />
            )}

            {dialog && (
                <StreamerDialog
                    guildId={guildId}
                    mode={dialog.mode}
                    streamer={dialog.streamer || null}
                    request={dialog.request || null}
                    limits={data.limits}
                    mention={data.mention}
                    lastUsed={data.lastUsed}
                    channels={channels}
                    roles={roles}
                    onClose={closeDialog}
                    onSaved={(next, login) => {
                        // a pasted link is the input, the server's list knows the actual name
                        const added = next.streamers.find((s) => !data.streamers.some((known) => known.login === s.login));
                        page.setData(next);
                        setDialog(null);
                        toast(dialog.mode === "approve"
                            ? t("settings.twitch.requests.approved", { login })
                            : t("settings.twitch.saved", { login: added?.login || login }));
                    }}
                    onGone={() => {
                        setDialog(null);
                        void page.reload();
                    }}
                    onStale={() => void page.reload()}
                    onSwitched={() => {
                        setSwitched(true);
                        setDialog(null);
                    }}
                />
            )}
        </div>
    );
}
