// The raider organizer: the panel a raid category's channel carries (design B
// of the organizer canvas, Okt 2026) and what its personal buttons answer. Pure
// builders — services/signups/organizer.js gathers the data,
// services/signups/availabilityPanel.js posts and redraws the panel,
// commands/signup/availability.js answers the buttons.
//
// The panel is a Components V2 message: one container with a heading, then
// one area per topic, each with a line of text and its button beside or below
// it, the areas split by lines with Discord's large gap. Dates are Discord
// timestamps (`<t:…:d> <t:…:t>`, `<t:…:R>`): every reader sees their own time
// zone and language, and "in 3 days" counts down by itself.
//
// customIds (all `availability:…`, answered by the slash command's module):
//   availability:a|p|l:<categoryId>   absence, attendance, own entries (availabilityDialog.js)
//   availability:r:<categoryId>       "My raid"       → myRaidPayload
//   availability:o:<categoryId>       "Evaluation"    → myReportPayload
//   availability:b:<categoryId>       "Make a request" → the guild bank modal (utils/signup/guildBankPost.js),
//                                     only while a guild bank channel is set
//   availability:<x>:h<12 hex>         the same buttons on a shared raid hub (raidHubStore.js, raidHubPanel.js)
const {
    ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, MessageFlags, SectionBuilder, SeparatorBuilder,
    SeparatorSpacingSize, TextDisplayBuilder,
} = require("discord.js");
const crypto = require("crypto");
const { tr } = require("../i18n/botText");
const { linkButton } = require("../discord/buttonEmoji");
const { buildEmbed } = require("../discord/reply");
const { panelButtons, plainCategoryName } = require("./availabilityDialog");
const { emojiText, specEmojiName, uiEmojiName, statusEmojiName } = require("../../services/discord/appEmojis");

// The bot's application emojis (services/discord/appEmojis.js) where it has
// them — the spec icon before a character, the flat date and status icons —
// else the unicode sign, so a bot without its emojis still reads fine.
const DATE_ICON = (emojis) => emojiText(emojis, uiEmojiName("date"), "📅");

const COLOR_PANEL = 0x1ea1f1;
const COLOR_PERSONAL = 0x5865f2;
/** Link buttons per category: one action row. */
const MAX_LINKS = 5;
// Discord's longest button label
const BUTTON_LABEL_MAX = 80;

const id = (action, categoryId = "") => `availability:${action}:${categoryId}`;
const text = (content) => new TextDisplayBuilder().setContent(content);
// a line with the large gap between two areas; a gap without a line between a text and its buttons
const line = () => new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Large);
const gap = (size = SeparatorSpacingSize.Small) => new SeparatorBuilder().setDivider(false).setSpacing(size);

/** A section: text on the left, one button on the right. */
function section(content, button) {
    return new SectionBuilder().addTextDisplayComponents(text(content)).setButtonAccessory(button);
}

/** `<t:…:d> <t:…:t>` — the short date and time, in the reader's zone. */
function shortWhen(seconds) {
    return `<t:${seconds}:d> <t:${seconds}:t>`;
}

/** A TextDisplay's text at most (Discord allows 4000; the rows stop before that). */
const TEXT_MAX = 3900;

/**
 * A shared hub's next raid per category in one text — one TextDisplay however
 * many categories, so the message stays far below Discord's 40 components:
 * `**Category** · <date> <time> · <relative> · n signed up`, or that none is planned.
 * `any` = at least one raid, so "My raid" has something to show.
 * @param {{ categoryName: string, startTime: number, attending: number }[]} rows
 */
