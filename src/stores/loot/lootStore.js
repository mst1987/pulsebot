const { settingsPath } = require("../../config/paths");
const { createJsonStore } = require("../jsonStore");
const { characterKey, enrichItemNames, needsLookup } = require("../../utils/loot/lootImport");
const { wowheadLink } = require("../../config/data/wowheadItemAliases");
const { describeReason } = require("../../utils/loot/lootReasons");
const { tokenTier } = require("../../config/data/tbcContent");
const { contentForLoot } = require("../../config/data/raidContent");
const { newId } = require("../../utils/ids");

// Imported loot lives as a single JSON file next to the other editable settings.
// Each entry is a normalized loot item (see utils/lootImport) tagged with the
// event it was awarded in, so the event-history and per-character pages can query
// it. Imports dedupe on (eventId, source, rawId) so re-importing the same log is
// idempotent.
//
// `deleted` holds the dedup keys of rows someone removed by hand. The sync tool
// re-sends the whole raid on every SavedVariables flush and an accepted session
// appends by itself, so without it a deleted row would be back minutes later.
const LOOT_FILE = settingsPath("loot.json");

// How many deleted keys to remember; the oldest go first. A key only matters
// while some export of that raid may still be imported again.
const MAX_DELETED = 5000;

const store = createJsonStore({
    file: LOOT_FILE,
    defaults: () => ({ items: [], deleted: [] }),
    normalize: (data) => ({
        items: Array.isArray(data.items) ? data.items : [],
        deleted: Array.isArray(data.deleted) ? data.deleted : [],
    }),
    // Read on every page that lists it: parsed once per change, not per call.
    cache: true,
});

function readState() {
    return store.read();
}

function readAll() {
    return readState().items;
}

function writeState(items, deleted) {
    store.write({ items, deleted: deleted.slice(-MAX_DELETED) });
}

function writeAll(items) {
    writeState(items, readState().deleted);
}

function dedupKey(item) {
    return `${item.eventId}::${item.source}::${item.rawId}`;
}

/**
 * Add a batch of normalized loot items to an event. Deduplicates against loot
 * already stored for that event (same source + rawId) and against rows removed
 * from it by hand, so a re-import only adds genuinely new rows. Returns
 * { added, skipped }.
 */
function addImport(eventId, items, meta = {}) {
    const id = String(eventId || "").trim();
    if (!id || !Array.isArray(items) || !items.length) return { added: 0, skipped: 0 };
    const { items: all, deleted } = readState();
    const seen = new Set(all.filter((it) => it.eventId === id).map(dedupKey));
    for (const key of deleted) seen.add(key);
    const now = Date.now();
    let added = 0;
    let skipped = 0;
    for (const item of items) {
        const enriched = {
            ...item,
            id: newId(),
            eventId: id,
            eventLabel: meta.eventLabel || "",
            categoryId: meta.categoryId || "",
            importedAt: now,
        };
        // The server a bucket without a raid was imported on (#919): such a
        // bucket would else count towards the first server (services/loot/lootServer.js).
        if (meta.guildId) enriched.guildId = String(meta.guildId);
        // The addon upload it came with: what taking back its assignment looks for (rowsOfUpload).
        if (meta.sessionId) enriched.sessionId = String(meta.sessionId);
        const key = dedupKey(enriched);
        if (seen.has(key)) { skipped += 1; continue; }
        seen.add(key);
        all.push(enriched);
        added += 1;
    }
    if (added) writeAll(all);
    return { added, skipped };
}

/**
 * What is derived from a stored row rather than stored on it, added on every
 * read so no consumer has to redo it:
 *   - the award reason bucket (see utils/lootReasons) — the raw `response` text
 *     stays untouched next to it,
 *   - the raid the item comes from, resolved by item id and therefore also
 *     available for Gargul rows, which carry no instance at all
 *     (see config/data/raidContent: TBC's table for a TBC raid, Forever's for a
 *     Forever raid - never the other one),
 *   - `boss`, from the same table: the one boss that drops the item, which
 *     also corrects an exporter's wrong boss (RCLC files a whole night under
 *     the last kill); the export's boss where the table is not sure,
 *   - `tokenTier`, set on the tier-set tokens ("t4"/"t5"/"t6"), else "".
 * Derived on read and not at import time on purpose: the content table grows
 * with every patch, and old imports have to profit from that without a
 * re-import.
 *
 * `opts.versionId` names the game version when the caller knows it (an inbox
 * upload); without it the version stored for the row's event, else TBC
 * (rowVersion - never the live main or category version). A number (an index
 * from `.map`) is ignored.
 */
