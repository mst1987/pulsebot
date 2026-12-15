// The "Newest raids" message (services/talk/newestRaids.js): of the raids a PuG
// server created in the last 72 hours the three added last, ordered by start,
// as a Components V2 container - nothing about the older ones. Pure: what it
// shows comes in, the payload goes out (API JSON).
//
// As a card (design "C · Raidkarte als Bild", newestRaidsImage.js):
//   ### Newest raids
//   [picture: up to three raids as columns]
//   [#barrow-11-dec](url) · [#ony-12-dec](url) · [#hyjal-12-dec](url)
//
// As text (the picture switched off or not rendered):
//   ### Newest raids
//   **Fri 11.12.** · <t:…:t> · Title · [#channel](url)   (at most three lines)
//
// A channel is a link only through linkCheck (#537): its URL works on every
// server, `<#id>` only on the raid's own one.
const crypto = require("crypto");
const {
    ContainerBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder, MessageFlags, TextDisplayBuilder,
} = require("discord.js");
const { embedAccentColor } = require("../../config/variables");
const { tr } = require("../../utils/i18n/botText");
const { discordTimestamp } = require("../../utils/time");
const { dayLabel, plain } = require("../events/overview/raidOverviewPanel");
const { plainCategoryName } = require("../../utils/signup/availabilityDialog");
const linkCheck = require("../discord/linkCheck");
const { newestRaidsCardSvg, MAX_RAIDS } = require("./newestRaidsImage");

const TITLE = "Newest raids";
const CHANNEL_MISSING = "channel missing";
/** The picture's file name (attachment://…). */
const IMAGE_NAME = "newest-raids.png";

/** The channel part of a raid: a link only when the channel works, "channel missing" when it is gone, else its name. */
function channelPart(event, { channelInfo, lang }) {
    if (!event.channelId) return "";
    const name = `#${plainCategoryName(plain(event.channelName)) || "event"}`;
    const info = channelInfo(event.guildId, event.channelId);
    if (info.state === "missing" && !info.url) return tr(lang, CHANNEL_MISSING);
    return info.url ? `[${name}](${info.url})` : name;
}

/** One raid's text line: day, start time (each reader's own zone), title, channel. */
function raidLine(event, ctx) {
    const parts = [
        `**${dayLabel(event.startTime, ctx.lang)}**`,
        discordTimestamp(event.startTime, "t"),
        plain(event.title) || "Raid",
        channelPart(event, ctx),
    ].filter(Boolean);
    return parts.join(" · ");
}

const byStart = (a, b) => (Number(a.startTime) || 0) - (Number(b.startTime) || 0);
const byCreatedDesc = (a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0) || byStart(a, b);

/** The raids a message shows: the (at most three) added last, ordered by start. */
function pickRaids(raids) {
    return [...(raids || [])].sort(byCreatedDesc).slice(0, MAX_RAIDS).sort(byStart);
}

/**
 * The message for `raids` (own events, any order). With `card` the three added last are a picture
 * (the payload then carries `images: [{ name, svg }]` for discordImage.withImages), else text lines.
 * @param {object[]} raids own events; for the card with `counts` and `setupDone`
 * @param {object} [opts]
 * @param {string} [opts.lang]
 * @param {Function} [opts.channelInfo] channelInfo(guildId, channelId) -> { state, url } (linkCheck)
 * @param {{ covers?: object, leaders?: object }|null} [opts.card] what the picture needs; null = text

 * @param {number} [opts.now] ms
 * @returns {object} the payload (API JSON) for send() and edit()
 */
function buildNewestRaidsMessage(raids, {
    lang = "de", channelInfo = linkCheck.channelInfo, card = null, now = Date.now(),
} = {}) {
    const shown = pickRaids(raids);
    const ctx = { lang, channelInfo };

    const c = new ContainerBuilder().setAccentColor(embedAccentColor);
    c.addTextDisplayComponents(new TextDisplayBuilder().setContent(`### ${tr(lang, TITLE)}`));
    const images = [];
    if (card && shown.length) {
        const pic = newestRaidsCardSvg(shown, { lang, now, covers: card.covers || {}, leaders: card.leaders || {} });
        images.push({ name: IMAGE_NAME, svg: pic.svg });
        c.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(
            new MediaGalleryItemBuilder().setURL(`attachment://${IMAGE_NAME}`).setDescription(pic.alt),
        ));
        const links = shown.map((e) => channelPart(e, ctx)).filter(Boolean).join(" · ");
        if (links) c.addTextDisplayComponents(new TextDisplayBuilder().setContent(links));
    } else {
        const lines = shown.map((e) => raidLine(e, ctx));
        if (lines.length) c.addTextDisplayComponents(new TextDisplayBuilder().setContent(lines.join("\n")));
    }
    const payload = {
        flags: MessageFlags.IsComponentsV2,
        components: [c.toJSON()],
        content: "",
        embeds: [],
        allowedMentions: { parse: [] },
    };
    if (images.length) payload.images = images;
    return payload;
}

/** A stable fingerprint of a payload (with its pictures' SVGs) and its language. */
function payloadHash(payload, lang = "") {
    return crypto.createHash("sha1").update(`${lang}|${JSON.stringify(payload)}`).digest("hex");
}

module.exports = { buildNewestRaidsMessage, payloadHash, pickRaids, MAX_RAIDS, TITLE, IMAGE_NAME };
