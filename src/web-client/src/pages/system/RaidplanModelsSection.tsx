import { useMemo, useRef, useState } from "react";
import { deleteRaidplanModel, getRaidplanModelList, uploadRaidplanModelFile, type RaidplanModelInfo } from "../../api";
import { useApi } from "../../hooks/useApi";
import { useT } from "../../i18n";
import { PartHead } from "../../components/ui/layout/PartHead";
import { Button, IconButton, useConfirm } from "../../components/ui";
import DataTable, { type Column } from "../../components/ui/table/DataTable";
import { TrashIcon, UploadIcon } from "../../components/ui/icons/icons";
import { useTableSort, type SortValue } from "../../lib/ui/tableSort";
import { num } from "../../lib/system/systemFormat";
import { checkPicked, modelKind, type FolderProblem } from "../../lib/system/modelUpload";
import { resetRaidplanModels } from "../../components/raidplan/raidplanModelsCache";

// "Modell-Figuren": the sprites of the raid plan stage (docs/raidplan/models.md). A full admin uploads the output of
// `npm run forever:models` as a folder - one model folder or the folder above many - so the figures reach production
// without a session cookie in a script. Every folder is checked first like the server does (lib/system/modelUpload);
// a broken one is skipped and named, the others go up file by file, the PNGs first and meta.json last (the list
// names a set only once its meta.json is there). Below: the models on the server, sortable, each with its preview
// (direction 0), its height and a delete button. After an upload one line sums it up; only skipped or failed folders
// are listed, the uploaded ones fold away behind a disclosure so a big batch does not push the table down.
// Loaded lazily by UploadsTab.

type SortKey = "key" | "height" | "dirs";
const SORT_DEFAULTS: Record<SortKey, "asc" | "desc"> = { key: "asc", height: "desc", dirs: "desc" };

type Row = RaidplanModelInfo & { key: string };
type Result = { key: string; tone: "ok" | "bad"; text: string };
type Progress = { key: string; done: number; total: number };

/** Sort by kind (boss, mob, display), then by the number of the key. */
function keyOrder(key: string): string {
    const n = Number(key.slice(key.indexOf("-") + 1)) || 0;
    return `${key.slice(0, key.indexOf("-"))}-${String(n).padStart(10, "0")}`;
}

