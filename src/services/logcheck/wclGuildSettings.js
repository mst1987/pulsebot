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
    id_unresolved: "Die Gilden-ID ließ sich nicht über Warcraft Logs auflösen. Bitte den Link mit Region, Realm und Gildennamen verwenden.",
    bad_path: "Kein Gilden-Link: erwartet …warcraftlogs.com/guild/<region>/<realm>/<name>.",
    bad_region: "Unbekannte Region im Link.",
});

class WclGuildLinkError extends Error {
    /**
     * @param {string} code one of LINK_ERRORS
     * @param {string} [message] a more precise text than the code's default
     */
    constructor(code, message) {
        super(message || LINK_ERRORS[code] || LINK_ERRORS.bad_path);
        this.code = code;
    }
}

const WWW_SITE = "https://www.warcraftlogs.com";
const GUILD_ID = /^\d{1,12}$/;
const GUILD_BY_ID = "query GuildById($id: Int!) { guildData { guild(id: $id) { name server { slug region { slug } } } } }";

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
 * endpoint is asked with. A link /guild/id/<n> (the only form some sites show,
 * e.g. forever.warcraftlogs.com) names no realm or name, and the v1 API cannot
 * look an id up: it answers { versionId, wclGuildId, site } instead, which
 * resolveWclGuildId turns into the usual fields over the v2 API.
 * @param {string} link
 * @param {{ config?: object }} [opts]
 * @returns {{ versionId: string, region: string, realm: string, guildName: string }
 *          | { versionId: string, wclGuildId: number, site: string }}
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
    if (str(parts[1]).toLowerCase() === "id") {
        const id = str(parts[2]);
        if (!GUILD_ID.test(id)) throw new WclGuildLinkError("bad_path");
        return { versionId, wclGuildId: Number(id), site: `https://${url.hostname.toLowerCase()}` };
    }
    const region = decoded(parts[1] || "").toUpperCase();
    const realm = decoded(parts[2] || "");
    const guildName = decoded(parts[3] || "");
    if (!realm || !guildName || realm.length > NAME_MAX || guildName.length > NAME_MAX) throw new WclGuildLinkError("bad_path");
    if (!REGIONS.includes(region)) throw new WclGuildLinkError("bad_region");
    return { versionId, region, realm, guildName };
}

/**
 * The text for an id link that could not be resolved: names the link form with
 * realm and guild name on exactly that site, e.g. …/guild/eu/normal/<Gildenname>
 * for Forever (a version without realms has the one realm slug "normal" on WCL).
 */
function unresolvedMessage(parsed, { config, configured } = {}) {
    let region = "eu";
    let realm = "<realm>";
    try {
        const { settingsForVersion } = require("../versions/versionSettings");
        const { hasRealms } = require("../../config/gameVersions");
        const s = settingsForVersion(parsed.versionId, { config }) || {};
        if (REGIONS.includes(str(s.blizzardRegion).toUpperCase())) region = str(s.blizzardRegion).toLowerCase();
        realm = hasRealms(parsed.versionId) === false ? "normal" : str(s.blizzardRealmSlug) || "<realm>";
    } catch {
        // the hint stays generic
    }
    const why = configured
        ? "Warcraft Logs kennt diese Gilde nicht oder hat nicht geantwortet."
        : "Dafür fehlen die Zugangsdaten der WCL-API (Bot & Verbund → Zugangsdaten → Warcraft Logs).";
    return `Die Gilden-ID ${parsed.wclGuildId} ließ sich nicht auflösen: ${why} `
        + `Bitte den Link mit Region, Realm und Gildennamen verwenden, z. B. ${parsed.site}/guild/${region}/${realm}/<Gildenname>.`;
}

/**
 * Name, realm and region of the guild behind an id link, asked once from the
 * WCL v2 API (guildData.guild(id)): first on the site the link came from, then
 * on www (the v2 API is game-wide; both answered for Forever, 15.12.2026). The
 * realm is the server slug (Forever: "normal"), the region upper case.
 * @param {{ versionId: string, wclGuildId: number, site: string }} parsed from parseWclGuildLink
 * @param {{ config?: object }} [opts]
 * @returns {Promise<{ versionId: string, guildName: string, realm: string, region: string }>}
 * @throws {WclGuildLinkError} id_unresolved without v2 credentials or when no site knows the guild
 */
async function resolveWclGuildId(parsed, { config } = {}) {
    const cfg = config || require("../../stores/settings/settingsStore").getConfig();
    const creds = (cfg && cfg.warcraftlogsV2) || {};
    const WarcraftLogsV2 = require("../../classes/warcraftlogsV2");
    const sites = [...new Set([parsed.site, WWW_SITE].filter(Boolean))];
    let configured = false;
    for (const site of sites) {
        const client = new WarcraftLogsV2({ clientId: creds.clientId, clientSecret: creds.clientSecret, site });
        if (!client.isConfigured()) break;
        configured = true;
        const data = await client.query(GUILD_BY_ID, { id: parsed.wclGuildId });
        const guild = data && data.guildData && data.guildData.guild;
        const guildName = str(guild && guild.name);
        const realm = str(guild && guild.server && guild.server.slug);
        const region = str(guild && guild.server && guild.server.region && guild.server.region.slug).toUpperCase();
        if (guildName && realm && guildName.length <= NAME_MAX && realm.length <= NAME_MAX && REGIONS.includes(region)) {
            return { versionId: parsed.versionId, guildName, realm, region };
        }
    }
    throw new WclGuildLinkError("id_unresolved", unresolvedMessage(parsed, { config: cfg, configured }));
}

/**
 * The list a settings PATCH sends for one server, in its final shape. The page
 * only edits version, guild, realm, region, interval and the fallback channel: lastRunAt,
 * lastSuccessAt and lastResult come from the stored entry with the same key, never from the body.
 * A row with a `link` (a new row of the page) takes version, guild, realm and
 * region from that link (parseWclGuildLink; an id link resolved once over the
 * v2 API, resolveWclGuildId); a link that does not parse or resolve throws.
 * @param {*} raw
 * @param {{ current?: Array, config?: object }} [opts]
 * @returns {Promise<Array>}
 * @throws {WclGuildLinkError}
 */
async function wclGuildsFromBody(raw, { current = [], config } = {}) {
    const before = new Map(normalizeWclGuilds(current).map((e) => [entryKey(e), e]));
    const list = [];
    for (const src of Array.isArray(raw) ? raw : []) {
        const s = src && typeof src === "object" && !Array.isArray(src) ? src : {};
        let fromLink = s.link !== undefined && s.link !== null ? parseWclGuildLink(s.link, { config }) : null;
        if (fromLink && fromLink.wclGuildId) fromLink = await resolveWclGuildId(fromLink, { config });
        const entry = {
            versionId: s.versionId, guildName: s.guildName, realm: s.realm, region: s.region, interval: s.interval, fallbackChannelId: s.fallbackChannelId,
            ...(fromLink || {}),
        };
        const old = before.get(entryKey({ ...entry, region: regionOf(entry.region), versionId: knownVersion(entry.versionId) }));
        list.push({
            ...entry,
            lastRunAt: old ? old.lastRunAt : 0,
            lastSuccessAt: old ? old.lastSuccessAt : 0,
            lastResult: old ? old.lastResult : null,
        });
    }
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
    resolveWclGuildId,
    WclGuildLinkError,
};
