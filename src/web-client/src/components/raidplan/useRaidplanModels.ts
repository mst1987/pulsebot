// The model sprites of the raid plan stage (docs/raidplan/stage3d.md): GET /api/raidplan/models once per page load, shared
// by every board. No models (the route missing, an error, an empty store) is fine: every figure then stands as its
// portrait on a stand. Only an answer is kept for the page's life; after a failed fetch a mounted board asks again
// RETRY_MS later (a short network hiccup no longer leaves the portraits until F5), every board sharing the one request.
import { useEffect, useState } from "react";
import { get } from "../../api/client";
import { normalizeModels, type ModelMeta } from "../../lib/raidplan/board/stage3d";
import { modelsCache } from "./raidplanModelsCache";

export { resetRaidplanModels } from "./raidplanModelsCache";

/** How long after a failed fetch the models are asked for again. */
export const RETRY_MS = 30_000;

type Models = Record<string, ModelMeta>;

const cached = (): Models | null => modelsCache.data as Models | null;

/** The models, or null when the fetch failed (nothing is kept then, so the next call asks again). */
function loadModels(): Promise<Models | null> {
    const have = cached();
    if (have) return Promise.resolve(have);
    if (!modelsCache.pending) {
        const request: Promise<Models | null> = get<unknown>("/api/raidplan/models").then(
            (data) => { const m = normalizeModels(data); modelsCache.data = m; modelsCache.pending = null; return m; },
            () => { modelsCache.pending = null; return null; },
        );
        modelsCache.pending = request;
    }
    return modelsCache.pending as Promise<Models | null>;
}

/** The known model sprites by key (`boss-<id>`, `mob-<id>`); empty until loaded or when there are none. */
export function useRaidplanModels(enabled = true): Models {
    const [models, setModels] = useState<Models>(() => cached() ?? {});
    useEffect(() => {
        if (!enabled || cached()) return;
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
