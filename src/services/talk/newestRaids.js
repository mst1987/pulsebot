// "Newest raids" (docs/discord-servers.md "Neueste Raids"): when a PuG server
// (pugServers.js) creates raids, every channel that shows its raid overviews
// gets one short message about the raids it created in the last 72 hours.
//
// Form: a drawn card (newestRaidsImage.js) of the next three raids by start -
// zone picture, title, day + time, lead, fill bar - with the channel links below
// and "+n more until <day> - All raids on the web" (newestRaidsMessage.js). The
// card follows the visual switch `overviewWeekStrip` (discordVisuals, per server).
// Switched off, or the render failing, the text form takes over (also top three);
// after a failed render no fingerprint is kept, so the next run draws again.
// Zone pictures come through loadCover; a URL that failed is not tried again for
// an hour (loadCover caches only hits).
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
//      (`since`): a new message shows the fresh raids, then the old one goes
//      (sending fails: the old one stays, the next run tries again). Also when
//      the new raid lands outside the top three - it is counted in "+n more".
//   2. else the message has stood 48 hours: it goes, without a successor.
//   3. else what it shows changed (a raid cancelled, renamed, started, the fill
//      moved - hash over the payload incl. the SVG): edited in place with the
//      picture replaced; nothing left = deleted.
//   A channel that is no target any more loses its message and its record.
//   Every channel must lie on the server it is expected on (Falle #22), else
//   nothing is sent and the record keeps the error `wrong_guild`.
// `since` is why the first run after the deploy (and a newly linked channel)
// posts nothing for raids that already exist: only a raid created later starts
// a message - and that one then lists the older fresh raids too. A channel seen
// first gets the start of the job in this process resp. the creation of the
// raid that nudged the run as `since`, so that raid still counts.
//
// Runs: a debounced nudge after an event is created, edited, cancelled, reopened
// or deleted (eventCreate.js, eventManage.js; 30 s, so a series ends in one
// message), a debounced nudge when signups of one of the (at most three) raids
// a message shows in full change (`shownIds`, signupStore.onSignupsChanged) and a sweep every 5 minutes (web/http/jobs.js). One run at a time;
// nothing while the bot is offline.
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
const signupStore = require("../../stores/events/signupStore");
const { ownSignUps } = require("../events/eventSources");
const { approvedSetupOf } = require("../setup/setupCore");
const { signupEventIdOf } = require("../../utils/raidGroup");
const { accountCount } = require("../../utils/signup/capacity");
const { signupStatus } = require("../../utils/attendance");
const { nameFromSignups } = require("../../utils/discord/mentionName");
const { raidPicture } = require("../events/overview/raidOverviewPanel");
const { loadCover } = require("../discord/discordEventCover");
const { visualOn, withImages } = require("../discord/discordImage");
const { buildNewestRaidsMessage, payloadHash, sortRaids, MAX_RAIDS } = require("./newestRaidsMessage");
const logger = require("../../logger").child("newestRaids");

const HOUR_MS = 60 * 60 * 1000;
const FRESH_MS = 72 * HOUR_MS;
const LIFETIME_MS = 48 * HOUR_MS;
const DEBOUNCE_MS = 30 * 1000;
const SWEEP_MS = 5 * 60 * 1000;
const CHANNEL_MISSING = "Kanal nicht gefunden oder kein Textkanal.";
/** The switch of the drawn card (discordVisuals): the one of the overviews' drawn week strip. */
const VISUAL_KEY = "overviewWeekStrip";
/** A zone picture that did not load is not fetched again for this long (loadCover caches only hits). */
const COVER_RETRY_MS = HOUR_MS;
/** How long a run waits for Discord to name a lead that did not sign up. */
const NAME_WAIT_MS = 1500;

const str = (v) => String(v === undefined || v === null ? "" : v).trim();

function isUnknownMessage(e) {
    return !!(e && (e.code === 10008 || /unknown message/i.test(e.message || "")));
}

/** Only a channel Discord says is gone (10003 / 404) counts as missing; anything unclear keeps the record. */
function isMissingChannel(e) {
    return !!(e && (e.code === 10003 || e.status === 404 || e.httpStatus === 404));
}

const WRONG_GUILD = "wrong_guild";

/**
 * The text channel of a target, but only on the server it is expected on (link: `to`, overview: its
 * guildId). Channels of links and overviews are not bound to their server when saved (Falle #22).
 */
