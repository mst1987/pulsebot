// JSON API of the WoW Forever item file behind the Gear Finder (docs/gear-finder.md). Full admins only:
// the file is built on a PC with the game client (npm run forever:items) and uploaded here.
//
//   GET  /api/system/forever-items   -> { present, count, build, uploadedAt, uploadedBy }
//                                       (without a file: present false, count 0, the rest null)
//   POST /api/system/forever-items   body: the generated file as JSON (format 3), at most 15 MB
//                                    -> { ok: true, count, build, uploadedAt }
// The upload replaces the stored file atomically. Errors: 400 `too_large`, `bad_json`, `bad_format`
// (wrong format, no build, no list), `too_few` (1000 items or fewer), `bad_item` (an item without
// id, name.en, slot, cls, sub, ilvl or q) - the message names the first problem.
const { ok, error } = require("../../http/apiResponse");
const { withUser } = require("../../http/apiHandler");
const { readRawBody } = require("../../http/apiBody");
const store = require("../../../stores/loot/foreverItemsStore");

const MAX_BYTES = 15 * 1024 * 1024;

/** GET /api/system/forever-items */
const getForeverItems = withUser({ full: true }, async ({ res }) => {
    ok(res, store.status());
});

/** POST /api/system/forever-items */
const postForeverItems = withUser({ full: true, csrf: true }, async ({ user, req, res }) => {
    const buffer = await readRawBody(req, MAX_BYTES);
    if (buffer === null) return error(res, 400, "too_large", "Die Datei ist größer als 15 MB.");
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

module.exports = { getForeverItems, postForeverItems, routes, MAX_BYTES };
