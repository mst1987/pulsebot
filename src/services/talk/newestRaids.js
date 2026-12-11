// "Newest raids" (docs/discord-servers.md "Neueste Raids"): when a PuG server
// (pugServers.js) creates raids, every channel that shows its raid overviews
// gets one short message listing the raids it created in the last 72 hours.
//
// Targets (one message per channel, whatever leads there):
//   * a raid overview on the PuG server (raidOverviewStore): a category's shows
//     that category's raids, the server's every category it lists
//     (inServerOverview); language of the category resp. the server.
//   * the channel of every link `from` the PuG server (guildRoles.links),
//     limited to the link's `versions`; language of the link, else of `to`.
//   Channels shared by several targets list the union, in the first one's language.
//
// Raids: own events of the PuG server (Raid-Helper ones have no creation time)
// created in the last 72 hours, not started, not cancelled, no further raid of
// a raid group and of a game version that is shown.
//
// Per channel (newestRaidsStore.js), on every run:
//   1. a raid it never announced and created after the channel became a target
//      (`since`): the old message goes, a new one lists every fresh raid.
//   2. else the message has stood 48 hours: it goes, without a successor.
//   3. else what it lists changed (a raid cancelled, renamed, started): edited
//      in place; nothing left = deleted.
//   A channel that is no target any more loses its message and its record.
// `since` is why the first run after the deploy (and a newly linked channel)
// posts nothing for raids that already exist: only a raid created later starts
// a message - and that one then lists the older fresh raids too.
//
// Runs: a debounced nudge after an event is created (eventCreate.js, 30 s, so a
// series ends in one message) and a sweep every 5 minutes (web/http/jobs.js).
// One run at a time; nothing while the bot is offline.
const discord = require("../discord/discord");
const guildRoles = require("../discord/roles/guildRoles");
const linkCheck = require("../discord/linkCheck");
const { pugServerIds } = require("../discord/pug/pugServers");
const { serverLang, categoryLang } = require("../discord/botLanguage");
const { versionOfEvent, isVersionVisible } = require("../versions/mainVersion");
const { isRaidSibling } = require("../../utils/raidGroup");
const { inServerOverview } = require("../../stores/settings/configSchema");
const { getConfig } = require("../../stores/settings/settingsStore");
const eventStore = require("../../stores/events/eventStore");
const raidOverviewStore = require("../../stores/events/raidOverviewStore");
const store = require("../../stores/discord/newestRaidsStore");
const { buildNewestRaidsMessage, payloadHash } = require("./newestRaidsMessage");
const logger = require("../../logger").child("newestRaids");

const HOUR_MS = 60 * 60 * 1000;
const FRESH_MS = 72 * HOUR_MS;
const LIFETIME_MS = 48 * HOUR_MS;
const DEBOUNCE_MS = 30 * 1000;
const SWEEP_MS = 5 * 60 * 1000;
const CHANNEL_MISSING = "Kanal nicht gefunden oder kein Textkanal.";

const str = (v) => String(v === undefined || v === null ? "" : v).trim();

function isUnknownMessage(e) {
    return !!(e && (e.code === 10008 || /unknown message/i.test(e.message || "")));
}

function isMissingChannel(e) {
    return !!(e && (e.code === "channel_not_found" || e.code === 10003 || /unknown channel/i.test(e.message || "")));
}

/**
 * Every channel a PuG server's newest raids go to: channelId ->
 * `{ channelId, guildId, lang, accepts: [(event) => boolean] }`.
 */
