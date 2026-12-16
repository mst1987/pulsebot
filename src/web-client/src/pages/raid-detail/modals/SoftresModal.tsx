// "Softres": create a list on softres.it (instances as tiles, amount, faction,
// login switch, hard reserves), enter a link to an existing one, or post the
// list into the event channel once there is one.
// In a raid group (#811) the dialog works for any raid of the group: a switch
// on top picks the raid, the head and the create button name it, and every
// call goes out with that raid's id - one list per raid, clearly labelled.
import { useCallback, useEffect, useMemo, useState } from "react";
import {
    createSoftres, linkSoftres, postRaidSoftres, searchSoftresItems,
    type ApiError, type ItemSearchResult, type SoftresCatalogueGroup,
} from "../../../api";
import { useDraftState } from "../../../lib/ui/persistedState";
import { itemQualityProps } from "../../../lib/wow/itemQuality";
import { messageLink } from "../../../lib/discord/discordLinks";
import { Modal } from "../../../components/ui/overlay/Modal";
import { Button, IconButton } from "../../../components/ui/Button";
import Badge from "../../../components/ui/Badge";
import Segment from "../../../components/ui/form/Segment";
import WowIcon from "../../../components/ui/icons/WowIcon";
import ItemSearchPicker from "../../../components/loot/ItemSearchPicker";
import { ExternalIcon, SaveIcon, XIcon } from "../../../components/ui/icons/icons";
import { useToast } from "../../../components/shell/Jobs";
import { useT } from "../../../i18n";
import { INSTANCE_ICONS, type RaidCtx } from "../meta";

type Mode = "create" | "link" | "post";

// What the create form holds. Codes are an array, not a Set: the draft
// round-trips through JSON.
type HardReserve = { id: number; name: string; iconUrl?: string; quality?: number | null };
type SoftresDraft = {
    codes: string[];
    amount: number;
    faction: "Horde" | "Alliance";
    hardReserves: HardReserve[];
    protection: boolean;
};

// The list as the post tab shows it - the raid's own `eventSoftres` or a group raid's entry
// (`posted`: the list is on the group's card).
type ListState = {
    url: string; editUrl: string; instances: unknown[]; amount: number; hardReserveCount: number;
    postedChannelId?: string; postedMessageId?: string; postedMessage?: string; posted?: boolean;
} | null;

// A raid title longer than this is cut in the switch; its option then names it in full as tooltip.
const LONG_TITLE = 14;

// A softres list is single-edition: checking an instance of another edition
// drops the others.
function editionMap(catalogue: SoftresCatalogueGroup[]): Map<string, string> {
    const m = new Map<string, string>();
    for (const g of catalogue) for (const i of g.instances) m.set(i.code, g.edition);
    return m;
}

type Run = (fn: () => Promise<{ message: string }>, after?: () => void) => void;

/**
 * The create form of one raid. Keyed by the raid's id: switching the raid
 * brings up that raid's own draft and preselected instances.
 */
