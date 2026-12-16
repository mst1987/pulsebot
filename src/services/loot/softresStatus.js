// The softres card in the raid channel (Oct 2026): the softres.it list posted as
// ONE raid card with the softres icon, the instances, the start, "SR per player"
// and how many of the raid have entered their soft reserves ("Signed up 14 / 25"),
// a link button and "Who is missing?" (softresMissingBot.js).
//
//   * readStatus(eventId)          - one GET of the softres.it raid page
//                                    (utils/loot/softres.fetchRaid) matched
//                                    against who is expected in the raid
//   * postSoftresCard(...)         - the web's "Softres posten" (raidDetail.js):
//                                    read fresh, post or edit the card
//   * refreshSoftresCard(eventId)  - edit the posted card, only when the count or
//                                    the missing names changed
//   * startSoftresStatus()         - the one job (web/http/jobs.js): every 10
//                                    minutes the cards of raids starting in the
//                                    next 7 days or at most 2 h ago, one by one
//
// Who is expected: the slots of the approved setup (own events), else every
// active signup (no sign-off, bench or absence) — own and Raid-Helper events alike.
// A raid of a raid group (#811) counts only its own raiders: the approved setup,
// else the slots of its setup draft (not the bench, it does not ride along) —
// the group shares one signup, so the signups say nothing about one raid. With
// nobody placed yet and only one list in the group, every active signup counts.
//
// A raid group shares ONE card: every raid keeps its own list (eventSoftresStore,
// by event id), and the card shows them all — one block per raid ("Raid 2 of 3",
// its own accent colour, the icon of its first instance, its instances and counts),
// a link button and a "Who is missing? (Raid n)" per raid; one list in a group gets
// its block too, so the card always says which raid it is for. The message ids
// always sit on the record of the group's first raid (the anchor), a record with
// just the card when that raid has no list itself — the first raid cannot be
// dissolved, a further one can. A card still anchored at a further raid (posted
// before) moves there at its next post or edit.
// Raid-Helper data comes from the stored snapshots only (eventSources.getStoredEvent,
// raidhelperEventsStore), never from Raid-Helper itself (1000 requests a day).
//
// A reserve counts for a raider by the Discord id softres.it carries (a reserve
// made with a Discord login), else by the character name — case and accents do
// not matter — against every character of the raider in the event's version.
// Hidden reserves without the admin token, or any failure, leave the count out:
// the card is still posted, just without "Signed up" and "Who is missing?".
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, escapeMarkdown } = require("discord.js");
const softres = require("../../utils/loot/softres");
const {
    getEventSoftres, listEventSoftres, markEventSoftresPosted, clearEventSoftresPosted, setEventSoftresStatus,
} = require("../../stores/events/eventSoftresStore");
const eventStore = require("../../stores/events/eventStore");
const { readSnapshot } = require("../../stores/events/raidhelperEventsStore");
const { getProfile, charactersOfVersion } = require("../../stores/roster/raiderProfileStore");
const { getStoredEvent } = require("../events/eventSources");
const { versionOfEvent } = require("../versions/mainVersion");
const { approvedSetupOf } = require("../setup/setupCore");
const { embedColor } = require("../events/embedLook");
const { signupStatus } = require("../../utils/attendance");
const { inRaidGroup, raidIndexOf } = require("../../utils/raidGroup");
const { groupEvents } = require("../events/raidGroup");
const discord = require("../discord/discord");
const linkCheck = require("../discord/linkCheck");
const { eventLang } = require("../discord/botLanguage");
const { tr } = require("../../utils/i18n/botText");
const { wowIconUrl } = require("../../config/menu");
const { RAID_GROUP_COLORS } = require("../../config/constants");
const logger = require("../../logger").child("softresStatus");

const SOFTRES_ICON = "https://softres.it/apple-touch-icon.png";
const SOFTRES_MISSING_PREFIX = "softres-missing";
// A group card holds at most 8 raids: 8 link buttons (2 rows) + 8 "Who is missing?" (2 rows) ≤ 5 rows.
const MAX_GROUP_RAIDS = 8;
const SOFTRES_PING_PREFIX = "softres-ping";
/** Signups that do not come to the raid. */
const INACTIVE = new Set(["absence", "bench"]);

const INTERVAL_MS = 10 * 60 * 1000;
const FIRST_DELAY_MS = 2 * 60 * 1000;
const AHEAD_S = 7 * 24 * 60 * 60;
const BEHIND_S = 2 * 60 * 60;

