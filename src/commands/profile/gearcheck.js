// /gearcheck — the gear check of one's own character, only for the raider (ephemeral, in the raider's own language):
// what could be better on the gear (the enchant table) and what to take to the next raid (services/characters/raidPrep.js,
// the same answer as GET /api/profile/gearcheck). One card ("D1"): what is missing or weak on top, the rest in one
// sentence, below it the list to take along, at the foot where it comes from.
//
// Only the raider's OWN characters: the option offers the profile's characters, and the check looks the key up there —
// it is no way to look up anybody's gear. Without an option the character and spec of the next raid the raider is
// signed up for, else the first character of the main version with its first spec (there is no "main").
//
// The components carry what they act on in their customId (bot.js routes on the part before ":"):
//   gearcheck:pick               select, value "<characterKey>|<spec>"
//   gearcheck:spec:<key>         select of the character's specs
//   gearcheck:retry:<key>|<spec> the check again (the armory did not answer)
//   gearcheck:prep:<key>|<spec>  the raid preparation alone, without the armory
//   gearcheck:gear:<key>|<spec>  back to the whole check
// Profile keys hold neither ":" nor "|" ("forever~ilyana sturmwind").
const { ButtonBuilder, ButtonStyle, ActionRowBuilder, StringSelectMenuBuilder, SlashCommandBuilder, MessageFlags } = require("discord.js");
const profiles = require("../../stores/roster/raiderProfileStore");
const { gearCheck, specsOfCharacter: specsOf } = require("../../services/characters/raidPrep");
const { versionShort } = require("../../services/versions/versionTag");
const { rulesFor } = require("../../config/gameVersions");
const { publicBaseUrl } = require("../../utils/publicUrl");
const { langOfInteraction } = require("../../services/discord/botLanguage");
const { tr, normalizeLang } = require("../../utils/i18n/botText");
const { card } = require("../../utils/discord/card");
const { respondChoices } = require("../../utils/discord/botLookup");
const { str } = require("../../utils/text");

const NAME = "gearcheck";
const MAX_ID = 100;
const MAX_OPTIONS = 25;

// English, translated with tr(lang, TABLE[key]).
const SLOT_LABELS = {
    HEAD: "Head", NECK: "Neck", SHOULDER: "Shoulders", BACK: "Back", CHEST: "Chest", WRIST: "Wrists", HANDS: "Hands",
    WAIST: "Waist", LEGS: "Legs", FEET: "Feet", FINGER_1: "Ring 1", FINGER_2: "Ring 2", TRINKET_1: "Trinket 1",
    TRINKET_2: "Trinket 2", MAIN_HAND: "Main hand", OFF_HAND: "Off hand", RANGED: "Ranged weapon",
};
const KIND_LABELS = { flask: "Flask", food: "Food", elixirs: "Elixirs", weapon: "Weapon", potions: "Potions", other: "Other" };

const isEn = (lang) => normalizeLang(lang) === "en";
const itemName = (item, lang) => (isEn(lang) ? item.en || item.de : item.de || item.en);
const both = (pair, lang) => (pair ? (isEn(lang) ? pair.en || pair.de : pair.de || pair.en) : "");
const slotLabel = (slot, lang) => (SLOT_LABELS[slot] ? tr(lang, SLOT_LABELS[slot]) : str(slot));
const seconds = (ms) => Math.floor((Number(ms) || Date.now()) / 1000);

/** "a · oder b · oder c" — the alternatives of one line. */
function alternatives(names, lang) {
    return names.filter(Boolean).join(` · ${tr(lang, "or")} `);
}

/** "Kampf-Schurke" / "Combat Rogue" of a result's character and spec. */
function specName(result, lang) {
    const spec = (result.character.specs || []).find((s) => s.key === result.spec);
    const rules = rulesFor(result.versionId);
    const cls = rules && rules.classes.find((c) => c.id === result.character.className);
    const specText = spec ? (isEn(lang) ? spec.labelEn : spec.label) : result.spec;
    const classText = cls ? (isEn(lang) ? cls.labelEn || cls.label : cls.label) : result.character.className;
    return tr(lang, "{spec} {class}", { spec: specText, class: classText });
}

