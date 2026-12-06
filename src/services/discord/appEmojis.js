// The bot's application emojis (#287): spec, class, role and status icons that
// the event message and its selects draw instead of text. They belong to the
// bot's Discord application, not to a server, so they work on every
// server alike — in embeds and in select options.
//
// Uploaded by the bot on start (`appEmojiSync.ensureAppEmojis`; by hand with
// `node scripts/sync-app-emojis.js` — the catalogue below is what both upload);
// read here once per process from
// `client.application.emojis.fetch()` and cached by name. An emoji that is
// missing — not synced yet, the bot offline — falls back to text, so nothing
// ever depends on them.
//
// Names (≤ 32 characters, [a-z0-9_]):
//   eh_<class>_<spec>    eh_priest_shadow, eh_druid_guardian      (WoW icon)
//   eh_class_<class>     eh_class_warrior                         (WoW icon)
//   eh_ui_<name>         eh_ui_leader, eh_ui_date, eh_ui_signed, … (flat line icon)
//                        eh_ui_tank|healer|melee|ranged — the flat role icons (#303)
//                        eh_ui_voice, eh_ui_end — the raid's voice channel and its end (#305)
//   eh_w_<icon>          eh_w_inv_potion_24 — a plain WoW icon by its zamimg name, one emoji per icon: the
//                        consumables of the raid preparation (foreverRaidPrep.json) and the recommended
//                        enchants (foreverEnchants.json) share them (/gearcheck). An icon name past 27
//                        characters keeps its first 18 and a hash: eh_w_inv_misc_food_ch_1a2b3c4d.
//                        Per icon, not per item, so a corrected icon gets a new emoji instead of showing
//                        the old picture under a name that already exists.
//   eh_slot_<slot>       eh_slot_head, eh_slot_mainhand — the empty slot of the character sheet
//                        (zamimg inventoryslot_<slot>; the back has none there and shows the chest's)
//   eh_t<s>_<char>       eh_ta_h, eh_tg_7, eh_tp_plus — the letter tiles of the title line
//                        (embed titles cannot show emojis, so the line opens the description)
//   eh_r<s>_<role>       eh_ra_tank, eh_rg_healer — the role icons in the same style
//                        <s> is the event's emoji style: a(rcane) · g(old) · p(archment).
//                        Drawn with Gemini ("Nano Banana"), checked in as PNGs like the UI icons;
//                        the style "plain" draws no tiles and the flat eh_ui_<role> icons.
//
// The `eh_ui_` icons are the message's chrome — leader, count, date, time,
// deadline, start, the five signup statuses, closed, class, the four roles —
// drawn flat and light grey like Raid-Helper's (scripts/render-ui-emojis.js)
// and checked in as PNGs under assets/emojis/; the sync uploads them from
// there. They replaced the colourful WoW status icons `eh_status_*` of #287
// and, since #320, the WoW role icons `eh_role_*`: the setup message was the
// last reader and draws `eh_ui_<role>` like the signup message does, so the
// four are out of the catalogue. An application that has them keeps them —
// nothing ever deletes an emoji.
const path = require("path");
const { buildClasses, ROLES } = require("../../config/gameVersions/classes");
const { DEFAULT_ADDONS } = require("../addons/addonConfig");
const crypto = require("crypto");
const raidPrepTable = require("../../config/data/foreverRaidPrep.json");
const enchantTableForever = require("../../config/data/foreverEnchants.json");

const ICON_BASE = "https://wow.zamimg.com/images/wow/icons/medium";
const PREFIX = "eh_";
const UI_DIR = path.join(__dirname, "..", "..", "..", "assets", "emojis");
// Retry a failed fetch after this long instead of asking Discord on every render.
const RETRY_MS = 10 * 60 * 1000;

// The flat UI icons, each a PNG in assets/emojis/eh_ui_<name>.png.
const UI_ICONS = [
    "leader", "signups", "date", "time", "deadline", "start",
    "signed", "late", "tentative", "bench", "absence", "closed", "class",
    // a raider's own confirmation of their setup placement (#setup-confirm) —
    // green/red, unlike every other UI icon's shared grey (COLOR_OVERRIDES).
    // "pending" is fully transparent — an emoji-sized blank, so a name never
    // shifts once somebody confirms: plain whitespace does not hold, Discord
    // trims a leading run of it wherever a line starts (checked live).
    "confirmed", "declined", "pending",
    // the role totals and the Tank block of the event message (#303); melee is
    // drawn as two crossed swords ("swords") — the single sword ("melee") read
    // as an exclamation mark and stays only for the emojis already uploaded
    "tank", "healer", "melee", "swords", "ranged",
    // the voice channel and the raid's end in the message head (#305)
    "voice", "end",
    // the raid statuses of the Orga-Zentrale (services/orgaHub/orgaStatus.js): each its own
    // shape AND colour (COLOR_OVERRIDES of scripts/render-ui-emojis.js), so they read apart at a glance
    "orgasignup", "orgaopen", "orgadraft", "orgaapproved", "orgaposted", "orgachanged", "orgacancelled",
    // the fill bar of the raid overview (events/overview/raidOverviewPanel.js): a segment green (places free),
    // orange (full), grey (few signups) or empty
    "barg", "baro", "barn", "bare",
    // the kicker of the stream card (services/twitch/twitchCard.js). The one exception to the line
    // icons: Twitch's own filled glitch symbol in its own violet, not a drawing of ours
    "twitch",
];

