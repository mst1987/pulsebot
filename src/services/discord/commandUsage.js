// Command statistics (docs/system-status.md "Befehlsstatistik"): which slash and
// context-menu commands were used, how often and by whom. Full admins read it on
// the "Befehle" page (GET /api/system/command-usage).
//
// record() runs inside handleInteraction for every command, so it never throws
// and never waits: it only pushes onto an in-memory buffer (at most MAX_BUFFER
// uses, the oldest drop out). A timer (unref'd, it does not keep the process
// alive) writes the buffer in one go after FLUSH_MS; a normally exiting process
// and every read of the statistics write it at once. pm2 stops the bot with
// SIGINT, where "exit" does not fire, so the uses of the last seconds before a
// restart can be missing; the short FLUSH_MS keeps that gap small.
const store = require("../../stores/discord/commandUsageStore");
const discord = require("./discord");
const logger = require("../../logger").child("commandUsage");

const FLUSH_MS = 5 * 1000;
const MAX_BUFFER = 5000;
const DAY_MS = 24 * 60 * 60 * 1000;
const RANGES = { 7: 7, 30: 30, 90: 90 };
const NAME_WAIT_MS = 2500;
/** Discord takes at most 100 user ids per members.fetch({ user }). */
const NAME_CHUNK = 100;

let buffer = [];
let timer = null;
let exitHooked = false;

/** "event create" for a group, "create" for a subcommand, "" without (context menus have neither). */
function subcommandOf(interaction) {
    const opts = interaction && interaction.options;
    if (!opts) return "";
    let group = "";
    let sub = "";
    try {
        if (typeof opts.getSubcommandGroup === "function") group = opts.getSubcommandGroup(false) || "";
    } catch {
        group = "";
    }
    try {
        if (typeof opts.getSubcommand === "function") sub = opts.getSubcommand(false) || "";
    } catch {
        sub = "";
    }
    return [group, sub].filter(Boolean).join(" ");
}

function kindOf(interaction) {
    const slash = typeof interaction.isChatInputCommand === "function" && interaction.isChatInputCommand();
    return slash ? "slash" : "context";
}

function scheduleFlush() {
    if (timer) return;
    timer = setTimeout(() => {
        timer = null;
        flush();
    }, FLUSH_MS);
    if (typeof timer.unref === "function") timer.unref();
}

/** Keep the buffer at MAX_BUFFER, dropping the oldest. */
function capBuffer() {
    if (buffer.length > MAX_BUFFER) buffer = buffer.slice(buffer.length - MAX_BUFFER);
}

function hookExit() {
    if (exitHooked) return;
    exitHooked = true;
    process.on("exit", () => flush());
}

/**
 * Note one use of a command: `result` "ok", "denied" (the access gate said no)
 * or "error" (execute threw). Synchronous, never throws.
 */
function record(interaction, result = "ok", { now = Date.now() } = {}) {
    try {
        if (!interaction || !interaction.commandName) return;
        const user = interaction.user || (interaction.member && interaction.member.user);
        if (!user || !user.id) return;
        buffer.push({
            at: now,
            guildId: interaction.guildId || "",
            userId: String(user.id),
            command: String(interaction.commandName),
            subcommand: subcommandOf(interaction),
            kind: kindOf(interaction),
            result,
        });
        capBuffer();
        hookExit();
        scheduleFlush();
    } catch (e) {
        logger.warn(`record failed: ${e && e.message}`);
    }
}

/** Write the buffer now. Never throws; a failed write keeps the buffer for the next try. */
function flush() {
    if (timer) {
        clearTimeout(timer);
        timer = null;
    }
    if (!buffer.length) return 0;
    const batch = buffer;
    buffer = [];
    try {
        return store.appendMany(batch);
    } catch (e) {
        buffer = batch.concat(buffer);
        capBuffer();
        logger.warn(`write failed: ${e && e.message}`);
        return 0;
    }
}

/** 7, 30 or 90 days; "all" = 0 (all that is kept); anything else = 30. */
function rangeDays(days) {
    if (days === "all") return 0;
    return RANGES[Number(days)] || 30;
}

/**
 * Count the uses: one row per command with calls, people, last use, denied and
 * errors, its subcommands and its people (userId, calls, last). Pure.
 */
