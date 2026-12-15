import { useEffect, useState } from "react";
import {
    fetchWclGuild, parseWclGuildLink, updateSettings, wclGuildKey, wclGuildLink, WCL_GUILD_DEFAULT_INTERVAL, WCL_GUILD_INTERVALS,
    type ApiError, type TextChannel, type WclGuild, type WclGuildInput, type WclVersionSite,
} from "../../../api";
import { ChannelPicker } from "../../../components/settings/settingsUi";
import { useToast } from "../../../components/shell/Jobs";
import { Button, IconButton } from "../../../components/ui/Button";
import { FieldLabel } from "../../../components/ui/form/Field";
import { PlusIcon, RefreshIcon, SaveIcon, TrashIcon } from "../../../components/ui/icons/icons";
import { agoText } from "../../../lib/settings/settingsLogic";
import { useT } from "../../../i18n";

// Einstellungen → <Server> → Log-Auswertung → Warcraft-Logs-Gilde (#922): one
// row per game version's guild. The server fetches each row's new reports every
// `interval` minutes (Aus = only by the button) and keeps them as logs of this
// server and version, like a link posted in a log channel, and posts each new
// one into the log channel of its raid's category or raid size — else into the
// row's fallback channel (Ausweichkanal), without one not at all. Saved on its own
// (only this list goes out, with the server the page loaded).
//
// A new row is one field: the link of the guild page on Warcraft Logs. The page
// shows what it read from it at once (version from the host, region, realm and
// name from the path); the server parses the link again on save and decides. A
// stored row keeps its identity (entryKey) and shows its link rebuilt — to change
// the guild, delete the row and paste the new link.

type Props = {
    value: WclGuild[];
    activeGuildId: string;
    /** the versions with the host of their WCL site (`wclHost`) */
    versions: WclVersionSite[];
    /** the text channels of the active server, for the fallback channel */
    channels: TextChannel[];
    onSaved: (list: WclGuild[]) => void;
};

const inputOf = (e: WclGuildInput): WclGuildInput => ({
    versionId: e.versionId, guildName: e.guildName, realm: e.realm, region: e.region, interval: e.interval,
    fallbackChannelId: e.fallbackChannelId || "",
    ...(e.link !== undefined ? { link: e.link } : {}),
});
const sameRows = (a: WclGuildInput[], b: WclGuildInput[]) => JSON.stringify(a.map(inputOf)) === JSON.stringify(b.map(inputOf));