function targetsOf(config, { overviews = raidOverviewStore.listOverviews(), links = guildRoles.links(config) } = {}) {
    const pugs = new Set(pugServerIds(config));
    const targets = new Map();
    const add = (channelId, guildId, lang, accepts) => {
        const id = str(channelId);
        if (!id) return;
        if (!targets.has(id)) targets.set(id, { channelId: id, guildId: str(guildId), lang, accepts: [] });
        targets.get(id).accepts.push(accepts);
    };
    if (!pugs.size) return targets;
    for (const o of overviews || []) {
        const gid = str(o && o.guildId);
        if (!pugs.has(gid)) continue;
        if (raidOverviewStore.isServerOverview(o)) {
            add(o.channelId, gid, serverLang(config, gid),
                (e) => e.guildId === gid && !!e.categoryId && inServerOverview(config, e.categoryId));
        } else {
            const cat = str(o.categoryId);
            add(o.channelId, gid, categoryLang(cat, config, gid), (e) => e.guildId === gid && e.categoryId === cat);
        }
    }
    for (const link of links || []) {
        const from = str(link && link.from);
        if (!pugs.has(from)) continue;
        const wanted = new Set((Array.isArray(link.versions) ? link.versions : []).map(String).filter(Boolean));
        add(link.channelId, link.to, str(link.lang) || serverLang(config, link.to),
            (e) => e.guildId === from && (!wanted.size || wanted.has(String(versionOfEvent(e, { config })))));
    }
    return targets;
}

/** The own events of the PuG servers created in the last 72 hours that are still ahead and shown. */
function freshRaids(config, now = Date.now()) {
    const nowSec = Math.floor(now / 1000);
    const cutoff = now - FRESH_MS;
    return pugServerIds(config).flatMap((gid) => eventStore.listEvents(gid, {
        where: (raw) => (Number(raw.createdAt) || 0) >= cutoff && raw.status !== "cancelled",
    })).filter((e) => (Number(e.startTime) || 0) > nowSec
        && !isRaidSibling(e)
        && isVersionVisible(versionOfEvent(e, { config }), config));
}

/** The announced ids that are still within the 72 hours. */
function recentAnnounced(announced, now) {
    const out = {};
    for (const [id, at] of Object.entries(announced || {})) if (!at || at >= now - FRESH_MS) out[id] = at;
    return out;
}

async function deleteMessage(channel, messageId) {
    try {
        const message = await channel.messages.fetch(messageId);
        await message.delete();
    } catch (e) {
        if (!isUnknownMessage(e)) throw e;
    }
}

/** One channel's run, following the steps above. Returns its result. */
async function syncChannel(target, raids, { now }) {
    let entry = store.getChannel(target.channelId);
    if (!entry) entry = store.setChannel(target.channelId, { guildId: target.guildId, since: now });
    const base = { channelId: target.channelId, guildId: target.guildId };
    const mine = raids.filter((e) => target.accepts.some((fn) => fn(e)));
    const announced = recentAnnounced(entry.announced, now);
    const isNew = mine.some((e) => !announced[e.id] && (Number(e.createdAt) || 0) > entry.since);
    const cleared = { messageId: "", eventIds: [], hash: "" };
    try {
        if (isNew) {
            const channel = await discord.fetchTextChannel(target.channelId, CHANNEL_MISSING);
            if (entry.messageId) await deleteMessage(channel, entry.messageId);
            const payload = buildNewestRaidsMessage(mine, { lang: target.lang });
            const posted = await channel.send(payload);
            for (const e of mine) announced[e.id] = Number(e.createdAt) || now;
            store.setChannel(target.channelId, {
                guildId: target.guildId, messageId: posted.id, postedAt: now, eventIds: mine.map((e) => e.id),
                announced, hash: payloadHash(payload, target.lang), error: "",
            });
            return { ...base, status: "posted", messageId: posted.id };
        }
        if (!entry.messageId) {
            store.setChannel(target.channelId, { guildId: target.guildId, announced, error: "" });
            return { ...base, status: "idle" };
        }
        const expired = now - entry.postedAt >= LIFETIME_MS;
        if (expired || !mine.length) {
            const channel = await discord.fetchTextChannel(target.channelId, CHANNEL_MISSING);
            await deleteMessage(channel, entry.messageId);
            store.setChannel(target.channelId, { ...cleared, announced, error: "" });
            return { ...base, status: expired ? "expired" : "emptied" };
        }
        const payload = buildNewestRaidsMessage(mine, { lang: target.lang });
        const hash = payloadHash(payload, target.lang);
        if (hash === entry.hash) {
            store.setChannel(target.channelId, { announced, error: "" });
            return { ...base, status: "unchanged", messageId: entry.messageId };
        }
        const channel = await discord.fetchTextChannel(target.channelId, CHANNEL_MISSING);
        const message = await channel.messages.fetch(entry.messageId);
        await message.edit(payload);
        store.setChannel(target.channelId, { eventIds: mine.map((e) => e.id), announced, hash, error: "" });
        return { ...base, status: "edited", messageId: entry.messageId };
    } catch (e) {
        // deleted by hand in Discord: forgotten, never posted again for the same raids
        if (isUnknownMessage(e)) {
            store.setChannel(target.channelId, { ...cleared, announced, error: "" });
            return { ...base, status: "forgotten" };
        }
        const message = (e && e.message) || "Neueste Raids konnten nicht aktualisiert werden.";
        // logged once per failure, not on every sweep
        if (entry.error !== message) logger.warn(`Kanal ${target.channelId}: ${message}`);
        store.setChannel(target.channelId, { error: message });
        return { ...base, status: "error", error: message };
    }
}

