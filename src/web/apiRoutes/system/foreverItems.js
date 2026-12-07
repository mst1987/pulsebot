// JSON API of the WoW Forever item file behind the Gear Finder (docs/gear-finder.md). Full admins only:
// the file is built on a PC with the game client (npm run forever:items) and uploaded here.
//
//   GET  /api/system/forever-items   -> { present, count, build, uploadedAt, uploadedBy }
//                                       (without a file: present false, count 0, the rest null)
//   POST /api/system/forever-items   body: the generated file (format 3), either gzip-compressed
//                                    (`Content-Type: application/gzip` or `Content-Encoding: gzip`,
//                                    at most 1 MB packed so it passes the proxy's global body limit,
//                                    at most 20 MB unpacked) or plain JSON (at most 20 MB)
//                                    -> { ok: true, count, build, uploadedAt }
// The upload replaces the stored file atomically. Errors: 413 `too_large` (packed or unpacked over the
// limit - the rest of the body is drained so the client gets the answer), 400 `bad_gzip`, `bad_json`,
// `bad_format` (wrong format, no build, no list), `too_few` (1000 items or fewer), `bad_item` (an item
// without id, name.en, slot, cls, sub, ilvl or q) - the message names the first problem.
const zlib = require("zlib");
const { promisify } = require("util");
const { ok, error } = require("../../http/apiResponse");
const { withUser } = require("../../http/apiHandler");
const { readRawBody } = require("../../http/apiBody");
const store = require("../../../stores/loot/foreverItemsStore");

const gunzip = promisify(zlib.gunzip);

const MAX_GZIP_BYTES = 1024 * 1024;
const MAX_BYTES = 20 * 1024 * 1024;
// How much of an oversized body is still read (and dropped) to answer 413; beyond it the connection is cut.
const DRAIN_BYTES = 32 * 1024 * 1024;

/** True when the request says its body is gzip (as a file type or as a transfer encoding). */
function isGzip(req) {
    const headers = req.headers || {};
    const type = String(headers["content-type"] || "").toLowerCase();
    const encoding = String(headers["content-encoding"] || "").toLowerCase();
    return /^application\/(x-)?gzip\b/.test(type) || encoding.split(",").map((s) => s.trim()).includes("gzip");
}

/**
 * Unpacks a gzip body, stopping at MAX_BYTES of output (zlib aborts there, so a zip bomb never
 * fills memory). Resolves { buffer } or { code } with `too_large` / `bad_gzip`.
 */
async function unpack(buffer) {
    try {
        return { buffer: await gunzip(buffer, { maxOutputLength: MAX_BYTES }) };
    } catch (err) {
        return { code: err && err.code === "ERR_BUFFER_TOO_LARGE" ? "too_large" : "bad_gzip" };
    }
}

const TOO_LARGE = {
    packed: "Die gepackte Datei ist größer als 1 MB.",
    plain: "Die Datei ist größer als 20 MB.",
};

/** GET /api/system/forever-items */
const getForeverItems = withUser({ full: true }, async ({ res }) => {
    ok(res, store.status());
});

/** POST /api/system/forever-items */
const postForeverItems = withUser({ full: true, csrf: true }, async ({ user, req, res }) => {
    const packed = isGzip(req);
    let buffer = await readRawBody(req, packed ? MAX_GZIP_BYTES : MAX_BYTES, { drain: DRAIN_BYTES });
    if (buffer === null) return error(res, 413, "too_large", packed ? TOO_LARGE.packed : TOO_LARGE.plain);
    if (packed) {
        const result = await unpack(buffer);
        if (result.code === "too_large") return error(res, 413, "too_large", "Die Datei ist entpackt größer als 20 MB.");
        if (result.code) return error(res, 400, "bad_gzip", "Die Datei ist kein gültiges gzip.");
        buffer = result.buffer;
    }
    let doc;
    try {
        doc = JSON.parse(buffer.toString("utf8"));
    } catch {
        return error(res, 400, "bad_json", "Die Datei ist kein gültiges JSON.");
    }
    const check = store.validateUpload(doc);
    if (!check.ok) return error(res, 400, check.code, check.message);
    const saved = store.saveUpload(doc, { by: user.name || user.id || "" });
    ok(res, { ok: true, ...saved });
});

/** The routes of this module: the router dispatches on them, apiAccess.js gates on their area (docs/web-admin.md). */
const routes = [
    { method: "GET", path: "/api/system/forever-items", handler: getForeverItems, adminOnly: true },
    { method: "POST", path: "/api/system/forever-items", handler: postForeverItems, adminOnly: true },
];

module.exports = { getForeverItems, postForeverItems, routes, MAX_BYTES, MAX_GZIP_BYTES, DRAIN_BYTES, isGzip };
