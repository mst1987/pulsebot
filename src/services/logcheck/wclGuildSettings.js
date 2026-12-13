// The Warcraft Logs guild of a Discord server, per game version (#922, epic #926):
//
//   config.serverSettings[guildId].wclGuilds = [
//       { versionId, guildName, realm, region, interval, fallbackChannelId, lastRunAt, lastSuccessAt, lastResult }
//   ]
//
// The central job (wclGuildSync.js) asks WCL every `interval` minutes for the
// guild's new reports on the site of the entry's version and keeps each new one
// as a log of that server and version, like a link posted in a log channel.
// `interval` is one of INTERVALS (0 = off); `lastRunAt` (ms, every fetch: when
// the next one is due), `lastSuccessAt` (ms, only a fetch WCL answered: where
// the next fetch window starts) and `lastResult` ({ found, error, at }) are
// written by the job only, never by a settings PATCH. A new log is posted into
// the server's matching log channel (wclGuildPost.js); `fallbackChannelId` is
// where one goes that matches none ("" = such a log is not posted).
const { serverSetting } = require("../discord/servers/serverSettings");
const { knownVersion } = require("../versions/mainVersion");

/** The minutes an entry may wait between two fetches; 0 = never on its own. */
const INTERVALS = Object.freeze([0, 15, 30, 60, 180, 360, 1440]);
const DEFAULT_INTERVAL = 60;
/** The regions of the WCL v1 guild endpoint. */
const REGIONS = Object.freeze(["EU", "US", "KR", "TW", "CN"]);
const NAME_MAX = 64;
const SNOWFLAKE = /^\d{5,25}$/;

function str(v) {
    return v === undefined || v === null ? "" : String(v).trim();
}

function intervalOf(v) {
    const n = Number(v);
    return INTERVALS.includes(n) ? n : DEFAULT_INTERVAL;
}

function regionOf(v) {
    const r = str(v).toUpperCase();
    return REGIONS.includes(r) ? r : "EU";
}

function resultOf(v) {
    if (!v || typeof v !== "object" || Array.isArray(v)) return null;
    const found = Math.max(0, Math.floor(Number(v.found) || 0));
    const error = str(v.error).slice(0, 300);
    const at = Math.max(0, Number(v.at) || 0);
    // how many new logs went into a channel, and a short note when posting failed
    const posted = Math.max(0, Math.floor(Number(v.posted) || 0));
    const postError = str(v.postError).slice(0, 300);
    return { found, error, at, posted, postError };
}

/** The identity of an entry: one guild per version, realm and region. */
function entryKey(entry) {
    const e = entry || {};
    return [str(e.versionId), str(e.guildName).toLowerCase(), str(e.realm).toLowerCase(), str(e.region).toUpperCase() || "EU"].join("|");
}

/**
 * A wclGuilds list in its final shape: names trimmed (an entry without guild
 * name, realm or a known version is dropped), the region one of REGIONS (EU
 * else), an unknown interval becomes DEFAULT_INTERVAL, one entry per key (the
 * first wins).
 * @param {*} raw
 */
function normalizeWclGuilds(raw) {
    const out = [];
    const seen = new Set();
    for (const src of Array.isArray(raw) ? raw : []) {
        if (!src || typeof src !== "object" || Array.isArray(src)) continue;
        const entry = {
            versionId: knownVersion(src.versionId),
            guildName: str(src.guildName).slice(0, NAME_MAX),
            realm: str(src.realm).slice(0, NAME_MAX),
            region: regionOf(src.region),
            interval: intervalOf(src.interval),
            fallbackChannelId: SNOWFLAKE.test(str(src.fallbackChannelId)) ? str(src.fallbackChannelId) : "",
            lastRunAt: Math.max(0, Number(src.lastRunAt) || 0),
            lastSuccessAt: Math.max(0, Number(src.lastSuccessAt) || 0),
            lastResult: resultOf(src.lastResult),
        };
        if (!entry.versionId || !entry.guildName || !entry.realm) continue;
        const key = entryKey(entry);
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(entry);
    }
    return out;
}

/** The WCL guilds of one server (normalised; [] without any). */
function wclGuildsOf(guildId, { config } = {}) {
    return normalizeWclGuilds(serverSetting(guildId, "wclGuilds", { config }));
}

/**
 * Every WCL guild of every server: [{ guildId, key, ...entry }].
 * @param {{ config?: object }} [opts]
 */
function allWclGuilds({ config } = {}) {
    const cfg = config || require("../../stores/settings/settingsStore").getConfig();
    const out = [];
    for (const guildId of Object.keys((cfg && cfg.serverSettings) || {})) {
        for (const e of wclGuildsOf(guildId, { config: cfg })) out.push({ guildId, key: entryKey(e), ...e });
    }
    return out;
}