// The letter tiles of the message's title line, like Raid-Helper's: one emoji
// per character (a PNG in assets/emojis/ like the UI icons). Character → name.
const TITLE_TILES = Object.fromEntries([
    ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789".split("").map((c) => [c, c.toLowerCase()]),
    ["+", "plus"], ["-", "minus"], ["&", "amp"],
]);

// The emoji styles an event can pick (its `emojiStyle`): each one a full set of
// letter tiles and role icons, keyed by the letter in their names. "plain"
// has none of its own — plain title, flat role icons.
const EMOJI_STYLES = { arcane: "a", gold: "g", parchment: "p", plain: "" };
const DEFAULT_EMOJI_STYLE = "arcane";
/** A known style, else the default. */
const emojiStyleOf = (style) => (Object.prototype.hasOwnProperty.call(EMOJI_STYLES, style) ? style : DEFAULT_EMOJI_STYLE);

const slug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "");

/** "Priest-Shadow" → "eh_priest_shadow" ("" for anything that is not a spec key). */
function specEmojiName(specKey) {
    const [cls, spec] = String(specKey || "").split("-");
    return cls && spec ? `${PREFIX}${slug(cls)}_${slug(spec)}`.slice(0, 32) : "";
}

const classEmojiName = (classId) => (classId ? `${PREFIX}class_${slug(classId)}`.slice(0, 32) : "");
const uiEmojiName = (name) => (name ? `${PREFIX}ui_${slug(name)}` : "");
// What a role's icon shows, where that differs from the role's name: melee is
// two crossed swords. A new name, because the bot never replaces an emoji that
// is uploaded already (scripts/render-role-swords.js).
const ROLE_ICONS = { melee: "swords" };
const roleIconKey = (role) => ROLE_ICONS[role] || role;
/** A role's flat UI icon (`eh_ui_tank`, `eh_ui_swords`, …) — the signup and the setup message draw these; the WoW role icons are gone (#303/#320). */
const roleUiEmojiName = (role) => (ROLES.includes(role) ? uiEmojiName(roleIconKey(role)) : "");
/** A signup status's icon — the flat UI icon of the same name. */
const statusEmojiName = (status) => uiEmojiName(status);
/** Where the PNG of a UI icon lives. */
const uiIconFile = (name) => path.join(UI_DIR, `${uiEmojiName(name)}.png`);
/** The tile of one title character in a style ("H" → "eh_ta_h", "+" → "eh_ta_plus"); "" without a tile or for "plain". */
function tileEmojiName(char, style = DEFAULT_EMOJI_STYLE) {
    const code = EMOJI_STYLES[emojiStyleOf(style)];
    return code && TITLE_TILES[char] ? `${PREFIX}t${code}_${TITLE_TILES[char]}` : "";
}
/** A role's icon in a style ("tank" → "eh_ra_tank", "melee" → "eh_ra_swords"); "plain" gives the flat `eh_ui_<icon>`. */
function roleEmojiName(role, style = DEFAULT_EMOJI_STYLE) {
    if (!ROLES.includes(role)) return "";
    const code = EMOJI_STYLES[emojiStyleOf(style)];
    return code ? `${PREFIX}r${code}_${roleIconKey(role)}` : uiEmojiName(roleIconKey(role));
}
/** The icon of an addon of the download centre (services/addons/addonCenterPanel.js): `eh_addon_levelhelper`. */
const addonEmojiName = (addonId) => (addonId ? `${PREFIX}addon_${slug(addonId)}`.slice(0, 32) : "");
/**
 * A plain WoW icon (zamimg name) as an emoji: "inv_potion_24" → "eh_w_inv_potion_24"; past the 32 characters of a
 * name the first 18 of the icon and 8 of its sha1 ("eh_w_inv_misc_food_ch_1a2b3c4d"); "" for no safe icon name.
 */
