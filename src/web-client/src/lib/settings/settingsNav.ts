// The counts behind the badges of the settings sections in the page's text
// navigation (pages/settings/SettingsNav.tsx): missing access data, servers that
// need attention, active raid categories, waiting Twitch requests. The page
// computes them from its draft, so a badge follows an unsaved edit.
import type { NavBadge } from "../../components/ui/layout/SectionRail";
import type { SettingsData } from "../../api";
import { t } from "../../i18n";
import { missingConnections, serverIssues } from "./settingsLogic";

/** The counts behind the section badges, by section id (#1169). */
export type SettingsNavCounts = { zugangsdaten: number; verbund: number; kategorien: number; auftritt: number };

type CountSource = {
    data: SettingsData;
    tokens: unknown[] | null;
    canManageAccess: boolean;
    activeCategories: number;
};

/** The badge counts of the settings pages. */
export function settingsNavCounts({ data, tokens, canManageAccess, activeCategories }: CountSource): SettingsNavCounts {
    return {
        zugangsdaten: missingConnections(data, tokens, canManageAccess),
        verbund: serverIssues(data.servers),
        kategorien: activeCategories,
        auftritt: data.twitchRequestsOpen || 0,
    };
}

/** The badge of one section's navigation entry, or null for a section without one. */
export function sectionBadge(id: string, counts: SettingsNavCounts | null): NavBadge | null {
    if (!counts) return null;
    if (id === "zugangsdaten") return { count: counts.zugangsdaten, tone: "mid", tip: t("settings.page.badgeConnections", { count: counts.zugangsdaten }) };
    if (id === "verbund") return { count: counts.verbund, tone: "mid", tip: t("settings.page.badgeServers", { count: counts.verbund }) };
    if (id === "kategorien") return { count: counts.kategorien, tip: t("settings.page.badgeCategories", { count: counts.kategorien }) };
    if (id === "auftritt") return { count: counts.auftritt, tone: "mid", tip: t("settings.page.badgeTwitch", { count: counts.auftritt }) };
    return null;
}
