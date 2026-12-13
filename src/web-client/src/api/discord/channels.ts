import { get, send, type ApiError } from "../client";
import { t } from "../../i18n";
import { explainUnknownServer, type AdminConfig } from "../system/settings";

export type Category = { id: string; name: string };
export type Channel = {
    id: string;
    name: string;
    type: number;
    typeLabel: string;
    category: string;
    parentId: string;
    // A thread's parentId names the text channel it hangs off, not a category (#361).
    isThread: boolean;
    // Whether the bot may see / post in the channel (true while unknown).
    botCanView?: boolean;
    botCanSend?: boolean;
};

export type PurposeStatus = { tone: "ok" | "mid" | "bad" | ""; label: string; tip: string };

// What the bot uses which channel for (src/web/channelPurposes.js). Stored in
// the admin config like before; `key` is the config key a change is saved under.
export type ChannelPurpose = {
    id: string;
    label: string;
    icon: string;
    key: string;
    kind: "channel" | "category";
    multiple: boolean;
    need: "send" | "read" | null;
    section: string;
    hint: string;
    ids: string[];
    items: { id: string; name: string; found: boolean; status: PurposeStatus }[];
    status: PurposeStatus;
};

export type ChannelsData = {
    categories: Category[];
    channels: Channel[];
    activeGuildId: string;
    guildName: string;
    connected: boolean;
    purposes: ChannelPurpose[];
    purposeSummary: { set: number; missing: number; warnings: number };
    /** Tracked recruitment posts per channel id. */
    recruitmentPosts: Record<string, number>;
    /** Topic, slowmode and permission sync per channel id (issue #259). */
    details: Record<string, ChannelDetails>;
    /** Whether the bot may manage channels on this server; null while unknown. */
    canManage: boolean | null;
    /** The raid event a channel belongs to: upcoming ("event") or over ("past"). */
    events: Record<string, ChannelEvent>;
    archive: ChannelArchive;
    /** Stored quick-create schema per category id. */
    schemas: Record<string, ChannelSchema>;
    /** Whether the viewer may use "gleich Event anlegen" (raids write). */
    canCreateEvents?: boolean;
    /** The categories "gleich Event anlegen" works in for the orga of a category (#728); null/absent = every one. */
    eventCategoryIds?: string[] | null;
    /** Per category: its default raid template and the source of new events. */
    eventDefaults?: Record<string, ChannelEventDefaults>;
    defaultSchema: string;
    placeholders: { key: string; hint: string }[];
};

export type ChannelDetails = { topic: string; rateLimitPerUser: number; permissionsLocked: boolean | null };
export type ChannelEvent = { status: "event" | "past"; title: string; startTime: number; eventId: string };
/** `time` = the start time "gleich Event anlegen" last used in the category. */
export type ChannelSchema = { schema: string; raid: string; templateChannelId: string; time?: string };
export type ChannelEventDefaults = { templateId: string; templateName: string; source: "raidhelper" | "eventhelper" };
export type ChannelArchiveRow = {
    id: string;
    name: string;
    /** When it was archived (epoch ms), 0 when moved there by hand. */
    at: number;
    by: string;
    fromCategory: string;
    waitingDays: number | null;
    overdue: boolean;
};
export type ChannelArchive = {
    categoryId: string;
    count: number;
    overdue: number;
    hintDays: number;
    rows: ChannelArchiveRow[];
};

/** One channel's outcome of a bulk action. */
export type ChannelResult = {
    id: string;
    ok: boolean;
    error?: string;
    name?: string;
    /** Quick-create with "gleich Event anlegen": the event made in this channel, or why none. */
    eventId?: string;
    eventError?: string;
};
export type ChannelBulkResult = { results: ChannelResult[]; done: number; failed: number; message: string };
export type ChannelChanges = { name?: string; topic?: string; parentId?: string; rateLimitPerUser?: number };

/** Change channels; only the fields present in `changes` are applied. */
export function patchChannels(ids: string[], changes: ChannelChanges): Promise<ChannelBulkResult> {
    return send("PATCH", "/api/channels", { ids, changes });
}

export function archiveChannels(ids: string[]): Promise<ChannelBulkResult> {
    return send("POST", "/api/channels/archive", { ids });
}

/**
 * Delete channels; `confirm` is the channel's name, or LÖSCHEN for several.
 * Without `anywhere` only from the archive; with it (the channel list) any channel, never a category.
 */
export function deleteChannels(ids: string[], confirm: string, anywhere = false): Promise<ChannelBulkResult> {
    return send("POST", "/api/channels/delete", anywhere ? { ids, confirm, anywhere: true } : { ids, confirm });
}

