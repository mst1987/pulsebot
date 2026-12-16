// Model sprites of the raid plan stage (docs/raidplan/models.md): per model a folder data/raidplan-models/<key>/ with
// 8 view directions 0.png..7.png and a meta.json, rendered from the WoW Forever client by
// scripts/forever-models/build.js and uploaded by a super admin. The pictures are made from Blizzard's files, so they
// live only on the server (data/ is git-ignored and backed up), never in the repo.
//
// Keys: `boss-<WCL encounter id>`, `mob-<NPC id>`, `display-<CreatureDisplayInfo id>`. Nothing but such a key and
// one of the nine file names ever becomes a path. The public route /rp-model/<key>/<dir>.png serves the pictures
// (web/http/pageRoutes.js) with `?v=<version>` so a new upload is not hidden by a cache.
//
// The list is asked for by every stage, so the store keeps a small index key -> { v, meta } in memory: filled once
// from the folder, updated by save and delete. Nothing else writes the folder.
const fs = require("fs");
const path = require("path");
const { dataPath } = require("../../config/paths");

const DEFAULT_DIR = dataPath("raidplan-models");
let dir = DEFAULT_DIR;
let index = null;

/** Largest sprite: the 256 px renders are about 50 KB. */
const MAX_PNG_BYTES = 512 * 1024;
/** Largest meta.json: the build script writes about 600 bytes. */
const MAX_META_BYTES = 16 * 1024;
/** View directions of a model: 0 = facing the viewer, then clockwise in 45 degree steps. */
const DIRECTIONS = 8;

const KEY_SHAPE = /^(?:boss|mob|display)-[1-9]\d{0,8}$/;
const FILE_SHAPE = /^(?:[0-7]\.png|meta\.json)$/;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Whether a key has the shape of a model key. */
function isModelKey(key) {
    return KEY_SHAPE.test(String(key || ""));
}

/** Whether a name is one of the files of a model (`0.png`..`7.png`, `meta.json`). */
function isModelFile(name) {
    return FILE_SHAPE.test(String(name || ""));
}

function folderOf(key) {
    return path.join(dir, key);
}

const finite = (n, min, max) => typeof n === "number" && Number.isFinite(n) && n >= min && n <= max;

/**
 * The checked meta of a model from the text of its meta.json, or null. Only what the stage reads is checked; the rest
 * (ids, sources, build) is kept as it came.
 */
function parseMeta(text) {
    let meta;
    try {
        // editors on Windows like to save UTF-8 with a BOM, which JSON.parse refuses
        meta = JSON.parse(String(text).replace(/^\uFEFF/, ""));
    } catch {
        return null;
    }
    if (!meta || typeof meta !== "object" || Array.isArray(meta)) return null;
    if (!finite(meta.height, 0.01, 500)) return null;
    if (!Number.isInteger(meta.dirs) || meta.dirs < 1 || meta.dirs > DIRECTIONS) return null;
    const size = meta.size || {};
    if (!Number.isInteger(size.width) || !Number.isInteger(size.height) || !finite(size.width, 1, 4096) || !finite(size.height, 1, 4096)) return null;
    const foot = meta.foot || {};
    if (!finite(foot.x, 0, size.width) || !finite(foot.y, 0, size.height)) return null;
    return meta;
}

/** What the index keeps of one model folder: the newest mtime of its files and its meta (null without a valid one). */
function scanFolder(key) {
    let names;
    try {
        names = fs.readdirSync(folderOf(key));
    } catch {
        return null;
    }
    let v = 0;
    let meta = null;
    for (const name of names) {
        if (!isModelFile(name)) continue;
        try {
            const file = path.join(folderOf(key), name);
            v = Math.max(v, Math.floor(fs.statSync(file).mtimeMs));
            if (name === "meta.json") meta = parseMeta(fs.readFileSync(file, "utf8"));
        } catch {
            // vanished meanwhile
        }
    }
    return v ? { v, meta } : null;
}

