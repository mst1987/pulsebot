// The "Newest raids" card as a drawn picture (design "C · Raidkarte als Bild", Dec 2026):
// at most three raids side by side, one column each. Pure: the raids (and what was loaded
// for them) in, an SVG string and its alt text out; services/discord/discordImage.js renders it.
//
//   [zone picture ] [zone picture ] [zone picture ]
//   Barrow          Onyxia          Hyjal
//   Fri 11.12. 19:30 …
//   Lead Hraker     Lead missing    Lead Hraker
//   ■■■□□           ■■□□□           ■■■■■
//   7 / 10 signed up …
//
// The fill bar follows the emoji bar (raidOverviewPanel fillBar): grey under a third, green
// above, never orange and never "full" - once the places are taken it shows the raid being
// filled (nextRaid: 12 at size 10 = raid 2 with 2 / 10; a raid group's signups count against
// its first raid's size). No bar without a size or once the setup stands. Start times in server time (config/timezone.js), like the week strip.
// No gradients, no glows: hierarchy through size and weight only.
const { serverDateTime } = require("../../utils/time");
const { tr } = require("../../utils/i18n/botText");
const { dayLabel, plain, nextRaid } = require("../events/overview/raidOverviewPanel");
const { PALETTE, num, text, rect, image, svgDocument } = require("../../utils/image/svg");
const { textWidth, fitSize } = require("../../utils/image/fontMetrics");

/** At most this many raids are drawn; the message counts the rest. */
const MAX_RAIDS = 3;
const PAD = 28;
const GAP = 24;
const COL_W = 340;
const IMG_H = Math.round(COL_W * 9 / 16);
const INNER = 20;
const COL_H = IMG_H + 232;
const HEIGHT = PAD * 2 + COL_H;
const RADIUS = 8;
const SEGMENTS = 5;
const SEG_GAP = 6;
const SEG_H = 12;
/** Border of an empty bar segment (canvas palette). */
const EMPTY_SEGMENT = "#5d6070";
/** Below this share of the places the bar is grey (raidOverviewPanel's BAR_LOW). */
const LOW_SHARE = 1 / 3;
/** Alt text of a media gallery item: Discord allows 1024 characters. */
const ALT_MAX = 1024;

/** The width of a picture with `n` columns. */
const widthFor = (n) => PAD * 2 + n * COL_W + (Math.max(1, n) - 1) * GAP;

/**
 * How full a raid is: the colour and the filled segments of the raid being filled (nextRaid: 12 signups
 * at size 10 fill raid 2 with 2 / 10); null without a size. Grey while all signups are under a third of
 * the places, otherwise green - never orange, a full raid opens the next one.
 */
function barState(size, counts) {
    if (!size) return null;
    const total = Math.max(0, counts);
    const { number, taken } = nextRaid(total, size);
    const share = taken / size;
    const filled = taken > 0 ? Math.max(1, Math.round(share * SEGMENTS)) : 0;
    const color = total / size < LOW_SHARE ? PALETTE.grey : PALETTE.green;
    return { share, filled, color, number };
}

/**
 * Where a raid stands, as runs of text: [bold, regular] ("7 / 10" + "signed up"; "12" + "signed up ·
 * raid 2 2 / 10" once the places are taken - never "full"). The words are fillLine's catalog keys.
 */
function countRuns(raid, lang, now) {
    if (raid.setupDone) return [tr(lang, "Setup ready"), ""];
    const deadline = Number(raid.signupDeadline) || 0;
    if (raid.signupsClosed === true || (deadline && Math.floor(now / 1000) > deadline)) return ["", tr(lang, "signups closed")];
    const counts = Number(raid.counts) || 0;
    const size = Number(raid.size) || 0;
    if (size && counts >= size) {
        const { number, taken } = nextRaid(counts, size);
        const line = tr(lang, "{count} signed up · raid {number} {taken} / {size}", { count: counts, number, taken, size });
        const head = String(counts);
        return line.startsWith(head) ? [head, line.slice(head.length).trim()] : ["", line];
    }
    return [size ? `${counts} / ${size}` : String(counts), tr(lang, "signed up")];
}

/** Two runs on one line: the first bold in text colour, the second regular and muted, together cut to `maxWidth`. */
function runs(x, y, first, second, { size, maxWidth, secondFill = PALETTE.muted }) {
    const out = [];
    let left = maxWidth;
    if (first) {
        out.push(text(x, y, first, { size, bold: true, fill: PALETTE.text, maxWidth: left }));
        left -= textWidth(first, size, { bold: true }) + size * 0.35;
    }
    if (second && left > size) {
        out.push(text(x + maxWidth - left, y, second, { size, fill: secondFill, maxWidth: left }));
    }
    return out.join("");
}

