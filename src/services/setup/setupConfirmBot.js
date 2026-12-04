// Confirm / Cancel under the setup message, like Raid-Helper's composition
// confirmation: each raider placed in the approved lineup confirms or
// declines their own slot with one click, and the message marks their name
// with a checkmark or a cross. Declining only marks it — setupMessage.js
// never moves anybody, so a bench-rebalance stays the orga's call.
//
//   setup-confirm:y:<eventId>     Confirm
//   setup-confirm:n:<eventId>     Cancel
//
// Whoever confirms and is still signed up for other raids of the same kind in
// this raid ID (confirmOthers.js) is asked in the same private answer whether
// to sign off there:
//
//   setup-confirm:off:<eventId>            "Sign off there" — opens the modal
//   setup-confirm:why:<eventId>[:<other>]  the modal: which raids (only with several) and the reason
//   setup-confirm:keep:<eventId>           "Stay signed up"
//
// The reason follows the category's rule for sign-offs (signupNotes.noteMode:
// required, optional, or not asked for) and is prefilled with the raid they
// confirmed. Nothing is kept between the steps: every click reads the signups anew.
//
// Access is raider-facing (accessOf "event-signup" in the command file):
// anyone may click, but only the raider's own placement is ever touched —
// someone not in the lineup is told so, privately.
const { MessageFlags } = require("discord.js");
const logger = require("../../logger");
const { card } = require("../../utils/discord/card");
const { tr, serviceText } = require("../../utils/i18n/botText");
const { langOfInteraction, eventLang } = require("../discord/botLanguage");
const { shortWhen, serverDateTime } = require("../../utils/time");
const { noteMode, plainText, MIN_NOTE, MAX_NOTE } = require("../signups/signupNotes");
const eventStore = require("../../stores/events/eventStore");
const { CONFIRM_PREFIX, confirmId } = require("./setupCore");
const confirm = require("./setupConfirm");
const { otherSignups, signOffOthers, hasConfirmed } = require("./confirmOthers");

const EVENT_ID = /^eh-[a-z0-9]{1,40}$/;
const STATUS_OF_FIELD = { y: "confirmed", n: "declined" };
/** Discord: at most 25 options in a select. */
const MAX_OPTIONS = 25;

/** `{ field, eventId, otherId }`; an id is "" when it is no own id. */
function parseConfirmId(customId) {
    const [, field = "", eventId = "", otherId = ""] = String(customId || "").split(":");
    const own = (id) => (EVENT_ID.test(id) ? id : "");
    return { field, eventId: own(eventId), otherId: own(otherId) };
}

/**
 * Record a raider's own confirmation and refresh the posted message — the
 * same service the orga's mark in the editor goes through (setupConfirm.js).
 * It stays through later changes of the setup.
 * @returns {Promise<{ status?: string, code?: string, error?: string }>}
 */
async function setConfirmation(eventId, userId, field) {
    const status = STATUS_OF_FIELD[field];
    if (!status) return { code: "invalid", error: "Unbekannte Aktion." };
    const result = await confirm.setConfirmation(eventId, userId, status, { by: userId });
    if (result.code === "not_placed") return { ...result, error: "Du stehst in diesem Setup nicht in einer Gruppe." };
    return result;
}

// ---- the question after a confirmation ------------------------------------------

/** The other raids of this kind, [] when they cannot be read: the question never costs the confirmation. */
function othersOf(event, userId) {
    try {
        return event ? otherSignups(event, userId).slice(0, MAX_OPTIONS) : [];
    } catch (error) {
        logger.warn(`[setupConfirm] other signups not read: ${error.message}`);
        return [];
    }
}

/** "Wed 9 Dec" / "Mi 09.12." in server time — where Discord shows no timestamps (a modal, the reason). */
function shortDay(startTime, lang) {
    const at = serverDateTime(startTime);
    return at ? at.setLocale(lang).toFormat(lang === "de" ? "ccc dd.MM." : "ccc d LLL") : "";
}

