// What the raider panel asks for when it opens on a raider: the armory's gear and
// the raider's last raids and loot. What was found in this visit is kept, so coming
// back to a raider - or playing them as another spec - draws at once.
import { useEffect } from "react";
import { getSetupGear, getSetupHistory, type SetupGear, type SetupHistory } from "../../../../api/events/setupGear";
import type { SetupPerson } from "../../../../api";
import { useApi } from "../../../../hooks/useApi";

const seenGear = new Map<string, SetupGear>();
const seenHistory = new Map<string, SetupHistory>();

export function useRaiderData(eventId: string, p: SetupPerson) {
    const key = `${eventId}|${p.userId}|${p.character}`;
    const answer = useApi(() => getSetupGear(eventId, p.userId, p.character, p.spec), [key, p.spec], { initial: seenGear.get(key) || null });
    const history = useApi(() => getSetupHistory(eventId, p.userId, p.character), [key], { initial: seenHistory.get(key) || null });
    useEffect(() => {
        if (answer.data?.state === "found") seenGear.set(key, answer.data);
        else if (answer.data?.state === "not_found") seenGear.delete(key);
    }, [answer.data, key]);
    useEffect(() => {
        if (history.data) seenHistory.set(key, history.data);
    }, [history.data, key]);
    // the gear is the same whatever they play, the judgement of the enchants is not: none until it is the spec's own
    const otherSpec = !!answer.data && answer.data.spec !== p.spec;
    const gear = { data: otherSpec ? { ...answer.data!, enchants: null } : answer.data, error: answer.error, reload: answer.reload, checking: otherSpec && !answer.error };
    return { gear, history };
}
