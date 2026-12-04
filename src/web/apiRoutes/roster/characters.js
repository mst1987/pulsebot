// "Alle Charaktere" — the orga's tab on the profile page: every character of
// the raider profiles this server may see (#1077) in one list, and editing any
// of them (name, realm, class, specs, gear, the two switches) or taking one out.
// Area `roster` (reading lists, writing edits) and the orga besides (config/
// permissions.js userIsOrga), the same as the orga's read-only view of one profile.
//
// A raider this server may not see answers like one without a profile, on every
// path. A full admin has no limit (http/serverQuery.js visibleRaidersFor).
//
// The raider's own edits go through POST /api/profile/characters (apiRoutes/
// profile.js); both end in services/characters/characterEdit.js, which moves
// what hangs on a renamed character.
const { ok, error: apiError } = require("../../http/apiResponse");
const { withUser } = require("../../http/apiHandler");
const profiles = require("../../../stores/roster/raiderProfileStore");
const { profileView } = require("../../characters/profileView");
const { logIndex, logSuggestions } = require("../../characters/profileLogs");
const { seenIndex } = require("../../../services/characters/characterEvidence");
const { editProfileCharacter } = require("../../../services/characters/characterEdit");
const { checkArmory, armoryEdit } = require("../../../services/characters/characterArmory");
const { rulesFor } = require("../../../config/gameVersions");
const { withinVisible } = require("../../../services/characters/profileVisibility");
const { userIsOrga } = require("../../../config/permissions");
const { editInput, nearOf } = require("./profile");
const { activeGuildFor } = require("../../http/activeGuild");
const { visibleRaidersFor, raiderReachFor, outsideReach, membersUnavailable, MEMBERS_UNAVAILABLE } = require("../../http/serverQuery");

const notOrga = (res) => apiError(res, 403, "orga_only", "Nur die Orga darf das.");
const noProfile = (res) => apiError(res, 404, "not_found", "Kein Profil für dieses Konto.");

/**
 * The caller's reach when it holds this account's profile (#1077), else null after the refusal was
 * sent: 503 when only the unreadable member list keeps it out, otherwise like no profile.
 */
async function reachedProfile(user, req, res, userId) {
    const reach = await raiderReachFor(user, req);
    const refusal = userId ? outsideReach(reach, userId) : "";
    if (refusal === MEMBERS_UNAVAILABLE) {
        membersUnavailable(res);
        return null;
    }
    if (!userId || !profiles.hasProfile(userId) || refusal) {
        noProfile(res);
        return null;
    }
    return reach;
}

/** One raider as the list shows them: the account and its characters (profileView's shape). */
function raiderView(profile, ctx) {
    const view = profileView(profile, ctx);
    return { userId: view.userId, name: view.name, characters: view.characters };
}

/** The target of a write: `{ userId, key, visible }` of an existing character, else the error already sent. */
async function targetOf(body, res, user, req) {
    const userId = String(body.userId || "").trim();
    const key = String(body.key || "").trim();
    const reach = await reachedProfile(user, req, res, userId);
    if (!reach) return undefined;
    const { visible } = reach;
    if (!profiles.findCharacter(profiles.getProfile(userId), key)) return apiError(res, 404, "not_found", "Diesen Charakter gibt es im Profil nicht.");
    return { userId, key, visible };
}

/** The raider after a write, fresh; the accounts sharing a character within the same limit. */
const raiderAfter = ({ userId, visible }) => raiderView(profiles.getProfile(userId), { all: withinVisible(profiles.listProfiles(), visible) });

/** GET /api/characters — every raider this server may see with at least one character, by name. */
const getCharacters = withUser({}, async ({ user, req, res }) => {
    if (!userIsOrga(user)) return notOrga(res);
    const all = withinVisible(profiles.listProfiles(), await visibleRaidersFor(user, req));
    // guildId (#923): armory links of the server the page is shown for
    const ctx = { all, index: logIndex(), seen: seenIndex(), guildId: activeGuildFor(req) };
    const raiders = all
        .filter((p) => p.characters.length)
        .map((p) => raiderView(p, ctx))
        .sort((a, b) => (a.name || "").localeCompare(b.name || "", "de"));
    ok(res, { raiders });
});

/**
 * GET /api/characters/log-suggestions?userId=&key=&q= — the logged characters
 * that raider could be (as the raider's own "aus den Logs" sees them), the
 * names that look like a typo of character `key` first.
 */
const getLogSuggestions = withUser({}, async ({ user, req, res, url }) => {
    if (!userIsOrga(user)) return notOrga(res);
    const userId = String(url.searchParams.get("userId") || "").trim();
    const reach = await reachedProfile(user, req, res, userId);
    if (!reach) return undefined;
    const { visible } = reach;
    const profile = profiles.getProfile(userId);
    const q = String(url.searchParams.get("q") || "").slice(0, 32);
    const near = nearOf(userId, String(url.searchParams.get("key") || "").slice(0, 80));
    ok(res, { characters: logSuggestions({ id: userId, name: profile.name }, { query: q, near, all: withinVisible(profiles.listProfiles(), visible) }) });
});

