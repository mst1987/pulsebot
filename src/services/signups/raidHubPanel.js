// A shared raid hub (stores/events/raidHubStore.js): the raider organizer of
// several raid categories of one server in one message — for a server with
// many raid categories but one place to look (the PuG server). It is the same
// Components V2 message as a category's panel (utils/signup/organizerPanel.js),
// with one line per category under "Next raid" and the hub's id instead of a
// category in every button (`availability:<x>:h<12 hex>`, answered by
// commands/signup/availability.js).
//
// The categories are the ones the orga picked when creating or editing the
// hub; a new category never joins by itself. Only the raid categories of the
// hub's server count (services/categories/categoryGuild.js decides the server,
// as for every category): one deleted or moved away drops out of the message
// without a word. The guild bank section only shows while all of them play
// one game version.
//
// Language: the categories' language when they all speak the same one, else
// the server's (as the raid overview decides it). Redrawn with the category
// panels — the same fingerprint (`hash`) and five-minute sweep
// (availabilityPanel.startPanelRefresh), and on a change of the server language.
// A deleted message is forgotten (onHubMessageDeleted), like a raid overview
// placed by hand: the orga posts it again from the web.
const hubStore = require("../../stores/events/raidHubStore");
const discord = require("../discord/discord");
const settingsStore = require("../../stores/settings/settingsStore");
const { categoryLang, serverLang } = require("../discord/botLanguage");
const { organizerPayload } = require("../../utils/signup/organizerPanel");
const { guildBankChannelId } = require("../../utils/signup/guildBankPost");
const { categoryContext, categoryState, idsOnServer } = require("../categories/categoryGuild");
const { mainVersionFor } = require("../versions/mainVersion");
const { nextRaidSummary } = require("./organizer");
const { payloadHash } = require("../../utils/signup/organizerPanel");
const { appEmojiMap } = require("../discord/appEmojis");
const logger = require("../../logger");

const str = (v) => String(v === undefined || v === null ? "" : v).trim();

/** The raid categories (`config.categoryIds`) the bot keeps, as a set. */
function raidCategorySet(cfg) {
    return new Set((Array.isArray(cfg && cfg.categoryIds) ? cfg.categoryIds : []).map(str).filter(Boolean));
}

/**
 * The hub's categories that still count, in the hub's order: raid categories
 * the bot keeps whose server is the hub's by the same rule as everywhere else
 * (categoryGuild.js: live first, the snapshot only as a proof, then the stored
 * records) and that are not proven deleted. Any other one drops out silently.
 * `ctx` is categoryContext(cfg) - pass it when asking several times, it reads
 * the servers and stores once.
 */
function hubCategories(hub, cfg, ctx = null) {
    if (!hub) return [];
    const raid = raidCategorySet(cfg);
    const context = ctx || categoryContext(cfg);
    const ids = (hub.categoryIds || []).map(str).filter((id) => raid.has(id));
    return idsOnServer(ids, str(hub.guildId), context).filter((id) => categoryState(id, context).state !== "missing");
}

/**
 * Whether a hub may offer the guild bank: only while all its categories play the
 * same game version (each category's own, mainVersionFor) - with mixed versions
 * it would be unclear whose bank a request means, so the section is left out.
 */
function hubOneVersion(categoryIds, cfg) {
    return new Set((categoryIds || []).map((categoryId) => mainVersionFor({ categoryId, config: cfg }))).size === 1;
}

/** The hub's language: the one its categories share, else the server's. */
function hubLang(hub, categoryIds, cfg) {
    const langs = new Set(categoryIds.map((id) => categoryLang(id, cfg, hub.guildId)));
    return langs.size === 1 ? [...langs][0] : serverLang(cfg, hub.guildId);
}

/** Discord's names of the raid categories on the hub's server: id → name. */
function categoryNames(guildId) {
    try {
        return new Map((discord.listCategories(guildId) || []).map((c) => [str(c.id), c.name]));
    } catch {
        // the bot is offline: the lines go without names until the next redraw
        return new Map();
    }
}

