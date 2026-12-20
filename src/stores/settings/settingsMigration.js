// One-off upgrades of old settings files (#420), run once at start by bot.js.
//
// These used to run inside every getConfig() / listRaidTemplates() - hundreds
// of times per minute, for files that were upgraded long ago. Now the start
// writes the new shape down once, and the read path only knows the current one.
//
//   - raid-templates.json: a pre-#266 entry (a bare Raid-Helper `{ id, name }`)
//     becomes a template without size (raidTemplateStore.migrateLegacyTemplates).
//   - role-messages.json (#895), then config.json, discordServers + roleSync
//     (#897) - in this order, see the last two entries below.
//   - config.json, discordServers.links (#1078): sharing Vermerke became a switch per
//     link, off by default. The links of before the switch shared, so they get it on,
//     once; the mark in migrations.json keeps a switch turned off later off.
//   - config.json, discordServers.servers (#1073): only on a server a full admin marked
//     as trusted do roles count for data every server shares. The servers listed at the
//     takeover get the mark, once; a server entered later starts without it.
//   - config.json, rights (#925): the global role/base/account/orga/bot-command
//     rights are copied onto every server block, then dropped from the top level.
//   - config.json, raidDefaults.templateId: the old global default (a Raid-Helper
//     template id) is handed to every raid category as `categoryRaidTemplate`.
//
//   - events.json + raid-templates.json (#516): the full-raid rule from before
//     #516 (`overflow` "bench"/"off") becomes "none" (no limit, the setup picks
//     the 25) and `lockAtLimit` goes off on the same record. The new modes carry
//     new names ("waitlist"/"refuse"), so a later deliberate choice is never
//     switched back. Signups the old rule already put on the bench stay there.
//
//   - raidplans.json (#524): the copies of a template's Standard in every boss of
//     an event plan become the event's Standard again
//     (raidplanStore.migrateEventDefaults); the file is backed up first, every
//     plan is marked `defaultsMigrated`.
//
//   - raidplan-catalog.json, raidplan-templates.json, raidplan-profiles.json
//     (#544): the raid plan knows game versions. An own catalog entry or an
//     override without `versions` becomes `versions: ["tbc"]`; a raid plan
//     template or a tactic profile without `versionId` gets its instances' /
//     boss's version (TBC for all of them so far). Existing plans are not
//     touched (their event carries the version).
//
//   - raidplan-templates.json, raidplan-profiles.json (#945): the library is per
//     server. Every global template / profile is copied onto every listed server
//     (backup <file>.pre-945 first); the globals go after the copies are read back.
//
//   - raid-templates.json, config.json, event-series.json (#1076): the raid templates
//     are per server, the same way (backup raid-templates.json.pre-1076 first). A
//     category default or a series on a further server then names that server's copy.
//
//   - config.json, versionSettings (#542): the single values of before (the
//     Battle.net realm block in `blizzard`, the armory/WCL templates of the env,
//     Wowhead "tbc", softres "tbc") become `versionSettings.tbc`; Forever and
//     Classic start empty. `blizzard` keeps only the credentials.
//
//   - raider-profiles.json, spec-history.json (#543): characters know their game
//     version. Every profile character and every imported spec without
//     `versionId` becomes a TBC one — that is what they were. Character keys
//     do not move (a TBC key is the bare name).
//
//   - config.json, versionDefaultsApplied (#553): the standard values of every
//     version (config/gameVersions settingsDefaults) fill its *empty* fields
//     once; the version is then listed, so a field cleared later stays empty.
//
//   - recruitment.json, recruitment-posts.json (#553): applications know their
//     game version. A recruitment template or a tracked post without
//     `versionId` becomes a TBC one — every application so far was TBC.
//
//   - kader.json (Kaderplaner-Ablauf): a planner of #566 (rosters with size,
//     role targets, members and bench) becomes Kader with player states: every
//     roster a Kader (same id and name), its members "roster" with a decision
//     from their character, its bench "bench", its setup variants example
//     setups (services/kader/kaderMigration.js). The characters come from the
//     planner's own data, else from the Forever characters of the profile.
//
//   - kader.json (stale decisions): a decision used to stay when a player left
//     the roster, and the composition counted it before the first wish. Every
//     planner without the mark `decisionsCleared` loses its decisions outside
//     the roster once and gets the mark, so a later "Planspiel übernehmen"
//     is never undone (kaderMigration.clearStaleDecisions).
//
//   - config.json, categoryPlanning (Raidplan ODER Sheet): every raid category
//     (config.categoryIds) without a stored mode gets the one it really used,
//     written down so the settings card shows it: "sheet" with a fixed sheet
//     (categorySheets), else whichever its raids used last — a filled sheet
//     copy (event-sheets.json, filledAt) or a raid plan with boards
//     (raidplans.json, updatedAt) — else "raidplan". A mode somebody picked is
//     never touched.
//
//   - rosters.json (#653): every raid category with expected raider roles
//     (config.categoryRoles) or character assignments (raider-characters.json)
//     gets a roster (source "migration"): its roles, its assigned raiders as
//     "core" members with that character. Once per category - an existing
//     roster is never touched, a deleted one never comes back
//     (rosterStore.migrateCategories, services/roster/rosterMigration.js).
//
//   - council-profiles.json (#676): the loot council weighs by profiles. The
//     server weighting (council-weights.json `global`) becomes the default
//     profile "Standard"; every category with its own weighting or a stored
//     view (council-views.json) becomes a profile named after the category,
//     assigned to the category's roster (`lootProfileId`) or, without one,
//     kept as the category's profile. Runs after the rosters, once
//     (councilProfilesStore.migrateLegacy, `migrated`); the old files stay
//     untouched on disk.
//
//   - raid-events.json, rosters.json (#737): every raid has a stored version.
//     A Raid-Helper snapshot without `versionId` gets the version its category
//     plays today (config.categoryVersion, else the main version — in practice
//     TBC), a roster without one the same for its category. From then on a
//     switch of the main or category version moves no stored raid, loot, log
//     or roster; the scan stamps new snapshots itself (raidEventScan.js). Has
//     to run before the main version is switched for the first time - it is
//     part of the first deploy of epic #736. One line per file and version.
//
//   - config.json, categoryVersion (#738): every active category gets the
//     version it plays today written down (the main version unless it already
//     had its own). From then on the main version is only the default for
//     something new; a category changes its version only by a deliberate
//     switch in Einstellungen → Spielversion, which starts a new section
//     (config.categoryEras, services/categories/categoryEras.js). Runs after the
//     stored versions of #737, which read the same map.
//
//   - role-messages.json (#895): a role message saved before #895 names its
//     server only by its side ("event"/"talk"). Its server of today - the old
//     talk server resp. the first server of the list - is written down as
//     `guildId` once. Runs first, while the raw config.json still names the
//     talk server; a new order of the servers later moves nothing.
//
//   - config.json, discordServers + roleSync (#897): the talk server is an
//     ordinary server. A block still carrying `talkGuildId` (or the older
//     `eventGuilds` / `eventGuildId` / `talkOverviewChannelId` /
//     `talkPingChannelId`) or role-sync entries of before #896 is written down
//     once in the federation shape: the talk server in `servers`, the links,
//     every event/talk pair as a pair between two servers - and `talkGuildId`
//     is gone. Without it a later saveConfig() (which writes the normalised
//     config) would lose the talk server's pairs. Runs after the role messages.
//
//   - logs.json (#917): every log knows its server. `guildId` follows the rule
//     linked raid -> channel of the post -> first server
//     (services/discord/servers/serverOf.js); `guildFrom` names the rule, `postGuildId`
//     keeps the server of the post (before #917 `guildId` was exactly that for
//     every log with a channel). Runs on every start after the federation step,
//     so a log linked or unlinked since is set right again; the server list
//     itself is only read, never written.
//
//   - config.json, serverSettings[guildId].raidhelper (#927): Raid-Helper is set
//     per server. The server it ran for (the one whose id is the old
//     `raidhelperServerId` / RAIDHELPER_SERVER_ID, else the first server) gets
//     `enabled` from the old switch (`raidhelperRetirement.disabled`) and the
//     marker `envKey`, so it keeps using RAIDHELPER_API_KEY from .env - the key
//     itself is never copied into config.json. Every other server starts off.
//     Once any server has a block, nothing more happens here. The synced list
//     (raidhelper-events.json) and the budget (raidhelper-budget.json) of
//     before #927 go to that server (moveLegacy, idempotent on every start).
//
//   - config.json, topItems (#952): the top items are per server and game
//     version (serverSettings[guildId].topItems.<version>). The global list of
//     before (all TBC items) goes to every server whose categories play TBC
//     (config.categoryVersion over the category-name snapshot), else to the
//     first server; a server that already has a TBC list keeps it. The old list
//     stays as `topItemsLegacy` for one release, `topItems` is gone, so the
//     second start finds nothing to do.
//
//   - config.json, topItems.forever (once, mark "foreverTopItems"): every
//     server with a category explicitly set to WoW Forever (categoryVersion,
//     never the main version) and an empty Forever list gets the researched BiS
//     weapons and trinkets (config/data/forever/foreverTopItems.json). No such
//     server yet: no mark, a later start looks again. Deleting migrations.json
//     seeds an emptied list again.
//
// migrateSettings() is idempotent: it writes only when something changed, so
// the second start finds nothing to do and writes nothing.
const path = require("path");
const { isSnowflake } = require("../../utils/ids");
const {
    CONFIG_DEFAULTS, normalizeCategoryVersion, normalizeDiscordServers, normalizeRoleSync, roleSyncContext, MAX_SERVERS: MAX_EVENT_GUILDS,
    normalizeConfig, serverSettingGuildIds, normalizeTopItems,
} = require("./configSchema");
const { versionSettingsOf, versionsWithDefaults, fillDefaults } = require("./versionSettingsSchema");
const { LEGACY_VERSION } = require("../../config/gameVersions");
const { mainVersionFor } = require("../../services/versions/mainVersion");
const configStore = require("./configStore");
const raidTemplateStore = require("../events/raidTemplateStore");
const eventSeriesStore = require("../events/eventSeriesStore");
const eventStore = require("../events/eventStore");
const raidplanStore = require("../raidplan/raidplanStore");
const eventSheetStore = require("../events/eventSheetStore");
const raidEventStore = require("../events/raidEventStore");
const raidhelperEventsStore = require("../events/raidhelperEventsStore");
const raidhelperBudgetStore = require("../events/raidhelperBudgetStore");
const raidplanCatalogStore = require("../raidplan/raidplanCatalogStore");
const raidplanTemplateStore = require("../raidplan/raidplanTemplateStore");
const raidplanProfileStore = require("../raidplan/raidplanProfileStore");
const raiderProfileStore = require("../roster/raiderProfileStore");
const specHistoryStore = require("../roster/specHistoryStore");
const recruitmentStore = require("../roster/recruitmentStore");
const kaderStore = require("../roster/kaderStore");
const { charOfAssignments } = require("../../services/kader/kaderMigration");
const rosterStore = require("../roster/rosterStore");
const raiderCharactersStore = require("../roster/raiderCharactersStore");
const { readJsonFile } = require("../jsonStore");
const { settingsPath } = require("../../config/paths");
const { categoriesToMigrate, migrationLine } = require("../../services/roster/rosterMigration");
const councilProfilesStore = require("../loot/councilProfilesStore");
const councilWeightsStore = require("../loot/councilWeightsStore");
const councilStore = require("../loot/councilStore");
const roleMessageStore = require("../discord/roleMessageStore");
const logStore = require("../loot/logStore");
const reportStore = require("../loot/reportStore");
const migrationMarkStore = require("./migrationMarkStore");
const { firstServerId, guildOfEvent, logGuild, categoryGuildIndex } = require("../../services/discord/servers/serverOf");

