// The Discord side of absences and attendances (services/signups/availability.js):
// the panel a raid category's channel carries, the modals, the raid picker and
// the list of one's own entries. Pure builders plus the short-lived picker
// sessions; commands/signup/availability.js wires them to the interactions.
// Every builder takes the language (utils/i18n/botText.js): the panel the
// server's, everything else the reader's (services/discord/botLanguage.js).
//
// customIds (all `availability:…`, so the slash command's module answers them):
//   availability:a:<categoryId>   "Enter absence"    → modal availability:ma:<categoryId>
//   availability:p:<categoryId>   "Enter attendance" → modal availability:mp:<categoryId>
//   availability:l:<categoryId>   "My entries"       → the list with a delete select availability:del
//   availability:<token>:c | :r   picker selects (character · spec, raids) — redraw
//   availability:<token>:k        picker select of the server's raid categories (none picked = all) — redraw
//   availability:<token>:d | :w   picker selects of the filter (weekdays, raid leaders and series) — redraw
//   availability:<token>:save     save the entry (applies it, DM)
//   availability:<token>:x        cancel
// An empty categoryId (the /availability command) means every raid category.
// The picks live under the token for two hours (stores/availabilitySessionStore,
// on disk, so a restart does not end them), only for the member who started —
// a modal cannot carry them and a customId has 100 characters.
// The picker is a card (Components V2, utils/discord/card.js), and so is every
// answer that replaces it (saved, cancelled, expired) - V2 never edits back to an embed.
const crypto = require("crypto");
const { DateTime } = require("luxon");
const {
    ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle,
} = require("discord.js");
const profiles = require("../../stores/roster/raiderProfileStore");
const sessionStore = require("../../stores/events/availabilitySessionStore");
const { VERSIONS } = require("../../config/gameVersions");
const { TIMEZONE } = require("../../config/timezone");
const { tr, serviceText, specLabel, dateLocale } = require("../i18n/botText");
const { buildEmbed } = require("../discord/reply");
const { card } = require("../discord/card");
const { charactersOf } = require("../../services/signups/availabilityScope");
const { filterOf, weekdayText, seriesText } = require("../../services/signups/availabilityFilter");

const PREFIX = "availability";
// long enough to look up the raids in between; the picker survives a restart (availabilitySessionStore)
const SESSION_TTL = 2 * 60 * 60 * 1000;
const MAX_OPTIONS = 25;
const COLOR_PANEL = 0x38bdf8;

const str = (v) => String(v === undefined || v === null ? "" : v).trim();

function createSession(userId, picks, now = Date.now()) {
    let token;
    do token = crypto.randomBytes(4).toString("hex"); while (sessionStore.has(token));
    sessionStore.put(token, { ...picks, userId: String(userId), selected: null, at: now }, { ttl: SESSION_TTL, now });
    return token;
}

/** The raider's open picker (a copy: a change is kept with saveSession), null when gone, someone else's or expired. */
function getSession(token, userId, now = Date.now()) {
    const s = sessionStore.get(token);
    if (!s || s.userId !== String(userId) || now - (Number(s.at) || 0) > SESSION_TTL) return null;
    s.at = now;
    sessionStore.put(token, s);
    return s;
}

/** Keep what changed in the picker (a character, the raids picked). */
function saveSession(token, session) {
    if (sessionStore.has(token)) sessionStore.put(token, session);
}

function endSession(token) {
    sessionStore.remove(token);
}

/** `{ action, categoryId }` of a panel id, or `{ token, action }` of a picker id. */
function parseId(customId) {
    const [, a = "", b = ""] = String(customId || "").split(":");
    if (/^[a-f0-9]{8}$/.test(a)) return { token: a, action: b, categoryId: "" };
    return { token: "", action: a, categoryId: b };
}

const panelId = (action, categoryId = "") => `${PREFIX}:${action}:${categoryId}`;
const pickId = (token, action) => `${PREFIX}:${token}:${action}`;

/** The three buttons of the panel (and of /availability). Shorter than the modals' titles they open. */
function panelButtons(categoryId = "", lang = "de") {
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(panelId("a", categoryId)).setLabel(tr(lang, "Mark absent")).setEmoji("🏖️").setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId(panelId("p", categoryId)).setLabel(tr(lang, "Mark attending")).setEmoji("✅").setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(panelId("l", categoryId)).setLabel(tr(lang, "My entries")).setEmoji("📋").setStyle(ButtonStyle.Secondary),
    );
}

/**
 * A category's name as the panel writes it: without the decoration a server
 * puts in front ("╭・ TBC Montag" → "TBC Montag"); the name itself when it is
 * nothing but decoration.
 */
