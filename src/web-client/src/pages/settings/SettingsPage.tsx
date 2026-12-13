import { useEffect, useState, type ReactNode } from "react";
import {
    getSettings, updateSettings, serverCategoriesOf, getIngestTokens, getAvailabilityPanels, getOrgaHubs, type ApiError, type AvailabilityLink, type AvailabilityPanel, type OrgaHub, type OrgaLink,
} from "../../api";
import { useApi } from "../../hooks/useApi";
import { usePersistedSearchParam } from "../../lib/ui/persistedState";
import RolePermissionsEditor from "./access/RolePermissions";
import BotCommandAccess from "./access/BotCommandAccess";
import FullAdminRoles from "./access/FullAdminRoles";
import { accessPatch } from "../../lib/settings/accessPatch";
import Segment from "../../components/ui/form/Segment";
import { useToast } from "../../components/shell/Jobs";
import SettingsNav, { SettingsLayout } from "./SettingsNav";
import CategoryMatrix from "./categories/CategoryMatrix";
import SharedRaidHubs from "./categories/SharedRaidHubs";
import ConnectionsSection from "./connections/SettingsConnections";
import AddonsSection from "./connections/AddonsSection";
import DiscordServersSection from "./discord/SettingsDiscordServers";
import RaidhelperServerSection from "./connections/SettingsRaidhelperServer";
import WclGuildsSection from "./connections/SettingsWclGuilds";
import { InfoTip } from "../../components/ui/form/Field";
import {
    LEGACY_SECTIONS, sectionParamIds, sectionsFor, sectionElsewhere, legacyTabTarget, SCOPE_PATH, resolveSection, groupedSections, savesWithForm, groupLabel, sectionCrumb, sectionLabel,
    type SettingsSection, type SettingsScope } from "../../lib/settings/settingsSections";
import { Navigate, useSearchParams } from "react-router-dom";
import { areaLabel, draftChanges, logChannelsChanged, serverReminderIds } from "../../lib/settings/settingsLogic";
import RemindersPart from "./discord/SettingsReminders";
import { sectionBadge, settingsNavCounts } from "../../lib/settings/settingsNav";
import { tParts, useT } from "../../i18n";
import { Button } from "../../components/ui/Button";
import IconTile from "../../components/ui/icons/IconTile";
import PartHead from "../../components/ui/layout/PartHead";
import "../../styles/settings.css";
import RaidLoader from "../../components/ui/layout/RaidLoader";
import { type Draft, toDraft, serverDefaultsChanges, defaultsChanges } from "./settingsDraft";
import { RaidsheetsSection } from "./RaidsheetsSection";
import GameVersionSection, { VersionSettingsCard } from "./versions/SettingsGameVersion";
import CategorySwitchDialog, { type CategorySwitchChoice } from "./categories/CategorySwitchDialog";
import CategoryDeactivateDialog from "./categories/CategoryDeactivateDialog";
import CategoryCloseDialog from "./categories/CategoryCloseDialog";
import { deactivatedIds } from "../../lib/settings/categoryLifecycle";
import type { CategoryCloseResult, MissingCategory, WclGuild } from "../../api";
import { categoryVersionsToSave, isVersionSwitch, savedCategoryVersion, switchFixesToSend } from "../../lib/settings/categoryVersions";
import HideOtherVersionsCard from "./versions/HideOtherVersionsCard";
import BotLanguageCard from "./discord/BotLanguageCard";
import DiscordVisualsCard from "./discord/DiscordVisualsCard";
import VersionFeaturesCard from "./versions/VersionFeaturesCard";
import VersionLaunchCard from "./versions/VersionLaunchCard";
import DefaultValuesTable from "./versions/DefaultValuesTable";
import ServerVersionLinksSection from "./versions/ServerVersionLinksSection";
import TopItemsSection from "./versions/TopItemsSection";
import SettingsTwitch from "./discord/SettingsTwitch";
import ChannelTable from "./discord/ChannelTable";
import { withDisabled } from "../../lib/settings/versionFeatures";
import { useContentVersion } from "../../hooks/useContentVersion";
import { XIcon, SaveIcon } from "../../components/ui/icons/icons";

type PermView = "areas" | "bot";

const PERM_VIEWS: readonly PermView[] = ["areas", "bot"];
// one stable empty list, so a server without WCL guilds hands the section the same array every render
const NO_WCL_GUILDS: WclGuild[] = [];

/**
 * #957/#1169: one page, two scopes - Server-Einstellungen hold the active server's
 * sections (/settings), Bot & Verbund what every server shares
 * (/settings/all, full admins only, like its API routes).
 */
