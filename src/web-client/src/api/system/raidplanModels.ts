import { get, send, sendRaw } from "../client";

// Model sprites of the raid plan stage, uploaded by a full admin under "System" (RaidplanModelsSection.tsx).
// Contract: apiRoutes/raidplan/raidplanModels.js, docs/raidplan/models.md.

export interface RaidplanModelInfo {
    /** Version of the set (newest file mtime), the cache buster of `/rp-model/<key>/<dir>.png?v=`. */
    v: number;
    /** Height of the model in yards. */
    height: number;
    dirs: number;
    size: { width: number; height: number };
    foot: { x: number; y: number };
}

export const getRaidplanModelList = () =>
    get<{ models: Record<string, RaidplanModelInfo> }>("/api/raidplan/models");

/** One file of a set as the raw body: `0.png..7.png` (image/png) or `meta.json` (application/json). 400 `invalid`, 413 `too_large`. */
export const uploadRaidplanModelFile = (key: string, file: Blob, name: string) =>
    sendRaw<{ ok: boolean; key: string; file: string; v: number }>(
        "POST",
        `/api/raidplan/models/upload?key=${encodeURIComponent(key)}&file=${encodeURIComponent(name)}`,
        file,
        name.endsWith(".png") ? "image/png" : "application/json",
    );

export const deleteRaidplanModel = (key: string) =>
    send<{ ok: boolean; removed: boolean }>("POST", "/api/raidplan/models/delete", { key });
