// JSON API of the setup editor's raider panel: what the raider wears.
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

/** GET /api/raids/setup/gear */
const getSetupGear = withUser({ orgaScoped: (body, query) => query.get("event"), write: "raids" }, async ({ res, url }) => {
    const id = str(url.searchParams.get("event"));
    const event = isOwnEventId(id) ? getEvent(id) : null;
    if (!event) return error(res, 404, "not_found", "Event nicht gefunden.");
    const userId = str(url.searchParams.get("user"));
    const character = str(url.searchParams.get("character"));
    if (!character || !playsHere(event, userId, character)) return error(res, 404, "not_signed_up", "Dieser Charakter ist hier nicht angemeldet.");
    const versionId = versionOfEvent(event);
    const own = profiles.findCharacter(profiles.getProfile(userId), character, versionId);
    const sheet = await characterSheet(character, versionId, { realm: own ? own.realm : "", guildId: event.guildId });
    const spec = str(url.searchParams.get("spec")).slice(0, 40);
    ok(res, { userId, character, versionId, profileKey: own ? own.key : "", ...sheet, enchants: gearEnchants(sheet.gear, versionId, spec) });
});

/** The routes of this module: the router dispatches on them, apiAccess.js gates on their area (docs/web-admin.md). */
const routes = [
    { method: "GET", path: "/api/raids/setup/gear", handler: getSetupGear, area: "raids" },
];

module.exports = { getSetupGear, routes };