/** One raid's column at `x`. */
function column(raid, x, k, { lang, now, cover, leader }) {
    const top = PAD;
    const w = COL_W - 2 * INNER;
    const left = x + INNER;
    const clip = `nr-col-${k}`;
    const parts = [];
    parts.push(`<clipPath id="${clip}"><rect x="${num(x)}" y="${num(top)}" width="${num(COL_W)}" height="${num(COL_H)}" rx="${num(RADIUS)}"/></clipPath>`);
    parts.push(`<g clip-path="url(#${clip})">`);
    parts.push(rect(x, top, COL_W, COL_H, { fill: PALETTE.panel }));
    // no picture: a calm neutral area instead of a hole
    parts.push(cover ? image(cover, x, top, COL_W, IMG_H) : rect(x, top, COL_W, IMG_H, { fill: PALETTE.panelSoft }));
    parts.push("</g>");

    const title = plain(raid.title) || "Raid";
    const titleSize = fitSize(title, w, 30, 24, { bold: true });
    let y = top + IMG_H + 46;
    parts.push(text(left, y, title, { size: titleSize, bold: true, fill: PALETTE.text, maxWidth: w }));

    y += 40;
    const start = serverDateTime(Number(raid.startTime));
    parts.push(runs(left, y, dayLabel(raid.startTime, lang), start ? start.toFormat("HH:mm") : "", { size: 25, maxWidth: w }));

    y += 38;
    if (leader) parts.push(runs(left, y, "", `${tr(lang, "Lead {leader}", { leader })}`, { size: 25, maxWidth: w, secondFill: PALETTE.text }));
    else parts.push(text(left, y, tr(lang, "lead missing"), { size: 25, fill: PALETTE.muted, maxWidth: w }));

    y += 30;
    // no bar once the setup stands (the line says so), like the overview's fillBar
    const bar = barState(Number(raid.size) || 0, Number(raid.counts) || 0);
    if (bar && !raid.setupDone) {
        const segW = (w - (SEGMENTS - 1) * SEG_GAP) / SEGMENTS;
        for (let i = 0; i < SEGMENTS; i++) {
            const sx = left + i * (segW + SEG_GAP);
            parts.push(i < bar.filled
                ? rect(sx, y, segW, SEG_H, { r: 2, fill: bar.color })
                : rect(sx, y, segW, SEG_H, { r: 2, stroke: EMPTY_SEGMENT, strokeWidth: 2 }));
        }
    }

    y += SEG_H + 36;
    const [strong, rest] = countRuns(raid, lang, now);
    // "12 signed up · raid 2 2 / 10" is long: smaller before it is cut (bold run measured a bit wider)
    const countSize = fitSize(`${strong}  ${rest}`, w - 4, 24, 18);
    parts.push(runs(left, y, strong, rest, { size: countSize, maxWidth: w }));
    return parts.join("");
}

/** The alt text line of one raid: "Fri 11.12. 19:30 · Barrow · Lead Hraker · 7 / 10 signed up". */
function altLine(raid, { lang, now, leader }) {
    const start = serverDateTime(Number(raid.startTime));
    const [strong, rest] = countRuns(raid, lang, now);
    return [
        `${dayLabel(raid.startTime, lang)} ${start ? start.toFormat("HH:mm") : ""}`.trim(),
        plain(raid.title) || "Raid",
        leader ? tr(lang, "Lead {leader}", { leader }) : tr(lang, "lead missing"),
        [strong, rest].filter(Boolean).join(" "),
    ].filter(Boolean).join(" · ");
}

/**
 * The card of up to three raids (the first three of `raids` as given; the caller sorts).
 * @param {object[]} raids own events with `counts` (accounts coming) and `setupDone`
 * @param {object} [o]
 * @param {string} [o.lang]
 * @param {number} [o.now] ms
 * @param {Record<string, string>} [o.covers] event id -> picture as a data URI
 * @param {Record<string, string>} [o.leaders] event id -> the lead's plain name
 * @returns {{ svg: string, alt: string, width: number, height: number }}
 */
function newestRaidsCardSvg(raids, { lang = "de", now = Date.now(), covers = {}, leaders = {} } = {}) {
    const shown = (raids || []).slice(0, MAX_RAIDS);
    const width = widthFor(shown.length);
    const body = shown.map((raid, k) => column(raid, PAD + k * (COL_W + GAP), k, {
        lang, now, cover: covers[raid.id] || "", leader: leaders[raid.id] || "",
    })).join("");
    const alt = shown.map((raid) => altLine(raid, { lang, now, leader: leaders[raid.id] || "" })).join(" | ");
    return {
        svg: svgDocument(width, HEIGHT, body),
        alt: alt.length > ALT_MAX ? `${alt.slice(0, ALT_MAX - 1)}…` : alt,
        width,
        height: HEIGHT,
    };
}

module.exports = { newestRaidsCardSvg, barState, widthFor, MAX_RAIDS, HEIGHT, EMPTY_SEGMENT };
