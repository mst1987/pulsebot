// Export and import of one raid plan section as a file (docs/raidplan/export.md): a boss's board, animations and
// tactic without players, so a section planned locally can be loaded into a plan or a template and fine-tuned there.
//
//   GET  /api/raidplan/section/export?event=<id>&boss=<key>                 raidplan read (or the orga of the raid): the file
//   GET  /api/raidplan/templates/section/export?id=<tpl>&boss=<key>[&guildId=<server>]   raidplan read: the file of a template's section
//   POST /api/raidplan/section/import?event=<id>&boss=<key>                 raidplan write on the plan: the file, checked
//   POST /api/raidplan/templates/section/import?id=<tpl>&boss=<key>&libraryGuildId=<server>   raidplan write: the same for a template
//
// An import does NOT save: it answers the cleaned board, the client puts it into the open editor as one undoable change
// (and uploads an embedded map through the map route). The body is the file itself, read raw up to its limit (413 above);
// nothing of it is trusted (raidplanSectionExport.readImport runs the board through the save's cleaner, no players).
const { ok, error } = require("../../http/apiResponse");
const { withUser } = require("../../http/apiHandler");
const { readRawBody } = require("../../http/apiBody");
const { sendFailure } = require("../../http/apiResult");
const { userIsOrga } = require("../../../config/permissions");
const { getEvent, isOwnEventId } = require("../../../stores/events/eventStore");
const store = require("../../../stores/raidplan/raidplanStore");
const templateStore = require("../../../stores/raidplan/raidplanTemplateStore");
const catalogStore = require("../../../stores/raidplan/raidplanCatalogStore");
const profileStore = require("../../../stores/raidplan/raidplanProfileStore");
const raidplan = require("../../raidplan/raidplan");
const rosterSource = require("../../raidplan/raidplanRosterSource");
const raidplanAccess = require("../../raidplan/raidplanAccess");
const sectionFile = require("../../../services/raidplan/raidplanSectionExport");
const { activeGuildFor } = require("../../http/activeGuild");
const { loadEventGroups, eventLookbackSince } = require("../../../services/events/raidEventGroups");
const { userSeesEvent } = require("../../../services/signups/eventVisibility");
const { requestCache } = require("../../../services/roster/categoryOrga");
const { libraryReadServer, libraryWriteServer } = require("../../http/libraryServer");

const BY_QUERY = (body, query) => query.get("event");
// the file is read raw: a bigger one is drained up to twice its limit so the client still gets the 413
const DRAIN = sectionFile.LIMITS.fileBytes * 2;

/** The event of a plan (as GET /api/raidplan finds it), or null after the error was sent. */
async function eventOf(res, id) {
    const eventId = String(id || "").trim();
    const found = await rosterSource.planEventFor(eventId);
    if (found && found.event) return found;
    if (!isOwnEventId(eventId) && /^[\w-]{3,40}$/.test(eventId)) {
        error(res, 409, "raidhelper", "Der Raidplan ist für dieses Raid-Helper-Event nicht aktiviert (Verwalten → Raidplan aktivieren).");
        return null;
    }
    error(res, 404, "not_found", "Event nicht gefunden.");
    return null;
}

/** Whether a raider who is not orga may read this event's plan at all (the visibility of GET /api/raidplan). */
async function seesPlan(user, req, eventId) {
    if (userIsOrga(user)) return true;
    const own = isOwnEventId(eventId) ? getEvent(eventId) : null;
    const guildId = own ? own.guildId || "" : activeGuildFor(req);
    const loadGroups = () => loadEventGroups(guildId, { sinceSeconds: eventLookbackSince() });
    return (await userSeesEvent(user, { guildId, eventId, loadGroups, cache: requestCache(req) })) || (await raidplanAccess.managesRaid(user, eventId, req));
}

/** The sections of an event plan with their maps, and the template the plan came from (its maps are the fallback). */
function planSections(event) {
    const plan = store.getPlan(event.id) || store.emptyPlan(event.id);
    const template = raidplan.planTemplate(event, plan);
    const templateId = template ? template.id : "";
    return { plan, templateId, sections: raidplan.withStandard(raidplan.bossList(event, { templateId })) };
}

/** The sections of a template. */
function templateSections(t) {
    return raidplan.withStandard(store.bossesForInstances(t.instanceIds));
}

/** The map a section shows, with its picture when it is the plan's or template's own (that one is embedded). */
function mapOf(section, { eventId = "", templateId = "" }) {
    if (!section || section.defaults) return null;
    const found = store.mapForBoss(section, { eventId, templateId });
    if (!found) return null;
    if (found.source !== "event" && found.source !== "template") return found;
    const read = store.readMap(found.key);
    return read ? { ...found, buffer: read.buffer, mime: read.mime } : null;
}

/** The section a request names, or null after a 404. */
function sectionOf(res, sections, key) {
    const section = sections.find((s) => s.key === String(key || "").trim());
    if (!section) error(res, 404, "not_found", "Abschnitt nicht gefunden.");
    return section || null;
}

function exportAnswer(res, result) {
    if (result.code) return sendFailure(res, result);
    ok(res, result);
}

