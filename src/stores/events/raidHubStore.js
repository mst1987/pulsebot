// Shared raid hubs: one raider organizer (availabilityPanel.js) for several raid
// categories of one server, posted in any channel. The PuG server runs several
// raid categories with one WCL account and one set of links — one hub for all
// of them instead of a panel per category. The per-category panels stay as they
// are (availabilityStore.js); a hub never changes them.
//
// `data/settings/raidHubs.json` = { hubs: [hub] }
//
//   hub = { id ("h" + 12 hex, the ref in the customIds `availability:<x>:<id>`),
//           guildId (the server it belongs to — every right and every click checks
//           it), name (the heading "Raid hub · <name>"), categoryIds (picked when
//           it is created or edited; a new category never joins by itself, one
//           that is gone drops out of the panel quietly), links ([{ label, url,
//           emoji? }] as availabilityStore.checkLinks), features ({ key: false }
//           as availabilityStore.FEATURE_KEYS, a missing key = on), channelId,
//           messageId, postedAt, postedBy, hash (the posted message and the
//           fingerprint of what it shows; "" while it is not posted),
//           createdAt, createdBy }
const { settingsPath } = require("../../config/paths");
const { createJsonStore } = require("../jsonStore");
const { newId, isSnowflake } = require("../../utils/ids");
const { checkLinks, readLinks, readFeatures, mergeFeatures, FEATURE_KEYS } = require("./availabilityStore");

/** How many hubs one server may have, how many categories one hub, the longest name. */
const MAX_HUBS = 10;
const MAX_CATEGORIES = 10;
const NAME_MAX = 60;
/** The ref of a hub: "h" and 12 hex characters — never a category's snowflake. */
const HUB_ID = /^h[0-9a-f]{12}$/;

const plainObject = (value) => (value && typeof value === "object" && !Array.isArray(value) ? value : {});
const str = (v) => String(v === undefined || v === null ? "" : v).trim();

const store = createJsonStore({
    file: settingsPath("raidHubs.json"),
    defaults: () => ({ hubs: [] }),
    normalize: (data) => ({
        hubs: Array.isArray(data && data.hubs) ? data.hubs.filter((h) => h && HUB_ID.test(str(h.id)) && str(h.guildId)) : [],
    }),
});

/** Tests point the store at a file of their own; null = the default again. */
const useFile = store.useFile;

/** Whether a customId part names a hub (and not a category). */
const isHubId = (value) => HUB_ID.test(str(value));

/** A hub as handed out: every field there, links and switches read back. */
function view(hub) {
    return {
        id: str(hub.id),
        guildId: str(hub.guildId),
        name: str(hub.name),
        categoryIds: (Array.isArray(hub.categoryIds) ? hub.categoryIds : []).map(str).filter(Boolean),
        links: readLinks(hub.links),
        features: readFeatures(hub.features, FEATURE_KEYS),
        channelId: str(hub.channelId),
        messageId: str(hub.messageId),
        postedAt: Number(hub.postedAt) || 0,
        postedBy: str(hub.postedBy),
        hash: str(hub.hash),
        createdAt: Number(hub.createdAt) || 0,
        createdBy: str(hub.createdBy),
    };
}

/** Every hub, of one server when `guildId` is given, in the order they were created. */
function listHubs(guildId = "") {
    const gid = str(guildId);
    return store.read().hubs.filter((h) => !gid || str(h.guildId) === gid).map(view);
}

/** One hub, or null. */
function getHub(id) {
    const hit = store.read().hubs.find((h) => str(h.id) === str(id));
    return hit ? view(hit) : null;
}

/** The hub whose posted message this is, or null. */
function hubOfMessage(messageId) {
    const mid = str(messageId);
    if (!mid) return null;
    const hit = store.read().hubs.find((h) => str(h.messageId) === mid);
    return hit ? view(hit) : null;
}

/** Name and categories checked: `{ value: { name, categoryIds } }` or `{ error }` (German, the orga reads it). */
function checkFields({ name, categoryIds } = {}) {
    const cleanName = str(name);
    if (!cleanName) return { error: "Bitte einen Namen angeben." };
    if ([...cleanName].length > NAME_MAX) return { error: `Der Name ist zu lang (höchstens ${NAME_MAX} Zeichen).` };
    const ids = [...new Set((Array.isArray(categoryIds) ? categoryIds : []).map(str).filter(Boolean))];
    if (!ids.length) return { error: "Bitte mindestens eine Kategorie wählen." };
    if (ids.length > MAX_CATEGORIES) return { error: `Höchstens ${MAX_CATEGORIES} Kategorien je Zentrale.` };
    if (ids.some((id) => !isSnowflake(id))) return { error: "Unbekannte Kategorie." };
    return { value: { name: cleanName, categoryIds: ids } };
}

