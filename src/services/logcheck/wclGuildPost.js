// Post the logs the WCL guild fetch found (wclGuildSync.js) into the server's
// matching log channel, as the same message with the evaluation buttons a link
// posted by hand gets (discord.logButtonPayload) — only not as a reply, since
// there is no message to answer.
//
// Which channel (the candidates: the server's log channels of the entry's
// version or "Nach Log-Seite", logChannelsOf, without the log intakes:
// candidatesFor; the log intake of logChannel.js and the re-sort of
// wclGuildSync.resortPendingLogs pick their target the same way):
//   1. the raid: a log autoLinkLogs linked goes to the one candidate in the raid's
//      Discord category (the category of the matchableEvents row);
//   2. the raid category: a log without a raid (two raids the same evening make
//      the match a coin flip, never linked automatically) goes to the one
//      candidate of the category that all equally plausible raids of its time
//      share (logEventMatch.candidatesFor, within bestMatch's ambiguity gap);
//   3. the raid size: else the size of the instances its fights reached
//      (log.raids, there from the first boss on; config/gameVersions sizes), the
//      size its title names (instances or a "25er") only when the fights name
//      none, against the size of each candidate's category (its default raid
//      template's size, else the instances or the "10er" its name names);
//      exactly one candidate of that size;
//   4. else the entry's fallbackChannelId (Ausweichkanal), but only once the
//      fights could have decided (fallbackAllowed): they were read and reached
//      at least one boss (an instance is known, yet no channel of its size), or
//      they were read and the read window (logTitles RAIDS_LIVE_WINDOW_MS, 12 h
//      from the post) is over. Before that the log keeps its postPending mark and
//      the re-sort tries again after the next fight read. The log intake never
//      takes the Ausweichkanal (logChannel.intakeLinks, its webhook fires before
//      the first pull); the guild fetch and the re-sort (both postGuildLogs) do,
//      under this rule. Without one the log is not posted.
// A size that is not unique, raids in more than one category, or two candidates
// in the raid's category or of the size, count as no match.
//
// A log whose message is already stored (buttonMessageId) is never posted again
// (read again right before each post, under the post lock it shares with the log
// intake, logPostLock.js: a report the intake is posting is skipped and keeps its
// mark); the message is stored on the log
// (setButtonMessage), so a link posted by hand in the same channel later finds it
// (logButtonExists), and its postPending mark is cleared. Bot offline or server
// unavailable: nothing is posted, the marks stay for the next fetch.
// Best-effort: errors are collected per log and logged, never thrown.
const logStore = require("../../stores/loot/logStore");
const discord = require("../discord/discord");
const { logChannelsOf } = require("./logChannelSettings");
const postLock = require("./logPostLock");
const { loadMatchableEvents } = require("./matchableEvents");
const { contentsForText } = require("../../config/data/raidContent");
const { instanceById } = require("../../config/gameVersions");
const logEventMatch = require("./logEventMatch");
const { RAIDS_LIVE_WINDOW_MS } = require("./logTitles");
const logger = require("../../logger").child("wclGuildPost");

// a size written into a name: "10er", "25-man", "40 man", "20 Spieler"
const SIZE_IN_NAME = /(?:^|[^\d])(10|20|25|40)\s*-?\s*(?:er|man|spieler|players?)\b/gi;
const OFFLINE_MESSAGE = "Discord nicht verbunden, Logs werden beim nächsten Abruf gepostet.";

function settingsStore() {
    return require("../../stores/settings/settingsStore");
}

function safeCategoryMap(guildId) {
    try {
        return (typeof discord.getChannelCategoryMap === "function" && discord.getChannelCategoryMap(guildId)) || {};
    } catch {
        return {};
    }
}

/**
 * The one raid size a text names within a version, 0 when it names none or
 * more than one: the sizes of the instances it names (an instance with several
 * sizes names them all) plus a size written out ("25er").
 */
function sizeOfText(text, versionId) {
    const s = String(text || "");
    if (!s.trim()) return 0;
    const sizes = new Set();
    let ids;
    try {
        ids = contentsForText(s, { versionId });
    } catch {
        ids = [];
    }
    for (const id of ids) {
        const inst = instanceById(id);
        for (const n of (inst && Array.isArray(inst.sizes) ? inst.sizes : [])) sizes.add(Number(n));
    }
    for (const m of s.matchAll(SIZE_IN_NAME)) sizes.add(Number(m[1]));
    return sizes.size === 1 ? [...sizes][0] : 0;
}

/** The sizes of the instances a log's fights reached (log.raids, raidProgress.raidSummary). */
function raidSizesOf(log) {
    const sizes = new Set();
    for (const r of (Array.isArray(log && log.raids) ? log.raids : [])) {
        const inst = r && r.contentId ? instanceById(r.contentId) : null;
        for (const n of (inst && Array.isArray(inst.sizes) ? inst.sizes : [])) sizes.add(Number(n));
    }
    return sizes;
}

