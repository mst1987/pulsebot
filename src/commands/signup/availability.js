// /availability and the panel of absences and attendances — every step after
// the click, see utils/signup/availabilityDialog.js for the customIds and
// services/signups/availability.js for the rules. Everything answers only the
// member (ephemeral, in their language); the panel itself is a public message
// nobody edits.
//
//   /availability                    the own entries plus the three buttons (only on a server of the server list)
//   availability:a|p:<categoryId>    "Enter absence" / "Enter attendance" → the period modal
//   availability:ma|mp:<categoryId>  the submitted modal → the raid picker (a session)
//   availability:l:<categoryId>      "My entries"; availability:del:<categoryId> deletes one
//   availability:<token>:c|r|save|x  the picker: character · spec, raids, save, cancel
//   availability:<token>:k           the picker's categories of the entry's server (none picked = all of them):
//                                    a new scope, the hidden raids asked anew (acknowledged first)
//   availability:<token>:d|w         the picker's filter: weekdays, raid leaders and series (availabilityFilter.js)
//
// The picker and every answer that replaces it are cards (Components V2) - a V2 message never turns back into an embed.
//   availability:r:<categoryId>      the organizer's "My raid": the category's next raid and the own signup
//   availability:o:<categoryId>      the organizer's "Evaluation": the newest evaluation with an own character
//   availability:b:<categoryId>      the organizer's guild bank: "Make a request" → with stock data the pick card
//                                    (utils/signup/guildBankPick.js), else the free-text modal availability:mb
//   availability:mb:<categoryId>     the submitted free-text modal → posted to the orga (services/signups/guildBank.js)
//   availability:bp:<categoryId>:<n> an item picked in the pick card's n-th group → the item modal
//   availability:mbi:<categoryId>:<itemId>  the submitted item modal → checked and posted to the orga;
//                                    what is not free goes on the item's waiting list (#775)
//
// Every <categoryId> above may also be a shared raid hub's id (h<12 hex>, stores/events/raidHubStore.js):
// then the hub must exist on the clicked server, attendance counts for all its categories, "My raid"
// shows the next raid of each, and the guild bank requests carry no category.
const { MessageFlags, SlashCommandBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const profiles = require("../../stores/roster/raiderProfileStore");
const settingsStore = require("../../stores/settings/settingsStore");
const availability = require("../../services/signups/availability");
const organizer = require("../../services/signups/organizer");
const guildBank = require("../../services/signups/guildBank");
const linking = require("../../services/guildbank/linking");
const { requestModal, requestSummary, waitingSummary } = require("../../utils/signup/guildBankPost");
const { pickPayload, itemModal, itemIdOfModal } = require("../../utils/signup/guildBankPick");
const { categoryNameFor } = require("../../services/signups/availabilityPanel");
const linkCheck = require("../../services/discord/linkCheck");
const { serverChoices, eventGuildIds } = require("../../services/discord/roles/guildRoles");
const { categoryContext, displayServerOf } = require("../../services/categories/categoryGuild");
const { scopeOf } = require("../../services/signups/availabilityScope");
const { filterOf } = require("../../services/signups/availabilityFilter");
const { filterOptions, loadFilterOptions, filterText } = require("../../services/signups/availabilityFilterOptions");
const { specLabel } = require("../../utils/i18n/botText");
const { myRaidPayload, myReportPayload } = require("../../utils/signup/organizerPanel");
const { appEmojiMap } = require("../../services/discord/appEmojis");
const { mainVersionFor, visibleVersions } = require("../../services/versions/mainVersion");
const { langOfInteraction } = require("../../services/discord/botLanguage");
const { parseDayRange } = require("../../utils/time");
const { tr, serviceText } = require("../../utils/i18n/botText");
const { answerPayload, answerUpdate } = require("../../utils/signup/signupReply");
const { publicBaseUrl } = require("../../utils/publicUrl");
const {
    PREFIX, createSession, getSession, saveSession, endSession, parseId, periodModal, characterOptions, defaultCharacter,
    pickerPayload, listPayload, savedPayload, readWhoValues,
} = require("../../utils/signup/availabilityDialog");
const { asEphemeral } = require("../../utils/discord/card");
const availabilityStore = require("../../stores/events/availabilityStore");
const raidHubStore = require("../../stores/events/raidHubStore");
const { hubCategories, hubOneVersion } = require("../../services/signups/raidHubPanel");

/**
 * The section of the raider organizer each step belongs to (availabilityStore.FEATURE_KEYS): the panel
 * buttons and every follow-up step of an open modal or pick card, so a section switched off meanwhile
 * refuses those too. "My entries" (l, del) from an own answer stays usable — it only shows and deletes
 * what the raider entered.
 */
const PANEL_FEATURES = {
    a: "attendance", p: "attendance", l: "attendance", ma: "attendance", mp: "attendance",
    r: "nextRaid", o: "evaluation",
    b: "guildBank", bp: "guildBank", mb: "guildBank", mbi: "guildBank",
};

const ephemeral = (interaction, payload) => interaction.reply(asEphemeral(payload));
const fromEphemeral = (interaction) => !!(interaction.message && interaction.message.flags
    && typeof interaction.message.flags.has === "function" && interaction.message.flags.has(MessageFlags.Ephemeral));

/** The shared raid hub a customId's owner names, null for a category (or a hub that is gone). */
const hubOf = (ref) => (raidHubStore.isHubId(ref) ? raidHubStore.getHub(ref) : null);

/** The raid categories of a shared hub that still count (raid categories of its server), [] otherwise. */
const hubCats = (ref, config) => hubCategories(hubOf(ref), config);

/** The category a service stores with a request or entry: none for a shared hub. */
const serviceCategory = (ref) => (raidHubStore.isHubId(ref) ? "" : ref);

/** Whether the orga switched this section of the category's (or shared hub's) raid hub off (#969). */
function switchedOff(ref, feature) {
    if (!feature || !ref) return false;
    if (raidHubStore.isHubId(ref)) {
        const hub = hubOf(ref);
        return !!hub && hub.features[feature] === false;
    }
    return availabilityStore.getFeatures(ref)[feature] === false;
}
const switchedOffText = (lang) => tr(lang, "This feature is switched off in this raid hub.");

/**
 * The game versions an attendance may pick characters of: the category's, a shared
 * hub's categories' (each once), else every shown one.
 */
function versionsFor(ref, config) {
    if (raidHubStore.isHubId(ref)) {
        const versions = [...new Set(hubCats(ref, config).map((categoryId) => mainVersionFor({ categoryId, config })))];
        return versions.length ? versions : visibleVersions(config);
    }
    return ref ? [mainVersionFor({ categoryId: ref, config })] : visibleVersions(config);
}

/** The category whose game version picks the guild bank of a click: a shared hub's first category. */
const versionCategory = (ref, config) => (raidHubStore.isHubId(ref) ? hubCats(ref, config)[0] || "" : ref);

/**
 * Where an entry counts, as the list shows it: "Server: Category, Category" per
 * server, "Server" for every category there, then what it is limited to
 * ("Do, Sa · Devihra"). An older entry without scope shows
 * its category, or nothing (it counts everywhere, as before). Names from the
 * server list and the bot's category cache - no Discord request.
 */
function placeText(entry, config, lang) {
    const limit = filterText(entry, lang, { config });
    const scope = scopeOf(entry);
    if (!scope) return limit;
    const names = Object.fromEntries(serverChoices(config).map((s) => [s.guildId, String(s.name || s.label || s.guildId)]));
    const catName = (id) => categoryNameFor(id, { config }) || id;
    // scopeOf never yields a part without both server and categories
    const places = scope.map((s) => {
        const server = s.guildId ? names[s.guildId] || s.guildId : "";
        const cats = s.categoryIds.map(catName).join(", ");
        return server && cats ? `${server}: ${cats}` : server || cats;
    });
    return [...places, limit].filter(Boolean).join(" · ");
}

function listFor(userId, categoryId, lang, notice = "") {
    const config = settingsStore.getConfig();
    return listPayload(availability.activeEntries(userId), { categoryId, notice, lang, placeOf: (e) => placeText(e, config, lang) });
}

/** "Enter attendance" without a character of the version: say so and link the profile. */
function noCharacterPayload(lang) {
    const link = new ButtonBuilder().setLabel(tr(lang, "Open profile")).setStyle(ButtonStyle.Link).setURL(`${publicBaseUrl()}/profile`);
    return answerPayload(tr(lang, "Your profile has no character with a usable spec for these raids yet – add one first."), { lang, components: [link] });
}

/** "Try again": the same button as the panel's, so a wrong date is one click from the modal again. */
function retryButton(kind, categoryId, lang) {
    return new ButtonBuilder().setCustomId(`${PREFIX}:${kind === "absence" ? "a" : "p"}:${categoryId || ""}`)
        .setLabel(tr(lang, "Try again")).setEmoji("🔁").setStyle(ButtonStyle.Primary);
}

/**
 * The submitted period modal: check it, then the picker in a fresh session. Finding
 * the raids of categories the raider is no raider of asks Discord for the roles per
 * server (no timeout there), so the modal is acknowledged first and answered by edit.
 */
async function onModal(interaction, kind, categoryId, lang) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const answer = (payload) => interaction.editReply(payload);
    const uid = interaction.user.id;
    const config = settingsStore.getConfig();
    const read = (id) => {
        try {
            return String(interaction.fields.getTextInputValue(id) || "").trim();
        } catch {
            return "";
        }
    };
    const fromText = read("from");
    const toText = read("to");
    // one field may carry the whole period ("24.10.-31.10."); an end without a year before the start is next year's
    const period = parseDayRange(toText ? `${fromText} bis ${toText}` : fromText);
    if (!period) {
        const wrong = parseDayRange(fromText) ? toText : fromText;
        const text = tr(lang, "I could not read **{text}** as a date. Write it like **24.10.**, **24.10.2026**, **24 Oct** or a whole period like **24.10.-31.10.**", { text: wrong || "–" });
        return answer(answerPayload(`⚠️ ${text}`, { lang, components: [retryButton(kind, categoryId, lang)] }));
    }
    const input = { kind, from: period.from, to: period.to, categoryId: serviceCategory(categoryId), comment: kind === "absence" ? read("reason") : "" };
    // a panel's category (or a shared hub's categories) together with its server; without a category the
    // entry counts on the server the command ran on (execute refuses a DM) - never on every server
    input.scope = categoryId ? panelScope(categoryId, config) : commandScope(interaction);
    let pick = null;
    if (kind === "presence") {
        const versions = scopeVersions({ scope: input.scope, categoryId }, config);
        pick = defaultCharacter(profiles.getProfile(uid), versions[0], versions);
        if (!pick) return answer(noCharacterPayload(lang));
        Object.assign(input, { characters: [{ character: pick.key, spec: pick.spec }] });
    }
    const checked = availability.checkInput(uid, input, { config });
    if (checked.error) return answer(answerPayload(`⚠️ ${serviceText(lang, checked.error)}`, { lang, components: [retryButton(kind, categoryId, lang)] }));
    // every category (/availability) or a shared hub's: the raids of categories the raider is no raider of are not offered at all
    const hidden = await hiddenRaids(uid, { ...checked.value, categoryId }, config);
    // the picker shows and changes one character: its fields beside the entry's list
    const first = checked.value.characters[0];
    const one = first ? { character: first.character, spec: first.spec, versionId: first.versionId } : {};
    // categoryId stays the panel's: the picker's versions and the raid hub's switches hang on it
    const session = { ...checked.value, ...one, categoryId, characterKey: pick ? pick.key : "", hidden };
    const token = createSession(uid, session);
    // the leaders' names may have to be asked of Discord (bounded); the later steps read them from the cache
    await loadFilterOptions(session, { config });
    return answer(picker(token, getSession(token, uid), config, lang));
}

