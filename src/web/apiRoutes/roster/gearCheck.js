// JSON API of the gear check ("Gearcheck") in "Mein Profil"; the bot answers /gearcheck from the same service.
//
//   GET /api/profile/gearcheck?character=<profileKey>&spec=<Class-Spec>
//       signup, every server: one of the caller's OWN characters (the key from the profile,
//       e.g. "forever~ilyana sturmwind"), never a name - so the route is no way to look up
//       anybody else's gear. Both parameters are optional: without `character` the character
//       of the next raid the caller is signed up for, else the first of the main version
//       (there is no "main"); without `spec` the spec of that raid, else the character's first.
//
// Answer (services/characters/raidPrep.js `gearCheck`):
//   {
//     character: { key, name, realm, className, versionId, specs: [{ key, label, labelEn }] },
//     versionId, spec,                       // spec "" when the character has none
//     nextRaid: { id, title, startTime, instanceId, instanceName } | null,   // of THIS character
//     supported,                             // false: no data for the version (only WoW Forever has some);
//                                            //   sheet/enchants/prep are then null, gear []
//     wowheadPath,                           // the version's Wowhead section ("forever"), "" when links are off
//     sheet: { state: "found"|"not_found"|"unavailable"|"not_configured", armoryUrl, summary } | null,
//                                            //   summary.itemLevel: the armory's average, null when it names none
//     gear: [{ slot, item: { name, id, quality, icon }, enchant }],
//     enchants: services/characters/gearEnchants.js `{ items, missing, weak, good }` | null
//                                            //   null without spec, without a found sheet or enchant data
//     prep: { spec, hasSpecList, groups: [{ kind: "flask"|"food"|"elixirs"|"weapon"|"potions",
//               best: [item], ok: [item], hint: {de,en}|null }],
//             raid: { instanceId, name: {de,en}, items: [{ ...item, why: {de,en} }], note: {de,en}|null } | null } | null,
//                                            //   item: { id, kind, de, en }; best/ok = the guides' first choice and the
//                                            //   alternatives; no amounts (the guides name none)
//     source: { checkedAt, guides, asOf }    // checkedAt ms, guides "method.gg/Wowhead", asOf the data's date
//   }
// Errors: 404 `no_character` (the profile has none), 404 `unknown_character` (no character of the caller).
// An armory that does not know the name or does not answer is the answer (`sheet.state`), not an error.
const { ok, error } = require("../../http/apiResponse");
const { withUser } = require("../../http/apiHandler");
const { activeGuildFor } = require("../../http/activeGuild");
const { gearCheck } = require("../../../services/characters/raidPrep");
const { str } = require("../../../utils/text");

const MESSAGES = {
    no_character: "Lege zuerst einen Charakter in deinem Profil an.",
    unknown_character: "Diesen Charakter gibt es in deinem Profil nicht.",
};

/** GET /api/profile/gearcheck */
const getGearCheck = withUser({}, async ({ user, req, res, url }) => {
    const result = await gearCheck(user.id, {
        characterKey: str(url.searchParams.get("character")).slice(0, 100),
        spec: str(url.searchParams.get("spec")).slice(0, 40),
        guildId: activeGuildFor(req),
    });
    if (result.error) return error(res, 404, result.error, MESSAGES[result.error] || "Nicht gefunden.");
    ok(res, result);
});

/** The routes of this module: the router dispatches on them, apiAccess.js gates on their area (docs/web-admin.md). */
const routes = [
    { method: "GET", path: "/api/profile/gearcheck", handler: getGearCheck, area: "signup", scope: "all" },
];

module.exports = { getGearCheck, routes };
