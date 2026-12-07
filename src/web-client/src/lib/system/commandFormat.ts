// Pure helpers of the "Befehle" page (pages/system/CommandStatsPage.tsx).
import type { CommandUsage, CommandUsageRow } from "../../api";

const DAY_MS = 24 * 60 * 60 * 1000;

/** "/gearcheck" for a slash command, the plain name for a context-menu command. */
export function commandLabel(row: Pick<CommandUsageRow, "command" | "kind">): string {
    return row.kind === "context" ? row.command : `/${row.command}`;
}

/** The moment the shown figures start: the start of the range, but never before counting began (0 = nothing counted yet). */
export function shownFrom(data: Pick<CommandUsage, "now" | "days" | "since">): number {
    if (!data.since) return 0;
    const start = data.days === "all" ? 0 : data.now - data.days * DAY_MS;
    return Math.max(start, data.since);
}
