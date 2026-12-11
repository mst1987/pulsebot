// Pixel helpers for the loading screens: crop to the opaque part, shrink an RGBA image by area averaging (box
// filter with partial coverage, separable) and flatten alpha onto black.

/** Shrinks one axis: `src` has `n` samples of `stride` channels per line, returns `m` samples. */
function shrinkLine(src, srcOff, step, n, m, dst, dstOff, dstStep, channels) {
    const ratio = n / m;
    for (let i = 0; i < m; i++) {
        const start = i * ratio;
        const end = start + ratio;
        const sums = new Array(channels).fill(0);
        for (let s = Math.floor(start); s < Math.ceil(end) && s < n; s++) {
            const w = Math.min(end, s + 1) - Math.max(start, s);
            for (let c = 0; c < channels; c++) sums[c] += src[srcOff + s * step + c] * w;
        }
        for (let c = 0; c < channels; c++) dst[dstOff + i * dstStep + c] = sums[c] / ratio;
    }
}

/** Scales `{ width, height, data }` (RGBA) down so the width is at most `maxWidth`; never enlarges. */
function fitWidth(image, maxWidth) {
    const { width, height, data } = image;
    if (width <= maxWidth) return image;
    const w = maxWidth;
    const h = Math.max(1, Math.round((height * maxWidth) / width));
    const rows = new Float64Array(w * height * 4);
    for (let y = 0; y < height; y++) shrinkLine(data, y * width * 4, 4, width, w, rows, y * w * 4, 4, 4);
    const out = new Float64Array(w * h * 4);
    for (let x = 0; x < w; x++) shrinkLine(rows, x * 4, w * 4, height, h, out, x * 4, w * 4, 4);
    return { width: w, height: h, data: Uint8Array.from(out, (v) => Math.min(255, Math.max(0, Math.round(v)))) };
}

/** Multiplies the colour by alpha (as on a black background) and sets alpha to 255. */
function flattenAlpha(image) {
    const data = Uint8Array.from(image.data);
    for (let i = 0; i < data.length; i += 4) {
        const a = data[i + 3];
        if (a === 255) continue;
        for (let c = 0; c < 3; c++) data[i + c] = Math.round((data[i + c] * a) / 255);
        data[i + 3] = 255;
    }
    return { ...image, data };
}

/**
 * Crops to the bounding box of the pixels with alpha >= `threshold` (the new loading screens are a wide banner
 * with transparent bars above and below). Returns the image unchanged when nothing is transparent, and also when
 * nothing is opaque.
 */
function cropOpaque(image, threshold = 128) {
    const { width, height, data } = image;
    let top = height;
    let bottom = -1;
    let left = width;
    let right = -1;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (data[(y * width + x) * 4 + 3] < threshold) continue;
            if (y < top) top = y;
            if (y > bottom) bottom = y;
            if (x < left) left = x;
            if (x > right) right = x;
        }
    }
    if (bottom < 0 || (top === 0 && left === 0 && bottom === height - 1 && right === width - 1)) return image;
    const w = right - left + 1;
    const h = bottom - top + 1;
    const out = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) out.set(data.subarray(((top + y) * width + left) * 4, ((top + y) * width + left + w) * 4), y * w * 4);
    return { width: w, height: h, data: out };
}

module.exports = { fitWidth, flattenAlpha, cropOpaque };