/** A character name for matching: lower case, no accents, no realm suffix. */
function nameKey(name) {
    return softres.normalizeTitle(String(name || "").trim().split("-")[0]).replace(/\s+/g, "");
}

/**
 * The event of an id: its stored shape (own events and the Raid-Helper snapshot),
 * else the synced Raid-Helper list; `raw` is the own event itself (its setup).
 */
function resolveEvent(eventId) {
    const id = String(eventId || "").trim();
    if (!id) return { event: null, raw: null };
    const raw = eventStore.isOwnEventId(id) ? eventStore.getEvent(id) : null;
    let event = getStoredEvent(id);
    if (!event) {
        const synced = (readSnapshot().events || []).find((e) => String(e.id) === id);
        event = synced ? { source: "raidhelper", ...synced } : null;
    }
    return { event, raw };
}

function charNames(entry) {
    const names = [entry && entry.character, entry && entry.name];
    for (const c of (entry && Array.isArray(entry.characters)) ? entry.characters : []) {
        names.push(typeof c === "string" ? c : c && (c.character || c.name));
    }
    return names.map((n) => String(n || "").trim()).filter(Boolean);
}

/**
 * Who is expected to enter soft reserves: `[{ userId, names, label }]`, one per
 * raider — names are every character a reserve may carry (slot/signup, the
 * signup's other characters, the profile's characters of the event's version).
 */
function lineupOf(event, raw) {
    const approved = approvedSetupOf(raw);
    if (approved) return approved.groups.flatMap((g) => g.slots || []);
    // A raid of a group: who stands in this raid's draft. The bench stays out — it does not ride along.
    if (inRaidGroup(raw)) {
        const draft = ((raw.setup && raw.setup.groups) || []).flatMap((g) => (g && g.slots) || []);
        // Nobody placed yet and the group's only list: the whole signup is expected, as before #811.
        if (draft.length || listsInGroup(raw) > 1) return draft;
    }
    // A further raid's stored shape carries the group's (first raid's) signups.
    return ((event && event.signUps) || []).filter((s) => !INACTIVE.has(signupStatus(s)));
}

/** How many raids of the event's group have a softres list. */
function listsInGroup(raw) {
    return groupEvents(raw).filter((r) => { const sr = getEventSoftres(r.id); return Boolean(sr && sr.url); }).length;
}

function expectedRaiders(event, raw) {
    const entries = lineupOf(event, raw);
    const versionId = event ? versionOfEvent(event) : "";
    const byUser = new Map();
    for (const e of entries) {
        const userId = String((e && e.userId) || "").trim();
        if (!userId) continue;
        const known = byUser.get(userId) || { userId, names: [], label: "" };
        const own = charNames(e);
        if (!known.label && own[0]) known.label = own[0];
        known.names.push(...own);
        byUser.set(userId, known);
    }
    for (const r of byUser.values()) {
        r.names.push(...charactersOfVersion(getProfile(r.userId), versionId).map((c) => c.name));
        r.names = [...new Set(r.names.filter(Boolean))];
        if (!r.label) r.label = r.names[0] || "";
    }
    return [...byUser.values()];
}

/**
 * Which expected raiders have a reserve. A reserve counts once, in three passes:
 * Discord id AND character name, then the name alone, then the Discord id alone —
 * so one account entering for a friend too (two reserves with its id) does not
 * take the friend's reserve. `{ filled, missing, matched: [{ raider, reserve }] }` of the expected.
 */
function matchReserves(expected = [], reserves = []) {
    const open = reserves.slice();
    const take = (pred) => {
        const i = open.findIndex(pred);
        if (i < 0) return null;
        return open.splice(i, 1)[0];
    };
    const byId = (r) => (res) => Boolean(res.discordId) && res.discordId === r.userId;
    const byName = (r) => {
        const keys = new Set(r.names.map(nameKey).filter(Boolean));
        return (res) => keys.has(nameKey(res.name));
    };
    const passes = [
        (r) => { const id = byId(r); const name = byName(r); return (res) => id(res) && name(res); },
        byName,
        byId,
    ];
    let rest = expected.slice();
    const reserveOf = new Map();
    for (const pass of passes) {
        const next = [];
        for (const r of rest) {
            const hit = take(pass(r));
            if (hit) reserveOf.set(r, hit);
            else next.push(r);
        }
        rest = next;
    }
    // All lists in the order of `expected`, whichever pass found them; `matched` pairs each
    // raider with the reserve that counted for them (the setup's loot, #1037).
    const filled = expected.filter((r) => reserveOf.has(r));
    return { filled, missing: rest, matched: filled.map((raider) => ({ raider, reserve: reserveOf.get(raider) })) };
}

