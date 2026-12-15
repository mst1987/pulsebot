// The bot's own signup message for an EventHelper event, in the event's channel —
// the counterpart of Raid-Helper's widget (#254, rebuilt in #287).
//
// One embed laid out like Raid-Helper's (#303): title and description, a head
// of icon + value only in three columns whose rows sit directly under each
// other (leader · count · deadline, then date · time · countdown, the voice
// channel under the date — #305; no end time: a duration nobody set would show
// the default), the role totals as columns (Tanks · Ranged · Melee, Healers
// directly below the tanks) with flat role icons, then the roster — a "Tanks" block first, one
// block per class after it (class icon, underlined name and count; each line
// spec icon · signup number · name; three inline columns with an empty line
// between the rows), one line each for Late / Tentative / Reserve (status bench) / Absence —
// the approved setup and the links. The air between the parts comes from
// fields named with a zero-width space and one empty full-width field, all within 25 fields.
//
// Every character of a signup is listed where its own status puts it: a raider
// signed up with a healer and a tank shows up in both blocks, under the same
// number, and a first character on "Late" sits in the Late line while the
// second stays in its class block. The head's count and the role totals are
// per person (a raider takes one seat — the setup places one character, too).
//
// Icons are the bot's application emojis (appEmojis.js): WoW icons for specs
// and classes, flat grey line icons (`eh_ui_*`) for the head, the roles, the
// statuses and the buttons. Without them the icons are left out and the head
// lines carry their label ("Date: …") instead — no colourful unicode
// stand-ins.
//
// The message is one and the same for everybody in the channel, so it speaks
// the server language (Einstellungen, services/discord/botLanguage.js
// `serverLang`, German by default): class/spec labels, statuses, buttons and
// the select through utils/i18n/botText.js; every date stays a Discord
// timestamp, so each reader sees their own time zone. The language is part of
// the stored hash — after a change of the server language the sweep (and
// languageChange.js at once) redraws every recent message.
//
// Below it one row with the public select `event-pick:<eventId>` — "My
// characters …" plus the classes of the event's game version (a public select
// is the same for everybody, so it cannot list anyone's own characters; the
// pick opens them ephemerally, commands/signup/eventPick.js) — and one row of
// buttons `event-btn:<eventId>:<action>` Late · Tentative · Reserve · Absence
// (commands/signup/eventButton.js). After the deadline only Late · Absence, a
// closed signup only Absence, nothing once the raid started or for a cancelled
// event. A category with raider roles adds the orga's "Ping missing"
// (`event-missing:<eventId>`, missingPingBot.js) to that row, before and after
// the deadline. Messages posted earlier carry the buttons Anmelden / Klasse wählen
// (#302), the select `event-join:<eventId>` (#287) or the button
// `event-signup:<eventId>` (#254); their handlers keep working until the
// message is redrawn.
//
// Posted when the event is created (eventCreate.js) and edited whenever its
// roster changes (signupStore.onSignupsChanged → startEventMessageSync: the
// first change redraws at once, further ones within the quiet window collapse
// into one redraw after it, and redraws of one event never overlap). Where the
// message sits is remembered on the event with the hash of what it shows
// (eventStore.setEventMessage); the sweep redraws every recent message whose
// payload no longer matches that hash — a phase that passed, or a redraw lost
// to a restart.
//
// The coloured bar and the picture come from embedLook.js (#307): the event's
// own colour and image, else the leading instance's colour and boss icon from
// the rule set — so a glance into the channel says which raid it is without
// anybody configuring anything. A cancelled event keeps the red bar and drops
// the picture.
//
// Nothing personal goes in beyond the character names the raiders signed up
// with — the names the channel would see in Raid-Helper, too.
const crypto = require("crypto");
const linkCheck = require("../discord/linkCheck");
// Colour and picture of the embed (#307): the event's own, else the rule set of
// its instances, else the accent — and never a picture Discord cannot load.
const { embedColor, embedImageFields, messageLookOf } = require("./embedLook");
const { getEvent, setEventMessage, listEvents } = require("../../stores/events/eventStore");
const { listSignups, onSignupsChanged } = require("../../stores/events/signupStore");
const discord = require("../discord/discord");
// The counting rule lives in the signup service, so the page and the message agree.
const { rosterCounts, allowedStatuses, signupWindow } = require("../signups/signupService");
const { buildClasses } = require("../../config/gameVersions/classes");
const { rulesForEvent, versionOfEvent } = require("../versions/mainVersion");
const {
    appEmojiMap, loadAppEmojis, emojiText, emojiOption,
    specEmojiName, classEmojiName, roleUiEmojiName, statusEmojiName, uiEmojiName, tileEmojiName, roleEmojiName, emojiStyleOf,
} = require("../discord/appEmojis");
const { migrateSignup, maxCharactersFor } = require("../signups/signupCharacters");
// The calendar link under the message (#308) — the route that serves it is
// public, like the report pages.
const { icsUrlFor } = require("./icsFeed");
const { clip } = require("../../utils/text");
const { getConfig, resolveEventSheetLink } = require("../../stores/settings/configStore");
const { getEventSheet } = require("../../stores/events/eventSheetStore");
const { getEventSoftres } = require("../../stores/events/eventSoftresStore");
const { signedUpText } = require("../../utils/signup/capacity");
const { tr, specLabel, classLabel, normalizeLang } = require("../../utils/i18n/botText");
const { eventLang } = require("../discord/botLanguage");
const { hasExpected } = require("../roster/expectedRaiders");
const { eventVersionTag } = require("../versions/versionTag");
const { isRaidSibling, signupEventIdOf } = require("../../utils/raidGroup");
const { groupSummary } = require("./raidGroup");
const { nameOrMention, nameFromSignups } = require("../../utils/discord/mentionName");
const { LINK_CAPS, eventHasLastNames, hoverNames, fitLinks, resolveHoverNames } = require("../discord/hoverNames");

/**
 * The head's "Signed up" line (#520): the single Discord accounts, number in
 * bold — "**28** signed up" — and no "/size": nobody reads "25/25 (+3)" as
 * "full" when the setup picks the 25 anyway.
 */
