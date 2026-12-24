import { useEffect } from "react";
import { getSetupLogs, type CharacterLogs, type RaidLogs, type SetupPerson } from "../../../../api";
import { useApi } from "../../../../hooks/useApi";

/** While the server is asking Warcraft Logs, look again this often. */
export const LOGS_POLL_MS = 5000;

/**
 * The logs of everybody in the setup, once for the whole editor (the tooltip and the panel read from
 * it): asked again when somebody joins or plays another character or spec, when a change was saved
 * (`version`: the server reckons with the stored setup) and while values are still coming in. Null = nothing to show, a failed request included - the logs are an extra, never an error.
 */
export function useRaidLogs(eventId: string, people: Iterable<SetupPerson> | null, version = 0): RaidLogs | null {
    const who = people ? [...people].map((p) => `${p.userId}:${p.character}:${p.spec}`).sort().join("|") : "";
    const { data, error, loading, reload } = useApi(() => getSetupLogs(eventId), [eventId, who, version], { enabled: !!people });
    // a failed request keeps the last answer: without `error` a lost session would be asked for ever
    const busy = !!data?.busy && !loading && !error;
    useEffect(() => {
        if (!busy) return undefined;
        const timer = setTimeout(() => void reload(), LOGS_POLL_MS);
        return () => clearTimeout(timer);
    }, [busy, reload]);
    return data?.logs || null;
}

/** The logs of the character a person plays here, and those of their other ones (the most bosses killed first). */
export function logsOf(logs: RaidLogs | null | undefined, p: SetupPerson): { own: CharacterLogs | null; others: CharacterLogs[] } {
    const list = logs?.people?.[p.userId] || [];
    const isOwn = (c: CharacterLogs) => c.character.toLowerCase() === p.character.toLowerCase();
    return { own: list.find(isOwn) || null, others: list.filter((c) => !isOwn(c)).sort((a, b) => b.killed - a.killed) };
}
