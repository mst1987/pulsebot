// One designed card for every message of the bot (direction C of the "Bot-Nachrichten" canvas, Oct 2026): a Components V2
// container with an accent bar by kind, a small line above the heading (the raid, the area), the heading, the text, a line of
// facts ("**Gruppe** 3 · **Rolle** Heiler"), an optional picture on the right, the buttons INSIDE the card and a small grey note
// at its foot. One card replaces the old "text plus embed" pair, which Discord showed as two blocks.
//
//   card({ kind, color, kicker, title, text, facts, fields, parts, thumbnail, image, buttons, note, mentions, allowedMentions, ephemeral })
//
// - parts: a body of its own between the facts and the buttons, in order — a string is a text display, "---" a thin
//   divider, an action row (builder or JSON, a select menu say) stays a row. For cards that interleave headings and
//   controls (the guild bank's request form: a heading and a select per group). `{ section, button }` is a text with one
//   button on its right (a section accessory; without a button just the text) — /meineraids, one per raid.
// - kind: "info" (accent), "ok", "warn", "error", "raid" (pass the event's `color`); `color` overrides any kind.
// - mentions: "<@1> <@2>" — the card's first line. A mention pings from a container as from a text message (tried on the
//   dev server); without `mentions` nothing in the card pings (`allowedMentions: { parse: [] }`) unless the caller says so.
// - buttons: ButtonBuilders (five to a row) and/or ready action rows (ActionRowBuilder or its JSON, select menus too).
// - image: a link to a big picture across the card's width (a media gallery), under the body and above the buttons —
//   what an embed's `image` was (the role messages, services/discord/roles/roleMessages.js). https only; anything else is left out.
// - fields: an embed's fields — the inline ones become the facts line, the others a bold name over their value.
//
// The payload carries `content: ""` and `embeds: []`, so the same card sends a new message and turns an old text or embed
// message into the card on edit (both tried on the dev server). Text is cut to Discord's limit of 4000 characters per message.
const {
    ActionRowBuilder, ButtonBuilder, ContainerBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder, MessageFlags, SectionBuilder, SeparatorBuilder, SeparatorSpacingSize,
    TextDisplayBuilder, ThumbnailBuilder,
} = require("discord.js");
const { embedAccentColor } = require("../../config/variables");

const KIND_COLORS = Object.freeze({ info: embedAccentColor, ok: 0x57a55a, warn: 0xe0a33a, error: 0xe5534b, raid: embedAccentColor });
/** Discord: at most 4000 characters of text in all text displays of one message, five buttons to a row. */
const CARD_TEXT_LIMIT = 4000;
const ROW_SIZE = 5;

const str = (v) => (v === null || v === undefined ? "" : String(v));

/** `text` cut to `max` characters, ending in "…" when it had to be cut. */
function cut(text, max) {
    const s = str(text);
    if (s.length <= max) return s;
    return max <= 0 ? "" : `${s.slice(0, max - 1).trimEnd()}…`;
}

/** Facts as one line: `[{ name, value }]` or `[[name, value]]` → "**Gruppe** 3 · **Rolle** Heiler". */
function factsLine(facts) {
    return (Array.isArray(facts) ? facts : [])
        .map((f) => (Array.isArray(f) ? { name: f[0], value: f[1] } : f || {}))
        .filter((f) => str(f.value).trim())
        .map((f) => (str(f.name).trim() ? `**${str(f.name).trim()}** ${str(f.value).trim()}` : str(f.value).trim()))
        .join(" · ");
}

/** The buttons as action rows: ButtonBuilders five to a row, ready rows (builder or JSON) as they are. */
function buttonRows(buttons) {
    const rows = [];
    let loose = [];
    const flush = () => { if (loose.length) { rows.push(new ActionRowBuilder().addComponents(loose)); loose = []; } };
    for (const b of Array.isArray(buttons) ? buttons : []) {
        if (!b) continue;
        const json = typeof b.toJSON === "function" ? b.toJSON() : b;
        if (json && json.type === 1) { flush(); rows.push(b instanceof ActionRowBuilder ? b : new ActionRowBuilder(json)); continue; }
        loose.push(b instanceof ButtonBuilder ? b : new ButtonBuilder(json));
        if (loose.length === ROW_SIZE) flush();
    }
    flush();
    return rows;
}

/** A big https picture across the card (a media gallery); anything else is left out. */
function addImage(c, image) {
    const big = str(image).trim();
    if (/^https:\/\/\S+$/i.test(big)) c.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(big)));
}