const raidLine = (lang, raid) => [
    `• **${plainText(raid.title) || "Raid"}**`,
    shortWhen(raid.startTime),
    (raid.characters || []).map(plainText).join(", "),
    raid.placed ? tr(lang, "you are in the setup there") : "",
].filter(Boolean).join(" · ");

/** The answer to a confirmation; with `parts` the question or what came of it, with `buttons` its two buttons. */
function confirmedCard(event, lang, { parts = [], buttons = [] } = {}) {
    // the raid can be days away: name its start instead of "see you soon"
    const when = shortWhen(event && event.startTime, { relative: true });
    return card({
        kind: "ok",
        title: tr(lang, "Confirmed — see you at the raid!"),
        text: when ? tr(lang, "Start: {when}", { when }) : "",
        parts: parts.length ? ["---", ...parts] : [],
        buttons,
    });
}

/** The confirmation with the question whether to sign off from the other raids. */
function questionCard(event, others, lang) {
    return confirmedCard(event, lang, {
        parts: [[
            tr(lang, "**You are still signed up for this raid ID:**"),
            ...others.map((raid) => raidLine(lang, raid)),
            tr(lang, "Do you want to sign off there?"),
        ].join("\n")],
        buttons: [
            { type: 2, style: 4, custom_id: confirmId("off", event.id), label: tr(lang, "Sign off there") },
            { type: 2, style: 2, custom_id: confirmId("keep", event.id), label: tr(lang, "Stay signed up") },
        ],
    });
}

/** The reason the modal starts with: the orga reads it, so it is in the language of the category. */
function defaultReason(event) {
    const lang = eventLang(event);
    const day = shortDay(event.startTime, lang);
    const build = (title) => tr(lang, "Confirmed for {title}", { title: [title, day].filter(Boolean).join(" · ") });
    const title = String(event.title || "Raid").trim();
    return build(title.slice(0, Math.max(0, MAX_NOTE - build("").length - 3))).slice(0, MAX_NOTE);
}

const labelled = (label, component) => ({ type: 18, label: String(label).slice(0, 45), component });

/** The modal: which raids (several, all ticked) and the reason (unless the category asks for none). */
function signOffModal(event, others, mode, lang) {
    const components = [];
    if (others.length > 1) {
        components.push(labelled(tr(lang, "Sign off from"), {
            type: 3, custom_id: "raids", min_values: 1, max_values: others.length, required: true,
            options: others.map((raid) => ({
                label: (raid.title || "Raid").slice(0, 100),
                description: [shortDay(raid.startTime, lang), raid.characters.join(", ")].filter(Boolean).join(" · ").slice(0, 100) || undefined,
                value: raid.id,
                default: true,
            })),
        }));
    }
    if (mode !== "none") {
        const required = mode === "required";
        components.push(labelled(required ? tr(lang, "Message to the raid lead") : tr(lang, "Message to the raid lead (optional)"), {
            type: 4, custom_id: "reason", style: 1, max_length: MAX_NOTE, required, value: defaultReason(event), ...(required ? { min_length: MIN_NOTE } : {}),
        }));
    }
    return {
        custom_id: confirmId("why", event.id) + (others.length === 1 ? `:${others[0].id}` : ""),
        title: (others.length === 1 ? tr(lang, "Sign off from {title}", { title: others[0].title || "Raid" }) : tr(lang, "Sign off")).slice(0, 45),
        components,
    };
}

/** A field of the submitted modal, `fallback` when the modal had none. */
function modalField(interaction, read, fallback) {
    try {
        return read(interaction.fields);
    } catch {
        return fallback;
    }
}