function nextRaidLines(rows, lang, emojis) {
    const head = `${DATE_ICON(emojis)} **${tr(lang, "Next raid")}**`;
    if (!rows.length) return { content: `${head}\n-# ${tr(lang, "No raid planned yet.")}`, any: false };
    let content = head;
    let any = false;
    for (const row of rows) {
        const name = plainCategoryName((row && row.categoryName) || "") || "?";
        const start = row && Number(row.startTime) > 0 ? Math.floor(Number(row.startTime)) : 0;
        const next = start
            ? `**${name}** · ${shortWhen(start)} · <t:${start}:R> · ${tr(lang, "{count} signed up", { count: Math.max(0, Number(row.attending) || 0) })}`
            : `**${name}** · ${tr(lang, "No raid planned yet.")}`;
        if (content.length + next.length + 1 > TEXT_MAX) break;
        if (start) any = true;
        content += `\n${next}`;
    }
    return { content, any };
}

/**
 * The "Next raid" section: a shared hub's line per category or the one
 * category's next raid. Returns whether it carries the personal "My raid" button.
 */
function addNextRaid(c, { shared, owner, nextRaid, nextRaids, lang, emojis }) {
    const myRaid = () => new ButtonBuilder().setCustomId(id("r", owner)).setLabel(tr(lang, "My raid")).setStyle(ButtonStyle.Primary);
    if (shared) {
        const block = nextRaidLines(nextRaids || [], lang, emojis);
        if (block.any) c.addSectionComponents(section(block.content, myRaid()));
        else c.addTextDisplayComponents(text(block.content));
        return block.any;
    }
    const start = nextRaid && Number(nextRaid.startTime) > 0 ? Math.floor(Number(nextRaid.startTime)) : 0;
    if (!start) {
        c.addTextDisplayComponents(text(`${DATE_ICON(emojis)} **${tr(lang, "Next raid")}**\n-# ${tr(lang, "No raid planned yet.")}`));
        return false;
    }
    const head = `${DATE_ICON(emojis)} **${tr(lang, "Next raid")}** · ${shortWhen(start)}`;
    const sub = `-# <t:${start}:R> · ${tr(lang, "{count} signed up", { count: Math.max(0, Number(nextRaid.attending) || 0) })}`;
    c.addSectionComponents(section(`${head}\n${sub}`, myRaid()));
    return true;
}

/**
 * The organizer of a raid category, in the server language.
 * @param {object} o
 * @param {string} o.categoryId
 * @param {string} [o.categoryName] Discord's name, decoration and all
 * @param {string} [o.lang]
 * @param {{ startTime: number, attending: number } | null} [o.nextRaid] the next own raid of the category
 * @param {{ label: string, url: string, emoji?: string }[]} [o.links] the category's links (Einstellungen → Kategorien)
 * @param {object} [o.emojis] the bot's application emojis by name (appEmojis.appEmojiMap())
 * @param {boolean} [o.guildBank] whether the guild bank area shows (a guild bank channel is set)
 * @param {object} [o.features] the sections switched on/off (availabilityStore.getFeatures); a missing key = on.
 *   A section that is off is left out with its divider; with no section left a short line says so. The footer
 *   about personal answers shows only while a section with such an answer (My raid, entries, evaluation, bank) does.
 * @param {string} [o.ref] a shared hub's id (raidHubStore.js): its buttons carry it instead of the category
 * @param {string} [o.hubName] a shared hub's name: the heading "Raid hub · <name>", no per-category line
 * @param {{ categoryName: string, startTime: number, attending: number }[] | null} [o.nextRaids] a shared hub's
 *   next raid per category, one line each in one text (nextRaidLines); null = the one category's `nextRaid`
 * @returns {{ flags: number, components: object[], embeds: [] }} API JSON; `embeds: []` clears an old embed panel on edit
 */
