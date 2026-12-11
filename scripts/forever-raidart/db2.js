// Minimal reader for client tables in the WDC5 format (DB2), enough for tables of plain numbers: field storage
// none / bitpacked / common data / pallet (array) / signed bitpacked, id list, copy table, encrypted sections.
// Strings and offset-map ("sparse") tables are not supported - the reader throws instead of returning garbage.
//
// An encrypted section (section header with a TACT key name) is stored zero-filled by the client as long as the
// key is unknown; with the key, BLTE decoding has already produced the plain bytes. A section that is still all
// zero is reported in `encrypted` and skipped.

const HEADER_SIZE = 204;
const SECTION_SIZE = 40;
const STORAGE = { NONE: 0, BITPACKED: 1, COMMON: 2, PALLET: 3, PALLET_ARRAY: 4, BITPACKED_SIGNED: 5 };

/** Reads `bits` (<= 32) bits starting at bit `offset` of `buf` (little-endian bit order). */
function readBits(buf, offset, bits) {
    let value = 0;
    for (let i = 0; i < bits; i++) {
        const bit = offset + i;
        if (buf[bit >> 3] & (1 << (bit & 7))) value += 2 ** i;
    }
    return value;
}

function parseHeader(buf) {
    const magic = buf.toString("latin1", 0, 4);
    if (magic !== "WDC5") throw new Error(`DB2: Format ${magic} wird nicht unterstützt (nur WDC5).`);
    let p = 136;
    const u32 = () => { const v = buf.readUInt32LE(p); p += 4; return v; };
    const h = { recordCount: u32(), fieldCount: u32(), recordSize: u32(), stringTableSize: u32(), tableHash: u32(), layoutHash: u32(), minId: u32(), maxId: u32(), locale: u32() };
    h.flags = buf.readUInt16LE(p);
    h.idIndex = buf.readUInt16LE(p + 2);
    p += 4;
    Object.assign(h, { totalFieldCount: u32(), bitpackedDataOffset: u32(), lookupColumnCount: u32(), fieldStorageInfoSize: u32(), commonDataSize: u32(), palletDataSize: u32(), sectionCount: u32() });
    return h;
}

/**
 * Parses a WDC5 buffer. Returns `{ header, rows: Map id -> [field values], encrypted: [{ key, records }] }`.
 * A field value is a number, or an array of numbers for pallet arrays and wide "none" fields (bytes then).
 * The id is the row key. With an id list (the usual case) the fields do not contain it; otherwise it stays in
 * its inline position `header.idIndex`. `requireIdList` refuses tables without an id list (flag 0x4): callers that
 * read fields by fixed position would otherwise read shifted fields without noticing.
 */