/** The lines of what is missing or weak, and the one sentence about the rest. */
function enchantLines(enchants, lang) {
    if (!enchants) return [];
    const todo = enchants.items.filter((i) => i.status === "missing" || i.status === "weak");
    if (!todo.length) return [tr(lang, "All enchants fit. Nothing to do.")];
    const lines = todo.map((i) => {
        const better = i.better.map((b) => (isEn(lang) ? b.labelEn || b.label : b.label || b.labelEn)).join(` ${tr(lang, "or")} `);
        const what = i.status === "missing"
            ? [tr(lang, "no enchant"), better ? tr(lang, "Better: {list}", { list: better }) : ""].filter(Boolean).join(" · ")
            : tr(lang, "Better: {list}", { list: better || "?" });
        return `**${slotLabel(i.slot, lang)}**: ${what}`;
    });
    if (todo.length < enchants.items.length) lines.push(tr(lang, "All other slots fit."));
    return lines;
}

/** At most this many alternatives after the first choice in one line of the card; the rest only as "+n weitere". */
const MAX_ALTERNATIVES = 3;

/** The spec's list in reading order: "**Flask**: a · oder b · +2 weitere". */
function groupLines(prep, lang) {
    return prep.groups.map((g) => {
        const shown = [...g.best, ...g.ok.slice(0, MAX_ALTERNATIVES)].map((i) => itemName(i, lang));
        const more = g.ok.length - MAX_ALTERNATIVES;
        const rest = more > 0 ? ` · ${tr(lang, "+{n} more", { n: more })}` : "";
        return `**${tr(lang, KIND_LABELS[g.kind])}**: ${alternatives(shown, lang)}${rest}`;
    });
}

/** What the raid wants on top: "**Für Onyxia:** a · b", and its note small below. */
function raidLines(prep, lang) {
    const raid = prep && prep.raid;
    if (!raid || !raid.items.length) return [];
    const lines = [`**${tr(lang, "For {raid}:", { raid: both(raid.name, lang) })}** ${raid.items.map((i) => itemName(i, lang)).join(" · ")}`];
    if (raid.note) lines.push(`-# ${both(raid.note, lang)}`);
    return lines;
}

/** The "take along" part: the spec's list and the raid's, or what stands in for them. */
function prepLines(result, lang) {
    const prep = result.prep;
    if (!prep) return [];
    const raidName = prep.raid ? both(prep.raid.name, lang) : "";
    const out = [];
    if (!prep.hasSpecList) {
        out.push(tr(lang, "There is no list for {spec} yet.", { spec: specName(result, lang) }));
        if (raidName && prep.raid.items.length) out.push(tr(lang, "For {raid} you still need:", { raid: raidName }));
        return [...out, ...raidLines(prep, lang).map((l) => l.replace(/^\*\*[^*]+\*\* /, ""))];
    }
    if (!result.nextRaid) {
        out.push(tr(lang, "You are not signed up for any raid. This is what you need as {spec} in general:", { spec: specName(result, lang) }));
    } else {
        out.push(`**${tr(lang, "Take along")}**`);
    }
    return [...out, ...groupLines(prep, lang), ...raidLines(prep, lang)];
}

const ref = (result, spec = result.spec) => `${result.character.key}|${spec}`.slice(0, MAX_ID - NAME.length - 7);

function profileButton(lang) {
    return new ButtonBuilder().setLabel(tr(lang, "Open in profile")).setStyle(ButtonStyle.Link).setURL(`${publicBaseUrl()}/profile`);
}

function actionButton(kind, label, result, style = ButtonStyle.Secondary) {
    return new ButtonBuilder().setCustomId(`${NAME}:${kind}:${ref(result)}`).setLabel(label).setStyle(style);
}

/**
 * The select of character and spec: every spec of the shown character, the other characters with their profile specs
 * (else their first), at most 25.
 */