/** Sign off and turn the question into its result. */
async function signOff(interaction, event, ids, comment, lang) {
    await interaction.deferUpdate();
    const results = await signOffOthers(event, String(interaction.user.id), ids, { comment });
    const line = (r) => [`• **${plainText(r.title) || "Raid"}**`, shortWhen(r.startTime), r.error ? serviceText(lang, r.error) : ""].filter(Boolean).join(" · ");
    const done = results.filter((r) => !r.error);
    const failed = results.filter((r) => r.error);
    const parts = [];
    if (done.length) parts.push([tr(lang, "**Signed off from:**"), ...done.map(line)].join("\n"));
    if (failed.length) parts.push([tr(lang, "**Not signed off from:**"), ...failed.map(line)].join("\n"));
    if (!parts.length) parts.push(tr(lang, "You are not signed up for another raid of this kind any more."));
    return interaction.editReply(confirmedCard(event, lang, { parts }));
}

/** The buttons of the question and its modal. */
async function handleOthers(interaction, { field, eventId, otherId }, lang) {
    const uid = String(interaction.user.id);
    const event = eventStore.getEvent(eventId);
    // "Cancel" since then: an old question must not sign anybody off from the raids they may now want
    if (!event || !hasConfirmed(event, uid)) {
        return interaction.update(card({ kind: "warn", title: tr(lang, "You have not confirmed this raid any more – nothing was changed.") }));
    }
    if (field === "keep") return interaction.update(confirmedCard(event, lang, { parts: [tr(lang, "You stay signed up for the other raids.")] }));
    const mode = noteMode(event.categoryId);
    if (field === "off") {
        const others = othersOf(event, uid);
        if (!others.length) {
            return interaction.update(confirmedCard(event, lang, { parts: [tr(lang, "You are not signed up for another raid of this kind any more.")] }));
        }
        // nothing to ask: one raid, and the category wants no reason
        if (others.length === 1 && mode === "none") return signOff(interaction, event, [others[0].id], undefined, lang);
        return interaction.showModal(signOffModal(event, others, mode, lang));
    }
    const ids = otherId ? [otherId] : modalField(interaction, (f) => [...(f.getStringSelectValues("raids") || [])], []);
    const reason = mode === "none"
        ? undefined
        : modalField(interaction, (f) => String(f.getTextInputValue("reason") || ""), "").replace(/\s+/g, " ").trim();
    if (mode === "required" && reason.length < MIN_NOTE) {
        return interaction.reply(card({ kind: "warn", title: tr(lang, "Please leave a short message."), ephemeral: true }));
    }
    return signOff(interaction, event, ids, reason, lang);
}

/** Handle a click of either button — and of the question after a confirmation. */
async function handleConfirmComponent(interaction) {
    const parsed = parseConfirmId(interaction.customId);
    const { field, eventId } = parsed;
    const userId = String((interaction.user && interaction.user.id) || "");
    const lang = langOfInteraction(interaction);
    if (eventId && ["off", "why", "keep"].includes(field)) return handleOthers(interaction, parsed, lang);
    if (!eventId || !STATUS_OF_FIELD[field]) {
        return interaction.reply(card({ kind: "error", title: tr(lang, "Unknown action."), ephemeral: true }));
    }
    // Before the work: the answer waits for the edit of the message, which on WoW Forever can wait for Discord names.
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const result = await setConfirmation(eventId, userId, field);
    if (result.code) {
        const title = result.code === "not_placed" ? tr(lang, "You are not in a group in this setup.") : result.error;
        return interaction.editReply(card({ kind: "warn", title }));
    }
    if (field === "n") {
        return interaction.editReply(card({ kind: "warn", title: tr(lang, "Marked as cancelled."), text: tr(lang, "The raid lead will rebench you.") }));
    }
    const event = eventStore.getEvent(eventId);
    const others = othersOf(event, userId);
    return interaction.editReply(others.length ? questionCard(event, others, lang) : confirmedCard(event, lang));
}

module.exports = { CONFIRM_PREFIX, parseConfirmId, setConfirmation, handleConfirmComponent };
