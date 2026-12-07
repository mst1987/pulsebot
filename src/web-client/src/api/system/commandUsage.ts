import { get } from "../client";

// The "Befehle" page (docs/system-status.md "Befehlsstatistik"): which slash and
// context-menu commands were used, how often and by whom. GET
// /api/system/command-usage, full admins only; built by
// src/services/discord/commandUsage.js.

export type CommandUsageRange = "7" | "30" | "90" | "all";

/** One person who used a command: Discord display name ("" = unknown, the id stands in). */
export type CommandUsageUser = { userId: string; name: string; calls: number; last: number };

/** One command with its figures in the chosen range. */
export type CommandUsageRow = {
    command: string;
    kind: "slash" | "context";
    calls: number;
    people: number;
    last: number;
    denied: number;
    errors: number;
    subcommands: { name: string; calls: number }[];
    users: CommandUsageUser[];
};

export type CommandUsage = {
    now: number;
    days: 7 | 30 | 90 | "all";
    /** "" = every server added up. */
    guildId: string;
    /** When counting began (ms), 0 = nothing recorded yet. */
    since: number;
    keepDays: number;
    guilds: { id: string; name: string }[];
    total: number;
    commands: CommandUsageRow[];
};

export function getCommandUsage({ days = "30", guild = "" }: { days?: CommandUsageRange; guild?: string } = {}): Promise<CommandUsage> {
    const params = new URLSearchParams({ days });
    if (guild) params.set("guild", guild);
    return get<CommandUsage>(`/api/system/command-usage?${params.toString()}`);
}