function pickRow(result, profile, lang) {
    const options = [];
    const add = (character, specKey, label) => {
        if (options.length >= MAX_OPTIONS || !specKey) return;
        const value = `${character.key}|${specKey}`;
        if (value.length > MAX_ID || options.some((o) => o.value === value)) return;
        options.push({ label: label.slice(0, 100), value, default: character.key === result.character.key && specKey === result.spec });
    };
    const labelOf = (character, spec) => `${character.name} · ${(isEn(lang) ? spec.labelEn : spec.label) || spec.key} (${versionShort(profiles.characterVersion(character.versionId))})`;
    for (const s of result.character.specs || []) add(result.character, s.key, labelOf(result.character, s));
    for (const c of (profile && profile.characters) || []) {
        if (c.key === result.character.key) continue;
        const classSpecs = specsOf(c);
        const own = (c.specs || []).map((s) => classSpecs.find((k) => k.key === s.key)).filter(Boolean);
        for (const s of own.length ? own : classSpecs.slice(0, 1)) add(c, s.key, labelOf(c, s));
    }
    if (options.length < 2) return null;
    return new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
        .setCustomId(`${NAME}:pick`)
        .setPlaceholder(tr(lang, "Character and spec"))
        .addOptions(options));
}

function specRow(result, lang) {
    const options = (result.character.specs || []).slice(0, MAX_OPTIONS)
        .map((s) => ({ label: str((isEn(lang) ? s.labelEn : s.label) || s.key).slice(0, 100), value: s.key }));
    if (!options.length) return null;
    return new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
        .setCustomId(`${NAME}:spec:${result.character.key}`.slice(0, MAX_ID))
        .setPlaceholder(tr(lang, "Which specialization do you play?"))
        .addOptions(options));
}

/** The card for an armory that does not know the name or does not answer, null otherwise. */
function armoryTrouble(result, sheet, lang) {
    if (sheet && sheet.state === "not_found") {
        return card({
            kind: "warn", kicker: tr(lang, "Gear check"),
            title: tr(lang, "{name} not found", { name: result.character.name }),
            text: tr(lang, "The armory does not know this character. Check the spelling in your profile, first and last name."),
            buttons: [actionButton("prep", tr(lang, "Raid preparation"), result, ButtonStyle.Primary), profileButton(lang)],
            note: tr(lang, "Raid preparation works anyway, it needs no armory."),
        });
    }
    if (sheet && sheet.state === "unavailable") {
        return card({
            kind: "warn", kicker: tr(lang, "Gear check"),
            title: tr(lang, "The armory is not answering right now"),
            text: tr(lang, "Try again in a few minutes."),
            buttons: [actionButton("retry", tr(lang, "Check again"), result, ButtonStyle.Primary), actionButton("prep", tr(lang, "Raid preparation"), result)],
        });
    }
    return null;
}

/**
 * The card of a check (`gearCheck`'s result), in the reader's language.
 * @param {object} result  services/characters/raidPrep.js gearCheck
 * @param {string} lang
 * @param {{ profile?: object, prepOnly?: boolean }} [opts]  `prepOnly`: the raid preparation alone (no armory asked)
 */
function view(result, lang, { profile = null, prepOnly = false } = {}) {
    if (result.error) {
        const text = result.error === "no_character" ? tr(lang, "You have no character in your profile yet.") : tr(lang, "This character is not in your profile.");
        return card({ kind: "info", kicker: tr(lang, "Gear check"), text, buttons: [profileButton(lang)] });
    }
    const pick = pickRow(result, profile, lang);
    const title = `${result.character.name}${result.spec ? ` · ${specName(result, lang)}` : ""}`;
    if (!result.supported) {
        return card({ kind: "info", kicker: tr(lang, "Gear check"), title, text: tr(lang, "No data for this version."), parts: [pick], buttons: [profileButton(lang)] });
    }
    if (!result.spec) {
        return card({ kind: "info", kicker: tr(lang, "Gear check"), title: tr(lang, "Which specialization do you play?"), text: result.character.name, parts: [specRow(result, lang)], buttons: [profileButton(lang)] });
    }
    const sheet = prepOnly ? null : result.sheet;
    const trouble = armoryTrouble(result, sheet, lang);
    if (trouble) return trouble;
    const guides = tr(lang, "Guides: {guides}", { guides: result.source.guides });
    const found = !!sheet && sheet.state === "found";
    const noRaid = !result.nextRaid;
    const top = found ? enchantLines(result.enchants, lang) : [];
    if (sheet && sheet.state === "not_configured") top.push(tr(lang, "The armory is not set up here."));
    const below = prepLines(result, lang);
    if (noRaid && result.prep && result.prep.hasSpecList) below.push(`-# ${tr(lang, "Protection potions for a raid come along as soon as you are signed up.")}`);
    const parts = [top.join("\n"), top.length && below.length ? "---" : "", below.join("\n"), pick].filter(Boolean);
    const level = found && sheet.summary && sheet.summary.itemLevel;
    const buttons = [];
    if (!found) buttons.push(actionButton("gear", tr(lang, "Gear"), result));
    buttons.push(profileButton(lang));
    return card({
        kind: "info",
        kicker: found ? tr(lang, "Gear check") : tr(lang, "Raid preparation"),
        title,
        facts: level ? [[tr(lang, "Avg. item level"), String(level)]] : [],
        parts,
        buttons,
        note: found ? `${tr(lang, "Armory, today {time}", { time: `<t:${seconds(result.source.checkedAt)}:t>` })} · ${guides}` : guides,
    });
}