/** A text with one button on its right (a section accessory): a list of items each with its own action. */
function addSection(c, t, button) {
    const json = button && typeof button.toJSON === "function" ? button.toJSON() : button;
    if (json) {
        c.addSectionComponents(new SectionBuilder()
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(t.trim() ? t : "\u200b"))
            .setButtonAccessory(button instanceof ButtonBuilder ? button : new ButtonBuilder(json)));
    } else if (t.trim()) c.addTextDisplayComponents(new TextDisplayBuilder().setContent(t));
}

/** The card's own body (`parts`, see the head comment), in order. */
function addParts(c, parts, { add, take }) {
    for (const part of Array.isArray(parts) ? parts : []) {
        if (!part) continue;
        if (part === "---") c.addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small));
        else if (typeof part === "string") add(part);
        else if (part.section !== undefined) addSection(c, take(part.section), part.button);
        else c.addActionRowComponents(buttonRows([part]));
    }
}

/**
 * The card as a message payload (see the head comment).
 * @returns {{ flags: number, components: object[], content: "", embeds: [], allowedMentions: object }}
 */
function card({
    kind = "info", color, kicker, title, text, facts, fields, parts, thumbnail, image, buttons, note, mentions, allowedMentions, ephemeral = false,
} = {}) {
    let budget = CARD_TEXT_LIMIT;
    const take = (s) => { const out = cut(s, budget); budget -= out.length; return out; };
    const accent = Number.isInteger(color) ? color : (KIND_COLORS[kind] !== undefined ? KIND_COLORS[kind] : KIND_COLORS.info);
    const c = new ContainerBuilder().setAccentColor(accent);
    const add = (content) => { const t = take(content); if (t.trim()) c.addTextDisplayComponents(new TextDisplayBuilder().setContent(t)); };

    if (str(mentions).trim()) add(str(mentions).trim());

    const list = Array.isArray(fields) ? fields.filter((f) => f && (str(f.name).trim() || str(f.value).trim())) : [];
    const inline = list.filter((f) => f.inline);
    const blocks = list.filter((f) => !f.inline);

    const head = [
        str(kicker).trim() ? `-# ${str(kicker).trim()}` : "",
        str(title).trim() ? `## ${str(title).trim()}` : "",
        str(Array.isArray(text) ? text.join("\n") : text).trim(),
    ].filter(Boolean).join("\n");
    const pic = str(thumbnail).trim();
    if (head && pic) {
        const t = take(head);
        c.addSectionComponents(new SectionBuilder()
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(t || "​"))
            .setThumbnailAccessory(new ThumbnailBuilder().setURL(pic)));
    } else if (head) add(head);

    const line = factsLine([...(Array.isArray(facts) ? facts : []), ...inline]);
    if (line) add(line);
    for (const f of blocks) add(`**${str(f.name).trim()}**\n${str(f.value).trim()}`);
    addParts(c, parts, { add, take });

    addImage(c, image);

    const rows = buttonRows(buttons);
    const foot = str(note).trim();
    if (rows.length || foot) c.addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small));
    if (rows.length) c.addActionRowComponents(rows);
    if (foot) add(`-# ${foot}`);

    return {
        flags: MessageFlags.IsComponentsV2 | (ephemeral ? MessageFlags.Ephemeral : 0),
        components: [c.toJSON()],
        content: "",
        embeds: [],
        allowedMentions: allowedMentions || (str(mentions).trim() ? { parse: ["users", "roles"] } : { parse: [] }),
    };
}

/** Discord: at most 40 components in one Components V2 message, nested ones counted (tried on the dev server). */
const MAX_COMPONENTS = 40;
/** A stacked card: the shared text above keeps at least this much when blocks crowd it out, the note at most this much. */
const STACK_TOP_MIN = 200;
const STACK_NOTE_MAX = 300;

/** How many components a V2 component tree holds: every container, section, accessory, text, row and button counts once. */
function countComponents(list) {
    let n = 0;
    for (const c of Array.isArray(list) ? list : []) {
        if (!c) continue;
        n += 1;
        if (Array.isArray(c.components)) n += countComponents(c.components);
        if (c.accessory) n += countComponents([c.accessory]);
    }
    return n;
}

/** The text of one block of a stacked card, uncut: kicker, head, text and facts. */
function blockBody(block) {
    const b = block || {};
    return [
        str(b.kicker).trim() ? `-# ${str(b.kicker).trim()}` : "",
        str(b.title).trim() ? `## ${str(b.title).trim()}` : "",
        str(Array.isArray(b.text) ? b.text.join("\n") : b.text).trim(),
        factsLine(b.facts),
    ].filter(Boolean).join("\n");
}