function plainCategoryName(name) {
    const raw = str(name);
    return raw.replace(/^[^\p{L}\p{N}]+/u, "").trim() || raw;
}

// The panel message a raid category's channel carries is the raider organizer
// now (utils/signup/organizerPanel.js); it uses the three buttons above.

function dateInput(id, label, placeholder, required = true) {
    return new ActionRowBuilder().addComponents(new TextInputBuilder()
        .setCustomId(id).setLabel(label).setPlaceholder(placeholder)
        // room for "24.10.2026.", "24. Oktober" or a whole period ("24.10. bis 31.10.")
        .setStyle(TextInputStyle.Short).setMaxLength(30).setRequired(required));
}

/** The modal asking for the period (and the absence's reason). */
function periodModal(kind, categoryId = "", lang = "de") {
    const absence = kind === "absence";
    const modal = new ModalBuilder()
        .setCustomId(panelId(absence ? "ma" : "mp", categoryId))
        .setTitle(absence ? tr(lang, "Enter absence") : tr(lang, "Enter attendance"))
        .addComponents(
            dateInput("from", tr(lang, "From (day, or the whole period)"), tr(lang, "e.g. 24.10. or 24.10.-31.10.")),
            dateInput("to", tr(lang, "To (day, empty = the same day)"), tr(lang, "e.g. 31.10."), false),
        );
    if (absence) {
        modal.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder()
            .setCustomId("reason").setLabel(tr(lang, "Reason (optional, the raid lead sees it)")).setPlaceholder(tr(lang, "e.g. holiday, work"))
            .setStyle(TextInputStyle.Short).setMaxLength(100).setRequired(false)));
    }
    return modal;
}

function versionName(versionId) {
    const v = VERSIONS.find((x) => x.id === versionId);
    return v ? v.label : versionId;
}

function specName(key, lang = "de") {
    return specLabel(lang, profiles.specInfo(key), key);
}

/** Every character · spec of the profile as select options (the profile's order), at most 25. */
function characterOptions(profile, versions = null, lang = "de") {
    const out = [];
    for (const c of (profile && profile.characters) || []) {
        if (versions && !versions.includes(c.versionId)) continue;
        for (const s of c.specs || []) {
            if (s.gear === "none") continue;
            out.push({ character: c.name, key: c.key, spec: s.key, versionId: c.versionId, label: `${c.name} · ${specName(s.key, lang)}` });
        }
    }
    return out.slice(0, MAX_OPTIONS);
}

/** The attendance's starting pick: the raider's first character of the version, its first usable spec. */
function defaultCharacter(profile, versionId, versions = null) {
    const options = characterOptions(profile, versions);
    const first = profiles.firstCharacter(profile, "", { preferVersion: versionId });
    return (first && options.find((o) => o.key === first.key)) || options[0] || null;
}

/** "Wed 24 Oct, 19:30" / "Mi. 24. Okt., 19:30" in server time — select options render no Discord timestamps. */
function raidWhen(startTime, lang = "de") {
    return DateTime.fromSeconds(Number(startTime) || 0, { zone: TIMEZONE }).setLocale(dateLocale(lang)).toFormat("ccc d LLL, HH:mm");
}

function dayText(day, lang = "de") {
    const dt = DateTime.fromISO(str(day), { zone: TIMEZONE });
    return dt.isValid ? dt.setLocale(dateLocale(lang)).toFormat("ccc d LLL yyyy") : str(day);
}

function periodLabel(from, to, lang = "de") {
    return from === to ? dayText(from, lang) : `${dayText(from, lang)} – ${dayText(to, lang)}`;
}

/** Values of the leader/series select: "l:<userId>" and "s:<seriesId>". */
function readWhoValues(values) {
    const of = (prefix) => (values || []).map(String).filter((v) => v.startsWith(prefix)).map((v) => v.slice(prefix.length)).filter(Boolean);
    return { leaderIds: of("l:"), seriesIds: of("s:") };
}

/** The card's accent: red for an absence, green for an attendance (card kinds, no colours of its own). */
const kindOf = (kind) => (kind === "absence" ? "error" : "ok");

/**
 * The select of the server's raid categories (`categories` = [{ id, name }], the
 * command finds them): those the entry counts for are picked, none picked means
 * every category of the server. Left out with fewer than two to choose from.
 */