/**
 * The event-server list an old single-server block stands for: its
 * `eventGuildId` with the talk server's overview channel as the target, so the
 * overview keeps posting where it did. No event server configured -> [].
 */
function legacyEventGuilds(raw) {
    const src = raw && typeof raw === "object" ? raw : {};
    const guildId = String(src.eventGuildId || "").trim();
    if (!isSnowflake(guildId)) return [];
    return [{
        guildId,
        label: "",
        overviewGuildId: String(src.talkGuildId || "").trim(),
        overviewChannelId: String(src.talkOverviewChannelId || "").trim(),
    }];
}

// Fields of a stored discordServers block from before the federation (#890-#897).
const LEGACY_SERVER_KEYS = ["talkGuildId", "eventGuilds", "eventGuildId", "talkOverviewChannelId", "talkPingChannelId"];

/** A role-sync entry of before #896 (event/talk role ids or an event/talk direction). */
function isLegacyRoleSyncEntry(entry) {
    if (!entry || typeof entry !== "object") return false;
    const oldIds = entry.fromRoleId === undefined && entry.toRoleId === undefined
        && (entry.eventRoleId !== undefined || entry.talkRoleId !== undefined);
    return oldIds || entry.direction === "toTalk" || entry.direction === "toEvent";
}

/**
 * The stored servers block in the federation shape plus the old talk server
 * it named (`talkGuildId`, "" when none) - read from the raw file, because
 * getConfig() no longer hands the talk server out (#897). An old single-server
 * block (`eventGuildId`, no list) becomes its list first.
 */
function storedFederation(stored) {
    const src = stored.discordServers && typeof stored.discordServers === "object" && !Array.isArray(stored.discordServers)
        ? stored.discordServers : {};
    const listed = Array.isArray(src.servers) || Array.isArray(src.eventGuilds);
    const input = listed ? src : { ...src, eventGuilds: legacyEventGuilds(src) };
    const fallbackGuildId = String(stored.guildId || "").trim() || CONFIG_DEFAULTS.guildId;
    const talk = String(src.talkGuildId || "").trim();
    return {
        src,
        block: normalizeDiscordServers(input, { fallbackGuildId }),
        talkGuildId: isSnowflake(talk) ? talk : "",
        fallbackGuildId,
    };
}

/**
 * config.json, discordServers + roleSync (#897): the talk server is an ordinary
 * server. A store still carrying `talkGuildId` (or another field of before the
 * federation) or role-sync entries of before #896 gets the federation shape
 * written down once: the talk server in `servers` (at the end, when there is
 * room), its links, and every old event/talk pair as a pair between two
 * servers. `talkGuildId` is gone afterwards. Must run after
 * migrateRoleMessageGuilds(), which still needs the talk server.
 *
 * With the full ten servers there is no room for a separate talk server: the
 * role pairs to it are lost (a warning line names how many, also on warn).
 * Links onto it stay - a link target need not be in the list; a link from it goes.
 * @returns {string[]}
 */
function migrateDiscordFederation() {
    const stored = configStore.readStored();
    const { src, block, talkGuildId } = storedFederation(stored);
    const rawSync = Array.isArray(stored.roleSync) ? stored.roleSync : [];
    const oldBlock = stored.discordServers !== undefined
        && (!Array.isArray(src.servers) || LEGACY_SERVER_KEYS.some((key) => src[key] !== undefined));
    const oldSync = rawSync.some(isLegacyRoleSyncEntry);
    if (!oldBlock && !oldSync) return [];
    const serverIds = block.servers.map((s) => s.guildId);
    const roleSync = normalizeRoleSync(rawSync, { serverIds, talkGuildId });
    configStore.writeStored({ ...stored, discordServers: block, roleSync });
    const out = [`config.json: Discord-Server ohne Talk-Server-Feld gespeichert (#897) - ${block.servers.length} Server, ${block.links.length} Verknüpfung(en), ${roleSync.length} Rollen-Paar(e)`];
    if (talkGuildId && !serverIds.includes(talkGuildId)) {
        const kept = normalizeRoleSync(rawSync, roleSyncContext(block, talkGuildId)).length;
        out.push(`config.json: WARNUNG - der bisherige Talk-Server ${talkGuildId} passt nicht mehr in die Serverliste (höchstens ${MAX_EVENT_GUILDS}); ${kept - roleSync.length} Rollen-Paar(e) zu ihm entfallen; Verknüpfungen auf ihn bleiben, nur solche von ihm aus entfallen (#897)`);
    }
    return out;
}

/** The rights that live per server since #925 (serverAccess.ACCESS_KEYS; listed here, that module would close a require cycle). */
const SERVER_ACCESS_KEYS = ["rolePermissions", "baseAccess", "userPermissions", "orgaRoleIds", "botCommandAccess"];

/** The rights bound to roles or accounts: those of before belong to the home guild (#925). */
const HOME_ACCESS_KEYS = ["rolePermissions", "userPermissions", "orgaRoleIds", "botCommandAccess"];

/**
 * config.json, rights per server (#925): the rights of before - role grants,
 * base access, account grants, orga roles, bot command rules - were global.
 * Base access ("everyone signed in") is copied onto every server (server list,
 * link targets, home guild). Role grants, account grants, orga roles and bot
 * command rules go to the home guild (config.guildId as read: the first listed
 * server, GUILD_ID only while there is no list) only: their
 * roles are the home guild's - a role of server A matches nobody on server B -
 * and an account grant was given for the home guild's orga. A second server so
 * starts with base access only and is set up on its own page; the home guild
 * keeps everything. Without a server list (the home guild of
 * .env alone) every key is copied onto
 * every server as before (roles of other servers then leave once the bot is
 * online, foreignRoleCleanup.js).
 * A server that already holds a key keeps its value. The global fields are
 * dropped only after the copies are written and read back: a start that dies in
 * between finds the copies and only drops then. Nothing global left = nothing
 * to do (idempotent, writes only on a change).
 * Must run after migrateDiscordFederation(), which settles the server list.
 * @returns {string[]}
 */
