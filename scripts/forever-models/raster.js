// A small software rasterizer for the raid plan sprites: orthographic camera at a fixed elevation, the figure turned
// in steps around its up axis, Z-buffer, bilinear texture, Lambert plus ambient light and alpha test. No runtime
// dependency; the output is RGBA `{ width, height, data: Buffer }` for scripts/lib/png.js.
//
// Coordinates: model space as in an .m2 (X forward, Y left, Z up, origin at the feet). World: east (screen right),
// north (into the picture) and up. Direction 0 turns the figure to face south, i.e. the viewer; every further
// direction turns it 45 degrees clockwise seen from above (1 south-west, 2 west = screen left, 4 north = back,
// 6 east = screen right). The camera looks north and down by `elevation` degrees.

const DIRECTIONS = 8;
const ELEVATION = 35;

// Light (world east, north, up; pointing to the light): from the front left and above.
const LIGHT = normalize([-0.45, -0.7, 0.85]);
const AMBIENT = 0.55;
const DIFFUSE = 0.6;
const ALPHA_TEST = 0.5;

function normalize(v) {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
}

/** The view of direction `dir` (0..7) at `elevation` degrees: functions from model to screen space. */
function viewOf(dir, elevation = ELEVATION) {
    const turn = (dir * 360) / DIRECTIONS * (Math.PI / 180);
    const el = elevation * (Math.PI / 180);
    const ct = Math.cos(turn), st = Math.sin(turn), ce = Math.cos(el), se = Math.sin(el);
    // model -> world: facing south first (east = Y, north = -X), then clockwise seen from above
    const toWorld = (x, y, z) => {
        const e0 = y, n0 = -x;
        return [e0 * ct + n0 * st, -e0 * st + n0 * ct, z];
    };
    return {
        /** Screen x (right), screen y (up) and depth (larger = farther) of a model point. */
        project(x, y, z) {
            const [e, n, u] = toWorld(x, y, z);
            return [e, n * se + u * ce, n * ce - u * se];
        },
        /** World direction of a model normal. */
        world: toWorld,
        /** World vector from the figure towards the camera. */
        toCamera: [0, -ce, se],
    };
}

