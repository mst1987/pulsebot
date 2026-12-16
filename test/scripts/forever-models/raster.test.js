// scripts/forever-models/raster.js: projection, framing and drawing of a unit cube standing on the origin.
const { viewOf, screenBounds, sample, renderView, downsample, frameFor, renderAll, DIRECTIONS, ELEVATION, ALPHA_TEST } = require("../../../scripts/forever-models/raster");

const RAD = Math.PI / 180;
const SE = Math.sin(ELEVATION * RAD);
const CE = Math.cos(ELEVATION * RAD);

/** A cube 1 x 1 x 1 with its bottom centred on the origin; normals point away from the centre. */
function cube(draw = {}) {
    const corners = [];
    for (const x of [-0.5, 0.5]) for (const y of [-0.5, 0.5]) for (const z of [0, 1]) corners.push([x, y, z]);
    const position = new Float32Array(corners.flat());
    const normal = new Float32Array(corners.flatMap(([x, y, z]) => [x, y, z - 0.5]));
    const uv = new Float32Array(corners.flatMap(() => [0.5, 0.5]));
    const at = (x, y, z) => corners.findIndex((c) => c[0] === x && c[1] === y && c[2] === z);
    const faces = [];
    for (const axis of [0, 1, 2]) {
        const values = axis === 2 ? [0, 1] : [-0.5, 0.5];
        for (const v of values) {
            const quad = corners.map((c, i) => (c[axis] === v ? i : -1)).filter((i) => i >= 0);
            // corners of the face in order a, b, d, c (the list is sorted, so 0-1-3-2 runs around the face)
            faces.push(quad[0], quad[1], quad[3], quad[0], quad[3], quad[2]);
        }
    }
    expect(at(0.5, 0.5, 1)).toBe(7);
    return { position, normal, uv, draws: [{ triangles: Uint32Array.from(faces), texture: null, alphaTest: false, ...draw }] };
}

const close = (a, b) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 6));

function opaqueInRow(img, y) {
    let n = 0;
    for (let x = 0; x < img.width; x++) if (img.data[(y * img.width + x) * 4 + 3] > 0) n++;
    return n;
}

describe("viewOf", () => {
    it("turns the figure clockwise: 0 faces the viewer, 2 screen left, 4 away, 6 screen right", () => {
        close(viewOf(0).project(1, 0, 0), [0, -SE, -CE]);
        close(viewOf(2).project(1, 0, 0), [-1, 0, 0]);
        close(viewOf(4).project(1, 0, 0), [0, SE, CE]);
        close(viewOf(6).project(1, 0, 0), [1, 0, 0]);
    });

    it("tilts the up axis by the elevation and points the camera vector at the viewer", () => {
        close(viewOf(3).project(0, 0, 1), [0, CE, -SE]);
        close(viewOf(0, 90).project(0, 0, 1), [0, 0, -1]);
        close(viewOf(0).toCamera, [0, -CE, SE]);
    });
});

describe("screenBounds and frameFor", () => {
    it("measures the cube over all directions", () => {
        const b = screenBounds(cube());
        expect(b.halfWidth).toBeCloseTo(Math.SQRT1_2, 6);
        expect(b.top).toBeCloseTo(Math.SQRT1_2 * SE + CE, 6);
        expect(b.bottom).toBeCloseTo(-Math.SQRT1_2 * SE, 6);
    });

    it("returns zeros for a mesh without triangles", () => {
        expect(screenBounds({ position: new Float32Array(3), draws: [] })).toEqual({ halfWidth: 0, top: 0, bottom: 0 });
    });

    it("fits the height, keeps the width even and puts the feet on the centre line", () => {
        const bounds = { halfWidth: 0.5, top: 2, bottom: -0.5 };
        const f = frameFor(bounds, 256);
        expect(f.scale).toBeCloseTo(252 / 2.5, 6);
        expect(f.width % 2).toBe(0);
        expect(f.footX).toBe(f.width / 2);
        expect(f.footY).toBeCloseTo(2 + 2 * f.scale, 6);
        expect(f.width).toBe(2 * (Math.ceil(0.5 * f.scale) + 2));
    });

    it("keeps the feet in the picture for a model floating above them", () => {
        // a wisp: every part 3..5 above the origin
        const f = frameFor({ halfWidth: 0.5, top: 5, bottom: 3 }, 256);
        expect(f.scale).toBeCloseTo(252 / 5, 6);
        expect(f.footY).toBeCloseTo(254, 6);
        expect(f.footY).toBeLessThanOrEqual(f.height);
    });

    it("keeps the feet in the picture for a model hanging below them", () => {
        const f = frameFor({ halfWidth: 0.5, top: -1, bottom: -3 }, 256);
        expect(f.scale).toBeCloseTo(252 / 3, 6);
        expect(f.footY).toBe(2);
    });

    it("rejects a flat model", () => {
        expect(() => frameFor({ halfWidth: 1, top: 0, bottom: 0 }, 256)).toThrow("ohne sichtbare");
    });
});

