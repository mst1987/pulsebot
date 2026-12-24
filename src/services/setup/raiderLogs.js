// The boss row in the setup editor's tooltip and panel (docs/setup.md, "Logs"): how the people
// signed up for a raid did on its bosses in the last four weeks, from Warcraft Logs' parses.
//
// Reads only: the answers lie in stores/roster/raiderLogsStore.js, fetched in the background by
// services/logcheck/raiderLogsFetch.js, which asks this module what a raid needs (`lookupsFor`).
//
// Whose characters: the ones of the signup (with the spec they have in the setup, when that is
// another one), then the person's other characters of the raid's version from the profile. A
// character counts with that one spec, healers by HPS, everybody else by DPS.
const { instance, spec: specOf, rulesFor, hasRealms } = require("../../config/gameVersions");
const { encounterKey } = require("../../config/data/tbcContent");
const { ZONES, bossIconUrl } = require("../../config/data/bosses");
const signupStore = require("../../stores/events/signupStore");
const profiles = require("../../stores/roster/raiderProfileStore");
const store = require("../../stores/roster/raiderLogsStore");
const { signupEventIdOf } = require("../../utils/raidGroup");
const { signupCharacters } = require("../../utils/setup/model");
const { str } = require("../../utils/text");
const { realmSlug } = require("../characters/characterArmory");
const { versionOfEvent } = require("../versions/mainVersion");
const { versionLinks } = require("../versions/versionSettings");

const DAYS = 28;
const WINDOW_MS = DAYS * 24 * 60 * 60 * 1000;
const RAIDS_SHOWN = 5;

const same = (a, b) => profiles.nameKey(a) === profiles.nameKey(b);

/** Our "Hunter-BeastMastery" and Warcraft Logs' "Hunter" + "Beast Mastery" alike: "hunter-beastmastery". */
const specId = (className, spec) => `${className}-${spec}`.toLowerCase().replace(/\s+/g, "");

/** The picture of a boss by its name, "" for a raid without pictures. A version's own zones win over TBC's. */
function iconOfBoss(name, versionId) {
    const key = encounterKey(name);
    for (const own of [true, false]) {
        for (const z of ZONES) {
            if ((z.site === versionId) !== own) continue;
            const hit = z.encounters.find((e) => encounterKey(e.name) === key);
            if (hit) return bossIconUrl(hit.id);
        }
    }
    return "";
}

/**
 * The bosses of the raid's instances, in the order they are met. Where Warcraft Logs' pictures are
 * known, a boss without one is none it ranks (Karazhan's chess event) and is left out.
 */
function raidOf(event) {
    const versionId = versionOfEvent(event);
    const instances = (event.instanceIds || []).map((id) => instance(versionId, id)).filter((i) => i && (i.bosses || []).length);
    const byInstance = instances.map((i) => {
        const all = i.bosses.map((name) => ({ key: encounterKey(name), name, icon: iconOfBoss(name, versionId) }));
        return all.some((b) => b.icon) ? all.filter((b) => b.icon) : all;
    });
    return { versionId, title: instances.map((i) => i.name).join(" + "), byInstance, bosses: byInstance.flat() };
}

/** Where a version's characters stand on Warcraft Logs, read from its character link; null without one. */
function placeOf(versionId, guildId) {
    const m = /^(https:\/\/[^/]+)\/character\/([^/]+)\/([^/]+)\/[^/]+$/.exec(versionLinks(versionId, { guildId }).wcl("x"));
    return m ? { site: m[1], region: decodeURIComponent(m[2]), server: decodeURIComponent(m[3]) } : null;
}

/**
 * The site's zones holding the raid's bosses, for each instance the one with most of them, and the
 * bosses standing in them: one Warcraft Logs does not rank (Onyxia in Forever) would look like never
 * killed. Until the site's list is known `ids` is null and every boss counts.
 */
function zonesOf(site, byInstance) {
    const known = store.zonesOf(site);
    if (!known) return { ids: null, bosses: byInstance.flat() };
    const ids = new Set();
    const ranked = byInstance.flatMap((bosses) => {
        let best = { id: null, hits: [] };
        for (const z of known.zones) {
            const hits = bosses.filter((b) => z.bosses.includes(b.key));
            if (hits.length > best.hits.length) best = { id: z.id, hits };
        }
        if (best.id !== null) ids.add(best.id);
        return best.hits;
    });
    return { ids: [...ids], bosses: ranked };
}

/** Everybody placed, benched or waiting in the stored setup. */
function setupPeople(event) {
    const s = event.setup || {};
    return [...(s.groups || []).flatMap((g) => g.slots || []), ...(s.bench || []), ...(s.pool || [])];
}

/**
 * The characters shown per person: the signup's first, then the profile's others of the version.
 * @returns {Map<string, { character: string, spec: string, realm: string, signed: boolean }[]>}
 */
function peopleOf(event, versionId) {
    const placed = new Map(setupPeople(event).filter((p) => p && p.userId).map((p) => [str(p.userId), p]));
    const out = new Map();
    for (const signup of signupStore.listSignups(signupEventIdOf(event))) {
        const userId = str(signup.userId);
        if (!userId || signup.status === "absence") continue;
        const own = profiles.charactersOfVersion(profiles.getProfile(userId), versionId);
        const seat = placed.get(userId);
        const list = [];
        const add = (character, spec, signed) => {
            if (!str(character) || !str(spec) || list.some((c) => same(c.character, character))) return;
            const mine = own.find((c) => same(c.name, character));
            list.push({ character: str(character), spec: str(spec), realm: str(mine && mine.realm), signed });
        };
        for (const c of signupCharacters(signup)) add(c.character, (seat && same(seat.character, c.character) && seat.spec) || c.spec, true);
        if (seat) add(seat.character, seat.spec, true);
        for (const c of own) add(c.name, ((c.specs || [])[0] || {}).key, false);
        if (list.length) out.set(userId, list);
    }
    return out;
}

