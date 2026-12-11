import { useMemo, useRef, useState } from "react";
import { deleteRaidArt, getRaidArt, uploadRaidArt, type RaidArtInstance } from "../../api";
import { useApi } from "../../hooks/useApi";
import { useT } from "../../i18n";
import { PartHead } from "../../components/ui/layout/PartHead";
import { Badge, Button, IconButton, useConfirm } from "../../components/ui";
import DataTable, { type Column } from "../../components/ui/table/DataTable";
import Chip from "../../components/ui/Chip";
import { ImageIcon, TrashIcon } from "../../components/ui/icons/icons";
import { useContentVersion } from "../../hooks/useContentVersion";
import { useTableSort, type SortValue } from "../../lib/ui/tableSort";
import { formatDateTime } from "../../lib/format";

// "Raidbilder": an own picture per instance, which replaces Blizzard's zone art in
// every Discord message showing a raid picture (embedLook.ruleSetLook). One game
// version at a time (chips, starting on the content switch's version), one row per raid: the picture as it shows now, where
// it comes from, when it was uploaded, and the two actions. Only a super admin
// gets here; the server checks the file again (JPEG/PNG, at most 1 MB).

type SortKey = "name" | "source" | "date";
const SORT_DEFAULTS: Record<SortKey, "asc" | "desc"> = { name: "asc", source: "asc", date: "desc" };
const ACCEPT = "image/jpeg,image/png";

/** Where the picture of a row comes from: 0 own, 1 Blizzard, 2 none — also the sort order, the gaps last. */
function sourceRank(i: RaidArtInstance): number {
    if (i.present) return 0;
    return i.fallback ? 1 : 2;
}