/** The member's name as the orga reads it: the server nickname, else the Discord name. */
function displayName(interaction) {
    const member = interaction.member;
    const user = interaction.user || {};
    return String((member && (member.displayName || member.nick)) || user.globalName || user.username || "").trim();
}

/** The submitted guild bank modal: check, store and post it, answer the member. */
async function onGuildBankModal(interaction, categoryId, config, lang) {
    const read = (id) => {
        try {
            return String(interaction.fields.getTextInputValue(id) || "").trim();
        } catch {
            return "";
        }
    };
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const result = await guildBank.createRequest(interaction.user.id, { item: read("item"), amount: read("amount"), purpose: read("purpose") }, {
        userName: displayName(interaction), categoryId: serviceCategory(categoryId), guildId: guildOf(interaction), config,
    });
    if (result.error) return interaction.editReply(answerPayload(`⚠️ ${serviceText(lang, result.error)}`, { lang }));
    return interaction.editReply(answerPayload(`✅ ${tr(lang, "Request sent – the orga will get back to you by DM.")}\n${requestSummary(result.request, lang)}`, { lang }));
}

/** The server an interaction ran on (#924: the guild bank channel is per server). */
const guildOf = (interaction) => String(interaction.guildId || (interaction.guild && interaction.guild.id) || "");