function parseDb2(buf, { keyName = (hash) => hash, requireIdList = false } = {}) {
    const h = parseHeader(buf);
    if (h.flags & 0x1) throw new Error("DB2: Offset-Map-Tabellen werden nicht unterstützt.");
    if (requireIdList && !(h.flags & 0x4)) {
        throw new Error(`DB2: Tabelle hat keine ID-Liste (ID inline an Feld ${h.idIndex}) - die Feldpositionen wären verschoben.`);
    }
    let p = HEADER_SIZE;
    const sections = [];
    for (let i = 0; i < h.sectionCount; i++, p += SECTION_SIZE) {
        sections.push({
            key: buf.subarray(p, p + 8),
            fileOffset: buf.readUInt32LE(p + 8),
            recordCount: buf.readUInt32LE(p + 12),
            stringTableSize: buf.readUInt32LE(p + 16),
            idListSize: buf.readUInt32LE(p + 24),
            relationshipDataSize: buf.readUInt32LE(p + 28),
            offsetMapIdCount: buf.readUInt32LE(p + 32),
            copyTableCount: buf.readUInt32LE(p + 36),
        });
    }
    p += 4 * h.fieldCount; // field structure (size, offset) - the storage info below has everything needed
    const fields = [];
    for (let i = 0; i < h.fieldStorageInfoSize / 24; i++, p += 24) {
        fields.push({
            offsetBits: buf.readUInt16LE(p),
            sizeBits: buf.readUInt16LE(p + 2),
            additional: buf.readUInt32LE(p + 4),
            type: buf.readUInt32LE(p + 8),
            v1: buf.readUInt32LE(p + 12),
            v2: buf.readUInt32LE(p + 16),
            v3: buf.readUInt32LE(p + 20),
        });
    }
    const palletStart = p;
    const commonStart = palletStart + h.palletDataSize;
    let palletPos = palletStart;
    let commonPos = commonStart;
    for (const f of fields) {
        if (f.type === STORAGE.PALLET || f.type === STORAGE.PALLET_ARRAY) {
            f.pallet = palletPos;
            palletPos += f.additional;
        } else if (f.type === STORAGE.COMMON) {
            f.common = new Map();
            for (let q = commonPos; q < commonPos + f.additional; q += 8) f.common.set(buf.readUInt32LE(q), buf.readUInt32LE(q + 4));
            commonPos += f.additional;
        } else if (f.type > STORAGE.BITPACKED_SIGNED) {
            throw new Error(`DB2: unbekannter Speichertyp ${f.type}.`);
        }
    }

    const rows = new Map();
    const encrypted = [];
    for (const s of sections) {
        const recordsStart = s.fileOffset;
        const idStart = recordsStart + s.recordCount * h.recordSize + s.stringTableSize;
        const copyStart = idStart + s.idListSize;
        const hasKey = s.key.some((b) => b !== 0);
        if (hasKey) {
            const body = buf.subarray(recordsStart, copyStart + s.copyTableCount * 8);
            if (body.every((b) => b === 0)) {
                encrypted.push({ key: keyName(s.key), records: s.recordCount });
                continue;
            }
        }
        for (let r = 0; r < s.recordCount; r++) {
            const rec = buf.subarray(recordsStart + r * h.recordSize, recordsStart + (r + 1) * h.recordSize);
            const values = fields.map((f, fi) => fieldValue(buf, rec, f, fi, null));
            const id = s.idListSize ? buf.readUInt32LE(idStart + r * 4) : values[h.idIndex];
            // Common-data fields depend on the id: resolve them now.
            fields.forEach((f, fi) => { if (f.type === STORAGE.COMMON) values[fi] = f.common.has(id) ? f.common.get(id) : f.v1; });
            rows.set(id, values);
        }
        for (let c = 0; c < s.copyTableCount; c++) {
            const newId = buf.readUInt32LE(copyStart + c * 8);
            const source = rows.get(buf.readUInt32LE(copyStart + c * 8 + 4));
            if (!source) continue;
            const copy = source.slice();
            if (!s.idListSize) copy[h.idIndex] = newId;
            rows.set(newId, copy);
        }
    }
    return { header: h, rows, encrypted };
}

function fieldValue(buf, rec, f) {
    switch (f.type) {
        case STORAGE.NONE: {
            if (f.sizeBits <= 32) return readBits(rec, f.offsetBits, f.sizeBits);
            const start = f.offsetBits >> 3;
            return [...rec.subarray(start, start + (f.sizeBits >> 3))];
        }
        case STORAGE.BITPACKED:
            return readBits(rec, f.offsetBits, f.v2);
        case STORAGE.BITPACKED_SIGNED: {
            const v = readBits(rec, f.offsetBits, f.v2);
            return v >= 2 ** (f.v2 - 1) ? v - 2 ** f.v2 : v;
        }
        case STORAGE.PALLET: {
            const index = readBits(rec, f.offsetBits, f.v2);
            return buf.readUInt32LE(f.pallet + index * 4);
        }
        case STORAGE.PALLET_ARRAY: {
            const index = readBits(rec, f.offsetBits, f.v2);
            const out = [];
            for (let i = 0; i < f.v3; i++) out.push(buf.readUInt32LE(f.pallet + (index * f.v3 + i) * 4));
            return out;
        }
        default:
            return 0; // common data: resolved by id in parseDb2
    }
}

module.exports = { parseDb2, parseHeader, readBits, STORAGE, HEADER_SIZE };
