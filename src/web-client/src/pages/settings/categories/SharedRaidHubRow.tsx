import { useState } from "react";
import {
    deleteRaidHub, postRaidHub, removeRaidHubPanel, saveRaidHubFeatures, saveRaidHubLinks, updateRaidHub,
    type ApiError, type AvailabilityLink, type RaidHub,
} from "../../../api";
import Chip from "../../../components/ui/Chip";
import { Button, buttonClass } from "../../../components/ui/Button";
import { useToast } from "../../../components/shell/Jobs";
import { useConfirm } from "../../../components/ui/overlay/Modal";
import { ExternalIcon, PlusIcon, SaveIcon, SendIcon, TrashIcon } from "../../../components/ui/icons/icons";
import { formatDate } from "../../../lib/format";
import { cleanLinks } from "../../../lib/discord/buttonEmoji";
import { useT } from "../../../i18n";
import HubFeatureSwitches from "./HubFeatureSwitches";
import LinkRow from "./LinkRow";

// The editor of one shared Raid-Zentrale (SharedRaidHubs): name and categories, the
// channel it is posted into, its sections (#969) and its links. Every part saves at once
// through the hub's own API — never through the page's draft and save bar — and the
// server redraws a posted hub.

export type HubChannel = { id: string; name: string; category?: string };