describe("sample", () => {
    it("filters bilinearly and wraps around", () => {
        const tex = { width: 2, height: 1, data: Buffer.from([0, 0, 0, 255, 255, 255, 255, 255]) };
        const out = [0, 0, 0, 0];
        expect(sample(tex, 0.25, 0.5, out)).toEqual([0, 0, 0, 1]);
        expect(sample(tex, 0.5, 0.5, out)[0]).toBeCloseTo(0.5, 6);
        expect(sample(tex, 1.5, 0.5, out)[0]).toBeCloseTo(0.5, 6);
        expect(sample(tex, 0, 0.5, out)[0]).toBeCloseTo(0.5, 6);
    });
});

describe("renderView", () => {
    const frame = { width: 40, height: 40, scale: 20, footX: 20, footY: 30 };

    it("draws the cube opaque around the feet and leaves the corners empty", () => {
        const img = renderView(cube(), 0, frame);
        expect(img.data.length).toBe(40 * 40 * 4);
        const alpha = (x, y) => img.data[(y * 40 + x) * 4 + 3];
        expect(alpha(20, 25)).toBe(255);
        expect(alpha(0, 0)).toBe(0);
        expect(alpha(39, 39)).toBe(0);
        const p = (20 + 25 * 40) * 4;
        expect(img.data[p]).toBeGreaterThan(0);
        expect(img.data[p]).toBe(img.data[p + 1]);
    });

    it("skips texels under the alpha test only where the draw asks for it", () => {
        const clear = { width: 1, height: 1, data: Buffer.from([255, 0, 0, Math.floor(ALPHA_TEST * 255) - 1]) };
        const keyed = renderView(cube({ texture: clear, alphaTest: true }), 0, frame);
        expect(keyed.data.every((v) => v === 0)).toBe(true);
        const opaque = renderView(cube({ texture: clear, alphaTest: false }), 0, frame);
        const p = (20 + 25 * 40) * 4;
        expect(opaque.data[p]).toBeGreaterThan(0);
        expect(opaque.data[p + 1]).toBe(0);
        expect(opaque.data[p + 3]).toBe(255);
    });
});

describe("downsample", () => {
    it("averages alpha and keeps the colour of the covered texels", () => {
        const img = { width: 2, height: 2, data: Buffer.from([255, 0, 0, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]) };
        const small = downsample(img, 2);
        expect(small.width).toBe(1);
        expect([...small.data]).toEqual([255, 0, 0, 64]);
        expect(downsample(img, 1)).toBe(img);
    });
});

describe("renderAll", () => {
    it("renders every direction into one common frame", () => {
        const { frame, images } = renderAll(cube(), { height: 64 });
        expect(images).toHaveLength(DIRECTIONS);
        for (const img of images) {
            expect(img.width).toBe(frame.width);
            expect(img.height).toBe(64);
        }
        expect(frame.footX).toBe(frame.width / 2);
        // seen corner-on (direction 1) the cube is wider than face-on (direction 0)
        const row = Math.round(frame.footY) - 4;
        expect(opaqueInRow(images[1], row)).toBeGreaterThan(opaqueInRow(images[0], row));
        // the frame is filled from top to bottom within the padding
        expect(opaqueInRow(images[0], 0)).toBe(0);
        expect(images.some((img) => opaqueInRow(img, 3) > 0)).toBe(true);
    });
});
