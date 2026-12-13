// The layout of the two settings pages (#1169, canvas variant A): one section per topic.
//
//   Server-Einstellungen (/settings) — what belongs to the active Discord server:
//       <server>  Zugang, Kategorien
//       Discord   Kanäle, Bot-Auftritt
//       Spiel     Spielversion, Quellen
//   Bot & Verbund (/settings/all, full admins) — what the whole bot shares:
//       Verbund   Server & Verbund, Voll-Admins
//       Technik   Zugangsdaten, Spielversionen, Addons
//
// Only the surface moved: every setting keeps its storage key (#1169).

import { t } from "../../i18n";

export type SettingsGroup = "server" | "global";

/** The heading a section is listed under in the page's text navigation. */
export type SettingsNavGroup = "server" | "discord" | "game" | "verbund" | "technik";

export type SettingsSection = {
    /** Also the key of its texts: settings.sections.<id>.label / .crumb. */
    id: string;
    /** Which page: the active server's (server) or Bot & Verbund (global). */
    group: SettingsGroup;
    /** The heading in the navigation. */
    navGroup: SettingsNavGroup;
    /** Icon of the part head: a key of the app's set (#951, lib/ui/iconSet.ts). */
    icon: string;
    /**
     * Full admins only. Mirrors what the API enforces (ACCESS_KEYS with
     * requireFullAdmin in src/web/apiRoutes/system/settings.js).
     */
    adminOnly?: boolean;
    /**
     * The section saves itself (its modals, its own editor) instead of taking
     * part in the page's shared draft — so the save bar does not count it.
     */
    standalone?: boolean;
};

export const SETTINGS_SECTIONS: SettingsSection[] = [
    // the active server's page
    // who gets in: areas per role, single accounts, the bot commands
    { id: "zugang", group: "server", navGroup: "server", icon: "permissions", adminOnly: true },
    // the raid categories and their reminders
    { id: "kategorien", group: "server", navGroup: "server", icon: "categories" },
    // every channel and role the bot uses on this server, in one table
    { id: "kanaele", group: "server", navGroup: "discord", icon: "channels" },
    // language and pictures of the bot's posts (own value or the default), Twitch announcements
    { id: "auftritt", group: "server", navGroup: "discord", icon: "message" },
    // this server's links and realm per version, its WCL guilds, its top items — each saved on its own
    { id: "version", group: "server", navGroup: "game", icon: "links", standalone: true },
    // where raids come from: Raid-Helper (full admins) and the raid sheets
    { id: "quellen", group: "server", navGroup: "game", icon: "raidHelper", standalone: true },

    // Bot & Verbund
    // the server list with its plan, the links, the role sync, the guild banks
    { id: "verbund", group: "global", navGroup: "verbund", icon: "discordServer", adminOnly: true, standalone: true },
    // #925: the one access setting every server shares — the rest is per server (zugang)
    { id: "vollAdmins", group: "global", navGroup: "verbund", icon: "fullAdmin", adminOnly: true },
    // API keys and tokens only
    { id: "zugangsdaten", group: "global", navGroup: "technik", icon: "apiToken", standalone: true },
    // main version, hiding, features, launch and the defaults every server starts from
    { id: "spielversionen", group: "global", navGroup: "technik", icon: "catalog" },
    // #818: the addons of the page "Addons" — saved on its own, full admins only (ADDON_KEYS)
    { id: "addons", group: "global", navGroup: "technik", icon: "addons", adminOnly: true, standalone: true },
];

/** Navigation entry and the part head's title, in the active language. */
export function sectionLabel(section: SettingsSection): string {
    return t(`settings.sections.${section.id}.label`);
}

/** Breadcrumb under the part head's title. */
export function sectionCrumb(section: SettingsSection): string {
    return t(`settings.sections.${section.id}.crumb`);
}

/** The heading of a navigation group; the first one carries the active server's name. */
export function groupLabel(group: SettingsNavGroup, serverName = ""): string {
    return group === "server" && serverName ? serverName : t(`settings.groups.${group}`);
}

/**
 * Ids of the sections that were merged away, and where they went. A link such
 * as `?section=raidchars` or a section remembered from an older build must land
 * on the section that holds the setting now, not on the first one — also when
 * that section now lives on the other page (sectionElsewhere).
 */
