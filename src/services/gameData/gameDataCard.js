"use strict";

// The daily Discord post of the game-data watch: one card in the admin channel
// (config gameDataChannelId), every day - also when nothing changed, then with
// the state of the sources. Admin text, so German.

const { ButtonBuilder, ButtonStyle } = require("discord.js");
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
    "classic-hotfixes": "Classic-Hotfixes (TBC)",
    wowsims: "wowsims",
    "wowhead-bis": "Wowhead-BiS",
    "data-prs": "Daten-PRs",
};
const STATUS_LABELS = { ok: "ok", changed: "neu", error: "Fehler", unchecked: "nicht prüfbar" };

const LINES_PER_AREA = 3;
const LINE_MAX = 220;
const MAX_PR_BUTTONS = 4;

const shorten = (text, max) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/** All new lines of the report per area, over every item (newest first). */
function linesByArea(report) {
    const map = new Map();
    for (const item of report.items || []) {
        for (const { area, lines } of item.areas || []) {
            if (!map.has(area)) map.set(area, []);
            map.get(area).push(...lines);
        }
    }
    return Object.keys(AREA_LABELS).filter((a) => map.has(a)).map((area) => ({ area, lines: map.get(area) }));
}

function areaBlock({ area, lines }) {
    const out = [`**${AREA_LABELS[area]}** · ${lines.length} Treffer`];
    for (const line of lines.slice(0, LINES_PER_AREA)) out.push(`- ${shorten(line, LINE_MAX)}`);
    if (lines.length > LINES_PER_AREA) out.push(`… und ${lines.length - LINES_PER_AREA} weitere`);
    return out.join("\n");
}

function sourcesBlock(report) {
    const lines = (report.sources || []).map((s) => {
        const label = SOURCE_LABELS[s.id] || s.id;
        const state = STATUS_LABELS[s.status] || s.status;
        return `- ${label}: ${state}${s.detail ? ` – ${shorten(s.detail, 160)}` : ""}`;
    });
    return ["**Quellen**", ...lines].join("\n");
}

/** The card payload for one report. */
function buildCard(report, { baseUrl = publicBaseUrl() } = {}) {
    const blocks = linesByArea(report);
    const errors = (report.sources || []).filter((s) => s.status === "error");
    const otherCount = (report.items || []).reduce((n, i) => n + (i.otherCount || 0), 0);
    const parts = [];
    if (blocks.length) parts.push(...blocks.map(areaBlock));
    parts.push(sourcesBlock(report));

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

    let title = "Neue Spieldaten-Änderungen";
    if (report.quiet) title = "Keine neuen Spieldaten-Änderungen";
    else if (!blocks.length && errors.length && (report.sources || []).every((s) => s.status !== "changed")) title = "Spieldaten-Prüfung mit Fehlern";

    return card({
        kind: report.quiet ? "ok" : errors.length && !blocks.length ? "warn" : "info",
        kicker: "Spieldaten-Wächter",
        title,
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

module.exports = { buildCard, postReport, AREA_LABELS, SOURCE_LABELS, LINES_PER_AREA };