function migrateServerPermissions() {
    const stored = configStore.readStored();
    const present = SERVER_ACCESS_KEYS.filter((key) => stored[key] !== undefined);
    if (!present.length) return [];
    const cfg = normalizeConfig(stored);
    const guildIds = [...serverSettingGuildIds(cfg.discordServers, cfg.guildId)];
    if (!guildIds.length) {
        return ["config.json: WARNUNG - Rechte (#925) nicht je Server übernommen: kein Discord-Server eingetragen; die bisherigen Rechte bleiben gespeichert, bis ein Server eingetragen ist"];
    }
    const isMap = (value) => value && typeof value === "object" && !Array.isArray(value);
    const home = String(cfg.guildId || "").trim();
    // only a home guild that is one of the configured servers takes the role-bound rights
    const listed = (cfg.discordServers && Array.isArray(cfg.discordServers.servers) ? cfg.discordServers.servers : [])
        .map((s) => String((s && s.guildId) || ""));
    const homeOnly = Boolean(home) && listed.includes(home) && guildIds.includes(home);
    // the servers a key goes to: base access every server, the rest the home guild only
    const targetsOf = (key) => (homeOnly && HOME_ACCESS_KEYS.includes(key) ? [home] : guildIds);
    const blocks = isMap(stored.serverSettings) ? { ...stored.serverSettings } : {};
    let copied = 0;
    for (const gid of guildIds) {
        const block = isMap(blocks[gid]) ? { ...blocks[gid] } : {};
        for (const key of present) {
            if (!targetsOf(key).includes(gid) || block[key] !== undefined) continue;
            block[key] = structuredClone(stored[key]);
            copied += 1;
        }
        blocks[gid] = block;
    }
    if (copied) configStore.writeStored({ ...stored, serverSettings: blocks });
    // drop the global fields only once every server holds its copy on disk
    const written = configStore.readStored();
    const writtenBlocks = isMap(written.serverSettings) ? written.serverSettings : {};
    const complete = present.every((key) => targetsOf(key).every((gid) => isMap(writtenBlocks[gid]) && writtenBlocks[gid][key] !== undefined));
    if (!complete) {
        return ["config.json: WARNUNG - Rechte (#925) je Server nicht vollständig gespeichert; die bisherigen Rechte bleiben, der nächste Start versucht es erneut"];
    }
    const next = { ...written };
    for (const key of present) delete next[key];
    configStore.writeStored(next);
    const where = homeOnly
        ? "Rollen- und Einzelrechte auf den Hauptserver " + home + ", Basiszugang auf " + guildIds.length + " Server"
        : "auf " + guildIds.length + " Server";
    return ["config.json: Rechte je Server (#925) - " + present.join(", ") + " übernommen (" + where + "), globale Felder entfernt (Voll-Admin-Rollen bleiben global)"];
}

/**
 * The per-category default template for a config from before #266 (it has no
 * `categoryRaidTemplate` yet): the template that links the old global
 * raidDefaults.templateId, for every raid category. null = nothing to upgrade,
 * also when no template links that Raid-Helper id.
 */
function migrateCategoryRaidTemplate(stored, templates) {
    if (stored.categoryRaidTemplate !== undefined) return null;
    const legacy = String((stored.raidDefaults || {}).templateId || "").trim();
    if (!legacy) return null;
    const template = templates.find((t) => t.raidhelperTemplateId === legacy);
    if (!template) return null;
    const categories = Array.isArray(stored.categoryIds) ? stored.categoryIds : CONFIG_DEFAULTS.categoryIds;
    return Object.fromEntries(categories.map((id) => [String(id), template.id]));
}

const LEGACY_BLIZZARD_KEYS = ["region", "realmSlug", "namespace"];

/**
 * The per-version settings for a config from before #542 (it has no
 * `versionSettings` yet): the old values as the TBC block, the others empty,
 * and the Battle.net block without its realm fields. null = nothing to upgrade.
 */
function migrateVersionSettings(stored) {
    // A fresh install (no file) reads the defaults; writing one would make it
    // look like an old install to signupSourcesOf().
    if (!Object.keys(stored).length) return null;
    if (stored.versionSettings && typeof stored.versionSettings === "object") return null;
    const blizzard = { ...(stored.blizzard && typeof stored.blizzard === "object" ? stored.blizzard : {}) };
    for (const key of LEGACY_BLIZZARD_KEYS) delete blizzard[key];
    // versionSettingsOf already hands the other versions their standard values (#553).
    return { versionSettings: versionSettingsOf(stored), blizzard, versionDefaultsApplied: versionsWithDefaults() };
}

/**
 * The standard values per version (#553) for a config that has not had them:
 * every version with defaults that `versionDefaultsApplied` does not list gets
 * its *empty* fields filled (a value someone entered is never touched) and is
 * added to the list — so the next start finds nothing to do, and a field
 * cleared on purpose afterwards stays empty. A version whose defaults appear
 * only later (Forever) is filled on the first start that knows them.
 * null = nothing to upgrade (also a fresh install, which reads the defaults).
 * @returns {null | { versionSettings: object, versionDefaultsApplied: string[], filled: Record<string, string[]> }}
 */
function migrateVersionDefaults(stored) {
    if (!Object.keys(stored).length) return null;
    if (!stored.versionSettings || typeof stored.versionSettings !== "object" || Array.isArray(stored.versionSettings)) return null;
    const applied = Array.isArray(stored.versionDefaultsApplied) ? stored.versionDefaultsApplied.map(String) : [];
    const todo = versionsWithDefaults().filter((id) => !applied.includes(id));
    if (!todo.length) return null;
    const versionSettings = { ...stored.versionSettings };
    const filled = {};
    for (const id of todo) {
        const result = fillDefaults(versionSettings[id], id);
        versionSettings[id] = result.block;
        filled[id] = result.filled;
    }
    return { versionSettings, versionDefaultsApplied: [...applied, ...todo], filled };
}

/**
 * Upgrade config.json. Returns what changed (empty = nothing written).
 * Runs after the templates, so a legacy default finds its migrated template.
 */
function migrateConfig() {
    const stored = configStore.readStored();
    const next = { ...stored };
    const changes = [];
    const categoryRaidTemplate = migrateCategoryRaidTemplate(stored, raidTemplateStore.allRaidTemplates());
    if (categoryRaidTemplate) {
        next.categoryRaidTemplate = categoryRaidTemplate;
        changes.push("config.json: raidDefaults.templateId -> categoryRaidTemplate");
    }
    const versions = migrateVersionSettings(stored);
    if (versions) {
        Object.assign(next, versions);
        const tbc = versions.versionSettings[LEGACY_VERSION] || {};
        changes.push(`config.json: Einstellungen je Spielversion (#542) - bisherige Werte als ${LEGACY_VERSION} (Realm ${tbc.blizzardRealmSlug || "-"}, Namespace ${tbc.blizzardNamespace || "-"}, Wowhead ${tbc.wowheadPath || "-"}), andere Versionen mit Standardwerten`);
    }
    const defaults = migrateVersionDefaults(next);
    if (defaults) {
        next.versionSettings = defaults.versionSettings;
        next.versionDefaultsApplied = defaults.versionDefaultsApplied;
        const list = Object.entries(defaults.filled).map(([id, fields]) => `${id}: ${fields.length ? fields.join(", ") : "nichts leer"}`).join("; ");
        changes.push(`config.json: Standardwerte je Spielversion (#553) - nur leere Felder gefüllt (${list})`);
    }
    if (changes.length) configStore.writeStored(next);
    return changes;
}

/** The log line of the raid plan switch (#524): plans checked / switched, Standard rows made from how many copies, deviations, backup. */
function raidplanDefaultsLine(r) {
    const backup = r.backup ? `, Sicherung ${path.basename(r.backup)}` : "";
    return `raidplans.json: Standard-Abschnitt (#524) - ${r.plans} Plan/Pläne geprüft, ${r.migrated} umgestellt, ${r.rows} Standard-Zeile(n) aus ${r.copies} Kopie(n), ${r.deviations} Abweichung(en), ${r.kept} Abschnitt(e) unverändert behalten${backup}`;
}

/** The raid plan's game versions (#544): catalog entries, templates and tactic profiles without one become TBC ones. One line per file that changed. */
function migrateRaidplanVersions() {
    const out = [];
    const entries = raidplanCatalogStore.migrateVersions("tbc");
    if (entries) out.push(`raidplan-catalog.json: ${entries} Eintrag/Einträge ohne Spielversion auf versions ["tbc"] gesetzt (#544)`);
    const templates = raidplanTemplateStore.migrateVersions();
    if (templates) out.push(`raidplan-templates.json: ${templates} Vorlage(n) ohne Spielversion mit versionId versehen (#544)`);
    const profiles = raidplanProfileStore.migrateVersions();
    if (profiles) out.push(`raidplan-profiles.json: ${profiles} Taktik-Profil(e) ohne Spielversion mit versionId versehen (#544)`);
    return out;
}