/** The missing raiders as a stable key — the job edits the card only when it changes. */
const missingKeyOf = (missing) => missing.map((m) => m.userId).sort().join("|");

/** One softres.it read serves every click within this window (25 clicks ≠ 25 requests). */
const FETCH_CACHE_MS = 60 * 1000;
// raidId → { at, promise } of the last read; a failed read is dropped at once.
const fetchCache = new Map();

function clearFetchCache() {
    fetchCache.clear();
}

/** softres.fetchRaid, shared for FETCH_CACHE_MS per raid — also by clicks arriving while it runs. */
function fetchRaidCached(raidId, token, now = Date.now()) {
    const key = `${raidId}|${token ? "t" : ""}`;
    const hit = fetchCache.get(key);
    if (hit && now - hit.at < FETCH_CACHE_MS) return hit.promise;
    const promise = softres.fetchRaid(raidId, token);
    fetchCache.set(key, { at: now, promise });
    promise.catch(() => { if (fetchCache.get(key) && fetchCache.get(key).promise === promise) fetchCache.delete(key); });
    for (const [k, v] of fetchCache) if (now - v.at >= FETCH_CACHE_MS) fetchCache.delete(k);
    return promise;
}

/**
 * Read softres.it once and count. `{ ok: false, reason }` when there is nothing to
 * count (no list, hidden reserves without the token, softres.it down, nobody
 * expected); else `{ ok, filled, expected, missing: [{ userId, label }], reserveLimit,
 * instances, missingKey, checkedAt }`. Never throws.
 */
async function readStatus(eventId, { event, raw, sr } = {}) {
    const record = sr || getEventSoftres(eventId);
    const checkedAt = Math.floor(Date.now() / 1000);
    if (!record || !record.raidId) return { ok: false, reason: "no_softres", checkedAt };
    let raid;
    try {
        raid = await fetchRaidCached(record.raidId, record.token);
    } catch (e) {
        logger.warn(`softres ${record.raidId} for ${eventId}: ${e.message}`);
        return { ok: false, reason: "fetch_failed", checkedAt };
    }
    const base = { reserveLimit: raid.reserveLimit, instances: raid.instances, checkedAt };
    if (raid.hideReserves && !raid.isManager) return { ...base, ok: false, reason: "hidden" };
    const resolved = event ? { event, raw: raw !== undefined ? raw : resolveEvent(eventId).raw } : resolveEvent(eventId);
    const expected = expectedRaiders(resolved.event, resolved.raw);
    if (!expected.length) return { ...base, ok: false, reason: "nobody_expected" };
    const { filled, missing } = matchReserves(expected, raid.reserves);
    return {
        ...base,
        ok: true,
        filled: filled.length,
        expected: expected.length,
        missing: missing.map((m) => ({ userId: m.userId, label: m.label })),
        missingKey: missingKeyOf(missing),
    };
}

/** The instance names of the list ("Karazhan · Gruul's Lair"), the stored ones when softres.it gave none. */
function instancesLine(sr, status) {
    const codes = (status && status.instances && status.instances.length) ? status.instances : ((sr && sr.instances) || []);
    return codes.map((c) => softres.nameOf(c) || c).filter(Boolean).join(" · ");
}

/** The options of discord.postLink/editLink for the softres card, in the event's language. */
function softresCardOpts(event, sr, status, { message = "", lang } = {}) {
    const l = lang || eventLang(event);
    const start = Number(event && event.startTime) || 0;
    const amount = Number((status && status.reserveLimit) || (sr && sr.amount) || 0);
    const ok = Boolean(status && status.ok);
    const facts = [];
    if (start) facts.push([tr(l, "Start"), `<t:${start}:d> <t:${start}:t> · <t:${start}:R>`]);
    if (amount) facts.push([tr(l, "SR per player"), String(amount)]);
    if (ok) facts.push([tr(l, "Entered"), `${status.filled} / ${status.expected}`]);
    let color;
    try { color = embedColor(event); } catch { color = undefined; }
    const checkedAt = Number(status && status.checkedAt) || 0;
    return {
        url: sr.url,
        kicker: String((event && event.title) || "").trim(),
        title: "Softres",
        thumbnail: SOFTRES_ICON,
        lines: [instancesLine(sr, status)],
        message,
        facts,
        color,
        label: tr(l, "Open Softres"),
        buttons: ok && event && event.id
            ? [new ButtonBuilder().setCustomId(`${SOFTRES_MISSING_PREFIX}:${event.id}`).setLabel(tr(l, "Who is missing?")).setStyle(ButtonStyle.Secondary)]
            : [],
        note: checkedAt ? tr(l, "Last changed {time}", { time: `<t:${checkedAt}:R>` }) : "",
    };
}

