"use strict";

// Reads Wowhead's Blue Tracker RSS (docs/game-data-watch.md), the source of the
// Burning Crusade posts: Blizzard has no running hotfix article for TBC
// Anniversary, the forum posts of its community managers are tracked there.
//
// An item looks like
//   <item><description>Category text&lt;br&gt;&lt;br&gt;By&lt;a href="…"&gt;Kaivax&lt;/a&gt; on 2026/12/14 at 6:07 PM</description>
//         <title>…</title><link>…</link><guid>…</guid><pubDate>Mon, 14 Dec 2026 18:07:21 -0600</pubDate></item>
// The description is escaped HTML; its "By … on …" tail is dropped.

const { DateTime } = require("luxon");
const { decodeEntities } = require("./hotfixParser");

/** Titles worth a look; everything else (PvP seasons, single bug threads) is only counted. */
const RELEVANT_TITLE = /hotfix|burning crusade|anniversary|sunwell|phase|patch notes|class changes/i;

/** Shop and sale posts ("Save 25% on …", "… Bundle", "Packs") — dropped unless the title also names a hotfix or patch notes. */
const PROMO_TITLE = /\bsave\b|\bsale\b|%|\bbundles?\b|\bpacks?\b/i;
const CHANGE_TITLE = /hotfix|patch notes/i;

const isPromoTitle = (title) => PROMO_TITLE.test(title) && !CHANGE_TITLE.test(title);

const isRelevantTitle = (title) => {
    const text = String(title || "");
    return RELEVANT_TITLE.test(text) && !isPromoTitle(text);
};

/** The text of one tag inside an item, CDATA unwrapped; "" when missing. */
function tagText(xml, tag) {
    const m = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "i").exec(xml);
    if (!m) return "";
    const cdata = /^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/.exec(m[1]);
    return cdata ? cdata[1] : decodeEntities(m[1]);
}

const plain = (html) => decodeEntities(String(html || "").replace(/<br\s*\/?>/gi, " ").replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();

/** The short description: the HTML up to Wowhead's "By <author> on <date>" tail, as plain text. */
function shortDescription(html) {
    const cut = String(html || "").split(/(?:<br\s*\/?>\s*){1,2}By\s*<a\b/i)[0];
    return plain(cut);
}

/** "Mon, 14 Dec 2026 18:07:21 -0600" -> "2026-12-14" (the day where it was posted), or null. */
function feedDate(pubDate) {
    const dt = DateTime.fromRFC2822(String(pubDate || "").trim(), { setZone: true });
    return dt.isValid ? dt.toISODate() : null;
}

/**
 * The items of a feed in feed order (newest first).
 * @returns {Array<{ guid: string, link: string, title: string, date: string|null, description: string }>}
 */
function parseFeed(xml) {
    const items = String(xml || "").match(/<item\b[^>]*>[\s\S]*?<\/item>/gi) || [];
    return items.map((item) => {
        const link = plain(tagText(item, "link"));
        return {
            guid: plain(tagText(item, "guid")) || link,
            link,
            title: plain(tagText(item, "title")),
            date: feedDate(tagText(item, "pubDate")),
            description: shortDescription(tagText(item, "description")),
        };
    }).filter((e) => e.guid);
}

module.exports = { parseFeed, isRelevantTitle, RELEVANT_TITLE, PROMO_TITLE, _shortDescription: shortDescription, _feedDate: feedDate };
