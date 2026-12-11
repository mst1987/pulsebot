// "Event verwalten" (#288): everything the orga does with an EventHelper event
// after it was created — move it, close or open the signup, sign raiders up or
// off, cancel it (and take the cancellation back), delete it. One service for the web
// (apiRoutes/events/eventManage.js) and Discord (commands/event/eventManage*.js).
//
// Three rules hold for every action:
//   * only an own event of the server the caller works on (a Raid-Helper event
//     is managed at Raid-Helper);
//   * the logic stays visible — a move is previewed first (`movePlan`: the new
//     date, the channel's new name and where that name came from, how many are
//     told), a cancellation says whom it DMs;
//   * everything is logged on the event (`eventStore.appendEventLog`): who, when,
//     what. Editing through the create dialog (eventCreate.updateEvent) logs too.
//     Deleting takes the log along, so `deleteEvent` writes who deleted what to
//     the console instead.
//
// Discord calls are best-effort after the store changed: a channel that cannot be
// renamed or a DM that does not arrive is reported, never a rolled-back action.
const { DateTime } = require("luxon");
const { ButtonBuilder, ButtonStyle } = require("discord.js");
const { card } = require("../../utils/discord/card");
const eventStore = require("../../stores/events/eventStore");
const raidGroup = require("./raidGroup");
const { isRaidPrimary, isRaidSibling } = require("../../utils/raidGroup");
const signupStore = require("../../stores/events/signupStore");
const raidplanStore = require("../../stores/raidplan/raidplanStore");
const { deleteRaidplanPost } = require("../../stores/raidplan/raidplanPostStore");
const signupService = require("../signups/signupService");
const availability = require("../signups/availability");
const profiles = require("../../stores/roster/raiderProfileStore");
const reminderStore = require("../../stores/events/reminderStore");
const seriesStore = require("../../stores/events/eventSeriesStore");
const { takesDate, withSeries } = require("./seriesDates");
const logStore = require("../../stores/loot/logStore");
const lootStore = require("../../stores/loot/lootStore");
const channelNaming = require("../discord/channelNaming");
const discordChannels = require("../discord/discordChannels");
const archiveStore = require("../../stores/discord/channelArchiveStore");
const discord = require("../discord/discord");
const { serverMemberIds } = require("../discord/members/serverMembers");
const linkCheck = require("../discord/linkCheck");
const { refreshEventMessage } = require("./eventMessage");
const { refreshSetupMessage, postOrEditSetupMessage } = require("../setup/setupMessage");
const discordEvent = require("../discord/discordEvent");
const { scheduleOverviewSync } = require("../talk/talkOverview");
// A PuG server's newest raids (docs/discord-servers.md) follow every move, cancel, reopen and delete.
const { scheduleNewestRaids } = require("../talk/newestRaids");
const { deliverUserPing, sendDms } = require("../discord/pingDelivery");
const { tr } = require("../../utils/i18n/botText");
const { getConfig } = require("../../stores/settings/settingsStore");
const { setupSummary } = require("../setup/setupEditor");
const { rulesForEvent, versionOfEvent } = require("../versions/mainVersion");
const { toRaidHelperDate, shortWhen } = require("../../utils/time");
const { SIGNUP_STATUSES } = require("../../utils/attendance");
const { str } = require("../../utils/text");
const { isSnowflake } = require("../../utils/ids");

const { TIMEZONE } = require("../../config/timezone");
const { fail } = require("../../web/http/apiResult");
const { expectedRoleIds } = require("../roster/categoryRoles");
const WEEKDAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const MIN_REASON = 3;
const MAX_REASON = 300;

/** What a log entry's action reads as. */
const ACTION_LABELS = {
    edit: "Bearbeitet",
    move: "Verschoben",
    close: "Anmeldung geschlossen",
    open: "Anmeldung geöffnet",
    add: "Raider eingetragen",
    remove: "Raider ausgetragen",
    ping: "Fehlende gepingt",
    invite: "Invite gecallt",
    cancel: "Abgesagt",
    reopen: "Absage zurückgenommen",
    series: "Von Serie angelegt",
    lock: "Anmeldung automatisch geschlossen",
    announce: "Angekündigt",
    signupEdit: "Anmeldung geändert (Orga)",
    channelGone: "Kanal in Discord gelöscht",
    channel: "Kanal neu angelegt",
    softresLinked: "Softres-Liste aus dem Kanal verknüpft",
    // a raid group (#811)
    raidAdd: "Weiterer Raid angelegt",
    raidRemove: "Weiterer Raid aufgelöst",
};

const STATUS_LABELS = {
    signed: "Dabei", tentative: "Vielleicht", late: "Spät", bench: "Ersatz", absence: "Abgemeldet",
};

/** "Do 24.09. 19:30" in Berlin time. */
function whenLabel(startTime) {
    const n = Number(startTime) || 0;
    if (!n) return "";
    const dt = DateTime.fromSeconds(n, { zone: TIMEZONE });
    return `${WEEKDAYS[dt.weekday - 1]} ${dt.toFormat("dd.MM. HH:mm")}`;
}

/** Unix seconds of a date ("2026-09-24", "24-09-2026") and "19:30" in Berlin time, or 0. */
function startTimeOf(date, time) {
    const d = toRaidHelperDate(date);
    const t = String(time || "").trim();
    if (!d || !/^\d{1,2}:\d{2}$/.test(t)) return 0;
    const dt = DateTime.fromFormat(`${d} ${t}`, "dd-MM-yyyy H:mm", { zone: TIMEZONE });
    return dt.isValid ? Math.floor(dt.toSeconds()) : 0;
}

