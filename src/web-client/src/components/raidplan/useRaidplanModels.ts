// The model sprites of the raid plan stage (docs/raidplan/stage3d.md): GET /api/raidplan/models once per page load, shared
// by every board. No models (the route missing, an error, an empty store) is fine: every figure then stands as its
// portrait on a stand. Only an answer is kept for the page's life; after a failed fetch a mounted board asks again
// RETRY_MS later (a short network hiccup no longer leaves the portraits until F5), every board sharing the one request.
import { useEffect, useState } from "react";
import { get } from "../../api/client";
import { normalizeModels, type ModelMeta } from "../../lib/raidplan/board/stage3d";

/** How long after a failed fetch the models are asked for again. */
export const RETRY_MS = 30_000;

let cache: Record<string, ModelMeta> | null = null;
let pending: Promise<Record<string, ModelMeta> | null> | null = null;

/** The models, or null when the fetch failed (nothing is kept then, so the next call asks again). */
function loadModels(): Promise<Record<string, ModelMeta> | null> {
    if (cache) return Promise.resolve(cache);
    if (!pending) {
        pending = get<unknown>("/api/raidplan/models").then(
            (data) => { cache = normalizeModels(data); pending = null; return cache; },
            () => { pending = null; return null; },
        );
    }
    return pending;
}

/** Tests only: forget the shared answer. */
export function resetRaidplanModels(): void {
    cache = null;
    pending = null;
}

/** The known model sprites by key (`boss-<id>`, `mob-<id>`); empty until loaded or when there are none. */
export function useRaidplanModels(enabled = true): Record<string, ModelMeta> {
    const [models, setModels] = useState<Record<string, ModelMeta>>(() => cache ?? {});
    useEffect(() => {
        if (!enabled || cache) return;
        let alive = true;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const ask = () => {
            void loadModels().then((m) => {
                if (!alive) return;
                if (m) setModels(m);
                else timer = setTimeout(ask, RETRY_MS);
            });
        };
        ask();
        return () => { alive = false; clearTimeout(timer); };
    }, [enabled]);
    return enabled ? models : {};
}