/**
 * Where an entry without a category counts: every category of the server the
 * command or button ran on. A DM or a server outside the server list never gets
 * this far (onServerList), so there is no "every server" entry from Discord.
 */
const commandScope = (interaction) => [{ guildId: guildOf(interaction), categoryIds: [] }];

/**
 * A panel's category together with its server. A category whose server cannot be
 * resolved is stored in the old form (no server: the category decides it, scopeOf).
 */
function panelScope(categoryId, config) {
    // a shared hub: its server with its categories - none left means no scope (never "every category")
    if (raidHubStore.isHubId(categoryId)) {
        const hub = hubOf(categoryId);
        const cats = hubCategories(hub, config);
        return hub && cats.length ? [{ guildId: hub.guildId, categoryIds: cats }] : [];
    }
    return [{ guildId: displayServerOf(categoryId, categoryContext(config)) || "", categoryIds: [categoryId] }];
}

/** Whether a shared hub exists on the server the click came from and still has a raid category. */
function hubHere(ref, interaction, config) {
    const hub = hubOf(ref);
    return !!hub && hub.guildId === guildOf(interaction) && hubCategories(hub, config).length > 0;
}

/** Whether the interaction ran on a server of the server list - /availability without a category needs one. */
const onServerList = (interaction, config) => {
    const here = guildOf(interaction);
    return !!here && eventGuildIds(config).includes(here);
};
const notHereText = (lang) => tr(lang, "Please run this on the Discord server the absence or attendance is for – or enter it on the web under Signups.");