/** How a character is asked for: name, server, region, site and metric, with the page a click opens. */
function lookupOf(c, versionId, place) {
    const server = (hasRealms(versionId) && realmSlug(c.realm)) || place.server;
    const s = specOf(c.spec, versionId);
    return {
        name: c.character, server, region: place.region, site: place.site,
        metric: s && s.role === "healer" ? "hps" : "dps",
        url: `${place.site}/character/${[place.region, server, c.character].map(encodeURIComponent).join("/")}`,
    };
}

/** The store's key of one character in one zone. */
const entryKey = (versionId, l, zone) => [versionId, l.region, l.server, profiles.nameKey(l.name), zone, l.metric].join("|").toLowerCase();

/**
 * What a raid needs from Warcraft Logs: one lookup per character and zone. `zones: null` = the
 * site's zone list has to be fetched first. Null for a raid without a log site or bosses.
 */
function lookupsFor(event) {
    const { versionId, byInstance, bosses } = raidOf(event);
    const place = bosses.length ? placeOf(versionId, event.guildId) : null;
    if (!place) return null;
    const zones = zonesOf(place.site, byInstance).ids;
    const lookups = [];
    for (const list of peopleOf(event, versionId).values()) {
        for (const c of list) {
            const l = lookupOf(c, versionId, place);
            for (const zone of zones || []) lookups.push({ ...l, zone, signed: c.signed, key: entryKey(versionId, l, zone) });
        }
    }
    return { versionId, site: place.site, zones, lookups };
}

/** Warcraft Logs' rows as the store keeps them, the last four weeks only. */
function killsOf(rows, now = Date.now()) {
    return (Array.isArray(rows) ? rows : [])
        .filter((r) => r && r.encounterName && Number(r.startTime) >= now - WINDOW_MS)
        .map((r) => [encounterKey(r.encounterName), specId(r.class, r.spec), Number(r.startTime), str(r.reportID), Math.floor(Number(r.percentile) || 0)]);
}

/** Best value and kills per boss, and the raids behind them, newest first. */
function summary(kills, bosses, reportUrl) {
    const best = bosses.map(() => null);
    const count = bosses.map(() => 0);
    const raids = new Map();
    for (const [boss, , at, reportId, percent] of kills) {
        const i = bosses.findIndex((b) => b.key === boss);
        if (i < 0) continue;
        best[i] = Math.max(best[i] === null ? 0 : best[i], percent);
        count[i] += 1;
        const raid = raids.get(reportId) || { at, url: reportUrl(reportId), byBoss: new Map() };
        raid.at = Math.min(raid.at, at);
        raid.byBoss.set(i, Math.max(raid.byBoss.get(i) || 0, percent));
        raids.set(reportId, raid);
    }
    const newest = [...raids.values()].sort((a, b) => b.at - a.at);
    return {
        best,
        kills: count,
        killed: best.filter((v) => v !== null).length,
        lastAt: newest.length ? newest[0].at : null,
        raids: newest.slice(0, RAIDS_SHOWN).map((r) => {
            const values = [...r.byBoss.values()];
            return { at: r.at, url: r.url, killed: values.length, average: Math.round(values.reduce((a, b) => a + b, 0) / values.length) };
        }),
    };
}

/** Class and spec of a character for the page. */
function look(specKey, versionId) {
    const s = specOf(specKey, versionId);
    const cls = s && ((rulesFor(versionId) || {}).classes || []).find((c) => c.id === s.classId);
    return { specLabel: (s && s.label) || "", specIcon: (s && s.icon) || "", classColor: (cls && cls.color) || "" };
}

/** "waiting" as long as a zone was not asked and nothing was found; else what the answers say. */
function stateOf(entries, killed) {
    if (killed) return "ok";
    if (!entries.length || entries.some((e) => !e)) return "waiting";
    return entries.every((e) => e.state === "not_found") ? "not_found" : "none";
}

/**
 * The logs of everybody signed up for a raid, or null when there is nothing to show for it (no
 * instance, no Warcraft Logs site, no boss it ranks). `state` of a character: "ok", "none" (no kill with this spec in
 * the window), "not_found" (Warcraft Logs does not know the name), "waiting" (not asked yet).
 */
function raiderLogs(event, { now = Date.now() } = {}) {
    const { versionId, title, byInstance } = raidOf(event);
    const place = placeOf(versionId, event.guildId);
    const { ids, bosses } = place ? zonesOf(place.site, byInstance) : { bosses: [] };
    if (!bosses.length) return null;
    const zones = ids || [];
    const { wclReport } = versionLinks(versionId, { guildId: event.guildId });
    const people = {};
    for (const [userId, list] of peopleOf(event, versionId)) {
        people[userId] = list.map((c) => {
            const l = lookupOf(c, versionId, place);
            const entries = zones.map((z) => store.entryOf(entryKey(versionId, l, z)));
            const known = entries.filter(Boolean);
            const kills = known.flatMap((e) => e.kills).filter((k) => k[1] === c.spec.toLowerCase() && k[2] >= now - WINDOW_MS);
            const s = summary(kills, bosses, wclReport);
            return {
                character: c.character, spec: c.spec, signed: c.signed, metric: l.metric, url: l.url,
                ...look(c.spec, versionId),
                state: stateOf(entries, s.killed),
                fetchedAt: known.length ? Math.min(...known.map((e) => e.fetchedAt)) : null,
                ...s,
            };
        });
    }
    return { title, days: DAYS, bosses: bosses.map(({ name, icon }) => ({ name, icon })), people };
}

module.exports = { raiderLogs, lookupsFor, killsOf, entryKey };
