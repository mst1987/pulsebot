import { useRef, useState } from "react";
import { clearGearFinderItems, getForeverItems, uploadForeverItems } from "../../api";
import { useApi } from "../../hooks/useApi";
import { useT } from "../../i18n";
import { PartHead } from "../../components/ui/layout/PartHead";
import { Button } from "../../components/ui/Button";
import { formatDateTime } from "../../lib/format";

// "Forever-Item-Daten": the item table of the WoW Forever client the Gear Finder
// ("Mein Profil" > "Gear Finder") works with. One line for what is there, one
// button to upload a new JSON file; the server checks the format. The page is
// the full admins' one, the server answers only a super admin.

// File.text() where there is one, FileReader otherwise (older browsers, jsdom).
function readText(file: File): Promise<string> {
    if (typeof file.text === "function") return file.text();
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ""));
        reader.onerror = () => reject(reader.error ?? new Error("read failed"));
        reader.readAsText(file);
    });
}

export default function ForeverItemsSection() {
    const t = useT();
    const status = useApi(() => getForeverItems(), []);
    const input = useRef<HTMLInputElement>(null);
    const [running, setRunning] = useState(false);
    const [note, setNote] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);

    const upload = async (file: File) => {
        setRunning(true);
        setNote(null);
        try {
            const text = await readText(file);
            try {
                JSON.parse(text);
            } catch {
                setNote({ tone: "bad", text: t("system.foreverItems.badFile") });
                return;
            }
            const res = await uploadForeverItems(text);
            clearGearFinderItems();
            setNote({ tone: "ok", text: t("system.foreverItems.done", { count: res.count, build: String(res.build ?? "?") }) });
            status.reload();
        } catch (e) {
            // 413 from the server (`too_large`) or from the proxy before it (an HTML page, `http_413`)
            const code = (e as { code?: string }).code;
            const tooLarge = code === "too_large" || code === "http_413";
            const text = code === "no_compression" ? t("system.foreverItems.noCompression")
                : tooLarge ? t("system.foreverItems.tooLarge")
                    : t("system.foreverItems.failed", { error: (e as Error).message });
            setNote({ tone: "bad", text });
        } finally {
            setRunning(false);
            if (input.current) input.current.value = "";
        }
    };

    const data = status.data;
    const uploaded = data?.uploadedAt ? Date.parse(data.uploadedAt) : NaN;
    const date = Number.isFinite(uploaded) ? formatDateTime(uploaded) : "?";
    return (
        <section className="sy-section sy-items" aria-label={t("system.foreverItems.title")}>
            <PartHead
                icon="system"
                tone="system"
                title={t("system.foreverItems.title")}
                tip={t("system.foreverItems.tip")}
                tipSub={t("system.foreverItems.tipSub")}
                action={(
                    <Button variant="run" icon="system" running={running} onClick={() => input.current?.click()}>
                        {running ? t("system.foreverItems.uploading") : t("system.foreverItems.upload")}
                    </Button>
                )}
            />
            <input
                ref={input}
                type="file"
                accept=".json,application/json"
                hidden
                aria-label={t("system.foreverItems.upload")}
                onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); }}
            />
            {note && <p className={`sy-backup-note${note.tone === "bad" ? " sy-backup-note-bad" : ""}`} role="status">{note.text}</p>}
            {status.error && !data && <p className="hint" role="alert">{t("system.foreverItems.loadFailed", { error: status.error.message })}</p>}
            {data && (
                <p className="sy-items-line">
                    {!data.present
                        ? t("system.foreverItems.none")
                        : data.uploadedBy
                            ? t("system.foreverItems.present", { count: data.count, build: String(data.build ?? "?"), date, by: data.uploadedBy })
                            : t("system.foreverItems.presentNoBy", { count: data.count, build: String(data.build ?? "?"), date })}
                </p>
            )}
        </section>
    );
}