/** The actor of an action as the log keeps it. */
function actorOf(user, byName = "") {
    return { by: str(user && user.id), byName: str(byName || (user && (user.name || user.username))) };
}

/**
 * The own event an action is about, or a failure. A Raid-Helper id, an event of
 * another server and (unless `allowCancelled`) a cancelled event are refused.
 */
function ownEvent(guildId, eventId, { allowCancelled = false } = {}) {
    const id = str(eventId);
    if (!eventStore.isOwnEventId(id)) return fail(400, "not_own_event", "Nur EventHelper-Events lassen sich hier verwalten.");
    const event = eventStore.getEvent(id);
    if (!event || (guildId && event.guildId && event.guildId !== guildId)) return fail(404, "not_found", "Event nicht gefunden.");
    if (!allowCancelled && event.status === "cancelled") return fail(409, "cancelled", "Das Event ist abgesagt.");
    return { event };
}

function log(eventId, action, actor, detail = "") {
    eventStore.appendEventLog(eventId, { action, ...actor, detail });
}

/** Signed-up raiders who hear about a move or a cancellation: everyone who did not sign off. */
function recipientsOf(eventId) {
    return signupStore.listSignups(eventId).filter((s) => s.status !== "absence");
}

/** Discord display names by user id; {} when Discord cannot tell. */
async function namesOf(guildId, userIds) {
    if (!userIds.length) return {};
    try {
        return (await discord.resolveUserNames(guildId, userIds)) || {};
    } catch {
        return {};
    }
}

async function refreshMessage(eventId) {
    let error = null;
    try {
        await refreshEventMessage(eventId);
    } catch (e) {
        error = (e && e.message) || "Die Event-Nachricht konnte nicht aktualisiert werden.";
    }
    // A posted setup (#290) is marked "Abgesagt" resp. shown again — never posted anew here.
    const setupError = await refreshSetupMessage(eventId).catch((e) => (e && e.message) || "Fehler");
    if (setupError) error = [error, `Setup-Nachricht: ${setupError}`].filter(Boolean).join(" · ");
    return error;
}

/** The current name of the event's channel: live from Discord, else the stored one. */
function channelNameOf(event) {
    try {
        const hit = (discord.listAllChannels(event.guildId) || []).find((c) => String(c.id) === String(event.channelId));
        if (hit && hit.name) return hit.name;
    } catch {
        // offline — the stored name stands in
    }
    return event.channelName || "";
}

const isoDay = (startTime) => DateTime.fromSeconds(Number(startTime), { zone: TIMEZONE }).toISODate();

/**
 * What moving the channel along means (#285's naming): the name the channel
 * gets for the new day, or why it keeps its name. A name is only rewritten
 * when it follows a rule the old day is visible in — the category's own schema
 * (and the channel still carries the old day's schema name) or its own date
 * (derived from its own name). A hand-made name is never replaced.
 */
async function channelPlan(event, startTime) {
    const current = channelNameOf(event);
    const base = { id: event.channelId, current, next: current, rename: false, label: "", detail: "", reason: "" };
    if (!event.channelId) return { ...base, reason: "Das Event hat keinen Kanal." };
    const day = isoDay(startTime);
    const oldDay = isoDay(event.startTime);
    const common = { guildId: event.guildId, categoryId: event.categoryId, instanceIds: event.instanceIds, unique: true, leaderId: event.leaderId };
    let naming;
    try {
        naming = await channelNaming.deriveChannelName({ ...common, date: day, fromEventId: event.id, excludeChannelId: event.channelId });
    } catch {
        return { ...base, reason: "Der Name ließ sich nicht ableiten — er bleibt." };
    }
    const described = { label: naming.label || "", detail: naming.detail || "" };
    if (day === oldDay) return { ...base, ...described, reason: "Gleicher Tag — der Name bleibt." };
    let follows = false;
    if (naming.source === "previous") {
        follows = String(naming.fromChannelId || "") === String(event.channelId);
    } else if (naming.source === "schema") {
        try {
            const before = await channelNaming.deriveChannelName({ ...common, date: oldDay, fromEventId: event.id, excludeChannelId: event.channelId });
            follows = before.name === current || before.baseName === channelNaming.withoutSuffix(current, event.channelSuffix);
        } catch {
            follows = false;
        }
    }
    if (!follows || !naming.name) {
        return { ...base, ...described, reason: "Im Kanalnamen ist kein Datum erkennbar — der Name bleibt." };
    }
    if (naming.name === current) return { ...base, ...described, reason: "Der Name ändert sich nicht." };
    return { ...base, ...described, next: naming.name, suffix: naming.channelSuffix || "", rename: true, placement: naming.placement || null };
}

/**
 * The preview of a move: new start, shifted deadline, the channel's name and
 * who hears about it. Nothing changes.
 * @returns {Promise<{ plan?: object, error?: object }>}
 */
async function movePlan({ guildId, eventId, date, time, now = Date.now() }) {
    const found = ownEvent(guildId, eventId);
    if (found.error) return found;
    const { event } = found;
    const startTime = startTimeOf(date, time);
    if (!startTime) return fail(400, "invalid_time", "Datum oder Uhrzeit fehlen oder sind ungültig.");
    if (startTime * 1000 <= now) return fail(400, "past", `${whenLabel(startTime)} liegt in der Vergangenheit.`);
    if (startTime === event.startTime) return fail(400, "unchanged", "Das ist schon der Termin des Events.");
    // The deadline keeps its distance to the start.
    const signupDeadline = event.signupDeadline ? startTime - (event.startTime - event.signupDeadline) : 0;
    const channel = await channelPlan(event, startTime);
    return {
        plan: {
            eventId: event.id,
            title: event.title,
            from: { startTime: event.startTime, label: whenLabel(event.startTime) },
            to: { startTime, label: whenLabel(startTime) },
            signupDeadline,
            deadlineLabel: signupDeadline ? whenLabel(signupDeadline) : "",
            channel,
            recipients: recipientsOf(event.id).length,
        },
    };
}