/** Why a guild link was refused: a code for the page, a German text for the orga. */
const LINK_ERRORS = Object.freeze({
    empty: "Kein Link angegeben.",
    bad_url: "Das ist kein Link.",
    unknown_host: "Diese Warcraft-Logs-Seite gehört zu keiner Spielversion (Einstellungen → Spielversion → Warcraft Logs).",
    id_link: "Bitte den Link mit Realm und Gildennamen verwenden (auf der Gildenseite oben: Region › Realm › Gilde).",
    bad_path: "Kein Gilden-Link: erwartet …warcraftlogs.com/guild/<region>/<realm>/<name>.",
    bad_region: "Unbekannte Region im Link.",
});

class WclGuildLinkError extends Error {
    constructor(code) {
        super(LINK_ERRORS[code] || LINK_ERRORS.bad_path);
        this.code = code;
    }
}

function decoded(part) {
    try {
        return decodeURIComponent(part).trim();
    } catch {
        return "";
    }
}

/**
 * Version, region, realm and guild name from the link of a Warcraft Logs guild
 * page, e.g. https://fresh.warcraftlogs.com/guild/eu/thunderstrike/Pulse:
 * the version is the one whose WCL site is the link's host (versionOfHost, a
 * setting, never a table here); region, realm and name are the path's parts,
 * URL-decoded. The realm stays the slug of the link — the form the WCL v1 guild
 * endpoint is asked with. A link /guild/id/<n> names no realm or name, and the
 * v1 API cannot look an id up, so it is refused with a hint instead of guessed.
 * @param {string} link
 * @param {{ config?: object }} [opts]
 * @returns {{ versionId: string, region: string, realm: string, guildName: string }}
 * @throws {WclGuildLinkError}
 */
function parseWclGuildLink(link, { config } = {}) {
    const text = str(link);
    if (!text) throw new WclGuildLinkError("empty");
    let url;
    try {
        url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
    } catch {
        throw new WclGuildLinkError("bad_url");
    }
    if (!/^https?:$/.test(url.protocol)) throw new WclGuildLinkError("bad_url");
    // lazy: logVersion pulls the WCL client in, the settings readers need none of it
    const { versionOfHost } = require("./logVersion");
    const versionId = versionOfHost(url.hostname, { config });
    if (!versionId) throw new WclGuildLinkError("unknown_host");
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0] !== "guild") throw new WclGuildLinkError("bad_path");
    if (str(parts[1]).toLowerCase() === "id") throw new WclGuildLinkError("id_link");
    const region = decoded(parts[1] || "").toUpperCase();
    const realm = decoded(parts[2] || "");
    const guildName = decoded(parts[3] || "");
    if (!realm || !guildName || realm.length > NAME_MAX || guildName.length > NAME_MAX) throw new WclGuildLinkError("bad_path");
    if (!REGIONS.includes(region)) throw new WclGuildLinkError("bad_region");
    return { versionId, region, realm, guildName };
}

/**
 * The list a settings PATCH sends for one server, in its final shape. The page
 * only edits version, guild, realm, region, interval and the fallback channel: lastRunAt,
 * lastSuccessAt and lastResult come from the stored entry with the same key, never from the body.
 * A row with a `link` (a new row of the page) takes version, guild, realm and
 * region from that link (parseWclGuildLink); a link that does not parse throws.
 * @param {*} raw
 * @param {{ current?: Array, config?: object }} [opts]
 * @throws {WclGuildLinkError}
 */
function wclGuildsFromBody(raw, { current = [], config } = {}) {
    const before = new Map(normalizeWclGuilds(current).map((e) => [entryKey(e), e]));
    const list = (Array.isArray(raw) ? raw : []).map((src) => {
        const s = src && typeof src === "object" && !Array.isArray(src) ? src : {};
        const fromLink = s.link !== undefined && s.link !== null ? parseWclGuildLink(s.link, { config }) : null;
        const entry = {
            versionId: s.versionId, guildName: s.guildName, realm: s.realm, region: s.region, interval: s.interval, fallbackChannelId: s.fallbackChannelId,
            ...(fromLink || {}),
        };
        const old = before.get(entryKey({ ...entry, region: regionOf(entry.region), versionId: knownVersion(entry.versionId) }));
        return {
            ...entry,
            lastRunAt: old ? old.lastRunAt : 0,
            lastSuccessAt: old ? old.lastSuccessAt : 0,
            lastResult: old ? old.lastResult : null,
        };
    });
    return normalizeWclGuilds(list);
}

module.exports = {
    INTERVALS,
    DEFAULT_INTERVAL,
    REGIONS,
    entryKey,
    normalizeWclGuilds,
    wclGuildsOf,
    allWclGuilds,
    wclGuildsFromBody,
    parseWclGuildLink,
    WclGuildLinkError,
};
