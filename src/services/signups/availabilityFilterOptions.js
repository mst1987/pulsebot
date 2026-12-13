// What the filter of an absence or attendance (availabilityFilter.js) can be set to
// and how it reads: the raid leaders and series of the entry's scope, their names,
// and the filter in words. For the Discord picker, the web dialog, the lists and the DMs.
const settingsStore = require("../../stores/settings/settingsStore");
const eventStore = require("../../stores/events/eventStore");
const seriesStore = require("../../stores/events/eventSeriesStore");
const templateStore = require("../../stores/events/raidTemplateStore");
const profiles = require("../../stores/roster/raiderProfileStore");
const discord = require("../discord/discord");
const { eventGuildIds } = require("../discord/roles/guildRoles");
const { openToAll, inEventCategories } = require("./signupAccess");
const { scopeOf, scopeCovers, eventServer } = require("./availabilityScope");
const { leaderOf } = require("../events/seriesDates");
const { filterOf, isEmptyFilter, weekdayOf, weekdayText, seriesText } = require("./availabilityFilter");

/** How far back a leader's last raid may lie to be offered. */
const LOOK_BACK_DAYS = 60;
/** How long a request waits for Discord's names of the leaders. */
const NAME_WAIT_MS = 1500;

const str = (v) => String(v === undefined || v === null ? "" : v).trim();

/** The servers an entry's names are looked up on: those of its scope, else every server of the list. */
function guildsOf(entry, config) {
    const named = (scopeOf(entry) || []).map((s) => s.guildId).filter(Boolean);
    return [...new Set(named.length ? named : eventGuildIds(config))];
}

/** A leader's name: on one of the servers (the bot's member cache), else the one of the raider profile, else "". */
function leaderName(userId, guildIds) {
    const id = str(userId);
    for (const guildId of guildIds) {
        try {
            const member = discord.getGuild(guildId).members.cache.get(id);
            const name = member && (member.displayName || (member.user && member.user.username));
            if (name) return str(name);
        } catch {
            // bot offline or a server it is not on: the next one
        }
    }
    const profile = profiles.getProfile(id) || {};
    const first = (profile.characters || [])[0];
    return str(profile.name) || str(first && first.name);
}

/** Everybody who leads or led a raid on one of the servers: only they are named (an id alone must not tell who it is). */
function leadersOn(guildIds, config) {
    return new Set(eventStore.listEvents("", {}).filter((e) => e && str(e.leaderId) && guildIds.includes(eventServer(e, config))).map((e) => str(e.leaderId)));
}

/** Ask Discord for leaders missing in the member cache, so leaderName finds them. Bounded, never throws. */
async function warmLeaderNames(userIds, guildIds) {
    const ids = [...new Set((userIds || []).map(str).filter(Boolean))];
    if (!ids.length) return;
    try {
        await Promise.all(guildIds.map((g) => discord.resolveUserNames(g, ids, { waitMs: NAME_WAIT_MS })));
    } catch {
        // the names then come from the profiles
    }
}

/** A series' name: its own title, else its raid template's, "" when it has neither. */
function seriesName(series, config) {
    if (!series) return "";
    if (str(series.title)) return str(series.title);
    const template = series.raidTemplateId ? templateStore.getRaidTemplate(eventServer(series, config), series.raidTemplateId) : null;
    return str(template && template.name);
}

/** Every series with its id (an older one's is its category). */
const allSeries = () => Object.entries(seriesStore.listSeries()).map(([key, s]) => ({ ...s, id: str(s && s.id) || key }));

/** The series of an entry's filter by id: only those of its scope, another place's stays unnamed. */
function chosenSeries(entry, ids, config) {
    const place = { scope: entry && entry.scope, categoryId: entry && entry.categoryId };
    const known = allSeries().filter((s) => ids.includes(s.id) && scopeCovers(place, s, { config }));
    return (id) => known.find((s) => s.id === id) || null;
}

function seriesChoice(id, series, config) {
    return {
        id,
        name: seriesName(series, config),
        weekdays: series && Array.isArray(series.weekdays) ? [...series.weekdays] : [],
        time: str(series && series.time),
    };
}

/** The choices of these series; of two that read the same (one template, day and time) each names its leader, when the leader is offered. */
function tellApart(list, leaders, config) {
    const choices = list.map((s) => seriesChoice(s.id, s, config));
    const key = (c) => JSON.stringify([c.name, c.weekdays, c.time]);
    return choices.map((c, i) => {
        if (choices.filter((o) => key(o) === key(c)).length < 2) return c;
        const leader = leaders.find((l) => l.id === leaderOf(list[i]));
        return leader && leader.name ? { ...c, name: [c.name, leader.name].filter(Boolean).join(" · ") } : c;
    });
}

