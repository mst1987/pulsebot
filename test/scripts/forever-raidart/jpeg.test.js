// scripts/forever-raidart/jpeg.js: tables, DCT and a round trip through a minimal baseline decoder written here.
const { encodeJpeg, huffmanCodes, scaleQuant, category, fdct, ZIGZAG, TABLES } = require("../../../scripts/forever-raidart/jpeg");

/** Decodes the baseline 4:4:4 JPEGs encodeJpeg writes (no restart markers, no subsampling). */
function decodeJpeg(buf) {
    const quant = [];
    const huff = new Map();
    const comps = [];
    let width = 0;
    let height = 0;
    let p = 2;
    for (;;) {
        const marker = buf[p + 1];
        const len = buf.readUInt16BE(p + 2);
        const seg = buf.subarray(p + 4, p + 2 + len);
        p += 2 + len;
        if (marker === 0xdb) {
            for (let q = 0; q < seg.length; q += 65) quant[seg[q] & 15] = [...seg.subarray(q + 1, q + 65)];
        } else if (marker === 0xc0) {
            height = seg.readUInt16BE(1);
            width = seg.readUInt16BE(3);
            for (let c = 0; c < seg[5]; c++) comps.push({ q: seg[6 + c * 3 + 2] });
        } else if (marker === 0xc4) {
            for (let q = 0; q < seg.length;) {
                const counts = [...seg.subarray(q + 1, q + 17)];
                const symbols = [...seg.subarray(q + 17, q + 17 + counts.reduce((a, b) => a + b, 0))];
                const lookup = new Map();
                for (const [sym, [code, length]] of huffmanCodes({ counts, symbols })) lookup.set(`${length}:${code}`, sym);
                huff.set(seg[q], lookup);
                q += 17 + symbols.length;
            }
        } else if (marker === 0xda) {
            seg.subarray(1, 1 + seg[0] * 2).forEach((v, i) => { if (i % 2) comps[(i - 1) / 2].tables = v; });
            break;
        }
    }
    const bytes = [];
    for (; !(buf[p] === 0xff && buf[p + 1] === 0xd9); p++) {
        bytes.push(buf[p]);
        if (buf[p] === 0xff) p++; // stuffed zero
    }
    let bitPos = 0;
    const bit = () => (bytes[bitPos >> 3] >> (7 - (bitPos++ & 7))) & 1;
    const bits = (n) => { let v = 0; for (let i = 0; i < n; i++) v = (v << 1) | bit(); return v; };
    const extend = (v, s) => (v < 1 << (s - 1) ? v - (1 << s) + 1 : v);
    const symbol = (lookup) => {
        let code = 0;
        for (let len = 1; len <= 16; len++) {
            code = (code << 1) | bit();
            if (lookup.has(`${len}:${code}`)) return lookup.get(`${len}:${code}`);
        }
        throw new Error("bad code");
    };
    const planes = comps.map(() => new Float64Array(width * height));
    const prev = [0, 0, 0];
    for (let by = 0; by < height; by += 8) {
        for (let bx = 0; bx < width; bx += 8) {
            comps.forEach((c, ci) => {
                const coef = new Float64Array(64);
                const s = symbol(huff.get(c.tables >> 4));
                prev[ci] += s ? extend(bits(s), s) : 0;
                coef[0] = prev[ci] * quant[c.q][0];
                for (let k = 1; k < 64;) {
                    const rs = symbol(huff.get(0x10 | (c.tables & 15)));
                    if (rs === 0) break;
                    k += rs >> 4;
                    const size = rs & 15;
                    if (size) coef[ZIGZAG[k]] = extend(bits(size), size) * quant[c.q][k];
                    k++;
                }
                for (let y = 0; y < 8; y++) {
                    for (let x = 0; x < 8; x++) {
                        if (bx + x >= width || by + y >= height) continue;
                        let sum = 0;
                        for (let v = 0; v < 8; v++) {
                            for (let u = 0; u < 8; u++) {
                                sum += (u ? 1 : Math.SQRT1_2) * (v ? 1 : Math.SQRT1_2) * coef[v * 8 + u]
                                    * Math.cos(((2 * x + 1) * u * Math.PI) / 16) * Math.cos(((2 * y + 1) * v * Math.PI) / 16);
                            }
                        }
                        planes[ci][(by + y) * width + bx + x] = sum / 4;
                    }
                }
            });
        }
    }
    const rgb = new Uint8ClampedArray(width * height * 3);
    for (let i = 0; i < width * height; i++) {
        const Y = planes[0][i] + 128;
        const cb = planes[1][i];
        const cr = planes[2][i];
        rgb.set([Y + 1.402 * cr, Y - 0.344136 * cb - 0.714136 * cr, Y + 1.772 * cb], i * 3);
    }
    return { width, height, rgb };
}

