// Read-only access to the local CASC storage of an installed WoW client (`<client>/Data`). Chain:
// .build.info (product row) -> build config (Data/config/xx/yy/<build key>) -> encoding file (content key ->
// encoding key) -> root file (FileDataID -> content key) -> local indices (Data/data/*.idx: encoding key ->
// archive, offset) -> Data/data/data.### (30-byte local header + BLTE). Files are only ever opened for reading.

const fs = require("fs");
const path = require("path");
const { decodeBlte } = require("./blte");

/** Parses `.build.info` (pipe-separated, header "Name!TYPE:size"); returns one object per row. */
function parseBuildInfo(text) {
    const lines = text.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith("#"));
    const head = lines[0].split("|").map((h) => h.split("!")[0]);
    return lines.slice(1).map((line) => {
        const cells = line.split("|");
        return Object.fromEntries(head.map((h, i) => [h, cells[i] || ""]));
    });
}

/** Parses a key/value config (build config): `name = a b` -> { name: ["a", "b"] }. */
function parseConfig(text) {
    const out = {};
    for (const line of text.split(/\r?\n/)) {
        const m = /^([\w-]+)\s*=\s*(.*)$/.exec(line.trim());
        if (m) out[m[1]] = m[2].trim().split(/\s+/);
    }
    return out;
}

/**
 * Parses one local index file (version 7): returns entries `{ key: 9-byte hex, archive, offset, size }`.
 * Header 0x18 bytes (hash size/hash, version, bucket, field sizes), padded to 0x20, then entries size/hash and
 * 18-byte entries: 9-byte encoding key, 5-byte big-endian archive/offset (offset in the low `offsetBits`), u32 LE size.
 */
function parseIndex(buffer) {
    const version = buffer.readUInt16LE(8);
    if (version !== 7) throw new Error(`Index: unbekannte Version ${version}.`);
    const sizeBytes = buffer[12];
    const offsetBytes = buffer[13];
    const keyBytes = buffer[14];
    const offsetBits = buffer[15];
    if (sizeBytes !== 4 || offsetBytes !== 5 || keyBytes !== 9) throw new Error("Index: unerwartete Feldgrößen.");
    const entriesSize = buffer.readUInt32LE(0x20);
    const start = 0x28;
    const entrySize = keyBytes + offsetBytes + sizeBytes;
    const entries = [];
    for (let p = start; p + entrySize <= start + entriesSize && p + entrySize <= buffer.length; p += entrySize) {
        const packed = buffer.readUIntBE(p + keyBytes, offsetBytes);
        const split = 2 ** offsetBits;
        entries.push({
            key: buffer.toString("hex", p, p + keyBytes),
            archive: Math.floor(packed / split),
            offset: packed % split,
            size: buffer.readUInt32LE(p + keyBytes + offsetBytes),
        });
    }
    return entries;
}

/**
 * Parses the encoding file: Map content key (hex) -> first encoding key (hex), plus file sizes.
 * Header "EN", version, key sizes, page sizes (KB, u16 BE), page counts (u32 BE), ESpec block size; then the
 * ESpec strings, the CE page table (first key + MD5 per page) and the CE pages.
 */
function parseEncoding(buffer) {
    if (buffer.length < 22 || buffer.toString("latin1", 0, 2) !== "EN") throw new Error("Encoding: Kopf fehlt.");
    const ckeySize = buffer[3];
    const ekeySize = buffer[4];
    const pageSize = buffer.readUInt16BE(5) * 1024;
    const pageCount = buffer.readUInt32BE(9);
    const especSize = buffer.readUInt32BE(18);
    let p = 22 + especSize + pageCount * (ckeySize + 16);
    const needed = p + pageCount * pageSize;
    if (needed > buffer.length) throw new Error(`Encoding: Datei ist abgeschnitten (${buffer.length} von ${needed} Byte).`);
    const map = new Map();
    for (let page = 0; page < pageCount; page++, p += pageSize) {
        let q = p;
        const end = p + pageSize;
        while (q + 6 + ckeySize <= end) {
            const count = buffer[q];
            if (count === 0) break;
            const ckey = buffer.toString("hex", q + 6, q + 6 + ckeySize);
            const ekey = buffer.toString("hex", q + 6 + ckeySize, q + 6 + ckeySize + ekeySize);
            map.set(ckey, ekey);
            q += 6 + ckeySize + count * ekeySize;
        }
    }
    return map;
}

const LOCALE_ENUS = 0x2;
const CONTENT_LOW_VIOLENCE = 0x80;
const CONTENT_NO_NAME_HASH = 0x10000000;

/**
 * Parses the root file in the MFST format (magic "TSFM" on disk): Map FileDataID -> content key (hex).
 * Prefers enUS / all-locale entries and skips low-violence variants. Supports header versions 1 and 2.
 */
