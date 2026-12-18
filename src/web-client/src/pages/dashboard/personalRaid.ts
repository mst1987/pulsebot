// The raider's own raid outside the components (react-refresh wants component
// files to export components only): where to sign up, whether "Anmelden" still
// works, and the bosses they are assigned on in the published plan. Used by
// "Für dich" on the start page and "Meine Raids" in the profile.
import { useEffect, useState } from "react";
import { getRaidplanPublic, type PersonalRaid } from "../../api";
import { specLabel } from "../../lib/wow/wowNames";
import { bossesWithMine } from "../../lib/raidplan/view/bossMine";
import { rosterMap } from "../../lib/raidplan/board/players";
import { sectionLabel } from "../../lib/raidplan/profiles";

/** Where the raider signs up for one raid: the "Anmeldungen" page opened on it. */
export function signupHref(eventId: string): string {
    return `/signups?event=${encodeURIComponent(eventId)}`;
}

/** The raider's spec in the reader's language: from its key, the server's German label only when the key is unknown. */
export function mySpec(raid: PersonalRaid): string {
    return raid.specKey ? specLabel(raid.specKey, raid.spec) : raid.spec;
}

/** Whether "Anmelden" still works for a raid without the raider's signup. */
export function canSignUp(raid: PersonalRaid): boolean {
    return !raid.status && !raid.cancelled && !raid.signupsClosed && !raid.deadlinePassed && !raid.rosterOnly;
}

export type PlanMine = { state: "none" | "loading" | "error" | "done"; bosses: { key: string; label: string }[] };

/**
 * The bosses the raider is personally assigned on in a published plan — the
 * read view's own rule (bossMine.ts), on the read view's own payload. Loaded
 * once the card is drawn; no token, no request.
 */
export function usePlanMine(token: string): PlanMine {
    const [mine, setMine] = useState<PlanMine>({ state: token ? "loading" : "none", bosses: [] });
    useEffect(() => {
        if (!token) {
            setMine({ state: "none", bosses: [] });
            return undefined;
        }
        let live = true;
        setMine({ state: "loading", bosses: [] });
        getRaidplanPublic(token)
            .then(({ data }) => {
                if (!live) return;
                const keys = bossesWithMine(data.bosses, rosterMap(data.roster), data.meIds || []);
                const several = new Set(data.bosses.map((b) => b.instanceName).filter(Boolean)).size > 1;
                setMine({ state: "done", bosses: data.bosses.filter((b) => keys.has(b.key)).map((b) => ({ key: b.key, label: sectionLabel(b, several) })) });
            })
            .catch(() => { if (live) setMine({ state: "error", bosses: [] }); });
        return () => { live = false; };
    }, [token]);
    return mine;
}

export function planHref(token: string, section = ""): string {
    return `/p/${encodeURIComponent(token)}${section ? `?section=${encodeURIComponent(section)}` : ""}`;
}