function organizerPayload({
    categoryId = "", categoryName = "", lang = "de", nextRaid = null, links = [], emojis = {}, guildBank = false, features = {},
    ref = "", hubName = "", nextRaids = null,
} = {}) {
    const on = (key) => !features || features[key] !== false;
    const owner = ref || categoryId;
    const shared = Boolean(ref);
    const category = shared ? String(hubName || "").trim() : plainCategoryName(categoryName);
    const vars = { category };
    const c = new ContainerBuilder().setAccentColor(COLOR_PANEL);
    c.addTextDisplayComponents(text(`## ${category ? tr(lang, "Raid hub · {category}", vars) : tr(lang, "Raid hub")}\n-# ${category && !shared
        ? tr(lang, "Everything for your {category} raids in one place", vars)
        : tr(lang, "Everything for your raids in one place")}`));
    let sections = 0;
    // sections with a button that answers only the clicking raider — the footer's "Personal answers" is about those
    let personal = 0;

    if (on("nextRaid")) {
        sections++;
        c.addSeparatorComponents(line());
        if (addNextRaid(c, { shared, owner, nextRaid, nextRaids, lang, emojis })) personal++;
    }

    if (on("attendance")) {
        sections++;
        personal++;
        c.addSeparatorComponents(line());
        c.addTextDisplayComponents(text(`🏖️ **${tr(lang, "Absence & attendance")}**\n-# ${tr(lang, "Enter a period – the bot signs you off or up for every raid in it.")}`));
        c.addSeparatorComponents(gap());
        c.addActionRowComponents(panelButtons(owner, lang));
    }

    if (on("evaluation")) {
        sections++;
        personal++;
        c.addSeparatorComponents(line());
        c.addSectionComponents(section(
            `📊 **${tr(lang, "Your evaluation")}**\n-# ${tr(lang, "Your latest raid, your points, your characters")}`,
            new ButtonBuilder().setCustomId(id("o", owner)).setLabel(tr(lang, "Evaluation")).setStyle(ButtonStyle.Secondary),
        ));
    }

    if (guildBank && on("guildBank")) {
        sections++;
        personal++;
        c.addSeparatorComponents(line());
        c.addSectionComponents(section(
            `🏦 **${tr(lang, "Guild bank")}**\n-# ${tr(lang, "Request mats, potions or enchants – the orga will get back to you by DM")}`,
            new ButtonBuilder().setCustomId(id("b", owner)).setLabel(tr(lang, "Make a request")).setStyle(ButtonStyle.Secondary),
        ));
    }

    const usable = on("links") ? (links || []).filter((l) => l && l.label && l.url).slice(0, MAX_LINKS) : [];
    if (usable.length) {
        sections++;
        c.addSeparatorComponents(line());
        c.addTextDisplayComponents(text(`🔗 **${tr(lang, "Links")}**`));
        c.addSeparatorComponents(gap());
        c.addActionRowComponents(new ActionRowBuilder().addComponents(usable.map((l) => linkButton(l.label, l.url, l.emoji))));
    }

    if (!sections) {
        // every section off, or only ones with nothing to show (the guild bank without its channel)
        c.addSeparatorComponents(line());
        c.addTextDisplayComponents(text(`-# ${tr(lang, "Nothing is switched on in this hub right now.")}`));
    } else if (personal) {
        c.addSeparatorComponents(gap(SeparatorSpacingSize.Large));
        c.addTextDisplayComponents(text(`-# ${tr(lang, "Personal answers are only visible to you")}`));
    }
    return { flags: MessageFlags.IsComponentsV2, components: [c.toJSON()], embeds: [] };
}

// What a raider's own signup says, by status (utils/attendance.js' statuses).
const SIGNUP_LINE = {
    signed: "You are signed up as **{character}** · {spec}.",
    late: "You are signed up as **{character}** · {spec}, but coming late.",
    tentative: "You are tentatively signed up as **{character}** · {spec}.",
    bench: "You are on the bench with **{character}** · {spec}.",
};

/**
 * "My raid": the category's next raid, the reader's own signup and the way to
 * it — the signup message and, once published, the raid plan.
 * @param {object} o
 * @param {{ title?: string, startTime: number } | null} o.event
 * @param {{ status: string, character?: string } | null} [o.signup]
 * @param {string} [o.specText] the signup's spec in the reader's language
 * @param {string} [o.specKey] the signup's spec key ("Mage-Arcane"), for its icon
 * @param {string} [o.signupUrl] the signup message, "" when it is gone
 * @param {string} [o.planUrl] the published raid plan, "" without one
 * @param {string} [o.categoryName]
 * @param {string} [o.lang]
 * @param {object} [o.emojis] the bot's application emojis by name
 * @param {string} [o.tag] names the raid in the buttons too, for an answer with several raids (a shared hub)
 */