function iconEmojiName(icon) {
    const name = String(icon || "");
    if (!/^[a-z0-9_]{1,80}$/.test(name)) return "";
    const full = `${PREFIX}w_${name}`;
    if (full.length <= 32) return full;
    return `${PREFIX}w_${name.slice(0, 18)}_${crypto.createHash("sha1").update(name).digest("hex").slice(0, 8)}`;
}
// The armory's slots → the zamimg icon of the empty slot (inventoryslot_<icon>); both rings and both
// trinkets share one. The back has no icon of its own on zamimg (404) and borrows the chest's.
const SLOT_ICONS = {
    HEAD: "head", NECK: "neck", SHOULDER: "shoulder", BACK: "back", CHEST: "chest", WRIST: "wrists",
    HANDS: "hands", WAIST: "waist", LEGS: "legs", FEET: "feet", FINGER_1: "finger", FINGER_2: "finger",
    TRINKET_1: "trinket", TRINKET_2: "trinket", MAIN_HAND: "mainhand", OFF_HAND: "offhand", RANGED: "ranged",
};
const SLOT_ICON_FILES = { back: "chest" };
/** An armory slot's icon: "HEAD" → "eh_slot_head", "FINGER_2" → "eh_slot_finger"; "" for an unknown slot. */
const slotEmojiName = (slot) => (Object.prototype.hasOwnProperty.call(SLOT_ICONS, slot) ? `${PREFIX}slot_${SLOT_ICONS[slot]}` : "");
/** Where the PNG of a styled emoji (tile or role) lives. */
const styledFile = (name) => path.join(UI_DIR, `${name}.png`);

// An addon icon the sync downloads: a plain WoW icon name only. The addon list
// (addonConfig.normalizeIcon) also lets `'` and `-` through; such an icon gets
// no emoji rather than an odd url.
const SAFE_ICON = /^[a-z0-9_]{1,80}$/;

/**
 * The WoW icons of the addon download centre: `[{ name, icon, url }]`, one per
 * addon with a valid name and a safe icon, the first of a name wins. `addons`
 * is the configured list (config `addonDownloads`, Einstellungen -> Module ->
 * Addons); the default addons follow it, so a fresh application has theirs
 * even before anything is configured.
 */
function addonEmojiCatalog(addons = []) {
    const out = [];
    const seen = new Map(); // emoji name -> addon id
    for (const addon of [...(Array.isArray(addons) ? addons : []), ...DEFAULT_ADDONS]) {
        const id = String((addon && addon.id) || "");
        const key = slug(id);
        const name = addonEmojiName(id);
        const icon = String((addon && addon.icon) || "");
        if (!validEmojiName(name) || !SAFE_ICON.test(icon)) continue;
        if (seen.has(name)) {
            // the same addon again (a default the list overrides) is expected; two addons whose ids
            // only differ past the 32 characters of a name share one emoji - the first one's icon
            if (slug(seen.get(name)) !== key) console.warn(`[appEmojis] Addons ${seen.get(name)} und ${id} teilen das Emoji ${name}; es zeigt das Icon von ${seen.get(name)}.`);
            continue;
        }
        seen.set(name, id);
        out.push({ name, icon, url: `${ICON_BASE}/${icon}.jpg` });
    }
    return out;
}

/**
 * Every emoji the bot uses, with where its image comes from:
 * `[{ name, icon, url }]` for the WoW icons (specs and classes of the shared
 * rule set) and `[{ name, icon, file }]` for the flat UI icons — which carry
 * the four roles too since #320 — and `[{ name, tile, file }]` for the
 * letter tiles and the role icons of each emoji style (`tile` names what it
 * shows: "H", "+", "tank"). `addons`: the configured addon list (see
 * addonEmojiCatalog); without it only the default addons.
 */
function emojiCatalog({ addons = [] } = {}) {
    const out = [];
    const add = (name, icon) => out.push({ name, icon, url: `${ICON_BASE}/${icon}.jpg` });
    for (const cls of buildClasses()) {
        add(classEmojiName(cls.id), cls.icon);
        for (const spec of cls.specs) add(specEmojiName(spec.key), spec.icon);
    }
    // the WoW icons of the addon download centre: the configured addons and the defaults. An addon
    // added in the settings gets its emoji when the list is saved (addonCenter.afterAddonListSaved)
    // and at the next bot start; an icon changed later keeps the emoji already uploaded.
    out.push(...addonEmojiCatalog(addons));
    // the WoW icons of /gearcheck: the consumables of the raid preparation and the enchants, one emoji per
    // icon (many enchants show the same formula); then the empty slots of the character sheet
    const icons = new Set([...Object.values(raidPrepTable.items), ...Object.values(enchantTableForever.enchants)]
        .map((row) => String(row.icon || "")).filter((icon) => SAFE_ICON.test(icon)));
    for (const icon of icons) add(iconEmojiName(icon), icon);
    for (const slot of new Set(Object.values(SLOT_ICONS))) add(`${PREFIX}slot_${slot}`, `inventoryslot_${SLOT_ICON_FILES[slot] || slot}`);
    for (const name of UI_ICONS) out.push({ name: uiEmojiName(name), icon: name, file: uiIconFile(name) });
    for (const style of Object.keys(EMOJI_STYLES).filter((s) => EMOJI_STYLES[s])) {
        for (const char of Object.keys(TITLE_TILES)) {
            const name = tileEmojiName(char, style);
            out.push({ name, tile: char, file: styledFile(name) });
        }
        for (const role of ROLES) {
            const name = roleEmojiName(role, style);
            out.push({ name, tile: role, file: styledFile(name) });
        }
    }
    return out;
}