/** A new hub of a server. `{ hub }` or `{ error }`. */
function createHub(input = {}, { by = "", now = Date.now() } = {}) {
    const guildId = str(input.guildId);
    if (!guildId) return { error: "Kein Server gewählt." };
    const checked = checkFields(input);
    if (checked.error) return checked;
    const data = store.read();
    if (data.hubs.filter((h) => str(h.guildId) === guildId).length >= MAX_HUBS) return { error: `Höchstens ${MAX_HUBS} Zentralen je Server.` };
    const hub = {
        id: `h${newId(6)}`, guildId, ...checked.value, links: [], features: {},
        channelId: "", messageId: "", postedAt: 0, postedBy: "", hash: "", createdAt: now, createdBy: str(by),
    };
    data.hubs.push(hub);
    store.write(data);
    return { hub: view(hub) };
}

/** Change a hub with `fn(hub)` (which may return `{ error }`); `{ hub }`, `{ error }` or null when it is gone. */
function change(id, fn) {
    const data = store.read();
    const hit = data.hubs.find((h) => str(h.id) === str(id));
    if (!hit) return null;
    const result = fn(hit);
    if (result && result.error) return result;
    store.write(data);
    return { hub: view(hit) };
}

/** A new name and categories. `{ hub }`, `{ error }` or null. */
function updateHub(id, input = {}) {
    const checked = checkFields(input);
    if (checked.error) return checked;
    return change(id, (hub) => Object.assign(hub, checked.value));
}

/** Replace the links (availabilityStore.checkLinks). `{ hub }`, `{ error }` or null. */
function setHubLinks(id, list) {
    const checked = checkLinks(list);
    if (checked.error) return checked;
    return change(id, (hub) => { hub.links = checked.value; });
}

/** Switch sections (only the keys given change, only `false` is stored). `{ hub }`, `{ error }` or null. */
function setHubFeatures(id, input) {
    return change(id, (hub) => {
        const map = { [hub.id]: plainObject(hub.features) };
        const result = mergeFeatures(map, hub.id, input, FEATURE_KEYS);
        if (result.error) return result;
        hub.features = map[hub.id] || {};
        return null;
    });
}

/** Remember the posted message (replaces an earlier one). The hub, or null. */
function setHubPanel(id, { channelId, messageId, postedBy = "", hash = "" } = {}, { now = Date.now() } = {}) {
    const result = change(id, (hub) => Object.assign(hub, {
        channelId: str(channelId), messageId: str(messageId), postedBy: str(postedBy), postedAt: now, hash: str(hash),
    }));
    return result ? result.hub : null;
}

/** Note that the hub's message now shows the content with this `hash`; false without a message. */
function markHubDrawn(id, hash) {
    const data = store.read();
    const hit = data.hubs.find((h) => str(h.id) === str(id));
    if (!hit || !str(hit.messageId)) return false;
    hit.hash = str(hash);
    store.write(data);
    return true;
}

/** Forget the posted message (taken down or deleted in Discord). The hub as it was, or null. */
function clearHubPanel(id) {
    const before = getHub(id);
    if (!before || !before.messageId) return null;
    change(id, (hub) => Object.assign(hub, { channelId: "", messageId: "", postedAt: 0, postedBy: "", hash: "" }));
    return before;
}

/** Remove a hub. The removed hub, or null. */
function deleteHub(id) {
    const data = store.read();
    const hit = data.hubs.find((h) => str(h.id) === str(id));
    if (!hit) return null;
    data.hubs = data.hubs.filter((h) => h !== hit);
    store.write(data);
    return view(hit);
}

module.exports = {
    MAX_HUBS, MAX_CATEGORIES, NAME_MAX, isHubId, useFile,
    listHubs, getHub, hubOfMessage, createHub, updateHub, deleteHub,
    setHubLinks, setHubFeatures, setHubPanel, markHubDrawn, clearHubPanel,
};