/**
 * The raid plan library per server (#945): the old global templates and tactic profiles are copied onto every listed
 * server (discordServers.servers, the home guild without a list), then the global entries go. Runs after
 * migrateRaidplanVersions (the copies carry the game version) and after the federation step (settles the server list).
 */
function migrateRaidplanServers() {
    const servers = listedServers();
    return [...raidplanTemplateStore.migrateToServers(servers), ...raidplanProfileStore.migrateToServers(servers)];
}

/** The servers a per-server copy goes onto: discordServers.servers, the home guild without a list. */
function listedServers() {
    const cfg = normalizeConfig(configStore.readStored());
    const listed = (cfg.discordServers && Array.isArray(cfg.discordServers.servers) ? cfg.discordServers.servers : [])
        .map((s) => String((s && s.guildId) || "")).filter(isSnowflake);
    const home = String(cfg.guildId || "").trim();
    return listed.length ? listed : (isSnowflake(home) ? [home] : []);
}

/**
 * Whether a stored `guildId` can be the server of a category. Snowflakes grow with time, and a
 * category cannot be older than its server: an older one has a guessed `guildId` (an event or
 * roster may have got its server from the active session, not from the category).
 * @param {string} categoryId
 * @param {string} guildId
 * @returns {boolean}
 */
function categoryFitsServer(categoryId, guildId) {
    const category = String(categoryId || "");
    const guild = String(guildId || "");
    return isSnowflake(category) && isSnowflake(guild) && BigInt(category) >= BigInt(guild);
}

/**
 * The proven server of each category: the stored name snapshot first, as Discord itself named the
 * category there. Only then a stored event, raid event or roster of the category, whose `guildId`
 * can be a guess: it counts when the category is not older than that server, and a record that
 * does not fit leaves the category open for the next. A category nothing proves is missing from
 * the answer. The records are only read when the snapshot left one open.
 * @param {string[]} categoryIds
 * @returns {Map<string, string>} categoryId -> guildId
 */
function provenCategoryServers(categoryIds) {
    const open = new Set(categoryIds.map(String));
    const proven = new Map();
    const take = (categoryId, guildId) => {
        const id = String(categoryId || "");
        const guild = String(guildId || "");
        if (open.has(id) && isSnowflake(guild)) {
            proven.set(id, guild);
            open.delete(id);
        }
    };
    const fromRecord = (record) => {
        if (categoryFitsServer(record.categoryId, record.guildId)) take(record.categoryId, record.guildId);
    };
    for (const [id, guild] of categoryGuildIndex(categoryNameSnapshot())) take(id, guild);
    if (!open.size) return proven;
    eventStore.listEvents("", { siblings: true }).forEach(fromRecord);
    raidEventStore.listRaidEvents("").forEach(fromRecord);
    rosterStore.listRosters("").forEach(fromRecord);
    return proven;
}

/**
 * After the templates went per server: a category default and a series on a further server still
 * name the first server's original, so they move to that server's copy (the settings dropdown and
 * the delete protection compare exact ids). The first server keeps its ids. Without a proven server
 * an entry stays as it is and still finds the right copy when read (getRaidTemplate via originId).
 * @returns {{ changes: string[], unproven: string[] }}
 */
function repointTemplateReferences() {
    const stored = configStore.readStored();
    const defaults = stored.categoryRaidTemplate && typeof stored.categoryRaidTemplate === "object" && !Array.isArray(stored.categoryRaidTemplate)
        ? stored.categoryRaidTemplate : {};
    const series = Object.values(eventSeriesStore.listSeries()).filter((s) => s && s.raidTemplateId);
    const proven = provenCategoryServers([...Object.keys(defaults), ...series.map((s) => s.categoryId)]);
    const copyOn = (server, id) => {
        const own = server ? raidTemplateStore.getRaidTemplate(server, id) : null;
        return own && own.id !== String(id) ? own.id : "";
    };
    const unproven = new Set();
    const nextDefaults = { ...defaults };
    let movedDefaults = 0;
    for (const [categoryId, id] of Object.entries(defaults)) {
        if (!proven.has(categoryId)) {
            if (id) unproven.add(categoryId);
            continue;
        }
        const copy = copyOn(proven.get(categoryId), id);
        if (copy) {
            nextDefaults[categoryId] = copy;
            movedDefaults += 1;
        }
    }
    if (movedDefaults) configStore.writeStored({ ...stored, categoryRaidTemplate: nextDefaults });
    let movedSeries = 0;
    for (const s of series) {
        // a series' own guildId is a record like the others: the snapshot first, a guess does not count
        const server = proven.get(String(s.categoryId)) || (categoryFitsServer(s.categoryId, s.guildId) ? String(s.guildId) : "");
        if (!server) {
            unproven.add(String(s.categoryId));
            continue;
        }
        const copy = copyOn(server, s.raidTemplateId);
        if (copy) {
            eventSeriesStore.saveSeries({ ...s, raidTemplateId: copy });
            movedSeries += 1;
        }
    }
    const changes = [];
    if (movedDefaults) changes.push(`config.json: ${movedDefaults} Standard-Vorlage(n) je Kategorie auf die Kopie ihres Servers gesetzt (#1076)`);
    if (movedSeries) changes.push(`event-series.json: ${movedSeries} Serie(n) auf die Vorlagen-Kopie ihres Servers gesetzt (#1076)`);
    return { changes, unproven: [...unproven] };
}

const TEMPLATE_REFERENCES_MARK = "raidTemplateReferences";
const LINK_SHARE_NOTES_MARK = "linkShareNotes";

/**
 * The raid templates per server (#1076): after migrateRaidplanServers (same server list). A single
 * server gets no copy, so no reference needs to move and nothing else is read. The references move
 * once: the mark is set only after they moved, so a run that broke off between the files goes on at
 * the next start, and later starts leave them alone. While global entries are left (a warning) they
 * wait; a run that copies again (an entry restored by hand) moves them again whatever the mark says.
 */
function migrateRaidTemplateServers() {
    const lines = raidTemplateStore.migrateToServers(listedServers());
    if (lines.some((line) => line.includes(": WARNUNG "))) return lines;
    if (!lines.length && migrationMarkStore.isDone(TEMPLATE_REFERENCES_MARK)) return lines;
    if (!raidTemplateStore.allRaidTemplates().some((t) => t.originId)) return lines;
    const { changes, unproven } = repointTemplateReferences();
    migrationMarkStore.markDone(TEMPLATE_REFERENCES_MARK);
    const note = unproven.length
        ? [`config.json: ${unproven.length} Kategorie(n) ohne belegten Server behalten ihre Vorlagen-ID (#1076) - ${unproven.join(", ")}`]
        : [];
    return [...lines, ...changes, ...note];
}

/** Characters per game version (#543): profile characters and imported specs without one become TBC ones. */
function migrateCharacterVersions() {
    const out = [];
    const characters = raiderProfileStore.migrateCharacterVersions("tbc");
    if (characters) out.push(`raider-profiles.json: ${characters} Charakter(e) ohne Spielversion auf versionId "tbc" gesetzt (#543)`);
    const specs = specHistoryStore.migrateVersions("tbc");
    if (specs) out.push(`spec-history.json: ${specs} importierte Spec(s) ohne Spielversion auf versionId "tbc" gesetzt (#543)`);
    // no more mains, only the raider's order: each version's former main moves first, the flag goes
    const ordered = raiderProfileStore.migrateCharacterOrder();
    if (ordered) out.push(`raider-profiles.json: ${ordered} Profil(e) ohne Main-Markierung gespeichert – der bisherige Main steht je Spielversion vorn`);
    return out;
}

/** Applications per game version (#553): recruitment templates and tracked posts without one become TBC ones. */
function migrateRecruitmentVersions() {
    const out = [];
    const r = recruitmentStore.migrateVersions(LEGACY_VERSION);
    if (r.templates) out.push(`recruitment.json: ${r.templates} Vorlage(n) ohne Spielversion auf versionId "${LEGACY_VERSION}" gesetzt (#553)`);
    if (r.posts) out.push(`recruitment-posts.json: ${r.posts} Nachricht(en) ohne Spielversion auf versionId "${LEGACY_VERSION}" gesetzt (#553)`);
    return out;
}

/** `counts` ({ versionId: n }) as log lines `<file>: n <what> → "<versionId>" (#737)`. */
function versionStampLines(file, what, counts) {
    return Object.entries(counts || {}).map(([versionId, n]) => `${file}: ${n} ${what} → "${versionId}" (#737)`);
}

/**
 * Every raid has a stored version (#737): Raid-Helper snapshots and rosters
 * without one get the version their category plays today. One line per file
 * and version, or none.
 */
function migrateStoredVersions() {
    const config = configStore.getConfig();
    const raids = raidEventStore.migrateVersions((e) => mainVersionFor({ categoryId: e.categoryId || "", config }));
    return [
        ...versionStampLines("raid-events.json", "Raid(s)", raids),
        ...versionStampLines("rosters.json", "Roster", rosterStore.migrateVersions()),
    ];
}