/** The guild bank offer for an organizer click: the clicked server's bank first, then the other servers'. */
const offerOf = (interaction, categoryId, config) => guildBank.offerFor({ guildIds: [interaction.guildId], categoryId: versionCategory(categoryId, config), config });

/** "Make a request": the pick card when the bank offers something, else the free-text modal as before. */
function onGuildBankButton(interaction, categoryId, config, lang) {
    // a panel drawn before the channel was cleared still has the button
    const guildId = guildBank.requestGuildId({ guildId: guildOf(interaction), categoryId: serviceCategory(categoryId), config });
    if (!guildBank.guildBankChannelId(config, guildId)) return ephemeral(interaction, answerPayload(tr(lang, "The guild bank is not set up right now."), { lang }));
    const offer = offerOf(interaction, categoryId, config);
    if (offer.bank && offer.groups.length) return interaction.reply(pickPayload({ categoryId, bank: offer.bank, groups: offer.groups, lang }));
    return interaction.showModal(requestModal(categoryId, lang, versionsFor(categoryId, config)[0]));
}

/** An item picked in the pick card: its modal — or a word that it is gone meanwhile. */
function onGuildBankPick(interaction, categoryId, config, lang) {
    const itemId = Number((interaction.values || [])[0]) || 0;
    const offer = offerOf(interaction, categoryId, config);
    const item = offer.bank ? offer.groups.flatMap((g) => g.items).find((it) => it.itemId === itemId) : null;
    if (!item) return ephemeral(interaction, answerPayload(`⚠️ ${serviceText(lang, guildBank.NOT_OFFERED)}`, { lang }));
    return interaction.showModal(itemModal({ categoryId, item, characters: guildBank.charactersFor(interaction.user.id, offer.bank), lang, versionId: versionsFor(categoryId, config)[0] }));
}

/** The values of a select in a submitted modal, [] when it is missing (the character select shows only with two or more). */
function modalValues(interaction, id) {
    try {
        const f = interaction.fields;
        if (f && typeof f.getStringSelectValues === "function") return [...(f.getStringSelectValues(id) || [])];
    } catch {
        // not in this modal
    }
    return [];
}