function decorate(it, opts) {
    const given = opts && typeof opts === "object" && typeof opts.versionId === "string" ? opts.versionId : null;
    const versionId = given !== null ? given : rowVersion(it);
    const { contentId, boss } = contentForLoot(it, { versionId });
    return { ...it, ...describeReason(it), contentId, boss, tokenTier: tokenTier(it.itemName) };
}

/**
 * The game version of a stored row, by the same rule every loot view filters
 * with (characterVersions.eventVersion): the version stored for its event,
 * else LEGACY_VERSION (TBC). Never the live main or category version - a row
 * shown under TBC must get TBC's table even when the server now plays Forever.
 */
function rowVersion(it) {
    // Lazy: storedVersion reads the event store, which must not load with this store.
    const { storedVersionOf } = require("../../services/versions/storedVersion");
    const { LEGACY_VERSION } = require("../../config/gameVersions");
    return storedVersionOf(it && it.eventId) || LEGACY_VERSION;
}

/** decorate for a whole list, asking each event's version once. */
function decorateAll(rows) {
    const versions = new Map();
    return rows.map((it) => {
        const key = String(it.eventId || "");
        if (!versions.has(key)) versions.set(key, rowVersion(it));
        return decorate(it, { versionId: versions.get(key) });
    });
}

const byAwardedDesc = (a, b) => (b.awardedAt || 0) - (a.awardedAt || 0);

/** Every stored loot row, newest award first. */
function listAll() {
    return decorateAll(readAll()).sort(byAwardedDesc);
}

/**
 * The rows awarded in [sinceMs, untilMs) - the stored, frozen rows themselves
 * (peek), undecorated: nothing is copied, never change them. For a cheap look at
 * one week (services/setup/raidIdHistory.js).
 */
function itemsBetween(sinceMs, untilMs) {
    return store.peek().items.filter((it) => {
        const at = Number(it && it.awardedAt) || 0;
        return at >= sinceMs && at < untilMs;
    });
}

/** All loot for one event, newest award first. */
function listByEvent(eventId) {
    const id = String(eventId || "").trim();
    return decorateAll(readAll().filter((it) => it.eventId === id)).sort(byAwardedDesc);
}

/** All loot a character received (matched case-insensitively, realm-independent). */
function listByCharacter(character) {
    const key = characterKey(character);
    if (!key) return [];
    return decorateAll(readAll().filter((it) => it.characterKey === key)).sort(byAwardedDesc);
}

/**
 * Distinct events that have loot, with a count and the latest import time.
 * `categoryId` is the raid category the bucket is filed under — the first
 * non-empty one of its rows, same rule as `label`. It is "" for loot imported
 * without a Raid-Helper event, which is what setEventCategory() fixes.
 */
function eventsWithLoot() {
    const byEvent = new Map();
    for (const it of readAll()) {
        if (!byEvent.has(it.eventId)) {
            byEvent.set(it.eventId, { eventId: it.eventId, label: "", categoryId: "", guildId: "", count: 0, importedAt: 0, awardedAt: 0, sources: new Set() });
        }
        const e = byEvent.get(it.eventId);
        e.count += 1;
        e.importedAt = Math.max(e.importedAt, it.importedAt || 0);
        e.awardedAt = Math.max(e.awardedAt, it.awardedAt || 0);
        if (it.eventLabel && !e.label) e.label = it.eventLabel;
        if (it.categoryId && !e.categoryId) e.categoryId = it.categoryId;
        // the server a raidless bucket was imported on (#919)
        if (it.guildId && !e.guildId) e.guildId = it.guildId;
        if (it.source) e.sources.add(it.source);
    }
    return [...byEvent.values()]
        .map((e) => ({ ...e, sources: [...e.sources] }))
        .sort((a, b) => (b.importedAt || 0) - (a.importedAt || 0));
}

