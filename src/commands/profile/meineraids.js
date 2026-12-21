// /meineraids — "Meine Raids" of the member, only for them (ephemeral, in their own language, canvas D3): the coming
// raids of every server of the network they are on, each with their answer and where the APPROVED setup puts each of
// their characters (services/signups/myRaids.js). One Components V2 card: the count on top, one section per raid with
// one button on its right, below them one line with the cancelled, signed off and not placed raids, at the foot the
// web link and the versions and servers it covers. The option `filter` (alle / angemeldet / setup) narrows the list,
// its counts and the line below to the raids the member signed up for or stands in the setup of; the header names it.
// The three buttons under the header switch the same filter in place (meineraids:f:<filter>, a filter of
// MY_RAIDS_FILTERS). "My raids" of the raid hub (availability:r:<…>, commands/signup/availability.js) opens this card.
//
// The button of a raid:
//   Raidplan            a link to the published raid plan (/p/<token>)
//   Antwort ändern      for "Vielleicht"/"Später": the signup dialog of the event post (event-signup:<eventId>), a new ephemeral reply
//   Anmelden (green)    a raid without an answer: the one-click signup of the event post (event-btn:<id>:quick)
//   Zum Raid / Anmelden a Raid-Helper raid: a link to its post (its setup is not known here)
//
// Discord allows 40 components and 4000 characters in one message: the raids that do not fit end in "und n weitere"
// and the web link.
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, SlashCommandBuilder, MessageFlags } = require("discord.js");
const { loadMyRaids, normalizeFilter, MY_RAIDS_FILTERS } = require("../../services/signups/myRaids");
const { getConfig } = require("../../stores/settings/settingsStore");
const profiles = require("../../stores/roster/raiderProfileStore");
const { SIGNUP_BUTTON_PREFIX } = require("../../services/events/eventMessage");
const { btnId } = require("../../utils/signup/signupButtons");
const { versionShort } = require("../../services/versions/versionTag");
const { rulesFor } = require("../../config/gameVersions");
const { publicBaseUrl } = require("../../utils/publicUrl");
const { langOfInteraction } = require("../../services/discord/botLanguage");
const { tr, specLabel } = require("../../utils/i18n/botText");
const { card, countComponents, MAX_COMPONENTS, CARD_TEXT_LIMIT } = require("../../utils/discord/card");
const { appEmojiMap, loadAppEmojis, emojiText, specEmojiName } = require("../../services/discord/appEmojis");
const { str } = require("../../utils/text");

const NAME = "meineraids";

// English, translated with tr(lang, …).
const STATUS_WORDS = { tentative: "Maybe", late: "Later" };
const ANSWER_WORDS = { signed: "Signed up", late: "Later", tentative: "Maybe", bench: "Bench" };

const icon = (emojis, name) => {
    const text = emojiText(emojis, name, "");
    return text ? `${text} ` : "";
};

/** "Karazhan, Gruul und Maggi". */
function listText(items, lang) {
    if (items.length <= 1) return items.join("");
    return `${items.slice(0, -1).join(", ")} ${tr(lang, "and")} ${items[items.length - 1]}`;
}

/** Where a character stands: "Gruppe 2", "Raid 2 · Bank", "Noch kein Setup". */
function placeText(character, raids, lang) {
    if (!character.places.length) return tr(lang, character.setupState === "notPlaced" ? "Not placed" : "No setup yet");
    return character.places.map((p) => {
        const where = p.bench ? tr(lang, "Bench") : tr(lang, "Group {n}", { n: p.group });
        return raids > 1 ? `${tr(lang, "Raid {n}", { n: p.raidIndex })} · ${where}` : where;
    }).join(" · ");
}

/** The member's line of a raid: their characters with spec and place, or what they answered. */
function characterLine(raid, lang, emojis) {
    if (raid.kind === "open") return tr(lang, "Not signed up yet");
    const chars = raid.characters || [];
    const word = STATUS_WORDS[raid.status] ? tr(lang, STATUS_WORDS[raid.status]) : "";
    if (raid.source !== "eventhelper") {
        const c = chars[0] || {};
        return [str(c.specName), tr(lang, ANSWER_WORDS[raid.status] || "Signed up")].filter(Boolean).join(" · ");
    }
    if (chars.length === 1) {
        const c = chars[0];
        const spec = specLabel(lang, profiles.specInfo(c.spec), "");
        const name = `${icon(emojis, specEmojiName(c.spec))}${c.name || spec}`.trim();
        return [name, spec && spec !== name ? spec : "", word, placeText(c, raid.raids, lang)].filter(Boolean).join(" · ");
    }
    const parts = chars.map((c) => [c.name || specLabel(lang, profiles.specInfo(c.spec), ""), placeText(c, raid.raids, lang)].filter(Boolean).join(" · "));
    return [word, ...parts].filter(Boolean).join(" · ");
}