/**
 * The one raid size of a log, 0 when unknown or not unique: the instances its
 * fights reached first (a report's title is free text and often names nothing);
 * when they allow several sizes the title may pick one of them; without a fight
 * in a known instance the title alone.
 */
function logSize(log, versionId) {
    const fromRaids = raidSizesOf(log);
    if (fromRaids.size === 1) return [...fromRaids][0];
    const fromTitle = sizeOfText(log && log.title, versionId);
    if (!fromRaids.size) return fromTitle;
    return fromRaids.has(fromTitle) ? fromTitle : 0;
}

/**
 * The one Discord category the raids a log may belong to share, "" when there
 * is none or more than one: the best time candidate and every candidate as
 * plausible as it (same category and version rank, start within bestMatch's
 * ambiguity gap). Only asked for a log without a raid. The log ranks with the
 * category of the channel it was posted in, as in autoLinkLogs
 * (withChannelCategory; `catMap` the live channel -> category join).
 */
function raidCategoryOf(log, events, catMap = {}) {
    if (!Array.isArray(events) || !events.length) return "";
    const cands = logEventMatch.candidatesFor(logEventMatch.withChannelCategory(log, catMap), events);
    if (!cands.length) return "";
    const [best] = cands;
    const plausible = cands.filter((c) => c.sameCategory === best.sameCategory && c.sameVersion === best.sameVersion
        && Math.abs(c.diffMs) - Math.abs(best.diffMs) < logEventMatch.DEFAULT_AMBIGUOUS_MS);
    const cats = new Set(plausible.map((c) => String((c.event && c.event.categoryId) || "")));
    return cats.size === 1 && !cats.has("") ? [...cats][0] : "";
}

/** The size of a category's default raid template (config.categoryRaidTemplate), 0 without one. */
function templateSizeOf(guildId, categoryId, config) {
    const id = categoryId && ((config && config.categoryRaidTemplate) || {})[categoryId];
    if (!id) return 0;
    try {
        const tpl = require("../../stores/events/raidTemplateStore").getRaidTemplate(guildId, id);
        return Math.max(0, Number(tpl && tpl.size) || 0);
    } catch {
        return 0;
    }
}

/** The raid size of a log channel: its category's template, else what the category's (or the channel's) name names. */
function channelSize(guildId, channel, versionId, config) {
    const tpl = templateSizeOf(guildId, channel.categoryId, config);
    if (tpl) return tpl;
    return sizeOfText(channel.categoryName, versionId) || sizeOfText(channel.name, versionId);
}

/**
 * The log channels a log of `versionId` may be posted into: the server's log
 * channels of that version or without one ("Nach Log-Seite"), never a log
 * intake (Log-Eingang, the webhook's dump, not a place to read results), each
 * with its name and Discord category from the bot cache.
 * @returns {{ channelId: string, name: string, categoryId: string, categoryName: string }[]}
 */
function candidatesFor(guildId, versionId, { config } = {}) {
    const catMap = safeCategoryMap(guildId);
    return logChannelsOf(guildId, { config })
        .filter((c) => !c.intake && (!c.versionId || c.versionId === versionId))
        .map((c) => {
            const meta = catMap[c.channelId] || {};
            return { channelId: c.channelId, name: meta.name || "", categoryId: meta.categoryId || "", categoryName: meta.categoryName || "" };
        });
}

/**
 * Whether a log without a raid, raid category or size channel may go to the
 * Ausweichkanal yet: only once its fights were read (log.raids, logTitles or
 * logChannel.readReportMeta) and either reached a boss (raidSummary lists only
 * instances with an encounter, so an instance is known and still no channel
 * fits) or the read window is over (RAIDS_LIVE_WINDOW_MS from the post, as in
 * logTitles.needsRaids: no new fight will be read). Never before the first read,
 * so a log is never parked in the Ausweichkanal only because WCL was not asked.
 */
function fallbackAllowed(log, now = Date.now()) {
    if (!log || !Array.isArray(log.raids)) return false;
    if (log.raids.length) return true;
    const posted = Number(log.postedAt || log.detectedAt) || 0;
    return posted > 0 && now - posted >= RAIDS_LIVE_WINDOW_MS;
}

/**
 * Where one log goes: { channelId, why: "raid"|"raidCategory"|"size"|"fallback" } or null.
 * The fallback only with an entry that names one and fallbackAllowed.
 * @param {object} log
 * @param {{ guildId: string, entry: object, candidates: Array, events: Array, config: object,
 *   catMap?: object, now?: number }} ctx
 */