/**
 * Every active category plays a fixed version (#738): an active category
 * (the stored `categoryIds`, like migrateCategoryPlanning) without one in
 * `categoryVersion` gets the version it plays today — the main version —
 * written down, so switching the main version later moves no category. A
 * fresh install (no file) or a file without categories has nothing to pin;
 * the settings page writes a version with the first save of its categories.
 * One line, or none.
 */
function migrateCategoryVersions() {
    const stored = configStore.readStored();
    if (!Object.keys(stored).length) return [];
    const config = configStore.getConfig();
    const map = normalizeCategoryVersion(stored.categoryVersion);
    const set = [];
    for (const id of (Array.isArray(stored.categoryIds) ? stored.categoryIds : []).map(String).filter(Boolean)) {
        if (map[id]) continue;
        map[id] = mainVersionFor({ categoryId: id, config });
        set.push(`${id} ${map[id]}`);
    }
    if (!set.length) return [];
    configStore.writeStored({ ...stored, categoryVersion: map });
    return [`config.json: Spielversion je aktiver Kategorie festgeschrieben (#738) - ${set.join(", ")}`];
}

/** The Forever character of a raider profile as the Kaderplaner's migration reads it: the raider's first one. */
function profileCharOf(userId) {
    const c = raiderProfileStore.firstCharacter(raiderProfileStore.getProfile(userId), "forever");
    if (!c || !c.className) return null;
    const specs = (Array.isArray(c.specs) ? c.specs : []).map((s) => String((s && s.key) || "")).filter(Boolean);
    return { className: c.className, specs, mainSpec: specs[0] || "" };
}

/** The Kaderplaner of #566 becomes Kader with player states. One line per server that changed. */
function migrateKaderPlanner({ now = new Date().toISOString() } = {}) {
    const done = kaderStore.migrateLegacy({
        now,
        charOfFor: (raw) => {
            const fromPlanner = charOfAssignments(raw);
            return (userId) => fromPlanner(userId) || profileCharOf(userId);
        },
    });
    return done.map((d) => `kader.json: Server ${d.guildId}: ${d.kaders} Kader aus dem alten Format übernommen (${d.roster} im Roster, ${d.bench} auf der Bench, ${d.variants} Beispiel-Setup(s))`);
}

/** Stale decisions outside the roster go, once per server (the mark `decisionsCleared`). One line per server that lost some. */
function migrateKaderDecisions() {
    return kaderStore.clearStaleDecisions()
        .filter((d) => d.cleared > 0)
        .map((d) => `kader.json: Server ${d.guildId}: ${d.cleared} veraltete Entscheidung(en) außerhalb des Rosters entfernt`);
}

/** The newest moment per category, from records that name an event: `{ [categoryId]: at }`. */
function lastUseByCategory(records, categoryOf) {
    const out = {};
    for (const { eventId, at } of records) {
        const cat = categoryOf(eventId);
        if (cat) out[cat] = Math.max(out[cat] || 0, Number(at) || 0);
    }
    return out;
}

/**
 * Raidplan ODER Sheet: every raid category without a stored planning mode gets
 * the one it used — fixed sheet → "sheet", else the newer of its last filled
 * sheet copy and its last raid plan with boards, else "raidplan". One line, or none.
 */
function migrateCategoryPlanning() {
    const stored = configStore.readStored();
    const planning = { ...(stored.categoryPlanning || {}) };
    const cats = (Array.isArray(stored.categoryIds) ? stored.categoryIds : []).map(String).filter((id) => id && !planning[id]);
    if (!cats.length) return [];
    const categoryOf = (eventId) => {
        const own = eventStore.getEvent(eventId);
        const rh = own ? null : raidEventStore.getRaidEvent(eventId);
        return String(((own || rh) || {}).categoryId || "");
    };
    const sheets = lastUseByCategory(eventSheetStore.listEventSheets()
        .filter((s) => s.url || s.spreadsheetId)
        .map((s) => ({ eventId: s.eventId, at: s.filledAt })), categoryOf);
    const plans = lastUseByCategory(raidplanStore.listPlans()
        .filter((p) => Object.keys(p.bosses || {}).length)
        .map((p) => ({ eventId: p.eventId, at: p.updatedAt })), categoryOf);
    const fixed = stored.categorySheets || {};
    const set = [];
    for (const cat of cats) {
        const usesSheet = !!(fixed[cat] && fixed[cat].url) || (sheets[cat] || 0) > (plans[cat] || 0);
        const mode = usesSheet ? "sheet" : "raidplan";
        planning[cat] = mode;
        set.push(`${cat} ${mode}`);
    }
    configStore.writeStored({ ...stored, categoryPlanning: planning });
    return [`config.json: Planung je Raid-Kategorie nach der bisherigen Nutzung festgelegt (Raidplan oder Sheet) - ${set.join(", ")}`];
}

/** The category name snapshot of services/categories/categoryNames.js (guildId -> { categoryId: name }), read here without Discord. */
function categoryNameSnapshot() {
    const data = readJsonFile(settingsPath("category-names.json"), {});
    return (data && typeof data.guilds === "object" && data.guilds) || {};
}

/** Rosters per raid category (#653): one per category with roles or assignments, once. One line, or none. */
function migrateCategoryRosters({ now = new Date().toISOString() } = {}) {
    const categories = categoriesToMigrate({
        config: configStore.getConfig(),
        assignments: raiderCharactersStore.readLegacyAssignments(),
        snapshot: categoryNameSnapshot(),
        events: [...raidEventStore.listRaidEvents(""), ...eventStore.listEvents("")],
    });
    const line = migrationLine(rosterStore.migrateCategories(categories, { now }));
    return line ? [line] : [];
}

/** A category's name for its migrated council profile: the name snapshot, else its newest event's, else "". */
function councilCategoryName(snapshot, events) {
    const names = new Map();
    for (const byCategory of Object.values(snapshot || {})) {
        for (const [id, name] of Object.entries(byCategory || {})) if (name && !names.has(id)) names.set(id, String(name));
    }
    return (categoryId) => {
        if (names.has(categoryId)) return names.get(categoryId);
        const newest = events
            .filter((e) => e && String(e.categoryId || "") === categoryId && e.categoryName)
            .sort((a, b) => Number(b.startTime || b.start || 0) - Number(a.startTime || a.start || 0))[0];
        return newest ? String(newest.categoryName) : "";
    };
}

/** Loot-Council profiles from #668's weighting and views (#676), once. One line, or none. */
function migrateCouncilProfiles({ now = Date.now() } = {}) {
    if (councilProfilesStore.isMigrated()) return [];
    const stored = councilWeightsStore.storedWeights();
    const views = councilStore.listViews();
    // Nothing set before (a fresh install): the virtual "Standard" already is the defaults - no file, no line.
    if (!stored.global && !Object.keys(stored.categories).length && !Object.keys(views).length) return [];
    const result = councilProfilesStore.migrateLegacy({
        global: stored.global,
        categories: stored.categories,
        views,
        nameOf: councilCategoryName(categoryNameSnapshot(), [...raidEventStore.listRaidEvents(""), ...eventStore.listEvents("")]),
        // a migration of the days with one roster per category (#739: the open one, the newest first)
        rosterFor: (categoryId) => rosterStore.rostersForCategory(categoryId)[0] || null,
        assign: (rosterId, profileId) => rosterStore.assignLootProfile(rosterId, profileId),
    }, { now });
    if (!result.ran) return [];
    const parts = result.created.map((c) => `"${c.name}" (${c.rosterId ? `Roster ${c.rosterId}` : `Kategorie ${c.categoryId}`})`);
    return [`council-profiles.json: Loot-Council-Profile angelegt (#676) - "Standard"${stored.global ? " aus der Server-Gewichtung" : " mit den Vorgaben"}${parts.length ? `, ${parts.join(", ")}` : ""}`];
}

/**
 * role-messages.json (#895): every old entry gets the server its side means
 * today - the old talk server for "talk" (read from the raw config.json, as
 * long as it still names one), else the first server of the list; "talk"
 * without a talk server meant the one server too. The same rule as
 * guildRoles.roleMessageGuild, computed here from configSchema (guildRoles
 * requires settingsStore, which requires this file: a cycle). Runs before
 * migrateDiscordFederation(), which drops `talkGuildId`.
 */
function migrateRoleMessageGuilds() {
    const stored = configStore.readStored();
    const { block, talkGuildId, fallbackGuildId } = storedFederation(stored);
    const firstId = (block.servers[0] && block.servers[0].guildId) || fallbackGuildId;
    const moved = roleMessageStore.migrateGuildSides((entry) => (entry.guildSide === "talk" && talkGuildId ? talkGuildId : firstId));
    return moved ? [`role-messages.json: ${moved} Rollen-Nachricht(en) ihrem Server fest zugeordnet (#895)`] : [];
}