/**
 * Move an event: new start (the deadline keeps its distance), the channel
 * renamed as previewed (`renameChannel`), a note with mentions in the event
 * channel to everyone signed up (`notify`), the reminders armed again.
 */
async function moveEvent({ guildId, eventId, date, time, renameChannel = true, notify = true, user, byName, now = Date.now() }) {
    const planned = await movePlan({ guildId, eventId, date, time, now });
    if (planned.error) return planned;
    const { plan } = planned;
    const updated = eventStore.updateEvent(plan.eventId, { startTime: plan.to.startTime, signupDeadline: plan.signupDeadline });
    if (updated.error) return fail(400, "invalid_plan", updated.error);
    // a raid group (#811): its further raids run the same evening and move along
    raidGroup.followPrimary(updated.event);
    // A reminder sent for the old date says nothing about the new one.
    for (const kind of ["missing", "signed"]) reminderStore.clearSent(plan.eventId, kind);
    // Absences and attendances of the new day sign raiders off / up, like for a new raid (not awaited).
    void availability.applyToEvent(plan.eventId);

    let channelError = null;
    let renamed = "";
    if (renameChannel && plan.channel.rename) {
        try {
            const edited = await discordChannels.editChannel(plan.channel.id, { name: plan.channel.next });
            renamed = edited.name || plan.channel.next;
            eventStore.updateEvent(plan.eventId, { channelName: renamed, channelSuffix: plan.channel.suffix || "" });
            if (plan.channel.placement) await discordChannels.placeChannel(plan.channel.id, plan.channel.placement);
        } catch (e) {
            channelError = `Kanal nicht umbenannt: ${discordChannels.discordErrorText(e)}`;
        }
    }
    const messageError = await refreshMessage(plan.eventId);
    // The Discord event moves along (#305); a refusal is a warning, never a failed move.
    const discordEventError = discordEvent.warningOf(await discordEvent.syncForEvent(plan.eventId).catch((e) => ({ warning: (e && e.message) || "Fehler" })));

    let notified = 0;
    let notifyError = null;
    const recipients = recipientsOf(plan.eventId).map((s) => s.userId);
    if (notify && recipients.length) {
        const event = eventStore.getEvent(plan.eventId);
        const start = plan.to.startTime;
        try {
            // a note in the event channel (the event's language), a DM for whoever
            // is not on the raid's server (#894, pingDelivery)
            await deliverUserPing({
                event, userIds: recipients, guildId,
                text: (lang) => tr(lang, "📅 **{title}** has been moved: now {when} ({relative}).", { title: event.title, when: shortWhen(start), relative: `<t:${start}:R>` }),
            });
            notified = recipients.length;
        } catch (e) {
            notifyError = `Hinweis nicht gepostet: ${(e && e.message) || "unbekannter Fehler"}`;
        }
    }
    scheduleOverviewSync();
    scheduleNewestRaids();

    const detail = [
        `${plan.from.label} → ${plan.to.label}`,
        renamed ? `Kanal #${renamed}` : "",
        notified ? `${notified} benachrichtigt` : "",
    ].filter(Boolean).join(" · ");
    log(plan.eventId, "move", actorOf(user, byName), detail);

    const parts = [`Verschoben auf ${plan.to.label}`];
    if (renamed) parts.push(`Kanal heißt jetzt #${renamed}`);
    if (notified) parts.push(`${notified} Angemeldete benachrichtigt`);
    return {
        status: 200,
        body: {
            message: `${parts.join(" · ")}.`,
            event: eventStore.getEvent(plan.eventId),
            renamed, notified,
            warnings: [channelError, messageError, notifyError, discordEventError].filter(Boolean),
        },
    };
}

/** Close (`open: false`) or open the signup. Members may still sign off while it is closed. */
async function setSignupsOpen({ guildId, eventId, open, user, byName }) {
    const found = ownEvent(guildId, eventId);
    if (found.error) return found;
    const close = open !== true;
    if (found.event.signupsClosed === close) {
        return fail(409, "unchanged", close ? "Die Anmeldung ist schon geschlossen." : "Die Anmeldung ist schon offen.");
    }
    const event = eventStore.setEventState(found.event.id, { signupsClosed: close });
    const messageError = await refreshMessage(event.id);
    log(event.id, close ? "close" : "open", actorOf(user, byName));
    return {
        status: 200,
        body: {
            message: close ? "Anmeldung geschlossen — Abmelden geht weiter." : "Anmeldung wieder offen.",
            event: eventStore.getEvent(event.id),
            warnings: [messageError].filter(Boolean),
        },
    };
}

/**
 * Sign a raider up as the orga (`byOrga`: deadline, start of the window and the
 * closed signup do not apply). A character the raider's profile does not have
 * yet — or a spec it lacks — is added to the profile first, the way the Discord
 * signup does it for a new raider.
 *
 * `alternates` (#293, optional): further `{ character, spec }` the raider "kann
 * auch mit", in priority order after `character` — each goes through the same
 * profile check. Without it an existing signup keeps its alternates.
 */