function CreateForm({ raidId, suggested, catalogue, edition, run, onReady, onCreated }: {
    raidId: string;
    suggested: string[];
    catalogue: SoftresCatalogueGroup[];
    edition: string;
    run: Run;
    onReady: (ready: boolean) => void;
    onCreated: () => void;
}) {
    const t = useT();
    // Draft per raid: picking instances and searching hard reserves is real work.
    // User Protection (login to reserve) is the default for a new list.
    const [draft, patch, clearDraft] = useDraftState<SoftresDraft>(`raid-softres:${raidId}`, {
        codes: suggested, amount: 1, faction: "Horde", hardReserves: [], protection: true,
    });
    const selected = useMemo(() => new Set(draft.codes), [draft.codes]);
    const codeEdition = useMemo(() => editionMap(catalogue), [catalogue]);
    const currentEdition = useMemo(() => {
        for (const code of selected) {
            const ed = codeEdition.get(code);
            if (ed) return ed;
        }
        // "" when the event's version has no softres edition (#542): nothing to create, nothing to search
        return edition || catalogue[0]?.edition || "";
    }, [selected, codeEdition, edition, catalogue]);

    useEffect(() => { onReady(selected.size > 0); }, [selected.size, onReady]);

    const search = useCallback(
        (q: string) => (currentEdition ? searchSoftresItems(currentEdition, q, raidId) : Promise.resolve({ items: [] })),
        [currentEdition, raidId],
    );

    const toggle = (code: string, ed: string) => {
        const next = new Set(selected);
        if (next.has(code)) next.delete(code);
        else {
            for (const c of next) if (codeEdition.get(c) !== ed) next.delete(c);
            next.add(code);
        }
        patch({ codes: [...next] });
    };
    const addHardReserve = (it: ItemSearchResult) => {
        if (draft.hardReserves.some((x) => x.id === it.id)) return;
        patch({ hardReserves: [...draft.hardReserves, { id: it.id, name: it.name, iconUrl: it.iconUrl, quality: it.quality }] });
    };
    const create = (e: React.FormEvent) => {
        e.preventDefault();
        run(() => createSoftres({
            event: raidId, instanceCodes: [...selected], amount: draft.amount, faction: draft.faction,
            hardReserves: draft.hardReserves.map(({ id, name }) => ({ id, name })), hideReserves: false, protection: draft.protection,
        }), () => { clearDraft(); onCreated(); });
    };

    return (
        <form id="rd-softres-form" className="rd-form" onSubmit={create}>
            <div className="field">
                <label className="tipped" data-tip={t("raidModals.softres.instancesTip")} data-tip-sub={t("raidModals.softres.instancesTipSub")}>
                    {t("raidModals.softres.instancesLabel")}{!!suggested.length && <Badge tone="accent">{t("raidModals.softres.fromTitle")}</Badge>}
                </label>
                {catalogue.map((g) => (
                    <div key={g.edition} className="rd-checks rd-checks-2">
                        {g.instances.map((i) => (
                            <label key={i.code} className={`rd-check${selected.has(i.code) ? " on" : ""}`}>
                                <input type="checkbox" checked={selected.has(i.code)} onChange={() => toggle(i.code, g.edition)} />
                                <WowIcon name={i.icon || INSTANCE_ICONS[i.code] || "inv_misc_questionmark"} size={20} />
                                {i.name}
                            </label>
                        ))}
                    </div>
                ))}
            </div>
            <div className="rd-grid3">
                <div className="field">
                    <label htmlFor="rd-softres-amount">{t("raidModals.softres.amount")}</label>
                    <input
                        id="rd-softres-amount" type="number" min={1} max={6} value={draft.amount}
                        onChange={(e) => patch({ amount: Math.max(1, Math.min(6, Number(e.target.value) || 1)) })}
                    />
                </div>
                <div className="field">
                    <label>{t("raidModals.softres.faction")}</label>
                    <Segment<"Horde" | "Alliance">
                        ariaLabel={t("raidModals.softres.faction")} value={draft.faction} onChange={(v) => patch({ faction: v })}
                        options={[{ value: "Horde", label: "Horde" }, { value: "Alliance", label: "Alliance" }]}
                    />
                </div>
                <div className="field">
                    <label className="tipped" data-tip="User Protection" data-tip-sub={t("raidModals.softres.protectionTipSub")}>
                        {t("raidModals.softres.protectionLabel")}
                    </label>
                    <label className="rd-switch">
                        <input type="checkbox" checked={draft.protection} onChange={(e) => patch({ protection: e.target.checked })} />
                        <span className="rd-switch-track" aria-hidden="true" />
                        {draft.protection ? t("raidModals.softres.on") : t("raidModals.softres.off")}
                    </label>
                </div>
            </div>
            <div className="field">
                <label className="tipped" data-tip={t("raidModals.softres.hardTip")} data-tip-sub={t("raidModals.softres.hardTipSub")}>
                    {t("raidModals.softres.hardLabel")} <span className="rd-muted">{t("raidModals.shared.optional")}</span>
                </label>
                <ItemSearchPicker search={search} onPick={addHardReserve} placeholder={t("raidModals.softres.itemSearch")} />
                {draft.hardReserves.length > 0 && (
                    <div className="rd-chips rd-chips-flat">
                        {draft.hardReserves.map((hr) => (
                            <span key={hr.id} className="rd-chip">
                                {hr.iconUrl ? <img src={hr.iconUrl} alt="" loading="lazy" /> : null}
                                <span {...itemQualityProps(hr.quality)}>{hr.name}</span>
                                <IconButton
                                    size="sm" icon={<XIcon />} tip={t("raidModals.softres.remove")} className="rd-chip-x"
                                    onClick={() => patch({ hardReserves: draft.hardReserves.filter((x) => x.id !== hr.id) })}
                                />
                            </span>
                        ))}
                    </div>
                )}
            </div>
        </form>
    );
}