// #924: config.json fields that are per server now. Channel and role values go
// to the server they live on (else to the first server); raidDefaults is the
// raid form's preset channel ({ channelId }) and goes like a channel. The bot
// language is not moved: the global value stays as the default every server
// without its own inherits.
const SERVER_CHANNEL_FIELDS_924 = ["applicationChannelId"];
const SERVER_ROLE_FIELDS_924 = ["officerRoleId"];
const SERVER_RAID_FIELDS_924 = ["raidDefaults"];
const DISCORD_SERVER_FIELDS_924 = ["signupNoteChannelId", "guildBankChannelId"];

/**
 * channelId -> guildId and roleId -> guildId from what the stores already know
 * (no Discord at start): own events and Raid-Helper snapshots, role messages,
 * link targets, role-sync pairs, category roles over the category snapshot.
 * The first source that names an id wins.
 */
function knownPlaces924(stored, block) {
    const channels = new Map();
    const roles = new Map();
    const put = (map, id, guildId) => {
        const key = String(id || "").trim();
        const guild = String(guildId || "").trim();
        if (isSnowflake(key) && isSnowflake(guild) && !map.has(key)) map.set(key, guild);
    };
    const categoryGuilds = categoryGuildIndex(categoryNameSnapshot());
    for (const e of eventStore.listEvents("", { siblings: true })) put(channels, e.channelId, e.guildId);
    for (const e of raidEventStore.listRaidEvents("")) put(channels, e.channelId, guildOfEvent(e, { categoryGuilds }));
    for (const m of roleMessageStore.listMessages()) {
        put(channels, m.channelId, m.guildId);
        for (const r of m.roles || []) put(roles, r.roleId, m.guildId);
    }
    for (const l of block.links) put(channels, l.channelId, l.to);
    for (const p of Array.isArray(stored.roleSync) ? stored.roleSync : []) {
        if (!p || typeof p !== "object") continue;
        put(roles, p.fromRoleId, p.fromGuildId);
        put(roles, p.toRoleId, p.toGuildId);
    }
    const categoryRoles = stored.categoryRoles && typeof stored.categoryRoles === "object" ? stored.categoryRoles : {};
    for (const [categoryId, ids] of Object.entries(categoryRoles)) {
        for (const id of Array.isArray(ids) ? ids : []) put(roles, id, categoryGuilds.get(categoryId));
    }
    return { channels, roles };
}

/** The stored config with the server blocks and without the global #924 fields. */
function withoutGlobals924(stored, serverSettings) {
    const out = { ...stored, serverSettings };
    for (const key of [...SERVER_CHANNEL_FIELDS_924, ...SERVER_ROLE_FIELDS_924, ...SERVER_RAID_FIELDS_924]) delete out[key];
    if (stored.discordServers && typeof stored.discordServers === "object" && !Array.isArray(stored.discordServers)) {
        const servers = { ...stored.discordServers };
        for (const key of DISCORD_SERVER_FIELDS_924) delete servers[key];
        out.discordServers = servers;
    }
    return out;
}

/**
 * config.json (#924): applicationChannelId, officerRoleId, raidDefaults and
 * discordServers.signupNoteChannelId / guildBankChannelId move into
 * serverSettings. A channel or role goes to the server it lives on (as far as
 * the stores tell, see knownPlaces924), else to the first server only (the
 * other servers stay empty and show "no channel"); the raid defaults' preset
 * channel the same way. The bot language stays global: it is the default every
 * server inherits, no server gets an own value (one a server already holds
 * stays). A field a server block already holds is left alone. The global fields are dropped in
 * the same write that stores the server blocks. Runs before
 * migrateDiscordFederation(), whose normalising drops the two channel fields,
 * and after migrateConfig(), which still reads raidDefaults.templateId.
 * A fresh install (no file) has nothing to move and gets no file written.
 * @returns {string[]}
 */
function migrateServerDefaults() {
    const stored = configStore.readStored();
    if (!Object.keys(stored).length) return [];
    const { src, block, fallbackGuildId } = storedFederation(stored);
    const known = [...serverSettingGuildIds(block, (block.servers[0] && block.servers[0].guildId) || fallbackGuildId)];
    if (!known.length) return [];
    const firstId = known[0];
    const blocks = stored.serverSettings && typeof stored.serverSettings === "object" && !Array.isArray(stored.serverSettings)
        ? stored.serverSettings : {};
    const has = (key) => Object.values(blocks).some((b) => b && typeof b === "object" && b[key] !== undefined);
    const legacy = (key) => stored[key];
    const todo = [...SERVER_CHANNEL_FIELDS_924, ...SERVER_ROLE_FIELDS_924, ...SERVER_RAID_FIELDS_924]
        .filter((key) => legacy(key) !== undefined && !has(key));
    const fromServers = DISCORD_SERVER_FIELDS_924.filter((key) => src[key] !== undefined && !has(key));
    const leftovers = [...SERVER_RAID_FIELDS_924, ...SERVER_CHANNEL_FIELDS_924, ...SERVER_ROLE_FIELDS_924].some((key) => stored[key] !== undefined)
        || DISCORD_SERVER_FIELDS_924.some((key) => src[key] !== undefined);
    if (!todo.length && !fromServers.length && !leftovers) return [];

    const next = {};
    for (const [guildId, b] of Object.entries(blocks)) next[guildId] = { ...(b && typeof b === "object" ? b : {}) };
    const set = (guildId, key, value) => { next[guildId] = { ...(next[guildId] || {}), [key]: value }; };
    const places = knownPlaces924(stored, block);
    const placeOf = (map, id) => {
        const guildId = map.get(id);
        return guildId && known.includes(guildId) ? guildId : firstId;
    };
    const lines = [];
    const placeOne = (key, value, map) => {
        const id = String(value || "").trim();
        if (!isSnowflake(id)) return;
        const guildId = placeOf(map, id);
        set(guildId, key, id);
        lines.push(`${key} -> ${guildId}${map.get(id) === guildId ? "" : " (erster Server)"}`);
    };
    // the preset channel to its server, as { channelId }; none = nothing to store
    const placeRaidDefaults = (value) => {
        const id = String(((value && typeof value === "object") ? value : {}).channelId || "").trim();
        if (!isSnowflake(id)) return;
        const guildId = placeOf(places.channels, id);
        set(guildId, "raidDefaults", { channelId: id });
        lines.push(`raidDefaults -> ${guildId}${places.channels.get(id) === guildId ? "" : " (erster Server)"}`);
    };
    for (const key of todo) {
        if (SERVER_CHANNEL_FIELDS_924.includes(key)) placeOne(key, legacy(key), places.channels);
        else if (SERVER_ROLE_FIELDS_924.includes(key)) placeOne(key, legacy(key), places.roles);
        else placeRaidDefaults(legacy(key));
    }
    for (const key of fromServers) placeOne(key, src[key], places.channels);
    configStore.writeStored(withoutGlobals924(stored, next));
    return [`config.json: Bewerbungen, Raid-Standardwerte und Kanäle je Server gespeichert (#924)${lines.length ? ` - ${lines.join(", ")}` : " - globale Altfelder entfernt"}`];
}

/**
 * The global #924 values as stored (channel and role ids, raid defaults - no
 * secrets), for the error log when moving them failed.
 */
function legacyValues924(stored) {
    const src = stored.discordServers && typeof stored.discordServers === "object" ? stored.discordServers : {};
    const values = {};
    for (const key of [...SERVER_CHANNEL_FIELDS_924, ...SERVER_ROLE_FIELDS_924, ...SERVER_RAID_FIELDS_924]) {
        if (stored[key] !== undefined) values[key] = stored[key];
    }
    for (const key of DISCORD_SERVER_FIELDS_924) if (src[key] !== undefined) values[`discordServers.${key}`] = src[key];
    return values;
}

/**
 * migrateServerDefaults(), and when it throws the old values go to the error log
 * first (by hand they can be set per server again), then the error goes on.
 */
function migrateServerDefaultsLogged(warn) {
    try {
        return migrateServerDefaults();
    } catch (error) {
        let values = {};
        try { values = legacyValues924(configStore.readStored()); } catch { /* the error below says enough */ }
        warn(`[settings] Migration #924 fehlgeschlagen, bisherige Werte: ${JSON.stringify(values)}`);
        throw error;
    }
}

/**
 * logs.json (#917): the server of every log by the rule raid -> post -> first
 * server, written down. Reads the server list, never writes it. One line, or none.
 */
function migrateLogGuilds() {
    const firstGuildId = firstServerId(configStore.getConfig());
    const categoryGuilds = categoryGuildIndex(categoryNameSnapshot());
    const eventGuildOf = (eventId) => {
        const id = String(eventId || "").trim();
        if (!id) return "";
        const event = eventStore.getEvent(id) || raidEventStore.getRaidEvent(id);
        return guildOfEvent(event, { categoryGuilds });
    };
    const changed = logStore.migrateGuilds((log) => logGuild(log, { eventGuildId: eventGuildOf(log.eventId), firstGuildId }));
    return changed ? [`logs.json: ${changed} Log(s) ihrem Discord-Server fest zugeordnet (#917)`] : [];
}