function targetFor(log, { guildId, entry, candidates, events, config, catMap, now = Date.now() }) {
    const versionId = entry.versionId;
    if (log.eventId) {
        const ev = events.find((e) => String(e.id) === String(log.eventId));
        const cat = ev && ev.categoryId;
        const inCat = cat ? candidates.filter((c) => c.categoryId === cat) : [];
        if (inCat.length === 1) return { channelId: inCat[0].channelId, why: "raid" };
    } else {
        const cat = raidCategoryOf(log, events, catMap || safeCategoryMap(guildId));
        const inCat = cat ? candidates.filter((c) => c.categoryId === cat) : [];
        if (inCat.length === 1) return { channelId: inCat[0].channelId, why: "raidCategory" };
    }
    const size = logSize(log, versionId);
    if (size) {
        const same = candidates.filter((c) => channelSize(guildId, c, versionId, config) === size);
        if (same.length === 1) return { channelId: same[0].channelId, why: "size" };
    }
    return entry.fallbackChannelId && fallbackAllowed(log, now) ? { channelId: entry.fallbackChannelId, why: "fallback" } : null;
}

/**
 * Post one log under its post lock: "posted", "skipped" or { error }.
 * Reads the log again right before the post: the raids were awaited and an
 * earlier post awaited Discord, meanwhile a link posted by hand or the log intake
 * may have stored its button message, or the log was deleted.
 */
async function postOne(logId, { guildId, entry, candidates, events, config, catMap, now }) {
    const log = logStore.getLog(logId);
    if (!log) return "skipped";
    if (log.buttonMessageId) {
        if (log.postPending) logStore.setPostPending(log.id, false);
        return "skipped";
    }
    const target = targetFor(log, { guildId, entry, candidates, events, config, catMap, now });
    if (!target) return "skipped";
    try {
        const sent = await discord.postPayload(target.channelId, discord.logButtonPayload({
            logId: log.id,
            title: log.title,
            link: log.link,
            startMs: log.reportStart,
            doneSections: logStore.evaluatedSections(log),
        }), { guildId });
        logStore.setButtonMessage(log.id, { buttonChannelId: sent.channelId || target.channelId, buttonMessageId: sent.messageId });
        logStore.setPostPending(log.id, false);
        return "posted";
    } catch (e) {
        const msg = e && e.code === "wrong_guild" ? "Kanal gehört nicht zu diesem Server." : String((e && e.message) || e).slice(0, 120);
        logger.warn(`server ${guildId}: log ${log.reportId || log.id} not posted to ${target.channelId} (${target.why}): ${msg}`);
        return { error: msg };
    }
}

/**
 * Post the given new logs of one WCL guild entry. Never throws.
 * @param {string} guildId the server the entry belongs to
 * @param {object} entry the wclGuilds entry (versionId, fallbackChannelId)
 * @param {Array<{ id: string }>} logs the logs to post
 * @param {{ now?: number }} [opts] the time the fallback rule counts from (fallbackAllowed)
 * @returns {Promise<{ posted: number, skipped: number, error: string }>}
 */
async function postGuildLogs(guildId, entry, logs, { now = Date.now() } = {}) {
    const out = { posted: 0, skipped: 0, error: "" };
    const list = (Array.isArray(logs) ? logs : []).filter((l) => l && l.id);
    if (!guildId || !entry || !list.length) return out;
    // Without the bot (web started alone, login failed) or with the server in an
    // outage its channels and categories are unknown: a raid log would fall
    // through to the fallback channel. Post nothing; the logs stay postPending
    // and the next fetch catches them up (wclGuildSync.pendingLogs).
    if (!discord.isOnline() || !discord.isGuildAvailable(guildId)) {
        out.skipped = list.length;
        out.error = OFFLINE_MESSAGE;
        return out;
    }
    const config = settingsStore().getConfig();
    const candidates = candidatesFor(guildId, entry.versionId, { config });
    const catMap = safeCategoryMap(guildId);
    const fresh = list.map((l) => logStore.getLog(l.id) || l);
    // a linked log's raid, and for a log without one the raids of its time (raid category)
    let events = [];
    try {
        events = (await loadMatchableEvents(guildId)).events || [];
    } catch (e) {
        logger.warn(`server ${guildId}: raids for the log channel not loaded: ${e.message}`);
    }
    const errors = [];
    for (const loaded of fresh) {
        // the log intake posting this report right now: its post, the mark stays until it clears it
        const lockKey = loaded.reportId || loaded.id;
        if (!postLock.tryLock(lockKey)) { out.skipped++; continue; }
        try {
            const r = await postOne(loaded.id, { guildId, entry, candidates, events, config, catMap, now });
            if (r === "posted") out.posted++;
            else if (r === "skipped") out.skipped++;
            else errors.push(r.error);
        } finally {
            postLock.unlock(lockKey);
        }
    }
    if (errors.length) out.error = `${errors.length} Log(s) nicht gepostet: ${errors[0]}`.slice(0, 300);
    return out;
}

module.exports = { postGuildLogs, targetFor, candidatesFor, sizeOfText, channelSize, logSize, raidCategoryOf, fallbackAllowed };
