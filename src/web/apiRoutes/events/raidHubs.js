// Einstellungen → Kategorien → „Gemeinsame Raid-Zentralen“: a raider's Raid-Zentrale that
// covers several raid categories of one server (stores/events/raidHubStore.js,
// services/signups/raidHubPanel.js), posted into any channel of that server. The hubs of
// one category (apiRoutes/events/availability.js panels) stay as they are. Area `settings`,
// always the active server: a hub of another server is a 404, a category or channel of
// another server a 403 / 400.
//
// GET    /api/raid-hubs           area settings — the active server's hubs { id, name, categoryIds, links, features,
//                                                  channelId, postedAt, url, mixedVersions (no guild bank) },
//                                                  its raid categories [{ id, name }],
//                                                  maxHubs, maxCategories, maxLinks, featureKeys
// POST   /api/raid-hubs           area settings — create one; body { name?, categoryIds } (no name = the server's name)
// PUT    /api/raid-hubs           area settings — rename it / choose its categories; body { id, name, categoryIds }; redrawn
// DELETE /api/raid-hubs           area settings — delete it and its message; body { id }
// POST   /api/raid-hub/panel      area settings — post (or move) it; body { id, channelId }
// DELETE /api/raid-hub/panel      area settings — take its message down, the hub stays; body { id }
// PUT    /api/raid-hub/links      area settings — its link buttons; body { id, links: [{ label, url, emoji? }] }; redrawn
// PUT    /api/raid-hub/features   area settings — switch its sections on/off (#969); body { id, features }; redrawn
const { ok, error: apiError } = require("../../http/apiResponse");
const { withUser } = require("../../http/apiHandler");
const { getConfig } = require("../../../stores/settings/settingsStore");
const hubStore = require("../../../stores/events/raidHubStore");
const availabilityStore = require("../../../stores/events/availabilityStore");
const raidHubPanel = require("../../../services/signups/raidHubPanel");
const availabilityPanel = require("../../../services/signups/availabilityPanel");
const linkCheck = require("../../../services/discord/linkCheck");
const discord = require("../../../services/discord/discord");
const { mayUseServer, mayUseChannel, guildOfChannel, OTHER_SERVER } = require("../../http/serverQuery");
const { activeGuildFor } = require("../../http/activeGuild");
const { categoryContext } = require("../../../services/categories/categoryGuild");

const str = (v) => String(v === undefined || v === null ? "" : v).trim();
const NOT_FOUND = "Diese Raid-Zentrale gibt es nicht (mehr).";
const NO_SERVER = "Kein Server gewählt.";
const CHANNEL_ELSEWHERE = "Der Kanal liegt auf einem anderen Server als die Raid-Zentrale.";

const otherServer = (res) => apiError(res, 403, "other_server", OTHER_SERVER);
const notFound = (res) => apiError(res, 404, "not_found", NOT_FOUND);

/** The hub of `id` when it lives on a server this request may act on, else null (a 404 either way). */
function hubFor(user, req, id) {
    const hub = hubStore.getHub(str(id));
    return hub && mayUseServer(user, req, hub.guildId) ? hub : null;
}

/**
 * The raid categories of a server: the active ones whose server it is, by the one rule of
 * services/categories/categoryGuild.js (live, then the snapshot as proof, then stored records).
 */
function serverCategories(guildId, config, ctx = categoryContext(config)) {
    return raidHubPanel.hubCategories({ guildId, categoryIds: config.categoryIds || [] }, config, ctx);
}

/**
 * Whether every chosen category is a raid category of the hub's server - and, where the bot
 * sees the category right now, really lives there (like a category's own panel). The store
 * checks the rest.
 */
function categoriesOnServer(categoryIds, guildId, config) {
    const own = new Set(serverCategories(guildId, config));
    return (Array.isArray(categoryIds) ? categoryIds : []).map(str).filter(Boolean).every((id) => {
        const live = str(guildOfChannel(id));
        return own.has(id) && (!live || live === guildId);
    });
}

/** A hub as the web shows it; `ctx` (categoryContext) when viewing several. */
function hubView(hub, ctx = null) {
    const config = getConfig();
    const counted = raidHubPanel.hubCategories(hub, config, ctx);
    return {
        id: hub.id,
        name: hub.name,
        categoryIds: hub.categoryIds,
        links: hub.links,
        features: hub.features,
        // its categories play different game versions: the guild bank section stays out of the message
        mixedVersions: counted.length > 1 && !raidHubPanel.hubOneVersion(counted, config),
        channelId: hub.channelId,
        postedAt: hub.postedAt,
        url: linkCheck.messageLink(hub.guildId, hub.channelId, hub.messageId) || "",
    };
}

/** Redraw a posted hub in the background: a Discord edit never holds up the save. */
function redraw(hub) {
    if (hub && hub.messageId) raidHubPanel.refreshHubs({ hubId: hub.id }).catch(() => {});
}

/** The answer to a store result: `{ hub }`, `{ error }` (400) or null (gone, 404). */
function answer(res, result) {
    if (!result) return notFound(res);
    if (result.error) return apiError(res, 400, "bad_request", result.error);
    redraw(result.hub);
    return ok(res, { hub: hubView(result.hub) });
}