async function addRaider({ guildId, eventId, userId, character, spec, alternates, status = "signed", comment, user, byName, keepProfiles = false }) {
    const found = ownEvent(guildId, eventId);
    if (found.error) return found;
    const uid = str(userId);
    if (!isSnowflake(uid)) return fail(400, "bad_request", "Kein Raider gewählt.");
    const name = str(character);
    if (!name) return fail(400, "character", "Bitte einen Charakter angeben.");
    if (!SIGNUP_STATUSES.includes(status)) return fail(400, "status", `Unbekannter Anmeldestatus „${status}“.`);
    const info = profiles.specInfo(spec);
    if (!info) return fail(400, "spec", "Bitte eine Spezialisierung wählen.");
    const extra = Array.isArray(alternates) ? alternates.filter((a) => a && str(a.character)) : null;
    // The category's limit, checked before anything lands in the profile (the service checks again).
    const maxCharacters = signupService.maxCharactersFor(found.event);
    const requested = [{ character: name }, ...(extra || []).map((a) => ({ character: str(a.character) }))];
    if (extra && signupService.exceedsCharacterLimit(requested, signupStore.getSignup(found.event.id, uid), maxCharacters)) {
        return fail(400, "characters", signupService.characterLimitError(maxCharacters));
    }

    let profileChanged = false;
    // A character of the event's game version (#543) — a missing one is added in that version.
    const versionId = versionOfEvent(found.event);
    /** The character in the raider's profile with this spec — added when missing. */
    const ensure = (charName, specInfo) => {
        const existing = signupService.findCharacter(profiles.getProfile(uid), charName, versionId);
        if (existing && existing.className === specInfo.classId && existing.specs.some((s) => s.key === specInfo.key)) return null;
        if (existing && existing.className !== specInfo.classId) {
            return fail(400, "spec", `${existing.name} ist im Profil ${existing.className} — die Spec passt nicht.`);
        }
        // a holder of only the rank (#1072) signs up what exists: a profile is global, not theirs to change
        if (keepProfiles && uid !== str(user && user.id)) {
            return fail(400, "character", `${charName} steht mit dieser Spec nicht im Profil. Nur vorhandene Charaktere lassen sich eintragen.`);
        }
        const added = profiles.addCharacter(uid, { name: charName, className: specInfo.classId, specs: [{ key: specInfo.key }], source: "manual", versionId });
        if (added.error) return fail(400, "character", added.error);
        profileChanged = true;
        return null;
    };
    const wanted = [{ character: name, info }];
    for (const a of extra || []) {
        const altInfo = profiles.specInfo(a.spec);
        if (!altInfo) return fail(400, "spec", `Für ${str(a.character)} fehlt die Spezialisierung.`);
        wanted.push({ character: str(a.character), info: altInfo });
    }
    for (const w of wanted) {
        const refused = ensure(w.character, w.info);
        if (refused) return refused;
    }
    const input = extra
        ? { characters: wanted.map((w) => ({ character: w.character, spec: w.info.key })), status, comment }
        : { character: name, spec: info.key, status, comment };
    const result = await signupService.submitSignup(found.event.id, uid, input, { byOrga: true, actorId: str(user && user.id) });
    if (result.error) return fail(signupService.httpStatusFor(result.code), result.code, result.error);
    const who = result.signup.character || name;
    log(found.event.id, "add", actorOf(user, byName), `${who} · ${info.label} · ${STATUS_LABELS[status] || status}${profileChanged ? " · ins Profil übernommen" : ""}`);
    return {
        status: 200,
        body: {
            message: `${who} eingetragen (${STATUS_LABELS[status] || status}).${profileChanged ? " Der Charakter steht jetzt auch im Profil." : ""}`,
            signup: result.signup,
            profileChanged,
        },
    };
}

/** Take a raider's signup off the event entirely. */
async function removeRaider({ guildId, eventId, userId, user, byName }) {
    const found = ownEvent(guildId, eventId, { allowCancelled: true });
    if (found.error) return found;
    const uid = str(userId);
    const signup = signupStore.getSignup(found.event.id, uid);
    if (!signup) return fail(404, "not_signed_up", "Dieser Raider ist nicht eingetragen.");
    signupStore.removeSignup(found.event.id, uid);
    const who = signup.character || uid;
    log(found.event.id, "remove", actorOf(user, byName), who);
    return { status: 200, body: { message: `${who} ausgetragen.` } };
}

/** The start as the card's fact: short date and time. */
function startFacts(event, lang) {
    const start = Number(event.startTime) || 0;
    return start ? [[tr(lang, "Start"), `<t:${start}:d> <t:${start}:t>`]] : [];
}

/** The DM a raider gets when an event is cancelled, in their language: a warn card, the channel as a button. */
function cancelDm(event, reason, guildId, lang = "de") {
    const url = linkCheck.channelLink(guildId, event.channelId);
    return card({
        kind: "warn",
        title: tr(lang, "{title} has been cancelled", { title: event.title }),
        text: tr(lang, "Reason: {reason}", { reason }),
        facts: startFacts(event, lang),
        buttons: url ? [new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(tr(lang, "Go to the raid channel")).setURL(url)] : [],
    });
}

/** The archive category of a server, or "" when none is set (Kanäle → Archiv). */
function archiveCategoryOf(guildId) {
    try {
        return str(archiveStore.getChannelConfig(guildId).archiveCategoryId);
    } catch {
        return "";
    }
}

/**
 * Cancel an event: nobody can sign up any more, the message says ABGESAGT with
 * the reason, everyone signed up gets a DM (`notify`), the channel optionally
 * goes into the archive. Reminders and the automatic setup proposal skip it,
 * the talk overview strikes it through.
 */