/** The submitted item modal: check against the stock, store and post it, answer the member. */
async function onGuildBankItemModal(interaction, categoryId, config, lang) {
    const read = (id) => {
        try {
            return String(interaction.fields.getTextInputValue(id) || "").trim();
        } catch {
            return "";
        }
    };
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const offer = offerOf(interaction, categoryId, config);
    const result = await guildBank.createStockRequest(interaction.user.id, {
        bankKey: offer.bank ? offer.bank.key : "",
        itemId: itemIdOfModal(interaction.customId),
        amount: read("amount"),
        purpose: read("purpose"),
        characterKey: modalValues(interaction, "character")[0] || "",
    }, { userName: displayName(interaction), categoryId: serviceCategory(categoryId), guildId: guildOf(interaction), config });
    if (result.error) return interaction.editReply(answerPayload(`⚠️ ${serviceText(lang, result.error)}`, { lang }));
    // what went out as a request now and what waits (#775), each in its own block
    const parts = [];
    if (result.request) parts.push(`✅ ${tr(lang, "Request sent – the orga will get back to you by DM.")}\n${requestSummary(result.request, lang)}`);
    if (result.waiting) parts.push(`⏳ ${waitingSummary(result.waiting, result.position, lang, { portion: result.portion })}`);
    // no character of the bank's version: nothing to mail to, the orga cannot confirm it yet
    const stored = result.request || result.waiting;
    if (stored && !stored.characterName) parts.push(`⚠️ ${tr(lang, "Add a character in your profile, otherwise the orga cannot hand it out.")}`);
    // a character typed at a signup that no log, loot or armory knows: the mail could go nowhere
    else if (stored && linking.linkState(stored).linkProblem === "unverified") {
        parts.push(`⚠️ ${tr(lang, "Your character is not confirmed yet – add it in your profile from the logs or the armory, otherwise the orga cannot hand it out.")}`);
    }
    return interaction.editReply(answerPayload(parts.join("\n\n"), { lang }));
}

/**
 * "My raid" of a shared hub: the next raid of each of its categories (soonest first),
 * as many as one answer carries (10 embeds, 5 rows of buttons).
 */
function hubRaids(userId, ref, config, lang) {
    const withRaid = hubCats(ref, config)
        .map((categoryId) => ({ categoryId, event: organizer.nextRaid(categoryId) }))
        .filter((r) => r.event)
        .sort((a, b) => (Number(a.event.startTime) || 0) - (Number(b.event.startTime) || 0))
        .slice(0, 5);
    if (!withRaid.length) return myRaidPayload({ event: null, lang });
    // one row of buttons per raid: each says whose raid it opens, else they would all read "Sign up | Raid plan"
    const parts = withRaid.map((r) => myRaid(userId, r.categoryId, config, lang, { tagged: true }));
    return { embeds: parts.flatMap((p) => p.embeds), components: parts.flatMap((p) => p.components) };
}

/** The organizer's "My raid", for this member; `tagged` names the raid in its buttons (several in one answer). */
function myRaid(userId, categoryId, config, lang, { tagged = false } = {}) {
    if (raidHubStore.isHubId(categoryId)) return hubRaids(userId, categoryId, config, lang);
    const event = organizer.nextRaid(categoryId);
    const signup = event ? organizer.signupOf(event.id, userId) : null;
    const first = signup && Array.isArray(signup.characters) && signup.characters[0];
    const specKey = (first && first.spec) || (signup && signup.spec) || "";
    const categoryName = categoryNameFor(categoryId, { config });
    return myRaidPayload({
        event,
        signup: signup ? { status: signup.status, character: (first && first.character) || signup.character } : null,
        specText: specKey ? specLabel(lang, profiles.specInfo(specKey), specKey) : "",
        specKey,
        signupUrl: event ? linkCheck.eventLink(event) : "",
        planUrl: event ? linkCheck.webTarget("raidplan", event.id) : "",
        categoryName,
        lang,
        emojis: appEmojiMap(),
        tag: tagged && event ? categoryName || event.title || "" : "",
    });
}

/** The organizer's "Evaluation", for this member. */
function myReport(userId, lang) {
    const report = organizer.latestReportFor(userId);
    return myReportPayload({
        report,
        reportUrl: report ? linkCheck.webLink(`/r/${report.id}/p/${report.idx}`) : "",
        profileUrl: linkCheck.webLink("/profile"),
        lang,
    });
}

/** The raids the picker offers: those of the period, without the ones of categories the raider is no raider of (session.hidden). */
function offeredRaids(session, config) {
    const hidden = new Set(session.hidden || []);
    return availability.raidsInRange(session, { config }).filter((e) => !hidden.has(e.id));
}

/** The server an entry of the picker counts on: its scope's (one server from Discord), "" when unknown. */
const placeServer = (session) => String((Array.isArray(session.scope) && session.scope[0] && session.scope[0].guildId) || "");

/** The raid categories of a server the picker offers (config.categoryIds there, the hub rule), in the settings' order. */
const serverCategories = (guildId, config) => (guildId ? hubCategories({ guildId, categoryIds: config.categoryIds || [] }, config) : []);

/** The categories an entry is limited to; [] = every category of its server. */
const scopeCategories = (session) => (Array.isArray(session.scope) ? session.scope : []).flatMap((s) => s.categoryIds || []);

