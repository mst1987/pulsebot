// Synthetic inputs for the forever-raidart tests: BLTE chunks, CASC files (encoding, root, index, build info),
// WDC5 tables, BLP2 textures and a whole made-up client folder. No game files in the repo.

const fs = require("fs");
const path = require("path");
const { salsa20 } = require("../../../scripts/forever-raidart/salsa20");
const { STORAGE } = require("../../../scripts/forever-raidart/db2");

/** Key name hex (as BLTE reports it) -> the 8 bytes stored in the chunk. */
const nameBytes = (hex) => Buffer.from(hex, "hex").reverse();

const plainChunk = (data) => Buffer.concat([Buffer.from("N"), data]);

/** An 'E' chunk: `inner` (a whole chunk, e.g. plainChunk) encrypted with `key` for chunk `index`. */
function encryptedChunk(inner, keyName, key, { index = 0, iv = Buffer.from([1, 2, 3, 4]) } = {}) {
    const nonce = Buffer.alloc(8);
    iv.copy(nonce);
    for (let i = 0; i < 4; i++) nonce[i] ^= (index >>> (i * 8)) & 0xff;
    return Buffer.concat([Buffer.from("E"), Buffer.from([8]), nameBytes(keyName), Buffer.from([iv.length]), iv, Buffer.from("S"), salsa20(key, nonce, inner)]);
}

/** BLTE container; `chunks`: [{ data: encoded chunk, size: decoded size }]. `headerless` for one chunk without table. */
function blte(chunks, { headerless = false } = {}) {
    const head = Buffer.alloc(8);
    head.write("BLTE", 0, "latin1");
    if (headerless) return Buffer.concat([head, chunks[0].data]);
    const table = Buffer.alloc(4 + 24 * chunks.length);
    table[0] = 0x0f;
    table.writeUIntBE(chunks.length, 1, 3);
    chunks.forEach((c, i) => {
        table.writeUInt32BE(c.data.length, 4 + 24 * i);
        table.writeUInt32BE(c.size, 8 + 24 * i);
    });
    head.writeUInt32BE(8 + table.length, 4);
    return Buffer.concat([head, table, ...chunks.map((c) => c.data)]);
}

/** One plain BLTE chunk around `data`. */
const plainBlte = (data) => blte([{ data: plainChunk(data), size: data.length }]);

/** Encoding file with one 1 KB page: `entries` = [[ckey hex, ekey hex]] (16-byte keys). */
function encodingFile(entries) {
    const head = Buffer.alloc(22);
    head.write("EN", 0, "latin1");
    head[2] = 1;
    head[3] = 16;
    head[4] = 16;
    head.writeUInt16BE(1, 5);
    head.writeUInt16BE(1, 7);
    head.writeUInt32BE(1, 9);
    head.writeUInt32BE(0, 13);
    const espec = Buffer.from("n\0", "latin1");
    head.writeUInt32BE(espec.length, 18);
    const pageTable = Buffer.alloc(32);
    const page = Buffer.alloc(1024);
    let p = 0;
    for (const [ckey, ekey] of entries) {
        page[p] = 1;
        page.writeUIntBE(100, p + 1, 5);
        Buffer.from(ckey, "hex").copy(page, p + 6);
        Buffer.from(ekey, "hex").copy(page, p + 22);
        p += 38;
    }
    return Buffer.concat([head, espec, pageTable, page]);
}

/**
 * Root file (MFST). `blocks` = [{ locale, content, files: [[fdid, ckey hex]] }] with ascending fdids.
 * `version` 1 (old 12-byte header) or 2 (0x18 header, 17-byte block heads). Name hashes are left out.
 */
function rootFile(blocks, { version = 1 } = {}) {
    const NO_NAME_HASH = 0x10000000;
    const parts = [];
    if (version >= 2) {
        const head = Buffer.alloc(0x18);
        head.write("TSFM", 0, "latin1");
        head.writeUInt32LE(0x18, 4);
        head.writeUInt32LE(version, 8);
        parts.push(head);
    } else {
        const head = Buffer.alloc(12);
        head.write("TSFM", 0, "latin1");
        head.writeUInt32LE(1000, 4);
        parts.push(head);
    }
    for (const b of blocks) {
        const content = (b.content || 0) | NO_NAME_HASH;
        const n = b.files.length;
        let head;
        if (version >= 2) {
            head = Buffer.alloc(17);
            head.writeUInt32LE(n, 0);
            head.writeUInt32LE(b.locale, 4);
            head.writeUInt32LE(content >>> 0, 8); // the parser ORs both content words and the extra byte
            head.writeUInt32LE(0, 12);
            head[16] = 0;
        } else {
            head = Buffer.alloc(12);
            head.writeUInt32LE(n, 0);
            head.writeUInt32LE(content >>> 0, 4);
            head.writeUInt32LE(b.locale, 8);
        }
        const deltas = Buffer.alloc(4 * n);
        let prev = -1;
        b.files.forEach(([fdid], i) => {
            deltas.writeInt32LE(fdid - prev - 1, 4 * i);
            prev = fdid;
        });
        parts.push(head, deltas, ...b.files.map(([, ckey]) => Buffer.from(ckey, "hex")));
    }
    return Buffer.concat(parts);
}

