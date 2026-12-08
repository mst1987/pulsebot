import { useMemo } from "react";
import { getGearFinderEquipped, getGearFinderItems, type GearFinderEquipped, type GearFinderItems } from "../../../api";
import { useApi, type UseApi } from "../../../hooks/useApi";
import { usePersistedState } from "../../../lib/ui/persistedState";
import { restoreWeights, weightsStorageKey, type GearWeights, type SpecProfile } from "../../../lib/gearfinder/weights";

// The two answers the gear finder reads (GearFinderTab.tsx) and the weights it
// keeps per spec in localStorage. Hooks live here, so the .tsx files export
// components only (fast refresh).

export type GearFinderData = {
    items: UseApi<GearFinderItems>;
    equipped: UseApi<GearFinderEquipped>;
};

/** The item table of the class (cached per page session) and what the character wears. */
export function useGearFinder(charKey: string, profile: SpecProfile | null): GearFinderData {
    const className = profile?.className || "";
    const items = useApi(() => getGearFinderItems(className), [className], { enabled: !!className });
    const equipped = useApi(() => getGearFinderEquipped(charKey), [charKey], { enabled: !!charKey && !!profile });
    return { items, equipped };
}

/** The weights of one spec: what the raider set last time (checked), else the default. */
export function useGearWeights(profile: SpecProfile): [GearWeights, (next: GearWeights) => void] {
    const [raw, setRaw] = usePersistedState<unknown>(weightsStorageKey(profile), null);
    const weights = useMemo(() => restoreWeights(profile, raw), [profile, raw]);
    return [weights, (next) => setRaw(next)];
}