/** GET /api/raid-hubs — the active server's hubs and the categories to choose from. */
const getHubs = withUser({}, async ({ req, res }) => {
    const config = getConfig();
    const guildId = str(activeGuildFor(req));
    // one look at the servers and stores for the categories and every hub
    const ctx = guildId ? categoryContext(config) : null;
    const categories = guildId
        ? serverCategories(guildId, config, ctx).map((id) => ({ id, name: availabilityPanel.categoryNameFor(id, { config }) || "" }))
        : [];
    ok(res, {
        guildId,
        hubs: guildId ? hubStore.listHubs(guildId).map((hub) => hubView(hub, ctx)) : [],
        categories,
        maxHubs: hubStore.MAX_HUBS,
        maxCategories: hubStore.MAX_CATEGORIES,
        maxLinks: availabilityStore.MAX_LINKS,
        featureKeys: availabilityStore.FEATURE_KEYS,
    });
});

/** POST /api/raid-hubs — a new hub on the active server. */
const createHub = withUser({ csrf: true, body: true }, async ({ user, req, body, res }) => {
    const guildId = str(activeGuildFor(req));
    if (!guildId) return apiError(res, 400, "bad_request", NO_SERVER);
    if (!mayUseServer(user, req, guildId)) return otherServer(res);
    const config = getConfig();
    if (!categoriesOnServer(body.categoryIds, guildId, config)) return otherServer(res);
    const guild = discord.getGuild(guildId);
    const name = str(body.name) || str(guild && guild.name);
    const result = hubStore.createHub({ guildId, name, categoryIds: body.categoryIds }, { by: user.id });
    if (result.error) return apiError(res, 400, "bad_request", result.error);
    ok(res, { hub: hubView(result.hub) });
});

/** PUT /api/raid-hubs — new name and categories; a posted hub is redrawn. */
const updateHub = withUser({ csrf: true, body: true }, async ({ user, req, body, res }) => {
    const hub = hubFor(user, req, body.id);
    if (!hub) return notFound(res);
    if (!categoriesOnServer(body.categoryIds, hub.guildId, getConfig())) return otherServer(res);
    return answer(res, hubStore.updateHub(hub.id, { name: body.name, categoryIds: body.categoryIds }));
});

/** DELETE /api/raid-hubs — the hub and its message. */
const deleteHub = withUser({ csrf: true, body: true }, async ({ user, req, body, res }) => {
    const hub = hubFor(user, req, body.id);
    if (!hub) return notFound(res);
    const removed = await raidHubPanel.deleteHub(hub.id);
    if (!removed) return notFound(res);
    ok(res, { id: removed.id });
});

/** POST /api/raid-hub/panel — post (or move) a hub into a channel of its server. */
const postPanel = withUser({ csrf: true, body: true }, async ({ user, req, body, res }) => {
    const hub = hubFor(user, req, body.id);
    if (!hub) return notFound(res);
    const channelId = str(body.channelId);
    if (channelId && !mayUseChannel(user, req, channelId)) return otherServer(res);
    // a full admin may use any channel, but a hub's message stays on the hub's server
    const channelGuild = channelId ? str(guildOfChannel(channelId)) : "";
    if (channelGuild && channelGuild !== hub.guildId) return apiError(res, 400, "channel_other_server", CHANNEL_ELSEWHERE);
    const result = await raidHubPanel.postHub({ hubId: hub.id, channelId, by: user.id });
    if (result.code === "other_server") return apiError(res, 400, "channel_other_server", CHANNEL_ELSEWHERE);
    if (result.error) return apiError(res, 400, "bad_request", result.error);
    const view = hubView(result.hub);
    ok(res, { hub: { ...view, url: result.url || view.url } });
});

/** DELETE /api/raid-hub/panel — take the hub's message down; the hub stays. */
const deletePanel = withUser({ csrf: true, body: true }, async ({ user, req, body, res }) => {
    const hub = hubFor(user, req, body.id);
    if (!hub) return notFound(res);
    const removed = await raidHubPanel.removeHub(hub.id);
    if (!removed) return apiError(res, 404, "not_found", "Diese Raid-Zentrale ist nicht gepostet.");
    ok(res, { hub: hubView(hubStore.getHub(hub.id) || removed) });
});

/** PUT /api/raid-hub/links — the hub's link buttons. */
const putLinks = withUser({ csrf: true, body: true }, async ({ user, req, body, res }) => {
    const hub = hubFor(user, req, body.id);
    if (!hub) return notFound(res);
    return answer(res, hubStore.setHubLinks(hub.id, body.links));
});

/** PUT /api/raid-hub/features — switch the hub's sections on or off. */
const putFeatures = withUser({ csrf: true, body: true }, async ({ user, req, body, res }) => {
    const hub = hubFor(user, req, body.id);
    if (!hub) return notFound(res);
    return answer(res, hubStore.setHubFeatures(hub.id, body.features));
});

/** The routes of this module: the router dispatches on them, apiAccess.js gates on their area (docs/web-admin.md). */
const routes = [
    { method: "GET", path: "/api/raid-hubs", handler: getHubs, area: "settings" },
    { method: "POST", path: "/api/raid-hubs", handler: createHub, area: "settings" },
    { method: "PUT", path: "/api/raid-hubs", handler: updateHub, area: "settings" },
    { method: "DELETE", path: "/api/raid-hubs", handler: deleteHub, area: "settings" },
    { method: "POST", path: "/api/raid-hub/panel", handler: postPanel, area: "settings" },
    { method: "DELETE", path: "/api/raid-hub/panel", handler: deletePanel, area: "settings" },
    { method: "PUT", path: "/api/raid-hub/links", handler: putLinks, area: "settings" },
    { method: "PUT", path: "/api/raid-hub/features", handler: putFeatures, area: "settings" },
];

module.exports = { routes };