async function cancelEvent({ guildId, eventId, reason, archiveChannel = false, notify = true, user, byName, now = Date.now() }) {
    const found = ownEvent(guildId, eventId);
    if (found.error) return found;
    const text = str(reason).replace(/\s+/g, " ").slice(0, MAX_REASON);
    if (text.length < MIN_REASON) return fail(400, "reason", "Bitte einen Grund angeben — er geht an alle Angemeldeten.");
    const archiveId = archiveChannel ? archiveCategoryOf(found.event.guildId || guildId) : "";
    if (archiveChannel && !archiveId) return fail(400, "no_archive", "Für diesen Server ist keine Archiv-Kategorie festgelegt (Kanäle → Archiv).");

    const actor = actorOf(user, byName);
    const cancel = { reason: text, at: now, by: actor.by, byName: actor.byName, archived: false };
    let event = eventStore.setEventState(found.event.id, { status: "cancelled", signupsClosed: true, cancel });
    const messageError = await refreshMessage(event.id);
    // The Discord event is called off too — an event still listed for a raid
    // that is not happening is worse than none (#305).
    const discordEventError = discordEvent.warningOf(await discordEvent.cancelForEvent(event.id).catch((e) => ({ warning: (e && e.message) || "Fehler" })));

    let dm = { sent: [], failed: [] };
    const recipients = recipientsOf(event.id).map((s) => s.userId);
    if (notify && recipients.length) {
        try {
            dm = await sendDms(recipients, (lang) => cancelDm(event, text, event.guildId || guildId, lang));
        } catch (e) {
            dm = { sent: [], failed: recipients, error: (e && e.message) || "Bot nicht verbunden." };
        }
    }

    let archiveError = null;
    if (archiveId && event.channelId) {
        try {
            const moved = await discordChannels.archiveChannel(event.channelId, archiveId);
            archiveStore.recordArchived({ ...moved, guildId: moved.guildId || event.guildId, channelId: moved.id, by: actor.by, byName: actor.byName, at: now });
            event = eventStore.setEventState(event.id, { cancel: { ...cancel, archived: true } });
        } catch (e) {
            archiveError = `Kanal nicht archiviert: ${discordChannels.discordErrorText(e)}`;
        }
    }
    scheduleOverviewSync();
    scheduleNewestRaids();

    const archived = !!(event.cancel && event.cancel.archived);
    log(event.id, "cancel", actor, [
        `Grund: ${text}`,
        dm.sent.length ? `${dm.sent.length} DMs` : "",
        dm.failed.length ? `${dm.failed.length} DMs fehlgeschlagen` : "",
        archived ? "Kanal archiviert" : "",
    ].filter(Boolean).join(" · "));

    const parts = ["Event abgesagt"];
    if (dm.sent.length) parts.push(`${dm.sent.length} per DM informiert`);
    if (archived) parts.push("Kanal im Archiv");
    return {
        status: 200,
        body: {
            message: `${parts.join(" · ")}.`,
            event: eventStore.getEvent(event.id),
            dm: { sent: dm.sent.length, failed: dm.failed.length },
            archived,
            warnings: [
                messageError,
                dm.failed.length ? `${dm.failed.length} ${dm.failed.length === 1 ? "DM kam" : "DMs kamen"} nicht an (DMs geschlossen?)` : "",
                archiveError,
                discordEventError,
            ].filter(Boolean),
        },
    };
}

/** Take a cancellation back: the event is open for signups again. An archived channel stays in the archive. */
async function reopenEvent({ guildId, eventId, user, byName }) {
    const found = ownEvent(guildId, eventId, { allowCancelled: true });
    if (found.error) return found;
    if (found.event.status !== "cancelled") return fail(409, "unchanged", "Das Event ist nicht abgesagt.");
    const wasArchived = !!(found.event.cancel && found.event.cancel.archived);
    const event = eventStore.setEventState(found.event.id, { status: "active", signupsClosed: false, cancel: null });
    // While cancelled the raid was skipped by every absence and attendance — catch up now (not awaited).
    void availability.applyToEvent(event.id);
    const messageError = await refreshMessage(event.id);
    // A cancelled Discord event cannot be revived — a new one is created (#305).
    const discordEventError = discordEvent.warningOf(await discordEvent.reopenForEvent(event.id).catch((e) => ({ warning: (e && e.message) || "Fehler" })));
    scheduleOverviewSync();
    scheduleNewestRaids();
    log(event.id, "reopen", actorOf(user, byName));
    return {
        status: 200,
        body: {
            message: `Absage zurückgenommen — Anmeldung wieder offen.${wasArchived ? " Der Kanal liegt noch im Archiv (Kanäle)." : ""}`,
            event: eventStore.getEvent(event.id),
            warnings: [messageError, discordEventError].filter(Boolean),
        },
    };
}

// ---- Löschen ---------------------------------------------------------------

/** Discord's "this is gone already": unknown message / unknown channel. */
const isGone = (e) => !!(e && (e.code === 10008 || e.code === 10003 || /unknown (message|channel)/i.test(e.message || "")));

/** Delete one bot message; a message that is already gone counts as deleted. Throws on anything else. */
async function deleteMessage(where) {
    if (!where || !where.messageId || !where.channelId) return false;
    if (!discord.isOnline()) throw new Error("Bot nicht verbunden.");
    try {
        const channel = await discord.fetchTextChannel(where.channelId);
        const message = await channel.messages.fetch(where.messageId);
        await message.delete();
        return true;
    } catch (e) {
        if (isGone(e) || (e && e.code === "channel_not_found")) return false;
        throw e;
    }
}

/**
 * What deleting an event takes along and what stays: its signups (and with them
 * the attendance of a raid that already started), the posted messages — while
 * linked logs and imported loot keep their own copy of the raid's name and stay.
 * Pure over the stores; nothing changes.
 */
