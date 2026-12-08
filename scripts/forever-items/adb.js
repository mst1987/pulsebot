// The WoW client's hotfix cache `Cache/ADB/<locale>/DBCache.bin` ("XFTH"), read only.
//
// File: magic "XFTH", version u32, build u32, then (version >= 8) a 32-byte hash = 44 header bytes.
// Only the versions in HEAD_SIZE are read; any other one stops the build (the layout is unknown).
// Entry: 32-byte head - magic "XFTH", regionId i32, pushId i32, uniqueId u32, tableHash u32, recordId u32,
// dataSize i32, status u8 + 3 padding - then `dataSize` bytes of the row in WoWDBDefs field order.
// Status 1 = valid row, 2 = removed, 3 = invalid (the server does not know the id), 4 = not public.
// Per (table, id) the entry with the highest pushId counts; only status 1 sets a row, status 2 deletes it.

const MAGIC = 0x48544658; // "XFTH" little-endian

// Header bytes per known file version (the 1.60.1 client writes 9).
const HEAD_SIZE = new Map([[9, 44]]);

// Table hashes, matched by content against the wago CSVs of build 1.60.1.71309 (docs/gear-finder.md).
const TABLE = {
    ItemSparse: 0x919be54e,
    Item: 0x50238ec2,
    ItemEffect: 0x4002a5b1,
    ItemXItemEffect: 0x00cb674f,
    ItemModifiedAppearance: 0xe491ac55,
    ItemAppearance: 0x42261b89,
    SpellName: 0x46c66698,
    Spell: 0xe111669e,
    SpellEffect: 0xf04238a5,
    SpellMisc: 0xc603ee28,
};

// Fixed row sizes of the tables without strings. A different size means the layout changed with a new
// client build - the decoders would read garbage, so the build stops instead.
const ROW_SIZE = {
    ItemEffect: 24,
    ItemXItemEffect: 8,
    ItemModifiedAppearance: 25,
    ItemAppearance: 17,
    SpellEffect: 136,
    SpellMisc: 119,
};

/** Parses a DBCache.bin buffer: `{ version, build, entries: [{ region, push, unique, table, id, status, data }] }`. */
function readAdb(buffer) {
    if (buffer.length < 12 || buffer.readUInt32LE(0) !== MAGIC) throw new Error("Keine DBCache.bin (XFTH-Kopf fehlt).");
    const version = buffer.readUInt32LE(4);
    const build = buffer.readUInt32LE(8);
    if (!HEAD_SIZE.has(version)) throw new Error(`DBCache.bin: unbekannte Version ${version} (bekannt: ${[...HEAD_SIZE.keys()].join(", ")}).`);
    if (buffer.length < HEAD_SIZE.get(version)) throw new Error("DBCache.bin: Kopf ist abgeschnitten.");
    let offset = HEAD_SIZE.get(version);
    const entries = [];
    while (offset + 32 <= buffer.length) {
        if (buffer.readUInt32LE(offset) !== MAGIC) throw new Error(`DBCache.bin: kaputter Eintrag bei Byte ${offset}.`);
        const size = buffer.readInt32LE(offset + 24);
        if (size < 0 || offset + 32 + size > buffer.length) throw new Error(`DBCache.bin: Eintrag bei Byte ${offset} ist abgeschnitten.`);
        entries.push({
            region: buffer.readInt32LE(offset + 4),
            push: buffer.readInt32LE(offset + 8),
            unique: buffer.readUInt32LE(offset + 12),
            table: buffer.readUInt32LE(offset + 16),
            id: buffer.readUInt32LE(offset + 20),
            status: buffer[offset + 28],
            data: buffer.subarray(offset + 32, offset + 32 + size),
        });
        offset += 32 + size;
    }
    if (offset !== buffer.length) throw new Error(`DBCache.bin: Eintrag bei Byte ${offset} ist abgeschnitten.`);
    return { version, build, entries };
}

/** The entry that counts per id of one table: the highest pushId (a later entry wins a tie). */
function latestEntries(entries, hash) {
    const last = new Map();
    for (const entry of entries) {
        if (entry.table !== hash) continue;
        const prev = last.get(entry.id);
        if (!prev || entry.push >= prev.push) last.set(entry.id, entry);
    }
    return [...last.values()];
}

/**
 * Applies the hotfixes of one table to `map` (id -> row): status 1 sets `decode(data, id)`, status 2 deletes,
 * 3 and 4 change nothing. `rowSize` (optional) is checked against every valid row first.
 * Returns `{ upserted, removed, ignored }`.
 */
function overlay(entries, hash, map, decode, { name = "", rowSize = 0 } = {}) {
    const counts = { upserted: 0, removed: 0, ignored: 0 };
    for (const entry of latestEntries(entries, hash)) {
        if (entry.status === 1) {
            if (rowSize && entry.data.length !== rowSize) {
                throw new Error(`DBCache.bin: ${name || hash.toString(16)} hat ${entry.data.length} statt ${rowSize} Byte je Zeile - Layout geändert, Generator anpassen.`);
            }
            map.set(entry.id, decode(entry.data, entry.id));
            counts.upserted++;
        } else if (entry.status === 2) {
            if (map.delete(entry.id)) counts.removed++;
        } else {
            counts.ignored++;
        }
    }
    return counts;
}

module.exports = { readAdb, latestEntries, overlay, TABLE, ROW_SIZE, MAGIC, HEAD_SIZE };