/** The accent bar of raid `n` of a group: RAID_GROUP_COLORS (config/constants.js) in order, raid 1 the first, then round again. */
function raidColor(n) {
    const i = Math.max(0, (Number(n) || 1) - 1);
    return RAID_GROUP_COLORS[i % RAID_GROUP_COLORS.length];
}

/** The picture of a raid's block: the icon of its first instance, else the softres icon. */
function raidThumbnail(sr, status) {
    const codes = (status && status.instances && status.instances.length) ? status.instances : ((sr && sr.instances) || []);
    const icon = codes.length ? softres.iconOf(codes[0]) : "";
    return icon ? wowIconUrl(icon) : SOFTRES_ICON;
}

/** A raid's block on the group card: "Raid 2 of 3 · Zul'Aman 2", "Softres · Raid 2" linked to its list, instances, facts. */
function groupBlock(entry, total, l) {
    // The raid's title is the orga's free text: escaped, so "*Kara*" or "[x](url)" stays text in the line above the heading.
    const raidTitle = escapeMarkdown(String(entry.title || "").trim(), { maskedLink: true, heading: true });
    const heading = tr(l, "Softres · Raid {n}", { n: entry.index }).replace(/[[\]]/g, "");
    const url = linkCheck.externalLink(entry.sr.url);
    const amount = Number((entry.shown && entry.shown.reserveLimit) || entry.sr.amount || 0);
    const facts = [];
    if (amount) facts.push([tr(l, "SR per player"), String(amount)]);
    if (entry.shown && entry.shown.ok) facts.push([tr(l, "Entered"), `${entry.shown.filled} / ${entry.shown.expected}`]);
    return {
        kicker: [tr(l, "Raid {n} of {m}", { n: entry.index, m: total }), raidTitle].filter(Boolean).join(" · "),
        title: url ? `[${heading}](${url})` : heading,
        text: instancesLine(entry.sr, entry.shown),
        facts,
        thumbnail: raidThumbnail(entry.sr, entry.shown),
        color: raidColor(entry.index),
    };
}

/**
 * The options of discord.postLink/editLink for the ONE card of a raid group (#811):
 * a block per raid with a list (its own colour, number, instances, facts and picture),
 * what they share once (the orga's message, the start, "Last changed"). `entries`
 * [{ eventId, index, title, sr, shown }] by index (at most 8, so at most two rows of
 * link buttons and two of "Who is missing?"), `total` the raids of the group.
 * `event` is the group's first raid (start, language); the raids take RAID_GROUP_COLORS in order.
 */
function groupCardOpts(event, entries, { message = "", lang, total } = {}) {
    const l = lang || eventLang(event);
    const start = Number(event && event.startTime) || 0;
    const facts = [];
    if (start) facts.push([tr(l, "Start"), `<t:${start}:d> <t:${start}:t> · <t:${start}:R>`]);
    const m = Math.max(Number(total) || 0, ...entries.map((e) => e.index));
    // A link button only for a list with a checked https link; a raid without one keeps its block, just no button.
    const links = entries
        .map((e) => ({ e, url: linkCheck.externalLink(e.sr && e.sr.url) }))
        .filter((x) => x.url)
        .map(({ e, url }) => new ButtonBuilder()
            .setLabel(tr(l, "Softres Raid {n}", { n: e.index })).setStyle(ButtonStyle.Link).setURL(url));
    const missing = entries.filter((e) => e.shown && e.shown.ok).map((e) => new ButtonBuilder()
        .setCustomId(`${SOFTRES_MISSING_PREFIX}:${e.eventId}`)
        .setLabel(tr(l, "Who is missing? (Raid {n})", { n: e.index }))
        .setStyle(ButtonStyle.Secondary));
    // "Who is missing?" in rows of their own, under the links.
    const rows = [];
    for (let i = 0; i < missing.length; i += 5) rows.push(new ActionRowBuilder().addComponents(missing.slice(i, i + 5)));
    const checkedAt = Math.max(0, ...entries.map((e) => Number(e.shown && e.shown.checkedAt) || 0));
    return {
        url: entries[0].sr.url,
        blocks: entries.map((e) => groupBlock(e, m, l)),
        message,
        facts,
        buttons: [...links, ...rows],
        note: checkedAt ? tr(l, "Last changed {time}", { time: `<t:${checkedAt}:R>` }) : "",
    };
}

