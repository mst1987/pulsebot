// JSON API of the model sprites of the raid plan stage (stores/raidplan/raidplanModelStore.js, docs/raidplan/models.md).
//
//   GET  /api/raidplan/models                          -> { models: { [key]: { v, height, dirs, size, foot } } }
//   POST /api/raidplan/models/upload?key=<key>&file=<name> body: the file itself (0.png..7.png, at most 512 KB, or
//                                                       meta.json, at most 16 KB) -> { ok: true, key, file, v }
//   POST /api/raidplan/models/delete                   body: { key } -> { ok: true, removed }
// The list answers anyone (`auth: "none"`): the public plan /p/<token> shows the stage too, and the pictures behind
// it are public anyway (/rp-model/<key>/<dir>.png?v=<v>, web/http/pageRoutes.js). Upload and delete are for full
// admins only: the pictures are made from Blizzard's files and shown to every server. They live on their own paths,
// because `auth: "none"` opens a path for every method (apiAccess.js UNGATED).
// Errors: 400 `invalid` (bad key or file name, not a PNG, meta.json without height/dirs/size/foot), 413 `too_large`
// (the rest of the body is drained so the client gets the answer).
const { ok, error } = require("../../http/apiResponse");
const { withUser } = require("../../http/apiHandler");
const { readRawBody } = require("../../http/apiBody");
const store = require("../../../stores/raidplan/raidplanModelStore");

// How much of an oversized body is still read (and dropped) to answer 413; beyond it the connection is cut.
const DRAIN_BYTES = 4 * 1024 * 1024;

/** GET /api/raidplan/models (no login: called by the router as handler(req, res, url)) */
function getModels(req, res) {
    ok(res, { models: store.listModels() });
}

/** POST /api/raidplan/models/upload?key=<key>&file=<name> */
const postModelFile = withUser({ full: true, csrf: true }, async ({ req, res, query }) => {
    const key = String(query.get("key") || "");
    const file = String(query.get("file") || "");
    if (!store.isModelKey(key) || !store.isModelFile(file)) {
        await readRawBody(req, 0, { drain: DRAIN_BYTES });
        return error(res, 400, "invalid", "Unbekannter Schlüssel oder Dateiname (boss-|mob-|display-<Zahl>, 0.png bis 7.png, meta.json).");
    }
    const max = file === "meta.json" ? store.MAX_META_BYTES : store.MAX_PNG_BYTES;
    const buffer = await readRawBody(req, max, { drain: DRAIN_BYTES });
    if (buffer === null) return error(res, 413, "too_large", "Die Datei ist zu groß.");
    const saved = store.saveModelFile(key, file, buffer);
    if (!saved.ok) return error(res, saved.code === "too_large" ? 413 : 400, saved.code, saved.error);
    ok(res, { ok: true, key, file, v: saved.v });
});

/** POST /api/raidplan/models/delete */
const deleteModel = withUser({ full: true, csrf: true, body: true }, async ({ body, res }) => {
    const key = String(body.key || "");
    if (!store.isModelKey(key)) return error(res, 400, "invalid", "Unbekannter Modell-Schlüssel.");
    ok(res, { ok: true, removed: store.deleteModel(key) });
});

/** The routes of this module: the router dispatches on them, apiAccess.js gates on their area (docs/web-admin.md). */
const routes = [
    { method: "GET", path: "/api/raidplan/models", handler: getModels, auth: "none" },
    { method: "POST", path: "/api/raidplan/models/upload", handler: postModelFile, adminOnly: true },
    { method: "POST", path: "/api/raidplan/models/delete", handler: deleteModel, adminOnly: true },
];

module.exports = { getModels, postModelFile, deleteModel, routes, DRAIN_BYTES };