/** The hub's game versions are the categories' own — the command reads them; here only the message. */
function currentHubPayload(hub, cfg, { now = Date.now(), ctx = null } = {}) {
    const categoryIds = hubCategories(hub, cfg, ctx);
    const names = categoryNames(hub.guildId);
    return organizerPayload({
        ref: hub.id,
        hubName: hub.name,
        lang: hubLang(hub, categoryIds, cfg),
        nextRaids: categoryIds.map((id) => {
            const next = nextRaidSummary(id, { now });
            return { categoryName: names.get(id) || "", startTime: next ? next.startTime : 0, attending: next ? next.attending : 0 };
        }),
        links: hub.links,
        features: hub.features,
        emojis: appEmojiMap(),
        // like a category's panel: shown while the server has its guild bank channel set - and
        // only while all the hub's categories play one game version
        guildBank: !!guildBankChannelId(cfg, hub.guildId) && hubOneVersion(categoryIds, cfg),
    });
}

/**
 * Post a hub into a channel of its server and drop its earlier message. The
 * channel must live on the hub's server (Discord's own answer decides).
 * @returns {Promise<{ hub?: object, url?: string, error?: string }>}
 */
async function postHub({ hubId, channelId, by = "", config } = {}) {
    const hub = hubStore.getHub(hubId);
    if (!hub) return { error: "Unbekannte Raid-Zentrale." };
    const channel = str(channelId);
    if (!channel) return { error: "Kein Kanal gewählt." };
    const cfg = config || settingsStore.getConfig();
    const payload = currentHubPayload(hub, cfg);
    let posted;
    try {
        // the channel must live on the hub's server (discord.assertChannelGuild)
        posted = await discord.postPayload(channel, payload, { guildId: hub.guildId });
    } catch (e) {
        if (e && e.code === "wrong_guild") return { error: "Der Kanal liegt auf einem anderen Server.", code: "other_server" };
        return { error: `Die Raid-Zentrale konnte nicht gepostet werden: ${(e && e.message) || e}` };
    }
    if (hub.messageId && hub.messageId !== posted.messageId) await discord.deleteMessage(hub.channelId, hub.messageId);
    const saved = hubStore.setHubPanel(hub.id, { channelId: posted.channelId, messageId: posted.messageId, postedBy: by, hash: payloadHash(payload) });
    return { hub: saved, url: posted.url };
}

/** Take a hub's message down (best-effort), the hub stays. Returns the hub as it was, or null. */
async function removeHub(hubId) {
    const before = hubStore.clearHubPanel(hubId);
    if (before && before.messageId) await discord.deleteMessage(before.channelId, before.messageId);
    return before;
}

/** Delete a hub and its message. Returns the deleted hub or null. */
async function deleteHub(hubId) {
    const hub = hubStore.deleteHub(hubId);
    if (hub && hub.messageId) await discord.deleteMessage(hub.channelId, hub.messageId);
    return hub;
}

// Hubs whose edit failed and were said so once (a deleted channel would fill the log every five minutes).
const warned = new Set();

/**
 * Redraw the posted hubs in place: all of them, with `onlyStale` only those
 * whose fingerprint changed, with `hubId` only that one. Never throws.
 * @returns {Promise<{ edited: number, failed: number, unchanged: number }>}
 */
async function refreshHubs({ config, onlyStale = false, hubId = "", now = Date.now() } = {}) {
    const cfg = config || settingsStore.getConfig();
    const out = { edited: 0, failed: 0, unchanged: 0 };
    const hubs = hubStore.listHubs().filter((hub) => hub.messageId && (!hubId || hub.id === str(hubId)));
    if (!hubs.length) return out;
    // one look at the servers and stores for every hub of this sweep
    const ctx = categoryContext(cfg);
    for (const hub of hubs) {
        try {
            const payload = currentHubPayload(hub, cfg, { now, ctx });
            const hash = payloadHash(payload);
            if (onlyStale && hub.hash === hash) {
                out.unchanged += 1;
                continue;
            }
            await discord.editPayload(hub.channelId, hub.messageId, payload);
            hubStore.markHubDrawn(hub.id, hash);
            warned.delete(hub.id);
            out.edited += 1;
        } catch (e) {
            out.failed += 1;
            if (!warned.has(hub.id)) logger.warn(`[availability] raid hub ${hub.id}: ${(e && e.message) || e}`);
            warned.add(hub.id);
        }
    }
    return out;
}

/** A message was deleted in Discord: a hub's is forgotten. Returns the hub's id or "". */
function onHubMessageDeleted(messageId) {
    const hub = hubStore.hubOfMessage(messageId);
    if (!hub) return "";
    hubStore.clearHubPanel(hub.id);
    return hub.id;
}

module.exports = { hubCategories, hubOneVersion, hubLang, currentHubPayload, postHub, removeHub, deleteHub, refreshHubs, onHubMessageDeleted };
