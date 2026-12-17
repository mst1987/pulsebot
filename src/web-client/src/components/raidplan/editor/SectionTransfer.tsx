// One boss section as a file (docs/raidplan/export.md): the "Export" / "Import" entries of the editor's
// "More" menu. Export downloads the section's SAVED board, animations and tactic without players; import
// sends a file (without its embedded map: proxy limit, see splitEmbeddedMap) to the server, which checks it
// against the open section, then (after a confirmation that
// lists what is lost) puts the answer into the editor as one undoable step. Nothing is stored before
// "Save"; only an embedded map is uploaded at once (the confirmation says so).
import { useEffect, useRef, type ReactNode } from "react";
import { Download, Upload } from "lucide-react";
import { useConfirm } from "../../ui";
import { useJobs } from "../../shell/Jobs";
import { useT } from "../../../i18n";
import {
    exportRaidplanSection, importRaidplanSection, uploadRaidplanMap,
    type ApiError, type RaidplanBoard, type RaidplanSectionImport,
} from "../../../api";
import { versionLabel } from "../../../lib/raidplan/versions";
import { prepareMapFile } from "./mapUpload";
import type { ToolItem } from "./ToolMenu";

/** The largest file the client sends (the server's import limit). */
export const MAX_IMPORT_BYTES = 8 * 1024 * 1024;

export type SectionTransferOptions = {
    /** a plan (event id) or a template (id) */
    target: { event: string } | { template: string };
    /** the open section */
    bossKey: string;
    bossName: string;
    /** the open section has unsaved changes (the export holds the saved state only) */
    dirty: boolean;
    canWrite: boolean;
    /** where the section's own map is uploaded; null = the section has none (Standard) */
    mapKey: string | null;
    /** puts the checked board into the section it was checked for (one undo step) */
    apply: (bossKey: string, board: RaidplanBoard) => void;
    /** an embedded map was uploaded: reload the map list */
    onMapChanged?: () => void;
    /** the editor's draft (bossKey -> board): the import's toast closes once the imported board is no longer there (undo) */
    draft?: Record<string, unknown>;
};

/** The one toast of an import: a newer import replaces it, an undo closes it. */
export const IMPORT_TOAST = "raidplan-section-import";

/** The file name: `raidplan-<boss>-<yyyy-mm-dd>.json`. */
export function exportFileName(bossKey: string, now = new Date()): string {
    const safe = bossKey.replace(/[^a-z0-9_-]+/gi, "-").replace(/^-+|-+$/g, "") || "section";
    return `raidplan-${safe}-${now.toISOString().slice(0, 10)}.json`;
}