function summarize(uses) {
    const commands = new Map();
    for (const u of uses) {
        let row = commands.get(u.command);
        if (!row) {
            row = { command: u.command, kind: u.kind, calls: 0, denied: 0, errors: 0, last: 0, subs: new Map(), people: new Map() };
            commands.set(u.command, row);
        }
        row.calls += 1;
        if (u.result === "denied") row.denied += 1;
        if (u.result === "error") row.errors += 1;
        row.last = Math.max(row.last, u.at);
        if (u.subcommand) row.subs.set(u.subcommand, (row.subs.get(u.subcommand) || 0) + 1);
        const p = row.people.get(u.userId) || { userId: u.userId, guildId: u.guildId, calls: 0, last: 0 };
        p.calls += 1;
        if (u.at >= p.last) {
            p.last = u.at;
            if (u.guildId) p.guildId = u.guildId;
        }
        row.people.set(u.userId, p);
    }
    return [...commands.values()]
        .map((row) => ({
            command: row.command,
            kind: row.kind,
            calls: row.calls,
            people: row.people.size,
            last: row.last,
            denied: row.denied,
            errors: row.errors,
            subcommands: [...row.subs.entries()]
                .map(([name, calls]) => ({ name, calls }))
                .sort((a, b) => b.calls - a.calls || a.name.localeCompare(b.name)),
            users: [...row.people.values()].sort((a, b) => b.calls - a.calls || b.last - a.last),
        }))
        .sort((a, b) => b.calls - a.calls || a.command.localeCompare(b.command));
}

/**
 * Discord display names for the people of the rows, asked per server in blocks
 * of NAME_CHUNK ids, all at once so the wait stays bounded by waitMs; an
 * unknown id stays without a name.
 */
async function resolveNames(rows, waitMs) {
    const byGuild = new Map();
    for (const row of rows) {
        for (const p of row.users) {
            if (!p.guildId) continue;
            if (!byGuild.has(p.guildId)) byGuild.set(p.guildId, new Set());
            byGuild.get(p.guildId).add(p.userId);
        }
    }
    const names = {};
    const asks = [];
    for (const [guildId, set] of byGuild) {
        const ids = [...set];
        for (let i = 0; i < ids.length; i += NAME_CHUNK) asks.push([guildId, ids.slice(i, i + NAME_CHUNK)]);
    }
    await Promise.all(asks.map(async ([guildId, ids]) => {
        try {
            const found = await discord.resolveUserNames(guildId, ids, { waitMs });
            for (const [id, name] of Object.entries(found || {})) if (name && !names[id]) names[id] = name;
        } catch {
            // names are a nicety; the page shows the id instead
        }
    }));
    return names;
}

/**
 * The statistics for the page: `days` 7/30/90 or "all", `guildId` "" = every
 * server added up.
 */
async function report({ days = 30, guildId = "", now = Date.now(), waitMs = NAME_WAIT_MS } = {}) {
    flush();
    const range = rangeDays(days);
    const from = range ? now - range * DAY_MS : 0;
    const gid = String(guildId || "");
    const rows = summarize(store.listUses({ guildId: gid, since: from }));
    const names = await resolveNames(rows, waitMs);
    for (const row of rows) {
        row.users = row.users.map((p) => ({ userId: p.userId, name: names[p.userId] || "", calls: p.calls, last: p.last }));
    }
    const known = new Map((discord.listGuilds() || []).map((g) => [String(g.id), g.name || ""]));
    const guilds = store.listGuildIds()
        .filter(Boolean)
        .map((id) => ({ id, name: known.get(id) || "" }))
        .sort((a, b) => (a.name || a.id).localeCompare(b.name || b.id));
    return {
        now,
        days: range || "all",
        guildId: gid,
        since: store.getSince(),
        keepDays: store.KEEP_DAYS,
        guilds,
        total: rows.reduce((sum, r) => sum + r.calls, 0),
        commands: rows,
    };
}

/** Tests: drop the buffer and the timer. */
function resetForTests() {
    buffer = [];
    if (timer) clearTimeout(timer);
    timer = null;
}

module.exports = { record, flush, summarize, report, subcommandOf, rangeDays, resetForTests, FLUSH_MS, MAX_BUFFER, NAME_CHUNK };