export default function WclGuildsSection({ value, activeGuildId, versions, channels, onSaved }: Props) {
    const t = useT();
    const toast = useToast();
    const [rows, setRows] = useState<WclGuildInput[]>(() => value.map(inputOf));
    const [busy, setBusy] = useState(false);
    const [fetching, setFetching] = useState<string>("");
    const [now, setNow] = useState(() => Date.now());

    // reset the rows only when the stored list really changed (saved, fetched with
    // other names, server switched) — not on every parent render with a new array
    const savedKey = JSON.stringify(value.map(inputOf));
    useEffect(() => { setRows(JSON.parse(savedKey) as WclGuildInput[]); }, [savedKey]);
    // "vor 12 Min" ages while the page stays open
    useEffect(() => {
        const id = window.setInterval(() => setNow(Date.now()), 60000);
        return () => window.clearInterval(id);
    }, []);

    const savedByKey = new Map(value.map((e) => [wclGuildKey(e), e]));
    const dirty = !sameRows(rows, value);
    const valid = rows.every((r) => (r.link !== undefined
        ? parseWclGuildLink(r.link, versions).ok
        : !!(r.versionId && r.guildName.trim() && r.realm.trim())));
    const labelOf = (id: string) => versions.find((v) => v.id === id)?.label || id;

    const setRow = (i: number, patch: Partial<WclGuildInput>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
    const add = () => setRows([...rows, {
        versionId: "", guildName: "", realm: "", region: "EU", interval: WCL_GUILD_DEFAULT_INTERVAL, fallbackChannelId: "", link: "",
    }]);
    // a pasted link fills the row's identity at once (preview, key); the server checks it again
    const setLink = (i: number, link: string) => {
        const read = parseWclGuildLink(link, versions);
        if (!read.ok) setRow(i, { link, versionId: "", guildName: "", realm: "", region: "EU" });
        // an ID link names no guild yet: the server fills name, realm and region on save
        else if ("wclGuildId" in read) setRow(i, { link, versionId: read.versionId, guildName: "", realm: "", region: "EU" });
        else setRow(i, { link, versionId: read.versionId, guildName: read.guildName, realm: read.realm, region: read.region });
    };

    const failText = (err: unknown) => {
        const e = err as ApiError;
        return e.code === "server_switched" ? t("settings.serverSwitched") : e.message;
    };

    const save = async () => {
        if (!valid) { toast(t("settings.wclGuilds.incomplete"), "err"); return; }
        setBusy(true);
        try {
            const res = await updateSettings({ wclGuilds: rows.map(inputOf), serverSettingsGuildId: activeGuildId });
            onSaved(res.wclGuilds || []);
            toast(t("settings.wclGuilds.saved"));
        } catch (err) {
            toast(failText(err), "err");
        } finally {
            setBusy(false);
        }
    };

    const fetchNow = async (key: string) => {
        if (fetching) return;
        setFetching(key);
        try {
            const res = await fetchWclGuild(key, activeGuildId);
            onSaved(res.wclGuilds);
            setNow(Date.now());
            if (res.result.error) toast(res.result.error, "err");
            else if (res.result.postError) toast(res.result.postError, "err");
            else toast(t("settings.wclGuilds.fetched", { count: res.result.found }));
        } catch (err) {
            toast(failText(err), "err");
        } finally {
            setFetching("");
        }
    };

    const intervalLabel = (m: number) => (m === 0 ? t("settings.wclGuilds.intervalOff")
        : m < 60 ? t("settings.wclGuilds.intervalMinutes", { count: m }) : t("settings.wclGuilds.intervalHours", { count: m / 60 }));

    const lastText = (saved: WclGuild | undefined) => {
        if (!saved || !saved.lastResult) return t("settings.wclGuilds.never");
        const ago = agoText(saved.lastResult.at, now);
        if (saved.lastResult.error) return `${ago} · ${saved.lastResult.error}`;
        const parts = [ago, t("settings.wclGuilds.found", { count: saved.lastResult.found })];
        if (saved.lastResult.posted) parts.push(t("settings.wclGuilds.posted", { count: saved.lastResult.posted }));
        if (saved.lastResult.postError) parts.push(saved.lastResult.postError);
        return parts.join(" · ");
    };
    const lastBad = (saved: WclGuild | undefined) => !!(saved?.lastResult?.error || saved?.lastResult?.postError);

    return (
        <div className="set-field wclg" data-section="wcl-guilds">
            <FieldLabel tip={t("settings.wclGuilds.title")} tipSub={t("settings.wclGuilds.titleSub")}>{t("settings.wclGuilds.title")}</FieldLabel>
            {rows.length > 0 ? (
                <div className="table-scroll">
                    <table className="idx wclg-table">
                        <thead>
                            <tr>
                                <th data-tip={t("settings.wclGuilds.linkTip")}>{t("settings.wclGuilds.guild")}</th>
                                <th>{t("settings.wclGuilds.interval")}</th>
                                <th data-tip={t("settings.wclGuilds.fallbackTip")}>{t("settings.wclGuilds.fallback")}</th>
                                <th>{t("settings.wclGuilds.last")}</th>
                                <th />
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((r, i) => {
                                const key = wclGuildKey(r);
                                const saved = savedByKey.get(key);
                                // only a stored row can be fetched (the server reads it from the settings,
                                // so a changed fallback channel would not be used yet)
                                const canFetch = !!saved && r.link === undefined && saved.interval === r.interval
                                    && (saved.fallbackChannelId || "") === (r.fallbackChannelId || "");
                                const n = i + 1;
                                const read = r.link !== undefined ? parseWclGuildLink(r.link, versions) : null;
                                const link = r.link === undefined ? wclGuildLink(r, versions) : "";
                                return (
                                    <tr key={i}>
                                        <td className="wclg-guild">
                                            {read ? (
                                                <>
                                                    <input
                                                        aria-label={t("settings.wclGuilds.linkFor", { n })} value={r.link} maxLength={300}
                                                        placeholder={t("settings.wclGuilds.linkPlaceholder")}
                                                        onChange={(e) => setLink(i, e.target.value)}
                                                    />
                                                    {r.link?.trim() && (read.ok ? (
                                                        <div className="small wclg-what" data-read={n}>
                                                            {"wclGuildId" in read
                                                                ? t("settings.wclGuilds.detectedId", { version: labelOf(read.versionId), id: read.wclGuildId })
                                                                : t("settings.wclGuilds.detected", {
                                                                    version: labelOf(read.versionId), guild: read.guildName, realm: read.realm, region: read.region,
                                                                })}
                                                        </div>
                                                    ) : (
                                                        <div className="small wclg-what is-bad" role="alert" data-read={n}>
                                                            {t(`settings.wclGuilds.linkError.${read.error}`)}
                                                        </div>
                                                    ))}
                                                </>
                                            ) : (
                                                <>
                                                    <div data-read={n}>
                                                        <strong>{r.guildName}</strong>
                                                        <span className="small wclg-what"> · {[labelOf(r.versionId), r.realm, r.region].join(" · ")}</span>
                                                    </div>
                                                    {link && <a className="small wclg-link" href={link} target="_blank" rel="noreferrer">{link}</a>}
                                                </>
                                            )}
                                        </td>
                                        <td>
                                            <select aria-label={t("settings.wclGuilds.intervalFor", { n })} value={r.interval} onChange={(e) => setRow(i, { interval: Number(e.target.value) })}>
                                                {WCL_GUILD_INTERVALS.map((m) => <option key={m} value={m}>{intervalLabel(m)}</option>)}
                                            </select>
                                        </td>
                                        <td>
                                            <ChannelPicker
                                                label={t("settings.wclGuilds.fallbackFor", { n })}
                                                value={r.fallbackChannelId}
                                                channels={channels}
                                                placeholder={t("settings.wclGuilds.fallbackNone")}
                                                onChange={(fallbackChannelId) => setRow(i, { fallbackChannelId })}
                                            />
                                        </td>
                                        <td className={lastBad(saved) ? "small wclg-last is-bad" : "small wclg-last"} data-last={key}>
                                            {lastText(saved)}
                                        </td>
                                        <td className="cell-act">
                                            <Button
                                                variant="ghost" size="sm" icon={<RefreshIcon />}
                                                running={fetching === key}
                                                disabled={!canFetch || !!fetching}
                                                data-tip={canFetch ? t("settings.wclGuilds.fetchTip") : t("settings.wclGuilds.saveFirst")}
                                                onClick={() => { void fetchNow(key); }}
                                            >
                                                {t("settings.wclGuilds.fetch")}
                                            </Button>
                                            <IconButton icon={<TrashIcon />} tip={t("common.delete")} size="sm" tone="danger" onClick={() => setRows(rows.filter((_, j) => j !== i))} />
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            ) : <p className="muted">{t("settings.wclGuilds.empty")}</p>}
            <div className="wclg-foot">
                <Button variant="ghost" size="sm" icon={<PlusIcon />} onClick={add} disabled={!versions.length}>{t("settings.wclGuilds.add")}</Button>
                <Button variant="go" icon={<SaveIcon />} onClick={() => { void save(); }} disabled={busy || !dirty}>
                    {busy ? t("settings.saving") : t("settings.wclGuilds.save")}
                </Button>
            </div>
        </div>
    );
}
