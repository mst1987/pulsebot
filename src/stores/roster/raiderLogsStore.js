// What Warcraft Logs said about the raiders' characters: a cache for the boss row in the
// setup editor (services/setup/raiderLogs.js reads it, services/logcheck/raiderLogsFetch.js
// is the only writer). It can be deleted at any time and fills up again.
//
//   data/settings/raider-logs.json = {
//       entries: { [key]: { fetchedAt, state: "ok"|"not_found", kills: [[boss, spec, at, reportId, percent]] } },
//       zones:   { [site]: { fetchedAt, zones: [{ id, bosses: [boss] }] } },
//       asked:   [ms],     // the character requests of the last hour, so a restart keeps the budget
//   }
//   key  = version|region|server|name|zone|metric (raiderLogs.entryKey)
//   boss = the folded encounter name (tbcContent.encounterKey), spec = "druid-feral"
const { settingsPath } = require("../../config/paths");
const { createJsonStore } = require("../jsonStore");

// a character nobody asked for in this long is dropped
const KEEP_MS = 30 * 24 * 60 * 60 * 1000;

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);

const store = createJsonStore({
    file: settingsPath("raider-logs.json"),
    defaults: () => ({ entries: {}, zones: {}, asked: [] }),
    normalize: (d) => ({
        entries: isObj(d && d.entries) ? d.entries : {},
        zones: isObj(d && d.zones) ? d.zones : {},
        asked: d && Array.isArray(d.asked) ? d.asked.filter(Number.isFinite) : [],
    }),
    cache: true,
});

/** The answer kept for a key (frozen), or null. */
const entryOf = (key) => store.peek().entries[key] || null;

/** The raid zones of a Warcraft Logs site (frozen `{ fetchedAt, zones }`), or null. */
const zonesOf = (site) => store.peek().zones[site] || null;

/** The times of the character requests since `since`. */
const askedSince = (since) => store.peek().asked.filter((at) => at > since);

/** Note a character request before it is sent: a refused one counts as well. */
function noteAsked(at, since) {
    store.update((d) => ({ ...d, asked: [...d.asked.filter((x) => x > since), at] }));
}

/** Keep an answer and drop what nobody renewed for a month. */
function saveEntry(key, entry, now = Date.now()) {
    store.update((d) => ({
        ...d,
        entries: { ...Object.fromEntries(Object.entries(d.entries).filter(([, e]) => now - (Number(e.fetchedAt) || 0) < KEEP_MS)), [key]: entry },
    }));
}

function saveZones(site, zones, now = Date.now()) {
    store.update((d) => ({ ...d, zones: { ...d.zones, [site]: { fetchedAt: now, zones } } }));
}

module.exports = { entryOf, zonesOf, askedSince, noteAsked, saveEntry, saveZones, useFile: store.useFile };
