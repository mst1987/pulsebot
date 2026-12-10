// "Invite callen": the orga pings the raiders of the raid groups of the approved
// setup in the event channel with "/w <Charakter> inv" — <Charakter> being the
// character the caller raids with, so everyone knows whom to whisper for the
// invite. One service for the raid detail (POST /api/raids/invite-call) and the
// button under the setup message in Discord (inviteCallBot.js), so both ping
// exactly the same people with the same line.
//
// Only own events: their setup is ours (setupEditor.js); a Raid-Helper event's
// raid plan lives at Raid-Helper. The raid has ceil(size / 5) groups (10 → 1–2,
// 25 → 1–5, 40 → 1–8); groups beyond them and the bench are not pinged — the
// invite goes out to the raid, the rest waits.
const eventStore = require("../../stores/events/eventStore");
const signupStore = require("../../stores/events/signupStore");
const { signupEventIdOf } = require("../../utils/raidGroup");
const discord = require("../discord/discord");
const { approvedSetupOf } = require("./setupCore");
const { fail } = require("../../web/http/apiResult");
const { instanceById } = require("../../config/gameVersions");
const { GROUP_SIZE } = require("../../utils/setup/model");

/** Groups called when the raid size is unknown (a 25-player raid). */
const DEFAULT_INVITE_GROUPS = 5;
/** A raid has at most 40 players = 8 groups. */
const MAX_GROUPS = 8;

/**
 * How many raid groups are called to the invite: groups 1 to ceil(size / 5).
 * The size is the event's own; without one the largest default size of its
 * instances; without that 5 groups.
 */
function inviteGroupsOf(event) {
    let size = Number(event && event.size) || 0;
    if (!(size > 0)) {
        size = ((event && event.instanceIds) || [])
            .map((id) => Number((instanceById(id) || {}).defaultSize) || 0)
            .reduce((a, b) => Math.max(a, b), 0);
    }
    if (!(size > 0)) return DEFAULT_INVITE_GROUPS;
    return Math.max(1, Math.min(MAX_GROUPS, Math.ceil(size / GROUP_SIZE)));
}

/** "1" for a single group, else "1–4" — the range in "Gruppe 1–4". */
function groupRange(from, to) {
    return from >= to ? String(from) : `${from}–${to}`;
}

/**
 * The character the caller raids with: their place in the approved setup (any
 * group or the bench), else the character they signed up with. "" when neither.
 */
function inviteCharacterOf(event, approved, userId) {
    const uid = String(userId || "");
    if (!uid) return "";
    const placed = [
        ...((approved && approved.groups) || []).flatMap((g) => g.slots || []),
        ...((approved && approved.bench) || []),
    ].find((s) => String(s.userId) === uid && s.character);
    if (placed) return String(placed.character);
    // a raid of a group (#811) has the signups of its first raid
    const signup = event ? signupStore.getSignup(signupEventIdOf(event), uid) : null;
    return signup && signup.character ? String(signup.character) : "";
}

/** The line everyone reads: "/w Naphfß inv". */
function inviteText(character) {
    return `/w ${character} inv`;
}

/**
 * Who would be pinged and with what — pure, nothing is posted. The caller is
 * never pinged themselves.
 * `inviteGroups` is how many groups are called (1..inviteGroups), `lastGroup`
 * the highest group of the setup with someone in it — groups above
 * inviteGroups wait with the bench.
 * @returns {{ userIds: string[], character: string, text: string, groups: number[], inviteGroups: number, lastGroup: number } | { error: object }}
 */
function invitePlan(event, userId) {
    if (!event) return fail(404, "not_found", "Event nicht gefunden.");
    if (event.status === "cancelled") return fail(400, "cancelled", "Das Event ist abgesagt — da wird niemand mehr eingeladen.");
    const approved = approvedSetupOf(event);
    if (!approved) return fail(400, "no_setup", "Für diesen Raid ist noch kein Setup freigegeben.");
    const character = inviteCharacterOf(event, approved, userId);
    if (!character) {
        return fail(400, "no_character", "Du bist für diesen Raid mit keinem Charakter angemeldet — ohne ihn weiß niemand, wen er anflüstern soll.");
    }
    const inviteGroups = inviteGroupsOf(event);
    const filled = (approved.groups || []).filter((g) => Number(g.index) >= 1 && (g.slots || []).length);
    const groups = filled
        .filter((g) => Number(g.index) <= inviteGroups)
        .sort((a, b) => a.index - b.index);
    const lastGroup = filled.reduce((max, g) => Math.max(max, Number(g.index)), 0);
    const userIds = [...new Set(groups.flatMap((g) => g.slots.map((s) => String(s.userId || ""))))]
        .filter((id) => id && id !== String(userId));
    if (!userIds.length) return fail(400, "nobody", `In Gruppe ${groupRange(1, inviteGroups)} steht niemand außer dir.`);
    return { userIds, character, text: inviteText(character), groups: groups.map((g) => g.index), inviteGroups, lastGroup };
}

/**
 * Post the invite call into the event channel and log it on the event.
 * @param {{ guildId: string, eventId: string, userId: string, byName?: string }} p
 * @returns {Promise<{ message: string, count: number, text: string, inviteGroups: number, url?: string } | { error: object }>}
 */
async function callInvite({ guildId, eventId, userId, byName = "" }) {
    const event = eventStore.getEvent(eventId);
    if (!event || (guildId && event.guildId && event.guildId !== String(guildId))) {
        return fail(404, "not_found", "Event nicht gefunden.");
    }
    const plan = invitePlan(event, userId);
    if (plan.error) return plan;
    if (!event.channelId) return fail(400, "no_channel", "Das Event hat keinen Kanal.");
    let posted;
    try {
        posted = await discord.postMissingPing(event.channelId, plan.userIds, plan.text);
    } catch (e) {
        return fail(502, "post_failed", `Konnte nicht posten: ${e.message}`);
    }
    const count = plan.userIds.length;
    eventStore.appendEventLog(event.id, { action: "invite", by: String(userId || ""), byName, detail: `${count} Raider · ${plan.text}` });
    return {
        message: `${count} Raider aus Gruppe ${groupRange(1, plan.inviteGroups)} gepingt: ${plan.text}`,
        count,
        text: plan.text,
        inviteGroups: plan.inviteGroups,
        url: posted && posted.url,
    };
}

module.exports = {
    DEFAULT_INVITE_GROUPS, inviteGroupsOf, groupRange, inviteCharacterOf, inviteText, invitePlan, callInvite,
};