export default function RaidArtSection() {
    const t = useT();
    const ask = useConfirm();
    const status = useApi(() => getRaidArt(), []);
    const sort = useTableSort<SortKey>("sy-raid-art-sort", SORT_DEFAULTS, "name");
    const input = useRef<HTMLInputElement>(null);
    const target = useRef<string>("");
    const content = useContentVersion();
    const [busy, setBusy] = useState("");
    const [note, setNote] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);

    const [picked, setPicked] = useState("");

    const versions = useMemo(() => status.data?.versions ?? [], [status.data]);
    // Systemstatus is a neutral page (menu.json), the content switch is hidden there, so the
    // chips stay: they start on the version of the content switch (outside the shell the main
    // version), a chip picked here wins, else the first version
    const wanted = content.version || content.mainVersion;
    const version = versions.find((v) => v.id === picked) || versions.find((v) => v.id === wanted) || versions[0];
    const maxMb = Math.round(((status.data?.maxBytes ?? 1048576) / 1048576) * 10) / 10;

    const choose = (id: string) => {
        target.current = id;
        input.current?.click();
    };

    const upload = async (file: File) => {
        const id = target.current;
        const name = version?.instances.find((i) => i.id === id)?.name || id;
        setNote(null);
        // the same file may be picked again after a refusal or an upload
        if (input.current) input.current.value = "";
        if (!/^image\/(jpeg|png)$/.test(file.type)) {
            setNote({ tone: "bad", text: t("system.raidArt.badFile") });
            return;
        }
        if (status.data && file.size > status.data.maxBytes) {
            setNote({ tone: "bad", text: t("system.raidArt.tooLarge", { mb: maxMb }) });
            return;
        }
        setBusy(id);
        try {
            await uploadRaidArt(id, file);
            setNote({ tone: "ok", text: t("system.raidArt.done", { name }) });
            status.reload();
        } catch (e) {
            const code = (e as { code?: string }).code;
            const text = code === "too_large" || code === "http_413" ? t("system.raidArt.tooLarge", { mb: maxMb })
                : code === "invalid" ? t("system.raidArt.badFile")
                    : t("system.raidArt.failed", { error: (e as Error).message });
            setNote({ tone: "bad", text });
        } finally {
            setBusy("");
        }
    };

    const remove = async (row: RaidArtInstance) => {
        const ok = await ask({
            title: t("system.raidArt.removeTitle", { name: row.name }),
            text: row.fallback ? t("system.raidArt.removeTextFallback") : t("system.raidArt.removeTextNone"),
            action: t("system.raidArt.remove"),
            tone: "danger",
        });
        if (!ok) return;
        setBusy(row.id);
        setNote(null);
        try {
            await deleteRaidArt(row.id);
            setNote({ tone: "ok", text: t("system.raidArt.removed", { name: row.name }) });
            status.reload();
        } catch (e) {
            setNote({ tone: "bad", text: t("system.raidArt.failed", { error: (e as Error).message }) });
        } finally {
            setBusy("");
        }
    };

    const columns: Column<RaidArtInstance, SortKey>[] = [
        {
            id: "pic",
            className: "sy-art-pic",
            cell: (row) => {
                const src = row.url || row.fallback;
                return src
                    ? <img className="sy-art-thumb" src={src} alt={t("system.raidArt.previewAlt", { name: row.name })} loading="lazy" />
                    : <span className="sy-art-thumb sy-art-empty" aria-hidden="true" />;
            },
        },
        { id: "name", label: t("system.raidArt.colRaid"), sortKey: "name", className: "sy-art-raid", cell: (row) => <span className="sy-art-name">{row.name}</span> },
        {
            id: "source",
            label: t("system.raidArt.colSource"),
            sortKey: "source",
            tip: t("system.raidArt.colSourceTip"),
            className: "sy-art-src",
            cell: (row) => (row.present
                ? <span>{t("system.raidArt.sourceOwn")}</span>
                : row.fallback
                    ? <span className="sy-art-muted">{t("system.raidArt.sourceBlizzard")}</span>
                    : <Badge tone="mid">{t("system.raidArt.sourceNone")}</Badge>),
        },
        {
            id: "date",
            label: t("system.raidArt.colDate"),
            sortKey: "date",
            className: "sy-art-date",
            cell: (row) => (row.uploadedAt ? formatDateTime(Date.parse(row.uploadedAt)) : <span className="sy-art-muted">–</span>),
        },
        {
            id: "actions",
            actions: true,
            className: "sy-art-actions",
            cell: (row) => (
                <>
                    <Button variant="go" size="sm" icon={<ImageIcon />} running={busy === row.id} disabled={!!busy} onClick={() => choose(row.id)}>
                        {row.present ? t("system.raidArt.replace") : t("system.raidArt.upload")}
                    </Button>
                    {row.present && (
                        <IconButton icon={<TrashIcon />} tone="danger" size="sm" disabled={!!busy}
                            tip={t("system.raidArt.remove")} tipSub={row.fallback ? t("system.raidArt.removeTextFallback") : t("system.raidArt.removeTextNone")}
                            onClick={() => void remove(row)} />
                    )}
                </>
            ),
        },
    ];

    const sortValue = (row: RaidArtInstance, key: SortKey): SortValue => {
        if (key === "source") return sourceRank(row);
        if (key === "date") return row.uploadedAt ? Date.parse(row.uploadedAt) : 0;
        return row.name.toLowerCase();
    };

    const own = version ? version.instances.filter((i) => i.present).length : 0;
    return (
        <section className="sy-section sy-art" aria-label={t("system.raidArt.title")}>
            <PartHead
                icon="system"
                tone="system"
                title={t("system.raidArt.title")}
                tip={t("system.raidArt.tip")}
                tipSub={t("system.raidArt.tipSub", { mb: maxMb })}
            />
            <input
                ref={input}
                type="file"
                accept={ACCEPT}
                hidden
                aria-label={t("system.raidArt.upload")}
                onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); }}
            />
            {status.error && !status.data && <p className="hint" role="alert">{t("system.raidArt.loadFailed", { error: status.error.message })}</p>}
            {note && <p className={`sy-backup-note${note.tone === "bad" ? " sy-backup-note-bad" : ""}`} role="status">{note.text}</p>}
            {versions.length > 1 && version && (
                <div className="chip-row sy-art-versions" role="group" aria-label={t("system.raidArt.versions")}>
                    {versions.map((v) => (
                        <Chip key={v.id} pressed={v.id === version.id} onClick={() => setPicked(v.id)}>{v.label}</Chip>
                    ))}
                </div>
            )}
            {version && (
                <>
                    <p className="sy-items-line">{t("system.raidArt.count", { version: version.label, own, total: version.instances.length })}</p>
                    <DataTable
                        rows={version.instances}
                        columns={columns}
                        rowKey={(row) => row.id}
                        sort={sort}
                        sortValue={sortValue}
                        className="idx sy-art-table"
                        empty={<p className="hint">{t("system.raidArt.empty")}</p>}
                    />
                </>
            )}
        </section>
    );
}
