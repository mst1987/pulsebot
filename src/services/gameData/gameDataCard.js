"use strict";

// The daily Discord post of the game-data watch: one card in the admin channel
// (config gameDataChannelId), every day - also when nothing changed, then with
// the state of the sources. Admin text, so German.
//
// The sources come first, so a failing source is never cut off by a long day:
// every block has a fixed budget (SOURCES_BUDGET, AREA_BUDGET) that keeps the
// whole card under Discord's 4000 characters even with all seven areas. The
// raid plan is shown as counts per instance and boss, the other areas with
// their first lines; the web page has every line. Blizzard's text is escaped,
// so a "*" or "_" in a hotfix does not format the card.

const { ButtonBuilder, ButtonStyle, escapeMarkdown } = require("discord.js");
const { DateTime } = require("luxon");
const { card } = require("../../utils/discord/card");
const { publicBaseUrl } = require("../../utils/publicUrl");
const { TIMEZONE } = require("../../config/timezone");
const { getConfig } = require("../../stores/settings/configStore");
const logger = require("../../logger").child("gameDataWatch");

const AREA_LABELS = {
    raidplan: "Raidplan",
    raidprep: "Raidvorbereitung",
    gearfinder: "Gear Finder",
    enchants: "Verzauberungen",
    phase: "Phase",
    logcheck: "Logcheck",
    tbc: "TBC",
};
const SOURCE_LABELS = {
    "forever-hotfixes": "Forever-Hotfixes",
    "classic-hotfixes": "TBC-Blue-Tracker",
    wowsims: "wowsims",
    "wowhead-bis": "Wowhead-BiS",
    "data-prs": "Daten-PRs",
};
const STATUS_LABELS = { ok: "ok", changed: "neu", error: "Fehler", unchecked: "nicht prüfbar" };

const LINES_PER_AREA = 3;
const LINE_MAX = 140;
/** Characters per block: the sources (five lines of at most ~170) and each of the seven areas. */
const SOURCES_BUDGET = 900;
const AREA_BUDGET = 380;
const MAX_PR_BUTTONS = 4;

const shorten = (text, max) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
/** Outside text for the card: shortened first (so no escape is cut in half), then escaped. */
const safe = (text, max) => escapeMarkdown(shorten(String(text || ""), max), { maskedLink: true, heading: true, bulletedList: true, numberedList: true });

/** All new lines (and raid-plan groups) of the report per area, over every item (newest first). */
function linesByArea(report) {
    const map = new Map();
    for (const item of report.items || []) {
        for (const { area, lines, groups } of item.areas || []) {
            if (!map.has(area)) map.set(area, { lines: [], groups: [] });
            map.get(area).lines.push(...lines);
            if (Array.isArray(groups)) map.get(area).groups.push(...groups);
        }
    }
    return Object.keys(AREA_LABELS).filter((a) => map.has(a)).map((area) => ({ area, ...map.get(area) }));
}

/** Raid-plan groups of several items merged: per instance the bosses with their counts, most hits first. */
function mergeGroups(groups) {
    const raids = new Map();
    for (const g of groups) {
        if (!raids.has(g.raid)) raids.set(g.raid, new Map());
        const bosses = raids.get(g.raid);
        for (const b of g.bosses || []) bosses.set(b.boss, (bosses.get(b.boss) || 0) + b.count);
    }
    const byCount = (a, b) => b.count - a.count;
    return [...raids].map(([raid, bosses]) => {
        const list = [...bosses].map(([boss, count]) => ({ boss, count })).sort(byCount);
        return { raid, count: list.reduce((n, b) => n + b.count, 0), bosses: list };
    }).sort(byCount);
}

/** "Hyjal Summit: Anara Chillwind 6, Sylvestris 3, allgemein 1". */
function groupLine({ raid, bosses }) {
    const parts = bosses.map((b) => `${b.boss ? safe(b.boss, 40) : "allgemein"} ${b.count}`);
    return `${safe(raid || "Ohne Instanz", 40)}: ${shorten(parts.join(", "), LINE_MAX)}`;
}