function myRaidPayload({ event, signup = null, specText = "", specKey = "", signupUrl = "", planUrl = "", categoryName = "", lang = "de", emojis = {}, tag = "" } = {}) {
    const category = plainCategoryName(categoryName);
    if (!event) {
        return { embeds: [buildEmbed({ title: tr(lang, "Next raid"), description: tr(lang, "No raid planned yet."), color: COLOR_PERSONAL })], components: [] };
    }
    const start = Math.floor(Number(event.startTime) || 0);
    let status;
    if (!signup) status = tr(lang, "You are not signed up yet.");
    else if (signup.status === "absence") status = tr(lang, "You signed off from this raid.");
    else {
        // the spec icon before the name, like the signup message draws it
        const character = [emojiText(emojis, specEmojiName(specKey)), signup.character || "?"].filter(Boolean).join(" ");
        status = tr(lang, SIGNUP_LINE[signup.status] || SIGNUP_LINE.signed, { character, spec: specText || "?" });
    }
    const statusIcon = signup ? emojiText(emojis, statusEmojiName(signup.status)) : "";
    if (statusIcon) status = `${statusIcon} ${status}`;
    const title = [event.title, category].filter(Boolean).join(" · ") || tr(lang, "Next raid");
    // several raids in one answer (a shared hub): each button says whose raid it opens
    const named = (label) => (tag ? `${label} · ${plainCategoryName(tag)}`.slice(0, BUTTON_LABEL_MAX) : label);
    const buttons = [
        signupUrl ? linkButton(named(signup ? tr(lang, "To the signup") : tr(lang, "Sign up")), signupUrl) : null,
        planUrl ? linkButton(named(tr(lang, "Raid plan")), planUrl) : null,
    ].filter(Boolean);
    return {
        embeds: [buildEmbed({ title, description: `${DATE_ICON(emojis)} ${shortWhen(start)} · <t:${start}:R>\n\n${status}`, color: COLOR_PERSONAL })],
        components: buttons.length ? [new ActionRowBuilder().addComponents(buttons)] : [],
    };
}

/**
 * "Evaluation": the newest evaluation one of the reader's characters is in,
 * with the way to their own page of it, and to their profile.
 * @param {object} o
 * @param {{ title: string, generatedAt: number, character: string } | null} o.report
 * @param {string} [o.reportUrl] the raider's page of that evaluation
 * @param {string} [o.profileUrl] "Mein Profil" in the web
 * @param {string} [o.lang]
 */
function myReportPayload({ report = null, reportUrl = "", profileUrl = "", lang = "de" } = {}) {
    const description = report
        ? tr(lang, "**{title}** · {date}\nYour character: **{character}**", {
            title: report.title || tr(lang, "Raid"),
            date: report.generatedAt ? `<t:${Math.floor(Number(report.generatedAt) / 1000)}:D>` : "",
            character: report.character,
        })
        : tr(lang, "No evaluation with one of your characters yet. Add your characters to your profile so the bot finds you in the logs.");
    const buttons = [
        report && reportUrl ? linkButton(tr(lang, "Open evaluation"), reportUrl) : null,
        profileUrl ? linkButton(tr(lang, "My profile"), profileUrl) : null,
    ].filter(Boolean);
    return {
        embeds: [buildEmbed({ title: tr(lang, "Your evaluation"), description, color: COLOR_PERSONAL })],
        components: buttons.length ? [new ActionRowBuilder().addComponents(buttons)] : [],
    };
}

/** A short fingerprint of a panel payload: a redraw only when it changed (raid hub panels, shared hubs). */
function payloadHash(payload) {
    return crypto.createHash("sha1").update(JSON.stringify({ embeds: payload.embeds, components: payload.components })).digest("hex").slice(0, 16);
}

module.exports = { organizerPayload, myRaidPayload, myReportPayload, payloadHash, MAX_LINKS };