/**
 * GET /api/characters/one?userId=&key= — one character with what its dialog needs (the setup
 * editor opens "Charakter bearbeiten" without the list): the classes of its version, whether
 * names have a last name there, and whose it is.
 */
const getOne = withUser({}, async ({ user, req, res, url }) => {
    if (!userIsOrga(user)) return notOrga(res);
    const target = await targetOf({ userId: url.searchParams.get("userId"), key: url.searchParams.get("key") }, res, user, req);
    if (!target) return undefined;
    const own = profiles.findCharacter(profiles.getProfile(target.userId), target.key);
    const raider = raiderAfter(target);
    const rules = rulesFor(own.versionId);
    ok(res, {
        owner: raider.name,
        character: raider.characters.find((c) => c.key === own.key),
        classes: rules ? rules.classes : [],
        lastName: !!(rules && rules.characterNames && rules.characterNames.lastName),
    });
});

/**
 * GET /api/characters/armory?userId=&key=&q= — which character a typed name or a pasted link
 * means, and whether the armory knows it (`state`); nothing is changed.
 */
const getArmoryCheck = withUser({}, async ({ user, req, res, url }) => {
    if (!userIsOrga(user)) return notOrga(res);
    const target = await targetOf({ userId: url.searchParams.get("userId"), key: url.searchParams.get("key") }, res, user, req);
    if (!target) return undefined;
    const own = profiles.findCharacter(profiles.getProfile(target.userId), target.key);
    const hit = await checkArmory(url.searchParams.get("q"), own, { guildId: activeGuildFor(req) });
    if (hit.error) return apiError(res, 400, "bad_name", hit.error);
    ok(res, hit);
});

/**
 * POST /api/characters/edit — who the character is: { userId, key, name?, realm?, className?, specs? },
 * { userId, key, fromLog } or { userId, key, fromArmory } (a name or a link; the armory is asked
 * again, its answer counts and is kept as the character's proof).
 */
const postEdit = withUser({ csrf: true, body: true }, async ({ user, body, req, res }) => {
    if (!userIsOrga(user)) return notOrga(res);
    const target = await targetOf(body, res, user, req);
    if (!target) return;
    const own = profiles.findCharacter(profiles.getProfile(target.userId), target.key);
    const asked = body.fromArmory !== undefined
        ? await armoryEdit(body.fromArmory, own, { guildId: activeGuildFor(req) })
        : editInput(body, own);
    if (asked.error) return apiError(res, asked.status, asked.code, asked.error);
    const edited = editProfileCharacter(target.userId, target.key, asked.input, { actor: String(user.id || "") });
    if (edited.error) return apiError(res, edited.code === "not_found" ? 404 : 400, edited.code, edited.error);
    if (asked.armory) profiles.setCharacterArmory(target.userId, edited.character.key, asked.armory);
    ok(res, { key: edited.character.key, renamed: edited.renamed, moved: edited.moved, raider: raiderAfter(target) });
});

/** POST /api/characters/save — { userId, key, specs?, canOfftank?, canHeal? }: gear per spec and the two switches. */
const postSave = withUser({ csrf: true, body: true }, async ({ user, body, req, res }) => {
    if (!userIsOrga(user)) return notOrga(res);
    const target = await targetOf(body, res, user, req);
    if (!target) return;
    const edit = { key: profiles.findCharacter(profiles.getProfile(target.userId), target.key).key };
    if (Array.isArray(body.specs)) edit.specs = body.specs;
    for (const field of ["canOfftank", "canHeal"]) {
        if (body[field] !== undefined) edit[field] = body[field] === null ? null : body[field] === true;
    }
    profiles.saveProfile(target.userId, { characters: [edit] });
    ok(res, { raider: raiderAfter(target) });
});

/** POST /api/characters/remove — { userId, key }: take the character out of that profile. */
const postRemove = withUser({ csrf: true, body: true }, async ({ user, body, req, res }) => {
    if (!userIsOrga(user)) return notOrga(res);
    const target = await targetOf(body, res, user, req);
    if (!target) return;
    const removed = profiles.removeCharacter(target.userId, profiles.findCharacter(profiles.getProfile(target.userId), target.key).key);
    ok(res, { removed, raider: raiderAfter(target) });
});

/** The routes of this module: the router dispatches on them, apiAccess.js gates on their area (docs/web-admin.md). */
const routes = [
    { method: "GET", path: "/api/characters", handler: getCharacters, area: "roster", sharedData: true },
    { method: "GET", path: "/api/characters/log-suggestions", handler: getLogSuggestions, area: "roster", sharedData: true },
    { method: "GET", path: "/api/characters/one", handler: getOne, area: "roster", sharedData: true },
    { method: "GET", path: "/api/characters/armory", handler: getArmoryCheck, area: "roster", sharedData: true },
    { method: "POST", path: "/api/characters/edit", handler: postEdit, area: "roster", sharedData: true },
    { method: "POST", path: "/api/characters/save", handler: postSave, area: "roster", sharedData: true },
    { method: "POST", path: "/api/characters/remove", handler: postRemove, area: "roster", sharedData: true },
];

module.exports = { getCharacters, getLogSuggestions, getOne, getArmoryCheck, postEdit, postSave, postRemove, routes };
