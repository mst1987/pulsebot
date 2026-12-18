// "Meine Raids": what the big word on the right of a raid says, and its meaning colour.
import type { MyRaid } from "../../api";
import type { useT } from "../../i18n";

export type T = ReturnType<typeof useT>;
/** A meaning colour of the agenda (profile.css .pf-mr-<tone>). */
export type Tone = "good" | "bench" | "medium" | "bad" | "tentative" | "late" | "muted";

/** The setup place - or what stands in its stead - as the big word on the right. */
export function stateOf(raid: MyRaid, t: T): { word: string; tone: Tone; hint?: string } {
    if (raid.cancelled) return { word: t("dashboard.personal.status.cancelled"), tone: "bad" };
    if (!raid.status) {
        if (raid.rosterOnly) return { word: t("dashboard.personal.rosterOnly"), tone: "muted" };
        if (raid.signupsClosed || raid.deadlinePassed) return { word: t("dashboard.personal.closed"), tone: "muted" };
        return { word: t("profile.myRaids.noAnswer"), tone: "muted" };
    }
    if (raid.status === "absence") return { word: t("dashboard.personal.status.absence"), tone: "bad" };
    const p = raid.placement;
    if (p) {
        return p.bench
            ? { word: t("dashboard.personal.setup.bench"), tone: "bench", hint: p.raidTitle }
            : { word: t("dashboard.personal.setup.group", { group: p.group || 0 }), tone: "good", hint: p.raidTitle };
    }
    if (raid.setupApproved) return { word: t("dashboard.personal.setup.notPlaced"), tone: "medium" };
    return { word: t("dashboard.personal.setup.none"), tone: "muted" };
}
