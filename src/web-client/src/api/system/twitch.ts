import { get, send } from "../client";

// Twitch stream announcements of the active server: the contract is the header of
// src/web/apiRoutes/system/twitch.js, the overview docs/twitch.md. Writes carry the
// server the page was loaded for, a tab left open after a switch gets 409 server_switched.

export type TwitchStatusState = "live" | "filtered" | "offline";

export type TwitchStreamerStatus = {
    state: TwitchStatusState;
    /** ISO time the stream started, "" when none runs. */
    since: string;
    /** When the last stream ended (ms), 0 when unknown. */
    endedAt: number;
    title: string;
    game: string;
    viewers: number;
    /** The message was deleted in Discord: this stream gets no new one. */
    messageGone: boolean;
    /** channel_gone, no_permission, wrong_guild, post_failed, end_gave_up or "". */
    error: string;
    /** Set while the running message is in another channel than the entry. */
    postedChannelId: string;
    /** Twitch's preview picture (440x248) while live, from the last check only; "" otherwise. */
    thumbnail?: string;
    /** The running announcement in Discord, "" while none stands. */
    messageId?: string;
    channelId?: string;
};

export type TwitchStreamer = {
    login: string;
    channelId: string;
    roleId: string;
    text: string;
    games: string[];
    source: string;
    status: TwitchStreamerStatus;
    /** The server member the entry belongs to (counts as approved), null for an entry without one. */
    owner?: TwitchOwner | null;
};

export type TwitchOwner = { userId: string; userName: string };

/** What a new entry starts with: the values of the entry added last. */
export type TwitchLastUsed = { channelId: string; roleId: string; games: string[] };

export type TwitchLimits = { streamers: number; textLength: number; games: number; gameNameLength: number };

export type TwitchMention = {
    /** Whether the bot may mention every role; null while unknown (bot offline, server not loaded). */
    botCanMentionAll: boolean | null;
    unmentionableRoleIds: string[];
};

export type TwitchView = {
    guildId: string;
    hasCredentials: boolean;
    lastRun: { at: number; error: string };
    limits: TwitchLimits;
    mention: TwitchMention;
    streamers: TwitchStreamer[];
    /** Raiders' waiting requests, oldest first; they do not count against the limit. */
    requests: TwitchRequest[];
    lastUsed?: TwitchLastUsed;
};

export type TwitchRequest = { userId: string; userName: string; login: string; requestedAt: number };

/**
 * What the orga decides on approval. `login` is the name they saw: the server only compares it
 * (409 request_changed), the entry takes the name from the request, never from here.
 */
export type TwitchApproval = { userId: string; login: string; channelId: string; roleId: string; text: string; games: string[] };

export type TwitchCheckResult =
    | { checked: number; live: number; skipped?: undefined }
    | { skipped: "no_credentials" | "bad_credentials" | "bot_offline" | "rate_limited" | "twitch_unavailable" | "failed"; checked?: undefined; live?: undefined };

/** `userId`: undefined leaves the owner as is, "" takes the entry back, an id hands it to that member. */
export type TwitchStreamerInput = { login: string; channelId?: string; roleId?: string; text?: string; games?: string[]; userId?: string; userName?: string };

/** One member found by the dialog's raider search; `login` names the channel they own here already. */
export type TwitchMember = { userId: string; displayName: string; login: string };

export type TwitchHistoryOutcome = "announced" | "filtered" | "failed";

export type TwitchHistoryRow = {
    login: string;
    streamId: string;
    userId: string;
    userName: string;
    startedAt: string;
    firstSeenAt: number;
    lastSeenAt: number;
    title: string;
    game: string;
    channelId: string;
    messageId: string;
    outcome: TwitchHistoryOutcome;
    peakViewers: number;
    running: boolean;
    durationMs: number;
};

export type TwitchHistory = { guildId: string; rows: TwitchHistoryRow[] };

const PATH = "/api/settings/twitch";

export function getTwitchSettings(): Promise<TwitchView> {
    return get(PATH);
}

export function addTwitchStreamer(guildId: string, input: TwitchStreamerInput): Promise<TwitchView> {
    return send("POST", PATH, { serverSettingsGuildId: guildId, ...input });
}

export function updateTwitchStreamer(guildId: string, input: TwitchStreamerInput): Promise<TwitchView> {
    return send("PUT", PATH, { serverSettingsGuildId: guildId, ...input });
}

export function removeTwitchStreamer(guildId: string, login: string): Promise<TwitchView> {
    return send("DELETE", PATH, { serverSettingsGuildId: guildId, login });
}

export function approveTwitchRequest(guildId: string, input: TwitchApproval): Promise<TwitchView> {
    return send("POST", `${PATH}/requests/approve`, { serverSettingsGuildId: guildId, ...input });
}

export function rejectTwitchRequest(guildId: string, userId: string, login: string): Promise<TwitchView> {
    return send("POST", `${PATH}/requests/reject`, { serverSettingsGuildId: guildId, userId, login });
}

export function checkTwitchStreamers(guildId: string): Promise<TwitchView & { result: TwitchCheckResult }> {
    return send("POST", `${PATH}/check`, { serverSettingsGuildId: guildId });
}

export function searchTwitchMembers(query: string): Promise<{ results: TwitchMember[] }> {
    return get(`${PATH}/members?q=${encodeURIComponent(query)}`);
}

export function getTwitchHistory(): Promise<TwitchHistory> {
    return get(`${PATH}/history`);
}