/** 13x9 RGBA test picture: gradients plus a hard edge, so blocks are partial and carry AC energy. */
function picture(channels = 4) {
    const width = 13;
    const height = 9;
    const data = new Uint8Array(width * height * channels);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const o = (y * width + x) * channels;
            data.set([x * 18, y * 25, x > 6 ? 220 : 30], o);
            if (channels === 4) data[o + 3] = 255;
        }
    }
    return { width, height, data, channels };
}

function maxError(image, decoded) {
    let worst = 0;
    for (let i = 0; i < image.width * image.height; i++) {
        for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(image.data[i * image.channels + c] - decoded.rgb[i * 3 + c]));
    }
    return worst;
}

describe("tables", () => {
    it("has complete standard Huffman tables", () => {
        expect(TABLES.dcLuma.symbols).toHaveLength(12);
        expect(TABLES.acLuma.symbols).toHaveLength(162);
        expect(TABLES.acChroma.symbols).toHaveLength(162);
        for (const t of Object.values(TABLES)) expect(huffmanCodes(t).size).toBe(t.symbols.length);
        expect(huffmanCodes(TABLES.dcLuma).get(0)).toEqual([0, 2]);
        expect(() => huffmanCodes({ counts: [1, ...Array(15).fill(0)], symbols: [1, 2] })).toThrow("Huffman-Tabelle");
    });

    it("orders coefficients in zigzag", () => {
        expect(ZIGZAG.slice(0, 6)).toEqual([0, 1, 8, 16, 9, 2]);
        expect([...ZIGZAG].sort((a, b) => a - b)).toEqual([...Array(64).keys()]);
        expect(ZIGZAG[63]).toBe(63);
    });

    it("scales quantisation like IJG and clamps to 1..255", () => {
        expect(scaleQuant([16, 255], 50)).toEqual([16, 255]);
        expect(scaleQuant([16, 100], 100)).toEqual([1, 1]);
        expect(scaleQuant([16, 100], 1)).toEqual([255, 255]);
        expect(scaleQuant([10], 75)).toEqual([5]);
    });
});

describe("category / fdct", () => {
    it("returns size and extra bits of a coefficient", () => {
        expect(category(0)).toEqual([0, 0]);
        expect(category(5)).toEqual([3, 5]);
        expect(category(-5)).toEqual([3, 2]);
    });

    it("puts a constant block into DC only", () => {
        const out = new Float64Array(64);
        fdct(new Float64Array(64).fill(10), out);
        expect(out[0]).toBeCloseTo(80);
        expect(Math.max(...out.subarray(1).map(Math.abs))).toBeLessThan(1e-9);
    });
});

describe("encodeJpeg", () => {
    it("writes a baseline JPEG that decodes back to the picture", () => {
        const image = picture();
        const jpeg = encodeJpeg(image, 95);
        expect([...jpeg.subarray(0, 2)]).toEqual([0xff, 0xd8]);
        expect([...jpeg.subarray(-2)]).toEqual([0xff, 0xd9]);
        const decoded = decodeJpeg(jpeg);
        expect(decoded).toMatchObject({ width: 13, height: 9 });
        expect(maxError(image, decoded)).toBeLessThan(16);
    });

    it("accepts RGB input and gets smaller with lower quality", () => {
        const image = picture(3);
        expect(maxError(image, decodeJpeg(encodeJpeg(image, 90)))).toBeLessThan(20);
        expect(encodeJpeg(image, 30).length).toBeLessThan(encodeJpeg(image, 95).length);
    });

    it("rejects empty or oversized images", () => {
        expect(() => encodeJpeg({ width: 0, height: 1, data: [] })).toThrow("ungültige Bildgröße");
        expect(() => encodeJpeg({ width: 70000, height: 1, data: [] })).toThrow("ungültige Bildgröße");
    });
});