export default function SettingsPage({ scope = "server" }: { scope?: SettingsScope }) {
    const t = useT();
    const [params, setParams] = useSearchParams();
    // The draft is cut from the answer as it lands — not from `data`: the parts
    // that save themselves update `data` without touching an unsaved draft.
    const [draft, setDraft] = useState<Draft | null>(null);
    const settingsData = useApi(() => getSettings().then((d) => { setDraft(toDraft(d.config, d.activeGuildId)); return d; }), []);
    const { data, setData } = settingsData;
    const [saving, setSaving] = useState(false);
    const toast = useToast();
    // A changed main version or "Andere Versionen ausblenden" (#563) changes the menu's content switch.
    const content = useContentVersion();
    // In the url as well as remembered, so a hint elsewhere in the menu can link
    // straight at the section it names ("…siehe Einstellungen → Kategorien").
    // Old ids stay allowed and are redirected by resolveSection(). A section
    // opened through such a link is remembered too, like one picked in the
    // rail: the plain "Einstellungen" entry lands on the section opened last.
    // Each page remembers its own section; ids of the other page are not taken
    // (they redirect there, below).
    const [section, setSection] = usePersistedSearchParam(
        scope === "all" ? "settings-all-section" : "settings-section", "section",
        scope === "all" ? "verbund" : "zugang", sectionParamIds(scope), true,
    );
    // Berechtigungen has two views: the menu's areas and the bot commands.
    const [permView, setPermView] = usePersistedSearchParam<PermView>("settings-perm-view", "perm", "areas", PERM_VIEWS);
    // #1169: an old id (raids, logs, versionlinks …) opens its new section and the address says so -
    // replaced, not pushed, so "back" does not land on the old id again. Ids of the other page are
    // left to the redirect below; the page there rewrites them the same way.
    useEffect(() => {
        const raw = params.get("section");
        const mapped = raw ? LEGACY_SECTIONS[raw] : undefined;
        if (!mapped || params.get("tab") === "reminders" || sectionElsewhere(raw, scope)) return;
        const next = new URLSearchParams(params);
        next.set("section", mapped);
        setParams(next, { replace: true });
    }, [params, scope, setParams]);
    // #1169: "Links bearbeiten" in the Standardwerte table opens that version in the links card below
    const [linksVersion, setLinksVersion] = useState("");
    const openVersionLinks = (versionId: string) => {
        setLinksVersion(versionId);
        requestAnimationFrame(() => document.getElementById("gv-links")?.scrollIntoView({ behavior: "smooth", block: "start" }));
    };

    const load = settingsData.reload;
    // The token list is full-admin-only; it feeds the Loot-Sync card and the
    // "Zugangsdaten" badge. A failed load counts as "no tokens", as before.
    const canManage = !!data?.canManageAccess;
    const tokensData = useApi(() => getIngestTokens(), [], { enabled: canManage });
    const tokens = tokensData.error || !tokensData.data ? null : tokensData.data.tokens;
    // the servers a token without one can be assigned to (#994)
    const tokenServers = (!tokensData.error && tokensData.data?.servers) || [];
    const loadTokens = tokensData.reload;
    // The absence/attendance panels per category: posted and removed at once, never through the draft.
    // The organizer's link buttons come with them and are saved the same way.
    const panelsData = useApi(() => getAvailabilityPanels().then((r) => ({ panels: r.panels, links: r.links || {}, maxLinks: r.maxLinks || 5, features: r.features || {}, featureKeys: r.featureKeys || [] })), [], { enabled: !!data });
    const setPanel = (categoryId: string, panel: AvailabilityPanel | null) => panelsData.setData((cur) => (cur ? {
        ...cur,
        panels: [...cur.panels.filter((p) => p.categoryId !== categoryId), ...(panel ? [panel] : [])],
    } : cur));
    const setLinks = (categoryId: string, links: AvailabilityLink[]) => panelsData.setData((cur) => {
        if (!cur) return cur;
        const rest = { ...cur.links };
        delete rest[categoryId];
        return { ...cur, links: links.length ? { ...rest, [categoryId]: links } : rest };
    });
    // #969: the switched-on parts of a category's hub, as the server kept them.
    const setPanelFeatures = (categoryId: string, features: Record<string, boolean>) => panelsData.setData((cur) => (cur ? {
        ...cur, features: { ...cur.features, [categoryId]: features },
    } : cur));
    // The Orga-Zentrale per category: posted and removed at once like the panels.
    // Its link buttons come with it and are saved the same way.
    const hubsData = useApi(() => getOrgaHubs().then((r) => ({ hubs: r.hubs || [], links: r.links || {}, maxLinks: r.maxLinks || 5, features: r.features || {}, featureKeys: r.featureKeys || [] })), [], { enabled: !!data });
    const setHub = (categoryId: string, hub: OrgaHub | null) => hubsData.setData((cur) => (cur ? {
        ...cur,
        hubs: [...cur.hubs.filter((h) => h.categoryId !== categoryId), ...(hub ? [hub] : [])],
    } : cur));
    const setOrgaLinks = (categoryId: string, links: OrgaLink[]) => hubsData.setData((cur) => {
        if (!cur) return cur;
        const rest = { ...cur.links };
        delete rest[categoryId];
        return { ...cur, links: links.length ? { ...rest, [categoryId]: links } : rest };
    });
    const setHubFeatures = (categoryId: string, features: Record<string, boolean>) => hubsData.setData((cur) => (cur ? {
        ...cur, features: { ...cur.features, [categoryId]: features },
    } : cur));
    // #738: the category whose version switch waits for the confirmation dialog.
    const [switching, setSwitching] = useState<{ id: string; versionId: string } | null>(null);
    // #744: a save that deactivates categories first shows what pauses; a category
    // deleted in Discord is closed through its own dialog.
    const [deactivating, setDeactivating] = useState(false);
    const [closing, setClosing] = useState<MissingCategory | null>(null);

    if (settingsData.error) return <div className="empty">{tParts("settings.page.loadError", { message: settingsData.error.message })}</div>;
    if (!data || !draft) return <RaidLoader text={t("settings.page.loading")} />;

    // #957: an old link /settings?section=discordserver lands on the page that
    // holds the section now. The shared page is full admins only, so anyone else
    // stays here on the first section they may open (no redirect loop).
    const tabTarget = scope === "all" ? legacyTabTarget(params.get("section"), params.get("tab")) : null;
    if (tabTarget) return <Navigate to={tabTarget} replace />;
    const elsewhere = sectionElsewhere(params.get("section"), scope);
    if (elsewhere && (elsewhere === "server" || data.canManageAccess)) {
        return <Navigate to={`${SCOPE_PATH[elsewhere]}?${params.toString()}`} replace />;
    }

    // A user who only holds write on "Einstellungen" never sees the access
    // section; a remembered id that is gone resolves to the first section they
    // may open instead of hiding everything.
    const sections = sectionsFor(scope, data.canManageAccess);
    if (!sections.length) return <div className="empty">{t("shell.app.adminOnly")}</div>;
    const active = resolveSection(section, sections);
    const activeSection = sections.find((s) => s.id === active)!;
    const channels = data.channels || [];

    const patch = (fields: Partial<Draft>) => setDraft({ ...draft, ...fields });

    const toggleCategory = (id: string) => {
        const has = draft.categoryIds.includes(id);
        patch({ categoryIds: has ? draft.categoryIds.filter((c) => c !== id) : [...draft.categoryIds, id] });
    };
    // #738: another version for a category that was active is a switch (a new
    // section) and waits for the dialog; a new category, or going back to the
    // saved version, changes the draft at once and drops the dialog's choices.
    const setCategoryVersion = (id: string, versionId: string) => {
        if (isVersionSwitch(data.config, id, versionId)) {
            setSwitching({ id, versionId });
            return;
        }
        const fixes = { ...draft.categorySwitchFixes };
        delete fixes[id];
        const back = savedCategoryVersion(data.config, id) === versionId;
        patch({
            categoryVersion: { ...draft.categoryVersion, [id]: versionId },
            categorySwitchFixes: fixes,
            ...(back ? { categoryRaidTemplate: { ...draft.categoryRaidTemplate, [id]: (data.config.categoryRaidTemplate || {})[id] || "" } } : {}),
        });
    };
    const confirmSwitch = (choice: CategorySwitchChoice) => {
        if (!switching) return;
        const { id, versionId } = switching;
        patch({
            categoryVersion: { ...draft.categoryVersion, [id]: versionId },
            // #739: the roster choice rides along; the save closes the old roster and maybe starts the new one
            categorySwitchFixes: { ...draft.categorySwitchFixes, [id]: { series: choice.series, ...(choice.roster ? { roster: choice.roster } : {}) } },
            ...(choice.defaultTemplateId !== undefined ? { categoryRaidTemplate: { ...draft.categoryRaidTemplate, [id]: choice.defaultTemplateId } } : {}),
        });
        setSwitching(null);
    };
    const toggleRole = (catId: string, roleId: string) => {
        const current = new Set(draft.categoryRoles[catId] || []);
        if (current.has(roleId)) current.delete(roleId); else current.add(roleId);
        patch({ categoryRoles: { ...draft.categoryRoles, [catId]: [...current] } });
    };

    const saved = toDraft(data.config, data.activeGuildId);
    const roleNames = new Map(data.roles.map((r) => [r.id, r.name]));
    const areaNames = new Map(data.areas.map((a) => [a.id, areaLabel(a)]));
    const categoryNames = new Map(data.categories.map((c) => [c.id, c.name]));
    const versionNames = new Map((data.gameVersions || []).map((v) => [v.id, v.short || v.label]));
    const changes = draftChanges(saved, draft, {
        role: (id) => (roleNames.has(id) ? `@${roleNames.get(id)}` : id),
        user: (id) => (data.userNames || {})[id] || t("settings.account", { id }),
        area: (id) => areaNames.get(id) || id,
        category: (id) => categoryNames.get(id) || id,
        version: (id) => versionNames.get(id) || id,
    });

    // #744: switching a category off pauses its series and reminders — the dialog says so before the save.
    const submit = () => {
        if (deactivatedIds(data.config.categoryIds, draft.categoryIds).length) {
            setDeactivating(true);
            return;
        }
        void save();
    };

    // "Kategorie abschließen" is only offered without unsaved changes, so the draft can follow the server.
    const afterClose = (result: CategoryCloseResult) => {
        setData({ ...data, ...serverCategoriesOf(result), config: result.config, missingCategories: result.missingCategories });
        setDraft(toDraft(result.config, data.activeGuildId));
        setClosing(null);
        toast(t("settings.categoryClose.done", { name: result.name || t("settings.categoryClose.unknownName") }));
    };

    const save = async () => {
        setDeactivating(false);
        setSaving(true);
        const defaultsChanged = serverDefaultsChanges(saved, draft);
        const serverDefaults = Object.keys(defaultsChanged).length
            ? { ...defaultsChanged, serverSettingsGuildId: data.activeGuildId || "" } : {};
        // Access config is full-admin-only; sending it as anyone else would
        // (rightly) be rejected with a 403. Only the fields the draft changed
        // (#925): the active server is per session, and an untouched field from
        // an old tab would overwrite the rights of the server another tab switched to.
        // A server's rights go with the server this page loaded: a switched session answers 409.
        const access: Record<string, unknown> = data.canManageAccess ? accessPatch(draft, saved, data.activeGuildId || "") : {};
        const serverAccess = Object.fromEntries(Object.entries(access).filter(([key]) => key !== "adminRoleIds"));
        // #957 review: each page sends only its own keys. /settings/all carries what every
        // server shares (full admins) - no server key and no serverSettingsGuildId, so a
        // tab left on another server never writes (or is refused for) that server's values.
        const payload: Parameters<typeof updateSettings>[0] = scope === "all" ? {
            // #925: the full admins' roles are the one global access setting (vollAdmins)
            ...("adminRoleIds" in access ? { adminRoleIds: draft.adminRoleIds } : {}),
            // #541 the main version, #563 only the main version everywhere while it is on
            mainVersion: draft.mainVersion,
            hideOtherVersions: draft.hideOtherVersions,
            // #542: every version's block, merged per field on the server; a wrong value comes back as 400 with its field.
            // #761: with each version's features switched off, sent whole.
            versionSettings: withDisabled(draft.versionSettings, draft.versionDisabled),
            // #1169: the defaults of all servers (Standardwerte), only the ones changed here
            ...defaultsChanges(saved, draft),
        } : {
            // the server's rights (adminRoleIds is edited and sent only under Bot & Verbund)
            ...serverAccess,
            // #924: the active server's own values, only the ones changed here.
            ...serverDefaults,
            // #926: the categories (only this server's part changes), #921 the log channels and #924 the
            // values above belong to the server this page loaded — sent with it, so a tab left on another
            // server is refused (409) instead of writing there. "" = none was active (the categories then
            // edit the first server).
            categoryIds: draft.categoryIds,
            serverSettingsGuildId: data.activeGuildId || "",
            categoryRoles: draft.categoryRoles,
            // the log channels only when changed (they need an active server)
            // intake always as a boolean: the server keeps its stored value when the field is
            // missing, so a row removed and added again would otherwise stay an intake
            ...(data.activeGuildId && logChannelsChanged(saved, draft)
                ? { logChannels: draft.logChannels.map((c) => ({ ...c, intake: !!c.intake })) }
                : {}),
            categoryLootTool: draft.categoryLootTool,
            // Merged on the server: "automatisch" is sent as "" and drops the entry.
            categoryLootSystem: draft.categoryLootSystem,
            categorySignupSource: draft.categorySignupSource,
            // Merged on the server: a category switched off is sent as false.
            categorySetupDms: draft.categorySetupDms,
            categoryLanguage: draft.categoryLanguage,
            // Each category sent whole ({ show, window, absences }); the store drops one back at the defaults.
            categoryAttendance: draft.categoryAttendance,
            // #305: both merged on the server — a category switched off is
            // sent as false, a cleared voice channel as "".
            categoryDiscordEvent: draft.categoryDiscordEvent,
            categoryVoiceChannel: draft.categoryVoiceChannel,
            categoryTempVoice: draft.categoryTempVoice,
            // merged on the server too: false leaves a category out of the server overview, true shows it again
            categoryServerOverview: draft.categoryServerOverview,
            // Merged per category on the server; one back at the defaults drops out.
            categoryMessageLook: draft.categoryMessageLook,
            categoryAnnounce: draft.categoryAnnounce,
            // Merged on the server: "optional" drops the entry again.
            categorySignupNotes: draft.categorySignupNotes,
            // Merged on the server like the voice channel: "" = back to the default (#335).
            categorySignupNoteChannel: draft.categorySignupNoteChannel,
            // Merged on the server: 8 (the default) drops the entry again.
            categorySignupCharacters: draft.categorySignupCharacters,
            // Sent whole: a category set back to "keine" is left out.
            categoryRaidTemplate: Object.fromEntries(Object.entries(draft.categoryRaidTemplate).filter(([, id]) => id)),
            // #541/#738: sent whole as well; every active category with its version
            // (one switched on just now with the main version — the server refuses none).
            categoryVersion: categoryVersionsToSave(draft.categoryVersion, draft.categoryIds, draft.mainVersion),
            // #738: what the switch dialog chose for a switched category's series.
            categorySwitchFixes: switchFixesToSend(draft.categorySwitchFixes, data.config, draft.categoryVersion),
            // The shared keys (main version, versions) are not sent here: the API
            // wants a full admin for them, so a settings writer of one server saves without them.
            // Sent whole: the store replaces the map, so clearing a url is
            // what removes that category's sheet.
            categorySheets: Object.fromEntries(
                Object.entries(draft.categorySheets).map(([id, s]) => [id, { url: s.url.trim(), name: s.name.trim() }]),
            ),
            // Raid plan or sheet per category: merged on the server, only picked modes are sent.
            categoryPlanning: draft.categoryPlanning,
        };
        try {
            const answer = await updateSettings(payload);
            const { config, switchedCategories = [], deactivatedCategories = [] } = answer;
            // #926: the active server's part of the categories, and what is proven gone there
            setData({ ...data, ...serverCategoriesOf(answer), ...(answer.missingCategories ? { missingCategories: answer.missingCategories } : {}), config });
            setDraft(toDraft(config, data.activeGuildId));
            toast(t("settings.savedToast"));
            // #738: each switched category started a new section.
            for (const sw of switchedCategories) {
                const name = categoryNames.get(sw.categoryId) || sw.name || sw.categoryId;
                const version = versionNames.get(sw.toVersion) || sw.toVersion;
                toast(t("settings.categorySwitch.switched", { name, version }));
                // #739: what happened to its roster
                const roster = sw.roster;
                if (roster && roster.created) toast(t("settings.categorySwitch.rosterCreated", { name: roster.created.name, version, count: roster.created.members }));
                else if (roster && roster.reopened) toast(t("settings.categorySwitch.rosterReopened", { name: roster.reopened.name }));
            }
            // #744: each deactivated category rests (series, reminders) until it is active again.
            for (const d of deactivatedCategories) {
                toast(t("settings.categoryDeactivate.done", { name: categoryNames.get(d.categoryId) || d.categoryId }));
            }
            // a changed version colour (#742) is read from the session too
            const colors = (map?: Record<string, { color?: string }>) => Object.entries(map || {}).map(([id, b]) => `${id}=${b?.color || ""}`).sort().join();
            if (switchedCategories.length || (config.mainVersion || "tbc") !== (saved.mainVersion || "tbc") || !!config.hideOtherVersions !== saved.hideOtherVersions
                || colors(config.versionSettings) !== colors(saved.versionSettings)) {
                void content.refresh();
            }
        } catch (err) {
            const e = err as ApiError;
            // #921: another tab switched the session's server since this page loaded
            // #924: channels and roles always belong to one server — none is picked
            const known: Record<string, string> = { server_switched: "settings.serverSwitched", no_active_server: "settings.noActiveServer" };
            toast(e.code && known[e.code] ? t(known[e.code]) : e.message, "err");
        } finally {
            setSaving(false);
        }
    };

    const head = (s: SettingsSection, action?: ReactNode, tip?: string, tipSub?: string) => (
        // #957: the page's own name leads the crumb - "Bot & Verbund ›" on /settings/all
        <PartHead icon={s.icon} tone="settings" title={sectionLabel(s)} crumb={t(scope === "all" ? "settings.crumbAll" : "settings.crumb", { crumb: sectionCrumb(s) })} action={action} tip={tip} tipSub={tipSub} />
    );
    const activeCrumb = sectionCrumb(activeSection);

    const permSwitch = (
        <Segment
            ariaLabel={t("settings.sections.zugang.label")}
            size="sm"
            value={permView}
            onChange={(v) => setPermView(v)}
            options={[
                { value: "areas", label: t("settings.page.permView.areas"), tip: t("settings.page.permView.areasTip") },
                { value: "bot", label: t("settings.page.permView.bot"), tip: t("settings.page.permView.botTip") },
            ]}
        />
    );

    // The panel of the open section.
    const panel = () => {
        switch (active) {
            case "zugang": return permView === "bot" ? (
                <BotCommandAccess viewSwitch={permSwitch} icon={activeSection.icon} crumb={t("settings.page.botCrumb")} />
            ) : (
                <RolePermissionsEditor
                    viewSwitch={permSwitch}
                    areas={data.areas}
                    roles={data.roles}
                    roleOrigins={data.roleOrigins || {}}
                    adminRoleIds={draft.adminRoleIds}
                    value={draft.rolePermissions}
                    onChange={(rolePermissions) => patch({ rolePermissions })}
                    baseAccess={draft.baseAccess}
                    onBaseAccessChange={(baseAccess) => patch({ baseAccess })}
                    userPermissions={draft.userPermissions}
                    onUserPermissionsChange={(userPermissions) => patch({ userPermissions })}
                    orgaRoleIds={draft.orgaRoleIds}
                    onOrgaRoleIds={(orgaRoleIds) => patch({ orgaRoleIds })}
                    userNames={data.userNames || {}}
                    userAvatars={data.userAvatars || {}}
                    icon={activeSection.icon}
                    crumb={activeCrumb}
                />
            );

            case "zugangsdaten": return (
                <ConnectionsSection
                    data={data}
                    tokens={tokens}
                    tokenServers={tokenServers}
                    onConfig={(config) => setData({ ...data, config })}
                    onTokensChanged={loadTokens}
                    icon={activeSection.icon}
                    crumb={activeCrumb}
                />
            );

            // The plan of each server is a column of the server list there (#1169).
            case "verbund": return (
                <DiscordServersSection
                    onConfig={(config) => {
                        setData({ ...data, config });
                        // The cards behind the sidebar badge changed with the servers;
                        // only they are refreshed, so an unsaved draft elsewhere survives.
                        getSettings().then((d) => setData((cur) => (cur ? { ...cur, servers: d.servers } : cur))).catch(() => {});
                    }}
                />
            );

            case "kategorien": return (
                <>
                <CategoryMatrix
                    categories={data.categories}
                    roles={data.roles}
                    categoryIds={draft.categoryIds}
                    versions={{
                        options: data.gameVersions || [],
                        mainVersion: draft.mainVersion,
                        value: draft.categoryVersion,
                        savedIds: data.config.categoryIds || [],
                        eras: data.config.categoryEras || {},
                        onChange: setCategoryVersion,
                    }}
                    missing={data.missingCategories || []}
                    unproven={data.unprovenCategoryIds || []}
                    otherServer={data.otherServerCategoryIds || []}
                    serverListed={data.serverListed !== false}
                    onCloseCategory={setClosing}
                    closeBlocked={changes.length > 0}
                    categoryRoles={draft.categoryRoles}
                    categoryLootTool={draft.categoryLootTool}
                    categoryLootSystem={draft.categoryLootSystem}
                    onLootSystem={(id, system) => patch({ categoryLootSystem: { ...draft.categoryLootSystem, [id]: system } })}
                    categorySignupSource={draft.categorySignupSource}
                    signupSourceDefault={draft.signupSourceDefault}
                    raidhelperActive={data.raidhelperActive}
                    categorySetupDms={draft.categorySetupDms}
                    categoryLanguage={draft.categoryLanguage}
                    categoryAttendance={draft.categoryAttendance}
                    categoryDiscordEvent={draft.categoryDiscordEvent}
                    categoryServerOverview={draft.categoryServerOverview}
                    categoryVoiceChannel={draft.categoryVoiceChannel}
                    voiceChannels={data.voiceChannels || []}
                    categoryTempVoice={draft.categoryTempVoice}
                    voiceParents={data.categories}
                    tempVoiceRights={data.tempVoiceRights}
                    categoryMessageLook={draft.categoryMessageLook}
                    onMessageLook={(id, look) => patch({ categoryMessageLook: { ...draft.categoryMessageLook, [id]: look } })}
                    categoryAnnounce={draft.categoryAnnounce}
                    categorySignupNotes={draft.categorySignupNotes}
                    onSignupNotes={(id, mode) => patch({ categorySignupNotes: { ...draft.categorySignupNotes, [id]: mode } })}
                    categorySignupNoteChannel={draft.categorySignupNoteChannel}
                    noteChannels={data.noteChannels}
                    onSignupNoteChannel={(id, channelId) => patch({ categorySignupNoteChannel: { ...draft.categorySignupNoteChannel, [id]: channelId } })}
                    categorySignupCharacters={draft.categorySignupCharacters}
                    onSignupCharacters={(id, count) => patch({ categorySignupCharacters: { ...draft.categorySignupCharacters, [id]: count } })}
                    categorySheets={draft.categorySheets}
                    categoryPlanning={draft.categoryPlanning}
                    onPlanning={(id, mode) => patch({ categoryPlanning: { ...draft.categoryPlanning, [id]: mode } })}
                    savedCategoryRoles={data.config.categoryRoles || {}}
                    onToggleCategory={toggleCategory}
                    onToggleRole={toggleRole}
                    onLootTool={(id, tool) => patch({ categoryLootTool: { ...draft.categoryLootTool, [id]: tool } })}
                    onSignupSource={(id, source) => patch({ categorySignupSource: { ...draft.categorySignupSource, [id]: source } })}
                    onSetupDms={(id, on) => patch({ categorySetupDms: { ...draft.categorySetupDms, [id]: on } })}
                    onLanguage={(id, lang) => patch({ categoryLanguage: { ...draft.categoryLanguage, [id]: lang } })}
                    onAttendance={(id, value) => patch({ categoryAttendance: { ...draft.categoryAttendance, [id]: value } })}
                    onDiscordEvent={(id, on) => patch({ categoryDiscordEvent: { ...draft.categoryDiscordEvent, [id]: on } })}
                    onServerOverview={(id, on) => patch({ categoryServerOverview: { ...draft.categoryServerOverview, [id]: on } })}
                    onVoiceChannel={(id, channelId) => patch({ categoryVoiceChannel: { ...draft.categoryVoiceChannel, [id]: channelId } })}
                    onTempVoice={(id, value) => patch({ categoryTempVoice: { ...draft.categoryTempVoice, [id]: value } })}
                    onAnnounce={(id, mode) => patch({
                        categoryAnnounce: { ...draft.categoryAnnounce, [id]: { enabled: !!mode } },
                    })}
                    onSheet={(id, sheet) => patch({ categorySheets: { ...draft.categorySheets, [id]: sheet } })}
                    raidTemplates={{
                        options: data.raidTemplates || [],
                        value: draft.categoryRaidTemplate,
                        onChange: (id, templateId) => patch({ categoryRaidTemplate: { ...draft.categoryRaidTemplate, [id]: templateId } }),
                    }}
                    // a failed load leaves the row out rather than offering to post a second panel
                    availabilityPanels={panelsData.data ? {
                        panels: panelsData.data.panels,
                        links: panelsData.data.links,
                        maxLinks: panelsData.data.maxLinks,
                        // this server's channels only: a category's fixed messages stay on its server
                        channels: data.channels || [],
                        onChange: setPanel,
                        onLinks: setLinks,
                        features: panelsData.data.features,
                        featureKeys: panelsData.data.featureKeys,
                        onFeatures: setPanelFeatures,
                    } : undefined}
                    orgaHubs={hubsData.data ? {
                        hubs: hubsData.data.hubs,
                        links: hubsData.data.links,
                        maxLinks: hubsData.data.maxLinks,
                        channels: data.channels || [],
                        onChange: setHub,
                        onLinks: setOrgaLinks,
                        features: hubsData.data.features,
                        featureKeys: hubsData.data.featureKeys,
                        onFeatures: setHubFeatures,
                    } : undefined}
                    icon={activeSection.icon}
                    crumb={activeCrumb}
                />
                {/* #1169: the parts under the category table keep a clear gap to it and to each other */}
                <div className="set-after-parts">
                    <RemindersPart
                        onlyIds={serverReminderIds(data.categories, data.missingCategories || [], data.otherServerCategoryIds || [])}
                        onConfig={(config) => setData({ ...data, config })}
                    />
                    <SharedRaidHubs channels={data.channels || []} />
                </div>
                {closing && <CategoryCloseDialog category={closing} onCancel={() => setClosing(null)} onClosed={afterClose} />}
                {switching && (
                    <CategorySwitchDialog
                        categoryId={switching.id}
                        categoryName={categoryNames.get(switching.id) || ""}
                        versionId={switching.versionId}
                        roles={data.roles}
                        onCancel={() => setSwitching(null)}
                        onConfirm={confirmSwitch}
                    />
                )}
                </>
            );

            case "spielversionen": return (
                <>
                    {head(activeSection)}
                    <GameVersionSection
                        versions={data.gameVersions || []}
                        mainVersion={draft.mainVersion}
                        onMainVersion={(mainVersion) => patch({ mainVersion })}
                    />
                    <DefaultValuesTable
                        versions={data.gameVersions || []}
                        value={draft}
                        versionDefaults={data.versionDefaults}
                        deviations={data.serverDeviations || []}
                        onChange={(fields) => patch(fields)}
                        onEditLinks={openVersionLinks}
                    />
                    <HideOtherVersionsCard
                        versions={data.gameVersions || []}
                        mainVersion={draft.mainVersion}
                        hidden={draft.hideOtherVersions}
                        upcoming={data.upcomingByVersion}
                        dataVersions={data.dataVersions}
                        canExport={data.canManageAccess}
                        onChange={(hideOtherVersions) => patch({ hideOtherVersions })}
                    />
                    <VersionFeaturesCard
                        versions={data.gameVersions || []}
                        matrix={data.versionCapabilities}
                        disabled={draft.versionDisabled}
                        onChange={(id, list) => patch({ versionDisabled: { ...draft.versionDisabled, [id]: list } })}
                    />
                    <VersionSettingsCard
                        key={linksVersion || "main"}
                        versions={data.gameVersions || []}
                        mainVersion={linksVersion || draft.mainVersion}
                        value={draft.versionSettings}
                        defaults={data.versionDefaults}
                        raidsheets={data.raidsheets || []}
                        onChange={(id, block) => patch({ versionSettings: { ...draft.versionSettings, [id]: block } })}
                    />
                    <VersionLaunchCard versions={data.gameVersions || []} canExport={data.canManageAccess} saved={data.config} />
                </>
            );

            // #1169: every channel and role the bot uses on this server, in one table
            case "kanaele": return (
                <>
                    {head(activeSection)}
                    <ChannelTable
                        value={draft}
                        channels={channels}
                        roles={data.roles || []}
                        versions={(data.gameVersions || []).map((v) => ({ id: v.id, label: v.label }))}
                        server={data.activeGuildId ? (data.bot?.guildName || data.activeGuildId) : ""}
                        canEditSignup={data.canManageAccess}
                        onChange={(fields) => patch(fields)}
                        onOpenTwitch={() => setSection("auftritt")}
                    />
                </>
            );

            // #1169: how the bot speaks and looks on this server, and its stream announcements
            case "auftritt": return (
                <>
                    {head(activeSection)}
                    <BotLanguageCard
                        value={draft.botLanguage}
                        own={draft.botLanguageOwn}
                        defaultValue={draft.botLanguageDefault}
                        server={data.activeGuildId ? (data.bot?.guildName || data.activeGuildId) : ""}
                        onChange={(next) => patch(next)}
                    />
                    <DiscordVisualsCard
                        value={draft.discordVisuals}
                        own={draft.discordVisualsOwn}
                        defaultValue={draft.discordVisualsDefault}
                        server={data.activeGuildId ? (data.bot?.guildName || data.activeGuildId) : ""}
                        onChange={(next) => patch(next)}
                    />
                    <h2 className="skt-h2 skt-h2-gap">{t("settings.appearance.twitch")}</h2>
                    <SettingsTwitch
                        key={data.activeGuildId}
                        guildId={data.activeGuildId || ""}
                        channels={channels}
                        roles={data.roles || []}
                        onRequestsChange={(count) => setData((cur) => (cur && cur.twitchRequestsOpen !== count ? { ...cur, twitchRequestsOpen: count } : cur))}
                    />
                </>
            );

            // #923/#922/#1169: the server's own links and realm, its WCL guild per version and its top items
            case "version": return (
                <>
                    {head(activeSection, undefined, sectionLabel(activeSection), t("settings.serverVersionLinks.sub"))}
                    <ServerVersionLinksSection
                        key={data.activeGuildId}
                        versions={data.gameVersions || []}
                        mainVersion={draft.mainVersion}
                        standard={data.config.versionSettings || {}}
                        saved={data.config.serverSettings?.[data.activeGuildId]?.versionOverrides}
                        serverName={(data.bot && data.bot.guildName) || data.activeGuildId}
                        guildId={data.activeGuildId}
                        onSaved={(config) => setData({ ...data, config })}
                    />
                    {data.activeGuildId && (
                        <WclGuildsSection
                            value={data.config.serverSettings?.[data.activeGuildId]?.wclGuilds || NO_WCL_GUILDS}
                            activeGuildId={data.activeGuildId}
                            versions={(data.gameVersions || []).map((v) => ({ id: v.id, label: v.label, wclHost: v.wclHost }))}
                            channels={channels}
                            onSaved={(wclGuilds) => setData((cur) => {
                                if (!cur || !cur.activeGuildId) return cur;
                                const all = cur.config.serverSettings || {};
                                return { ...cur, config: { ...cur.config, serverSettings: { ...all, [cur.activeGuildId]: { ...(all[cur.activeGuildId] || {}), wclGuilds } } } };
                            })}
                        />
                    )}
                    <TopItemsSection key={`top-${data.activeGuildId}`} guildId={data.activeGuildId || ""} />
                </>
            );

            // #1169: where raids and sheets come from - Raid-Helper on this server, the raidsheets
            case "quellen": return (
                <>
                    {head(activeSection, undefined, t("settings.page.raidsheetsTip"), t("settings.page.raidsheetsSub"))}
                    {data.canManageAccess && (
                        <RaidhelperServerSection
                            value={data.raidhelper || null}
                            activeGuildId={data.activeGuildId}
                            onSaved={(raidhelper) => setData({ ...data, raidhelper, raidhelperActive: raidhelper.active })}
                        />
                    )}
                    <RaidsheetsSection sheets={data.raidsheets} onChanged={(msg) => { toast(msg); load(); }} />
                </>
            );

            case "vollAdmins": return (
                <FullAdminRoles
                    roles={data.adminRoles || []}
                    roleOrigins={data.roleOrigins || {}}
                    value={draft.adminRoleIds}
                    onChange={(adminRoleIds) => patch({ adminRoleIds })}
                    icon={activeSection.icon}
                    title={sectionLabel(activeSection)}
                    crumb={activeCrumb}
                />
            );

            case "addons": return (
                <>
                    {head(activeSection, undefined, sectionLabel(activeSection), t("addon.settings.sectionSub"))}
                    <AddonsSection data={data} onConfig={(config) => setData({ ...data, config })} />
                </>
            );

            default: return null;
        }
    };

    // #1169: the sections as a grouped text list left of the page - the server's
    // own (Zugang, Kategorien), its Discord side, its game side - with the badges
    // of what is open there, counted from the draft so they follow an unsaved
    // edit. Under a rule the link to the other page. A pick keeps the page
    // mounted, so the draft and the save bar survive it.
    const navCounts = settingsNavCounts({ data, tokens, canManageAccess: data.canManageAccess, activeCategories: draft.categoryIds.length });
    // The server group is named after the server its values belong to (#918).
    const serverName = (data.bot && data.bot.guildName) || "";
    const navGroups = groupedSections(sections).map((g) => ({
        group: groupLabel(g.group, serverName),
        items: g.items.map((s) => ({ id: s.id, label: sectionLabel(s), badge: sectionBadge(s.id, navCounts) })),
    }));
    const cross = scope === "all"
        ? { href: SCOPE_PATH.server, label: t("settings.page.toServer"), back: true }
        : data.canManageAccess ? { href: SCOPE_PATH.all, label: t("settings.page.toAll") } : null;
    const pageTitle = t(scope === "all" ? "shell.menu.settingsAll" : "shell.menu.settings");

    const inForm = savesWithForm(active);
    const nav = <SettingsNav groups={navGroups} active={active} onSelect={setSection} ariaLabel={t("settings.page.navAria")} cross={cross} />;

    return (
        <SettingsLayout nav={nav}>
            <div className="page-head settings-head">
                <IconTile icon="settings" tone="settings" size="lg" />
                <div className="ph-text">
                    {/* #957: the server page names the server its values belong to */}
                    <div className="kicker">
                        {scope === "all" ? t("settings.page.kickerAll", { count: data.servers?.events.length || 0 })
                            : serverName ? t("settings.page.kickerServer", { name: serverName }) : t("settings.page.kickerNoServer")}
                    </div>
                    <h1>
                        {pageTitle}
                        <InfoTip head={pageTitle} sub={t(scope === "all" ? "settings.page.infoSubAll" : "settings.page.infoSub")} />
                    </h1>
                </div>
            </div>

            <div className={`settings-panel${inForm ? " in-form" : ""}`} data-section={active}>
                {panel()}
                {changes.length > 0 && (
                    <div className="savebar" role="status" aria-live="polite">
                        <IconTile icon={activeSection.icon} tone="settings" />
                        <b>{t("settings.page.unsaved", { count: changes.length })}</b>
                        <span className="savebar-list" data-tip={t("settings.page.unsavedTip")} data-tip-sub={changes.join("\n")}>
                            {changes.slice(0, 2).join(", ")}{changes.length > 2 ? ` +${changes.length - 2}` : ""}
                        </span>
                        <span className="grow" />
                        <Button variant="no" icon={<XIcon />} onClick={() => setDraft(toDraft(data.config, data.activeGuildId))} disabled={saving}>{t("common.discard")}</Button>
                        <Button variant="go" icon={<SaveIcon />} onClick={submit} disabled={saving}>{saving ? t("settings.saving") : t("common.save")}</Button>
                    </div>
                )}
                {deactivating && (
                    <CategoryDeactivateDialog next={draft.categoryIds} guildId={data.activeGuildId || ""} names={categoryNames} onCancel={() => setDeactivating(false)} onConfirm={() => void save()} />
                )}
            </div>
        </SettingsLayout>
    );
}
