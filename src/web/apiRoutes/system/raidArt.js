// JSON API of the own raid pictures per instance (stores/events/raidArtStore.js, docs/web-admin.md
// "Raidbilder"). Full admins only: the pictures replace Blizzard's zone art in every Discord message.
//
//   GET  /api/system/raid-art                    -> { versions: [{ id, label, instances: [{ id, name,
//                                                    present, url, uploadedAt, fallback }] }], maxBytes }
//   POST /api/system/raid-art?instance=<id>      body: the picture itself (JPEG or PNG, at most 1 MB so it
//                                                passes the proxy's global body limit)
//                                                -> { ok: true, instance, url, uploadedAt }
//   POST /api/system/raid-art/delete             body: { instance } -> { ok: true, removed }
// `url` is the public path /raid-art/<id>?v=<mtime> (web/http/pageRoutes.js); `fallback` is Blizzard's zone
// art the instance shows without an own picture ("" when it has none). Errors: 404 `unknown_instance`,
// 413 `too_large` (the rest of the body is drained so the client gets the answer), 400 `invalid`
// (empty, or neither JPEG nor PNG by its first bytes).
// After a stored or removed picture every Discord message that shows it is drawn again in the background
// (services/events/raidArtRedraw.js) - the answer does not wait for it.
const { ok, error } = require("../../http/apiResponse");
const { withUser } = require("../../http/apiHandler");
const { readRawBody } = require("../../http/apiBody");
const { VERSIONS } = require("../../../config/gameVersions");
const { raidArtUrl } = require("../../../services/events/embedLook");
const store = require("../../../stores/events/raidArtStore");
const raidArtRedraw = require("../../../services/events/raidArtRedraw");

// How much of an oversized body is still read (and dropped) to answer 413; beyond it the connection is cut.
const DRAIN_BYTES = 16 * 1024 * 1024;

const UNKNOWN = "Unbekannte Instanz.";

/** The public path of a stored picture, "" without one. */
function artPath(id, mtime) {
    return mtime ? `/raid-art/${id}?v=${mtime}` : "";
}

function overview() {
    const stored = store.listArt();
    return {
        maxBytes: store.MAX_BYTES,
        versions: VERSIONS.map((v) => ({
            id: v.id,
            label: v.label || v.id,
            instances: v.instances.map((i) => {
                const mtime = stored[i.id] || 0;
                return {
                    id: i.id,
                    name: i.name || i.id,
                    present: mtime > 0,
                    url: artPath(i.id, mtime),
                    uploadedAt: mtime ? new Date(mtime).toISOString() : null,
                    fallback: raidArtUrl(i.art),
                };
            }),
        })),
    };
}

/** Redraw the messages showing the picture, not awaited: an unhandled rejection would end the process. */
function redrawLater(id) {
    const warn = (e) => console.warn(`[raidArt] ${id}: ${(e && e.message) || e}`);
    try {
        Promise.resolve(raidArtRedraw.afterRaidArtChange(id)).catch(warn);
    } catch (e) {
        warn(e);
    }
}

/** GET /api/system/raid-art */
const getRaidArt = withUser({ full: true }, async ({ res }) => {
    ok(res, overview());
});

/** POST /api/system/raid-art?instance=<id> */
const postRaidArt = withUser({ full: true, csrf: true }, async ({ req, res, query }) => {
    const id = String(query.get("instance") || "");
    if (!store.isArtId(id)) {
        await readRawBody(req, 0, { drain: DRAIN_BYTES });
        return error(res, 404, "unknown_instance", UNKNOWN);
    }
    const buffer = await readRawBody(req, store.MAX_BYTES, { drain: DRAIN_BYTES });
    if (buffer === null) return error(res, 413, "too_large", "Das Bild ist größer als 1 MB.");
    const saved = store.saveArt(id, buffer);
    if (!saved.ok) return error(res, saved.code === "too_large" ? 413 : 400, saved.code, saved.error);
    redrawLater(id);
    ok(res, { ok: true, instance: id, url: artPath(id, saved.mtime), uploadedAt: new Date(saved.mtime).toISOString() });
});

/** POST /api/system/raid-art/delete */
const deleteRaidArt = withUser({ full: true, csrf: true, body: true }, async ({ body, res }) => {
    const id = String(body.instance || "");
    if (!store.isArtId(id)) return error(res, 404, "unknown_instance", UNKNOWN);
    const removed = store.deleteArt(id);
    if (removed) redrawLater(id);
    ok(res, { ok: true, removed });
});

/** The routes of this module: the router dispatches on them, apiAccess.js gates on their area (docs/web-admin.md). */
const routes = [
    { method: "GET", path: "/api/system/raid-art", handler: getRaidArt, adminOnly: true },
    { method: "POST", path: "/api/system/raid-art", handler: postRaidArt, adminOnly: true },
    { method: "POST", path: "/api/system/raid-art/delete", handler: deleteRaidArt, adminOnly: true },
];

module.exports = { getRaidArt, postRaidArt, deleteRaidArt, routes, DRAIN_BYTES };
