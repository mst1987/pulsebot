// scripts/forever-raidart/blp.js: palette, DXT1/3/5 and ARGB textures (first mip level) to RGBA.
const { decodeBlp, rgb565 } = require("../../../scripts/forever-raidart/blp");
const { blp, solidBlp } = require("./fixtures");

const RED = 0xf800;
const BLUE = 0x001f;

/** DXT colour block: two RGB565 colours and 2-bit indices (pixel 0 first). */
function colorBlock(c0, c1, indices) {
    const b = Buffer.alloc(8);
    b.writeUInt16LE(c0, 0);
    b.writeUInt16LE(c1, 2);
    b.writeUInt32LE(indices.reduce((acc, idx, i) => acc + idx * 4 ** i, 0), 4);
    return b;
}

const pixel = (img, i) => [...img.data.subarray(i * 4, i * 4 + 4)];

describe("rgb565", () => {
    it("expands to full 8-bit range", () => {
        expect(rgb565(0xffff)).toEqual([255, 255, 255]);
        expect(rgb565(RED)).toEqual([255, 0, 0]);
        expect(rgb565(0)).toEqual([0, 0, 0]);
    });
});

describe("decodeBlp", () => {
    it("reads ARGB8888 as BGRA", () => {
        const img = decodeBlp(solidBlp(2, 1, [10, 20, 30, 40]));
        expect(img).toMatchObject({ width: 2, height: 1 });
        expect([...img.data]).toEqual([10, 20, 30, 40, 10, 20, 30, 40]);
    });

    it("decodes DXT1 with four colours and with the transparent mode", () => {
        const four = decodeBlp(blp({ width: 4, height: 4, compression: 2, pixels: colorBlock(RED, BLUE, [0, 1, 2, 3]) }));
        expect([0, 1, 2, 3].map((i) => pixel(four, i))).toEqual([[255, 0, 0, 255], [0, 0, 255, 255], [170, 0, 85, 255], [85, 0, 170, 255]]);
        const three = decodeBlp(blp({ width: 2, height: 2, compression: 2, alphaDepth: 1, pixels: colorBlock(BLUE, RED, [2, 3, 0, 0]) }));
        expect(three.data.length).toBe(16);
        expect(pixel(three, 0)).toEqual([127, 0, 127, 255]);
        expect(pixel(three, 1)).toEqual([0, 0, 0, 0]);
    });

    it("decodes textures without alpha (alphaDepth 0) as opaque", () => {
        const argb = decodeBlp(blp({ width: 1, height: 1, compression: 3, alphaDepth: 0, pixels: Buffer.from([30, 20, 10, 0]) }));
        expect(pixel(argb, 0)).toEqual([10, 20, 30, 255]);
        const dxt1 = decodeBlp(blp({ width: 2, height: 1, compression: 2, alphaDepth: 0, pixels: colorBlock(BLUE, RED, [2, 3]) }));
        expect(pixel(dxt1, 0)).toEqual([127, 0, 127, 255]);
        expect(pixel(dxt1, 1)).toEqual([0, 0, 0, 255]);
    });

    it("decodes DXT3 alpha nibbles", () => {
        const alpha = Buffer.alloc(8);
        alpha[0] = 0x0f;
        const img = decodeBlp(blp({ width: 4, height: 4, compression: 2, alphaDepth: 8, alphaType: 1, pixels: Buffer.concat([alpha, colorBlock(RED, BLUE, [])]) }));
        expect(pixel(img, 0)).toEqual([255, 0, 0, 255]);
        expect(pixel(img, 1)).toEqual([255, 0, 0, 0]);
    });

    it("decodes DXT5 alpha in both interpolation modes", () => {
        const eight = Buffer.from([200, 100, 0x88, 0, 0, 0, 0, 0]);
        const img = decodeBlp(blp({ width: 4, height: 4, compression: 2, alphaDepth: 8, alphaType: 7, pixels: Buffer.concat([eight, colorBlock(RED, BLUE, [])]) }));
        expect([0, 1, 2, 3].map((i) => pixel(img, i)[3])).toEqual([200, 100, 186, 200]);
        const six = Buffer.from([0, 100, 0x3e, 0, 0, 0, 0, 0]);
        const img6 = decodeBlp(blp({ width: 4, height: 4, compression: 2, alphaDepth: 8, alphaType: 7, pixels: Buffer.concat([six, colorBlock(RED, BLUE, [])]) }));
        expect([pixel(img6, 0)[3], pixel(img6, 1)[3]]).toEqual([0, 255]);
    });

    it.each([
        [0, Buffer.alloc(0), [255, 255]],
        [1, Buffer.from([0b01]), [255, 0]],
        [4, Buffer.from([0x0f]), [255, 0]],
        [8, Buffer.from([7, 200]), [7, 200]],
    ])("decodes palette images with %i-bit alpha", (alphaDepth, alpha, expected) => {
        const palette = Buffer.alloc(1024);
        palette.set([30, 20, 10, 0], 4); // entry 1, BGRA
        const img = decodeBlp(blp({ width: 2, height: 1, compression: 1, alphaDepth, palette, pixels: Buffer.concat([Buffer.from([1, 0]), alpha]) }));
        expect(pixel(img, 0)).toEqual([10, 20, 30, expected[0]]);
        expect(pixel(img, 1)).toEqual([0, 0, 0, expected[1]]);
    });

    it("rejects broken or unsupported textures", () => {
        expect(() => decodeBlp(Buffer.from("BLP1"))).toThrow("kein BLP2-Bild");
        const typeZero = solidBlp(1, 1, [0, 0, 0]);
        typeZero.writeUInt32LE(0, 4);
        expect(() => decodeBlp(typeZero)).toThrow("Typ 0");
        const cut = solidBlp(2, 2, [0, 0, 0]);
        expect(() => decodeBlp(cut.subarray(0, cut.length - 1))).toThrow("abgeschnitten");
        expect(() => decodeBlp(blp({ width: 8, height: 4, compression: 2, pixels: colorBlock(RED, BLUE, []) }))).toThrow("zu kurz");
        expect(() => decodeBlp(blp({ width: 1, height: 1, compression: 4, pixels: Buffer.alloc(4) }))).toThrow("Kompression 4");
    });
});