/**
 * The game versions an attendance of the picker may pick characters of: those of
 * the categories it is limited to, else of every raid category of its server -
 * the panel's (versionsFor) when neither tells.
 */
function scopeVersions(session, config) {
    const cats = scopeCategories(session);
    const ids = cats.length ? cats : serverCategories(placeServer(session), config);
    const versions = [...new Set(ids.map((categoryId) => mainVersionFor({ categoryId, config })).filter(Boolean))];
    return versions.length ? versions : versionsFor(session.categoryId, config);
}

/** The versions "Enter attendance" may pick characters of: the panel's place, else every raid category of the clicked server. */
const clickVersions = (categoryId, interaction, config) => scopeVersions({ scope: categoryId ? panelScope(categoryId, config) : commandScope(interaction), categoryId }, config);

/** Two scopes naming the same servers and categories (order aside). */
function samePlace(a, b) {
    const norm = (scope) => JSON.stringify((Array.isArray(scope) ? scope : [])
        .map((s) => [String(s.guildId || ""), [...(s.categoryIds || [])].map(String).sort()])
        .sort((x, y) => x[0].localeCompare(y[0])));
    return norm(a) === norm(b);
}

/**
 * Whether the entry still counts where its panel sits: a category's or shared hub's
 * panel, its scope unchanged in the picker. Only then is it stored as made at the
 * panel (via "panel") - an absence of one category from there signs off without a
 * raider role check (availability.fromPanel); a category picked freely does not.
 */
function atPanel(session, config) {
    const ref = session.categoryId;
    if (!ref) return false;
    if (raidHubStore.isHubId(ref)) return samePlace(session.scope, panelScope(ref, config));
    // a category's panel: just its category (an older one without a resolvable server included)
    const cats = scopeCategories(session);
    return cats.length === 1 && cats[0] === String(ref);
}

/**
 * The raids the picker leaves out: none at a category's own panel (only its raiders
 * see it), else those of categories the raider is no raider of (asks Discord).
 */
async function hiddenRaids(uid, session, config) {
    if (atPanel(session, config) && !raidHubStore.isHubId(session.categoryId)) return [];
    return availability.foreignRaids(uid, session, { config });
}

/** The one character · spec the Discord picker carries (the web dialog takes several). */
function setCharacter(session, option) {
    Object.assign(session, {
        character: option.character, characterKey: option.key, spec: option.spec, versionId: option.versionId,
        characters: [{ character: option.character, spec: option.spec, versionId: option.versionId }],
    });
}

function picker(token, session, config, lang, notice = "") {
    const raids = offeredRaids(session, config);
    const categories = serverCategories(placeServer(session), config).map((id) => ({ id, name: categoryNameFor(id, { config }) || id }));
    return pickerPayload(token, session, raids, {
        profile: profiles.getProfile(session.userId), versions: scopeVersions(session, config), notice, lang, categories,
        filters: filterOptions(session, { config }), filterLabel: filterText(session, lang, { config }),
    });
}

/**
 * The categories picked in the picker (none = every category of the server): a new
 * scope, so other raids are offered - all picked again, the hidden ones asked anew,
 * leaders and series no longer among the options dropped, and an attendance's
 * character changed when its version plays none of them. Asks Discord, so the
 * click is acknowledged first.
 */
async function onCategories(interaction, token, session, config, lang) {
    await interaction.deferUpdate();
    const uid = interaction.user.id;
    const guildId = placeServer(session);
    const offered = serverCategories(guildId, config);
    const picked = new Set((interaction.values || []).map(String));
    if (guildId && offered.length > 1) {
        session.scope = [{ guildId, categoryIds: offered.filter((id) => picked.has(id)) }];
        session.selected = null;
        session.hidden = await hiddenRaids(uid, session, config);
    }
    let notice = "";
    if (session.kind === "presence") {
        const versions = scopeVersions(session, config);
        if (!versions.includes(session.versionId)) {
            const pick = defaultCharacter(profiles.getProfile(uid), versions[0], versions);
            if (pick) setCharacter(session, pick);
            else notice = `⚠️ ${tr(lang, "Your profile has no character with a usable spec for these raids yet – add one first.")}`;
        }
    }
    // the options of the new scope alone (filterOptions keeps a chosen leader or series offered)
    const filter = filterOf(session);
    const options = filterOptions({ ...session, filter: { weekdays: filter.weekdays, leaderIds: [], seriesIds: [] } }, { config });
    const leaders = new Set(options.leaders.map((l) => l.id));
    const series = new Set(options.series.map((s) => s.id));
    session.filter = filterOf({ filter: { ...filter, leaderIds: filter.leaderIds.filter((id) => leaders.has(id)), seriesIds: filter.seriesIds.filter((id) => series.has(id)) } });
    saveSession(token, session);
    await loadFilterOptions(session, { config });
    return interaction.editReply(picker(token, session, config, lang, notice));
}

