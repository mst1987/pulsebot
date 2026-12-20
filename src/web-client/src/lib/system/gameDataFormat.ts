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

export type BossHits = { boss: string; hits: AreaHit[] };
export type RaidHits = { raid: string; count: number; bosses: BossHits[] };

/** The label separator of a hotfix line ("<Instance> – <Boss>: <text>"), as the backend joins it. */
const LABEL_SEP = " – ";

/**
 * The raid-plan hits of a report as instance → boss → lines, so 200 lines stay
 * readable: the backend's `groups` name the instances and bosses, a line belongs
 * to the longest "<Instance> – <Boss>" it starts with, and that prefix is cut off
 * (the boss stands above it). A line no group claims goes under instance "" and
 * keeps its full text. Instances and bosses with the most lines first.
 */
export function raidplanTree(report: GameDataReport): RaidHits[] {
    const raids = new Map<string, Map<string, AreaHit[]>>();
    const add = (raid: string, boss: string, hit: AreaHit) => {
        if (!raids.has(raid)) raids.set(raid, new Map());
        const bosses = raids.get(raid)!;
        bosses.set(boss, [...(bosses.get(boss) || []), hit]);
    };
    for (const item of report.items || []) {
        for (const a of item.areas || []) {
            if (a.area !== "raidplan") continue;
            const prefixes = (a.groups || [])
                .flatMap((g) => (g.bosses || []).map((b) => ({
                    raid: g.raid, boss: b.boss, prefix: b.boss ? `${g.raid}${LABEL_SEP}${b.boss}` : g.raid,
                })))
                .filter((p) => p.prefix)
                .sort((x, y) => y.prefix.length - x.prefix.length);
            for (const line of a.lines || []) {
                const hit = prefixes.find((p) => line.startsWith(`${p.prefix}: `) || line.startsWith(`${p.prefix}${LABEL_SEP}`));
                if (!hit) {
                    add("", "", { line, item });
                    continue;
                }
                const sep = line.startsWith(`${hit.prefix}: `) ? 2 : LABEL_SEP.length;
                add(hit.raid, hit.boss, { line: line.slice(hit.prefix.length + sep), item });
            }
        }
    }
    const byCount = <T extends { count: number }>(name: (x: T) => string) => (x: T, y: T) =>
        y.count - x.count || name(x).localeCompare(name(y));
    return [...raids.entries()]
        .map(([raid, bosses]) => {
            const list = [...bosses.entries()]
                .map(([boss, hits]) => ({ boss, hits, count: hits.length }))
                .sort(byCount((b) => b.boss));
            return { raid, count: list.reduce((n, b) => n + b.count, 0), bosses: list.map(({ boss, hits }) => ({ boss, hits })) };
        })
        .sort(byCount((r) => r.raid));
}

/**
 * A line of a feed entry ("<title> – <description>") split into its title and
 * the description below it; any other line stays whole.
 */
export function lineParts(line: string, item: GameDataItem): { main: string; sub: string } {
    const description = (item.description || "").trim();
    if (description && line === `${item.title}${LABEL_SEP}${description}`) return { main: item.title, sub: description };
    if (description && line === item.title) return { main: line, sub: description };
    return { main: line, sub: "" };
}

/** The routine's worked-in day of every source that has one; the view's (deployed now) before the report's. */
export function processedDays(
    report: GameDataReport,
    current?: Record<string, string>,
): Record<string, string> {
    const out: Record<string, string> = {};
    for (const src of [report.processedThrough, current]) {
        for (const [id, day] of Object.entries(src || {})) {
            if (/^\d{4}-\d{2}-\d{2}$/.test(day)) out[id] = day;
        }
    }
    return out;
}

/** A source's place in SOURCE_ORDER, for the default order of the source table. */
export function sourceRank(id: string): number {
    const i = (SOURCE_ORDER as readonly string[]).indexOf(id);
    return i < 0 ? SOURCE_ORDER.length : i;
}

/** The order of the status column when sorted: errors first, then new, then unchecked, then unchanged. */
export const STATUS_RANK: Record<string, number> = { error: 0, changed: 1, unchecked: 2, ok: 3 };