export const LEGACY_SECTIONS: Record<string, string> = {
    // before #1169: the server page
    berechtigungen: "zugang",
    raids: "kanaele",
    logs: "kanaele",
    recruitment: "kanaele",
    twitch: "auftritt",
    versionlinks: "version",
    topitems: "version",
    loot: "version",
    raidsheets: "quellen",
    raidhelper: "quellen",
    raidchars: "kategorien",
    kategorieversion: "kategorien",
    // before #1169: the page of all servers
    discordserver: "verbund",
    serverplans: "verbund",
    verbindungen: "zugangsdaten",
    discord: "zugangsdaten",
    battlenet: "zugangsdaten",
    anthropic: "zugangsdaten",
    warcraftlogs: "zugangsdaten",
    lootsync: "zugangsdaten",
    spielversion: "spielversionen",
};

/** Every id the url may carry: the current ones plus the redirected old ones. */
export const SECTION_PARAM_IDS: string[] = [...SETTINGS_SECTIONS.map((s) => s.id), ...Object.keys(LEGACY_SECTIONS)];

/** The sections this user may open — everything, unless they only hold write on "Einstellungen". */
export function visibleSections(canManageAccess: boolean): SettingsSection[] {
    return canManageAccess ? SETTINGS_SECTIONS : SETTINGS_SECTIONS.filter((s) => !s.adminOnly);
}

/**
 * Which page a section lives on (#957, #1169): the active server's sections under
 * Server-Einstellungen (/settings), the shared ones under Bot & Verbund
 * (/settings/all, full admins only).
 */
export type SettingsScope = "server" | "all";

export const SCOPE_GROUP: Record<SettingsScope, SettingsGroup> = { server: "server", all: "global" };

export const SCOPE_PATH: Record<SettingsScope, string> = { server: "/settings", all: "/settings/all" };

/** The sections of one page that this user may open. */
export function sectionsFor(scope: SettingsScope, canManageAccess: boolean): SettingsSection[] {
    return visibleSections(canManageAccess).filter((s) => s.group === SCOPE_GROUP[scope]);
}

/** The ids one page's url may carry: its own sections plus the old ids that lead to one of them. */
export function sectionParamIds(scope: SettingsScope): string[] {
    const own = new Set(SETTINGS_SECTIONS.filter((s) => s.group === SCOPE_GROUP[scope]).map((s) => s.id));
    return [...own, ...Object.keys(LEGACY_SECTIONS).filter((old) => own.has(LEGACY_SECTIONS[old]))];
}

/**
 * #1169: the reminders were a tab of Discord-Server on the page of all servers
 * (`?section=discordserver&tab=reminders`); they now sit under the categories of
 * each server. The link that leads there, or null for any other url.
 */
export function legacyTabTarget(section: string | null, tab: string | null): string | null {
    if (tab !== "reminders") return null;
    if (section && section !== "discordserver" && section !== "verbund") return null;
    return `${SCOPE_PATH.server}?section=kategorien`;
}

/**
 * The other page a `?section=` belongs to, when it is not this one's: an old
 * link /settings?section=discordserver leads to /settings/all (legacy ids
 * followed first). Null when the id is this page's or unknown.
 */
export function sectionElsewhere(param: string | null, scope: SettingsScope): SettingsScope | null {
    if (!param) return null;
    const id = LEGACY_SECTIONS[param] || param;
    const section = SETTINGS_SECTIONS.find((s) => s.id === id);
    if (!section || section.group === SCOPE_GROUP[scope]) return null;
    return scope === "server" ? "all" : "server";
}

/**
 * The section to open: the remembered one (after following a legacy id) as long
 * as this user may see it, otherwise the first one available.
 */
export function resolveSection(stored: string, sections: SettingsSection[]): string {
    const id = LEGACY_SECTIONS[stored] || stored;
    return sections.some((s) => s.id === id) ? id : sections[0].id;
}

/** The sections in navigation order, bundled under their heading. */
export function groupedSections(sections: SettingsSection[]): { group: SettingsNavGroup; items: SettingsSection[] }[] {
    const out: { group: SettingsNavGroup; items: SettingsSection[] }[] = [];
    for (const section of sections) {
        const last = out[out.length - 1];
        if (last && last.group === section.navGroup) last.items.push(section);
        else out.push({ group: section.navGroup, items: [section] });
    }
    return out;
}

/** Whether the section's fields belong to the page's shared draft and save bar. */
export function savesWithForm(sectionId: string): boolean {
    const section = SETTINGS_SECTIONS.find((s) => s.id === sectionId);
    return !!section && !section.standalone;
}