/**
 * A picker opened before scopes existed has none: its panel's category, else the
 * server the click comes from (a DM or a server off the list stays without - the
 * service then refuses it). Changes the session in place.
 */
function withScope(session, interaction, config) {
    if (Array.isArray(session.scope) && session.scope.length) return;
    if (session.categoryId) session.scope = panelScope(session.categoryId, config);
    else if (onServerList(interaction, config)) session.scope = commandScope(interaction);
}

/** A step inside the picker. */
async function onPicker(interaction, token, action, lang) {
    const uid = interaction.user.id;
    const session = getSession(token, uid);
    if (!session) return interaction.update(answerUpdate(tr(lang, "This selection has expired – start again with the button or /availability."), { lang }));
    const config = settingsStore.getConfig();
    withScope(session, interaction, config);
    if (action === "x") {
        endSession(token);
        return interaction.update(answerUpdate(tr(lang, "Cancelled – nothing was saved."), { lang }));
    }
    // the attendance section was switched off while the picker was open (#969): nothing more is saved
    if (switchedOff(session.categoryId, "attendance")) {
        endSession(token);
        return interaction.update(answerUpdate(switchedOffText(lang), { lang }));
    }
    if (action === "k") return onCategories(interaction, token, session, config, lang);
    if (action === "c") {
        const [key, spec] = String((interaction.values || [])[0] || "").split("|");
        const option = characterOptions(profiles.getProfile(uid), scopeVersions(session, config))
            .find((o) => o.key === key && o.spec === spec);
        if (option) {
            const changedVersion = option.versionId !== session.versionId;
            setCharacter(session, option);
            // another game version has other raids: start from all of them again
            if (changedVersion) session.selected = null;
            saveSession(token, session);
        }
        return interaction.update(picker(token, session, config, lang));
    }
    if (action === "r") {
        session.selected = (interaction.values || []).map(String);
        saveSession(token, session);
        return interaction.update(picker(token, session, config, lang));
    }
    // the filter: other raids are offered, so all of them are picked again
    if (action === "d" || action === "w") {
        const patch = action === "d" ? { weekdays: interaction.values || [] } : readWhoValues(interaction.values);
        session.filter = filterOf({ filter: { ...filterOf(session), ...patch } });
        session.selected = null;
        saveSession(token, session);
        return interaction.update(picker(token, session, config, lang));
    }
    if (action === "save") {
        // a shared hub deleted, moved or emptied while the picker was open: nothing is saved for it
        if (raidHubStore.isHubId(session.categoryId) && !hubHere(session.categoryId, interaction, config)) {
            endSession(token);
            return interaction.update(answerUpdate(tr(lang, "This raid hub is not available on this server."), { lang }));
        }
        await interaction.deferUpdate();
        // a shared hub's id is no category: the entry counts through its scope
        const input = { ...session, categoryId: serviceCategory(session.categoryId) };
        if (session.kind === "presence") {
            const first = (session.characters || [])[0] || {};
            input.characters = [{ character: session.characterKey || first.character || session.character, spec: session.spec || first.spec }];
        }
        // nothing picked by hand = every raid offered (the hidden ones of other categories stay out)
        const eventIds = session.selected || ((session.hidden || []).length ? offeredRaids(session, config).map((e) => e.id) : undefined);
        // categories picked freely are no panel's: their absence keeps the raider role check (availability.fromPanel)
        const result = await availability.createEntry(uid, input, { eventIds, config, via: atPanel(session, config) ? "panel" : "pick" });
        if (result.error) return interaction.editReply(picker(token, session, config, lang, `⚠️ ${serviceText(lang, result.error)}`));
        endSession(token);
        const summary = availability.entrySummary(result.entry, result.results, lang);
        return interaction.editReply(savedPayload(summary, { kind: result.entry.kind, dm: result.dm, lang }));
    }
    return interaction.update(answerUpdate(tr(lang, "Unknown action."), { lang }));
}