/** The button on the right of a raid, or null. */
function raidButton(raid, lang) {
    const link = (label, url) => (url ? new ButtonBuilder().setLabel(label).setStyle(ButtonStyle.Link).setURL(url) : null);
    if (raid.source !== "eventhelper") {
        return link(tr(lang, raid.kind === "open" ? "Sign up" : "To the raid"), raid.messageUrl);
    }
    if (raid.kind === "open") {
        return new ButtonBuilder().setCustomId(btnId(raid.id, "quick")).setLabel(tr(lang, "Sign up")).setStyle(ButtonStyle.Success);
    }
    if (STATUS_WORDS[raid.status]) {
        return new ButtonBuilder().setCustomId(`${SIGNUP_BUTTON_PREFIX}:${raid.id}`).setLabel(tr(lang, "Change answer")).setStyle(ButtonStyle.Secondary);
    }
    return link(tr(lang, "Raid plan"), raid.raidplanUrl) || link("Softres", raid.softresUrl);
}

/** One raid's section: title, date with channel (and server / version where they differ), the member's line. */
function raidSection(raid, lang, emojis, { servers, versions }) {
    const when = [
        raid.startTime ? `<t:${raid.startTime}:F>` : "",
        raid.channelId ? `<#${raid.channelId}>` : "",
        servers > 1 ? raid.serverName : "",
        versions > 1 ? versionShort(raid.versionId) : "",
    ].filter(Boolean).join(" · ");
    return {
        section: [`**${raid.title || tr(lang, "Raid")}**`, when, characterLine(raid, lang, emojis)].filter(Boolean).join("\n"),
        button: raidButton(raid, lang),
    };
}

/** "Außerdem: Black Temple abgesagt · Magtheridon's Lair abgemeldet". */
function othersLine(others, lang) {
    if (!others.length) return "";
    const word = { cancelled: "{title} cancelled", absent: "{title} signed off", notPlaced: "{title} not placed" };
    return tr(lang, "Also: {list}", { list: others.map((o) => tr(lang, word[o.kind], { title: `**${o.title || tr(lang, "Raid")}**` })).join(" · ") });
}

// The option `filter` (value → service filter of MY_RAIDS_FILTERS) and what the header adds for it, in English for tr().
const FILTER_OF_CHOICE = { alle: "all", angemeldet: "signedUp", setup: "inSetup" };
const FILTER_LABEL = { all: "All", signedUp: "Signed up", inSetup: "In the setup" };
const FILTER_TITLE = { signedUp: "only signed up", inSetup: "only in the setup" };
const FILTER_EMPTY = {
    signedUp: "No coming raids you are signed up for.",
    inSetup: "No coming raids in which you stand in the setup.",
};

/** The filter as buttons, the one in use highlighted (clicking it again reloads the list). */
function filterRow(filter, lang) {
    return new ActionRowBuilder().addComponents(MY_RAIDS_FILTERS.map((f) => new ButtonBuilder()
        .setCustomId(`${NAME}:f:${f}`)
        .setLabel(tr(lang, FILTER_LABEL[f]))
        .setStyle(f === filter ? ButtonStyle.Primary : ButtonStyle.Secondary)));
}

function headLine(result, lang) {
    const { mine, inSetup, noAnswer } = result.counts;
    // only cancelled or signed-off raids left (a filter can leave just those): they are listed below, and "not signed
    // up" would be wrong for a cancelled raid the member had answered
    const none = result.raids.length || !result.others.length ? "You are not signed up for any coming raid." : "No raids taking place - see below.";
    const parts = [
        mine ? tr(lang, "In the setup of {n} of {total} raids", { n: inSetup, total: mine }) : tr(lang, none),
        noAnswer ? tr(lang, "{n} without an answer", { n: noAnswer }) : "",
    ];
    return parts.filter(Boolean).join(" · ");
}

function footLine(result, lang) {
    const versions = result.versions.map((v) => (rulesFor(v) && rulesFor(v).label) || v);
    const servers = result.servers.length ? tr(lang, "Server {names}", { names: listText(result.servers, lang) }) : "";
    return [versions.join(" · "), servers].filter(Boolean).join(" · ");
}

