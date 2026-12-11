// scripts/forever-raidart/image.js: area-average downscaling, alpha flattening, cropping transparent bars.
const { fitWidth, flattenAlpha, cropOpaque } = require("../../../scripts/forever-raidart/image");

/** Grey RGBA image from rows of [value, alpha] pairs (alpha defaults to 255). */
function grey(rows) {
    const height = rows.length;
    const width = rows[0].length;
    const data = new Uint8Array(width * height * 4);
    rows.flat().forEach((px, i) => {
        const [v, a = 255] = [].concat(px);
        data.set([v, v, v, a], i * 4);
    });
    return { width, height, data };
}

describe("fitWidth", () => {
    it("never enlarges", () => {
        const img = grey([[1, 2]]);
        expect(fitWidth(img, 2)).toBe(img);
    });

    it("averages whole and partial source pixels and keeps the aspect ratio", () => {
        expect([...fitWidth(grey([[0, 200], [0, 200]]), 1).data]).toEqual([100, 100, 100, 255]);
        const out = fitWidth(grey([[0, 90, 180], [0, 90, 180]]), 2);
        expect(out).toMatchObject({ width: 2, height: 1 });
        expect([out.data[0], out.data[4]]).toEqual([30, 150]);
    });
});

describe("flattenAlpha", () => {
    it("blends onto black and leaves the input untouched", () => {
        const img = { width: 2, height: 1, data: Uint8Array.from([200, 100, 50, 128, 9, 9, 9, 255]) };
        expect([...flattenAlpha(img).data]).toEqual([100, 50, 25, 255, 9, 9, 9, 255]);
        expect(img.data[3]).toBe(128);
    });
});

describe("cropOpaque", () => {
    it("cuts to the box of opaque pixels", () => {
        const img = grey([[[1, 0], [2, 0], [3, 0]], [[4, 0], [5, 255], [6, 200]], [[7, 0], [8, 100], [9, 0]]]);
        const out = cropOpaque(img);
        expect(out).toMatchObject({ width: 2, height: 1 });
        expect([out.data[0], out.data[4]]).toEqual([5, 6]);
        expect(cropOpaque(img, 50)).toMatchObject({ width: 2, height: 2 });
    });

    it("returns the image itself when nothing or everything is transparent", () => {
        const opaque = grey([[1, 2]]);
        const clear = grey([[[1, 0], [2, 0]]]);
        expect(cropOpaque(opaque)).toBe(opaque);
        expect(cropOpaque(clear)).toBe(clear);
    });
});