function signedUpValue(accounts, lang) {
    return signedUpText(accounts, lang).replace(/^(\d+)/, "**$1**");
}

// The single words of the message as de/en pairs (a word like "Absence" reads
// "Abgemeldet" in a line and "Absagen" on a button — one catalog entry could not say both).
const WORDS = {
    late: { de: "Spät", en: "Late" },
    tentative: { de: "Vielleicht", en: "Tentative" },
    bench: { de: "Ersatz", en: "Reserve" },
    absence: { de: "Abgemeldet", en: "Absence" },
    absenceButton: { de: "Absagen", en: "Absence" },
    quickButton: { de: "Anmelden", en: "Sign up" },
    tank: { de: "Tanks", en: "Tanks" },
    healer: { de: "Heiler", en: "Healers" },
    ranged: { de: "Fernkampf", en: "Ranged" },
    melee: { de: "Nahkampf", en: "Melee" },
    noSpec: { de: "Ohne Spec", en: "No spec" },
    leader: { de: "Raidleitung", en: "Leader" },
    date: { de: "Datum", en: "Date" },
    voice: { de: "Sprachkanal", en: "Voice channel" },
    time: { de: "Uhrzeit", en: "Time" },
    deadline: { de: "Anmeldeschluss", en: "Deadline" },
    start: { de: "Start", en: "Start" },
    event: { de: "Event", en: "Event" },
    calendar: { de: "Kalender", en: "Calendar" },
};

/** One word of WORDS in the language. */
const word = (lang, key) => WORDS[key][normalizeLang(lang)];

// The old button id — messages posted before #287 carry it and keep working.
const SIGNUP_BUTTON_PREFIX = "event-signup";
// The select of #287 — messages posted before the buttons carry it and keep working.
const JOIN_SELECT_PREFIX = "event-join";
// The signup buttons: `event-btn:<eventId>:<action>`, action join | class | absence | late | tentative | bench
// ("join"/"class" only on messages posted before #303).
const BUTTON_PREFIX = "event-btn";
// The public signup select (#303): `event-pick:<eventId>`, value "mine" or a class id.
const PICK_PREFIX = "event-pick";
const PICK_MINE = "mine";
// The orga's "Ping missing" button: `event-missing:<eventId>` (services/events/missingPingBot.js).
const MISSING_PREFIX = "event-missing";
const EDIT_DEBOUNCE_MS = 2000;
const SWEEP_MS = 5 * 60 * 1000;
const FIRST_SWEEP_MS = 30 * 1000;
const CANCELLED_COLOR = 0xe0524f;
// An empty field name or value — Discord refuses a truly empty one.
const ZWS = "\u200b";

// Discord's embed limits.
const LIMITS = { title: 256, description: 4096, fields: 25, fieldName: 256, fieldValue: 1024, total: 6000, options: 25 };

// The statuses of the old select (#287) — its handler still reads them.
const STATUS_OPTIONS = {
    signed: { label: "Sign up", description: "pick a character" },
    tentative: { label: "Tentative", description: "not sure yet" },
    late: { label: "Late", description: "joining later" },
    bench: { label: "Reserve", description: "ready as a backup" },
    absence: { label: "Absence", description: "not attending" },
};
// The lines below the class blocks, in this order (their label: WORDS).
const OTHER_LINES = ["late", "tentative", "bench", "absence"];
// The role totals as Raid-Helper sets them: three columns, Tanks with Healers directly below.
const ROLE_TOTALS = [["tank", "healer"], ["ranged"], ["melee"]];

const CLASSES = buildClasses();
const SPEC_BY_KEY = new Map(CLASSES.flatMap((c) => c.specs.map((s) => [s.key, s])));

/** customId of the old signup button under an event message. */
function signupButtonId(eventId) {
    return `${SIGNUP_BUTTON_PREFIX}:${eventId}`;
}

/** customId of the public "Anmelden …" select (#287, still handled). */
function joinSelectId(eventId) {
    return `${JOIN_SELECT_PREFIX}:${eventId}`;
}

/** customId of a signup button under the message. */
function buttonId(eventId, action) {
    return `${BUTTON_PREFIX}:${eventId}:${action}`;
}

/** customId of the public signup select (#303). */
function pickSelectId(eventId) {
    return `${PICK_PREFIX}:${eventId}`;
}

/** customId of the orga's "Ping missing" button (missingPingBot.js). */
function missingPingId(eventId) {
    return `${MISSING_PREFIX}:${eventId}`;
}

/** Whether the event's category has raider roles — the members expected to sign up, so a "missing" exists. */
function hasRaiderRoles(event, config = getConfig()) {
    // a roster (#658: its core + trial members) counts like raider roles - the roster of the raid's version (#739)
    const cfg = config || {};
    return hasExpected(event && event.categoryId, cfg, { versionId: event ? versionOfEvent(event, { config: cfg }) : "" });
}

