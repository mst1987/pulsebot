import { Fragment, useState } from "react";
import { createRaidHub, getRaidHubs, type ApiError, type RaidHub, type RaidHubList } from "../../../api";
import { useApi } from "../../../hooks/useApi";
import Chip from "../../../components/ui/Chip";
import { Button } from "../../../components/ui/Button";
import { PartHead } from "../../../components/ui/layout/PartHead";
import Expand from "../../../components/ui/layout/Expand";
import { useToast } from "../../../components/shell/Jobs";
import { PlusIcon } from "../../../components/ui/icons/icons";
import { useT } from "../../../i18n";
import { useTableSort } from "../../../lib/ui/tableSort";
import { SortTh } from "../../../components/ui/table/SortTh";
import SharedRaidHubRow, { type HubChannel } from "./SharedRaidHubRow";

// "Gemeinsame Raid-Zentralen" (Einstellungen → Kategorien): a raider's Raid-Zentrale for
// several raid categories of the active server, posted into any channel of it — for a
// server with one WCL account but several raid categories. A table of the hubs (name,
// categories, where it is posted) with the editor folded open below a row, and a short
// form for a new one. The hubs of one category (AvailabilityPanelRow) stay as they are.

type SortKey = "name" | "categories" | "channel";
const SORT_DEFAULTS: Record<SortKey, "asc" | "desc"> = { name: "asc", categories: "asc", channel: "asc" };

export default function SharedRaidHubs({ channels }: { channels: HubChannel[] }) {
    const t = useT();
    const toast = useToast();
    const { data, loading, error, setData } = useApi<RaidHubList>(getRaidHubs, []);
    const [open, setOpen] = useState("");
    const [name, setName] = useState("");
    const [picked, setPicked] = useState<string[]>([]);
    const [creating, setCreating] = useState(false);
    const sort = useTableSort<SortKey>("raid-hubs-sort", SORT_DEFAULTS, "name");

    if (loading && !data) return null;
    if (error || !data) return null;

    const catName = new Map(data.categories.map((c) => [c.id, c.name]));
    const channelName = new Map(channels.map((c) => [c.id, c.name]));
    const replace = (hub: RaidHub) => setData({ ...data, hubs: data.hubs.map((h) => (h.id === hub.id ? hub : h)) });
    const drop = (id: string) => setData({ ...data, hubs: data.hubs.filter((h) => h.id !== id) });
    const toggle = (id: string) => setPicked(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);
    const full = data.hubs.length >= data.maxHubs;
    const categoriesOf = (hub: RaidHub) => hub.categoryIds.filter((id) => catName.has(id)).map((id) => catName.get(id) || id).join(", ");
    const channelOf = (hub: RaidHub) => (hub.channelId ? `#${channelName.get(hub.channelId) || hub.channelId}` : "");
    const rows = sort.apply(data.hubs, (hub, key) => (key === "name" ? hub.name : key === "categories" ? categoriesOf(hub) : channelOf(hub)).toLowerCase());
    const head = { sort: sort.sort, dir: sort.dir, onSort: sort.onSort };

    const create = async () => {
        setCreating(true);
        try {
            const res = await createRaidHub(name.trim(), picked);
            setData({ ...data, hubs: [...data.hubs, res.hub] });
            setName("");
            setPicked([]);
            setOpen(res.hub.id);
            toast(t("settings.raidHubs.created"));
        } catch (e) {
            toast((e as ApiError).message, "err");
        } finally {
            setCreating(false);
        }
    };

    return (
        <section className="raid-hubs" aria-label={t("settings.raidHubs.title")}>
            <PartHead variant="plain" title={t("settings.raidHubs.title")} tip={t("settings.raidHubs.tip")}
                count={t("settings.raidHubs.count", { count: data.hubs.length })} />
            {!data.guildId ? <p className="note">{t("settings.raidHubs.noServer")}</p>
                : !data.categories.length ? <p className="note">{t("settings.raidHubs.noCategories")}</p>
                    : (
                        <>
                            {data.hubs.length > 0 && (
                                <div className="table-scroll">
                                    <table className="idx raid-hubs-table">
                                        <thead>
                                            <tr>
                                                <SortTh sortKey="name" label={t("settings.raidHubs.name")} {...head} />
                                                <SortTh sortKey="categories" label={t("settings.raidHubs.categories")} {...head} />
                                                <SortTh sortKey="channel" label={t("settings.raidHubs.channel")} {...head} />
                                                <th aria-label={t("common.edit")} />
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {rows.map((hub) => (
                                                <Fragment key={hub.id}>
                                                    <tr>
                                                        <td><strong>{hub.name}</strong></td>
                                                        <td>{categoriesOf(hub)}</td>
                                                        <td className="small">
                                                            {channelOf(hub) || t("settings.raidHubs.notPosted")}
                                                        </td>
                                                        <td className="raid-hubs-expand">
                                                            <Expand open={open === hub.id} label={t("common.edit")} showLabel={false}
                                                                onToggle={() => setOpen(open === hub.id ? "" : hub.id)} />
                                                        </td>
                                                    </tr>
                                                    {open === hub.id && (
                                                        <tr className="raid-hubs-detail">
                                                            <td colSpan={4}>
                                                                <SharedRaidHubRow hub={hub} categories={data.categories} channels={channels}
                                                                    maxCategories={data.maxCategories} maxLinks={data.maxLinks} featureKeys={data.featureKeys}
                                                                    onChange={replace} onDeleted={drop} />
                                                            </td>
                                                        </tr>
                                                    )}
                                                </Fragment>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                            {full ? <p className="note">{t("settings.raidHubs.full", { count: data.maxHubs })}</p> : (
                                <div className="raid-hub-new">
                                    <strong>{t("settings.raidHubs.new")}</strong>
                                    <input aria-label={t("settings.raidHubs.name")} value={name} maxLength={60}
                                        placeholder={t("settings.raidHubs.namePlaceholder")} onChange={(e) => setName(e.target.value)} />
                                    <div className="chip-row" role="group" aria-label={t("settings.raidHubs.categories")}>
                                        {data.categories.map((c) => (
                                            <Chip key={c.id} pressed={picked.includes(c.id)} onClick={() => toggle(c.id)}
                                                disabled={!picked.includes(c.id) && picked.length >= data.maxCategories}>{c.name || c.id}</Chip>
                                        ))}
                                    </div>
                                    <Button size="sm" icon={<PlusIcon />} disabled={!picked.length} running={creating} onClick={create}>
                                        {t("settings.raidHubs.create")}
                                    </Button>
                                </div>
                            )}
                        </>
                    )}
        </section>
    );
}
