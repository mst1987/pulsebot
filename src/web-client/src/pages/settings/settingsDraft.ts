import type { AdminConfig, LogChannelInput, RolePermissions, Access, EventSource, PlanningMode } from "../../api";
import { type CategorySheet } from "./categories/CategoryMatrix";
import { blockOf, type VersionSettingsBlock } from "../../lib/settings/versionLinks";
import { disabledFromConfig } from "../../lib/settings/versionFeatures";
import { DISCORD_VISUAL_KEYS, discordVisualsOf, type CategoryAttendance, type DiscordVisualKey } from "../../lib/settings/settingsLogic";
import type { SwitchFix } from "../../lib/settings/categoryVersions";
import type { TempVoiceSettings } from "../../lib/discord/tempVoice";

export const splitList = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

// The page's shared draft: everything the save bar counts. The connections are
// not part of it — each connection modal saves its own block — and neither are
// the raidsheets and the raider → character assignment, which save themselves.
export type Draft = {
    adminRoleIds: string[];
    rolePermissions: RolePermissions;
    // What every logged-in account gets without a role (see RolePermissions.tsx).
    baseAccess: Access;
    // Rights handed to single Discord accounts rather than to a role.
    userPermissions: RolePermissions;
    // The roles that count as orga; every other role is a raider role.
    orgaRoleIds: string[];
    officerRoleId: string;
    applicationChannelId: string;
    categoryIds: string[];
    categoryRoles: Record<string, string[]>;
    /** The log channels of the active server (#921); a channel without a version gets it from its category on save. */
    logChannels: LogChannelInput[];
    raidChannelId: string;
    /** #1169 the active server's default channel for "Vielleicht" / "Absagen" (written by full admins only). */
    signupNoteChannelId: string;
    /** #1169 the active server's guild bank channel (written by full admins only). */
    guildBankChannelId: string;
    categoryLootTool: Record<string, string>;
    categoryLootSystem: Record<string, string>;
    categorySignupSource: Record<string, EventSource>;
    /** Not saved from here — read so an unset category shows the source it really gets. */
    signupSourceDefault: EventSource;
    categorySetupDms: Record<string, boolean>;
    categoryLanguage: Record<string, string>;
    /** Attendance per category (Abwesenheiten page); missing = the defaults (see settingsLogic's attendanceOf). */
    categoryAttendance: Record<string, Partial<CategoryAttendance>>;
    categoryDiscordEvent: Record<string, boolean>;
    /** false = left out of the server overview; missing or true = shown. */
    categoryServerOverview: Record<string, boolean>;
    categoryVoiceChannel: Record<string, string>;
    /** The voice channel per raid; only what differs from the defaults (tempVoiceSettings.js). */
    categoryTempVoice: Record<string, Partial<TempVoiceSettings>>;
    /** The look of the signup message; missing = raid picture on, title "large". */
    categoryMessageLook: Record<string, { raidArt?: boolean; titleSize?: string }>;
    /** "Beim Anlegen ankündigen" per category (#306); missing = off. */
    categoryAnnounce: Record<string, { enabled: boolean }>;
    /** The message with "Vielleicht" / "Absagen"; missing = "optional". */
    categorySignupNotes: Record<string, string>;
    /** Where those messages go (#335); missing = the default channel. */
    categorySignupNoteChannel: Record<string, string>;
    /** Characters per signup (1..8); missing = 8, a category set back to 8 is sent as 8 (the server drops it). */
    categorySignupCharacters: Record<string, number>;
    categorySheets: Record<string, CategorySheet>;
    /** Raid plan or sheet per category; only picked modes (see settingsLogic's planningOf). */
    categoryPlanning: Record<string, PlanningMode>;
    categoryRaidTemplate: Record<string, string>;
    /** Einstellungen → Spielversion (#541). */
    mainVersion: string;
    /** Category id → version (#738: fixed per category); missing = a category switched on just now, saved with the main version. */
    categoryVersion: Record<string, string>;
    /** What the switch dialog chose for a switched category's series (#738), sent with the save. */
    categorySwitchFixes: Record<string, SwitchFix>;
    /** "Andere Versionen ausblenden" (#563). */
    hideOtherVersions: boolean;
    /** Language of the bot's public messages (default for every raider): what the active server gets. */
    botLanguage: "de" | "en";
    /** The global default (#924); edited only under Bot & Verbund (#1169). */
    botLanguageDefault: "de" | "en";
    /** Whether the active server keeps its own bot language; off = it follows the default. */
    botLanguageOwn: boolean;
    /** The drawn pictures in bot messages (a test), every switch as a boolean: what the active server draws. */
    discordVisuals: Record<DiscordVisualKey, boolean>;
    /** The global default of the pictures (#961); edited only under Bot & Verbund (#1169). */
    discordVisualsDefault: Record<DiscordVisualKey, boolean>;
    /** Whether the active server keeps its own picture switches; off = it follows the default. */
    discordVisualsOwn: boolean;
    /** Settings per game version (#542), every version the server sent. */
    versionSettings: Record<string, VersionSettingsBlock>;
    /** The features switched off per version (#761, "Funktionen je Version"), sent inside versionSettings. */
    versionDisabled: Record<string, string[]>;
};