/** Local index file (version 7): `entries` = [{ ekey hex, archive, offset, size }]. */
function indexFile(entries, { version = 7, offsetBits = 30 } = {}) {
    const head = Buffer.alloc(0x28);
    head.writeUInt32LE(0x10, 0);
    head.writeUInt16LE(version, 8);
    head[12] = 4;
    head[13] = 5;
    head[14] = 9;
    head[15] = offsetBits;
    head.writeUInt32LE(entries.length * 18, 0x20);
    const body = Buffer.alloc(entries.length * 18);
    entries.forEach((e, i) => {
        const p = i * 18;
        Buffer.from(e.ekey, "hex").copy(body, p, 0, 9);
        body.writeUIntBE(e.archive * 2 ** offsetBits + e.offset, p + 9, 5);
        body.writeUInt32LE(e.size, p + 14);
    });
    return Buffer.concat([head, body]);
}

/**
 * WDC5 table. `fields`: storage infos [{ type, offsetBits, sizeBits, additional, v1, v2, v3 }], `records`: one
 * Buffer per row (all `recordSize` long), `ids`: id list (empty = ids inline at `idIndex`; flag 0x4 follows it
 * unless `flags` is given), `copies`: [[new, src]].
 * `sectionKey`: hex key name (then the section counts as encrypted), `zeroBody`: write the records as zeros.
 */
function wdc5({ fields, records, ids = [], copies = [], idIndex = 0, pallet = Buffer.alloc(0), common = Buffer.alloc(0), sectionKey = null, zeroBody = false, flags = ids.length ? 0x4 : 0 }) {
    const recordSize = records.length ? records[0].length : 4;
    const head = Buffer.alloc(204);
    head.write("WDC5", 0, "latin1");
    head.writeUInt32LE(records.length, 136);
    head.writeUInt32LE(fields.length, 140);
    head.writeUInt32LE(recordSize, 144);
    head.writeUInt16LE(flags, 172);
    head.writeUInt16LE(idIndex, 174);
    head.writeUInt32LE(fields.length, 176);
    head.writeUInt32LE(fields.length * 24, 188);
    head.writeUInt32LE(common.length, 192);
    head.writeUInt32LE(pallet.length, 196);
    head.writeUInt32LE(1, 200);
    const fieldStructure = Buffer.alloc(4 * fields.length);
    const storage = Buffer.alloc(24 * fields.length);
    fields.forEach((f, i) => {
        storage.writeUInt16LE(f.offsetBits, i * 24);
        storage.writeUInt16LE(f.sizeBits, i * 24 + 2);
        storage.writeUInt32LE(f.additional || 0, i * 24 + 4);
        storage.writeUInt32LE(f.type, i * 24 + 8);
        storage.writeUInt32LE(f.v1 || 0, i * 24 + 12);
        storage.writeUInt32LE(f.v2 || 0, i * 24 + 16);
        storage.writeUInt32LE(f.v3 || 0, i * 24 + 20);
    });
    const section = Buffer.alloc(40);
    const fileOffset = 204 + 40 + fieldStructure.length + storage.length + pallet.length + common.length;
    if (sectionKey) nameBytes(sectionKey).copy(section, 0);
    section.writeUInt32LE(fileOffset, 8);
    section.writeUInt32LE(records.length, 12);
    section.writeUInt32LE(ids.length * 4, 24);
    section.writeUInt32LE(copies.length, 36);
    const recordBytes = Buffer.concat(records);
    const idList = Buffer.alloc(ids.length * 4);
    ids.forEach((id, i) => idList.writeUInt32LE(id, i * 4));
    const copyTable = Buffer.alloc(copies.length * 8);
    copies.forEach(([to, from], i) => {
        copyTable.writeUInt32LE(to, i * 8);
        copyTable.writeUInt32LE(from, i * 8 + 4);
    });
    const body = Buffer.concat([recordBytes, idList, copyTable]);
    return Buffer.concat([head, section, fieldStructure, storage, pallet, common, zeroBody ? Buffer.alloc(body.length) : body]);
}

