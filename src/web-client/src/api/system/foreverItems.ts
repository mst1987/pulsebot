import { get, sendRaw } from "../client";

// The item table of the WoW Forever client, uploaded by a super admin under "System" (feeds the gear finder).

export interface ForeverItemsStatus {
    present: boolean;
    count: number;
    build: number | string | null;
    uploadedAt: string | null;
    uploadedBy: string | null;
}

export interface ForeverItemsUpload {
    ok: boolean;
    count: number;
    build: number | string | null;
    uploadedAt: string;
}

export const getForeverItems = () => get<ForeverItemsStatus>("/api/system/forever-items");

/** The text packed with gzip, or null where the browser has no CompressionStream. */
export async function gzipText(text: string): Promise<Blob | null> {
    if (typeof CompressionStream === "undefined") return null;
    const source = new Response(text).body;
    if (!source) return null;
    return new Response(source.pipeThrough(new CompressionStream("gzip"))).blob();
}

/**
 * Uploads the JSON file gzip-packed: the proxy in front of the server lets at most 1 MB through, the
 * file is several. Only a browser without CompressionStream sends it plain (and may get a 413).
 * The server checks the format and answers 400 `{ error }` on a bad file, 413 `too_large` on a big one.
 * Contract: apiRoutes/system/foreverItems.js.
 */
export async function uploadForeverItems(json: string): Promise<ForeverItemsUpload> {
    const packed = await gzipText(json);
    return packed
        ? sendRaw<ForeverItemsUpload>("POST", "/api/system/forever-items", packed, "application/gzip")
        : sendRaw<ForeverItemsUpload>("POST", "/api/system/forever-items", json, "application/json");
}
