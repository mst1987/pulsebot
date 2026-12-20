"use strict";

// Fetches the sources of the game-data watch (docs/game-data-watch.md). Every
// fetcher answers with a plain result or throws; fetchAll() turns a throw into
// `{ id, url, error }` so one broken source never stops the others.
//
//   forever-hotfixes  Blizzard's running Forever hotfix article (dated sections)
//   classic-hotfixes  Wowhead's TBC Blue Tracker RSS (Blizzard has no running hotfix
//                     article for TBC Anniversary); the feed entries, filtered later
//   wowsims           latest release of wowsims/tbc-new against our generated version
//   wowhead-bis       dateModified of the Wowhead healer BiS guides against our fetch date
//   data-prs          open pull requests of this repo with the label "spieldaten"
//
// All of them are public pages or the unauthenticated GitHub API: no credential
// is needed, so none is taken.

const { createClient } = require("../../classes/httpClient");
const { parseHotfixes } = require("./hotfixParser");
const { parseFeed } = require("./blueTrackerFeed");
const wowsimsBis = require("../../config/generated/wowsims/bisSets.json");
const wowheadBis = require("../../config/generated/wowhead/bisSets.json");

const REPO = "mst1987/pulsebot";
const DATA_PR_LABEL = "spieldaten";
const WOWSIMS_REPO = "wowsims/tbc-new";

const FOREVER_HOTFIXES_URL = "https://worldofwarcraft.blizzard.com/en-us/news/24315281";
const TBC_BLUE_TRACKER = { page: "https://www.wowhead.com/tbc/blue-tracker", feed: "https://www.wowhead.com/tbc/blue-tracker?rss" };

const WOWHEAD_GUIDES = [
    "priest-healer-gear-bis-burning-crusade-classic-wow",
    "druid-healer-gear-bis-burning-crusade-classic-wow",
    "shaman-healer-gear-bis-burning-crusade-classic-wow",
    "holy-paladin-healer-gear-bis-burning-crusade-classic-wow",
];
const wowheadGuideUrl = (slug) => `https://www.wowhead.com/tbc/guides/${slug}`;

const SOURCE_IDS = ["forever-hotfixes", "classic-hotfixes", "wowsims", "wowhead-bis", "data-prs"];
const SOURCE_URLS = {
    "forever-hotfixes": FOREVER_HOTFIXES_URL,
    "classic-hotfixes": TBC_BLUE_TRACKER.page,
    wowsims: `https://github.com/${WOWSIMS_REPO}/releases`,
    "wowhead-bis": wowheadGuideUrl(WOWHEAD_GUIDES[0]),
    "data-prs": `https://github.com/${REPO}/pulls?q=is%3Aopen+label%3A${DATA_PR_LABEL}`,
};

const TIMEOUT_MS = 20000;

let pageClient = null;
let githubClient = null;

function pages() {
    if (!pageClient) {
        pageClient = createClient({
            service: "Spieldaten-Quelle",
            timeout: TIMEOUT_MS,
            retry: { retries: 1 },
            headers: { "User-Agent": "Mozilla/5.0 (compatible; EventHelper-Bot)", Accept: "text/html" },
        });
    }
    return pageClient;
}

function github() {
    if (!githubClient) {
        githubClient = createClient({
            service: "GitHub",
            baseURL: "https://api.github.com",
            timeout: TIMEOUT_MS,
            retry: { retries: 1 },
            headers: { "User-Agent": "EventHelper-Bot", Accept: "application/vnd.github+json" },
        });
    }
    return githubClient;
}

async function fetchHtml(url, accept = "text/html") {
    const { data } = await pages().get(url, { responseType: "text", transformResponse: (d) => d, headers: { Accept: accept } });
    return typeof data === "string" ? data : String(data || "");
}