/** One block of a stacked card: its own container with its accent bar, head, text and facts in ONE text display (`text`, already cut). */
function blockContainer(block, text, withPicture) {
    const b = block || {};
    const c = new ContainerBuilder().setAccentColor(Number.isInteger(b.color) ? b.color : KIND_COLORS.raid);
    const body = text || "​";
    const pic = withPicture ? str(b.thumbnail).trim() : "";
    if (pic) {
        c.addSectionComponents(new SectionBuilder()
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(body))
            .setThumbnailAccessory(new ThumbnailBuilder().setURL(pic)));
    } else c.addTextDisplayComponents(new TextDisplayBuilder().setContent(body));
    return c;
}

/**
 * Several cards in ONE message, one container per block (each with its own accent colour), for things that come in parts —
 * the softres card of a raid group, one block per raid. What all blocks share stays outside them, once: `text` and `facts`
 * above, the `buttons` (five to a row) and the grey `note` below.
 *
 *   cardStack({ text, facts, blocks: [{ color, kicker, title, text, facts, thumbnail }], buttons, note, allowedMentions, ephemeral })
 *
 * Past Discord's 40 components the pictures go, all of them (never some blocks with and some without).
 *
 * The 4000 characters go to the blocks first: the shared text above is cut before any block (it keeps at least
 * STACK_TOP_MIN), and blocks that still do not fit share what is left fairly — so a long orga message never cuts a
 * block's title link.
 */
function cardStack({ text, facts, blocks, buttons, note, allowedMentions, ephemeral = false } = {}) {
    const list = Array.isArray(blocks) ? blocks : [];
    const foot = str(note).trim() ? cut(`-# ${str(note).trim()}`, STACK_NOTE_MAX) : "";
    const bodies = list.map(blockBody);
    const topRaw = [str(Array.isArray(text) ? text.join("\n") : text).trim(), factsLine(facts)].filter(Boolean).join("\n");
    const need = bodies.reduce((n, s) => n + s.length, 0) + foot.length;
    const top = cut(topRaw, Math.max(CARD_TEXT_LIMIT - need, Math.min(topRaw.length, STACK_TOP_MIN)));
    let left = CARD_TEXT_LIMIT - top.length - foot.length;
    const cutBodies = bodies.map((s, i) => {
        const out = cut(s, Math.min(s.length, Math.floor(left / (bodies.length - i))));
        left -= out.length;
        return out;
    });
    const build = (withPictures) => {
        const out = [];
        if (top.trim()) out.push(new TextDisplayBuilder().setContent(top));
        list.forEach((b, i) => out.push(blockContainer(b, cutBodies[i], withPictures)));
        out.push(...buttonRows(buttons));
        if (foot.trim()) out.push(new TextDisplayBuilder().setContent(foot));
        return out.map((c) => c.toJSON());
    };
    let components = build(true);
    if (countComponents(components) > MAX_COMPONENTS) components = build(false);
    return {
        flags: MessageFlags.IsComponentsV2 | (ephemeral ? MessageFlags.Ephemeral : 0),
        components,
        content: "",
        embeds: [],
        allowedMentions: allowedMentions || { parse: [] },
    };
}

/**
 * An embed spec (reply.js' buildEmbed input: title, description, fields, color, footer, author) as a card — what the reply
 * helpers send now. `footer` (a text or `{ text }`) becomes the note, `author` the line above the heading.
 */
function cardFromEmbed(embed = {}, opts = {}) {
    const e = embed || {};
    const footer = e.footer && typeof e.footer === "object" ? e.footer.text : e.footer;
    return card({
        kind: opts.kind || "info",
        color: Number.isInteger(e.color) ? e.color : undefined,
        kicker: e.author,
        title: e.title,
        text: e.description,
        fields: e.fields,
        note: footer,
        ...opts,
    });
}

/**
 * `payload` as an ephemeral reply, KEEPING its own flags. Never `{ ...payload, flags: MessageFlags.Ephemeral }`: that drops a
 * card's Components V2 flag, and Discord refuses a container without it.
 */
const asEphemeral = (payload) => ({ ...(payload || {}), flags: (Number(payload && payload.flags) || 0) | MessageFlags.Ephemeral });

module.exports = {
    card, cardStack, countComponents, cardFromEmbed, asEphemeral, factsLine, KIND_COLORS, CARD_TEXT_LIMIT, MAX_COMPONENTS,
};