/**
 * Where a channel name comes from (#285): like the previous event channel of the
 * category ("previous"), its stored schema ("schema"), the default schema
 * ("default") or a schema typed into the dialog ("typed"). `label` is the badge,
 * `detail` and `design` its tooltip.
 */
export type ChannelNaming = {
    source: "previous" | "schema" | "default" | "typed";
    label: string;
    detail: string;
    design: string;
    fromChannel: string;
    templateChannelId: string;
    templateChannelName: string;
};
export type ChannelNameSuggestion = ChannelNaming & { name: string; replaced: { part: string; from: string; to: string }[] };

export type RenamePreviewRow = { id: string; from: string; to: string; hasDate: boolean; conflict: boolean; naming?: ChannelNaming | null };

export function renamePreview(input: { ids: string[]; schema: string; raid: string }): Promise<{ rows: RenamePreviewRow[] }> {
    return send("POST", "/api/channels/rename-preview", input);
}

export type QuickCreateInput = {
    categoryId: string;
    schema: string;
    raid: string;
    from: string;
    count: number;
    interval: "once" | "weekly";
    templateChannelId: string;
    saveSchema?: boolean;
    dryRun?: boolean;
    /** Preview an empty schema as derived from the channels, not by the category's stored one. */
    ignoreStoredSchema?: boolean;
    /** "gleich Event anlegen": an event per created channel at `time` ("19:30"). */
    withEvent?: boolean;
    time?: string;
};
export type QuickCreatePlanRow = { date: string; name: string; exists: boolean };

export function quickCreateChannels(input: QuickCreateInput): Promise<{ plan: QuickCreatePlanRow[]; naming?: ChannelNaming | null } & Partial<ChannelBulkResult> & { skipped?: number }> {
    return send("POST", "/api/channels/batch", input);
}

/** A category's naming schema on its own; an empty schema = like the latest event channel again. */
export function saveChannelSchema(
    input: { categoryId: string; schema: string; raid: string; templateChannelId: string },
): Promise<{ schema: ChannelSchema }> {
    return send("POST", "/api/channels/schema", input);
}

export function saveChannelConfig(
    input: { archiveCategoryId?: string; archiveDeleteHintDays?: number; createArchiveCategory?: string },
): Promise<{ config: { archiveCategoryId: string; archiveDeleteHintDays: number } }> {
    return send("POST", "/api/channels/config", input);
}

/**
 * Store a purpose's channels (or categories). The assignment is a setting, so
 * it goes through PATCH /api/settings and needs write access to Einstellungen.
 * A purpose stored per Discord server (SERVER_SCOPED_KEYS) carries the server
 * the page loaded (`guildId`); the server refuses it with 409 `server_switched`
 * when the session has switched since (#921).
 */
export function saveChannelPurpose(purpose: ChannelPurpose, ids: string[], guildId = ""): Promise<{ config: AdminConfig }> {
    const clean = [...new Set(ids.filter(Boolean))];
    const partial: Record<string, unknown> = purpose.key === "raidDefaults.channelId"
        ? { raidDefaults: { channelId: clean[0] || "" } }
        : { [purpose.key]: purpose.multiple ? clean : (clean[0] || "") };
    // checked on the body key: the raid-channel purpose ("raidDefaults.channelId") is sent as `raidDefaults`
    if (Object.keys(partial).some((k) => SERVER_SCOPED_KEYS.includes(k))) partial.serverSettingsGuildId = guildId;
    return send<{ config: AdminConfig }>("PATCH", "/api/settings", partial).catch((err: ApiError) => {
        if (err && err.code === "server_switched") throw { ...err, message: t("settings.serverSwitched") };
        return explainUnknownServer(err);
    });
}

/** Setting keys stored per Discord server — mirrors SERVER_SCOPED_KEYS in src/web/apiRoutes/system/settings.js. */
export const SERVER_SCOPED_KEYS = [
    "logChannels", "raidhelper", "versionOverrides", "categoryIds",
    "applicationChannelId", "officerRoleId", "raidDefaults", "botLanguage", "wclGuilds",
    "rolePermissions", "baseAccess", "userPermissions", "orgaRoleIds", "botCommandAccess", "discordVisuals",
    "signupNoteChannelId", "guildBankChannelId",
];

export function getChannels(): Promise<ChannelsData> {
    return get<ChannelsData>("/api/channels");
}

export function createChannel(
    input: { name: string; type: string; parentId: string },
): Promise<{ id: string; name: string }> {
    return send("POST", "/api/channels", input);
}

export function duplicateChannel(
    input: { channelId: string; name: string },
): Promise<{ id: string; name: string }> {
    return send("POST", "/api/channels/duplicate", input);
}