/** Screen bounds of the vertices used by `draws` over all directions: `{ halfWidth, top, bottom }` in model units. */
function screenBounds(mesh, elevation = ELEVATION, directions = DIRECTIONS) {
    const used = new Set();
    for (const d of mesh.draws) for (let i = 0; i < d.triangles.length; i++) used.add(d.triangles[i]);
    let halfWidth = 0, top = -Infinity, bottom = Infinity;
    for (let dir = 0; dir < directions; dir++) {
        const view = viewOf(dir, elevation);
        for (const i of used) {
            const p = mesh.position;
            const [sx, sy] = view.project(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
            halfWidth = Math.max(halfWidth, Math.abs(sx));
            top = Math.max(top, sy);
            bottom = Math.min(bottom, sy);
        }
    }
    if (!used.size) return { halfWidth: 0, top: 0, bottom: 0 };
    return { halfWidth, top, bottom };
}

/** Bilinear, wrapping texture lookup into `out` (RGBA 0..1). */
function sample(tex, u, v, out) {
    const x = (u - Math.floor(u)) * tex.width - 0.5;
    const y = (v - Math.floor(v)) * tex.height - 0.5;
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = x - x0, fy = y - y0;
    const w = tex.width, h = tex.height, d = tex.data;
    const xa = ((x0 % w) + w) % w, xb = (xa + 1) % w, ya = ((y0 % h) + h) % h, yb = (ya + 1) % h;
    for (let c = 0; c < 4; c++) {
        const top = d[(ya * w + xa) * 4 + c] * (1 - fx) + d[(ya * w + xb) * 4 + c] * fx;
        const bottom = d[(yb * w + xa) * 4 + c] * (1 - fx) + d[(yb * w + xb) * 4 + c] * fx;
        out[c] = (top * (1 - fy) + bottom * fy) / 255;
    }
    return out;
}

const GREY = [0.6, 0.6, 0.6, 1];

/**
 * Renders one direction. `mesh`: `{ position, normal, uv, draws: [{ triangles, texture|null, alphaTest }] }`;
 * `frame`: `{ width, height, scale (px per model unit), footX, footY }` - the model origin lands on (footX, footY).
 */
function renderView(mesh, dir, frame, elevation = ELEVATION) {
    const { width, height, scale, footX, footY } = frame;
    const view = viewOf(dir, elevation);
    const n = mesh.position.length / 3;
    const sx = new Float32Array(n), sy = new Float32Array(n), sz = new Float32Array(n), light = new Float32Array(n);
    const cam = view.toCamera;
    for (let i = 0; i < n; i++) {
        const [x, y, z] = view.project(mesh.position[i * 3], mesh.position[i * 3 + 1], mesh.position[i * 3 + 2]);
        sx[i] = footX + x * scale;
        sy[i] = footY - y * scale;
        sz[i] = z;
        let nw = normalize(view.world(mesh.normal[i * 3], mesh.normal[i * 3 + 1], mesh.normal[i * 3 + 2]));
        // no back-face culling (two-sided leaves, capes): a normal facing away is lit from its visible side
        if (nw[0] * cam[0] + nw[1] * cam[1] + nw[2] * cam[2] < 0) nw = [-nw[0], -nw[1], -nw[2]];
        const lambert = Math.max(0, nw[0] * LIGHT[0] + nw[1] * LIGHT[1] + nw[2] * LIGHT[2]);
        light[i] = Math.min(1.2, AMBIENT + DIFFUSE * lambert);
    }

    const data = Buffer.alloc(width * height * 4);
    const depth = new Float32Array(width * height).fill(Infinity);
    const texel = [0, 0, 0, 0];
    for (const draw of mesh.draws) {
        const tri = draw.triangles;
        for (let t = 0; t + 2 < tri.length; t += 3) {
            const a = tri[t], b = tri[t + 1], c = tri[t + 2];
            const area = (sx[b] - sx[a]) * (sy[c] - sy[a]) - (sx[c] - sx[a]) * (sy[b] - sy[a]);
            if (Math.abs(area) < 1e-9) continue;
            const x0 = Math.max(0, Math.floor(Math.min(sx[a], sx[b], sx[c])));
            const x1 = Math.min(width - 1, Math.ceil(Math.max(sx[a], sx[b], sx[c])));
            const y0 = Math.max(0, Math.floor(Math.min(sy[a], sy[b], sy[c])));
            const y1 = Math.min(height - 1, Math.ceil(Math.max(sy[a], sy[b], sy[c])));
            for (let py = y0; py <= y1; py++) {
                const cy = py + 0.5;
                for (let px = x0; px <= x1; px++) {
                    const cx = px + 0.5;
                    const w0 = ((sx[b] - cx) * (sy[c] - cy) - (sx[c] - cx) * (sy[b] - cy)) / area;
                    const w1 = ((sx[c] - cx) * (sy[a] - cy) - (sx[a] - cx) * (sy[c] - cy)) / area;
                    const w2 = 1 - w0 - w1;
                    if (w0 < 0 || w1 < 0 || w2 < 0) continue;
                    const z = w0 * sz[a] + w1 * sz[b] + w2 * sz[c];
                    const at = py * width + px;
                    if (z >= depth[at]) continue;
                    let rgba = GREY;
                    if (draw.texture) {
                        const u = w0 * mesh.uv[a * 2] + w1 * mesh.uv[b * 2] + w2 * mesh.uv[c * 2];
                        const v = w0 * mesh.uv[a * 2 + 1] + w1 * mesh.uv[b * 2 + 1] + w2 * mesh.uv[c * 2 + 1];
                        rgba = sample(draw.texture, u, v, texel);
                    }
                    if (draw.alphaTest && rgba[3] < ALPHA_TEST) continue;
                    const l = w0 * light[a] + w1 * light[b] + w2 * light[c];
                    depth[at] = z;
                    data[at * 4] = Math.min(255, Math.round(rgba[0] * l * 255));
                    data[at * 4 + 1] = Math.min(255, Math.round(rgba[1] * l * 255));
                    data[at * 4 + 2] = Math.min(255, Math.round(rgba[2] * l * 255));
                    data[at * 4 + 3] = 255;
                }
            }
        }
    }
    return { width, height, data };
}

/** Shrinks by an integer factor, averaging colour weighted by alpha (no dark fringe on the transparent edge). */
function downsample(img, factor) {
    if (factor === 1) return img;
    const width = Math.floor(img.width / factor), height = Math.floor(img.height / factor);
    const data = Buffer.alloc(width * height * 4);
    const n = factor * factor;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            let r = 0, g = 0, b = 0, a = 0;
            for (let dy = 0; dy < factor; dy++) {
                for (let dx = 0; dx < factor; dx++) {
                    const p = ((y * factor + dy) * img.width + x * factor + dx) * 4;
                    const alpha = img.data[p + 3];
                    r += img.data[p] * alpha;
                    g += img.data[p + 1] * alpha;
                    b += img.data[p + 2] * alpha;
                    a += alpha;
                }
            }
            const q = (y * width + x) * 4;
            if (a > 0) {
                data[q] = Math.round(r / a);
                data[q + 1] = Math.round(g / a);
                data[q + 2] = Math.round(b / a);
            }
            data[q + 3] = Math.round(a / n);
        }
    }
    return { width, height, data };
}

/**
 * The common frame of all directions: `height` px high (padding included), width even and just wide enough,
 * the model origin (feet) on the vertical centre line. The origin is always inside the frame, also for models that
 * float above it (wisps) or hang below it: the foot point has to lie in the picture (meta.json contract).
 * Returns `{ width, height, scale, footX, footY, pad }`.
 */
function frameFor(bounds, height, pad = 2) {
    const top = Math.max(bounds.top, 0);
    const bottom = Math.min(bounds.bottom, 0);
    const span = top - bottom;
    if (!(span > 0)) throw new Error("Raster: Modell ohne sichtbare Hoehe.");
    const scale = (height - 2 * pad) / span;
    const half = Math.ceil(bounds.halfWidth * scale) + pad;
    return { width: 2 * half, height, scale, footX: half, footY: pad + top * scale, pad };
}

/** Renders all directions with `supersample`-fold antialiasing: `{ frame, images: [img x 8] }` at output size. */
function renderAll(mesh, { height = 256, elevation = ELEVATION, supersample = 2, directions = DIRECTIONS } = {}) {
    const bounds = screenBounds(mesh, elevation, directions);
    const frame = frameFor(bounds, height);
    const big = { width: frame.width * supersample, height: frame.height * supersample, scale: frame.scale * supersample, footX: frame.footX * supersample, footY: frame.footY * supersample };
    const images = [];
    for (let dir = 0; dir < directions; dir++) images.push(downsample(renderView(mesh, dir, big, elevation), supersample));
    return { frame, bounds, images };
}

module.exports = { viewOf, screenBounds, sample, renderView, downsample, frameFor, renderAll, DIRECTIONS, ELEVATION, ALPHA_TEST };