function parseRoot(buffer) {
    if (buffer.toString("latin1", 0, 4) !== "TSFM") throw new Error("Root: nur das MFST-Format wird unterstützt.");
    let p;
    let version = 0;
    const second = buffer.readUInt32LE(4);
    if (second === 0x18 || second === 0x14) {
        version = buffer.readUInt32LE(8);
        p = second;
    } else {
        p = 12;
    }
    const map = new Map();
    while (p + 12 <= buffer.length) {
        const count = buffer.readUInt32LE(p);
        let content;
        let locale;
        if (version >= 2) {
            locale = buffer.readUInt32LE(p + 4);
            content = (buffer.readUInt32LE(p + 8) | buffer.readUInt32LE(p + 12) | (buffer[p + 16] << 17)) >>> 0;
            p += 17;
        } else {
            content = buffer.readUInt32LE(p + 4);
            locale = buffer.readUInt32LE(p + 8);
            p += 12;
        }
        const deltas = p;
        const ckeys = deltas + 4 * count;
        p = ckeys + 16 * count + ((content & CONTENT_NO_NAME_HASH) ? 0 : 8 * count);
        if (p > buffer.length) throw new Error("Root: Block ist abgeschnitten.");
        const wanted = (locale & LOCALE_ENUS) && !(content & CONTENT_LOW_VIOLENCE);
        let fdid = -1;
        for (let i = 0; i < count; i++) {
            fdid += 1 + buffer.readInt32LE(deltas + 4 * i);
            if (wanted || !map.has(fdid)) map.set(fdid, buffer.toString("hex", ckeys + 16 * i, ckeys + 16 * i + 16));
        }
    }
    return map;
}

/** Opens the local storage of `product` under `clientDir`. `keys`: TACT keys for encrypted chunks. */
function openCasc(clientDir, product, { keys = new Map(), log = () => {} } = {}) {
    const info = parseBuildInfo(fs.readFileSync(path.join(clientDir, ".build.info"), "utf8")).find((row) => row.Product === product);
    if (!info) throw new Error(`.build.info: Produkt ${product} fehlt.`);
    const dataDir = path.join(clientDir, "Data");
    const buildKey = info["Build Key"];
    const buildConfig = parseConfig(fs.readFileSync(path.join(dataDir, "config", buildKey.slice(0, 2), buildKey.slice(2, 4), buildKey), "utf8"));

    // Newest index file per bucket (file name: 2 hex bucket + 8 hex version).
    const newest = new Map();
    for (const name of fs.readdirSync(path.join(dataDir, "data"))) {
        const m = /^([0-9a-f]{2})([0-9a-f]{8})\.idx$/i.exec(name);
        if (m && (!newest.has(m[1]) || newest.get(m[1]) < name)) newest.set(m[1], name);
    }
    const index = new Map();
    for (const name of newest.values()) {
        for (const e of parseIndex(fs.readFileSync(path.join(dataDir, "data", name)))) if (!index.has(e.key)) index.set(e.key, e);
    }
    log(`Index: ${index.size} Einträge aus ${newest.size} Dateien`);

    const handles = new Map();
    function readRaw(ekey) {
        const e = index.get(ekey.slice(0, 18));
        if (!e) return null;
        if (!handles.has(e.archive)) handles.set(e.archive, fs.openSync(path.join(dataDir, "data", `data.${String(e.archive).padStart(3, "0")}`), "r"));
        const buf = Buffer.alloc(e.size);
        const read = fs.readSync(handles.get(e.archive), buf, 0, e.size, e.offset);
        if (read !== e.size || e.size < 30) {
            throw new Error(`CASC: data.${String(e.archive).padStart(3, "0")} bei Offset ${e.offset} zu kurz gelesen (${read} von ${e.size} Byte) - Client-Daten unvollständig?`);
        }
        return buf.subarray(30); // local header: reversed key (16), size u32, flags u16, checksums (2 x u32)
    }
    function readEkey(ekey, opts = {}) {
        const raw = readRaw(ekey);
        if (!raw) throw new Error(`CASC: Datei ${ekey} liegt nicht lokal vor.`);
        return decodeBlte(raw, { keys, ...opts });
    }

    function close() {
        for (const fd of handles.values()) fs.closeSync(fd);
        handles.clear();
    }

    let encoding;
    let root;
    try {
        if (!buildConfig.encoding || !buildConfig.encoding[1]) throw new Error(`CASC: Build-Config ${buildKey} ohne encoding-Eintrag.`);
        if (!buildConfig.root || !buildConfig.root[0]) throw new Error(`CASC: Build-Config ${buildKey} ohne root-Eintrag.`);
        encoding = parseEncoding(readEkey(buildConfig.encoding[1]).data);
        log(`Encoding: ${encoding.size} Inhalte`);
        const rootEkey = encoding.get(buildConfig.root[0]);
        if (!rootEkey) throw new Error(`CASC: Root-Datei ${buildConfig.root[0]} fehlt im Encoding.`);
        root = parseRoot(readEkey(rootEkey).data);
        log(`Root: ${root.size} FileDataIDs`);
    } catch (err) {
        close();
        throw err;
    }

    /** Reads one file by FileDataID: `{ data, missing, used }`, or null when the client does not have it. */
    function readFile(fdid, opts = {}) {
        const ckey = root.get(fdid);
        if (!ckey) return null;
        const ekey = encoding.get(ckey);
        if (!ekey || !index.has(ekey.slice(0, 18))) return null;
        return readEkey(ekey, opts);
    }
    return { info, buildConfig, readFile, has: (fdid) => root.has(fdid), close };
}

module.exports = { parseBuildInfo, parseConfig, parseIndex, parseEncoding, parseRoot, openCasc };