/** The fields of the active server (#924) as the PATCH body names them. */
export type ServerDefaultsBody = Partial<Pick<AdminConfig, "officerRoleId" | "applicationChannelId" | "raidDefaults" | "signupNoteChannelId" | "guildBankChannelId">> & {
    /** The active server's own language; `null` drops it ("Auf Standard zurücksetzen"). */
    botLanguage?: "de" | "en" | null;
    /** #961 the active server's own picture switches, all three; `null` drops them. */
    discordVisuals?: Record<DiscordVisualKey, boolean> | null;
};

/**
 * The active server's own values (#924) the draft changed, nothing else: the
 * server saves them into the server active for the session, so a tab opened
 * before another server was picked must not send values it never touched — it
 * would overwrite that other server's values.
 */
export function serverDefaultsChanges(saved: Draft, draft: Draft): ServerDefaultsBody {
    const out: ServerDefaultsBody = {};
    if (draft.officerRoleId.trim() !== saved.officerRoleId.trim()) out.officerRoleId = draft.officerRoleId.trim();
    if (draft.applicationChannelId.trim() !== saved.applicationChannelId.trim()) out.applicationChannelId = draft.applicationChannelId.trim();
    if (draft.raidChannelId.trim() !== saved.raidChannelId.trim()) out.raidDefaults = { channelId: draft.raidChannelId.trim() };
    if (draft.signupNoteChannelId.trim() !== saved.signupNoteChannelId.trim()) out.signupNoteChannelId = draft.signupNoteChannelId.trim();
    if (draft.guildBankChannelId.trim() !== saved.guildBankChannelId.trim()) out.guildBankChannelId = draft.guildBankChannelId.trim();
    // #1169: only the active server's own value; the default of all servers is
    // edited under Bot & Verbund (defaultsChanges) and never sent from here.
    if (saved.botLanguageOwn && !draft.botLanguageOwn) out.botLanguage = null;
    else if (draft.botLanguageOwn && (!saved.botLanguageOwn || draft.botLanguage !== saved.botLanguage)) {
        out.botLanguage = draft.botLanguage;
    }
    const visualsChanged = DISCORD_VISUAL_KEYS.some((key) => draft.discordVisuals[key] !== saved.discordVisuals[key]);
    if (saved.discordVisualsOwn && !draft.discordVisualsOwn) out.discordVisuals = null;
    else if (draft.discordVisualsOwn && (!saved.discordVisualsOwn || visualsChanged)) {
        out.discordVisuals = { ...draft.discordVisuals };
    }
    return out;
}