/**
 * The lists one card shows: in a raid group of two or more raids every raid with a
 * list, by index; else the event's own list. `{ lists: [{ eventId, index, title, sr }], primaryId, groupIds }`
 * — `groupIds` every raid of the group (the first raid first), null outside a group.
 */
function cardLists(eventId) {
    const id = String(eventId || "").trim();
    const raw = id && eventStore.isOwnEventId(id) ? eventStore.getEvent(id) : null;
    if (raw && inRaidGroup(raw)) {
        const raids = groupEvents(raw);
        if (raids.length > 1) {
            const lists = raids
                .map((r) => ({ eventId: String(r.id), index: raidIndexOf(r), title: r.title, sr: getEventSoftres(r.id) }))
                .filter((e) => e.sr && e.sr.url)
                .slice(0, MAX_GROUP_RAIDS);
            return { lists, primaryId: String(raids[0].id), groupIds: raids.map((r) => String(r.id)) };
        }
    }
    const sr = getEventSoftres(id);
    return { lists: sr && sr.url ? [{ eventId: id, index: 1, title: raw && raw.title, sr }] : [], primaryId: id, groupIds: null };
}

const hasCard = (sr) => Boolean(sr && sr.postedChannelId && sr.postedMessageId);

/**
 * The record of a group holding the posted card: the first raid's, else (a card
 * posted before the anchor moved there) the first further raid with message ids.
 * `{ eventId, sr }` or null — the record may have no list of its own.
 */
function anchorOf({ primaryId, groupIds }) {
    for (const id of [primaryId, ...groupIds.filter((g) => g !== primaryId)]) {
        const sr = getEventSoftres(id);
        if (hasCard(sr)) return { eventId: id, sr };
    }
    return null;
}

/** Keep the card's ids at the group's first raid (a record with just the card when it has no list); the others forget them. */
function moveAnchor({ primaryId, groupIds }, { channelId, messageId, message }) {
    markEventSoftresPosted(primaryId, { channelId, messageId, message, create: true });
    for (const id of groupIds) if (id !== primaryId) clearEventSoftresPosted(id);
}

/**
 * The card of a group: always the block card, one list too (its block says which raid
 * it belongs to). `ev` — the route's event (its fields win for its own raid).
 */
function groupOpts({ primaryId, groupIds }, entries, message, ev) {
    const own = ev && String(ev.id) === String(primaryId) ? ev : undefined;
    return groupCardOpts(cardEvent(primaryId, ev || { id: primaryId }, own), entries, { message, total: groupIds.length });
}

/**
 * Read every list of a group card, one after the other. `given` — statuses read
 * already (eventId → status), `override` — event fields of the route (eventId → event).
 * `shown` is what the card shows: softres.it unreachable keeps the last count.
 */
async function readEntries(lists, { given = {}, override = {} } = {}) {
    const out = [];
    for (const l of lists) {
        let status = given[l.eventId];
        if (!status) {
            const { event, raw } = resolveEvent(l.eventId);
            const own = override[l.eventId];
            const ev = (event || own) ? { ...(event || {}), ...(own || {}), id: l.eventId } : undefined;
            status = await readStatus(l.eventId, { event: ev, raw, sr: l.sr });
        }
        const shown = status.reason === "fetch_failed" && l.sr.status && l.sr.status.ok ? { ...l.sr.status } : status;
        out.push({ ...l, status, shown });
    }
    return out;
}

/** A raid in its stored shape (kicker, start, colour, language of the card); `own` — the route's fields on top. */
function cardEvent(primaryId, fallback, own) {
    const { event } = resolveEvent(primaryId);
    if (!event) return fallback;
    return { ...event, ...(own || {}), id: primaryId };
}

