// Which slash and context-menu commands were used, by whom and on which server,
// for the "Befehle" page of the web admin (docs/system-status.md "Befehlsstatistik").
// The bot records it in handleInteraction (services/discord/commandUsage.js buffers
// and writes here in batches).
//
// `data/settings/command-usage.json` =
//   { since, entries: [{ at, g, u, c, s?, k?, r? }] }
//
// Short keys keep the file small: g = guild id ("" in DMs), u = user id,
// c = command name, s = subcommand ("create" or "event create"), k = "context"
// for a context-menu command (missing = slash), r = "denied" | "error" (missing =
// ok). `since` is the moment counting began, kept even when old entries drop out.
// Oldest first; entries older than KEEP_DAYS and beyond MAX_ENTRIES (the oldest go)
// drop out on every write.
const { settingsPath } = require("../../config/paths");
const { createJsonStore } = require("../jsonStore");

const KEEP_DAYS = 180;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 50000;
const RESULTS = ["ok", "denied", "error"];
const KINDS = ["slash", "context"];
const SNOWFLAKE = /^\d{5,25}$/;

const str = (v) => String(v === undefined || v === null ? "" : v).trim();
const snowflake = (v) => (SNOWFLAKE.test(str(v)) ? str(v) : "");

/** One entry in its stored short form, or null when it is not valid. */
function normalizeEntry(raw) {
    if (!raw || typeof raw !== "object") return null;
    const at = Number(raw.at);
    const u = snowflake(raw.u);
    const c = str(raw.c).slice(0, 64);
    if (!u || !c || !Number.isFinite(at) || at <= 0) return null;
    const out = { at, g: snowflake(raw.g), u, c };
    const s = str(raw.s).slice(0, 64);
    if (s) out.s = s;
    if (raw.k === "context") out.k = "context";
    if (raw.r === "denied" || raw.r === "error") out.r = raw.r;
    return out;
}

/** Valid entries, oldest first, without those past KEEP_DAYS and beyond MAX_ENTRIES. */
function prune(entries, now = Date.now()) {
    const cutoff = now - KEEP_DAYS * DAY_MS;
    const kept = entries
        .map(normalizeEntry)
        .filter((e) => e && e.at >= cutoff)
        .sort((a, b) => a.at - b.at);
    return kept.slice(Math.max(0, kept.length - MAX_ENTRIES));
}

const store = createJsonStore({
    file: settingsPath("command-usage.json"),
    defaults: () => ({ since: 0, entries: [] }),
    normalize: (data) => {
        const d = data && typeof data === "object" && !Array.isArray(data) ? data : {};
        const since = Number(d.since);
        return {
            since: Number.isFinite(since) && since > 0 ? since : 0,
            entries: Array.isArray(d.entries) ? d.entries.map(normalizeEntry).filter(Boolean) : [],
        };
    },
    cache: true,
    space: 0,
});

/** Tests point the store at a file of their own; null = the default again. */
const useFile = store.useFile;

/**
 * Turn a recorded use ({ at, guildId, userId, command, subcommand, kind, result })
 * into the stored short form; null when it is not valid.
 */
function toEntry(use = {}) {
    return normalizeEntry({
        at: use.at,
        g: use.guildId,
        u: use.userId,
        c: use.command,
        s: use.subcommand,
        k: KINDS.includes(use.kind) ? use.kind : "slash",
        r: RESULTS.includes(use.result) ? use.result : "ok",
    });
}

/**
 * Append several uses in one write (the service's batch). Sets `since` on the
 * first write. Returns how many were stored.
 */
function appendMany(uses, { now = Date.now() } = {}) {
    const clean = (Array.isArray(uses) ? uses : []).map(toEntry).filter(Boolean);
    if (!clean.length) return 0;
    const d = store.read();
    const first = clean.reduce((min, e) => Math.min(min, e.at), clean[0].at);
    if (!d.since) d.since = Math.min(first, now);
    d.entries = prune([...d.entries, ...clean], now);
    store.write(d);
    return clean.length;
}

/** The moment counting began (ms), 0 = nothing recorded yet. */
function getSince() {
    return store.peek().since;
}

/**
 * The uses since `since` (ms), in long form, oldest first. `guildId` "" = every
 * server.
 */
function listUses({ guildId = "", since = 0 } = {}) {
    const gid = str(guildId);
    return store.peek().entries
        .filter((e) => e.at >= since && (!gid || e.g === gid))
        .map((e) => ({
            at: e.at,
            guildId: e.g,
            userId: e.u,
            command: e.c,
            subcommand: e.s || "",
            kind: e.k || "slash",
            result: e.r || "ok",
        }));
}

/** Every server id with at least one use, in order of first appearance. */
function listGuildIds() {
    const seen = new Set();
    for (const e of store.peek().entries) seen.add(e.g);
    return [...seen];
}

module.exports = { useFile, appendMany, getSince, listUses, listGuildIds, prune, toEntry, KEEP_DAYS, MAX_ENTRIES };