/** GET /api/raidplan/section/export — area `raidplan` read, or the orga of the raid's category (as GET /api/raidplan). */
const exportPlanSection = withUser({ orgaRead: BY_QUERY }, async ({ user, req, res, url }) => {
    const eventId = String(url.searchParams.get("event") || "").trim();
    if (!(await seesPlan(user, req, eventId))) return error(res, 404, "not_found", "Event nicht gefunden.");
    const found = await eventOf(res, eventId);
    if (!found) return;
    const event = found.event;
    const { plan, templateId, sections } = planSections(event);
    const section = sectionOf(res, sections, url.searchParams.get("boss"));
    if (!section) return;
    exportAnswer(res, sectionFile.buildExport({
        board: plan.bosses[section.key] || null,
        roster: found.kind === "raidhelper" ? found.loaded : raidplan.editorRoster(event),
        meta: { gameVersion: raidplan.planVersion(event), instanceId: section.instanceId || "", bossKey: section.key, bossName: section.name || "" },
        map: mapOf(section, { eventId: event.id, templateId }),
    }));
});

/** GET /api/raidplan/templates/section/export — the library's read (raidplan read, the tab's server). */
const exportTemplateSection = withUser({}, async ({ user, req, res, url }) => {
    const server = libraryReadServer(res, user, req, url.searchParams.get("guildId"));
    if (server === null) return;
    const template = templateStore.getTemplate(server, url.searchParams.get("id"));
    if (!template) return error(res, 404, "not_found", "Vorlage nicht gefunden.");
    const section = sectionOf(res, templateSections(template), url.searchParams.get("boss"));
    if (!section) return;
    exportAnswer(res, sectionFile.buildExport({
        board: template.bosses[section.key] || null,
        meta: { gameVersion: template.versionId, instanceId: section.instanceId || "", bossKey: section.key, bossName: section.name || "" },
        map: mapOf(section, { templateId: template.id }),
    }));
});

/** Reads the posted file into the section's board; answers it (nothing is saved). */
async function importInto(req, res, { gameVersion, bossKey, sections, profileIds = [] }) {
    const raw = await readRawBody(req, sectionFile.LIMITS.fileBytes, { drain: DRAIN });
    if (raw === null) return error(res, 413, "too_large", "Die Datei ist größer als 8 MB.");
    const result = sectionFile.readImport(raw, {
        target: { gameVersion, bossKey, bossKeys: sections.map((s) => s.key) },
        catalog: catalogStore.catalogView(gameVersion),
        sniff: store.sniffImage,
        mapBytes: store.LIMITS.mapBytes,
        profileIds,
    });
    if (result.code) return sendFailure(res, result);
    ok(res, result);
}

/** POST /api/raidplan/section/import — the write gate of the plan (raidplan write, or the orga of the raid; not archived). */
const importPlanSection = withUser({ orgaScoped: BY_QUERY, globalByWrite: true, write: "raidplan", csrf: true, archived: BY_QUERY }, async ({ res, req, url }) => {
    const found = await eventOf(res, url.searchParams.get("event"));
    if (!found) return;
    const { sections } = planSections(found.event);
    const section = sectionOf(res, sections, url.searchParams.get("boss"));
    if (!section) return;
    // the tactic profiles a save of this plan keeps (as PUT /api/raidplan): the server's own, the shipped ones of its version
    const version = raidplan.planVersion(found.event);
    const profileIds = profileStore.listProfiles(raidplan.planServer(found.event)).filter((p) => !p.builtin || p.versionId === version).map((p) => p.id);
    await importInto(req, res, { gameVersion: version, bossKey: section.key, sections, profileIds });
});

/** POST /api/raidplan/templates/section/import — the library's write (raidplan write, the tab's server). */
const importTemplateSection = withUser({ write: "raidplan", csrf: true }, async ({ user, req, res, url }) => {
    const server = libraryWriteServer(res, user, req, url.searchParams.get("libraryGuildId"));
    if (server === null) return;
    const template = templateStore.getTemplate(server, url.searchParams.get("id"));
    if (!template) return error(res, 404, "not_found", "Vorlage nicht gefunden.");
    const sections = templateSections(template);
    const section = sectionOf(res, sections, url.searchParams.get("boss"));
    if (!section) return;
    // a template keeps no tactic profile (raidplanTemplateStore): a file's profile is dropped and listed
    await importInto(req, res, { gameVersion: template.versionId, bossKey: section.key, sections });
});

/** The routes of this module: the router dispatches on them, apiAccess.js gates on their area (docs/web-admin.md). */
const routes = [
    { method: "GET", path: "/api/raidplan/section/export", handler: exportPlanSection, area: "raidplan" },
    { method: "GET", path: "/api/raidplan/templates/section/export", handler: exportTemplateSection, area: "raidplan" },
    { method: "POST", path: "/api/raidplan/section/import", handler: importPlanSection, area: "raidplan" },
    { method: "POST", path: "/api/raidplan/templates/section/import", handler: importTemplateSection, area: "raidplan" },
];

module.exports = { exportPlanSection, exportTemplateSection, importPlanSection, importTemplateSection, routes, DRAIN };