function loadIndex() {
    if (index) return index;
    index = new Map();
    let names;
    try {
        names = fs.readdirSync(dir);
    } catch {
        return index;
    }
    for (const name of names) {
        if (!isModelKey(name)) continue;
        const hit = scanFolder(name);
        if (hit) index.set(name, hit);
    }
    return index;
}

/**
 * Every model with a valid meta.json as `{ [key]: { v, height, dirs, size, foot } }`: `v` the version for `?v=`,
 * `height` in yards, `size` the picture size in px and `foot` the point (px from the top left) that stands on the floor.
 */
function listModels() {
    const out = {};
    for (const [key, hit] of loadIndex()) {
        if (!hit.meta) continue;
        const { height, dirs, size, foot } = hit.meta;
        out[key] = { v: hit.v, height, dirs, size: { width: size.width, height: size.height }, foot: { x: foot.x, y: foot.y } };
    }
    return out;
}

/** One stored file of a model: `{ buffer, mtime }` or null. */
function readModelFile(key, name) {
    if (!isModelKey(key) || !isModelFile(name)) return null;
    try {
        const file = path.join(folderOf(key), name);
        return { buffer: fs.readFileSync(file), mtime: Math.floor(fs.statSync(file).mtimeMs) };
    } catch {
        return null;
    }
}

/** Stores one uploaded file of a model. Returns `{ ok: true, v }` or `{ code, error }`. */
function saveModelFile(key, name, buffer) {
    if (!isModelKey(key)) return { code: "invalid", error: "Unbekannter Modell-Schlüssel." };
    if (!isModelFile(name)) return { code: "invalid", error: "Erlaubt sind 0.png bis 7.png und meta.json." };
    if (!Buffer.isBuffer(buffer) || !buffer.length) return { code: "invalid", error: "Keine Datei erhalten." };
    const isMeta = name === "meta.json";
    if (buffer.length > (isMeta ? MAX_META_BYTES : MAX_PNG_BYTES)) {
        return { code: "too_large", error: isMeta ? "meta.json ist größer als 16 KB." : "Das Bild ist größer als 512 KB." };
    }
    let meta = null;
    if (isMeta) {
        meta = parseMeta(buffer.toString("utf8"));
        if (!meta) return { code: "invalid", error: "meta.json ist ungültig (height, dirs, size, foot)." };
    } else if (buffer.length < 8 || !buffer.subarray(0, 8).equals(PNG_MAGIC)) {
        return { code: "invalid", error: "Nur PNG." };
    }
    fs.mkdirSync(folderOf(key), { recursive: true });
    const target = path.join(folderOf(key), name);
    const tmp = `${target}.tmp`;
    fs.writeFileSync(tmp, buffer);
    fs.renameSync(tmp, target);
    const mtime = Math.floor(fs.statSync(target).mtimeMs);
    const prev = loadIndex().get(key);
    // a new picture without a new meta keeps the old meta; the version always moves forward
    const v = Math.max(mtime, prev ? prev.v + 1 : 0);
    index.set(key, { v, meta: isMeta ? meta : (prev ? prev.meta : null) });
    return { ok: true, v };
}

/** Removes all files of a model. True when there were any. */
function deleteModel(key) {
    if (!isModelKey(key)) return false;
    const folder = folderOf(key);
    const had = fs.existsSync(folder);
    if (had) fs.rmSync(folder, { recursive: true, force: true });
    loadIndex().delete(key);
    return had;
}

/** Tests: point the store at another folder (default: data/raidplan-models) and forget the index. */
function useDir(next) {
    dir = next || DEFAULT_DIR;
    index = null;
}

module.exports = {
    MAX_PNG_BYTES, MAX_META_BYTES, DIRECTIONS, isModelKey, isModelFile, parseMeta, listModels, readModelFile, saveModelFile, deleteModel, useDir,
};
