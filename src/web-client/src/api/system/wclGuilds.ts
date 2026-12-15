import { send } from "../client";

// The Warcraft Logs guild of a Discord server, per game version (#922). Saved
// with PATCH /api/settings (`wclGuilds`, server-bound like the log channels);
// the server's minute job fetches each entry's new reports every `interval`
// minutes (0 = only by hand).

/** The minutes between two fetches; mirrors INTERVALS in services/logcheck/wclGuildSettings.js. */
export const WCL_GUILD_INTERVALS = [0, 15, 30, 60, 180, 360, 1440] as const;
export const WCL_GUILD_DEFAULT_INTERVAL = 60;
/** The regions of the WCL guild endpoint; mirrors REGIONS in wclGuildSettings.js. */
export const WCL_GUILD_REGIONS = ["EU", "US", "KR", "TW", "CN"] as const;

/**
 * The outcome of the last fetch: new logs, or a short error (never a key);
 * `posted` of the new logs went into a log channel, `postError` names a failed post.
 * Older stored results lack the post fields.
 */
export type WclGuildResult = { found: number; error: string; at: number; posted?: number; postError?: string };

/**
 * `fallbackChannelId`: where a new log goes when neither its raid's category nor
 * its raid size picks one of the server's log channels ("" = then not posted).
 */
export type WclGuildInput = {
    versionId: string; guildName: string; realm: string; region: string; interval: number; fallbackChannelId: string;
    /** only a new row of the page: the guild page's link, the server reads version, guild, realm and region from it */
    link?: string;
};

/** lastRunAt: every fetch (when the next is due); lastSuccessAt: only answered fetches (where the next window starts). */
export type WclGuild = WclGuildInput & { lastRunAt: number; lastSuccessAt: number; lastResult: WclGuildResult | null };

/** The identity of an entry; mirrors entryKey() in wclGuildSettings.js. */
export function wclGuildKey(e: Pick<WclGuildInput, "versionId" | "guildName" | "realm" | "region">): string {
    return [e.versionId.trim(), e.guildName.trim().toLowerCase(), e.realm.trim().toLowerCase(), (e.region.trim().toUpperCase() || "EU")].join("|");
}

/** A version with the host of its WCL site (from GET /api/settings, `gameVersions[].wclHost`). */
export type WclVersionSite = { id: string; label: string; wclHost?: string };

export type WclGuildLinkError = "empty" | "badUrl" | "unknownHost" | "badPath" | "badRegion";
export type WclGuildLinkResult =
    | { ok: true; versionId: string; region: string; realm: string; guildName: string }
    /** a /guild/id/<n> link (the only kind Forever WCL shows): the server resolves name, realm and region on save */
    | { ok: true; versionId: string; wclGuildId: number; site: string }
    | { ok: false; error: WclGuildLinkError };

const decoded = (part: string): string => {
    try {
        return decodeURIComponent(part).trim();
    } catch {
        return "";
    }
};

/**
 * Version, region, realm and name from a guild page link, for the preview of a
 * new row; mirrors parseWclGuildLink() in services/logcheck/wclGuildSettings.js,
 * which decides on save. The version is the one whose WCL host is the link's
 * (exactly one, like versionOfHost); a /guild/id/<n> link names no realm, the
 * server looks it up over the WCL v2 API when the row is saved.
 */
export function parseWclGuildLink(link: string, versions: WclVersionSite[]): WclGuildLinkResult {
    const text = link.trim();
    if (!text) return { ok: false, error: "empty" };
    let url: URL;
    try {
        url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
    } catch {
        return { ok: false, error: "badUrl" };
    }
    if (!/^https?:$/.test(url.protocol)) return { ok: false, error: "badUrl" };
    const host = url.hostname.toLowerCase();
    const hits = versions.filter((v) => (v.wclHost || "").toLowerCase() === host);
    if (hits.length !== 1) return { ok: false, error: "unknownHost" };
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0] !== "guild") return { ok: false, error: "badPath" };
    if ((parts[1] || "").toLowerCase() === "id") {
        // positive, no leading zero, at most a GraphQL Int (int32) - like the server
        const id = parts[2] || "";
        if (!/^[1-9]\d{0,9}$/.test(id) || Number(id) > 2147483647) return { ok: false, error: "badPath" };
        return { ok: true, versionId: hits[0].id, wclGuildId: Number(id), site: `https://${host}` };
    }
    const region = decoded(parts[1] || "").toUpperCase();
    const realm = decoded(parts[2] || "");
    const guildName = decoded(parts[3] || "");
    if (!realm || !guildName || realm.length > 64 || guildName.length > 64) return { ok: false, error: "badPath" };
    if (!(WCL_GUILD_REGIONS as readonly string[]).includes(region)) return { ok: false, error: "badRegion" };
    return { ok: true, versionId: hits[0].id, region, realm, guildName };
}

/**
 * The guild page link of a stored entry, "" when its version has no WCL site.
 * Rebuilt from the stored names: a realm typed by hand before the link field
 * ("Thunderstrike") is shown as written, lower-cased, spaces as dashes.
 */
export function wclGuildLink(e: Pick<WclGuildInput, "versionId" | "guildName" | "realm" | "region">, versions: WclVersionSite[]): string {
    const host = versions.find((v) => v.id === e.versionId)?.wclHost;
    if (!host) return "";
    const realm = e.realm.trim().toLowerCase().replace(/\s+/g, "-");
    return `https://${host}/guild/${e.region.toLowerCase()}/${encodeURIComponent(realm)}/${encodeURIComponent(e.guildName.trim())}`;
}

/**
 * POST /api/settings/wcl-guilds/fetch: fetch one saved entry of the active
 * server now, whatever its interval. `guildId` is the server the page loaded;
 * a session switched since answers 409 `server_switched`.
 */
export function fetchWclGuild(key: string, guildId: string): Promise<{ key: string; result: WclGuildResult; wclGuilds: WclGuild[] }> {
    return send("POST", "/api/settings/wcl-guilds/fetch", { key, serverSettingsGuildId: guildId });
}
