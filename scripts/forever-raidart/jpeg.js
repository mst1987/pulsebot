// Small baseline JPEG encoder (JFIF, YCbCr 4:4:4, the standard quantisation and Huffman tables of ITU T.81
// Annex K) - enough to write the loading screens without an image library. Alpha is ignored (pixels are written
// as if on black when the caller flattens them first).

// Annex K.1, natural (row-major) order.
const LUMA_QUANT = [
    16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56,
    14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92,
    49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99,
];
const CHROMA_QUANT = [
    17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99,
    47, 66, 99, 99, 99, 99, 99, 99, ...new Array(32).fill(99),
];

// Annex K.3: code lengths (count of codes per length 1..16) and symbols.
const AC_SYMBOLS_LUMA = [
    0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12, 0x21, 0x31, 0x41, 0x06, 0x13, 0x51, 0x61, 0x07,
    0x22, 0x71, 0x14, 0x32, 0x81, 0x91, 0xa1, 0x08, 0x23, 0x42, 0xb1, 0xc1, 0x15, 0x52, 0xd1, 0xf0,
    0x24, 0x33, 0x62, 0x72, 0x82, 0x09, 0x0a, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x25, 0x26, 0x27, 0x28,
    0x29, 0x2a, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49,
    0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69,
    0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89,
    0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7,
    0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5,
    0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe1, 0xe2,
    0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8,
    0xf9, 0xfa,
];
const AC_SYMBOLS_CHROMA = [
    0x00, 0x01, 0x02, 0x03, 0x11, 0x04, 0x05, 0x21, 0x31, 0x06, 0x12, 0x41, 0x51, 0x07, 0x61, 0x71,
    0x13, 0x22, 0x32, 0x81, 0x08, 0x14, 0x42, 0x91, 0xa1, 0xb1, 0xc1, 0x09, 0x23, 0x33, 0x52, 0xf0,
    0x15, 0x62, 0x72, 0xd1, 0x0a, 0x16, 0x24, 0x34, 0xe1, 0x25, 0xf1, 0x17, 0x18, 0x19, 0x1a, 0x26,
    0x27, 0x28, 0x29, 0x2a, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48,
    0x49, 0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68,
    0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87,
    0x88, 0x89, 0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5,
    0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3,
    0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda,
    0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8,
    0xf9, 0xfa,
];
const TABLES = {
    dcLuma: { cls: 0, id: 0, counts: [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0], symbols: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
    dcChroma: { cls: 0, id: 1, counts: [0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0], symbols: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
    acLuma: { cls: 1, id: 0, counts: [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7d], symbols: AC_SYMBOLS_LUMA },
    acChroma: { cls: 1, id: 1, counts: [0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 0x77], symbols: AC_SYMBOLS_CHROMA },
};

/** Zigzag order: ZIGZAG[k] = natural index of the k-th coefficient. */
const ZIGZAG = (() => {
    const out = [];
    for (let s = 0; s < 15; s++) {
        const cells = [];
        for (let y = 0; y < 8; y++) {
            const x = s - y;
            if (x >= 0 && x < 8) cells.push(y * 8 + x);
        }
        out.push(...(s % 2 ? cells : cells.reverse()));
    }
    return out;
})();

/** Canonical Huffman codes: symbol -> [code, length]. Throws when counts and symbols do not match. */
function huffmanCodes(table) {
    const total = table.counts.reduce((a, b) => a + b, 0);
    if (total !== table.symbols.length) throw new Error("JPEG: Huffman-Tabelle passt nicht zu ihren Symbolen.");
    const codes = new Map();
    let code = 0;
    let k = 0;
    for (let len = 1; len <= 16; len++) {
        for (let i = 0; i < table.counts[len - 1]; i++) codes.set(table.symbols[k++], [code++, len]);
        code <<= 1;
    }
    return codes;
}

/** Quantisation table for quality 1..100 (IJG scaling), natural order. */
function scaleQuant(base, quality) {
    const q = Math.min(100, Math.max(1, Math.round(quality)));
    const scale = q < 50 ? 5000 / q : 200 - 2 * q;
    return base.map((v) => Math.min(255, Math.max(1, Math.floor((v * scale + 50) / 100))));
}

const COS = (() => {
    const t = new Float64Array(64);
    for (let x = 0; x < 8; x++) for (let u = 0; u < 8; u++) t[x * 8 + u] = Math.cos(((2 * x + 1) * u * Math.PI) / 16);
    return t;
})();

/** 2-D forward DCT of an 8x8 block (natural order, values already level-shifted). */
function fdct(block, out) {
    const tmp = new Float64Array(64);
    for (let y = 0; y < 8; y++) {
        for (let u = 0; u < 8; u++) {
            let s = 0;
            for (let x = 0; x < 8; x++) s += block[y * 8 + x] * COS[x * 8 + u];
            tmp[y * 8 + u] = s * (u === 0 ? Math.SQRT1_2 : 1) / 2;
        }
    }
    for (let u = 0; u < 8; u++) {
        for (let v = 0; v < 8; v++) {
            let s = 0;
            for (let y = 0; y < 8; y++) s += tmp[y * 8 + u] * COS[y * 8 + v];
            out[v * 8 + u] = s * (v === 0 ? Math.SQRT1_2 : 1) / 2;
        }
    }
}

class BitWriter {
    constructor() {
        this.bytes = [];
        this.acc = 0;
        this.n = 0;
    }
    write(code, len) {
        for (let i = len - 1; i >= 0; i--) {
            this.acc = (this.acc << 1) | ((code >> i) & 1);
            if (++this.n === 8) this.flushByte();
        }
    }
    flushByte() {
        this.bytes.push(this.acc);
        if (this.acc === 0xff) this.bytes.push(0); // byte stuffing
        this.acc = 0;
        this.n = 0;
    }
    finish() {
        while (this.n) this.write(1, 1); // pad with ones
        return this.bytes;
    }
}

/** Bit length category and the extra bits of a coefficient. */
function category(v) {
    const a = Math.abs(v);
    let s = 0;
    while (a >> s) s++;
    return [s, v >= 0 ? v : v + (1 << s) - 1];
}

function segment(marker, payload) {
    const head = Buffer.from([0xff, marker, (payload.length + 2) >> 8, (payload.length + 2) & 255]);
    return Buffer.concat([head, Buffer.from(payload)]);
}

/**
 * Encodes RGBA (or RGB with `channels: 3`) pixels as a baseline JPEG. `quality` 1..100.
 * Returns a Buffer.
 */
function encodeJpeg({ width, height, data, channels = 4 }, quality = 85) {
    if (!width || !height || width > 65535 || height > 65535) throw new Error("JPEG: ungültige Bildgröße.");
    const quant = [scaleQuant(LUMA_QUANT, quality), scaleQuant(CHROMA_QUANT, quality)];
    const dc = [huffmanCodes(TABLES.dcLuma), huffmanCodes(TABLES.dcChroma)];
    const ac = [huffmanCodes(TABLES.acLuma), huffmanCodes(TABLES.acChroma)];
    const bits = new BitWriter();
    const prevDc = [0, 0, 0];
    const blocks = [new Float64Array(64), new Float64Array(64), new Float64Array(64)];
    const coef = new Float64Array(64);
    const emit = (codes, symbol) => {
        const c = codes.get(symbol);
        if (!c) throw new Error(`JPEG: Symbol ${symbol} fehlt in der Huffman-Tabelle.`);
        bits.write(c[0], c[1]);
    };

    for (let by = 0; by < height; by += 8) {
        for (let bx = 0; bx < width; bx += 8) {
            for (let i = 0; i < 64; i++) {
                const x = Math.min(width - 1, bx + (i & 7)); // repeat the edge pixels
                const y = Math.min(height - 1, by + (i >> 3));
                const p = (y * width + x) * channels;
                const r = data[p];
                const g = data[p + 1];
                const b = data[p + 2];
                blocks[0][i] = 0.299 * r + 0.587 * g + 0.114 * b - 128;
                blocks[1][i] = -0.168736 * r - 0.331264 * g + 0.5 * b;
                blocks[2][i] = 0.5 * r - 0.418688 * g - 0.081312 * b;
            }
            for (let c = 0; c < 3; c++) {
                const t = c ? 1 : 0;
                fdct(blocks[c], coef);
                const zz = ZIGZAG.map((n) => Math.round(coef[n] / quant[t][n]));
                const [dcSize, dcBits] = category(zz[0] - prevDc[c]);
                prevDc[c] = zz[0];
                emit(dc[t], dcSize);
                if (dcSize) bits.write(dcBits, dcSize);
                let run = 0;
                for (let k = 1; k < 64; k++) {
                    if (!zz[k]) {
                        run++;
                        continue;
                    }
                    while (run > 15) {
                        emit(ac[t], 0xf0);
                        run -= 16;
                    }
                    const [size, extra] = category(zz[k]);
                    emit(ac[t], (run << 4) | size);
                    bits.write(extra, size);
                    run = 0;
                }
                if (run) emit(ac[t], 0x00);
            }
        }
    }

    const parts = [Buffer.from([0xff, 0xd8])];
    parts.push(segment(0xe0, [0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0])); // JFIF 1.01, aspect 1:1
    parts.push(segment(0xdb, [0, ...ZIGZAG.map((n) => quant[0][n]), 1, ...ZIGZAG.map((n) => quant[1][n])]));
    parts.push(segment(0xc0, [8, height >> 8, height & 255, width >> 8, width & 255, 3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1]));
    const dht = [];
    for (const t of [TABLES.dcLuma, TABLES.acLuma, TABLES.dcChroma, TABLES.acChroma]) dht.push((t.cls << 4) | t.id, ...t.counts, ...t.symbols);
    parts.push(segment(0xc4, dht));
    parts.push(segment(0xda, [3, 1, 0x00, 2, 0x11, 3, 0x11, 0, 63, 0]));
    parts.push(Buffer.from(bits.finish()));
    parts.push(Buffer.from([0xff, 0xd9]));
    return Buffer.concat(parts);
}

module.exports = { encodeJpeg, huffmanCodes, scaleQuant, category, fdct, ZIGZAG, TABLES };