/** The server Raid-Helper ran for before #927: the one with the old id, else the first. */
function legacyRaidhelperOwner(config, legacyId) {
    const servers = (config.discordServers && Array.isArray(config.discordServers.servers)) ? config.discordServers.servers : [];
    const match = servers.find((s) => s && String(s.guildId || "") === legacyId);
    return match ? legacyId : firstServerId(config);
}

/**
 * config.json (#927): the server Raid-Helper ran for keeps it as it was (the old
 * switch, the .env key through `envKey`), every other server starts off. Then
 * the synced list and the budget of before #927 go to that server.
 */
function migrateRaidhelperServers({ env = process.env } = {}) {
    const lines = [];
    const config = configStore.getConfig();
    const stored = configStore.readStored();
    const blocks = stored.serverSettings && typeof stored.serverSettings === "object" ? stored.serverSettings : {};
    const migrated = Object.values(blocks).some((b) => b && typeof b === "object" && b.raidhelper);
    const legacyId = String(stored.raidhelperServerId || env.RAIDHELPER_SERVER_ID || "").trim();
    const owner = legacyRaidhelperOwner(config, legacyId);
    if (!owner) return lines;
    if (!migrated && legacyId && Object.keys(stored).length) {
        const retirement = stored.raidhelperRetirement && typeof stored.raidhelperRetirement === "object" ? stored.raidhelperRetirement : {};
        const block = {
            enabled: retirement.disabled !== true,
            serverId: owner === legacyId ? "" : legacyId,
            apiKey: "",
            envKey: true,
            at: Number(retirement.at) || 0,
            byName: String(retirement.byName || ""),
        };
        const own = blocks[owner] && typeof blocks[owner] === "object" ? blocks[owner] : {};
        configStore.writeStored({ ...stored, serverSettings: { ...blocks, [owner]: { ...own, raidhelper: block } } });
        lines.push(`config.json: Raid-Helper dem Server ${owner} zugeordnet (${block.enabled ? "an" : "aus"}, Schlüssel aus .env) (#927)`);
    }
    if (raidhelperEventsStore.moveLegacy(owner)) lines.push(`raidhelper-events.json: abgeglichene Events dem Server ${owner} zugeordnet (#927)`);
    if (raidhelperBudgetStore.moveLegacy(owner)) lines.push(`raidhelper-budget.json: Tageskontingent dem Server ${owner} zugeordnet (#927)`);
    return lines;
}

/**
 * The servers whose categories play TBC (#952), else the first server; only
 * servers of the list. `fallback` says the first server stands in for none found.
 * @returns {{ ids: string[], fallback: boolean }}
 */
function tbcServers(stored, config) {
    const known = serverSettingGuildIds(config.discordServers, config.guildId);
    const categoryGuilds = categoryGuildIndex(categoryNameSnapshot());
    const out = new Set();
    for (const [categoryId, versionId] of Object.entries(normalizeCategoryVersion(stored.categoryVersion))) {
        const guildId = categoryGuilds.get(categoryId);
        if (versionId === LEGACY_VERSION && guildId && known.has(guildId)) out.add(guildId);
    }
    if (out.size) return { ids: [...out], fallback: false };
    const first = firstServerId(config);
    return { ids: first ? [first] : [], fallback: true };
}

/**
 * The servers of the list that play `versionId` by an explicit category version
 * (config.categoryVersion, like tbcServers): a category set to it whose server
 * the category snapshot knows. Never the main version as a fallback - every
 * category without its own entry (and every server without categories)
 * inherits mainVersion, which would count all servers for it.
 * @returns {string[]}
 */
function serversPlaying(versionId, stored, config) {
    const known = serverSettingGuildIds(config.discordServers, config.guildId);
    const categoryGuilds = categoryGuildIndex(categoryNameSnapshot());
    const out = new Set();
    for (const [categoryId, categoryVersion] of Object.entries(normalizeCategoryVersion(stored.categoryVersion))) {
        const guildId = categoryGuilds.get(categoryId);
        if (categoryVersion === versionId && guildId && known.has(guildId)) out.add(guildId);
    }
    return [...known].filter((guildId) => out.has(guildId));
}

/** Seed list of the Forever top items (src/config/data/forever/foreverTopItems.json), icons from the Gear Finder upload. */
function foreverTopItemSeed() {
    const { items } = require("../../config/data/forever/foreverTopItems.json");
    const foreverItemsStore = require("../loot/foreverItemsStore");
    const { iconUrl } = require("../../utils/loot/wowhead");
    return normalizeTopItems(items.map((it) => {
        const known = foreverItemsStore.itemById(it.id);
        return { id: it.id, name: it.name, iconUrl: known && known.icon ? iconUrl(known.icon) : "", quality: it.quality };
    }));
}

/**
 * config.json, once (mark "foreverTopItems"): every server that plays WoW Forever
 * (serversPlaying: an explicit category version) and has no Forever top items
 * yet gets the researched BiS weapons and trinkets (foreverTopItems.json). A
 * filled list stays as it is, TBC lists are never touched, and the mark keeps a
 * later start from re-adding items the orga switched off. No Forever server
 * found: no mark, a later start looks again. An error stays here (warning, no
 * mark), so the migrations after it still run. One line, or none.
 */
function migrateForeverTopItems(warn = console.error) {
    try {
        return seedForeverTopItems();
    } catch (error) {
        warn(`[settings] Migration Forever-Top-Items fehlgeschlagen (${error.message}) - nächster Start versucht es erneut`);
        return [];
    }
}

function seedForeverTopItems() {
    if (migrationMarkStore.isDone("foreverTopItems")) return [];
    const stored = configStore.readStored();
    const config = configStore.getConfig();
    const servers = serversPlaying("forever", stored, config);
    if (!servers.length) return [];
    const blocks = stored.serverSettings && typeof stored.serverSettings === "object" && !Array.isArray(stored.serverSettings)
        ? stored.serverSettings : {};
    const next = { ...blocks };
    const seeded = [];
    let seed = null;
    for (const guildId of servers) {
        const own = next[guildId] && typeof next[guildId] === "object" ? next[guildId] : {};
        const lists = own.topItems && typeof own.topItems === "object" && !Array.isArray(own.topItems) ? own.topItems : {};
        if (Array.isArray(lists.forever) && lists.forever.length) continue;
        seed = seed || foreverTopItemSeed();
        next[guildId] = { ...own, topItems: { ...lists, forever: seed } };
        seeded.push(guildId);
    }
    if (seeded.length) configStore.writeStored({ ...stored, serverSettings: next });
    migrationMarkStore.markDone("foreverTopItems");
    return seeded.length
        ? [`config.json: ${seed.length} Forever-Top-Item(s) (BiS-Waffen und Schmuckstücke) angelegt -> ${seeded.join(", ")}`]
        : [];
}

/**
 * config.json (#952): the global top items of before become the TBC list of
 * every TBC server (tbcServers); the old list stays as `topItemsLegacy`. A server
 * with its own TBC list keeps it. An empty old list is only moved to
 * `topItemsLegacy` (no server block written, no line). One line, or none.
 */
function migrateTopItems() {
    const stored = configStore.readStored();
    if (!Array.isArray(stored.topItems)) return [];
    const legacy = normalizeTopItems(stored.topItems);
    const rest = { ...stored };
    delete rest.topItems;
    if (!legacy.length) {
        configStore.writeStored({ ...rest, topItemsLegacy: stored.topItems });
        return [];
    }
    const config = configStore.getConfig();
    const { ids: targets, fallback } = tbcServers(stored, config);
    const blocks = stored.serverSettings && typeof stored.serverSettings === "object" && !Array.isArray(stored.serverSettings)
        ? stored.serverSettings : {};
    const next = { ...blocks };
    const copied = [];
    for (const guildId of targets) {
        const own = next[guildId] && typeof next[guildId] === "object" ? next[guildId] : {};
        const lists = own.topItems && typeof own.topItems === "object" && !Array.isArray(own.topItems) ? own.topItems : {};
        if (Array.isArray(lists[LEGACY_VERSION]) && lists[LEGACY_VERSION].length) continue;
        next[guildId] = { ...own, topItems: { ...lists, [LEGACY_VERSION]: legacy } };
        copied.push(guildId);
    }
    configStore.writeStored({ ...rest, serverSettings: next, topItemsLegacy: stored.topItems });
    const firstNote = fallback ? " (kein TBC-Server gefunden, erster Server)" : "";
    const none = targets.length ? " - kein Server ohne eigene Liste" : " - kein Server bekannt";
    const where = copied.length ? ` -> ${copied.join(", ")}${firstNote}` : none;
    return [`config.json: ${legacy.length} Top-Item(s) als TBC-Liste je Server gespeichert${where}, alte Liste als topItemsLegacy behalten (#952)`];
}