/** A valid application emoji name. */
const validEmojiName = (name) => /^[a-z0-9_]{2,32}$/.test(String(name || ""));

// ---- pure helpers over a name → { id, name, animated } map ----------------

/** `<:name:id>` from a map, else the fallback text. */
function emojiText(emojis, name, fallback = "") {
    const e = emojis && name ? emojis[name] : null;
    if (!e || !e.id) return fallback;
    return `<${e.animated ? "a" : ""}:${e.name}:${e.id}>`;
}

/** The emoji object a select option or button takes, from a map, else a unicode fallback (or undefined). */
function emojiOption(emojis, name, fallback = "") {
    const e = emojis && name ? emojis[name] : null;
    if (e && e.id) return { id: String(e.id), name: e.name, animated: !!e.animated };
    return fallback ? { name: fallback } : undefined;
}

// ---- the cache -------------------------------------------------------------

let cache = {};
let loadedAt = 0;
let failedAt = 0;
let loading = null;
// Counts how often the cache was thrown away. A fetch that was already on its
// way when that happened must not write its answer into the new cache
// afterwards - in a test suite that is one test's Discord client answering into
// the next test (#315), in the bot a reconnect racing a reset.
let generation = 0;

/** The cached map (possibly empty). */
function appEmojiMap() {
    return cache;
}

/** Whether the application's emojis were read at least once (else "missing" means "unknown"). */
function appEmojisLoaded() {
    return loadedAt > 0;
}

/** Fill the cache from a list of emojis (a discord.js Collection or an array). */
function setAppEmojis(list) {
    const next = {};
    const items = list && typeof list.values === "function" ? [...list.values()] : (list || []);
    for (const e of items) {
        if (e && e.id && e.name && String(e.name).startsWith(PREFIX)) {
            next[e.name] = { id: String(e.id), name: String(e.name), animated: !!e.animated };
        }
    }
    cache = next;
    loadedAt = Date.now();
    failedAt = 0;
    return cache;
}

/**
 * Read the application's emojis once (and again only after `force` or a failed
 * try older than RETRY_MS). Never throws: a failure leaves the cache as it was.
 * @param {object} client a discord.js Client (ready)
 */
async function loadAppEmojis(client, { force = false, now = Date.now() } = {}) {
    if (!force && loadedAt) return cache;
    if (!force && failedAt && now - failedAt < RETRY_MS) return cache;
    if (loading) return loading;
    const app = client && client.application;
    if (!app || !app.emojis || typeof app.emojis.fetch !== "function") return cache;
    const mine = generation;
    loading = (async () => {
        try {
            const list = await app.emojis.fetch();
            if (mine !== generation) return cache; // the cache was reset while this was in flight
            return setAppEmojis(list);
        } catch (e) {
            if (mine === generation) failedAt = now;
            console.warn(`[appEmojis] Emojis nicht lesbar: ${e.message}`);
            return cache;
        } finally {
            if (mine === generation) loading = null;
        }
    })();
    return loading;
}

/** `<:name:id>` from the cache, else the fallback. */
function emojiFor(name, fallback = "") {
    return emojiText(cache, name, fallback);
}

/** Forget everything (tests); a fetch still in flight no longer reaches the cache. */
function resetAppEmojis() {
    cache = {};
    loadedAt = 0;
    failedAt = 0;
    loading = null;
    generation++;
}

module.exports = {
    ICON_BASE, PREFIX, UI_DIR, UI_ICONS, TITLE_TILES, EMOJI_STYLES, DEFAULT_EMOJI_STYLE, emojiStyleOf,
    specEmojiName, classEmojiName, uiEmojiName, addonEmojiName, iconEmojiName, slotEmojiName, SLOT_ICONS, roleUiEmojiName, statusEmojiName, uiIconFile,
    tileEmojiName, roleEmojiName, styledFile, addonEmojiCatalog, emojiCatalog, validEmojiName,
    emojiText, emojiOption, appEmojiMap, appEmojisLoaded, setAppEmojis, loadAppEmojis, emojiFor, resetAppEmojis,
};