/** A WDC5 table of byte-aligned plain fields: `widths` in bytes, `rows` = [[id, [values]]] (numbers or Buffers). */
function plainTable(widths, rows, opts = {}) {
    let offset = 0;
    const fields = widths.map((w) => {
        const f = { type: STORAGE.NONE, offsetBits: offset * 8, sizeBits: w * 8 };
        offset += w;
        return f;
    });
    const records = rows.map(([, values]) => {
        const rec = Buffer.alloc(offset);
        let p = 0;
        values.forEach((v, i) => {
            if (Buffer.isBuffer(v)) v.copy(rec, p);
            else rec.writeUInt32LE(v, p);
            p += widths[i];
        });
        return rec;
    });
    return wdc5({ fields, records, ids: rows.map(([id]) => id), flags: 0x4, ...opts });
}

/** BLP2 texture. `compression` 1 palette / 2 DXT / 3 ARGB8888; `pixels`: the first mip level bytes. */
function blp({ width, height, compression, alphaDepth = 0, alphaType = 0, pixels, palette = Buffer.alloc(1024) }) {
    const head = Buffer.alloc(148);
    head.write("BLP2", 0, "latin1");
    head.writeUInt32LE(1, 4);
    head[8] = compression;
    head[9] = alphaDepth;
    head[10] = alphaType;
    head.writeUInt32LE(width, 12);
    head.writeUInt32LE(height, 16);
    head.writeUInt32LE(148 + 1024, 20);
    head.writeUInt32LE(pixels.length, 84);
    return Buffer.concat([head, palette, pixels]);
}

/** ARGB8888 BLP filled with one BGRA colour. */
function solidBlp(width, height, [r, g, b, a = 255]) {
    const pixels = Buffer.alloc(width * height * 4);
    for (let i = 0; i < width * height; i++) pixels.set([b, g, r, a], i * 4);
    return blp({ width, height, compression: 3, alphaDepth: 8, pixels });
}

// The number goes first: index files only keep the first 9 bytes of a key.
const hex16 = (n) => n.toString(16).padStart(8, "0") + "0".repeat(24);

/**
 * Writes a made-up client folder to `dir`: `.build.info`, build config, one index and data.000 holding the
 * encoding file, the root file and `files` (Map fdid -> BLTE buffer). Returns `{ dir, buildKey }`.
 */
function writeClient(dir, files, { product = "wowf", version = "1.60.1.71346", rootVersion = 1 } = {}) {
    const blobs = [];
    const fileList = [];
    let n = 1;
    for (const [fdid, data] of files) {
        const ckey = hex16(0x1000 + n);
        const ekey = hex16(0x2000 + n);
        n++;
        fileList.push([fdid, ckey]);
        blobs.push({ ekey, data, ckey });
    }
    fileList.sort((a, b) => a[0] - b[0]);
    const rootCkey = hex16(0x3001);
    const rootEkey = hex16(0x3002);
    blobs.push({ ekey: rootEkey, ckey: rootCkey, data: plainBlte(rootFile([{ locale: 0x2, files: fileList }], { version: rootVersion })) });
    const encodingEkey = hex16(0x4001);
    blobs.push({ ekey: encodingEkey, data: plainBlte(encodingFile(blobs.filter((b) => b.ckey).map((b) => [b.ckey, b.ekey]))) });

    const dataDir = path.join(dir, "Data", "data");
    fs.mkdirSync(dataDir, { recursive: true });
    const parts = [];
    const entries = [];
    let offset = 0;
    for (const b of blobs) {
        const local = Buffer.concat([Buffer.alloc(30), b.data]);
        entries.push({ ekey: b.ekey, archive: 0, offset, size: local.length });
        parts.push(local);
        offset += local.length;
    }
    fs.writeFileSync(path.join(dataDir, "data.000"), Buffer.concat(parts));
    fs.writeFileSync(path.join(dataDir, "0000000001.idx"), indexFile(entries));
    fs.writeFileSync(path.join(dataDir, "0000000000.idx"), indexFile([]));

    const buildKey = "abcd" + "0".repeat(28);
    const configDir = path.join(dir, "Data", "config", "ab", "cd");
    fs.mkdirSync(configDir, { recursive: true });
    fs.writeFileSync(path.join(configDir, buildKey), `# Build Configuration\nroot = ${rootCkey}\nencoding = ${hex16(0x4000)} ${encodingEkey}\n`);
    fs.writeFileSync(path.join(dir, ".build.info"), `Branch!STRING:0|Build Key!HEX:16|Version!STRING:0|Product!STRING:0\neu|${buildKey}|${version}|${product}\n`);
    return { dir, buildKey };
}

module.exports = { nameBytes, plainChunk, encryptedChunk, blte, plainBlte, encodingFile, rootFile, indexFile, wdc5, plainTable, blp, solidBlp, writeClient, hex16 };