/** Lines under a heading, at most LINES_PER_AREA and as many as fit into `budget`, the rest as "… und N weitere". */
function budgetBlock(head, lines, budget, rest = () => "weitere") {
    const out = [head];
    let used = head.length;
    let shown = 0;
    for (const line of lines.slice(0, LINES_PER_AREA)) {
        const text = `- ${line}`;
        if (used + text.length + 1 > budget - 40) break;
        out.push(text);
        used += text.length + 1;
        shown += 1;
    }
    const left = lines.length - shown;
    if (left > 0) out.push(`… und ${left} ${rest(left)}`);
    return out.join("\n");
}

function areaBlock({ area, lines, groups }) {
    const head = `**${AREA_LABELS[area]}** · ${lines.length} Treffer`;
    if (area === "raidplan" && groups.length) {
        return budgetBlock(head, mergeGroups(groups).map(groupLine), AREA_BUDGET, (n) => (n === 1 ? "weitere Instanz" : "weitere Instanzen"));
    }
    return budgetBlock(head, lines.map((l) => safe(l, LINE_MAX)), AREA_BUDGET);
}

/** "18.12.2026" from an ISO day, "" when it is not one. */
function dayLabel(iso) {
    const day = DateTime.fromISO(String(iso || ""));
    return day.isValid ? day.toFormat("dd.LL.yyyy") : "";
}

function sourcesBlock(report) {
    const processed = report.processedThrough || {};
    const lines = (report.sources || []).map((s) => {
        const label = SOURCE_LABELS[s.id] || s.id;
        const state = STATUS_LABELS[s.status] || s.status;
        const through = dayLabel(processed[s.id]);
        return `- ${label}: ${state}${s.detail ? ` – ${safe(s.detail, LINE_MAX)}` : ""}${through ? `, eingearbeitet bis ${through}` : ""}`;
    });
    return shorten(["**Quellen**", ...lines].join("\n"), SOURCES_BUDGET);
}

/** The card payload for one report. */
function buildCard(report, { baseUrl = publicBaseUrl() } = {}) {
    const blocks = linesByArea(report);
    const errors = (report.sources || []).filter((s) => s.status === "error");
    const otherCount = (report.items || []).reduce((n, i) => n + (i.otherCount || 0), 0);
    const parts = [sourcesBlock(report), ...blocks.map(areaBlock)];

    const buttons = [];
    if (baseUrl) buttons.push(new ButtonBuilder().setLabel("Im Web öffnen").setStyle(ButtonStyle.Link).setURL(`${baseUrl}/system/spieldaten`));
    for (const pr of (report.openPrs || []).slice(0, MAX_PR_BUTTONS)) {
        if (/^https:\/\//.test(pr.url || "")) buttons.push(new ButtonBuilder().setLabel(shorten(`PR #${pr.number}`, 80)).setStyle(ButtonStyle.Link).setURL(pr.url));
    }

    const at = DateTime.fromISO(report.at, { zone: TIMEZONE });
    const note = [
        at.isValid ? `Stand ${at.toFormat("dd.LL.yyyy HH:mm")}` : "",
        report.trigger === "manual" ? "von Hand gestartet" : "",
        otherCount ? `${otherCount} neue Zeilen ohne Bezug` : "",
    ].filter(Boolean).join(" · ");

    const failed = errors.map((s) => SOURCE_LABELS[s.id] || s.id).join(", ");
    const news = blocks.length > 0 || (report.sources || []).some((s) => s.status === "changed");
    let title = "Neue Spieldaten-Änderungen";
    if (errors.length) title = `${news ? "Neue Spieldaten-Änderungen, " : "Spieldaten-Prüfung: "}${errors.length === 1 ? "Quelle" : "Quellen"} ausgefallen (${failed})`;
    else if (report.quiet) title = "Keine neuen Spieldaten-Änderungen";

    return card({
        kind: errors.length ? "warn" : report.quiet ? "ok" : "info",
        kicker: "Spieldaten-Wächter",
        title: shorten(title, 200),
        text: parts.join("\n\n"),
        buttons,
        note,
    });
}

/** Posts the report to the configured channel; without one only the web shows it. @returns {Promise<object|null>} */
async function postReport(report) {
    const channelId = String(getConfig().gameDataChannelId || "").trim();
    if (!channelId) {
        logger.info("no channel set (gameDataChannelId), report only on the web page");
        return null;
    }
    const discord = require("../discord/discord");
    return discord.postPayload(channelId, buildCard(report));
}

module.exports = { buildCard, postReport, AREA_LABELS, SOURCE_LABELS, LINES_PER_AREA, LINE_MAX };