/** Dated sections of the Forever hotfix article; no dated section at all is an error (layout changed or page empty). */
async function fetchHotfixes() {
    const html = await fetchHtml(FOREVER_HOTFIXES_URL);
    const sections = parseHotfixes(html);
    if (!sections.length) throw new Error("Keine datierten Abschnitte gefunden (Seitenaufbau geändert?)");
    return { id: "forever-hotfixes", url: FOREVER_HOTFIXES_URL, kind: "hotfixes", sections };
}

/** The entries of the TBC Blue Tracker feed; a feed without any item is an error (layout changed or blocked). */
async function fetchBlueTracker() {
    const xml = await fetchHtml(TBC_BLUE_TRACKER.feed, "application/rss+xml, application/xml;q=0.9, */*;q=0.8");
    const entries = parseFeed(xml);
    if (!entries.length) throw new Error("Keine Einträge im Feed (Aufbau geändert?)");
    return { id: "classic-hotfixes", url: TBC_BLUE_TRACKER.page, kind: "feed", entries };
}

async function fetchWowsims() {
    const { data } = await github().get(`/repos/${WOWSIMS_REPO}/releases/latest`);
    const latest = String((data && data.tag_name) || "").trim();
    if (!latest) throw new Error("Kein Release-Tag in der Antwort");
    return { id: "wowsims", kind: "version", url: String((data && data.html_url) || SOURCE_URLS.wowsims), ours: String(wowsimsBis.version || ""), latest };
}

/** "2026-02-14T14:39:31-06:00" → "2026-02-14", or null. */
function dateModifiedOf(html) {
    const m = /"dateModified"\s*:\s*"(\d{4}-\d{2}-\d{2})/.exec(String(html || ""));
    return m ? m[1] : null;
}

/** Every guide on its own: an unreadable guide is `modified: null`, never an error of the source. */
async function fetchWowhead() {
    const guides = await Promise.all(WOWHEAD_GUIDES.map(async (slug) => {
        const url = wowheadGuideUrl(slug);
        const modified = await fetchHtml(url).then(dateModifiedOf, () => null);
        return { slug, url, modified };
    }));
    return { id: "wowhead-bis", kind: "wowhead", url: SOURCE_URLS["wowhead-bis"], ours: String(wowheadBis.fetchedAt || ""), guides };
}

async function fetchDataPrs() {
    const { data } = await github().get(`/repos/${REPO}/pulls`, { params: { state: "open", per_page: 100 } });
    if (!Array.isArray(data)) throw new Error("Unerwartete Antwort von GitHub");
    const prs = data
        .filter((pr) => (pr.labels || []).some((l) => String((l && l.name) || "").toLowerCase() === DATA_PR_LABEL))
        .map((pr) => ({ number: pr.number, title: String(pr.title || ""), url: String(pr.html_url || "") }));
    return { id: "data-prs", kind: "prs", url: SOURCE_URLS["data-prs"], prs };
}

const FETCHERS = {
    "forever-hotfixes": fetchHotfixes,
    "classic-hotfixes": fetchBlueTracker,
    wowsims: fetchWowsims,
    "wowhead-bis": fetchWowhead,
    "data-prs": fetchDataPrs,
};

/** A short message for the report: the ApiError's own text, else the error's message. */
function shortError(e) {
    const text = String((e && e.message) || e || "Unbekannter Fehler").split("\n")[0];
    return text.length > 160 ? `${text.slice(0, 159)}…` : text;
}

/** All sources at once, answered in SOURCE_IDS order; a failing one becomes `{ id, url, error }`. */
async function fetchAll() {
    const settled = await Promise.allSettled(SOURCE_IDS.map((id) => FETCHERS[id]()));
    return settled.map((r, i) => (r.status === "fulfilled"
        ? r.value
        : { id: SOURCE_IDS[i], url: SOURCE_URLS[SOURCE_IDS[i]], error: shortError(r.reason) }));
}

module.exports = {
    SOURCE_IDS,
    SOURCE_URLS,
    WOWHEAD_GUIDES,
    fetchAll,
    dateModifiedOf,
    _resetForTests: () => { pageClient = null; githubClient = null; },
};