/**
 * What an entry of this scope can be limited to: the leaders of its raids (from
 * LOOK_BACK_DAYS back on, who leads most first) and its categories' series. What the
 * entry already names stays offered, whatever became of it - without a name when it is not
 * of this scope (dropping it would widen the entry to every raid).
 * `useful`: whether asking is worth it - a category open to everyone (there anybody
 * may post a raid), or raids on several days, by several leaders or of several series.
 * A category with one fixed raid night has nothing to pick.
 * @param {object} entry `{ scope?, categoryId?, filter? }`
 * @returns {{ useful: boolean, leaders: { id: string, name: string }[], series: { id: string, name: string, weekdays: number[], time: string }[] }}
 */
function filterOptions(entry, { now = Date.now(), config } = {}) {
    const cfg = config || settingsStore.getConfig();
    const chosen = filterOf(entry);
    const place = { scope: entry && entry.scope, categoryId: entry && entry.categoryId };
    const events = eventStore.listEvents("", { sinceSeconds: Math.floor(now / 1000) - LOOK_BACK_DAYS * 86400 })
        .filter((e) => e && e.status !== "cancelled" && inEventCategories(e.categoryId, cfg) && scopeCovers(place, e, { config: cfg }));
    const led = new Map();
    for (const e of events) if (str(e.leaderId)) led.set(str(e.leaderId), (led.get(str(e.leaderId)) || 0) + 1);
    const guildIds = guildsOf(entry, cfg);
    const named = chosen.leaderIds.length ? leadersOn(guildIds, cfg) : new Set();
    const leaders = [...new Set([...chosen.leaderIds, ...led.keys()])]
        .map((id) => ({ id, name: led.has(id) || named.has(id) ? leaderName(id, guildIds) : "", count: led.get(id) || 0 }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
        .map(({ id, name }) => ({ id, name }));
    const series = allSeries().filter((s) => (s.enabled !== false || chosen.seriesIds.includes(s.id)) && scopeCovers(place, s, { config: cfg }));
    const gone = chosen.seriesIds.filter((id) => !series.some((s) => s.id === id));
    const categoryIds = new Set([...(scopeOf(place) || []).flatMap((s) => s.categoryIds), ...events.map((e) => str(e.categoryId))].filter(Boolean));
    const useful = !isEmptyFilter(chosen)
        || [...categoryIds].some((id) => openToAll(id, { config: cfg }))
        || new Set([...events.map(weekdayOf), ...series.flatMap((s) => s.weekdays || [])]).size > 1
        || leaders.length > 1 || series.length > 1;
    return {
        useful,
        leaders,
        series: [...tellApart(series, leaders, cfg), ...gone.map((id) => seriesChoice(id, null, cfg))],
    };
}

/** filterOptions with the leaders' names asked of Discord first (bounded). */
async function loadFilterOptions(entry, opts = {}) {
    const cfg = opts.config || settingsStore.getConfig();
    const first = filterOptions(entry, { ...opts, config: cfg });
    // the picker always shows the leaders, so even a single one needs its name
    if (!first.leaders.length) return first;
    await warmLeaderNames(first.leaders.map((l) => l.id), guildsOf(entry, cfg));
    return filterOptions(entry, { ...opts, config: cfg });
}

/** Ask Discord for the names of the leaders these entries are limited to (before filterView / filterText). */
async function warmFilterNames(entries, { config } = {}) {
    const cfg = config || settingsStore.getConfig();
    const perServer = new Map();
    for (const entry of entries) {
        const { leaderIds } = filterOf(entry);
        for (const g of leaderIds.length ? guildsOf(entry, cfg) : []) perServer.set(g, [...(perServer.get(g) || []), ...leaderIds]);
    }
    await Promise.all([...perServer].map(([g, ids]) => warmLeaderNames(ids, [g])));
}

/** An entry's filter with names: `{ weekdays, leaders: [{ id, name }], series: [{ id, name }] }`. */
function filterView(entry, { config } = {}) {
    const filter = filterOf(entry);
    if (isEmptyFilter(filter)) return { weekdays: [], leaders: [], series: [] };
    const cfg = config || settingsStore.getConfig();
    const guildIds = guildsOf(entry, cfg);
    const named = filter.leaderIds.length ? leadersOn(guildIds, cfg) : new Set();
    const seriesById = filter.seriesIds.length ? chosenSeries(entry, filter.seriesIds, cfg) : () => null;
    return {
        weekdays: filter.weekdays,
        leaders: filter.leaderIds.map((id) => ({ id, name: named.has(id) ? leaderName(id, guildIds) : "" })),
        series: filter.seriesIds.map((id) => ({ id, name: seriesName(seriesById(id), cfg) })),
    };
}

/** An entry's filter in words: "Do, Sa · Devihra, Serie Karazhan"; "" without one. */
function filterText(entry, lang = "de", { config } = {}) {
    const view = filterView(entry, { config });
    return [
        view.weekdays.map((d) => weekdayText(d, lang)).join(", "),
        [...view.leaders.map((l) => l.name || l.id), ...view.series.map((s) => seriesText(s, lang))].join(", "),
    ].filter(Boolean).join(" · ");
}

module.exports = {
    LOOK_BACK_DAYS, filterOptions, loadFilterOptions, warmFilterNames, filterView, filterText,
};
