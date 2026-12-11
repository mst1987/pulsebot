// Own raid pictures per instance (Systemstatus › Raidbilder): one JPEG or PNG
// per instance id under data/raid-art/, uploaded by a super admin. They replace
// Blizzard's zone art (embedLook.raidArtUrl) wherever a raid picture is shown,
// and give the WoW Forever raids a picture at all — Blizzard has none for them.
//
// The pictures live only on the server (data/ is git-ignored and backed up),
// never in the repo. The public route /raid-art/<instanceId> serves them
// (web/http/pageRoutes.js); the url carries `?v=<mtime>` so a new upload is not
// hidden by a cache.
//
// `artVersion` is asked for every message that shows a raid picture, so the
// store keeps a small index id → mtime in memory: filled once from the folder,
// updated by save and delete. Nothing else writes the folder.
const fs = require("fs");
const path = require("path");
const { dataPath } = require("../../config/paths");
const { instanceById } = require("../../config/gameVersions");

const DEFAULT_DIR = dataPath("raid-art");
let dir = DEFAULT_DIR;
let index = null;

/** Largest upload: the pictures are built to about 900 KB, the proxy lets 1 MB through. */
const MAX_BYTES = 1024 * 1024;

const TYPES = [
    { ext: "jpg", mime: "image/jpeg" },
    { ext: "png", mime: "image/png" },
];
const ID_SHAPE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The picture type of a buffer by its first bytes (not by what the upload claims), or null. */
function sniffArt(buf) {
    if (!Buffer.isBuffer(buf) || buf.length < 8) return null;
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return TYPES[0];
    if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return TYPES[1];
    return null;
}

/** Whether an id names a known instance — the only names that ever become a file. */
function isArtId(id) {
    const s = String(id || "");
    return ID_SHAPE.test(s) && Boolean(instanceById(s));
}

function fileOf(id, type) {
    return path.join(dir, `${id}.${type.ext}`);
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
        const m = /^(.+)\.(jpg|png)$/.exec(name);
        if (!m || !isArtId(m[1])) continue;
        try {
            const mtime = Math.floor(fs.statSync(path.join(dir, name)).mtimeMs);
            const type = TYPES.find((t) => t.ext === m[2]);
            const prev = index.get(m[1]);
            if (!prev || mtime > prev.mtime) index.set(m[1], { mtime, type });
        } catch {
            // vanished meanwhile
        }
    }
    return index;
}

/** When the picture of an instance was stored (ms), 0 for none. Cheap: from the index. */
function artVersion(id) {
    if (!isArtId(id)) return 0;
    const hit = loadIndex().get(String(id));
    return hit ? hit.mtime : 0;
}

/** The stored picture of an instance: `{ buffer, mime, mtime }` or null. */
function readArt(id) {
    if (!isArtId(id)) return null;
    const hit = loadIndex().get(String(id));
    if (!hit) return null;
    try {
        return { buffer: fs.readFileSync(fileOf(id, hit.type)), mime: hit.type.mime, mtime: hit.mtime };
    } catch {
        index.delete(String(id));
        return null;
    }
}

/** All stored pictures as `{ [instanceId]: mtime }`. */
function listArt() {
    const out = {};
    for (const [id, hit] of loadIndex()) out[id] = hit.mtime;
    return out;
}

/** Stores an uploaded picture. Returns `{ ok: true, mime, mtime }` or `{ code, error }`. */
function saveArt(id, buffer) {
    if (!isArtId(id)) return { code: "invalid", error: "Unbekannte Instanz." };
    if (!Buffer.isBuffer(buffer) || !buffer.length) return { code: "invalid", error: "Keine Datei erhalten." };
    if (buffer.length > MAX_BYTES) return { code: "too_large", error: "Das Bild ist größer als 1 MB." };
    const type = sniffArt(buffer);
    if (!type) return { code: "invalid", error: "Nur JPG oder PNG." };
    fs.mkdirSync(dir, { recursive: true });
    const target = fileOf(id, type);
    const tmp = `${target}.tmp`;
    fs.writeFileSync(tmp, buffer);
    // new picture in place first, then drop the one of the other type: a failed rename keeps the old picture
    fs.renameSync(tmp, target);
    for (const t of TYPES) if (t !== type) fs.rmSync(fileOf(id, t), { force: true });
    const mtime = Math.floor(fs.statSync(target).mtimeMs);
    loadIndex().set(String(id), { mtime, type });
    return { ok: true, mime: type.mime, mtime };
}

/** Removes the picture of an instance. True when there was one. */
function deleteArt(id) {
    if (!isArtId(id)) return false;
    let had = false;
    for (const t of TYPES) {
        const file = fileOf(id, t);
        if (fs.existsSync(file)) { fs.rmSync(file, { force: true }); had = true; }
    }
    loadIndex().delete(String(id));
    return had;
}

/** Tests: point the store at another folder (default: data/raid-art) and forget the index. */
function useDir(next) {
    dir = next || DEFAULT_DIR;
    index = null;
}

module.exports = { MAX_BYTES, sniffArt, isArtId, artVersion, readArt, listArt, saveArt, deleteArt, useDir };