function deletionInfo(event, now = Date.now()) {
    const signups = signupStore.listSignups(event.id);
    const started = (Number(event.startTime) || 0) * 1000 <= now;
    const cancelled = event.status === "cancelled";
    let logs = 0;
    let loot = 0;
    try {
        logs = logStore.listLogsForEvent(event.id).length;
        loot = lootStore.listByEvent(event.id).length;
    } catch {
        // counts are a hint only
    }
    return {
        started,
        cancelled,
        signups: signups.length,
        recipients: signups.filter((s) => s.status !== "absence").length,
        messages: (event.message && event.message.messageId ? 1 : 0) + (event.setupPost && event.setupPost.messageId ? 1 : 0),
        logs,
        loot,
        // A DM only makes sense for a raid that is still ahead and was not called off already.
        canNotify: !started && !cancelled,
    };
}

/** The DM a raider gets when an event they signed up for is deleted (only on request), in their language. */
function deleteDm(event, lang = "de") {
    return card({
        kind: "warn",
        title: tr(lang, "{title} will not take place", { title: event.title }),
        text: tr(lang, "The event has been removed."),
        facts: startFacts(event, lang),
    });
}

/**
 * A series (#289) must never create a deleted date anew: its run mark becomes
 * `deleted` — for the series that made this event, else for every series of the
 * category whose date it stood for (`takesDate`: a hand-made raid of the series'
 * leader or of nobody). Another leader's raid leaves the date free, as it did
 * before, and a mark that belongs to another event of that day stays as it is.
 */
function markSeriesDeleted(event, actor, now) {
    const categoryId = str(event.categoryId);
    if (!categoryId || !event.startTime) return false;
    const date = isoDay(event.startTime);
    const row = withSeries(event, event);
    const ids = new Set([
        ...seriesStore.seriesOfCategory(categoryId).map((s) => s.id),
        // a deleted series keeps its marks, for a new one to take over
        ...Object.keys(seriesStore.listRuns()).filter((id) => seriesStore.categoryOfSeries(id) === categoryId),
    ]);
    const marked = [...ids].filter((id) => {
        const mark = seriesStore.getRuns(id)[date];
        if (mark && mark.eventId) return mark.eventId === event.id;
        const series = seriesStore.getSeries(id);
        return !!series && takesDate(series, row);
    });
    for (const id of marked) {
        seriesStore.setRun(id, date, { status: "deleted", at: now, eventId: event.id, error: "", deletedBy: actor.byName || actor.by });
    }
    return marked.length > 0;
}

/**
 * Delete an own event for good: the event, its signups, its reminder marks, the
 * signup and setup messages in Discord (best-effort), a series date stays taken.
 * A raid that already started needs `confirmStarted` — its signups are its
 * attendance. Optionally the channel goes into the archive (never deleted) and,
 * for a raid still ahead that was not cancelled, the signed-up raiders get a DM
 * (`notify`, off by default: mostly test or mistaken events are deleted).
 * Linked logs and loot are left alone; they carry the raid's name themselves.
 */
async function deleteEvent({ guildId, eventId, archiveChannel = false, notify = false, confirmStarted = false, user, byName, now = Date.now() }) {
    const found = ownEvent(guildId, eventId, { allowCancelled: true });
    if (found.error) return found;
    const { event } = found;
    // a raid group (#811): the first raid carries the signup of every raid — it goes last
    if (isRaidPrimary(event) && raidGroup.groupEvents(event).length > 1) {
        return fail(409, "raid_group", "Dieser Raid trägt die Anmeldung seiner weiteren Raids – erst die weiteren Raids löschen oder im Setup auflösen.");
    }
    const info = deletionInfo(event, now);
    if (info.started && !confirmStarted) {
        return fail(409, "started", `Der Raid hat schon begonnen — mit dem Event gehen ${info.signups} ${info.signups === 1 ? "Anmeldung" : "Anmeldungen"} und die Anwesenheit verloren. Bitte bestätigen.`);
    }
    const archiveId = archiveChannel ? archiveCategoryOf(event.guildId || guildId) : "";
    if (archiveChannel && !archiveId) return fail(400, "no_archive", "Für diesen Server ist keine Archiv-Kategorie festgelegt (Kanäle → Archiv).");

    const actor = actorOf(user, byName);
    const recipients = recipientsOf(event.id).map((s) => s.userId);

    // The stores first: a sync that runs meanwhile finds no event and posts nothing.
    eventStore.deleteEvent(event.id);
    // a further raid of a group (#811): the others close up, the last one gone ends the group
    if (isRaidSibling(event)) raidGroup.closeUp(raidGroup.primaryOf(event), event.id);
    signupStore.deleteEventSignups(event.id);
    reminderStore.clearEvent(event.id);
    raidplanStore.deletePlan(event.id);
    deleteRaidplanPost(event.id);
    const seriesMarked = markSeriesDeleted(event, actor, now);

    const warnings = [];
    // The Discord event goes with it (#305) — the store no longer knows the
    // event, so the record is only read, never written back.
    const discordEventWarning = discordEvent.warningOf(await discordEvent.deleteForEvent(event, { store: false }).catch((e) => ({ warning: (e && e.message) || "Fehler" })));
    if (discordEventWarning) warnings.push(discordEventWarning);
    let messagesDeleted = 0;
    for (const [label, where] of [["Anmelde-Nachricht", event.message], ["Setup-Nachricht", event.setupPost]]) {
        if (!where || !where.messageId) continue;
        try {
            if (await deleteMessage(where)) messagesDeleted += 1;
        } catch (e) {
            warnings.push(`${label} nicht gelöscht: ${discordChannels.discordErrorText(e)}`);
        }
    }

    let dm = { sent: [], failed: [] };
    if (notify && info.canNotify && recipients.length) {
        try {
            dm = await sendDms(recipients, (lang) => deleteDm(event, lang));
        } catch (e) {
            dm = { sent: [], failed: recipients, error: (e && e.message) || "Bot nicht verbunden." };
        }
        if (dm.failed.length) warnings.push(`${dm.failed.length} ${dm.failed.length === 1 ? "DM kam" : "DMs kamen"} nicht an (DMs geschlossen?)`);
    }

    let archived = false;
    if (archiveId && event.channelId) {
        try {
            const moved = await discordChannels.archiveChannel(event.channelId, archiveId);
            archiveStore.recordArchived({ ...moved, guildId: moved.guildId || event.guildId, channelId: moved.id, by: actor.by, byName: actor.byName, at: now });
            archived = true;
        } catch (e) {
            warnings.push(`Kanal nicht archiviert: ${discordChannels.discordErrorText(e)}`);
        }
    }
    scheduleOverviewSync();
    scheduleNewestRaids();

    // The event's own log went with it — the console keeps who deleted what.
    console.log(`[eventManage] Event ${event.id} „${event.title}“ (${whenLabel(event.startTime)}) gelöscht von ${actor.byName || "?"} (${actor.by || "?"}) · ${[
        `${info.signups} Anmeldungen`,
        messagesDeleted ? `${messagesDeleted} Nachrichten` : "",
        dm.sent.length ? `${dm.sent.length} DMs` : "",
        archived ? "Kanal archiviert" : "",
        seriesMarked ? "Serientermin gesperrt" : "",
    ].filter(Boolean).join(" · ")}`);

    const parts = [`„${event.title}“ gelöscht`];
    if (info.signups) parts.push(`${info.signups} ${info.signups === 1 ? "Anmeldung" : "Anmeldungen"} entfernt`);
    if (dm.sent.length) parts.push(`${dm.sent.length} per DM informiert`);
    if (archived) parts.push("Kanal im Archiv");
    return {
        status: 200,
        body: {
            message: `${parts.join(" · ")}.`,
            deleted: { eventId: event.id, signups: info.signups, messages: messagesDeleted },
            dm: { sent: dm.sent.length, failed: dm.failed.length },
            archived,
            seriesMarked,
            warnings,
        },
    };
}