export default function SharedRaidHubRow({ hub, categories, channels, maxCategories, maxLinks, featureKeys, onChange, onDeleted }: {
    hub: RaidHub;
    /** The active server's raid categories; a stored id missing here has gone and is dropped on save. */
    categories: { id: string; name: string }[];
    channels: HubChannel[];
    maxCategories: number;
    maxLinks: number;
    featureKeys: string[];
    onChange: (hub: RaidHub) => void;
    onDeleted: (id: string) => void;
}) {
    const t = useT();
    const toast = useToast();
    const ask = useConfirm();
    const known = new Set(categories.map((c) => c.id));
    const [name, setName] = useState(hub.name);
    const [picked, setPicked] = useState<string[]>(() => hub.categoryIds.filter((id) => known.has(id)));
    const [channelId, setChannelId] = useState(hub.channelId);
    const [links, setLinks] = useState<AvailabilityLink[]>(() => hub.links.map((l) => ({ ...l })));
    const [busy, setBusy] = useState("");

    const run = async (what: string, fn: () => Promise<void>) => {
        setBusy(what);
        try {
            await fn();
        } catch (e) {
            toast((e as ApiError).message, "err");
        } finally {
            setBusy("");
        }
    };

    const toggle = (id: string) => setPicked(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);

    const save = () => run("save", async () => {
        const res = await updateRaidHub(hub.id, name.trim(), picked);
        setName(res.hub.name);
        onChange(res.hub);
        toast(t(res.hub.channelId ? "settings.raidHubs.saved" : "settings.raidHubs.savedQuiet"));
    });

    const remove = async () => {
        if (!(await ask({ title: t("settings.raidHubs.deleteTitle"), text: t("settings.raidHubs.deleteText", { name: hub.name }), action: t("common.delete") }))) return;
        await run("delete", async () => {
            await deleteRaidHub(hub.id);
            onDeleted(hub.id);
            toast(t("settings.raidHubs.deleted"));
        });
    };

    const post = () => run("post", async () => {
        const res = await postRaidHub(hub.id, channelId);
        onChange(res.hub);
        toast(t("settings.raidHubs.posted"));
    });

    const takeDown = async () => {
        if (!(await ask({ title: t("settings.raidHubs.takeDownTitle"), text: t("settings.raidHubs.takeDownText"), action: t("settings.raidHubs.takeDown") }))) return;
        await run("down", async () => {
            const res = await removeRaidHubPanel(hub.id);
            onChange(res.hub);
            toast(t("settings.raidHubs.takenDown"));
        });
    };

    const saveLinks = () => run("links", async () => {
        const res = await saveRaidHubLinks(hub.id, cleanLinks(links));
        setLinks(res.hub.links.map((l) => ({ ...l })));
        onChange(res.hub);
        toast(t("settings.categories.linksSaved"));
    });

    const saveFeatures = async (_id: string, features: Record<string, boolean>) => {
        const res = await saveRaidHubFeatures(hub.id, features);
        onChange(res.hub);
        return { features: res.hub.features };
    };

    const setLink = (i: number, patch: Partial<AvailabilityLink>) => setLinks(links.map((r, at) => (at === i ? { ...r, ...patch } : r)));
    const posted = !!hub.channelId;

    return (
        <div className="raid-hub-edit">
            <div className="raid-hub-field">
                <label htmlFor={`raidhub-name-${hub.id}`}>{t("settings.raidHubs.name")}</label>
                <input id={`raidhub-name-${hub.id}`} value={name} maxLength={60} placeholder={t("settings.raidHubs.namePlaceholder")}
                    onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="raid-hub-field">
                <span id={`raidhub-cats-${hub.id}`}>{t("settings.raidHubs.categories")}</span>
                <div className="chip-row" role="group" aria-labelledby={`raidhub-cats-${hub.id}`}>
                    {categories.map((c) => (
                        <Chip key={c.id} pressed={picked.includes(c.id)} onClick={() => toggle(c.id)}
                            disabled={!picked.includes(c.id) && picked.length >= maxCategories}>{c.name || c.id}</Chip>
                    ))}
                </div>
            </div>
            <div className="raid-hub-actions">
                <Button variant="go" size="sm" icon={<SaveIcon />} running={busy === "save"} disabled={!picked.length || !!busy} onClick={save}>
                    {t("common.save")}
                </Button>
                <Button variant="danger" size="sm" icon={<TrashIcon />} running={busy === "delete"} disabled={!!busy} onClick={remove}>
                    {t("common.delete")}
                </Button>
            </div>

            <div className="raid-hub-field">
                <label htmlFor={`raidhub-ch-${hub.id}`}>{t("settings.raidHubs.channel")}</label>
                {channels.length ? (
                    <div className="cat-panel">
                        <select id={`raidhub-ch-${hub.id}`} value={channelId} onChange={(e) => setChannelId(e.target.value)}>
                            <option value="">{t("settings.categories.panelPickChannel")}</option>
                            {channels.map((c) => <option key={c.id} value={c.id}>#{c.name}{c.category ? ` · ${c.category}` : ""}</option>)}
                        </select>
                        <Button size="sm" icon={<SendIcon />} disabled={!channelId || !!busy} running={busy === "post"} onClick={post}>
                            {posted ? t("settings.categories.panelRepost") : t("settings.categories.panelPost")}
                        </Button>
                    </div>
                ) : <span className="note">{t("settings.categories.panelNoChannels")}</span>}
                {posted && (
                    <div className="cat-panel-state">
                        <span className="note">{t("settings.categories.panelSince", { date: formatDate(hub.postedAt) })}</span>
                        {hub.url && (
                            <a className={buttonClass("ghost", "sm", true)} href={hub.url} target="_blank" rel="noreferrer">
                                <ExternalIcon /> {t("settings.categories.panelView")}
                            </a>
                        )}
                        <Button variant="danger" size="sm" icon={<TrashIcon />} disabled={!!busy} running={busy === "down"} onClick={takeDown}>
                            {t("settings.raidHubs.takeDown")}
                        </Button>
                    </div>
                )}
            </div>

            <HubFeatureSwitches kind="raid" categoryId={hub.id} keys={featureKeys} features={hub.features || {}}
                save={saveFeatures} onSaved={() => undefined} posted={posted}
                hints={hub.mixedVersions ? { guildBank: t("settings.raidHubs.mixedVersions") } : {}} />

            <div className="cat-links" role="group" aria-labelledby={`raidhublinks-${hub.id}`}>
                <strong id={`raidhublinks-${hub.id}`}>{t("settings.raidHubs.links")}</strong>
                {links.map((row, i) => (
                    <LinkRow key={i} row={row} n={i + 1} groupId={`raidhublinks-${hub.id}`}
                        onChange={(patch) => setLink(i, patch)} onRemove={() => setLinks(links.filter((_, at) => at !== i))} />
                ))}
                <div className="cat-links-actions">
                    <Button variant="ghost" size="sm" icon={<PlusIcon />} disabled={links.length >= maxLinks}
                        onClick={() => setLinks([...links, { label: "", url: "" }])}>{t("settings.categories.linkAdd")}</Button>
                    <Button variant="go" size="sm" icon={<SaveIcon />} running={busy === "links"} disabled={!!busy && busy !== "links"} onClick={saveLinks}>
                        {t("settings.categories.linksSave")}
                    </Button>
                </div>
            </div>
        </div>
    );
}