/**
 * The card of a loadMyRaids() result. Raids that would push it past 40 components or 4000 characters are left out
 * from the last on and named as "und n weitere". The characters are counted UNCUT: card() cuts to fit (and trims the
 * end), so the cut card is always shorter than 4000 and would pass with a raid cut off mid-text.
 * @param {object} result loadMyRaids()
 * @param {{ lang?: string, emojis?: object, filter?: string }} [opts]  filter: the one loadMyRaids() applied, named in the header
 */
function view(result, { lang = "de", emojis = {}, filter = "all" } = {}) {
    const profile = new ButtonBuilder().setLabel(tr(lang, "Open on the web")).setStyle(ButtonStyle.Link).setURL(`${publicBaseUrl()}/profile?view=raids`);
    const spread = { servers: result.servers.length, versions: result.versions.length };
    const build = (shown) => {
        const rest = result.raids.length - shown;
        const parts = [filterRow(filter, lang)];
        for (const raid of result.raids.slice(0, shown)) parts.push("---", raidSection(raid, lang, emojis, spread));
        const tail = [rest > 0 ? `-# ${tr(lang, "and {n} more", { n: rest })}` : "", othersLine(result.others, lang)].filter(Boolean).join("\n");
        if (tail) parts.push("---", tail);
        const title = [tr(lang, "Your raids"), FILTER_TITLE[filter] ? tr(lang, FILTER_TITLE[filter]) : ""].filter(Boolean).join(" · ");
        const text = result.raids.length || result.others.length
            ? headLine(result, lang)
            : tr(lang, FILTER_EMPTY[filter] || "No coming raids on your servers.");
        const note = footLine(result, lang);
        // the text card() would write before cutting: "## title\ntext", every section and the tail, "-# note"
        const raw = `## ${title}\n${text}`.length + (note ? `-# ${note}`.length : 0)
            + parts.reduce((n, p) => n + (p === "---" ? 0 : (typeof p === "string" ? p : p.section || "").length), 0);
        return { raw, payload: card({ title, text, parts, buttons: [profile], note, ephemeral: true }) };
    };
    for (let shown = result.raids.length; shown > 0; shown -= 1) {
        const { raw, payload } = build(shown);
        if (countComponents(payload.components) <= MAX_COMPONENTS && raw <= CARD_TEXT_LIMIT) return payload;
    }
    return build(0).payload;
}

/** Load the list and put the card into the (already acknowledged) answer. */
async function showMyRaids(interaction, filter) {
    const lang = langOfInteraction(interaction);
    // never throws: without the application's emojis the card simply has no icons
    const emojis = interaction.client ? await loadAppEmojis(interaction.client) : appEmojiMap();
    // the rule of each filter is the service's (myRaids.matchesFilter), the same as the web's chips
    const result = await loadMyRaids(interaction.user.id, { config: getConfig(), filter });
    return interaction.editReply(view(result, { lang, emojis, filter }));
}

/** The card as a new answer only the member sees: the slash command and the raid hub's "My raids". */
async function openMyRaids(interaction, filter = "all") {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    return showMyRaids(interaction, filter);
}

module.exports = {
    name: NAME,
    description: "Zeigt deine kommenden Raids aller Server: deine Antwort und wo du im Setup stehst.",
    // Only one's own raids. Its buttons are the event post's own (event-signup, event-btn) with their own access.
    group: "signup",
    defaultAccess: "everyone",
    data: new SlashCommandBuilder()
        .setName(NAME)
        .setDescription("Shows your coming raids on all servers: your answer and where you stand in the setup")
        .setDescriptionLocalizations({ de: "Zeigt deine kommenden Raids aller Server: deine Antwort und wo du im Setup stehst" })
        .addStringOption((o) => o
            .setName("filter")
            .setDescription("Which raids: all, only signed up or only those you stand in the setup of")
            .setDescriptionLocalizations({ de: "Welche Raids: alle, nur angemeldete oder nur die, in denen du im Setup stehst" })
            .setRequired(false)
            .addChoices(
                { name: "All", name_localizations: { de: "Alle" }, value: "alle" },
                { name: "Signed up", name_localizations: { de: "Angemeldet" }, value: "angemeldet" },
                { name: "In the setup", name_localizations: { de: "Im Setup" }, value: "setup" },
            )),
    view,
    openMyRaids,
    async execute(interaction) {
        // a filter button of the card: the same message with the other list
        if (interaction.customId) {
            await interaction.deferUpdate();
            return showMyRaids(interaction, normalizeFilter(str(interaction.customId).split(":")[2]));
        }
        return openMyRaids(interaction, FILTER_OF_CHOICE[str(interaction.options && interaction.options.getString("filter"))]);
    },
};
