// Decoder for the client's BLP2 textures (first mip level only) into RGBA pixels.
//
// Header (148 bytes): "BLP2", type u32 (1 = direct), compression u8 (1 palette, 2 DXT, 3 plain ARGB8888),
// alphaDepth u8, alphaType u8, hasMips u8, width u32, height u32, mip offsets u32[16], mip sizes u32[16]; then a
// 256-entry BGRA palette (1024 bytes). DXT variant: alphaDepth 0/1 -> DXT1, alphaType 1 -> DXT3, 7 -> DXT5.
// alphaDepth 0 means the texture has no alpha: every pixel is opaque, whatever the stored bytes say.

const HEADER_SIZE = 148;
const COMPRESSION = { PALETTE: 1, DXT: 2, ARGB8888: 3 };

function parseBlpHeader(buf) {
    if (buf.length < HEADER_SIZE + 1024 || buf.toString("latin1", 0, 4) !== "BLP2") throw new Error("BLP: kein BLP2-Bild.");
    const h = {
        type: buf.readUInt32LE(4),
        compression: buf[8],
        alphaDepth: buf[9],
        alphaType: buf[10],
        hasMips: buf[11],
        width: buf.readUInt32LE(12),
        height: buf.readUInt32LE(16),
        offset: buf.readUInt32LE(20),
        size: buf.readUInt32LE(84),
    };
    if (h.type !== 1) throw new Error(`BLP: Typ ${h.type} wird nicht unterstützt (nur 1).`);
    if (!h.width || !h.height || h.offset + h.size > buf.length) throw new Error("BLP: erste Mip-Stufe ist abgeschnitten.");
    return h;
}

/** Expands an RGB565 color to [r, g, b]. */
function rgb565(c) {
    const r = (c >> 11) & 31;
    const g = (c >> 5) & 63;
    const b = c & 31;
    return [(r << 3) | (r >> 2), (g << 2) | (g >> 4), (b << 3) | (b >> 2)];
}

/** Decodes the color half of a DXT block (8 bytes) into 16 [r, g, b, a] entries. */
function colorBlock(buf, p, dxt1, opaque = false) {
    const c0 = buf.readUInt16LE(p);
    const c1 = buf.readUInt16LE(p + 2);
    const a = rgb565(c0);
    const b = rgb565(c1);
    const palette = [[...a, 255], [...b, 255]];
    if (!dxt1 || c0 > c1) {
        palette.push([0, 1, 2].map((i) => Math.round((2 * a[i] + b[i]) / 3)).concat(255));
        palette.push([0, 1, 2].map((i) => Math.round((a[i] + 2 * b[i]) / 3)).concat(255));
    } else {
        palette.push([0, 1, 2].map((i) => (a[i] + b[i]) >> 1).concat(255));
        palette.push([0, 0, 0, opaque ? 255 : 0]);
    }
    const bits = buf.readUInt32LE(p + 4);
    const out = [];
    for (let i = 0; i < 16; i++) out.push(palette[(bits >>> (2 * i)) & 3]);
    return out;
}

/** 16 alpha values of a DXT5 alpha block (8 bytes). */
function dxt5Alpha(buf, p) {
    const a0 = buf[p];
    const a1 = buf[p + 1];
    const table = [a0, a1];
    if (a0 > a1) for (let i = 1; i < 7; i++) table.push(Math.round(((7 - i) * a0 + i * a1) / 7));
    else {
        for (let i = 1; i < 5; i++) table.push(Math.round(((5 - i) * a0 + i * a1) / 5));
        table.push(0, 255);
    }
    const out = [];
    let bits = 0n;
    for (let i = 0; i < 6; i++) bits |= BigInt(buf[p + 2 + i]) << BigInt(8 * i);
    for (let i = 0; i < 16; i++) out.push(table[Number((bits >> BigInt(3 * i)) & 7n)]);
    return out;
}

/** 16 alpha values of a DXT3 alpha block (8 bytes, 4 bits each). */
function dxt3Alpha(buf, p) {
    const out = [];
    for (let i = 0; i < 16; i++) {
        const nibble = (buf[p + (i >> 1)] >> ((i & 1) * 4)) & 15;
        out.push(nibble * 17);
    }
    return out;
}

function decodeDxt(buf, h, rgba) {
    const variant = h.alphaDepth <= 1 ? 1 : h.alphaType === 7 ? 5 : 3;
    const blockSize = variant === 1 ? 8 : 16;
    const bw = Math.ceil(h.width / 4);
    const bh = Math.ceil(h.height / 4);
    if (bw * bh * blockSize > h.size) throw new Error("BLP: DXT-Daten sind zu kurz.");
    let p = h.offset;
    for (let by = 0; by < bh; by++) {
        for (let bx = 0; bx < bw; bx++, p += blockSize) {
            const alpha = variant === 5 ? dxt5Alpha(buf, p) : variant === 3 ? dxt3Alpha(buf, p) : null;
            const colors = colorBlock(buf, variant === 1 ? p : p + 8, variant === 1, h.alphaDepth === 0);
            for (let i = 0; i < 16; i++) {
                const x = bx * 4 + (i & 3);
                const y = by * 4 + (i >> 2);
                if (x >= h.width || y >= h.height) continue;
                const o = (y * h.width + x) * 4;
                const c = colors[i];
                rgba[o] = c[0];
                rgba[o + 1] = c[1];
                rgba[o + 2] = c[2];
                rgba[o + 3] = alpha ? alpha[i] : c[3];
            }
        }
    }
}

function decodePalette(buf, h, rgba) {
    const n = h.width * h.height;
    const alphaStart = h.offset + n;
    for (let i = 0; i < n; i++) {
        const pe = HEADER_SIZE + buf[h.offset + i] * 4;
        rgba[i * 4] = buf[pe + 2];
        rgba[i * 4 + 1] = buf[pe + 1];
        rgba[i * 4 + 2] = buf[pe];
        let a = 255;
        if (h.alphaDepth === 1) a = (buf[alphaStart + (i >> 3)] >> (i & 7)) & 1 ? 255 : 0;
        else if (h.alphaDepth === 4) a = ((buf[alphaStart + (i >> 1)] >> ((i & 1) * 4)) & 15) * 17;
        else if (h.alphaDepth === 8) a = buf[alphaStart + i];
        rgba[i * 4 + 3] = a;
    }
}

/** Decodes the first mip level: `{ width, height, data: Uint8Array RGBA }`. */
function decodeBlp(buf) {
    const h = parseBlpHeader(buf);
    const rgba = new Uint8Array(h.width * h.height * 4);
    if (h.compression === COMPRESSION.DXT) decodeDxt(buf, h, rgba);
    else if (h.compression === COMPRESSION.PALETTE) decodePalette(buf, h, rgba);
    else if (h.compression === COMPRESSION.ARGB8888) {
        for (let i = 0; i < h.width * h.height; i++) {
            const p = h.offset + i * 4;
            rgba[i * 4] = buf[p + 2];
            rgba[i * 4 + 1] = buf[p + 1];
            rgba[i * 4 + 2] = buf[p];
            rgba[i * 4 + 3] = h.alphaDepth === 0 ? 255 : buf[p + 3];
        }
    } else throw new Error(`BLP: Kompression ${h.compression} wird nicht unterstützt.`);
    return { width: h.width, height: h.height, data: rgba };
}

module.exports = { decodeBlp, parseBlpHeader, rgb565, HEADER_SIZE, COMPRESSION };