// The per-item fields the "Charaktere" tab's hover preview needs: enough to
// render icon + name + the award reason ("BiS", "Mainspec", …) without pulling
// the whole stored row (raw export payload, importer bookkeeping, …) into the
// /api/history response for every character.
function charLootPreview(it) {
    return {
        itemId: it.itemId || 0,
        itemName: it.itemName || "",
        itemIconUrl: it.itemIconUrl || "",
        // null (not 0) when Wowhead never resolved it — 0 is "poor" quality.
        itemQuality: typeof it.itemQuality === "number" ? it.itemQuality : null,
        itemLink: wowheadLink(it.itemLink),
        response: it.response || "",
        offspec: !!it.offspec,
        reason: it.reason || "",
        reasonLabel: it.reasonLabel || "",
        reasonTone: it.reasonTone || "",
        contentId: it.contentId || "",
        categoryId: it.categoryId || "",
        eventId: it.eventId || "",
        eventLabel: it.eventLabel || "",
        awardedAt: it.awardedAt || 0,
    };
}

/**
 * Distinct characters that received loot, with a count, most loot first, plus
 * the distinct raid categories (Discord category id, e.g. "Montagsraid",
 * "Pug") each got loot in — the join key for grouping/filtering the
 * "Charaktere" tab by raid type. Category names are resolved from live
 * Discord state by the caller (see apiRoutes/loot/history.js), same as
 * discord.listCategories() elsewhere — this store only ever sees ids.
 *
 * `items` carries each character's loot (newest award first) in the trimmed
 * shape above, so the tab can show what someone actually won on hover instead
 * of only how many pieces — no extra round trip per row.
 */
function characters(rows = listAll()) {
    const byChar = new Map();
    for (const it of rows) {
        const key = it.characterKey;
        if (!key) continue;
        if (!byChar.has(key)) byChar.set(key, { key, character: it.character, realm: it.realm || "", count: 0, categoryIds: new Set(), items: [] });
        const c = byChar.get(key);
        c.count += 1;
        c.items.push(charLootPreview(it));
        if (it.categoryId) c.categoryIds.add(it.categoryId);
    }
    return [...byChar.values()]
        .map((c) => ({
            ...c,
            categoryIds: [...c.categoryIds],
            items: c.items.sort((a, b) => (b.awardedAt || 0) - (a.awardedAt || 0)),
        }))
        .sort((a, b) => b.count - a.count || a.character.localeCompare(b.character));
}

/**
 * File every row of one loot bucket under a raid category (Discord category id),
 * or clear it again with an empty id. Returns how many rows changed.
 *
 * At import time the category comes from the Raid-Helper event's Discord
 * category — loot imported *without* an event (a manual bucket, see
 * apiRoutes/loot/history.js) has none and is therefore absent from every
 * category-grouped overview ("Charaktere", "Loot-Gründe"). This is how such a
 * bucket gets assigned afterwards. Stored on the rows rather than derived,
 * because there is no event to derive it from.
 */
function setEventCategory(eventId, categoryId) {
    const id = String(eventId || "").trim();
    if (!id) return 0;
    const category = String(categoryId || "").trim();
    const all = readAll();
    let updated = 0;
    for (const it of all) {
        if (it.eventId !== id || (it.categoryId || "") === category) continue;
        it.categoryId = category;
        updated += 1;
    }
    if (updated) writeAll(all);
    return updated;
}

/**
 * Remove single loot rows by their stored id. Returns how many were removed.
 *
 * The counterpart to clearEvent() for the everyday case of one wrong row — an
 * item the addon logged twice, one awarded to the wrong raider, a test entry —
 * where dropping the whole import and redoing it is far too coarse. The
 * deletion sticks: the row's dedup key is remembered, so neither the sync
 * tool's next upload nor a hand-pasted export of the same raid brings it back.
 */
function removeItems(ids) {
    const wanted = new Set(
        (Array.isArray(ids) ? ids : [ids]).map((id) => String(id || "").trim()).filter(Boolean),
    );
    if (!wanted.size) return 0;
    const { items: all, deleted } = readState();
    const gone = all.filter((it) => wanted.has(it.id));
    if (!gone.length) return 0;
    const known = new Set(deleted);
    const keys = gone.map(dedupKey).filter((key) => !known.has(key));
    writeState(all.filter((it) => !wanted.has(it.id)), [...deleted, ...keys]);
    return gone.length;
}