function categoryRow(token, session, categories, lang) {
    const scope = Array.isArray(session.scope) ? session.scope : [];
    const picked = new Set(scope.flatMap((s) => (Array.isArray(s.categoryIds) ? s.categoryIds : [])).map(String));
    const all = categories || [];
    // more than Discord shows: what is picked goes first, so the next change keeps it in the scope
    const list = [...all.filter((c) => picked.has(String(c.id))), ...all.filter((c) => !picked.has(String(c.id)))].slice(0, MAX_OPTIONS);
    if (list.length < 2) return null;
    return new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
        .setCustomId(pickId(token, "k"))
        .setPlaceholder(tr(lang, "Categories: all"))
        .setMinValues(0)
        .setMaxValues(list.length)
        .addOptions(list.map((c) => ({
            label: (plainCategoryName(c.name) || String(c.id)).slice(0, 100), value: String(c.id), default: picked.has(String(c.id)),
        }))));
}

/**
 * The two selects of the filter (availabilityFilter.js): the weekdays, and the raid
 * leaders and series in one - nothing picked means all of them. `filters` are
 * filterOptions; the weekdays always show, the leaders and series as soon as there is one.
 */
function filterRows(token, filter, filters, lang) {
    if (!filters) return [];
    const { weekdays, leaderIds, seriesIds } = filter;
    const rows = [new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
        .setCustomId(pickId(token, "d"))
        .setPlaceholder(tr(lang, "Raid days: all"))
        .setMinValues(0)
        .setMaxValues(7)
        .addOptions([1, 2, 3, 4, 5, 6, 7].map((d) => ({ label: weekdayText(d, lang, "long"), value: String(d), default: weekdays.includes(d) }))))];
    const who = [
        ...(filters.series || []).map((s) => ({
            label: seriesText(s, lang).slice(0, 100),
            value: `s:${s.id}`,
            description: [s.weekdays.map((d) => weekdayText(d, lang)).join(", "), s.time].filter(Boolean).join(" ") || tr(lang, "Series"),
            default: seriesIds.includes(s.id),
        })),
        ...(filters.leaders || []).map((l) => ({ label: (l.name || l.id).slice(0, 100), value: `l:${l.id}`, description: tr(lang, "Raid leader"), default: leaderIds.includes(l.id) })),
    ];
    // more than Discord shows: what is picked goes first, so it never falls out
    const shown = who.length > MAX_OPTIONS ? [...who.filter((o) => o.default), ...who.filter((o) => !o.default)].slice(0, MAX_OPTIONS) : who;
    if (shown.length) {
        rows.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
            .setCustomId(pickId(token, "w"))
            .setPlaceholder(tr(lang, "Raid leader or series: all"))
            .setMinValues(0)
            .setMaxValues(shown.length)
            .addOptions(shown)));
    }
    return rows;
}

/**
 * The picker after the modal, a card: the period, for an attendance the character ·
 * spec select, the server's raid categories (`categories`, categoryRow), the filter's
 * selects (`filters` = filterOptions, `filterLabel` = the filter in words), the raids
 * of the period (all picked at first) and Save - six rows at most.
 */
function pickerPayload(token, session, raids, {
    profile, versions = null, notice = "", lang = "de", filters = null, filterLabel = "", categories = [],
} = {}) {
    const absence = session.kind === "absence";
    const selected = session.selected || raids.map((e) => e.id);
    const counts = { picked: selected.length, total: raids.length };
    const lines = [`**${periodLabel(session.from, session.to, lang)}**`];
    if (absence && session.comment) lines.push(tr(lang, "Reason: {reason}", { reason: session.comment }));
    if (!absence && session.character) {
        lines.push(tr(lang, "Character: **{character}** · {spec} ({version})", { character: session.character, spec: specName(session.spec, lang), version: versionName(session.versionId) }));
    }
    lines.push("");
    if (raids.length) {
        lines.push(absence
            ? tr(lang, "Pick the raids to sign off from ({picked} of {total}).", counts)
            : tr(lang, "Pick the raids to sign up for ({picked} of {total}).", counts));
    } else {
        lines.push(filterLabel ? tr(lang, "No raid in this period fits yet.") : tr(lang, "No raid in this period yet."));
    }
    if (filterLabel) {
        lines.push(absence
            ? tr(lang, "Raids created later sign you off automatically when they fit: **{filter}**.", { filter: filterLabel })
            : tr(lang, "Raids created later sign you up automatically when they fit: **{filter}**.", { filter: filterLabel }));
    } else {
        lines.push(absence
            ? tr(lang, "Raids created later in this period sign you off automatically.")
            : tr(lang, "Raids created later in this period sign you up automatically."));
    }
    if (notice) lines.push("", serviceText(lang, notice));
    const rows = [];
    if (!absence) {
        const options = characterOptions(profile, versions, lang);
        if (options.length) {
            rows.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
                .setCustomId(pickId(token, "c"))
                .setPlaceholder(tr(lang, "Character · spec"))
                .addOptions(options.map((o) => ({
                    label: o.label.slice(0, 100),
                    value: `${o.key}|${o.spec}`.slice(0, 100),
                    description: versionName(o.versionId).slice(0, 100),
                    default: o.key === session.characterKey && o.spec === session.spec,
                })))));
        }
    }
    const cats = categoryRow(token, session, categories, lang);
    if (cats) rows.push(cats);
    rows.push(...filterRows(token, filterOf(session), filters, lang));
    if (raids.length) {
        const shown = raids.slice(0, MAX_OPTIONS);
        rows.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
            .setCustomId(pickId(token, "r"))
            .setPlaceholder(tr(lang, "No raid picked – only later ones"))
            .setMinValues(0)
            .setMaxValues(shown.length)
            .addOptions(shown.map((e) => ({
                label: str(e.title || "Raid").slice(0, 100),
                value: e.id,
                description: raidWhen(e.startTime, lang),
                default: selected.includes(e.id),
            })))));
    }
    return card({
        kind: kindOf(session.kind),
        title: absence ? tr(lang, "Enter absence") : tr(lang, "Enter attendance"),
        text: lines.join("\n"),
        parts: rows,
        buttons: [
            new ButtonBuilder().setCustomId(pickId(token, "save"))
                .setLabel(absence ? tr(lang, "Save absence") : tr(lang, "Save attendance"))
                .setStyle(absence ? ButtonStyle.Danger : ButtonStyle.Success),
            new ButtonBuilder().setCustomId(pickId(token, "x")).setLabel(tr(lang, "Cancel")).setStyle(ButtonStyle.Secondary),
        ],
    });
}

