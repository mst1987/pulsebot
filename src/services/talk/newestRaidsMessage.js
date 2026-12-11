// The "Newest raids" message (services/talk/newestRaids.js): the raids a PuG
// server created in the last 72 hours, one line each, as a Components V2
// container. Pure: what it shows comes in, the payload goes out (API JSON).
//
//   ### Newest raids
//   **Thu 17.12.** · <t:…:t> · Title · [#channel](url)
//   …
//   -# +3 more
//
// The frame is three components (container, heading, one text with every line)
// - far below Discord's 40 - and the lines stop at the text budget of the
// overviews (raidOverviewPanel TEXT_BUDGET, below Discord's 4000), the rest
// counted in "+N more". A channel is a link only through linkCheck (#537): its
// URL works on every server, `<#id>` only on the raid's own one.
const crypto = require("crypto");
const { ContainerBuilder, MessageFlags, TextDisplayBuilder } = require("discord.js");
const { embedAccentColor } = require("../../config/variables");
const { tr } = require("../../utils/i18n/botText");
const { discordTimestamp } = require("../../utils/time");
const { dayLabel, TEXT_BUDGET } = require("../events/overview/raidOverviewPanel");
const { plainCategoryName } = require("../../utils/signup/availabilityDialog");
const linkCheck = require("../discord/linkCheck");

const TITLE = "Newest raids";
const MORE = "+{count} more";
const CHANNEL_MISSING = "channel missing";
// No wall of raids: a series of a whole month is read in the channel itself.
const MAX_LINES = 25;

/** Markdown that would break a line (bold, links) taken out of a title. */
function plain(text) {
    return String(text || "").replace(/[*_`~|[\]\\]/g, "").replace(/\s+/g, " ").trim();
}

/** The channel part of a line: a link only when the channel works, "channel missing" when it is gone, else its name. */
function channelPart(event, { channelInfo, lang }) {
    if (!event.channelId) return "";
    const name = `#${plainCategoryName(plain(event.channelName)) || "event"}`;
    const info = channelInfo(event.guildId, event.channelId);
    if (info.state === "missing" && !info.url) return tr(lang, CHANNEL_MISSING);
    return info.url ? `[${name}](${info.url})` : name;
}

/** One raid's line: day, start time (each reader's own zone), title, channel. */
function raidLine(event, ctx) {
    const parts = [
        `**${dayLabel(event.startTime, ctx.lang)}**`,
        discordTimestamp(event.startTime, "t"),
        plain(event.title) || "Raid",
        channelPart(event, ctx),
    ].filter(Boolean);
    return parts.join(" · ");
}

/**
 * The message for `raids` (own events, any order; soonest start first in the message).
 * @param {object[]} raids
 * @param {{ lang?: string, channelInfo?: Function }} [opts] channelInfo(guildId, channelId) -> { state, url } (linkCheck)
 * @returns {object} the payload (API JSON) for send() and edit()
 */
function buildNewestRaidsMessage(raids, { lang = "de", channelInfo = linkCheck.channelInfo } = {}) {
    const sorted = [...(raids || [])].sort((a, b) => (Number(a.startTime) || 0) - (Number(b.startTime) || 0));
    const ctx = { lang, channelInfo };
    const heading = `### ${tr(lang, TITLE)}`;
    const lines = [];
    let used = heading.length;
    for (const raid of sorted) {
        if (lines.length >= MAX_LINES) break;
        const row = raidLine(raid, ctx);
        // room for the line and its break, and for the "+N more" line after it
        if (used + row.length + 1 + 40 > TEXT_BUDGET) break;
        lines.push(row);
        used += row.length + 1;
    }
    const rest = sorted.length - lines.length;
    if (rest > 0) lines.push(`-# ${tr(lang, MORE, { count: rest })}`);

    const c = new ContainerBuilder().setAccentColor(embedAccentColor);
    c.addTextDisplayComponents(new TextDisplayBuilder().setContent(heading));
    if (lines.length) c.addTextDisplayComponents(new TextDisplayBuilder().setContent(lines.join("\n")));
    return {
        flags: MessageFlags.IsComponentsV2,
        components: [c.toJSON()],
        content: "",
        embeds: [],
        allowedMentions: { parse: [] },
    };
}

/** A stable fingerprint of a payload and its language. */
function payloadHash(payload, lang = "") {
    return crypto.createHash("sha1").update(`${lang}|${JSON.stringify(payload)}`).digest("hex");
}

module.exports = { buildNewestRaidsMessage, payloadHash, MAX_LINES, TITLE };