module.exports = {
    name: PREFIX,
    description: "Abwesenheit oder Anwesenheit eintragen – meldet für die Raids des Zeitraums ab bzw. an",
    // Everyone's own entries; the panel's buttons and every step share this name and access.
    group: "signup",
    defaultAccess: "everyone",
    data: new SlashCommandBuilder()
        .setName(PREFIX)
        .setNameLocalizations({ de: "abwesenheit" })
        .setDescription("Enter an absence or attendance – signs you off or up for the raids of that period")
        .setDescriptionLocalizations({ de: "Abwesenheit oder Anwesenheit eintragen – meldet für die Raids des Zeitraums ab bzw. an" }),
    async execute(interaction) {
        const uid = interaction.user.id;
        const lang = langOfInteraction(interaction);
        const config = settingsStore.getConfig();
        // without a category the entry counts on the server the command ran on: a DM or
        // a server outside the server list would mean every server - refused
        if (!interaction.customId) {
            if (!onServerList(interaction, config)) return ephemeral(interaction, answerPayload(notHereText(lang), { lang }));
            return ephemeral(interaction, listFor(uid, "", lang));
        }
        const { token, action, categoryId } = parseId(interaction.customId);
        if (token) return onPicker(interaction, token, action, lang);
        // a shared raid hub must exist on the clicked server and still have a raid category there -
        // "My entries" from an own answer stays usable, it only shows and deletes the raider's own entries
        const ownList = (action === "l" || action === "del") && fromEphemeral(interaction);
        if (raidHubStore.isHubId(categoryId) && !ownList && !hubHere(categoryId, interaction, config)) {
            return ephemeral(interaction, answerPayload(tr(lang, "This raid hub is not available on this server."), { lang }));
        }
        // a shared hub of several game versions has no guild bank - an older message may still show the button
        if (PANEL_FEATURES[action] === "guildBank" && raidHubStore.isHubId(categoryId) && !hubOneVersion(hubCats(categoryId, config), config)) {
            return ephemeral(interaction, answerPayload(tr(lang, "This raid hub has no guild bank because its raids belong to different game versions. Please use the raid hub of your raid's category."), { lang }));
        }
        // the same for the buttons and modals of an older list without a category
        if (["a", "p", "ma", "mp"].includes(action) && !categoryId && !onServerList(interaction, config)) {
            return ephemeral(interaction, answerPayload(notHereText(lang), { lang }));
        }
        // A button of a section the orga switched off (#969) — an older panel message still shows it.
        if (!(action === "l" && fromEphemeral(interaction)) && switchedOff(categoryId, PANEL_FEATURES[action])) {
            return ephemeral(interaction, answerPayload(switchedOffText(lang), { lang }));
        }
        if (action === "a") return interaction.showModal(periodModal("absence", categoryId, lang));
        if (action === "p") {
            if (!characterOptions(profiles.getProfile(uid), clickVersions(categoryId, interaction, config)).length) return ephemeral(interaction, noCharacterPayload(lang));
            return interaction.showModal(periodModal("presence", categoryId, lang));
        }
        if (action === "ma" || action === "mp") return onModal(interaction, action === "ma" ? "absence" : "presence", categoryId, lang);
        if (action === "r") return ephemeral(interaction, myRaid(uid, categoryId, config, lang));
        if (action === "o") {
            // Walking the newest evaluations reads each report file once after a
            // start (a couple of MB each) — longer than Discord's three seconds,
            // so the click is acknowledged first and the answer follows.
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            return interaction.editReply(myReport(uid, lang));
        }
        if (action === "b") return onGuildBankButton(interaction, categoryId, config, lang);
        if (action === "bp") return onGuildBankPick(interaction, categoryId, config, lang);
        if (action === "mb") return onGuildBankModal(interaction, categoryId, config, lang);
        if (action === "mbi") return onGuildBankItemModal(interaction, categoryId, config, lang);
        if (action === "l") {
            return fromEphemeral(interaction) ? interaction.update(listFor(uid, categoryId, lang)) : ephemeral(interaction, listFor(uid, categoryId, lang));
        }
        if (action === "del") {
            const removed = availability.deleteEntry(String((interaction.values || [])[0] || ""), { userId: uid });
            return interaction.update(listFor(uid, categoryId, lang, removed.error ? `⚠️ ${removed.error}` : `✅ ${tr(lang, "Entry deleted.")}`));
        }
        return interaction.update(answerUpdate(tr(lang, "Unknown action."), { lang }));
    },
};