function rememberStatus(eventId, status) {
    setEventSoftresStatus(eventId, {
        ok: status.ok, filled: status.filled, expected: status.expected, missingKey: status.missingKey, checkedAt: status.checkedAt,
    });
}

/**
 * Post (or edit in place) the softres card of an event — the web's "Softres
 * posten". Reads softres.it fresh first. `event` is the route's own lookup (its
 * channel is trusted), `message` the orga's text. Returns `{ posted, edited, status, group }`
 * (`group`: the shared card of a raid group was posted or edited); throws when Discord refuses.
 */
async function postSoftresCard({ eventId, event, message }) {
    const sr = getEventSoftres(eventId);
    if (!sr || !sr.url) throw new Error("Für dieses Event gibt es noch keine Softres-Liste.");
    const ev = { ...event, id: (event && event.id) || eventId };
    const group = cardLists(eventId);
    if (group.groupIds) return postGroupCard(eventId, ev, group, message);
    // no message given: the card keeps the text of its last post
    if (message === undefined) message = sr.postedMessage || "";
    const status = await readStatus(eventId, { event: { ...(resolveEvent(eventId).event || {}), ...ev }, sr });
    // softres.it unreachable: post with the last known count (and its button) instead
    // of taking them away — like refreshSoftresCard; the stored count stays as it is.
    const unreachable = status.reason === "fetch_failed";
    const shown = unreachable && sr.status && sr.status.ok ? { ...sr.status } : status;
    const opts = softresCardOpts(ev, sr, shown, { message });
    const alreadyPosted = Boolean(sr.postedChannelId && sr.postedMessageId);
    let posted;
    if (alreadyPosted) {
        try {
            posted = await discord.editLink(sr.postedChannelId, sr.postedMessageId, opts);
        } catch {
            posted = await discord.postLink(ev.channelId, opts);
        }
    } else {
        posted = await discord.postLink(ev.channelId, opts);
    }
    markEventSoftresPosted(eventId, { channelId: posted.channelId, messageId: posted.messageId, message });
    if (!unreachable) rememberStatus(eventId, status);
    return { posted, edited: alreadyPosted, status, group: false };
}

/** Remember the counts of a group card, except the ones softres.it did not answer. */
function rememberEntries(entries) {
    for (const e of entries) if (e.status.reason !== "fetch_failed") rememberStatus(e.eventId, e.status);
}

/**
 * The group's card: edit it where it is (the anchor) or post it in the channel; the
 * ids land on the group's first raid, the other raids forget a card of their own.
 */
async function postGroupCard(eventId, ev, group, message) {
    const { lists } = group;
    const anchor = anchorOf(group);
    // no message given: the shared card keeps its text
    if (message === undefined) message = (anchor && anchor.sr.postedMessage) || "";
    const entries = await readEntries(lists, { override: { [eventId]: ev } });
    const opts = groupOpts(group, entries, message, ev);
    let posted;
    if (anchor) {
        try {
            posted = await discord.editLink(anchor.sr.postedChannelId, anchor.sr.postedMessageId, opts);
        } catch {
            posted = await discord.postLink(ev.channelId, opts);
        }
    } else {
        posted = await discord.postLink(ev.channelId, opts);
    }
    moveAnchor(group, { channelId: posted.channelId, messageId: posted.messageId, message });
    rememberEntries(entries);
    const own = entries.find((e) => e.eventId === eventId);
    return { posted, edited: Boolean(anchor), status: own ? own.status : null, group: true };
}

/**
 * Edit a group's card once when any of its counts changed. `given` — statuses read
 * already. `{ edited, statuses }` (eventId → status); nothing when no card is posted.
 * A card still anchored at a further raid moves to the first raid.
 */
async function refreshGroup(group, given = {}) {
    const { lists, primaryId } = group;
    const anchor = anchorOf(group);
    if (!anchor || !lists.length) return { edited: false, statuses: null };
    const message = anchor.sr.postedMessage || "";
    if (anchor.eventId !== primaryId) {
        moveAnchor(group, { channelId: anchor.sr.postedChannelId, messageId: anchor.sr.postedMessageId, message });
    }
    const entries = await readEntries(lists, { given });
    const statuses = Object.fromEntries(entries.map((e) => [e.eventId, e.status]));
    const dirty = entries.some((e) => e.status.reason !== "fetch_failed" && changed(e.sr.status, e.status));
    if (!dirty) return { edited: false, statuses };
    try {
        await discord.editLink(anchor.sr.postedChannelId, anchor.sr.postedMessageId, groupOpts(group, entries, message));
        rememberEntries(entries);
        return { edited: true, statuses };
    } catch (e) {
        logger.warn(`softres group card of ${primaryId} not edited: ${e.message}`);
        return { edited: false, statuses };
    }
}