// Rows stored before they carried a sessionId share the moment their upload was
// accepted or appended; the inbox writes its decision within the same call.
const UPLOAD_WINDOW_MS = 2000;

/**
 * The stored rows an accepted addon upload brought into its raid. `link` is the
 * inbox's memory of that decision: { sessionId, eventId, at, lastAppendedAt }.
 * Rows without a sessionId (older imports) are found by their import time: the
 * last import right before the accept, resp. before the last append.
 */
function rowsOfUpload(link) {
    const eventId = String((link && link.eventId) || "");
    const sessionId = String((link && link.sessionId) || "");
    if (!eventId || !sessionId) return [];
    const rows = readState().items.filter((it) => it.eventId === eventId);
    const stamps = new Set();
    for (const at of [link.at, link.lastAppendedAt].map(Number).filter(Boolean)) {
        const near = rows.filter((it) => !it.sessionId && it.importedAt <= at && it.importedAt > at - UPLOAD_WINDOW_MS);
        if (near.length) stamps.add(Math.max(...near.map((it) => it.importedAt)));
    }
    return rows.filter((it) => (it.sessionId ? it.sessionId === sessionId : stamps.has(it.importedAt)));
}

/**
 * Take rows out of their event without remembering them as deleted - they go
 * back to the inbox and may return to the same raid. Returns how many left.
 */
function releaseItems(ids) {
    const wanted = new Set((ids || []).map(String));
    const all = readAll();
    const next = all.filter((it) => !wanted.has(it.id));
    if (next.length !== all.length) writeAll(next);
    return all.length - next.length;
}

/**
 * Remove all loot stored for an event. Returns how many rows were removed.
 * A clean slate: the keys of rows deleted one by one from it are forgotten as
 * well, so importing the raid again afterwards brings back all of it.
 */
function clearEvent(eventId) {
    const id = String(eventId || "").trim();
    const { items: all, deleted } = readState();
    const next = all.filter((it) => it.eventId !== id);
    const removed = all.length - next.length;
    const prefix = `${id}::`;
    const keep = deleted.filter((key) => !key.startsWith(prefix));
    if (removed || keep.length !== deleted.length) writeState(next, keep);
    return removed;
}

// What repairItemNames() can fill in, as one comparable string — a row counts
// as repaired when any of the three changed.
const itemMetaKey = (it) => `${it.itemName}|${it.itemIconUrl}|${it.itemQuality}`;

/**
 * Backfill itemName/itemIconUrl/itemQuality on stored rows that never got them —
 * records imported before icon (or quality) enrichment existed still show as
 * "Item <id>", or in the plain text colour instead of the item's own. Runs the
 * same Wowhead lookup as import-time enrichment and persists what it resolves,
 * so each missing id is fixed once instead of on every page view. Best-effort:
 * ids Wowhead doesn't know simply stay as they are. Returns how many rows gained
 * a name, an icon or a quality.
 */
async function repairItemNames() {
    const all = readAll();
    const missing = all.filter(needsLookup);
    if (!missing.length) return 0;
    const before = missing.map(itemMetaKey);
    // One lookup round per game version: each row asks the Wowhead section of
    // the event it is filed under (#750). Mutates the rows in place.
    const { versionOfImport } = require("../../services/loot/lootVersion");
    const byVersion = new Map();
    for (const it of missing) {
        const v = versionOfImport({ eventId: it.eventId, categoryId: it.categoryId });
        if (!byVersion.has(v)) byVersion.set(v, []);
        byVersion.get(v).push(it);
    }
    for (const [versionId, rows] of byVersion) await enrichItemNames(rows, { versionId });
    const repaired = missing.filter((it, i) => itemMetaKey(it) !== before[i]).length;
    if (repaired) writeAll(all);
    return repaired;
}

module.exports = {
    addImport, listAll, itemsBetween, listByEvent, listByCharacter, eventsWithLoot, characters, setEventCategory, removeItems, clearEvent, repairItemNames,
    rowsOfUpload, releaseItems,
    // Exported for the addon inbox, which shows loot that is not stored yet:
    // running it through the same decoration makes the preview look exactly like
    // the history it is about to become (reason badge, raid, tier).
    charLootPreview, decorate, LOOT_FILE, useFile: store.useFile,
};