/** An event's log for display, newest first. */
function logView(event) {
    return [...(event.log || [])].reverse().map((e) => ({ ...e, label: ACTION_LABELS[e.action] || e.action }));
}

/**
 * What the manage menu shows about an event: state, counts, who would be told,
 * whether an archive exists, the setup state and the log.
 */
async function manageInfo({ guildId, eventId, now = Date.now() }) {
    const found = ownEvent(guildId, eventId, { allowCancelled: true });
    if (found.error) return found;
    const { event } = found;
    const signups = signupStore.listSignups(event.id);
    const names = await namesOf(event.guildId || guildId, signups.map((s) => s.userId));
    const counts = signupService.roleCounts(event, signups);
    const archiveId = archiveCategoryOf(event.guildId || guildId);
    const win = signupService.signupWindow(event, now);
    return {
        status: 200,
        body: {
            event: {
                id: event.id, title: event.title, startTime: event.startTime, when: whenLabel(event.startTime),
                signupDeadline: event.signupDeadline, status: event.status, signupsClosed: event.signupsClosed,
                cancel: event.cancel, channelId: event.channelId, channelName: channelNameOf(event), categoryId: event.categoryId,
            },
            started: win.started,
            counts: { attending: counts.attending, accounts: counts.accounts, size: counts.size, tentative: counts.tentative, bench: counts.bench, absence: counts.absence },
            recipients: signups.filter((s) => s.status !== "absence").map((s) => ({
                userId: s.userId, name: names[s.userId] || "", character: s.character, status: s.status,
            })),
            archive: { configured: !!archiveId },
            setup: setupSummary(event),
            log: logView(event),
            deletion: deletionInfo(event, now),
        },
    };
}

/**
 * Who the "Raider eintragen" dialog offers: every raider with a profile, the
 * holders of the category's raider roles (best-effort) and whoever is signed
 * up — each with their profile characters — plus the rule set's classes, so a
 * character that is not in any profile yet can be typed in.
 *
 * `ownServerOnly` (#1072, a holder of only the server-admin rank): the profiles of
 * the server's members and of whoever is signed up, not of every account. Without
 * a provable member list only those signed up.
 *
 * `visibleIds` (#1077, the orga of a server): the profiles of only these accounts; the
 * route gets the set from services/characters/profileVisibility.js. Without either
 * option (a full admin) every profile is offered.
 */