/** customId → what the click asks for: `{ characterKey, spec, prepOnly }`. */
function askedBy(interaction) {
    const parts = str(interaction.customId).split(":");
    const value = Array.isArray(interaction.values) && interaction.values.length ? str(interaction.values[0]) : "";
    const [key = "", spec = ""] = (parts[1] === "pick" ? value : parts[1] === "spec" ? `${parts[2] || ""}|${value}` : parts.slice(2).join(":")).split("|");
    return { characterKey: key, spec, prepOnly: parts[1] === "prep" };
}

async function answer(userId, lang, { characterKey = "", spec = "", prepOnly = false, guildId = "" } = {}) {
    const result = await gearCheck(userId, { characterKey, spec, guildId, armory: !prepOnly });
    return view(result, lang, { profile: profiles.getProfile(userId), prepOnly });
}

module.exports = {
    name: NAME,
    description: "Zeigt, was an deiner Ausrüstung besser geht und was du zum nächsten Raid mitnimmst.",
    // Everyone's own characters — the components ("gearcheck:pick") share this name and therefore this access.
    group: "signup",
    defaultAccess: "everyone",
    data: new SlashCommandBuilder()
        .setName(NAME)
        .setDescription("Shows what could be better on your gear and what to take to the next raid")
        .setDescriptionLocalizations({ de: "Zeigt, was an deiner Ausrüstung besser geht und was du zum nächsten Raid mitnimmst" })
        .addStringOption((o) => o.setName("character").setNameLocalizations({ de: "charakter" })
            .setDescription("One of your characters (default: the one of your next raid)")
            .setDescriptionLocalizations({ de: "Einer deiner Charaktere (sonst der deines nächsten Raids)" })
            .setAutocomplete(true))
        .addStringOption((o) => o.setName("spec").setNameLocalizations({ de: "spec" })
            .setDescription("The spec to check for")
            .setDescriptionLocalizations({ de: "Die Spezialisierung, für die geprüft wird" })
            .setAutocomplete(true)),
    view,
    async execute(interaction) {
        const userId = interaction.user.id;
        const lang = langOfInteraction(interaction);
        const guildId = str(interaction.guildId || (interaction.guild && interaction.guild.id));
        if (interaction.customId) {
            await interaction.deferUpdate();
            return interaction.editReply(await answer(userId, lang, { ...askedBy(interaction), guildId }));
        }
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const characterKey = str(interaction.options.getString("character"));
        const spec = str(interaction.options.getString("spec"));
        return interaction.editReply(await answer(userId, lang, { characterKey, spec, guildId }));
    },
    async autocomplete(interaction) {
        const profile = profiles.getProfile(interaction.user.id);
        const focused = interaction.options.getFocused(true) || {};
        const lang = langOfInteraction(interaction);
        if (focused.name === "spec") {
            const key = str(interaction.options.getString("character"));
            const chars = profile.characters || [];
            const character = chars.find((c) => c.key === key) || chars[0];
            return respondChoices(interaction, character ? specsOf(character).map((s) => ({ name: (isEn(lang) ? s.labelEn : s.label) || s.key, value: s.key })) : []);
        }
        return respondChoices(interaction, (profile.characters || []).map((c) => ({
            name: `${c.name} (${versionShort(profiles.characterVersion(c.versionId))})`,
            value: c.key,
        })));
    },
};