/** A `data:` URL as a File (the embedded map of an import). */
export function dataUrlToFile(dataUrl: string, name: string): File | null {
    const m = /^data:([^;,]+);base64,(.*)$/s.exec(dataUrl);
    if (!m) return null;
    const bin = atob(m[2]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new File([bytes], name, { type: m[1] });
}

function download(name: string, content: string) {
    const url = URL.createObjectURL(new Blob([content], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** The largest embedded map that is taken over (the map store's `LIMITS.mapBytes`, as the server checks it). */
export const MAX_EMBEDDED_MAP_BYTES = 3 * 1024 * 1024;

export type SplitImport = {
    /** what is sent to the server: the file with `map: null` when it embedded one */
    body: string;
    /** the embedded map, checked: uploaded through the map route after the confirmation */
    map: { mime: string; dataUrl: string; bytes: number } | null;
    warning: "map_invalid" | "map_too_large" | null;
};

/**
 * Takes an embedded map out of an import file before it is sent. A reverse proxy answers bodies above 1 MB
 * with a 413 before the bot sees them (docs/deployment.md), and a map as base64 is a third larger than the
 * picture: the file alone would not get through. The map goes its own way instead, through the map upload,
 * which shrinks it under the proxy limit. The checks the server made on it (data URL of a PNG / JPEG / WebP,
 * at most 3 MB) are made here; the map route sniffs the bytes again. A file that is no JSON or embeds no
 * map is sent as it is, so the server's answer for it stays the same.
 */
export function splitEmbeddedMap(text: string): SplitImport {
    let file: unknown;
    try {
        file = JSON.parse(text);
    } catch {
        return { body: text, map: null, warning: null };
    }
    const raw = file && typeof file === "object" && !Array.isArray(file) ? (file as { map?: unknown }).map : null;
    if (!raw || typeof raw !== "object" || (raw as { kind?: unknown }).kind !== "embedded") return { body: text, map: null, warning: null };
    const body = JSON.stringify({ ...(file as object), map: null });
    const dataUrl = (raw as { dataUrl?: unknown }).dataUrl;
    const m = typeof dataUrl === "string" ? /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl) : null;
    if (!m) return { body, map: null, warning: "map_invalid" };
    const b64 = m[2].replace(/\s+/g, "");
    const bytes = Math.floor((b64.length * 3) / 4) - (b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0);
    if (bytes <= 0) return { body, map: null, warning: "map_invalid" };
    if (bytes > MAX_EMBEDDED_MAP_BYTES) return { body, map: null, warning: "map_too_large" };
    return { body, map: { mime: m[1], dataUrl: `data:${m[1]};base64,${b64}`, bytes }, warning: null };
}

export function useSectionTransfer(opts: SectionTransferOptions): { items: ToolItem[]; input: ReactNode } {
    const t = useT();
    const ask = useConfirm();
    const { notify: toast, clear: clearToast } = useJobs();
    const fileRef = useRef<HTMLInputElement>(null);
    const optsRef = useRef(opts);
    optsRef.current = opts;
    // the board the last import put into the draft; when the draft no longer holds it (undo, a later edit) its toast goes
    const imported = useRef<{ key: string; board: unknown } | null>(null);
    const draft = opts.draft;
    useEffect(() => {
        const last = imported.current;
        if (!last || !draft || draft[last.key] === last.board) return;
        imported.current = null;
        clearToast(IMPORT_TOAST);
    }, [draft, clearToast]);

    const runExport = async () => {
        const o = optsRef.current;
        try {
            const res = await exportRaidplanSection(o.target, o.bossKey);
            download(exportFileName(o.bossKey), JSON.stringify(res.file, null, 2));
            const notes = [t("raidBoard.transfer.exported", { name: o.bossName })];
            if (res.players.converted) notes.push(t("raidBoard.transfer.players", { count: res.players.converted }));
            if (res.players.dropped) notes.push(t("raidBoard.transfer.playersDropped", { count: res.players.dropped }));
            if (res.mapSkipped) notes.push(t("raidBoard.transfer.mapSkipped"));
            toast(notes.join(" "), res.mapSkipped ? "warn" : "ok");
        } catch (err) {
            toast(t("raidBoard.transfer.exportFailed", { error: (err as Error).message }), "err");
        }
    };

    const droppedLabel = (r: { ref: string; name: string }): string => (r.ref.startsWith("profile:") ? t("raidBoard.transfer.droppedProfile") : r.name || r.ref);

    const confirmText = (res: RaidplanSectionImport, name: string): ReactNode => {
        const danger: string[] = [];
        for (const w of res.warnings) {
            if (w.code === "version") danger.push(t("raidBoard.transfer.warnVersion", { from: versionLabel([], w.from || t("raidBoard.transfer.unknownVersion")), to: versionLabel([], w.to) }));
            if (w.code === "boss") danger.push(t("raidBoard.transfer.warnBoss", { from: res.source.bossName || w.from }));
        }
        const mapNote = res.warnings.some((w) => w.code === "map_too_large") ? t("raidBoard.transfer.mapTooLarge")
            : res.warnings.some((w) => w.code === "map_invalid") ? t("raidBoard.transfer.mapInvalid")
                : res.map && res.map.kind === "embedded" ? t("raidBoard.transfer.mapEmbedded")
                    : res.map && res.map.kind === "reference" ? t("raidBoard.transfer.mapReference") : "";
        const date = res.source.exportedAt ? new Date(res.source.exportedAt).toLocaleDateString() : "–";
        return (
            <div className="rp-transfer-confirm">
                <p>{t("raidBoard.transfer.confirmText", { name })}</p>
                <p className="rp-transfer-note">{t("raidBoard.transfer.fromFile", { boss: res.source.bossName || res.source.bossKey, version: versionLabel([], res.source.gameVersion || t("raidBoard.transfer.unknownVersion")), date })}</p>
                {danger.map((d) => <p key={d} className="rp-transfer-warn" role="alert">{d}</p>)}
                {res.droppedRefs.length > 0 && (
                    <>
                        <p>{t("raidBoard.transfer.dropped", { count: res.droppedRefs.length + (res.droppedMore || 0) })}</p>
                        <ul className="rp-transfer-dropped">
                            {res.droppedRefs.map((r) => <li key={r.ref}>{droppedLabel(r)}</li>)}
                            {res.droppedMore ? <li>{t("raidBoard.transfer.droppedMore", { count: res.droppedMore })}</li> : null}
                        </ul>
                    </>
                )}
                {mapNote && <p className="rp-transfer-note">{mapNote}</p>}
            </div>
        );
    };

    const runImport = async (file: File) => {
        const o = optsRef.current;
        if (file.size > MAX_IMPORT_BYTES) {
            toast(t("raidBoard.transfer.tooLarge"), "err");
            return;
        }
        let res: RaidplanSectionImport;
        let split: SplitImport;
        try {
            split = splitEmbeddedMap(await file.text());
            res = await importRaidplanSection(o.target, o.bossKey, new Blob([split.body], { type: "application/json" }));
        } catch (err) {
            toast(t("raidBoard.transfer.readFailed", { error: (err as ApiError).message }), "err");
            return;
        }
        // the server saw no map (it was taken out): its verdict comes from here
        if (split.warning) res = { ...res, warnings: [...res.warnings, { code: split.warning }] };
        else if (split.map) res = { ...res, map: { kind: "embedded", mime: split.map.mime, bytes: split.map.bytes } };
        const foreign = res.warnings.some((w) => w.code === "version" || w.code === "boss");
        const ok = await ask({
            title: t("raidBoard.transfer.confirmTitle", { name: o.bossName }),
            text: confirmText(res, o.bossName),
            action: t("raidBoard.transfer.confirmAction"),
            tone: foreign ? "danger" : "primary",
            icon: "raidplan",
            actionIcon: <Upload size={14} aria-hidden />,
        });
        if (!ok) return;
        const now = o;
        clearToast(IMPORT_TOAST);
        imported.current = null;
        now.apply(now.bossKey, res.board);
        let mapFailed = "";
        const dataUrl = split.map && now.mapKey ? split.map.dataUrl : null;
        if (dataUrl && now.mapKey) {
            try {
                const raw = dataUrlToFile(dataUrl, `${now.bossKey}-map`);
                if (!raw) throw new Error(t("raidBoard.transfer.mapInvalid"));
                const prepared = await prepareMapFile(raw);
                await uploadRaidplanMap(now.mapKey, prepared.file);
                now.onMapChanged?.();
            } catch (err) {
                mapFailed = (err as Error).message;
            }
        }
        imported.current = { key: now.bossKey, board: res.board };
        if (mapFailed) toast(t("raidBoard.transfer.mapFailed", { error: mapFailed }), "warn", { key: IMPORT_TOAST });
        else toast(t("raidBoard.transfer.imported", { name: now.bossName }), res.droppedRefs.length || foreign ? "warn" : "ok", { key: IMPORT_TOAST });
    };

    const items: ToolItem[] = [
        {
            id: "export",
            label: t("raidBoard.transfer.export"),
            icon: <Download size={14} aria-hidden />,
            sub: opts.dirty ? t("raidBoard.transfer.exportUnsaved") : t("raidBoard.transfer.exportSub"),
            onSelect: () => { void runExport(); },
        },
    ];
    if (opts.canWrite) {
        items.push({
            id: "import",
            label: t("raidBoard.transfer.import"),
            icon: <Upload size={14} aria-hidden />,
            sub: t("raidBoard.transfer.importSub"),
            onSelect: () => fileRef.current?.click(),
        });
    }

    const input = opts.canWrite ? (
        <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            data-testid="section-import-input"
            onChange={(e) => {
                const file = e.target.files && e.target.files[0];
                e.target.value = "";
                if (file) void runImport(file);
            }}
        />
    ) : null;

    return { items, input };
}
