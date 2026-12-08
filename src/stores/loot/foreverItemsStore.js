// The WoW Forever item file of the Gear Finder (docs/gear-finder.md): built locally by
// scripts/forever-items/build.js from the game client, uploaded by a full admin in the web
// (POST /api/system/forever-items) and kept under data/forever-items.json:
//
//   { format: 3, build, game, uploadedAt, uploadedBy, count, items: [item] }
//
// The file is ~4 MB and only ever replaced as a whole, so it is cached and read through peek():
// the cached document itself, deep-frozen, never copied. Item data never goes into the repo.
const { createJsonStore } = require("../jsonStore");
const { dataPath } = require("../../config/paths");

const FORMAT = 3;
// A real build has ~13000 items; fewer than this is a broken or partial file.
const MIN_ITEMS = 1001;

const store = createJsonStore({
    file: dataPath("forever-items.json"),
    defaults: () => null,
    normalize: (d) => (d && d.format === FORMAT && Array.isArray(d.items) ? d : null),
    cache: true,
    space: 0,
});

const isNum = (v) => typeof v === "number" && Number.isFinite(v);

/** Why an item of an upload is no item, or "" when it is one. */
function itemProblem(item) {
    if (!item || typeof item !== "object") return "kein Objekt";
    if (!Number.isInteger(item.id) || item.id <= 0) return "id fehlt";
    if (!item.name || typeof item.name.en !== "string" || !item.name.en) return "name.en fehlt";
    if (typeof item.slot !== "string") return "slot fehlt";
    for (const key of ["cls", "sub", "ilvl", "q"]) if (!isNum(item[key])) return `${key} fehlt`;
    return "";
}

/**
 * Checks an uploaded document (already parsed). Returns `{ ok: true }` or
 * `{ ok: false, code, message }` with a German message for the admin.
 */
function validateUpload(doc) {
    if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
        return { ok: false, code: "bad_format", message: "Die Datei ist kein Item-Dokument." };
    }
    if (doc.format !== FORMAT) {
        return { ok: false, code: "bad_format", message: `Format ${FORMAT} erwartet, die Datei hat ${JSON.stringify(doc.format)}.` };
    }
    if (typeof doc.build !== "string" || !doc.build.trim()) {
        return { ok: false, code: "bad_format", message: "Der Build fehlt." };
    }
    if (!Array.isArray(doc.items)) return { ok: false, code: "bad_format", message: "Die Item-Liste fehlt." };
    if (doc.items.length < MIN_ITEMS) {
        return { ok: false, code: "too_few", message: `Nur ${doc.items.length} Items, erwartet mehr als ${MIN_ITEMS - 1}.` };
    }
    for (let i = 0; i < doc.items.length; i += 1) {
        const problem = itemProblem(doc.items[i]);
        if (problem) return { ok: false, code: "bad_item", message: `Item Nr. ${i + 1}: ${problem}.` };
    }
    return { ok: true };
}

/** Replaces the file (atomically) with a checked document; returns the stored header. */
function saveUpload(doc, { by = "", now = Date.now() } = {}) {
    const out = {
        format: FORMAT,
        build: doc.build.trim(),
        game: typeof doc.game === "string" ? doc.game : "",
        uploadedAt: now,
        uploadedBy: String(by || ""),
        count: doc.items.length,
        items: doc.items,
    };
    store.write(out);
    return { count: out.count, build: out.build, uploadedAt: out.uploadedAt };
}

/** The stored document, deep-frozen and not copied - never change it; null without a file. */
function peekData() {
    return store.peek();
}

/** What the admin page shows: `{ present, count, build, uploadedAt, uploadedBy }`. */
function status() {
    const doc = peekData();
    if (!doc) return { present: false, count: 0, build: null, uploadedAt: null, uploadedBy: null };
    return { present: true, count: doc.count, build: doc.build, uploadedAt: doc.uploadedAt, uploadedBy: doc.uploadedBy };
}

// id -> item per peeked document; a new upload is a new document and gets a new index.
const indexes = new WeakMap();

/** The item with this id (frozen, from the cache), or null. */
function itemById(id) {
    const doc = peekData();
    if (!doc) return null;
    let index = indexes.get(doc);
    if (!index) {
        index = new Map(doc.items.map((item) => [item.id, item]));
        indexes.set(doc, index);
    }
    return index.get(Number(id)) || null;
}

module.exports = { validateUpload, saveUpload, peekData, status, itemById, FORMAT, MIN_ITEMS, store };
