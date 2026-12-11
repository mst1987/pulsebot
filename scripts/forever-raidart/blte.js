// BLTE container of the CASC storage: "BLTE", header size u32 BE, then (header size > 0) flags u8, chunk count
// u24 BE and per chunk compressed size u32 BE, decompressed size u32 BE, MD5 (16). Each chunk starts with a mode
// byte: 'N' raw, 'Z' zlib, 'E' encrypted (key name, IV, type 'S' = Salsa20; the plain text is a chunk again).
// An encrypted chunk with an unknown key is not guessed: decodeBlte throws (or zero-fills with `missingKey: "zero"`,
// like the client does, and reports the chunk in `missing`).

const zlib = require("zlib");
const { salsa20 } = require("./salsa20");

const MAGIC = 0x424c5445; // "BLTE" big-endian

/** Key name of an 'E' chunk as the usual upper-case hex string of the u64 LE value ("FA505078126ACB3E"). */
function keyNameHex(bytes) {
    return Buffer.from(bytes).reverse().toString("hex").toUpperCase();
}

/** Splits a BLTE buffer into `[{ data, size }]` (encoded chunk bytes, decoded size or -1 if unknown). */
function chunksOf(buffer) {
    if (buffer.length < 8 || buffer.readUInt32BE(0) !== MAGIC) throw new Error("BLTE: Kopf fehlt.");
    const headerSize = buffer.readUInt32BE(4);
    if (headerSize === 0) return [{ data: buffer.subarray(8), size: -1 }];
    const count = buffer.readUIntBE(9, 3);
    const chunks = [];
    let table = 12;
    let offset = headerSize;
    for (let i = 0; i < count; i++) {
        const compressed = buffer.readUInt32BE(table);
        const size = buffer.readUInt32BE(table + 4);
        table += 24;
        if (offset + compressed > buffer.length) throw new Error(`BLTE: Chunk ${i} ist abgeschnitten.`);
        chunks.push({ data: buffer.subarray(offset, offset + compressed), size });
        offset += compressed;
    }
    return chunks;
}

function decodeChunk(data, index, keys, ctx) {
    const mode = String.fromCharCode(data[0]);
    if (mode === "N") return data.subarray(1);
    if (mode === "Z") return zlib.inflateSync(data.subarray(1));
    if (mode === "E") {
        let p = 1;
        const nameLength = data[p++];
        const name = keyNameHex(data.subarray(p, p + nameLength));
        p += nameLength;
        const ivLength = data[p++];
        const iv = Buffer.alloc(8);
        data.copy(iv, 0, p, p + ivLength);
        p += ivLength;
        const type = String.fromCharCode(data[p++]);
        if (type !== "S") throw new Error(`BLTE: Verschlüsselung '${type}' wird nicht unterstützt.`);
        const key = keys.get(name);
        if (!key) {
            ctx.missing.push({ chunk: index, key: name });
            if (ctx.missingKey === "zero") return null;
            throw new Error(`BLTE: Schlüssel ${name} fehlt (Chunk ${index}).`);
        }
        for (let i = 0; i < 4; i++) iv[i] ^= (index >>> (i * 8)) & 0xff;
        ctx.used.add(name);
        return decodeChunk(salsa20(key, iv, data.subarray(p)), index, keys, ctx);
    }
    throw new Error(`BLTE: unbekannter Chunk-Typ '${mode}' (Chunk ${index}).`);
}

/**
 * Decodes a BLTE buffer. `keys`: Map of key name (hex, see keyNameHex) -> 16-byte key.
 * Returns `{ data, missing: [{ chunk, key }], used: [key names] }`.
 */
function decodeBlte(buffer, { keys = new Map(), missingKey = "throw" } = {}) {
    const ctx = { missing: [], used: new Set(), missingKey };
    const parts = chunksOf(buffer).map((chunk, index) => {
        const out = decodeChunk(chunk.data, index, keys, ctx);
        if (out) return out;
        if (chunk.size < 0) throw new Error(`BLTE: Chunk ${index} ohne Schlüssel und ohne bekannte Größe.`);
        return Buffer.alloc(chunk.size);
    });
    return { data: Buffer.concat(parts), missing: ctx.missing, used: [...ctx.used] };
}

module.exports = { decodeBlte, keyNameHex, chunksOf };