/** An attendance's characters as "Name · Spec, Name · Spec" (an older entry's single one too). */
function charactersText(entry, lang = "de") {
    return charactersOf(entry).map((c) => `${c.character} · ${specName(c.spec, lang)}`).join(", ");
}

/**
 * One line of an entry in the list; `place` is where it counts ("Server: Category"),
 * built by the caller - this module stays without Discord lookups.
 */
function entryLine(entry, lang = "de", place = "") {
    const period = periodLabel(entry.from, entry.to, lang);
    const where = place ? ` · ${place}` : "";
    if (entry.kind === "absence") return `🏖️ **${tr(lang, "Away")}** · ${period}${where}${entry.comment ? ` · ${entry.comment}` : ""}`;
    return `✅ **${tr(lang, "There")}** · ${period}${where} · ${charactersText(entry, lang)}`;
}

/** "My entries": the raider's entries that are not over yet, with a select to delete one. */
function listPayload(entries, { categoryId = "", notice = "", lang = "de", placeOf = () => "" } = {}) {
    const lines = entries.length ? entries.map((e) => entryLine(e, lang, placeOf(e))) : [tr(lang, "No absence or attendance entered.")];
    if (entries.length) lines.push("", tr(lang, "Deleting an entry stops it – the signups it made stay as they are."));
    if (notice) lines.push("", serviceText(lang, notice));
    const rows = [];
    if (entries.length) {
        rows.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
            .setCustomId(`${PREFIX}:del:${categoryId}`)
            .setPlaceholder(tr(lang, "Delete an entry …"))
            .addOptions(entries.slice(0, MAX_OPTIONS).map((e) => {
                const period = periodLabel(e.from, e.to, lang);
                return {
                    label: (e.kind === "absence" ? tr(lang, "Away {period}", { period }) : tr(lang, "There {period}", { period })).slice(0, 100),
                    value: e.id,
                    description: (e.kind === "absence" ? e.comment || tr(lang, "Absence") : charactersText(e, lang)).slice(0, 100),
                };
            }))));
    }
    rows.push(panelButtons(categoryId, lang));
    return {
        content: "",
        embeds: [buildEmbed({ title: tr(lang, "My absences & attendances"), description: lines.join("\n"), color: COLOR_PANEL })],
        components: rows,
    };
}

/** The answer after saving, a card in place of the picker: the same summary the DM carries. */
function savedPayload(summary, { kind, dm, lang = "de" }) {
    const lines = [summary.description];
    if (dm === false) lines.push("", tr(lang, "⚠️ I could not send you a DM – are your DMs closed for this server?"));
    return card({ kind: kindOf(kind), title: summary.title, text: lines.join("\n") });
}

module.exports = {
    PREFIX, SESSION_TTL, createSession, getSession, saveSession, endSession, parseId, panelId, pickId,
    panelButtons, plainCategoryName, periodModal, characterOptions, defaultCharacter, pickerPayload, listPayload, savedPayload,
    entryLine, periodLabel, raidWhen, readWhoValues,
};
