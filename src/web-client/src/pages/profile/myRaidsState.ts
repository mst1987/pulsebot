// "Meine Raids": what the big word on the right of a raid says, and its meaning colour - from the server's `kind`
// and each character's own places (services/signups/myRaids.js, the same list as the bot's /meineraids).
import type { MyRaid, MyRaidCharacter, MyRaidPlace } from "../../api";
import type { useT } from "../../i18n";

export type T = ReturnType<typeof useT>;
/** A meaning colour of the agenda (profile.css .pf-mr-<tone>). */
export type Tone = "good" | "bench" | "medium" | "bad" | "tentative" | "late" | "muted";

/** The chips "Alle · Angemeldet · Im Setup" - the same filters as the bot's /meineraids option. */
export const MY_RAIDS_FILTERS = ["all", "signedUp", "inSetup"] as const;
export type MyRaidsFilter = (typeof MY_RAIDS_FILTERS)[number];

/** A stored or passed value as a filter; anything unknown (an older build, a typo) is "all". */
export function asFilter(value: unknown): MyRaidsFilter {
    return (MY_RAIDS_FILTERS as readonly unknown[]).includes(value) ? value as MyRaidsFilter : "all";
}

/** The raids a filter keeps, by the server's flags of each row (myRaids.raidFlags). */
export function filterRaids(raids: MyRaid[], filter: MyRaidsFilter): MyRaid[] {
    if (filter === "all") return raids;
    return raids.filter((r) => (filter === "signedUp" ? r.signedUp : r.inSetup) === true);
}

/** No answer yet and the raid still takes one (the server lists such a raid only where the person may sign up). */
export function canAnswer(raid: MyRaid): boolean {
    return raid.kind === "open" && !raid.deadlinePassed;
}

/** "Raid 2" for a place in a raid group with several raids, nothing otherwise. */
export function raidHint(raid: MyRaid, place: MyRaidPlace, t: T): string | undefined {
    return raid.raids > 1 && place.raidIndex ? t("profile.myRaids.raidOf", { n: place.raidIndex }) : undefined;
}

/** One place as a word: "Gruppe 2" or "Bank". */
export function placeWord(place: MyRaidPlace, t: T): { word: string; tone: Tone } {
    return place.bench
        ? { word: t("dashboard.personal.setup.bench"), tone: "bench" }
        : { word: t("dashboard.personal.setup.group", { group: place.group || 0 }), tone: "good" };
}

/** The best place of the raid's characters: the first group place, else the first bench place. */
function bestPlace(chars: MyRaidCharacter[]): MyRaidPlace | null {
    const all = chars.flatMap((c) => c.places || []);
    return all.find((p) => !p.bench) || all.find((p) => p.bench) || null;
}

/** The setup place - or what stands in its stead - as the big word on the right. */
export function stateOf(raid: MyRaid, t: T): { word: string; tone: Tone; hint?: string } {
    if (raid.cancelled || raid.kind === "cancelled") return { word: t("dashboard.personal.status.cancelled"), tone: "bad" };
    if (raid.kind === "open" || !raid.status) return { word: t("profile.myRaids.noAnswer"), tone: "muted" };
    if (raid.kind === "absent" || raid.status === "absence") return { word: t("dashboard.personal.status.absence"), tone: "bad" };
    const place = bestPlace(raid.characters);
    if (place) return { ...placeWord(place, t), hint: raidHint(raid, place, t) };
    if (raid.kind === "notPlaced") return { word: t("dashboard.personal.setup.notPlaced"), tone: "medium" };
    return { word: t("dashboard.personal.setup.none"), tone: "muted" };
}