async function raiderCandidates({ guildId, eventId, ownServerOnly = false, visibleIds = null }) {
    const found = ownEvent(guildId, eventId, { allowCancelled: true });
    if (found.error) return found;
    const { event } = found;
    const rules = rulesForEvent(event);
    const specOf = (key) => {
        const info = profiles.specInfo(key);
        return info ? { key: info.key, label: info.label, role: info.role, icon: info.icon || "" } : null;
    };
    const byId = new Map();
    const add = (userId, name) => {
        const id = str(userId);
        if (!isSnowflake(id)) return null;
        const row = byId.get(id) || { userId: id, name: "", characters: [], signup: null };
        if (name && !row.name) row.name = name;
        byId.set(id, row);
        return row;
    };
    const signups = signupStore.listSignups(event.id);
    let shown = visibleIds;
    if (ownServerOnly) {
        const members = await serverMemberIds(event.guildId || guildId);
        shown = new Set([...(members || []), ...signups.map((s) => str(s.userId))]);
    }
    for (const p of profiles.listProfiles()) {
        if (shown && !shown.has(str(p.userId))) continue;
        const row = add(p.userId, p.name);
        if (!row) continue;
        row.characters = profiles.charactersOfVersion(p, versionOfEvent(event)).map((c) => ({
            // in the raider's own order — the first is the one to suggest (there is no main)
            key: c.key, name: c.name, className: c.className, specs: c.specs.map((s) => specOf(s.key)).filter(Boolean),
        }));
    }
    const roleIds = expectedRoleIds(event.categoryId, getConfig(), { versionId: versionOfEvent(event) });
    if (roleIds.length) {
        try {
            const { members = [] } = (await discord.listMembersWithRoles(event.guildId || guildId, roleIds)) || {};
            for (const m of members) add(m.id, m.displayName || m.username || "");
        } catch {
            // the member list is a convenience; profiles and signups still come
        }
    }
    for (const s of signups) {
        const row = add(s.userId, "");
        if (row) row.signup = { character: s.character, spec: s.spec, status: s.status };
    }
    const missingNames = [...byId.values()].filter((r) => !r.name).map((r) => r.userId);
    if (missingNames.length) {
        const names = await namesOf(event.guildId || guildId, missingNames);
        for (const id of missingNames) byId.get(id).name = names[id] || "";
    }
    const raiders = [...byId.values()].sort((a, b) => (a.name || a.userId).localeCompare(b.name || b.userId, "de"));
    return {
        status: 200,
        body: {
            raiders,
            classes: rules.classes.map((c) => ({
                id: c.id, label: c.label, color: c.color, icon: c.icon,
                specs: c.specs.map((s) => ({ key: s.key, label: s.label, role: s.role, icon: s.icon || "" })),
            })),
        },
    };
}

/**
 * "Kanal neu anlegen" (#537): the event's Discord channel was deleted. A new
 * one is made the way every event channel is made (#285, channelNaming): named
 * like the category's previous event channels (else its schema), a copy of
 * the template channel or the latest event channel of the category (else a
 * plain channel with the category's rights), placed by date — in the event's
 * category. The event then carries it, the signup message (and a posted
 * setup) are posted into it, the Discord event and the overviews follow.
 * Refused while the old channel still exists or nothing is known (bot offline).
 */
async function recreateChannel({ guildId, eventId, user, byName }) {
    const found = ownEvent(guildId, eventId);
    if (found.error) return found;
    const event = found.event;
    const gid = event.guildId || guildId;
    const state = await linkCheck.checkChannel(gid, event.channelId);
    if (state === "ok") return fail(409, "channel_exists", "Der Kanal des Events existiert noch.");
    if (state === "unknown") return fail(503, "bot_offline", "Der Bot ist nicht verbunden – ob der Kanal fehlt, lässt sich gerade nicht prüfen.");

    let naming;
    try {
        naming = await channelNaming.deriveChannelName({
            guildId: gid, categoryId: event.categoryId, date: isoDay(event.startTime), instanceIds: event.instanceIds,
            excludeChannelId: event.channelId, unique: true, leaderId: event.leaderId,
        });
    } catch {
        naming = null;
    }
    const name = (naming && naming.name) || event.channelName || "raid";
    const categoryOk = !!event.categoryId && (discord.listCategories(gid) || []).some((c) => String(c.id) === String(event.categoryId));
    let created;
    try {
        created = await discordChannels.createFromTemplate(gid, {
            name,
            parentId: categoryOk ? event.categoryId : "",
            templateChannelId: (naming && naming.templateChannelId) || "",
            ...((naming && naming.placement) || {}),
        });
    } catch (e) {
        return fail(400, "create_failed", `Kanal konnte nicht angelegt werden: ${discordChannels.discordErrorText(e)}`);
    }
    linkCheck.channelCreated(created.id);
    const oldName = event.channelName || event.channelId;
    eventStore.updateEvent(event.id, {
        channelId: created.id, channelName: created.name || name, channelSuffix: (naming && naming.channelSuffix) || "",
    });
    // The old message went with the old channel: the redraw posts it anew.
    eventStore.setEventMessage(event.id, null);
    deleteRaidplanPost(event.id);
    const warnings = [];
    if (!categoryOk) warnings.push("Die Kategorie des Events gibt es nicht mehr – der Kanal steht ohne Kategorie.");
    try {
        await refreshEventMessage(event.id);
    } catch (e) {
        warnings.push(`Anmelde-Nachricht: ${(e && e.message) || "nicht gepostet"}`);
    }
    const post = eventStore.getEvent(event.id).setupPost;
    if (post && post.messageId) {
        eventStore.setEventSetupPost(event.id, { channelId: "", messageId: "" });
        const setup = await postOrEditSetupMessage(event.id).catch((e) => ({ error: (e && e.message) || "Fehler" }));
        if (setup && setup.error) warnings.push(`Setup-Nachricht: ${setup.error}`);
    }
    const dEvent = discordEvent.warningOf(await discordEvent.syncForEvent(event.id).catch((e) => ({ warning: (e && e.message) || "Fehler" })));
    if (dEvent) warnings.push(dEvent);
    scheduleOverviewSync({ delayMs: 500 });
    log(event.id, "channel", actorOf(user, byName), `#${oldName} → #${created.name || name}`);
    return {
        status: 200,
        body: {
            message: `Kanal #${created.name || name} angelegt, Anmelde-Nachricht gepostet.`,
            channelId: created.id, channelName: created.name || name,
            ...(warnings.length ? { warnings } : {}),
        },
    };
}

/** Where the setup editor of an event opens in the web. */
function setupPath(eventId) {
    return `/raids/detail?event=${encodeURIComponent(eventId)}&tab=setup`;
}

module.exports = {
    STATUS_LABELS, whenLabel, ownEvent, movePlan, moveEvent, setSignupsOpen, addRaider, removeRaider, cancelEvent, reopenEvent, deleteEvent,
    deletionInfo, manageInfo, raiderCandidates, logView, setupPath, recreateChannel,
};