export default function SoftresModal({ ctx, open, onClose }: { ctx: RaidCtx; open: boolean; onClose: () => void }) {
    const t = useT();
    const { data, eventId, onChanged } = ctx;
    const { softresCatalogue, softresEdition, event: ev } = data;
    const toast = useToast();

    // The raid the dialog works for: this raid, or another raid of its group (#811).
    const groupRaids = useMemo(() => {
        const raids = data.raidGroup?.raids || [];
        return raids.length > 1 ? raids : [];
    }, [data.raidGroup]);
    // A raid's list. In a group always the group's entry, the page's own raid too: it carries the
    // group card's ids and text and whether the list is on it. Outside a group the raid's own record.
    const listOf = (id: string): ListState => {
        const r = groupRaids.find((x) => x.id === id);
        return r ? (r.softres || null) : (id === eventId ? data.eventSoftres : null);
    };

    const [raidId, setRaidId] = useState(eventId);
    // A raid picked before the group changed under the open dialog is no target any more.
    const effectiveId = raidId === eventId || groupRaids.some((r) => r.id === raidId) ? raidId : eventId;
    const groupRaid = groupRaids.find((r) => r.id === effectiveId) || null;
    const so = listOf(effectiveId);
    const suggested = groupRaid ? (groupRaid.softresSuggested || []) : (data.softresSuggested || []);
    const raidTitle = groupRaid?.title || ev.title;

    const [mode, setMode] = useState<Mode>(so?.url ? "post" : "create");
    const [busy, setBusy] = useState(false);
    const [canCreate, setCanCreate] = useState(false);
    const noEdition = !softresCatalogue.length;

    const [softresUrl, setSoftresUrl] = useState(so?.url || "");
    const [softresEditUrl, setSoftresEditUrl] = useState(so?.editUrl || "");
    const [message, setMessage] = useState(so?.postedMessage || "");

    // A raid: its own list, its own tab to start on, its own links.
    const startOn = (id: string) => {
        const next = listOf(id);
        setRaidId(id);
        setMode(next?.url ? "post" : "create");
        setSoftresUrl(next?.url || "");
        setSoftresEditUrl(next?.editUrl || "");
        setMessage(next?.postedMessage || "");
    };
    const pickRaid = (id: string) => { if (id !== effectiveId) startOn(id); };

    // The dialog stays mounted while the page moves to another raid: every opening, every other
    // page raid and a picked raid that left the group start over on the page's raid.
    const openKey = open ? eventId : "";
    const [seenKey, setSeenKey] = useState(openKey);
    if (seenKey !== openKey) {
        setSeenKey(openKey);
        if (openKey) startOn(openKey);
    } else if (effectiveId !== raidId) {
        startOn(eventId);
    }

    const run: Run = async (fn, after) => {
        setBusy(true);
        try {
            const r = await fn();
            after?.();
            onChanged(r.message);
        } catch (err) {
            toast((err as ApiError).message, "err");
        } finally {
            setBusy(false);
        }
    };

    const saveLink = (e: React.FormEvent) => {
        e.preventDefault();
        run(() => linkSoftres({ event: effectiveId, softresUrl, softresEditUrl }), () => setMode("post"));
    };
    const post = (e: React.FormEvent) => {
        e.preventDefault();
        // An untouched text goes as "no message": the server keeps the card's own (a group's shared one).
        const changed = message !== (so?.postedMessage || "");
        run(() => postRaidSoftres({ event: effectiveId, message: changed ? message : undefined }));
    };

    // The card in the channel (a group's: the shared one); `onCard` = this list is on it.
    const posted = !!(so?.postedChannelId && so?.postedMessageId);
    const onCard = posted && so?.posted !== false;
    const channel = ev.channelName || ev.channelId;
    const modes = [
        ...(so?.url ? [{ value: "post" as Mode, label: t("raidModals.softres.modePost") }] : []),
        { value: "create" as Mode, label: so?.url ? t("raidModals.softres.modeRecreate") : t("raidModals.softres.modeCreate") },
        { value: "link" as Mode, label: t("raidModals.softres.modeLink") },
    ];

    const title = groupRaid
        ? t("raidModals.softres.titleRaid", { index: groupRaid.index })
        : mode === "create" ? t("raidModals.softres.titleCreate") : mode === "link" ? t("raidModals.softres.titleLink") : t("raidModals.softres.titlePost");

    const footer = (
        <>
            <Button variant="ghost" onClick={onClose}>{t("common.cancel")}</Button>
            {mode === "create" && (
                <Button type="submit" form="rd-softres-form" icon="softres" running={busy} disabled={noEdition || !canCreate}>
                    {groupRaid ? t("raidModals.softres.createFor", { index: groupRaid.index }) : t("raidModals.softres.create")}
                </Button>
            )}
            {mode === "link" && <Button type="submit" variant="go" icon={<SaveIcon />} form="rd-softres-form" running={busy}>{t("raidModals.softres.saveLink")}</Button>}
            {mode === "post" && <Button type="submit" form="rd-softres-form" icon="discord" running={busy}>{posted ? t("raidModals.shared.updateMessage") : t("raidModals.softres.postChannel")}</Button>}
        </>
    );

    return (
        <Modal
            open={open} onClose={onClose} icon="softres" tone={so?.url ? "ok" : "mid"}
            kicker={raidTitle} title={title}
            width={640} footer={footer}
            hint={mode === "post" && channel ? t("raidModals.shared.inChannel", { channel }) : undefined}
        >
            <div className="rd-dlg-stack">
                {groupRaids.length > 0 && (
                    <div className="field rd-raid-pick">
                        <label className="tipped" data-tip={t("raidModals.softres.raidPick")} data-tip-sub={t("raidModals.softres.raidPickTip")}>
                            {t("raidModals.softres.raidPick")}
                        </label>
                        {/* one tile per raid, wrapping into even rows: no raid is ever cut off */}
                        <Segment<string>
                            ariaLabel={t("raidModals.softres.raidPick")} value={effectiveId} onChange={pickRaid}
                            options={groupRaids.map((r) => {
                                const label = t("raidModals.softres.raidOption", { index: r.index, title: r.title });
                                return { value: r.id, label, tip: r.title.length > LONG_TITLE ? label : undefined };
                            })}
                        />
                    </div>
                )}

                <Segment<Mode> ariaLabel="Softres" size="sm" value={mode} onChange={setMode} options={modes} />

                {mode === "create" && noEdition && (
                    <p className="rd-muted" role="note">{t(data.softresOff ? "raidModals.softres.off" : "raidModals.softres.noEdition")}</p>
                )}
                {mode === "create" && !noEdition && (
                    <CreateForm
                        key={effectiveId} raidId={effectiveId} suggested={suggested} catalogue={softresCatalogue} edition={softresEdition}
                        run={run} onReady={setCanCreate} onCreated={() => setMode("post")}
                    />
                )}

                {mode === "link" && (
                    <form id="rd-softres-form" className="rd-form" onSubmit={saveLink}>
                        <div className="field">
                            <label htmlFor="rd-softres-url">{t("raidModals.softres.viewUrl")}</label>
                            <input id="rd-softres-url" type="url" value={softresUrl} onChange={(e) => setSoftresUrl(e.target.value)} placeholder="https://softres.it/raid/..." required />
                        </div>
                        <div className="field">
                            <label htmlFor="rd-softres-edit">{t("raidModals.softres.editUrl")} <span className="rd-muted">{t("raidModals.shared.optional")}</span></label>
                            <input id="rd-softres-edit" type="url" value={softresEditUrl} onChange={(e) => setSoftresEditUrl(e.target.value)} placeholder="https://softres.it/raid/...?adminToken=..." />
                        </div>
                    </form>
                )}

                {mode === "post" && so?.url && (
                    <form id="rd-softres-form" className="rd-form" onSubmit={post}>
                        <div className="rd-sheetrow">
                            <WowIcon name="softres" size={24} />
                            <span className="rd-sheetrow-text">
                                <b>{t("raidModals.softres.instances", { count: (so.instances || []).length })} · {t("raidModals.softres.perPlayer", { count: so.amount || 1 })}</b>
                                <span className="rd-muted">{so.hardReserveCount ? t("raidModals.softres.hardCount", { count: so.hardReserveCount }) : t("raidModals.softres.noHard")}</span>
                            </span>
                            {onCard
                                ? <Badge tone="ok">{t("raidModals.shared.posted")}</Badge>
                                : <Badge tone="mid">{t(posted ? "raidModals.softres.notOnCard" : "raidModals.shared.notPosted")}</Badge>}
                            <a className="ibtn sm" href={so.url} target="_blank" rel="noopener noreferrer" data-tip={t("raidModals.softres.viewList")} aria-label={t("raidModals.softres.viewList")}><ExternalIcon /></a>
                            {so.editUrl && <a className="ibtn sm" href={so.editUrl} target="_blank" rel="noopener noreferrer" data-tip={t("raidModals.softres.editList")} data-tip-sub={t("raidModals.softres.editListSub")} aria-label={t("raidModals.softres.editList")}><WowIcon name="tasks" size={20} /></a>}
                        </div>
                        <div className="field">
                            <label htmlFor="rd-softres-msg">{t("raidModals.shared.message")} <span className="rd-muted">{t("raidModals.shared.optional")}</span></label>
                            <input id="rd-softres-msg" type="text" value={message} onChange={(e) => setMessage(e.target.value)} placeholder={t("raidModals.softres.messagePlaceholder")} />
                        </div>
                        {!!data.raidGroup && <p className="rd-muted rd-small" role="note">{t("raidModals.softres.groupHint")}</p>}
                        {posted && so.postedChannelId && so.postedMessageId && (
                            <a className="mlink rd-small" href={messageLink(data.guildId, so.postedChannelId, so.postedMessageId)} target="_blank" rel="noopener noreferrer">{t("raidModals.shared.openPosted")}</a>
                        )}
                    </form>
                )}
            </div>
        </Modal>
    );
}