/** Whether the card shows something else now than the last stored count. */
function changed(before, status) {
    if (!before) return true;
    if (Boolean(before.ok) !== Boolean(status.ok)) return true;
    if (!status.ok) return false;
    return before.filled !== status.filled || before.expected !== status.expected || before.missingKey !== status.missingKey;
}

/**
 * Edit the posted card of an event when its count or missing names changed.
 * `status` — an already read one (the "Who is missing?" click). Returns the
 * status, or null when the event has no posted card. Never throws. A raid of a
 * group edits the group's one card (every raid read, one edit at most).
 */
async function refreshSoftresCard(eventId, { status } = {}) {
    const group = cardLists(eventId);
    if (group.groupIds) {
        const res = await refreshGroup(group, status ? { [String(eventId)]: status } : {});
        return (res.statuses && res.statuses[String(eventId)]) || null;
    }
    const sr = getEventSoftres(eventId);
    if (!sr || !sr.url || !sr.postedChannelId || !sr.postedMessageId) return null;
    const { event, raw } = resolveEvent(eventId);
    if (!event) return null;
    const ev = { ...event, id: eventId };
    const now = status || await readStatus(eventId, { event: ev, raw, sr });
    // softres.it unreachable: the card keeps its last count rather than losing it.
    if (now.reason === "fetch_failed") return now;
    if (!changed(sr.status, now)) return now;
    try {
        await discord.editLink(sr.postedChannelId, sr.postedMessageId, softresCardOpts(ev, sr, now, { message: sr.postedMessage || "" }));
        rememberStatus(eventId, now);
    } catch (e) {
        logger.warn(`softres card of ${eventId} not edited: ${e.message}`);
    }
    return now;
}

/**
 * The posted cards of raids starting in the next 7 days or at most 2 h ago — also
 * a group's card on a record without a list of its own (the group's first raid).
 */
function cardsInWindow(nowS = Math.floor(Date.now() / 1000)) {
    return listEventSoftres().filter((sr) => {
        if (!hasCard(sr)) return false;
        const { event } = resolveEvent(sr.eventId);
        const start = Number(event && event.startTime) || 0;
        return start && start >= nowS - BEHIND_S && start <= nowS + AHEAD_S;
    });
}

/**
 * One pass of the job: the cards one after the other (1 vCPU, softres.it is not
 * hammered); a raid group's card once, with one edit at most.
 */
async function sweep() {
    let edited = 0;
    const groupsDone = new Set();
    for (const sr of cardsInWindow()) {
        const group = cardLists(sr.eventId);
        if (group.groupIds) {
            if (groupsDone.has(group.primaryId) || !group.lists.length) continue;
            groupsDone.add(group.primaryId);
            if ((await refreshGroup(group)).edited) edited += 1;
            continue;
        }
        const before = sr.status;
        const now = await refreshSoftresCard(sr.eventId);
        if (now && now.reason !== "fetch_failed" && changed(before, now)) edited += 1;
    }
    return edited;
}

let timers = { first: null, interval: null };

function startSoftresStatus({ intervalMs = INTERVAL_MS, firstDelayMs = FIRST_DELAY_MS } = {}) {
    if (timers.interval) return timers.interval;
    const run = () => sweep().catch((e) => logger.warn("sweep failed: " + e.message));
    timers.first = setTimeout(run, firstDelayMs);
    timers.interval = setInterval(run, intervalMs);
    for (const t of [timers.first, timers.interval]) if (t.unref) t.unref();
    return timers.interval;
}

function stopSoftresStatus() {
    clearTimeout(timers.first);
    clearInterval(timers.interval);
    timers = { first: null, interval: null };
}

module.exports = {
    SOFTRES_ICON, SOFTRES_MISSING_PREFIX, SOFTRES_PING_PREFIX,
    nameKey, resolveEvent, expectedRaiders, matchReserves, readStatus, softresCardOpts, groupCardOpts, cardLists,
    postSoftresCard, refreshSoftresCard, cardsInWindow, sweep, startSoftresStatus, stopSoftresStatus,
    clearFetchCache, fetchRaidCached, FETCH_CACHE_MS,
};