export default function RaidplanModelsSection() {
    const t = useT();
    const ask = useConfirm();
    const status = useApi(() => getRaidplanModelList(), []);
    const sort = useTableSort<SortKey>("sy-models-sort", SORT_DEFAULTS, "key");
    const input = useRef<HTMLInputElement | null>(null);
    const [busy, setBusy] = useState("");
    const [progress, setProgress] = useState<Progress | null>(null);
    const [note, setNote] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
    const [results, setResults] = useState<Result[]>([]);

    const rows = useMemo<Row[]>(
        () => Object.entries(status.data?.models ?? {}).map(([key, info]) => ({ ...info, key })),
        [status.data],
    );

    // React knows no `webkitdirectory`; set as an attribute it turns the picker into a folder picker
    const bindInput = (el: HTMLInputElement | null) => {
        input.current = el;
        if (el) el.setAttribute("webkitdirectory", "");
    };

    const problemText = (p: FolderProblem) =>
        t(`system.models.problem.${p.code}`, "file" in p ? { file: p.file } : undefined);

    const errorText = (e: unknown) => {
        const code = (e as { code?: string }).code;
        if (code === "invalid") return t("system.models.problem.invalid");
        if (code === "too_large" || code === "http_413") return t("system.models.problem.tooLarge");
        return (e as Error).message;
    };

    const upload = async (picked: File[]) => {
        // the same folder may be picked again after a fix
        if (input.current) input.current.value = "";
        setNote({ tone: "ok", text: t("system.models.checking") });
        setResults([]);
        setBusy("upload");
        try {
            const folders = await checkPicked(picked);
            if (!folders.length) {
                setNote({ tone: "bad", text: t("system.models.none") });
                return;
            }
            const out: Result[] = [];
            for (const folder of folders) {
                if (folder.problem) {
                    out.push({ key: folder.key, tone: "bad", text: t("system.models.resultSkipped", { reason: problemText(folder.problem) }) });
                    continue;
                }
                let failed = "";
                for (let i = 0; i < folder.files.length; i++) {
                    setProgress({ key: folder.key, done: i, total: folder.files.length });
                    try {
                        await uploadRaidplanModelFile(folder.key, folder.files[i], folder.files[i].name);
                    } catch (e) {
                        failed = `${folder.files[i].name}: ${errorText(e)}`;
                        break;
                    }
                }
                out.push(failed
                    ? { key: folder.key, tone: "bad", text: t("system.models.resultFailed", { reason: failed }) }
                    : { key: folder.key, tone: "ok", text: t("system.models.resultOk") });
                setResults([...out]);
            }
            setResults(out);
            const ok = out.filter((r) => r.tone === "ok").length;
            setNote({ tone: ok === out.length ? "ok" : "bad", text: t("system.models.summary", { ok, total: out.length }) });
            if (ok) {
                // the stage of an open raid plan asks again on its next mount
                resetRaidplanModels();
                status.reload();
            }
        } catch (e) {
            setNote({ tone: "bad", text: t("system.models.failed", { error: (e as Error).message }) });
        } finally {
            setProgress(null);
            setBusy("");
        }
    };

    const remove = async (row: Row) => {
        const ok = await ask({
            title: t("system.models.removeTitle", { key: row.key }),
            text: t("system.models.removeText"),
            action: t("system.models.remove"),
            tone: "danger",
        });
        if (!ok) return;
        setBusy(row.key);
        setNote(null);
        setResults([]);
        try {
            await deleteRaidplanModel(row.key);
            setNote({ tone: "ok", text: t("system.models.removed", { key: row.key }) });
            resetRaidplanModels();
            status.reload();
        } catch (e) {
            setNote({ tone: "bad", text: t("system.models.failed", { error: (e as Error).message }) });
        } finally {
            setBusy("");
        }
    };

    const columns: Column<Row, SortKey>[] = [
        {
            id: "pic",
            className: "sy-model-pic",
            cell: (row) => (
                <img className="sy-model-thumb" src={`/rp-model/${row.key}/0.png?v=${row.v}`} alt={t("system.models.previewAlt", { key: row.key })} loading="lazy" />
            ),
        },
        {
            id: "key",
            label: t("system.models.colModel"),
            sortKey: "key",
            className: "sy-model-key",
            cell: (row) => (
                <>
                    <span className="sy-model-name">{row.key}</span>
                    <span className="sy-model-kind">{t(`system.models.kind.${modelKind(row.key)}`)}</span>
                </>
            ),
        },
        {
            id: "height",
            label: t("system.models.colHeight"),
            sortKey: "height",
            tip: t("system.models.colHeightTip"),
            className: "sy-model-num",
            cell: (row) => t("system.models.height", { n: num(row.height, 1) }),
        },
        {
            id: "dirs",
            label: t("system.models.colDirs"),
            sortKey: "dirs",
            tip: t("system.models.colDirsTip"),
            className: "sy-model-num sy-model-dirs",
            cell: (row) => t("system.models.dirs", { count: row.dirs }),
        },
        {
            id: "actions",
            actions: true,
            className: "sy-model-actions",
            cell: (row) => (
                <IconButton icon={<TrashIcon />} tone="danger" size="sm" disabled={!!busy}
                    tip={t("system.models.remove")} tipSub={t("system.models.removeText")}
                    onClick={() => void remove(row)} />
            ),
        },
    ];

    const bad = results.filter((r) => r.tone === "bad");
    const good = results.filter((r) => r.tone === "ok");

    const sortValue = (row: Row, key: SortKey): SortValue => {
        if (key === "height") return row.height;
        if (key === "dirs") return row.dirs;
        return keyOrder(row.key);
    };

    return (
        <section className="sy-section sy-models" aria-label={t("system.models.title")}>
            <PartHead
                icon="system"
                tone="system"
                title={t("system.models.title")}
                tip={t("system.models.tip")}
                tipSub={t("system.models.tipSub")}
                action={(
                    <Button variant="go" size="sm" icon={<UploadIcon />} running={busy === "upload"} disabled={!!busy}
                        data-tip={t("system.models.uploadTip")} data-tip-sub={t("system.models.uploadSub")}
                        onClick={() => input.current?.click()}>
                        {t("system.models.upload")}
                    </Button>
                )}
            />
            <input
                ref={bindInput}
                type="file"
                multiple
                hidden
                aria-label={t("system.models.upload")}
                onChange={(e) => { const list = Array.from(e.target.files ?? []); if (list.length) void upload(list); }}
            />
            {status.error && !status.data && <p className="hint" role="alert">{t("system.models.loadFailed", { error: status.error.message })}</p>}
            {progress && <p className="sy-items-line sy-model-progress" role="status">{t("system.models.progress", progress)}</p>}
            {note && !progress && <p className={`sy-backup-note${note.tone === "bad" ? " sy-backup-note-bad" : ""}`} role="status">{note.text}</p>}
            {bad.length > 0 && (
                <ul className="sy-model-results" aria-label={t("system.models.problemsLabel")}>
                    {bad.map((r) => (
                        <li key={r.key} className="sy-model-bad">
                            <span className="sy-model-name">{r.key}</span> {r.text}
                        </li>
                    ))}
                </ul>
            )}
            {good.length > 0 && !progress && (
                <details className="sy-model-done">
                    <summary>{t("system.models.uploadedList", { count: good.length })}</summary>
                    <p className="sy-model-done-keys">{good.map((r) => r.key).join(", ")}</p>
                </details>
            )}
            {status.data && (
                <>
                    <p className="sy-items-line">{t("system.models.count", { count: rows.length })}</p>
                    <DataTable
                        rows={rows}
                        columns={columns}
                        rowKey={(row) => row.key}
                        sort={sort}
                        sortValue={sortValue}
                        className="idx sy-model-table"
                        pageSize={20}
                        empty={<p className="hint">{t("system.models.empty")}</p>}
                    />
                </>
            )}
        </section>
    );
}
