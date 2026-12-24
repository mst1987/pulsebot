// JSON API of the setup editor's raider panel: what the raider wears, and how it went lately.
//
//   GET /api/raids/setup/gear?event=<id>&user=<userId>&character=<name>&spec=<Class-Spec>
//       raids write (like the editor itself, the orga of the category included):
//       the armory's gear and numbers of a character - only of somebody who is
//       signed up for this raid, so the route is no way to look up any name.
//
// A name the armory does not know is the answer, not an error (`state`,
// services/characters/characterArmory.js). `profileKey` is the character in the
// raider's profile, "" when it only stands in the signup: setting the name right
// goes through /api/characters/* (apiRoutes/roster/characters.js) with that key.
// `enchants` is the enchant check for the spec the raider plays here (services/characters/gearEnchants.js),
// null where the version has no enchant data.
//
//   GET /api/raids/setup/history?event=<id>&user=<userId>&character=<name>
//       the same right and the same raiders: the last raid nights, the character's last loot
//       (`null` without read access to the loot) and the sign-offs shortly before a raid (`null`
//       without the right to the Vermerke in short) - services/setup/raiderHistory.js; `canEdit`: whether
//       the caller may set the raider's nights by hand (attendanceAccess, the raid's category and version) -
//       the panel then opens the attendance menu on each night, the open ones ("Nicht im Log") first of all
//
//   GET /api/raids/setup/logs?event=<id>
//       the same right, everybody signed up at once: `logs` = the boss row of the tooltip and the panel
//       (services/setup/raiderLogs.js; null for a raid without bosses or without a Warcraft Logs site),
//       `busy` = values are being fetched right now, so asking again in a moment brings more
const { ok, error } = require("../../http/apiResponse");
const { withUser } = require("../../http/apiHandler");
const { getEvent, isOwnEventId } = require("../../../stores/events/eventStore");
const signupStore = require("../../../stores/events/signupStore");
const profiles = require("../../../stores/roster/raiderProfileStore");
const { signupEventIdOf } = require("../../../utils/raidGroup");
const { signupCharacters } = require("../../../utils/setup/model");
const { versionOfEvent } = require("../../../services/versions/mainVersion");
const { characterSheet } = require("../../../services/characters/characterArmory");
const { gearEnchants } = require("../../../services/characters/gearEnchants");
const { raiderHistory } = require("../../../services/setup/raiderHistory");
const { raiderLogs } = require("../../../services/setup/raiderLogs");
const { wantRaid } = require("../../../services/logcheck/raiderLogsFetch");
const { maySeeShort } = require("../../../services/vermerke/vermerkeAccess");
const { userCanAny } = require("../../../config/permissions");
const { canEditAttendance } = require("../../../services/characters/attendanceAccess");
const { setupAttendance } = require("../../setup/setupAttendance");
const { str } = require("../../../utils/text");

const sameName = (a, b) => !!profiles.nameKey(a) && profiles.nameKey(a) === profiles.nameKey(b);

/** Whether the raider plays this character here: one of the signup, or the one the stored setup shows. */
function playsHere(event, userId, character) {
    const signup = signupStore.getSignup(signupEventIdOf(event), userId);
    if (!signup) return false;
    if (signupCharacters(signup).some((c) => sameName(c.character, character))) return true;
    const setup = event.setup || {};
    const people = [...(setup.groups || []).flatMap((g) => g.slots || []), ...(setup.bench || []), ...(setup.pool || [])];
    return people.some((p) => str(p.userId) === userId && sameName(p.character, character));
}

/** The raid and the raider a request names, or null with the answer already sent. */
function askedFor(res, url) {
    const id = str(url.searchParams.get("event"));
    const event = isOwnEventId(id) ? getEvent(id) : null;
    const userId = str(url.searchParams.get("user"));
    const character = str(url.searchParams.get("character"));
    if (event && character && playsHere(event, userId, character)) return { event, userId, character };
    if (event) error(res, 404, "not_signed_up", "Dieser Charakter ist hier nicht angemeldet.");
    else error(res, 404, "not_found", "Event nicht gefunden.");
    return null;
}

const OF_THE_RAID = { orgaScoped: (body, query) => query.get("event"), write: "raids" };

/** GET /api/raids/setup/gear */
const getSetupGear = withUser(OF_THE_RAID, async ({ res, url }) => {
    const asked = askedFor(res, url);
    if (!asked) return;
    const { event, userId, character } = asked;
    const versionId = versionOfEvent(event);
    const own = profiles.findCharacter(profiles.getProfile(userId), character, versionId);
    const sheet = await characterSheet(character, versionId, { realm: own ? own.realm : "", guildId: event.guildId });
    const spec = str(url.searchParams.get("spec")).slice(0, 40);
    ok(res, { userId, character, spec, versionId, profileKey: own ? own.key : "", ...sheet, enchants: gearEnchants(sheet.gear, versionId, spec) });
});

const NIGHTS_TTL_MS = 60 * 1000;
/** The last raid's attendance: it is worked out for everybody at once, and the orga opens one raider after the other. */
let nights = { eventId: "", until: 0, byUser: {} };
const forgetNights = () => { nights = { eventId: "", until: 0, byUser: {} }; };

/** A failing read of the attendance never costs the rest of the panel. */
function attendanceOf(event, userId) {
    if (nights.eventId !== event.id || nights.until < Date.now()) {
        try {
            nights = { eventId: event.id, until: Date.now() + NIGHTS_TTL_MS, byUser: setupAttendance([event], { nights: true }) };
        } catch {
            return null;
        }
    }
    return nights.byUser[userId] || null;
}

/** GET /api/raids/setup/history */
const getSetupHistory = withUser(OF_THE_RAID, async ({ req, res, url, user }) => {
    const asked = askedFor(res, url);
    if (!asked) return;
    const { event, userId, character } = asked;
    ok(res, {
        userId, character,
        ...raiderHistory(event, { userId, character }, {
            attendance: attendanceOf(event, userId),
            loot: userCanAny(user, ["history", "loot"], "read"),
            signoffs: await maySeeShort(user, event.guildId, { req }),
        }),
        canEdit: await canEditAttendance(user, str(event.categoryId), { versionId: versionOfEvent(event) }),
    });
});

/** GET /api/raids/setup/logs */
const getSetupLogs = withUser(OF_THE_RAID, async ({ res, url }) => {
    const id = str(url.searchParams.get("event"));
    const event = isOwnEventId(id) ? getEvent(id) : null;
    if (!event) return error(res, 404, "not_found", "Event nicht gefunden.");
    const logs = raiderLogs(event);
    ok(res, { logs, busy: !!logs && wantRaid(event) });
});

/** The routes of this module: the router dispatches on them, apiAccess.js gates on their area (docs/web-admin.md). */
const routes = [
    { method: "GET", path: "/api/raids/setup/gear", handler: getSetupGear, area: "raids" },
    { method: "GET", path: "/api/raids/setup/history", handler: getSetupHistory, area: "raids" },
    { method: "GET", path: "/api/raids/setup/logs", handler: getSetupLogs, area: "raids" },
];

module.exports = { getSetupGear, getSetupHistory, getSetupLogs, forgetNights, routes };
