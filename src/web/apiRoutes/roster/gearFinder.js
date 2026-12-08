// JSON API of the Gear Finder (WoW Forever, docs/gear-finder.md): the items a class can wear and what
// one of the caller's own characters wears. Both are signup, every server (`scope: "all"`, as the gear
// check): the item list is game data of no server, the character is the caller's own.
//
//   GET /api/gearfinder/items?class=warrior
//       -> { build, uploadedAt, items: [item] }      ({ build: null, uploadedAt: null, items: [] } before an upload)
//       item: { closed?, id, name: { en, de }, slot, inv, cls, sub, ilvl, q, reqLevel, icon, set, stats, armor, weapon,
//               effects: [{ cat, value, unit, proc, conditional, asStat, text: { en, de } }] }
//       closed: the key of the group the item only comes from (a raid "mc", "bwl", "zg", "aq20", "aq40", "naxx", ...)
//       while Forever has not opened it yet (`closedSources` in config/gameVersions/forever.js); absent for the rest.
//       Items that never came into the game (`unused` in config/data/foreverClosedSources.json) are left out.
//       Only what the class can wear: its armour types (warrior: cloth, leather, mail, plate, shields), cloaks,
//       necks, rings, trinkets and its weapon types (CLASSES in services/characters/gearFinder.js),
//       quality 2 (green) and up, no shirts and tabards, the item's class restriction honoured.
//       ETag + `Cache-Control: private, no-cache`: a request with a matching If-None-Match gets a bare 304.
//       The body goes out brotli or gzip compressed when the client accepts it, compressed once per upload,
//       class and encoding (the server's compression.install leaves an answer with Content-Encoding alone).
//       Errors: 400 `bad_class` (only "warrior" so far).
//
//   GET /api/profile/gearfinder/equipped?character=<profileKey>
//       one of the caller's OWN characters (the key from the profile), never a name.
//       -> { character: { key, name, className, versionId, specs: [{ key, label, labelEn }] },
//            sheet: { state: "found"|"not_found"|"unavailable"|"not_configured", armoryUrl, checkedAt },
//            equipped: [{ slot, hand?, itemId, enchant }], wowheadPath }
//       wowheadPath: Forever's Wowhead section ("forever"), "" while its Wowhead links are off; the client
//       links the item names there so Wowhead's widget shows the item tooltip.
//       slot as in the item list: FINGER_1/2 -> finger, TRINKET_1/2 -> trinket; main hand, off hand and
//       ranged take the slot of the item they hold (twohand, onehand, shield, ...), "mainhand"/"offhand"/
//       "ranged" when the item file does not know it; shirt and tabard are left out. enchant "" for none.
//       hand only on the weapon slots: "main" | "off" | "ranged" (a one-hander can sit in either hand).
//       Errors: 400 `not_forever` (the character is of another version), 404 `no_character`, 404 `unknown_character`.
const { ok, error, etagOf, matchesEtag } = require("../../http/apiResponse");
const { withUser } = require("../../http/apiHandler");
const { pickEncoding, compress } = require("../../http/compression");
const { activeGuildFor } = require("../../http/activeGuild");
const { itemsFor, equippedFor } = require("../../../services/characters/gearFinder");
const { str } = require("../../../utils/text");

const MESSAGES = {
    no_character: "Lege zuerst einen Charakter in deinem Profil an.",
    unknown_character: "Diesen Charakter gibt es in deinem Profil nicht.",
    not_forever: "Der Gear Finder gibt es nur für Charaktere von WoW Forever.",
};

// the sent text, its tag and its compressed bodies per payload (one per upload and class): built once, not per request
const texts = new WeakMap();

/** The body of `sent` in `encoding` ("br"/"gzip"), compressed on first use; null when compressing fails. */
function compressedBody(sent, encoding) {
    if (!sent.packed[encoding]) {
        sent.packed[encoding] = compress(sent.text, encoding).catch(() => {
            delete sent.packed[encoding];
            return null;
        });
    }
    return sent.packed[encoding];
}

/** GET /api/gearfinder/items */
const getItems = withUser({}, async ({ req, res, url }) => {
    const payload = itemsFor(str(url.searchParams.get("class")).slice(0, 20));
    if (!payload) return error(res, 400, "bad_class", "Diese Klasse kennt der Gear Finder noch nicht.");
    let sent = texts.get(payload);
    if (!sent) {
        const text = JSON.stringify({ data: payload });
        sent = { text, tag: etagOf(text), packed: {} };
        texts.set(payload, sent);
    }
    const headers = { "Cache-Control": "private, no-cache", ETag: sent.tag, Vary: "Accept-Encoding" };
    if (matchesEtag(req.headers && req.headers["if-none-match"], sent.tag)) {
        res.writeHead(304, headers);
        return res.end();
    }
    const encoding = req.method === "HEAD" ? "" : pickEncoding(req.headers && req.headers["accept-encoding"]);
    const body = encoding ? await compressedBody(sent, encoding) : null;
    if (body) Object.assign(headers, { "Content-Encoding": encoding, "Content-Length": body.length });
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", ...headers });
    res.end(body || sent.text);
});

/** GET /api/profile/gearfinder/equipped */
const getEquipped = withUser({}, async ({ user, req, res, url }) => {
    const result = await equippedFor(user.id, {
        characterKey: str(url.searchParams.get("character")).slice(0, 100),
        guildId: activeGuildFor(req),
    });
    if (result.error) {
        const status = result.error === "not_forever" ? 400 : 404;
        return error(res, status, result.error, MESSAGES[result.error] || "Nicht gefunden.");
    }
    ok(res, result);
});

/** The routes of this module: the router dispatches on them, apiAccess.js gates on their area (docs/web-admin.md). */
const routes = [
    { method: "GET", path: "/api/gearfinder/items", handler: getItems, area: "signup", scope: "all" },
    { method: "GET", path: "/api/profile/gearfinder/equipped", handler: getEquipped, area: "signup", scope: "all" },
];

module.exports = { getItems, getEquipped, routes };
