// The figures and groupings of the "Spieldaten" page (pages/system/GameDataPage.tsx):
// pure functions over one report of the game data check, so the page only lays out.
import type { GameDataItem, GameDataReport } from "../../api";

/** The areas in the order the page lists them; "other" is only counted, never listed. */
export const AREA_ORDER = ["raidplan", "raidprep", "gearfinder", "enchants", "phase", "logcheck", "tbc"] as const;

/** The sources in the order the job checks them; an unknown id goes last. */
export const SOURCE_ORDER = ["forever-hotfixes", "classic-hotfixes", "wowsims", "wowhead-bis", "data-prs"] as const;

/** An ISO time or epoch ms as epoch ms; 0 = none. */
export function toMs(value: string | number | null | undefined): number {
    if (value === null || value === undefined || value === "") return 0;
    if (typeof value === "number") return Number.isFinite(value) ? value : 0;
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : 0;
}

/** The lines of one item that touch our data, each once even when it stands in several areas. */
function itemLines(item: GameDataItem): Set<string> {
    const lines = new Set<string>();
    for (const a of item.areas || []) {
        if (a.area === "other") continue;
        for (const line of a.lines || []) lines.add(line);
    }
    return lines;
}

/** How many lines of a report touch our data (a line in two areas counts once). */
export function hitCount(report: GameDataReport): number {
    return (report.items || []).reduce((sum, item) => sum + itemLines(item).size, 0);
}

/** How many new points have no match to our data ("Sonstiges"). */
export function otherCount(report: GameDataReport): number {
    return (report.items || []).reduce((sum, item) => sum + (Number(item.otherCount) || 0), 0);
}

/** How many sources failed in a report. */
export function errorCount(report: GameDataReport): number {
    return (report.sources || []).filter((s) => s.status === "error").length;
}

/** The versions whose latest release is newer than ours. */
export function staleVersions(report: GameDataReport): GameDataReport["versions"] {
    return (report.versions || []).filter((v) => v.latest && v.latest !== v.ours);
}

export type AreaHit = { line: string; item: GameDataItem };
export type AreaGroup = { area: string; hits: AreaHit[] };

/**
 * The hits of a report by area, in AREA_ORDER (an area the client does not
 * know after them), each line with the item it came from (day, source, link).
 * "other" is left out: it is only a figure.
 */
export function areaGroups(report: GameDataReport): AreaGroup[] {
    const groups = new Map<string, AreaHit[]>();
    for (const item of report.items || []) {
        for (const a of item.areas || []) {
            if (a.area === "other" || !a.lines?.length) continue;
            groups.set(a.area, [...(groups.get(a.area) || []), ...a.lines.map((line) => ({ line, item }))]);
        }
    }
    const rank = (area: string) => {
        const i = (AREA_ORDER as readonly string[]).indexOf(area);
        return i < 0 ? AREA_ORDER.length : i;
    };
    return [...groups.entries()]
        .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
        .map(([area, hits]) => ({ area, hits }));
}

/** A source's place in SOURCE_ORDER, for the default order of the source table. */
export function sourceRank(id: string): number {
    const i = (SOURCE_ORDER as readonly string[]).indexOf(id);
    return i < 0 ? SOURCE_ORDER.length : i;
}

/** The order of the status column when sorted: errors first, then new, then unchecked, then unchanged. */
export const STATUS_RANK: Record<string, number> = { error: 0, changed: 1, unchecked: 2, ok: 3 };
