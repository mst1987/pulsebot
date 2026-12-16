// The model sprites of the raid plan stage (docs/raidplan/stage3d.md): GET /api/raidplan/models once per page load, shared
// by every board. No models (the route missing, an error, an empty store) is fine: every figure then stands as its
// portrait on a stand.
import { useEffect, useState } from "react";
import { get } from "../../api/client";
import { normalizeModels, type ModelMeta } from "../../lib/raidplan/board/stage3d";

let cache: Record<string, ModelMeta> | null = null;
let pending: Promise<Record<string, ModelMeta>> | null = null;

function loadModels(): Promise<Record<string, ModelMeta>> {
    if (cache) return Promise.resolve(cache);
    if (!pending) {
        pending = get<unknown>("/api/raidplan/models")
            .then((data) => normalizeModels(data))
            .catch(() => ({}))
            .then((m) => { cache = m; return m; });
    }
    return pending;
}

/** The known model sprites by key (`boss-<id>`, `mob-<id>`); empty until loaded or when there are none. */
export function useRaidplanModels(enabled = true): Record<string, ModelMeta> {
    const [models, setModels] = useState<Record<string, ModelMeta>>(() => cache ?? {});
    useEffect(() => {
        if (!enabled || cache) return;
        let alive = true;
        void loadModels().then((m) => { if (alive) setModels(m); });
        return () => { alive = false; };
    }, [enabled]);
    return enabled ? models : {};
}
