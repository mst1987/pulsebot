import { get, send, sendRaw } from "../client";

// Own raid pictures per instance, uploaded by a super admin under "System". They replace Blizzard's zone art in
// every Discord message that shows a raid picture. Contract: apiRoutes/system/raidArt.js.

export interface RaidArtInstance {
    id: string;
    name: string;
    present: boolean;
    /** The public path `/raid-art/<id>?v=<mtime>`, "" without an own picture. */
    url: string;
    uploadedAt: string | null;
    /** Blizzard's zone art the instance shows without an own picture, "" when it has none. */
    fallback: string;
}

export interface RaidArtVersion {
    id: string;
    label: string;
    instances: RaidArtInstance[];
}

export interface RaidArtOverview {
    maxBytes: number;
    versions: RaidArtVersion[];
}

export interface RaidArtUpload {
    ok: boolean;
    instance: string;
    url: string;
    uploadedAt: string;
}

export const getRaidArt = () => get<RaidArtOverview>("/api/system/raid-art");

/** The picture goes as the raw body (JPEG or PNG, at most 1 MB): 413 `too_large`, 400 `invalid`, 404 `unknown_instance`. */
export const uploadRaidArt = (instance: string, file: Blob) =>
    sendRaw<RaidArtUpload>("POST", `/api/system/raid-art?instance=${encodeURIComponent(instance)}`, file, file.type || "application/octet-stream");

export const deleteRaidArt = (instance: string) =>
    send<{ ok: boolean; removed: boolean }>("POST", "/api/system/raid-art/delete", { instance });
