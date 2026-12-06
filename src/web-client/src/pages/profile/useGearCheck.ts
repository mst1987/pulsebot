import { useState } from "react";
import { getGearCheck, type GearCheck } from "../../api";
import { useApi } from "../../hooks/useApi";
import type { Loaded } from "./CharacterTab";

// The one answer of GET /api/profile/gearcheck that both parts of a character tab
// read (GearCheckParts.tsx): asked for the first time either part opens, once, and
// again only when the raider picks another spec. Its own file, so the parts file
// exports components only (fast refresh).

export const isReady = <T,>(v: Loaded<T>): v is T => v !== "loading" && v !== "failed";

export type GearCheckState = {
    /** null until a part was opened once for this character. */
    check: Loaded<GearCheck> | null;
    /** The spec the answer is for (the raider's pick, else the server's choice). */
    spec: string;
    setSpec: (spec: string) => void;
    retry: () => void;
};

/**
 * The gear check of one own character, shared by both parts. `wanted` = one of
 * them is open; once it was, the answer stays (closing a part sends nothing).
 */
export function useGearCheck(charKey: string, wanted: boolean): GearCheckState {
    const [askedFor, setAskedFor] = useState("");
    const [chosen, setChosen] = useState({ key: "", spec: "" });
    // derived state: the first open of a part asks, for this character only
    if (wanted && charKey && askedFor !== charKey) setAskedFor(charKey);
    const enabled = !!charKey && askedFor === charKey;
    const spec = chosen.key === charKey ? chosen.spec : "";
    const id = `${charKey}|${spec}`;
    const res = useApi(() => getGearCheck(charKey, spec).then((check) => ({ id, check })), [charKey, spec], { enabled });

    let check: Loaded<GearCheck> | null = null;
    if (enabled) {
        if (res.loading) check = "loading";
        else if (res.error) check = "failed";
        else check = res.data && res.data.id === id ? res.data.check : "loading";
    }
    return {
        check,
        spec: spec || (check && isReady(check) ? check.spec : ""),
        setSpec: (next) => setChosen({ key: charKey, spec: next }),
        retry: () => { void res.reload(); },
    };
}
