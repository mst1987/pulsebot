// Folder upload of the raid plan's model sprites under "System" (RaidplanModelsSection.tsx, docs/raidplan/models.md).
// The input is what `npm run forever:models` renders: one folder per model `<key>/0.png..7.png + meta.json`, picked
// as that folder or as the parent of many. The checks mirror the server (stores/raidplan/raidplanModelStore.js
// parseMeta and limits) and scripts/forever-models/upload.js filesOf, so a broken set is reported before anything
// is sent. A broken folder is skipped; the others still go up (unlike the script, which stops all: in the browser
// the result per folder is on screen, so one bad folder need not hold back twenty good ones).

export const MAX_PNG_BYTES = 512 * 1024;
export const MAX_META_BYTES = 16 * 1024;
export const DIRECTIONS = 8;

const KEY_SHAPE = /^(?:boss|mob|display)-[1-9]\d{0,8}$/;
const FILE_SHAPE = /^(?:[0-7]\.png|meta\.json)$/;

export const isModelKey = (key: string): boolean => KEY_SHAPE.test(key);

/** What kind of model a key names: a boss, a mob or a bare display id. */
export function modelKind(key: string): "boss" | "mob" | "display" {
    if (key.startsWith("boss-")) return "boss";
    if (key.startsWith("mob-")) return "mob";
    return "display";
}

export interface ModelMetaFile {
    height: number;
    dirs: number;
    size: { width: number; height: number };
    foot: { x: number; y: number };
}

const finite = (n: unknown, min: number, max: number): n is number =>
    typeof n === "number" && Number.isFinite(n) && n >= min && n <= max;

/** The server's parseMeta: the meta of a set, or null when the server would refuse it. */
export function parseMeta(text: string): ModelMetaFile | null {
    let meta: unknown;
    try {
        // like the server: a byte order mark from a Windows editor is no error
        meta = JSON.parse(text.replace(/^\uFEFF/, ""));
    } catch {
        return null;
    }
    if (!meta || typeof meta !== "object" || Array.isArray(meta)) return null;
    const m = meta as Record<string, unknown>;
    if (!finite(m.height, 0.01, 500)) return null;
    if (!Number.isInteger(m.dirs) || (m.dirs as number) < 1 || (m.dirs as number) > DIRECTIONS) return null;
    const size = (m.size || {}) as Record<string, unknown>;
    if (!Number.isInteger(size.width) || !Number.isInteger(size.height) || !finite(size.width, 1, 4096) || !finite(size.height, 1, 4096)) return null;
    const foot = (m.foot || {}) as Record<string, unknown>;
    if (!finite(foot.x, 0, size.width as number) || !finite(foot.y, 0, size.height as number)) return null;
    return meta as ModelMetaFile;
}

/** Why a folder cannot go up; the client turns it into a text. */
export type FolderProblem =
    | { code: "badKey" }
    | { code: "noMeta" }
    | { code: "badMeta" }
    | { code: "metaTooLarge" }
    | { code: "missing"; file: string }
    | { code: "pngTooLarge"; file: string };

export interface ModelFolder {
    key: string;
    /** In upload order: the PNGs `0.png..` then `meta.json` (empty when `problem` is set). */
    files: File[];
    problem: FolderProblem | null;
}

/** The path of a picked file inside the picked folder (`webkitRelativePath`, else the bare name). */
const relPath = (file: File): string => (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;

/**
 * Groups the picked files by their folder. Only files named like a model file count, and only in a folder of their
 * own (a loose `0.png` next to the model folders has no key). Folders without such a file are left out.
 */
export function groupFolders(files: Iterable<File>): Map<string, File[]> {
    const groups = new Map<string, File[]>();
    for (const file of files) {
        const parts = relPath(file).split("/");
        if (parts.length < 2) continue;
        const name = parts[parts.length - 1];
        if (!FILE_SHAPE.test(name)) continue;
        const folder = parts[parts.length - 2];
        const list = groups.get(folder);
        if (list) list.push(file);
        else groups.set(folder, [file]);
    }
    return groups;
}

/** Reads and checks one folder like upload.js filesOf: the files in upload order, or the first problem. */
export async function checkFolder(key: string, files: File[]): Promise<ModelFolder> {
    const fail = (problem: FolderProblem): ModelFolder => ({ key, files: [], problem });
    if (!isModelKey(key)) return fail({ code: "badKey" });
    const byName = new Map(files.map((f) => [f.name, f]));
    const metaFile = byName.get("meta.json");
    if (!metaFile) return fail({ code: "noMeta" });
    if (metaFile.size > MAX_META_BYTES) return fail({ code: "metaTooLarge" });
    const meta = parseMeta(await metaFile.text());
    if (!meta) return fail({ code: "badMeta" });
    const out: File[] = [];
    for (let dir = 0; dir < meta.dirs; dir++) {
        const name = `${dir}.png`;
        const png = byName.get(name);
        if (!png) return fail({ code: "missing", file: name });
        if (png.size > MAX_PNG_BYTES) return fail({ code: "pngTooLarge", file: name });
        out.push(png);
    }
    out.push(metaFile);
    return { key, files: out, problem: null };
}

/** All picked folders checked, sorted by key, before the first request goes out. */
export async function checkPicked(files: Iterable<File>): Promise<ModelFolder[]> {
    const groups = groupFolders(files);
    const checked = await Promise.all([...groups].map(([key, list]) => checkFolder(key, list)));
    return checked.sort((a, b) => a.key.localeCompare(b.key));
}