/** A name as plain text — no bold, links or mentions sneaking in through markdown. */
const escapeMd = (text) => String(text || "").replace(/([\\*_~`|>[\]()])/g, "\\$1").replace(/@/g, "@\u200b");

/** The classes of the event's game version (the rule set's order). */
function classesOf(event) {
    const rules = rulesForEvent(event);
    return (rules && rules.classes) || CLASSES;
}

/**
 * Where the event stands for its message: `cancelled` (the event management's
 * `event.status`, #288), `started`, `closed` (`event.signupsClosed`, or a
 * `status` of "closed"), `deadline` (passed, not started) or `open`.
 */
function messagePhase(event, now = Date.now()) {
    const status = String((event && event.status) || "");
    if (status === "cancelled") return "cancelled";
    const w = signupWindow(event, now);
    if (w.started) return "started";
    if (status === "closed" || (event && event.signupsClosed)) return "closed";
    if (w.deadlinePassed) return "deadline";
    return "open";
}

/**
 * Number every signup by when it was first made (`at`, then user id) — stable:
 * changing a spec keeps the number (the store keeps `at`), a new signup gets
 * the next one.
 * @returns {Map<string, number>} userId → number
 */
function signupNumbers(signups) {
    const sorted = (signups || [])
        .filter((s) => s && s.userId)
        .slice()
        .sort((a, b) => (Number(a.at) || 0) - (Number(b.at) || 0) || String(a.userId).localeCompare(String(b.userId)));
    return new Map(sorted.map((s, i) => [String(s.userId), i + 1]));
}

/** What the plan wants for a role: "/3", "/2–4", "/4+" or "". */
function targetText(event, role) {
    const min = Number(((event && event.composition) || {})[role]) || 0;
    const max = Number(((event && event.compositionMax) || {})[role]) || 0;
    if (role === "tank" || role === "healer") return min ? `/${min}` : "";
    if (max) return `/${min}–${max}`;
    return min ? `/${min}+` : "";
}

const nameOf = (entry) => escapeMd(entry.character) || `<@${entry.userId}>`;

/**
 * One line per listed character: every character of a signup with its own
 * status (a raider with a healer and a tank shows up in both blocks, under
 * the same number); an absence once per person.
 * @returns {{ userId: string, character: string, spec: string, role: string, status: string, index: number }[]}
 */
function rosterEntries(signups) {
    const out = [];
    for (const raw of signups || []) {
        if (!raw || !raw.userId) continue;
        const s = migrateSignup(raw);
        const base = { userId: String(s.userId) };
        if (s.status === "absence" || !(s.characters || []).length) {
            out.push({ ...base, character: s.character || "", spec: s.spec || "", role: s.role || "", status: s.status || "signed", index: 0 });
            continue;
        }
        s.characters.forEach((c, index) => out.push({ ...base, character: c.character, spec: c.spec, role: c.role, status: c.status || s.status, index }));
    }
    return out;
}

/**
 * One roster line: "<spec icon> `12` **Name**" — without the icon, the spec in
 * words. A raider's further character (`index` > 0, "kann auch mit") is not
 * bold: it is an offer, not a seat. `show` names the raider (the character, in
 * Forever the Discord name: hoverNames).
 */
function rosterLine(entry, number, emojis, lang = "de", show = nameOf) {
    const icon = emojiText(emojis, specEmojiName(entry.spec));
    const num = `\`${number}\``;
    const name = entry.index > 0 ? show(entry) : `**${show(entry)}**`;
    if (icon) return `${icon} ${num} ${name}`;
    const spec = SPEC_BY_KEY.get(entry.spec);
    return `${num} ${name}${spec ? ` · ${specLabel(lang, spec)}` : ""}`;
}

/** "+3 more" / "+3 weitere". */
const moreText = (count, lang) => tr(lang, "+{count} more", { count });

/** Lines as one field value: at most `maxLines` lines and `max` characters, "+N more" for the rest. */
function blockValue(lines, maxLines, max = LIMITS.fieldValue, lang = "de") {
    const out = [];
    let length = 0;
    for (let i = 0; i < lines.length; i++) {
        const after = lines.length - i - 1;
        const reserve = after ? `\n${moreText(after, lang)}`.length : 0;
        const next = length + (out.length ? 1 : 0) + lines[i].length;
        if (out.length >= maxLines || next + reserve > max) {
            out.push(moreText(lines.length - i, lang));
            break;
        }
        out.push(lines[i]);
        length = next;
    }
    return out.join("\n") || ZWS;
}

/** Characters Discord counts against the 6000 of an embed. */
function embedLength(embed) {
    return String(embed.title || "").length
        + String(embed.description || "").length
        + String((embed.footer && embed.footer.text) || "").length
        + (embed.fields || []).reduce((n, f) => n + String(f.name).length + String(f.value).length, 0);
}

// A title longer than this stays text — the tiles would wrap into a wall.
const MAX_TILES = 32;
// How large the tiles are (embedLook.TITLE_SIZES): a markdown heading before the line.
const TITLE_HEADINGS = { normal: "", large: "## ", huge: "# " };

/**
 * The title as a line of letter tiles, Raid-Helper's look ("Hyjal+BT" →
 * H Y J A L + B T as emojis). Umlauts become AE/OE/UE, words are set apart by
 * an em space; `style` is the event's emoji style. null when a character has
 * no tile, a tile is not uploaded (yet), the title is too long or the style is
 * "plain" — the embed then keeps its plain title.
 */
function titleTiles(title, emojis, style) {
    const text = String(title || "").trim().toUpperCase()
        .replace(/Ä/g, "AE").replace(/Ö/g, "OE").replace(/Ü/g, "UE");
    const words = text.split(/\s+/).filter(Boolean);
    if (!words.length || words.join("").length > MAX_TILES) return null;
    const out = [];
    for (const word of words) {
        const tiles = [...word].map((c) => emojiText(emojis, tileEmojiName(c, style)));
        if (tiles.some((t) => !t)) return null;
        out.push(tiles.join(""));
    }
    return out.join("   ");
}

/** A role's icon in the event's style, else the flat one (a style not uploaded yet), else "". */
const roleIcon = (emojis, role, style) => emojiText(emojis, roleEmojiName(role, style)) || emojiText(emojis, roleUiEmojiName(role));

/** "<icon> Label" or just "Label" when the emoji is missing. */
const labelled = (emojis, name, label) => [emojiText(emojis, name), label].filter(Boolean).join(" ");

/** An empty field: inline it fills a column, full-width it is an empty line. */
const spacer = (inline) => ({ name: ZWS, value: ZWS, inline, spacer: true });

/**
 * The roster fields — Tank block, class blocks, the other statuses — with at most `maxLines` per block.
 * `hover` (hoverNames, Forever only): the raiders by Discord name, at most `cap` of them per block as a link.
 */
function rosterFields(entries, numbers, emojis, maxLines, style, lang = "de", hover = null, cap = 0) {
    const numberOf = (e) => numbers.get(String(e.userId));
    const byNumber = (a, b) => numberOf(a) - numberOf(b) || a.index - b.index;
    const signed = entries.filter((e) => e.status === "signed");
    const fields = [];
    const block = (icon, label, list) => {
        // A raider's first character first, in signup order; their further
        // characters below all of them — and only the first ones count.
        const first = list.filter((e) => !(e.index > 0)).sort(byNumber);
        const further = list.filter((e) => e.index > 0).sort(byNumber);
        const sorted = [...first, ...further];
        const max = LIMITS.fieldValue - 2;
        const lines = hover
            ? fitLinks(sorted, (e, linked) => rosterLine(e, numberOf(e), emojis, lang, linked ? hover.linked : hover.plain), { max, cap })
            : sorted.map((e) => rosterLine(e, numberOf(e), emojis, lang));
        // "<icon> __Priest__ (3)"; the empty last line keeps the rows of blocks apart.
        fields.push({
            name: clip(`${icon ? `${icon} ` : ""}__${label}__ (${first.length})`, LIMITS.fieldName),
            value: `${blockValue(lines, maxLines, max, lang)}\n${ZWS}`,
            inline: true,
        });
    };
    const tanks = signed.filter((e) => e.role === "tank");
    // The Tanks block wears the Protection Warrior's icon — the WoW picture of a
    // tank beside the class blocks' WoW icons; the flat role icon as fallback.
    if (tanks.length) block(emojiText(emojis, specEmojiName("Warrior-Protection")) || roleIcon(emojis, "tank", style), word(lang, "tank"), tanks);
    for (const cls of CLASSES) {
        const members = signed.filter((e) => e.role !== "tank" && (SPEC_BY_KEY.get(e.spec) || {}).classId === cls.id);
        if (members.length) block(emojiText(emojis, classEmojiName(cls.id)), classLabel(lang, cls), members);
    }
    // Signed without a known spec (the service does not let that happen) is still shown.
    const unknown = signed.filter((e) => e.role !== "tank" && !SPEC_BY_KEY.get(e.spec));
    if (unknown.length) block("", word(lang, "noSpec"), unknown);
    // Two columns per row, not three: character names were wrapping too early
    // at a third of the embed's (fixed, Discord-controlled) width (#351).
    // Discord spreads a row of fewer than two inline fields over the whole
    // width, so its block would stand out wider than the pairs above — an
    // empty inline field fills an odd one out.
    for (let i = fields.length % 2; i && i < 2; i++) fields.push(spacer(true));

    const groups = [];
    for (const status of OTHER_LINES) {
        // One entry per raider: several characters on the same status share one
        // number and count once ("`3` <spec icon> Darkdisi / <spec icon> Lakunoc").
        const people = new Map();
        for (const e of entries.filter((x) => x.status === status).sort(byNumber)) {
            const key = String(e.userId);
            if (!people.has(key)) people.set(key, { entry: e, characters: [] });
            people.get(key).characters.push(e);
        }
        const list = [...people.values()];
        if (list.length) groups.push({ status, list, limit: maxLines * 2 });
    }
    const otherText = (show) => groups.map(({ status, list, limit }) => {
        const shown = list.slice(0, limit).map((p) => {
            const names = p.characters.map((e) => {
                const icon = emojiText(emojis, specEmojiName(e.spec));
                return icon ? `${icon} ${show(e)}` : show(e);
            });
            return `\`${numberOf(p.entry)}\` ${names.join(" / ")}`;
        });
        const more = list.length - shown.length;
        return `${labelled(emojis, statusEmojiName(status), word(lang, status))} (${list.length}): ${shown.join(", ")}${more ? ` ${moreText(more, lang)}` : ""}`;
    }).join("\n");
    if (groups.length) {
        const show = hover ? fitOtherLinks(groups, otherText, hover, cap) : nameOf;
        fields.push({ name: ZWS, value: clip(otherText(show), LIMITS.fieldValue), inline: false });
    }
    return fields;
}

/**
 * The names of the late/tentative/bench/absence field when a message links them: first the longest list gives way
 * until the plain text fits (a clip would cut a link in two and drop raiders without saying so; `limit` shows them as
 * "+N more"), then the links get what room is left.
 */
function fitOtherLinks(groups, otherText, hover, cap) {
    const visible = (g) => Math.min(g.list.length, g.limit);
    while (otherText(hover.plain).length > LIMITS.fieldValue) {
        const longest = groups.reduce((a, b) => (visible(b) > visible(a) ? b : a));
        if (visible(longest) <= 1) break;
        longest.limit = visible(longest) - 1;
    }
    const shown = groups.flatMap((g) => g.list.slice(0, g.limit)).flatMap((p) => p.characters);
    const names = shown.reduce((n, e) => n + hover.plain(e).length, 0);
    const room = LIMITS.fieldValue - otherText(hover.plain).length;
    const texts = fitLinks(shown, (e, linked) => (linked ? hover.linked(e) : hover.plain(e)), { max: names + room, sep: "", cap });
    const byEntry = new Map(shown.map((e, i) => [e, texts[i]]));
    return (e) => byEntry.get(e);
}

/**
 * At most 25 fields: the spacers go first (the full-width one, then the head's
 * filler), only then is the tail cut. The internal `spacer` mark is dropped.
 */
function fitFields(fields) {
    const out = fields.slice();
    while (out.length > LIMITS.fields) {
        let at = -1;
        for (let i = out.length - 1; i >= 0; i--) {
            if (out[i].spacer && !out[i].inline) { at = i; break; }
        }
        if (at < 0) at = out.map((f) => !!f.spacer).lastIndexOf(true);
        if (at < 0) break;
        out.splice(at, 1);
    }
    return out.slice(0, LIMITS.fields).map(({ name, value, inline }) => ({ name, value, inline }));
}

const BUTTON_STYLE = { primary: 1, secondary: 2, success: 3, danger: 4 };
const BUTTONS = {
    // one click, the characters of the last signup in the category (Oct 2026, commands/signup/eventButton.js onQuick)
    quick: { word: "quickButton", style: BUTTON_STYLE.success, icon: "signed" },
    late: { word: "late", style: BUTTON_STYLE.secondary, icon: "late" },
    tentative: { word: "tentative", style: BUTTON_STYLE.secondary, icon: "tentative" },
    bench: { word: "bench", style: BUTTON_STYLE.secondary, icon: "bench" },
    absence: { word: "absenceButton", style: BUTTON_STYLE.danger, icon: "absence" },
};

/**
 * "Fehlende pingen" (`event-missing:<eventId>`, services/events/missingPingBot.js):
 * the orga's button at the end of the status row, only while signing up still
 * makes sense (before the deadline and after it, up to the start) and only for an
 * event whose category has raider roles (`config.categoryRoles`) — without them
 * nobody counts as missing. Everyone sees it (a component cannot differ per
 * viewer); the click is checked like every orga button (accessOf "event").
 */
function missingPingButton(event, emojis, lang) {
    const button = { type: 2, style: BUTTON_STYLE.secondary, custom_id: missingPingId(event.id), label: tr(lang, "Ping missing") };
    const emoji = emojiOption(emojis, uiEmojiName("signups"));
    if (emoji) button.emoji = emoji;
    return button;
}

/**
 * Which components a phase offers, as rows: before the deadline
 * Anmelden · Late · Tentative · Reserve · Absence (one click signs up, Oct 2026,
 * design canvas "Schnellere Anmeldung" way A) and under it the select for
 * another character or a class ("pick"); after the deadline Late · Absence; a
 * closed signup only Absence; nothing once the raid started or the event was
 * cancelled. `pingMissing` adds the orga's "Ping missing": with "Anmelden" the
 * status row is full (Discord: five buttons a row), so it gets a row of its own
 * under the select; otherwise at the end of the status row.
 */
function buttonRows(event, phase, now = Date.now(), { pingMissing = false } = {}) {
    const ping = pingMissing ? ["ping"] : [];
    if (phase === "open") {
        const allowed = allowedStatuses(event, { now });
        const buttons = ["late", "tentative", "bench"].filter((a) => allowed.includes(a));
        if (!allowed.includes("signed")) return [[...buttons, "absence", ...ping]];
        return [["quick", ...buttons, "absence"], ["pick"], ping].filter((r) => r.length);
    }
    if (phase === "deadline") return [["late", "absence", ...ping]];
    if (phase === "closed") return event && event.signupsClosed ? [["absence"]] : [];
    return [];
}

/**
 * The public signup select: "My characters …" first, then every class of the
 * event's game version. The same for everybody — a message component cannot
 * differ per viewer — so the own characters open ephemerally (eventPick.js).
 */
function pickSelect(event, emojis, lang = "de") {
    // how many at once: the category's limit (Einstellungen › Kategorien, default 8)
    const max = maxCharactersFor(event, getConfig());
    const description = max > 1 ? tr(lang, "from your profile – up to {max} at once", { max }) : tr(lang, "from your profile");
    const mine = { label: tr(lang, "My characters …"), value: PICK_MINE, description };
    const mineEmoji = emojiOption(emojis, uiEmojiName("signups"));
    if (mineEmoji) mine.emoji = mineEmoji;
    const classes = classesOf(event).map((c) => {
        const option = { label: classLabel(lang, c), value: c.id };
        const emoji = emojiOption(emojis, classEmojiName(c.id));
        if (emoji) option.emoji = emoji;
        return option;
    });
    return {
        type: 3,
        custom_id: pickSelectId(event.id),
        placeholder: tr(lang, "Another character or class …"),
        min_values: 1,
        max_values: 1,
        options: [mine, ...classes].slice(0, LIMITS.options),
    };
}

/**
 * The select and buttons under the message for the event's current phase, as
 * component rows — in `lang`, the server language when left out (a caller that
 * resets the components of the posted message, eventPick.js, gets the right one).
 * `pingMissing`: whether the category has raider roles — read from the config
 * when left out, so that caller keeps the button as well.
 */
function messageComponents(event, {
    emojis = {}, now = Date.now(), phase = messagePhase(event, now), lang = eventLang(event), pingMissing = hasRaiderRoles(event),
} = {}) {
    return buttonRows(event, phase, now, { pingMissing }).map((row) => ({
        type: 1,
        components: row.map((action) => {
            if (action === "pick") return pickSelect(event, emojis, lang);
            if (action === "ping") return missingPingButton(event, emojis, lang);
            const b = BUTTONS[action];
            const button = { type: 2, style: b.style, custom_id: buttonId(event.id, action), label: word(lang, b.word) };
            const emoji = emojiOption(emojis, uiEmojiName(b.icon));
            if (emoji) button.emoji = emoji;
            return button;
        }),
    }));
}

/** The description's first line for a phase other than "open" ("" when open). */
function phaseLine(event, phase, head, lang) {
    if (phase === "cancelled") {
        // The store keeps the reason in `cancel.reason` (eventManage.cancelEvent).
        const reason = (event.cancel && event.cancel.reason) || event.cancelReason || "";
        return `${head("absence", tr(lang, "**Cancelled**"))}${reason ? ` – ${escapeMd(clip(reason, 300))}` : ""}`;
    }
    if (phase === "closed") {
        return `${head("closed", tr(lang, "**Signups closed**"))}${event.signupsClosed ? ` – ${tr(lang, "you can still sign off.")}` : ""}`;
    }
    if (phase === "started") return tr(lang, "The raid has started – signups are closed.");
    if (phase === "deadline") return tr(lang, "The signup deadline has passed – only “Late” or Absence now.");
    return "";
}

/**
 * The softres link of the link line: "[SR](url)", or for a raid group with two
 * or more lists "SR: [Raid 1](u1) · [Raid 2](u2)" (#811); "" without a list.
 */
function srLinkText(srUrl, srLinks, lang) {
    const group = (Array.isArray(srLinks) ? srLinks : [])
        .map((l) => ({ index: l && l.index, url: linkCheck.externalLink(l && l.url) }))
        .filter((l) => l.url);
    if (group.length > 1) {
        return `SR: ${group.map((l) => `[${tr(lang, "Raid {n}", { n: l.index })}](${l.url})`).join(" · ")}`;
    }
    const sr = linkCheck.externalLink(srUrl);
    return sr ? `[SR](${sr})` : "";
}

/**
 * The message payload for an event and its signups — pure, plain API JSON.
 * @param {object} event   an eventStore event (`status` "cancelled" / "closed" is honoured, #288)
 * @param {object[]} signups signupStore signups
 * @param {{ emojis?: object, now?: number, icsUrl?: string, compUrl?: string, srUrl?: string }} opts
 *   `emojis`: name → { id, name, animated } (appEmojis.appEmojiMap()); none = labels only
 *   `icsUrl`: the calendar link; empty = the event's own `/r/cal/<id>.ics` (#308)
 *   `compUrl`/`srUrl`: the comp sheet and softres.it links (#357); empty = no such link on record, left out
 *   `srLinks`: a raid group's softres lists `[{ index, url }]` (#811) — two or more replace `srUrl` with
 *     "SR: Raid 1 · Raid 2"
 *   `lang`: the server language ("de" | "en", German by default)
 *   `pingMissing`: the category has raider roles → the orga's "Ping missing" button (hasRaiderRoles)
 *   `discordNames`: userId → Discord name (hoverNames.resolveHoverNames); a version with last names then shows these
 *     with the character as hover text. Every other version ignores it.
 */
function buildEventMessage(event, signups, {
    emojis = {}, now = Date.now(), icsUrl = "", raidArt = false, titleSize = "normal", compUrl = "", srUrl = "", lang = "de",
    pingMissing = false, raidGroup = null, discordNames = null, srLinks = null,
} = {}) {
    const list = (signups || []).filter((s) => s && s.userId).map(migrateSignup);
    const c = rosterCounts(list);
    const phase = messagePhase(event, now);
    const numbers = signupNumbers(list);
    const entries = rosterEntries(list);
    const start = Number(event.startTime) || 0;
    const deadline = Number(event.signupDeadline) || 0;
    // letter tiles and role icons in the style the event picked (arcane unless it says otherwise)
    const style = emojiStyleOf(event.emojiStyle);
    const head = (icon, label) => labelled(emojis, uiEmojiName(icon), label);

    const desc = [];
    const phaseText = phaseLine(event, phase, head, lang);
    if (phaseText) desc.push(phaseText);
    const description = String(event.description || "").trim();
    if (description) {
        if (desc.length) desc.push("");
        desc.push(clip(description, 1500));
    }

    // Three columns, their values as lines of one field each — so the rows sit
    // directly under each other like Raid-Helper's head, not a field (and its
    // empty name) apart. Icon + value; without the icon "Label: value".
    const headLine = (icon, label, value) => {
        const e = emojiText(emojis, uiEmojiName(icon));
        if (e) return `${e} ${value}`;
        return label ? `${label}: ${value}` : value;
    };
    const column = (lines) => ({ name: ZWS, value: lines.join("\n"), inline: true });
    // Every link goes through linkCheck (#537): a web link only with a real
    // PUBLIC_BASE_URL (not the localhost fallback), sheet and softres only
    // when well formed — a link that would not open is left out.
    const base = linkCheck.webBase();
    const id = encodeURIComponent(event.id);
    const hover = discordNames && base && eventHasLastNames(event)
        ? hoverNames({ discordNames, url: `${base}/e/${id}`, fallback: nameOf })
        : null;
    const leaderName = (cap) => {
        const character = nameFromSignups(list, event.leaderId);
        if (!hover) return nameOrMention(character, event.leaderId);
        return (cap > 0 ? hover.linked : hover.plain)({ userId: event.leaderId, character });
    };
    const headFields = (cap) => [
        column([
            // the lead's character like every name of the list (nameOf), the mention only without one: a mention that
            // pings nobody can read "@unknown-user", and "Name · @Name" is too wide for the narrow column
            headLine("leader", word(lang, "leader"), (event.leaderId && leaderName(cap)) || "–"),
            headLine("date", word(lang, "date"), start ? `<t:${start}:D>` : "–"),
            // where the raid meets (#305), only when there is a channel
            ...(event.voiceChannelId ? [headLine("voice", word(lang, "voice"), `<#${event.voiceChannelId}>`)] : []),
        ]),
        column([
            // "28 signed up" names itself — no label in front, with or without the icon (#520)
            headLine("signups", "", signedUpValue(c.accounts, lang)),
            // a raid group (#811): one signup for every raid of the evening — "2 raids · 20 places"
            ...(raidGroup && raidGroup.count > 1 ? [tr(lang, "**{count} raids** · {places} places", { count: raidGroup.count, places: raidGroup.places })] : []),
            headLine("time", word(lang, "time"), start ? `<t:${start}:t>` : "–"),
        ]),
        // an empty first line without a deadline keeps the countdown beside date and time
        column([
            deadline ? headLine("deadline", word(lang, "deadline"), `<t:${deadline}:f>`) : ZWS,
            headLine("start", word(lang, "start"), start ? `<t:${start}:R>` : "–"),
        ]),
    ];
    // Who takes a seat, per role and per person (rosterCounts folds melee and ranged into dps).
    const seats = { tank: c.tank, healer: c.healer, melee: 0, ranged: 0 };
    for (const s of list) {
        if (["signed", "late"].includes(s.status || "signed") && (s.role === "melee" || s.role === "ranged")) seats[s.role] += 1;
    }
    // Tanks with the healers directly below, then Fernkampf, then Nahkampf.
    const total = (role) => `${[roleIcon(emojis, role, style), word(lang, role)].filter(Boolean).join(" ")} **${seats[role]}**${targetText(event, role)}`;
    const totals = [
        ...ROLE_TOTALS.map((col) => column(col.map(total))),
        spacer(false),
    ];

    const tail = [];
    // The approved setup already has its own message in the channel
    // (setupMessage.js) — repeating every group's names here just duplicated
    // it and added height on top of an already tall embed (#352).
    const links = [];
    // One link per target, nothing twice: signing up has the buttons of the
    // message and the event page's own signup link, the setup editor is behind
    // "Comp" — so no "Sign up" and no "Setup" link beside them any more.
    // The public event page first (#308): it is the link everyone in the channel
    // can open, with or without a menu account.
    if (base) links.push(`[${word(lang, "event")}](${base}/e/${id})`);
    // "Comp" (#520): one link for everybody, the server sends each reader on —
    // the orga with raid write access into the setup editor, everyone else to
    // the public event page, to its setup once approved (pageRoutes.js, `/e/<id>/comp`).
    if (base) links.push(`[Comp](${base}/e/${id}/comp)`);
    // The raid's comp sheet (an own copy, else the category's fixed one — see
    // configStore.resolveEventSheetLink) and its softres.it reservation list
    // (eventSoftresStore), when either is on record (#357). The sheet was
    // "Comp" until #520 gave that name to the setup link.
    const sheet = linkCheck.externalLink(compUrl);
    const sr = srLinkText(srUrl, srLinks, lang);
    if (sheet) links.push(`[Sheet](${sheet})`);
    if (sr) links.push(sr);
    const cal = linkCheck.externalLink(icsUrl) || (base ? icsUrlFor(event.id) : "");
    if (cal) links.push(`[${word(lang, "calendar")}](${cal})`);
    if (links.length) tail.push({ name: ZWS, value: links.join("  ·  "), inline: false });

    const title = phase === "cancelled" ? tr(lang, "Cancelled: {title}", { title: event.title || "Raid" }) : (event.title || "Raid");
    // The title as letter tiles opens the description — an embed title cannot
    // show emojis. A cancelled event keeps "Cancelled: …" as plain text.
    const tiles = phase === "cancelled" ? null : titleTiles(title, emojis, style);
    // A markdown heading enlarges the tiles — an emoji grows with the line it
    // sits in, and a heading is the only larger line an embed description has.
    if (tiles) desc.unshift(`${TITLE_HEADINGS[titleSize] || ""}${tiles}`, ...(desc.length ? [""] : []));
    // A cancelled event keeps the red bar and loses its picture: "Cancelled"
    // should read as off, not as an advert for the raid (#307).
    const embed = {
        ...(tiles ? {} : { title: clip(title, LIMITS.title) }),
        color: phase === "cancelled" ? CANCELLED_COLOR : embedColor(event),
        ...(phase === "cancelled" ? {} : embedImageFields(event, { raidArt })),
        fields: [],
    };
    const text = clip(desc.join("\n"), LIMITS.description);
    if (text) embed.description = text;
    // TBC and Forever share the Discord server: the post names its version, small (#743)
    const versionTag = eventVersionTag(event);
    if (versionTag) embed.footer = { text: versionTag };
    const fits = (maxLines, cap) => {
        embed.fields = fitFields([...headFields(cap), ...totals, ...rosterFields(entries, numbers, emojis, maxLines, style, lang, hover, cap), ...tail]);
        return embedLength(embed) <= LIMITS.total;
    };
    // The hover links go first, so that every raider stays listed; only then do
    // the blocks shorten until the whole embed fits Discord's 6000 characters.
    if (!hover || !LINK_CAPS.some((cap) => fits(40, cap))) {
        for (let maxLines = 40; maxLines >= 1; maxLines -= maxLines > 10 ? 5 : 1) {
            if (fits(maxLines, 0)) break;
        }
    }
    return { content: "", embeds: [embed], components: messageComponents(event, { emojis, now, phase, lang, pingMissing }) };
}

/**
 * What a payload shows, as a short hash — the sweep redraws a message whose
 * hash is outdated. The language is hashed with it: a new server language
 * outdates every message, even one whose words read the same in both.
 */
function payloadHash(payload, lang = "") {
    return crypto.createHash("sha1").update(`${lang}|${JSON.stringify(payload)}`).digest("hex");
}

/** The payload with the application emojis (read once per process; labels without them), and its language. */
async function payloadFor(event) {
    const lang = eventLang(event);
    return { lang, payload: await buildPayload(event, lang) };
}

/** The softres lists of a raid group's raids `[{ index, url }]`, by index; empty outside a group. */
function groupSoftresLinks(raidGroup) {
    if (!raidGroup || !Array.isArray(raidGroup.raids)) return [];
    return raidGroup.raids
        .map((r) => ({ index: r.index, url: ((getEventSoftres(r.id) || {}).url) || "" }))
        .filter((r) => r.url);
}

async function buildPayload(event, lang) {
    await loadAppEmojis(discord.getClient());
    // The category's look (Einstellungen › Kategorien): raid picture and title size.
    const look = messageLookOf(getConfig(), event.categoryId);
    const sheetLink = resolveEventSheetLink(getEventSheet(event.id), event.categoryId);
    const softres = getEventSoftres(event.id);
    const signups = listSignups(event.id);
    const raidGroup = groupSummary(event);
    return buildEventMessage(event, signups, {
        discordNames: await resolveHoverNames(event, [...rosterEntries(signups).map((e) => e.userId), event.leaderId]),
        emojis: appEmojiMap(),
        raidArt: look.raidArt,
        titleSize: look.titleSize,
        compUrl: (sheetLink && sheetLink.url) || "",
        srUrl: (softres && softres.url) || "",
        lang,
        pingMissing: hasRaiderRoles(event),
        raidGroup,
        srLinks: groupSoftresLinks(raidGroup),
    });
}

async function postPayload(event, { payload, lang }) {
    const channel = await discord.fetchTextChannel(event.channelId);
    const posted = await channel.send(payload);
    const where = { channelId: channel.id, messageId: posted.id };
    setEventMessage(event.id, { ...where, hash: payloadHash(payload, lang) });
    return where;
}

/**
 * Post the event's message into its channel and remember where it sits.
 * @returns {Promise<{ channelId: string, messageId: string }>}
 */
async function postEventMessage(eventId) {
    const asked = getEvent(eventId);
    if (!asked) throw new Error("Event nicht gefunden.");
    // a further raid of a raid group (#811) has no message of its own: its group's first raid's stands for it
    if (isRaidSibling(asked)) return refreshEventMessage(signupEventIdOf(asked));
    const event = asked;
    return postPayload(event, await payloadFor(event));
}

/**
 * Bring the event's message up to date: edit it in place, or post it anew when
 * there is none yet or it was deleted in Discord. A message that already shows
 * exactly this payload (same hash) is left alone.
 * @returns {Promise<{ channelId: string, messageId: string, reposted: boolean, unchanged?: true }|null>} null for an unknown event
 */
async function refreshEventMessage(eventId) {
    const asked = getEvent(eventId);
    if (!asked) return null;
    // a further raid of a raid group (#811) has no message of its own: the first raid's shows the group
    const event = isRaidSibling(asked) ? getEvent(signupEventIdOf(asked)) : asked;
    if (!event) return null;
    // The channel is gone (#537): nothing to edit, nowhere to post — the
    // dashboard asks the orga to create it anew (eventManage.recreateChannel).
    if (linkCheck.channelState(event.guildId, event.channelId) === "missing") {
        return { channelId: event.channelId, messageId: "", reposted: false, channelMissing: true };
    }
    const drawn = await payloadFor(event);
    const { payload } = drawn;
    const hash = payloadHash(payload, drawn.lang);
    if (event.message) {
        if (event.message.hash === hash) {
            return { channelId: event.message.channelId, messageId: event.message.messageId, reposted: false, unchanged: true };
        }
        try {
            const channel = await discord.fetchTextChannel(event.message.channelId);
            const message = await channel.messages.fetch(event.message.messageId);
            await message.edit(payload);
            setEventMessage(event.id, { channelId: event.message.channelId, messageId: event.message.messageId, hash });
            return { channelId: event.message.channelId, messageId: event.message.messageId, reposted: false };
        } catch (e) {
            // A message deleted by hand is re-posted; anything else is reported.
            if (!(e && (e.code === 10008 || /unknown message/i.test(e.message || "")))) throw e;
        }
    }
    const where = await postPayload(event, drawn);
    return { ...where, reposted: true };
}

// One redraw per event at a time: a later redraw waits for the one before, so
// an older payload can never land after a newer one.
const chains = new Map();

function serially(eventId, fn) {
    const before = chains.get(eventId) || Promise.resolve();
    const run = before.then(fn).catch((e) => console.error(`[eventMessage] ${eventId}:`, e.message));
    chains.set(eventId, run);
    run.then(() => {
        if (chains.get(eventId) === run) chains.delete(eventId);
    });
    return run;
}

/** Redraw one event's message now (queued behind a redraw that is still running). */
function redrawEventMessage(eventId) {
    return serially(String(eventId), () => refreshEventMessage(eventId));
}

/**
 * One sweep over the events of the last two days and the coming ones: every
 * message whose payload changed since it was drawn is edited — a deadline or
 * start that passed, a roster change whose redraw was lost (a restart), or a
 * new server language (languageChange.js runs it at once).
 * @returns {Promise<{ checked: number, redrawn: number }>}
 */
async function sweepEventMessages(now = Date.now()) {
    const since = Math.floor(now / 1000) - 2 * 86400;
    const out = { checked: 0, redrawn: 0 };
    for (const event of listEvents("", { sinceSeconds: since })) {
        if (!event || !event.id || !event.message) continue;
        const result = await redrawEventMessage(event.id);
        out.checked += 1;
        if (result && !result.unchanged && !result.channelMissing) out.redrawn += 1;
    }
    return out;
}

let sync = null;

/**
 * Keep every event message current. A roster change redraws at once when the
 * event's message was not drawn within `debounceMs`; changes inside that window
 * collapse into one redraw at its end. A sweep every `sweepMs` (the first after
 * `firstSweepMs`) catches what changed without a roster change.
 * Idempotent; returns the stop function.
 */
function startEventMessageSync({ debounceMs = EDIT_DEBOUNCE_MS, sweepMs = SWEEP_MS, firstSweepMs = FIRST_SWEEP_MS } = {}) {
    if (sync) return sync.stop;
    // eventId → { timer, dirty, running, quietUntil }
    const state = new Map();
    const timers = new Set();
    const later = (fn, ms) => {
        const t = setTimeout(() => {
            timers.delete(t);
            fn();
        }, ms);
        if (t.unref) t.unref();
        timers.add(t);
        return t;
    };
    const schedule = (eventId) => {
        const s = state.get(eventId);
        if (s.timer || s.running || !s.dirty) return;
        s.timer = later(() => fire(eventId), Math.max(0, s.quietUntil - Date.now()));
    };
    const fire = (eventId) => {
        const s = state.get(eventId);
        if (!s) return;
        s.timer = null;
        s.dirty = false;
        s.running = true;
        redrawEventMessage(eventId).then(() => {
            s.running = false;
            s.quietUntil = Date.now() + debounceMs;
            schedule(eventId);
        });
    };
    const off = onSignupsChanged((eventId) => {
        const id = String(eventId);
        if (!state.has(id)) state.set(id, { timer: null, dirty: false, running: false, quietUntil: 0 });
        state.get(id).dirty = true;
        schedule(id);
    });
    const runSweep = () => sweepEventMessages().catch((e) => console.error("[eventMessage] sweep:", e.message));
    const sweep = sweepMs > 0 ? setInterval(runSweep, sweepMs) : null;
    if (sweep && sweep.unref) sweep.unref();
    if (sweepMs > 0 && firstSweepMs > 0) later(runSweep, firstSweepMs);
    const stop = () => {
        off();
        if (sweep) clearInterval(sweep);
        for (const t of timers) clearTimeout(t);
        timers.clear();
        state.clear();
        sync = null;
    };
    sync = { stop };
    return stop;
}

/** Stop the sync started above (idempotent). */
function stopEventMessageSync() {
    if (sync) sync.stop();
}

module.exports = {
    SIGNUP_BUTTON_PREFIX, JOIN_SELECT_PREFIX, BUTTON_PREFIX, PICK_PREFIX, PICK_MINE, MISSING_PREFIX, STATUS_OPTIONS, messageComponents, rosterEntries,
    missingPingId, hasRaiderRoles,
    classesOf, rosterCounts, messagePhase, postEventMessage, refreshEventMessage, startEventMessageSync, stopEventMessageSync, sweepEventMessages,
    // only for the tests (#424): not part of the module's API
    _internal: {
        LIMITS, signupButtonId, joinSelectId, buttonId, pickSelectId, signupNumbers, embedLength, blockValue, payloadHash,
        buildEventMessage, sweepEventMessages, redrawEventMessage, groupSoftresLinks,
    },
};