/**
 * reports (#920): every evaluation from before #920 gets a server of its own, once -
 * the server of its log (logs are stamped just before), or the first server for one
 * without a log (a link evaluated by hand). From then on a deleted log cannot take
 * the server of its report with it. Listing the reports reads every file, so the run
 * leaves a mark (migrationMarkStore) and later starts skip it. One line, or none.
 */
function migrateReportGuilds() {
    if (migrationMarkStore.isDone("reportGuilds")) return [];
    const firstGuildId = firstServerId(configStore.getConfig());
    if (!firstGuildId) return [];
    const logGuildOf = new Map();
    for (const l of logStore.listLogs()) {
        if (l && l.reportRefId && l.guildId) logGuildOf.set(String(l.reportRefId), String(l.guildId));
    }
    const changed = reportStore.assignGuilds((meta) => logGuildOf.get(String(meta.id)) || firstGuildId);
    // no reports folder yet (a fresh install): nothing to stamp, and nothing written either
    if (changed === null) return [];
    migrationMarkStore.markDone("reportGuilds");
    return changed ? [`reports: ${changed} Auswertung(en) ihrem Discord-Server fest zugeordnet (#920)`] : [];
}

/**
 * config.json, links (#1078): sharing Vermerke became a switch per link, off by default.
 * A link of before the switch shared when both servers were listed, so every one between
 * two different servers of the list gets it on, once (noteSharingServerIds() ignored the
 * others, and they must not start sharing the day the target is listed). Unlike
 * migrateReportGuilds() the mark is set without any link too: a link created later with
 * the switch off must not be turned on by a later start.
 *
 * The links go first, the mark after: a crash between them repeats the run on the next
 * start, which only finds links that are on already (no web save happens in between).
 * @returns {string[]} one line, or none
 */
function migrateLinkShareNotes() {
    if (migrationMarkStore.isDone(LINK_SHARE_NOTES_MARK)) return [];
    const stored = configStore.readStored();
    const block = stored.discordServers;
    const raw = block && Array.isArray(block.links) ? block.links : [];
    const listed = new Set((block && Array.isArray(block.servers) ? block.servers : []).map((server) => server && String(server.guildId)));
    const turnsOn = (link) => link && typeof link === "object" && link.from !== link.to && listed.has(link.from) && listed.has(link.to) && link.shareNotes !== true;
    const count = raw.filter(turnsOn).length;
    if (count) {
        const links = raw.map((link) => (turnsOn(link) ? { ...link, shareNotes: true } : link));
        configStore.writeStored({ ...stored, discordServers: { ...block, links } });
    }
    migrationMarkStore.markDone(LINK_SHARE_NOTES_MARK);
    return count ? [`config.json: Vermerke teilen an ${count} bestehender/n Verknüpfung(en) eingeschaltet (#1078)`] : [];
}

/**
 * Every server listed now becomes trusted, once (#1073): the mark is new, and for the servers of
 * before it nothing is to change. Afterwards only a full admin sets it, so a later start must not
 * touch it: a server entered in the meantime stays without. It grants rights, so it fails closed: the
 * note that it ran is written with the marks, in one write of config.json (TRUSTED_SERVERS_MIGRATED),
 * never in another file that can get lost on its own. A file with an empty list marks nothing and is
 * done as well. A new install has no file and gets none from here (no migration writes one): the first
 * write carries the note. A file it cannot read or write stays as it is and without the note, the other
 * migrations go on, the next start tries again.
 * @param {(line: string) => void} [warn]
 * @returns {string[]} one line, or none
 */
function migrateTrustedServers(warn = console.error) {
    const stored = configStore.readStoredChecked();
    if (!stored) {
        warn("[settings] Migration #1073: config.json nicht lesbar, Server nicht markiert - nächster Start versucht es erneut");
        return [];
    }
    if (!Object.keys(stored).length || stored[configStore.TRUSTED_SERVERS_MIGRATED] === true) return [];
    const next = { ...stored, [configStore.TRUSTED_SERVERS_MIGRATED]: true };
    const block = stored.discordServers;
    const raw = block && Array.isArray(block.servers) ? block.servers : [];
    const turnsOn = (server) => server && typeof server === "object" && server.guildId && server.trusted !== true;
    const count = raw.filter(turnsOn).length;
    if (count) next.discordServers = { ...block, servers: raw.map((server) => (turnsOn(server) ? { ...server, trusted: true } : server)) };
    try {
        configStore.writeStored(next);
    } catch (error) {
        warn(`[settings] Migration #1073: config.json nicht geschrieben (${error.message}), Server nicht markiert - nächster Start versucht es erneut`);
        return [];
    }
    return count ? [`config.json: ${count} bestehende/r Server als vertrauenswürdig markiert (#1073)`] : [];
}

/**
 * Run every upgrade once. Never throws - a start must not fail over an old
 * file; the error is logged and the bot comes up with what it can read.
 * @returns {{ changes: string[], error?: Error }}
 */

function migrateSettings({ log = console.log, warn = console.error } = {}) {
    const changes = [];
    try {
        const overflowTemplates = raidTemplateStore.migrateOverflowModes();
        if (overflowTemplates) changes.push(`raid-templates.json: ${overflowTemplates} Vorlage(n) auf "keine Grenze" umgestellt (overflow none, lockAtLimit aus)`);
        const overflowEvents = eventStore.migrateOverflowModes();
        if (overflowEvents) changes.push(`events.json: ${overflowEvents} Event(s) auf "keine Grenze" umgestellt (overflow none, lockAtLimit aus)`);
        const templates = raidTemplateStore.migrateLegacyTemplates();
        if (templates) changes.push(`raid-templates.json: ${templates} alte Raid-Helper-Vorlage(n) umgestellt`);
        // Order matters (#897): the role messages read the old talk server, the federation step drops it.
        changes.push(...migrateRoleMessageGuilds());
        // #924: after migrateConfig (reads raidDefaults.templateId), before the federation step (drops the channel fields).
        changes.push(...migrateConfig());
        changes.push(...migrateServerDefaultsLogged(warn));
        changes.push(...migrateDiscordFederation());
        // #1078: after the federation step, which turns an old `eventGuilds` block into links.
        changes.push(...migrateLinkShareNotes());
        changes.push(...migrateTrustedServers(warn));
        // #925: after the federation step, which settles the server list the rights are copied onto.
        changes.push(...migrateServerPermissions());
        const plans = raidplanStore.migrateEventDefaults({ instanceIdsOf: (plan) => (eventStore.getEvent(plan.eventId) || {}).instanceIds || [] });
        if (plans) changes.push(raidplanDefaultsLine(plans));
        changes.push(...migrateRaidplanVersions());
        changes.push(...migrateRaidplanServers());
        changes.push(...migrateRaidTemplateServers());
        changes.push(...migrateCharacterVersions());
        changes.push(...migrateRecruitmentVersions());
        changes.push(...migrateKaderPlanner());
        changes.push(...migrateKaderDecisions());
        changes.push(...migrateCategoryPlanning());
        changes.push(...migrateCategoryRosters());
        changes.push(...migrateStoredVersions());
        changes.push(...migrateCategoryVersions());
        // #952: as early as it can - it needs the server list (federation step) and the
        // category versions of migrateCategoryVersions to find the TBC servers.
        changes.push(...migrateTopItems());
        changes.push(...migrateForeverTopItems(warn));
        changes.push(...migrateCouncilProfiles());
        changes.push(...migrateLogGuilds());
        changes.push(...migrateReportGuilds());
        changes.push(...migrateRaidhelperServers());
    } catch (error) {
        warn(`[settings] Migration fehlgeschlagen: ${error.message}`);
        return { changes, error };
    }
    for (const change of changes) log(`[settings] Migration: ${change}`);
    // A warning line (data the upgrade could not keep) also goes to the error log.
    for (const change of changes) if (/: WARNUNG /.test(change)) warn(`[settings] Migration: ${change}`);
    return { changes };
}

module.exports = {
    migrateSettings, migrateRaidplanVersions, migrateRaidplanServers, migrateRaidTemplateServers, migrateCharacterVersions, migrateRecruitmentVersions, migrateKaderPlanner, migrateKaderDecisions, migrateCategoryPlanning, migrateCategoryRosters, migrateStoredVersions, migrateCategoryVersions, migrateCouncilProfiles, migrateRoleMessageGuilds, migrateLogGuilds, migrateReportGuilds, migrateDiscordFederation, migrateLinkShareNotes, migrateTrustedServers, migrateServerDefaults, migrateServerPermissions, raidplanDefaultsLine, migrateRaidhelperServers, migrateTopItems, migrateForeverTopItems,
    migrateCategoryRaidTemplate, migrateVersionSettings, migrateVersionDefaults,
};