/** The defaults of all servers (#1169, Bot & Verbund › Spielversionen › Standardwerte) the draft changed. */
export function defaultsChanges(saved: Draft, draft: Draft): {
    botLanguageDefault?: "de" | "en";
    discordVisualsDefault?: Record<DiscordVisualKey, boolean>;
} {
    const out: { botLanguageDefault?: "de" | "en"; discordVisualsDefault?: Record<DiscordVisualKey, boolean> } = {};
    if (draft.botLanguageDefault !== saved.botLanguageDefault) out.botLanguageDefault = draft.botLanguageDefault;
    if (DISCORD_VISUAL_KEYS.some((key) => draft.discordVisualsDefault[key] !== saved.discordVisualsDefault[key])) {
        out.discordVisualsDefault = { ...draft.discordVisualsDefault };
    }
    return out;
}

/** `guildId`: the active server, whose log channels the draft holds (#921). */
export function toDraft(config: AdminConfig, guildId = ""): Draft {
    return {
        // The access keys are absent for a non-admin who only holds write on "Einstellungen".
        adminRoleIds: config.adminRoleIds || [],
        rolePermissions: config.rolePermissions || {},
        baseAccess: config.baseAccess || {},
        userPermissions: config.userPermissions || {},
        orgaRoleIds: config.orgaRoleIds || [],
        officerRoleId: config.officerRoleId || "",
        applicationChannelId: config.applicationChannelId || "",
        categoryIds: config.categoryIds || [],
        categoryRoles: config.categoryRoles || {},
        logChannels: (guildId && config.serverSettings?.[guildId]?.logChannels) || [],
        raidChannelId: config.raidDefaults?.channelId || "",
        signupNoteChannelId: config.signupNoteChannelId || "",
        guildBankChannelId: config.guildBankChannelId || "",
        categoryLootTool: config.categoryLootTool || {},
        categoryLootSystem: config.categoryLootSystem || {},
        categorySignupSource: config.categorySignupSource || {},
        signupSourceDefault: config.signupSourceDefault || "raidhelper",
        categorySetupDms: config.categorySetupDms || {},
        categoryLanguage: config.categoryLanguage || {},
        categoryAttendance: config.categoryAttendance || {},
        categoryDiscordEvent: config.categoryDiscordEvent || {},
        categoryServerOverview: config.categoryServerOverview || {},
        categoryVoiceChannel: config.categoryVoiceChannel || {},
        categoryTempVoice: config.categoryTempVoice || {},
        categoryMessageLook: config.categoryMessageLook || {},
        categoryAnnounce: config.categoryAnnounce || {},
        categorySignupNotes: config.categorySignupNotes || {},
        categorySignupNoteChannel: config.categorySignupNoteChannel || {},
        categorySignupCharacters: config.categorySignupCharacters || {},
        categorySheets: config.categorySheets || {},
        categoryPlanning: config.categoryPlanning || {},
        categoryRaidTemplate: config.categoryRaidTemplate || {},
        mainVersion: config.mainVersion || "tbc",
        // #738: an active category stored without a version (before the start-up
        // migration) plays the saved main version — written down with the next save.
        categoryVersion: {
            ...Object.fromEntries((config.categoryIds || []).map((id) => [id, config.mainVersion || "tbc"])),
            ...(config.categoryVersion || {}),
        },
        categorySwitchFixes: {},
        hideOtherVersions: config.hideOtherVersions === true,
        botLanguage: config.botLanguage === "en" ? "en" : "de",
        botLanguageDefault: (config.botLanguageDefault || config.botLanguage) === "en" ? "en" : "de",
        botLanguageOwn: config.botLanguageOwn === true,
        discordVisuals: discordVisualsOf(config.discordVisuals),
        discordVisualsDefault: discordVisualsOf(config.discordVisualsDefault || config.discordVisuals),
        discordVisualsOwn: config.discordVisualsOwn === true,
        versionSettings: Object.fromEntries(Object.entries(config.versionSettings || {}).map(([id, block]) => [id, blockOf(block)])),
        versionDisabled: disabledFromConfig(config.versionSettings),
    };
}