async function channelOf(channelId, guildId) {
    const channel = await discord.fetchTextChannel(channelId, CHANNEL_MISSING);
    if (!guildId || String(channel.guildId || "") !== String(guildId)) {
        throw Object.assign(new Error("Kanal liegt auf einem anderen Server."), { code: WRONG_GUILD });
    }
    return channel;
}

const errorText = (e, fallback) => (e && e.code === WRONG_GUILD ? WRONG_GUILD : (e && e.message) || fallback);

const sameAnnounced = (a, b) => {
    const ka = Object.keys(a || {});
    return ka.length === Object.keys(b || {}).length && ka.every((k) => (b || {})[k] === a[k]);
};

/**
 * Every channel a PuG server's newest raids go to: channelId ->
 * `{ channelId, guildId, lang, accepts: [(event) => boolean] }`.
 */
function targetsOf(config, { overviews = raidOverviewStore.listOverviews(), links = guildRoles.links(config) } = {}) {
    const pugs = new Set(pugServerIds(config));
    const targets = new Map();
    const add = (channelId, guildId, lang, accepts) => {
        const id = str(channelId);
        if (!id || !str(guildId)) return;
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

/** The live channel -> category map of a server; empty when the bot does not see it. */
function categoryMapOf(guildId) {
    try {
        return discord.getChannelCategoryMap(guildId) || {};
    } catch {
        return {};
    }
}

/**
 * The own events of the PuG servers created in the last 72 hours that are still ahead and shown. Their
 * category is the one the raid overviews group them by (eventSources placement): the live category of the
 * raid's channel first, the stored one second.
 */
function freshRaids(config, now = Date.now()) {
    const nowSec = Math.floor(now / 1000);
    const cutoff = now - FRESH_MS;
    return pugServerIds(config).flatMap((gid) => {
        const catMap = categoryMapOf(gid);
        return eventStore.listEvents(gid, {
            where: (raw) => (Number(raw.createdAt) || 0) >= cutoff && raw.status !== "cancelled",
        }).map((e) => {
            const meta = catMap[e.channelId];
            const signUps = ownSignUps(signupEventIdOf(e));
            return {
                ...e,
                ...(meta && meta.categoryId ? { categoryId: meta.categoryId } : {}),
                signUps,
                counts: accountCount(signUps, signupStatus),
                setupDone: !!approvedSetupOf(e),
            };
        });
    }).filter((e) => (Number(e.startTime) || 0) > nowSec
        && !isRaidSibling(e)
        && isVersionVisible(versionOfEvent(e, { config }), config));
}

/** The announced ids that are still within the 72 hours. */
function recentAnnounced(announced, now) {
    const out = {};
    for (const [id, at] of Object.entries(announced || {})) if (!at || at >= now - FRESH_MS) out[id] = at;
    return out;
}

const failedCovers = new Map();

/** A zone picture as a data URI, "" when there is none or it did not load (then not again for an hour). */
async function coverOf(url, now) {
    if (!url) return "";
    if (failedCovers.get(url) > now) return "";
    const uri = await loadCover(url);
    if (uri) {
        failedCovers.delete(url);
        return uri;
    }
    failedCovers.set(url, now + COVER_RETRY_MS);
    return "";
}

/**
 * What the card of `raids` needs (zone pictures, the leads' plain names - never a mention in a
 * picture), or null when the drawn picture is switched off for the channel's server.
 */
async function cardFor(target, raids, config, now) {
    if (!visualOn(config, VISUAL_KEY, target.guildId)) return null;
    const shown = sortRaids(raids).slice(0, MAX_RAIDS);
    const covers = {};
    const leaders = {};
    const unnamed = [];
    for (const e of shown) {
        covers[e.id] = await coverOf(raidPicture(e), now);
        if (!e.leaderId) continue;
        leaders[e.id] = nameFromSignups(e.signUps, e.leaderId);
        if (!leaders[e.id]) unnamed.push(e);
    }
    for (const e of unnamed) {
        const names = await discord.resolveUserNames(e.guildId, [e.leaderId], { waitMs: NAME_WAIT_MS }).catch(() => ({}));
        leaders[e.id] = str((names || {})[String(e.leaderId)]);
    }
    return { covers, leaders };
}

const renderWarned = new Set();

/**
 * The payload for discord.js: the card rendered into its file (replacing the old one on an edit), or -
 * when rendering fails - the text form, which drops the old file (`ok: false`: the caller stores no
 * fingerprint, so the next run draws again). Warned once per channel until a picture comes through again.
 */
function rendered(target, payload, raids, now) {
    const key = `newest:${target.channelId}`;
    try {
        const out = withImages(payload, { key });
        renderWarned.delete(key);
        return { payload: out, ok: true };
    } catch (e) {
        if (!renderWarned.has(key)) logger.warn(`Kanal ${target.channelId}: Bild nicht gezeichnet, nur Text: ${(e && e.message) || e}`);
        renderWarned.add(key);
        return { payload: withImages(buildNewestRaidsMessage(raids, { lang: target.lang, now })), ok: false };
    }
}

/** The raids a message shows in full (the first three by start), the ones whose signups change it. */
const shownIdsOf = (raids) => sortRaids(raids).slice(0, MAX_RAIDS).map((e) => String(e.id));

/** The message of a channel (card or text) and its fingerprint. */
async function messageFor(target, raids, config, now) {
    const card = await cardFor(target, raids, config, now);
    const payload = buildNewestRaidsMessage(raids, { lang: target.lang, card, now });
    return { payload, hash: payloadHash(payload, target.lang) };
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
async function syncChannel(target, raids, { now, since = now, config = {} }) {
    let entry = store.getChannel(target.channelId);
    if (!entry) entry = store.setChannel(target.channelId, { guildId: target.guildId, since });
    const base = { channelId: target.channelId, guildId: target.guildId };
    const mine = raids.filter((e) => target.accepts.some((fn) => fn(e)));
    const announced = recentAnnounced(entry.announced, now);
    const isNew = mine.some((e) => !announced[e.id] && (Number(e.createdAt) || 0) >= (Number(entry.since) || 0));
    const cleared = { messageId: "", eventIds: [], shownIds: [], hash: "" };
    // nothing to do but the bookkeeping: written only when it changed
    const keep = () => {
        if (!sameAnnounced(announced, entry.announced) || entry.error) store.setChannel(target.channelId, { announced, error: "" });
    };
    try {
        if (isNew) {
            // the new message first: when sending fails, the old one stays and the next run tries again
            const channel = await channelOf(target.channelId, target.guildId);
            const { payload, hash } = await messageFor(target, mine, config, now);
            const out = rendered(target, payload, mine, now);
            const posted = await channel.send(out.payload);
            for (const e of mine) announced[e.id] = Number(e.createdAt) || now;
            store.setChannel(target.channelId, {
                guildId: target.guildId, messageId: posted.id, postedAt: now, eventIds: mine.map((e) => e.id),
                shownIds: shownIdsOf(mine), announced, hash: out.ok ? hash : "", error: "",
            });
            if (entry.messageId) {
                try {
                    await deleteMessage(channel, entry.messageId);
                } catch (e) {
                    logger.warn(`Kanal ${target.channelId}: alte Nachricht nicht gelöscht: ${(e && e.message) || e}`);
                }
            }
            return { ...base, status: "posted", messageId: posted.id };
        }
        if (!entry.messageId) {
            keep();
            return { ...base, status: "idle" };
        }
        const expired = now - entry.postedAt >= LIFETIME_MS;
        if (expired || !mine.length) {
            const channel = await channelOf(target.channelId, target.guildId);
            await deleteMessage(channel, entry.messageId);
            store.setChannel(target.channelId, { ...cleared, announced, error: "" });
            return { ...base, status: expired ? "expired" : "emptied" };
        }
        const { payload, hash } = await messageFor(target, mine, config, now);
        if (hash === entry.hash) {
            keep();
            return { ...base, status: "unchanged", messageId: entry.messageId };
        }
        const channel = await channelOf(target.channelId, target.guildId);
        const message = await channel.messages.fetch(entry.messageId);
        const out = rendered(target, payload, mine, now);
        await message.edit(out.payload);
        store.setChannel(target.channelId, {
            eventIds: mine.map((e) => e.id), shownIds: shownIdsOf(mine), announced, hash: out.ok ? hash : "", error: "",
        });
        return { ...base, status: "edited", messageId: entry.messageId };
    } catch (e) {
        // deleted by hand in Discord: forgotten, never posted again for the same raids
        if (isUnknownMessage(e)) {
            store.setChannel(target.channelId, { ...cleared, announced, error: "" });
            return { ...base, status: "forgotten" };
        }
        const message = errorText(e, "Neueste Raids konnten nicht aktualisiert werden.");
        // logged once per failure, not on every sweep
        if (entry.error !== message) {
            logger.warn(`Kanal ${target.channelId}: ${e && e.code === WRONG_GUILD ? e.message : message}`);
            store.setChannel(target.channelId, { error: message });
        }
        return { ...base, status: "error", error: message };
    }
}

/**
 * A channel that is no target any more: its message goes, then its record. A channel Discord says is gone
 * (10003/404) is forgotten too; on any other failure (or a channel on another server) the record stays.
 */
async function dropChannel(entry) {
    try {
        if (entry.messageId) {
            const channel = await channelOf(entry.channelId, entry.guildId);
            await deleteMessage(channel, entry.messageId);
        }
    } catch (e) {
        if (!isMissingChannel(e)) {
            const message = errorText(e, "Nachricht nicht gelöscht.");
            if (entry.error !== message) {
                logger.warn(`Kanal ${entry.channelId} (kein Ziel mehr): ${e && e.code === WRONG_GUILD ? e.message : message}`);
                store.setChannel(entry.channelId, { error: message });
            }
            return { channelId: entry.channelId, status: "error", error: message };
        }
    }
    store.removeChannel(entry.channelId);
    return { channelId: entry.channelId, status: "dropped" };
}

// The earliest moment a channel seen for the first time may count raids from (its `since`): the start of the
// job in this process, or the creation of the raid that nudged the run. Consumed by the next run.
let seedFloor = null;

function lowerSeedFloor(at) {
    const t = Number(at);
    if (!Number.isFinite(t) || t <= 0) return;
    seedFloor = seedFloor === null ? t : Math.min(seedFloor, t);
}

async function runSync({ now = Date.now(), config = getConfig() } = {}) {
    if (!discord.isOnline()) return { status: "offline", results: [] };
    const since = seedFloor === null ? now : Math.min(now, seedFloor);
    seedFloor = null;
    const targets = targetsOf(config);
    const raids = freshRaids(config, now);
    // the raid channels' state (link or "channel missing") before the lines are built
    if (targets.size && raids.length) await linkCheck.checkChannels(raids.map((e) => ({ guildId: e.guildId, channelId: e.channelId })));
    const results = [];
    for (const target of targets.values()) results.push(await syncChannel(target, raids, { now, since, config }));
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

/**
 * Sync after a pause; a burst of nudges (a series, a cancel) collapses into one run. `since`: the creation
 * time of the raid behind the nudge, so a channel seen for the first time in that run still counts it.
 */
function scheduleNewestRaids({ delayMs = DEBOUNCE_MS, since } = {}) {
    lowerSeedFloor(since === undefined ? Date.now() : since);
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
        debounceTimer = null;
        syncNewestRaids().catch((e) => logger.error(e.message));
    }, delayMs);
    if (debounceTimer.unref) debounceTimer.unref();
    return debounceTimer;
}

let stopFn = null;

/**
 * Whether a message shows the raid `eventId` in full (one of its three columns or lines - its fill is
 * drawn, so a signup changes it); the raids under "+n more" are only counted. A record from before
 * `shownIds` falls back to its first three `eventIds`.
 */
function isShown(eventId) {
    const id = str(eventId);
    return !!id && store.listChannels().some((entry) => {
        if (!entry.messageId) return false;
        const shown = entry.shownIds.length ? entry.shownIds : entry.eventIds.slice(0, MAX_RAIDS);
        return shown.map(String).includes(id);
    });
}

/** The sweep every `intervalMs` (the first after `firstDelayMs`, once the bot is logged in). Idempotent. */
function startNewestRaids({ intervalMs = SWEEP_MS, firstDelayMs = 60 * 1000 } = {}) {
    if (stopFn) return stopFn;
    lowerSeedFloor(Date.now());
    const run = () => syncNewestRaids().catch((e) => logger.error(e.message));
    const first = setTimeout(run, firstDelayMs);
    if (first.unref) first.unref();
    const interval = setInterval(run, intervalMs);
    if (interval.unref) interval.unref();
    // a signup changes a drawn fill bar: the same debounced nudge, only for raids a message shows
    const unsubscribe = signupStore.onSignupsChanged((eventId) => {
        if (isShown(eventId)) scheduleNewestRaids();
    });
    stopFn = () => {
        unsubscribe();
        clearTimeout(first);
        clearInterval(interval);
        clearTimeout(debounceTimer);
        debounceTimer = null;
        seedFloor = null;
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
    _internal: { targetsOf, freshRaids, runSync, cardFor, isShown, clearCoverMemo: () => { failedCovers.clear(); renderWarned.clear(); } },
};