/** A channel that is no target any more: its message goes, then its record. */
async function dropChannel(entry) {
    try {
        if (entry.messageId) {
            const channel = await discord.fetchTextChannel(entry.channelId, CHANNEL_MISSING);
            await deleteMessage(channel, entry.messageId);
        }
    } catch (e) {
        if (!isMissingChannel(e)) {
            const message = (e && e.message) || "Nachricht nicht gelöscht.";
            if (entry.error !== message) logger.warn(`Kanal ${entry.channelId} (kein Ziel mehr): ${message}`);
            store.setChannel(entry.channelId, { error: message });
            return { channelId: entry.channelId, status: "error", error: message };
        }
    }
    store.removeChannel(entry.channelId);
    return { channelId: entry.channelId, status: "dropped" };
}

async function runSync({ now = Date.now(), config = getConfig() } = {}) {
    if (!discord.isOnline()) return { status: "offline", results: [] };
    const targets = targetsOf(config);
    const raids = freshRaids(config, now);
    // the raid channels' state (link or "channel missing") before the lines are built
    if (targets.size && raids.length) await linkCheck.checkChannels(raids.map((e) => ({ guildId: e.guildId, channelId: e.channelId })));
    const results = [];
    for (const target of targets.values()) results.push(await syncChannel(target, raids, { now }));
    for (const entry of store.listChannels()) {
        if (!targets.has(entry.channelId)) results.push(await dropChannel(entry));
    }
    return { status: "done", results };
}

let queue = Promise.resolve();

/** Bring every channel's "Newest raids" message up to date; one run at a time. */
function syncNewestRaids(opts = {}) {
    const run = queue.then(() => runSync(opts));
    queue = run.catch(() => {});
    return run;
}

let debounceTimer = null;

/** Sync after a pause; a burst of created events (a series) collapses into one run. */
function scheduleNewestRaids({ delayMs = DEBOUNCE_MS } = {}) {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
        debounceTimer = null;
        syncNewestRaids().catch((e) => logger.error(e.message));
    }, delayMs);
    if (debounceTimer.unref) debounceTimer.unref();
    return debounceTimer;
}

let stopFn = null;

/** The sweep every `intervalMs` (the first after `firstDelayMs`, once the bot is logged in). Idempotent. */
function startNewestRaids({ intervalMs = SWEEP_MS, firstDelayMs = 60 * 1000 } = {}) {
    if (stopFn) return stopFn;
    const run = () => syncNewestRaids().catch((e) => logger.error(e.message));
    const first = setTimeout(run, firstDelayMs);
    if (first.unref) first.unref();
    const interval = setInterval(run, intervalMs);
    if (interval.unref) interval.unref();
    stopFn = () => {
        clearTimeout(first);
        clearInterval(interval);
        clearTimeout(debounceTimer);
        debounceTimer = null;
        stopFn = null;
    };
    return stopFn;
}

/** Stop what startNewestRaids() set up (idempotent). */
function stopNewestRaids() {
    if (stopFn) stopFn();
}

module.exports = {
    syncNewestRaids, scheduleNewestRaids, startNewestRaids, stopNewestRaids, FRESH_MS, LIFETIME_MS, DEBOUNCE_MS,
    // only for the tests: not part of the module's API
    _internal: { targetsOf, freshRaids, runSync },
};
