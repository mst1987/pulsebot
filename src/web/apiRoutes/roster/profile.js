// "Mein Profil" (#255): the raider's self-service page, area `signup`.
//
// Every member-facing handler works on `user.id` from the session and nothing
// else — no request parameter can name another account. The orga reads other
// profiles through GET /api/profile/user (area `roster`), and the list of
// characters claimed by more than one account through
// GET /api/roster/character-claims.
const { ok, error: apiError } = require("../../http/apiResponse");
const { withUser } = require("../../http/apiHandler");
const profiles = require("../../../stores/roster/raiderProfileStore");
const specHistory = require("../../../stores/roster/specHistoryStore");
const { logIndex, logSuggestions } = require("../../characters/profileLogs");
const { profileView, lookupArmory } = require("../../characters/profileView");
const calendarTokens = require("../../../stores/events/calendarTokenStore");
const calendarFeed = require("../../pages/calendarFeed");
const { userIcsUrl } = require("../../../services/events/icsFeed");
const { rulesFor, professionsOf, VERSIONS } = require("../../../config/gameVersions");
const { mainVersionFor, knownVersion, isVersionVisible, resolveVersionQuery } = require("../../../services/versions/mainVersion");
const { profileRaiding } = require("../../../services/characters/profileRaiding");
const { anyWishItemsAllowed, resolveWishItems, searchWishItems } = require("../../../services/characters/wishItems");
const { getConfig } = require("../../../stores/settings/settingsStore");
const { activeGuildFor } = require("../../http/activeGuild");
const { userIsOrga } = require("../../../config/permissions");
const { ROLE_LABELS } = require("../../../config/gameVersions/classes");
const { editProfileCharacter } = require("../../../services/characters/characterEdit");
const { serverMemberIds } = require("../../../services/discord/members/serverMembers");
const { withinVisible } = require("../../../services/characters/profileVisibility");
const { visibleRaidersFor, raiderReachFor, outsideReach, membersUnavailable, MEMBERS_UNAVAILABLE } = require("../../http/serverQuery");
const { ownLeads } = require("./leaderFlags");
const { loadProfileRaids } = require("../../signups/profileRaids");

const WEEKDAY_LABELS = { mo: "Mo", di: "Di", mi: "Mi", do: "Do", fr: "Fr", sa: "Sa", so: "So" };
const GEAR_LABELS = { none: "keins", usable: "brauchbar", ready: "raidbereit" };

/**
 * What the page needs besides the profile: classes, raids, labels.
 *
 * The classes are the rule set of `versionId` — the main version from the
 * settings unless one is given (#541). `classesByVersion` carries every
 * version's list, so a character that belongs to another version (#543) picks
 * from its own without another request.
 */
function pageContext({ versionId, config = getConfig() } = {}) {
    const mainVersion = (versionId && rulesFor(versionId) && versionId) || mainVersionFor({ config });
    const rules = rulesFor(mainVersion);
    return {
        mainVersion,
        classes: rules.classes,
        classesByVersion: Object.fromEntries(VERSIONS.map((v) => [v.id, v.classes])),
        // The versions a character can belong to (#543): the add dialog asks for one
        // (the main version first), `lastName` switches on the last-name field.
        // Other versions hidden (#563): a new character only in the main version.
        versions: VERSIONS.filter((v) => isVersionVisible(v.id, config))
            .sort((a, b) => Number(b.id === mainVersion) - Number(a.id === mainVersion))
            .map((v) => ({ id: v.id, label: v.label, short: v.short || v.label, lastName: !!(v.characterNames && v.characterNames.lastName) })),
        roles: ROLE_LABELS,
        // The instances of every version, grouped, so a Classic guild finds its raids too.
        raidGroups: VERSIONS.filter((v) => isVersionVisible(v.id, config)).map((v) => ({
            id: v.id,
            label: v.label,
            instances: v.instances.map((i) => ({ id: i.id, name: i.name, short: i.short, icon: i.icon, status: i.status })),
        })),
        weekdays: profiles.WEEKDAYS.map((id) => ({ id, label: WEEKDAY_LABELS[id] })),
        gearLevels: profiles.GEAR_LEVELS.map((id) => ({ id, label: GEAR_LABELS[id] })),
        limits: {
            characters: profiles.MAX_CHARACTERS, wishes: profiles.MAX_WISHES, avoid: profiles.MAX_AVOID, note: profiles.MAX_NOTE,
            professions: profiles.MAX_PROFESSIONS, wishItems: profiles.MAX_WISH_ITEMS, timeStep: profiles.TIME_STEP_MINUTES,
        },
        // Part 2: each version's main professions and highest skill (rule set; none yet = no "Berufe" part).
        professionsByVersion: Object.fromEntries(VERSIONS.map((v) => [v.id, professionsOf(v.id)])),
    };
}

/**
 * What an edit of `current` (a profile character) may change, from a request
 * body (raiderProfileStore.editCharacter): only the fields it names — or, with
 * `fromLog: name`, the logged character of that name: its name and class, from
 * the logs, not from the request; a class change brings the logged spec.
 * `{ input }`, or `{ status, code, error }` for a name no log knows.
 */
function editInput(body, current = null, index = null) {
    if (body.fromLog !== undefined) {
        const entry = (index || logIndex()).get(profiles.characterKey(String(body.fromLog || "")));
        if (!entry || !entry.className) return { status: 404, code: "not_in_logs", error: "Dieser Charakter taucht in keinem Log auf." };
        const input = { name: entry.character, className: entry.className, source: "log" };
        if (current && current.className !== entry.className) input.specs = entry.specKey ? [entry.specKey] : [];
        return { input };
    }
    const input = {};
    for (const key of ["name", "realm", "className"]) {
        if (body[key] !== undefined) input[key] = String(body[key] || "");
    }
    if (Array.isArray(body.specs)) input.specs = body.specs;
    return { input };
}

/** `near` for logSuggestions: the profile character `key` of `userId` that is being set right, or null. */
function nearOf(userId, key) {
    const c = key ? profiles.findCharacter(profiles.getProfile(userId), key) : null;
    return c ? { name: c.name, className: c.className } : null;
}

/** The server a request is shown for (#923), "" without a request. */
const guildOfRequest = (req) => (req ? activeGuildFor(req) : "");

/** The caller's own profile in its member shape; `req` picks the server whose armory links count (#923). */
function ownView(user, req) {
    const profile = profiles.getProfile(user.id);
    return profileView({ ...profile, name: profile.name || user.name || "" }, { guildId: guildOfRequest(req) });
}

/** GET /api/profile — the caller's own profile plus the page context. */
const getProfile = withUser({}, async ({ user, req, res }) => {
    ok(res, {
        profile: ownView(user, req),
        isNew: !profiles.hasProfile(user.id),
        // #291: the own specs imported from Raid-Helper — "Von Hand" prefills from them.
        specHistory: specHistory.specHistoryOf(user.id).slice(0, 8),
        // #1034 "Raids leiten": the versions on offer with their instances and the own flags
        leadVersions: ownLeads(user.id),
        ...pageContext(),
    });
});

/**
 * Resolve the `wishItems` of the character edits in place (services/characters/wishItems.js
 * resolveWishItems): stored items may always stay or go; a NEW one needs a
 * Loot-Council roster of the character's version and the version's Wowhead.
 * @returns {Promise<null | { status: number, code: string, error: string }>}
 */
async function withWishItems(userId, edits) {
    const profile = profiles.getProfile(userId);
    const config = getConfig();
    for (const edit of edits) {
        if (!edit || !Array.isArray(edit.wishItems)) continue;
        const character = profiles.findCharacter(profile, String(edit.key || ""));
        if (!character) { delete edit.wishItems; continue; }
        const resolved = await resolveWishItems(userId, character, edit.wishItems, { config });
        if (resolved.error) return resolved;
        edit.wishItems = resolved.items;
    }
    return null;
}

/**
 * PUT /api/profile — save the caller's own edits (availability, raids, wishes,
 * avoid list, note; specs/gear/off-tank/heal of existing characters, `order` — the
 * characters' keys in the raider's order, there is no main). The
 * profile-wide switches are not taken any more — they live on the characters. The body never
 * names an account: whatever `userId` it carries is ignored.
 */
const putProfile = withUser({ csrf: true, body: true }, async ({ user, req, body, res }) => {
    const patch = {};
    for (const key of ["availability", "availabilityFrom", "preferredRaids", "wishes", "avoidEnabled", "avoid", "note", "characters", "order"]) {
        if (body[key] !== undefined) patch[key] = body[key];
    }
    // A wish (or an avoid) only for someone who has a profile — an id nobody can resolve is a typo.
    const known = new Set(profiles.listProfiles().map((p) => p.userId));
    for (const key of ["wishes", "avoid"]) {
        if (Array.isArray(patch[key])) patch[key] = patch[key].map(String).filter((id) => known.has(id));
    }
    // Wish items (part 2): only for a character of a Loot-Council roster, only items of its version (Wowhead).
    if (Array.isArray(patch.characters)) {
        const failure = await withWishItems(user.id, patch.characters);
        if (failure) return apiError(res, failure.status, failure.code, failure.error);
    }
    profiles.saveProfile(user.id, patch, { name: user.name });
    ok(res, { profile: ownView(user, req) });
});

/**
 * GET /api/profile/log-characters?q=&near= — characters from the logs the caller
 * could take over; `near` (an own character's key) puts the names that look
 * like a typo of it first ("Bearbeiten" › aus den Logs).
 */
const getLogCharacters = withUser({}, async ({ user, res, url }) => {
    const q = String(url.searchParams.get("q") || "").slice(0, 32);
    const near = nearOf(user.id, String(url.searchParams.get("near") || "").slice(0, 80));
    ok(res, { characters: logSuggestions(user, { query: q, near }) });
});

/**
 * POST /api/profile/characters — add a character to the caller's own profile,
 * edit one or remove one.
 * Body: { remove: key } | { edit: key, name?, realm?, className?, specs? } | { edit: key, fromLog: name }
 *     | { source: "log", name } | { source: "armory", name, realm, className? }
 *     | { source: "manual", name, className, specs: [key] } — each with `versionId` (#543), the
 * character's game version; missing or unknown = the main version.
 *
 * "Aus den Logs" takes class and spec from the logs, not from the request. A
 * character another account already has is added all the same — the answer
 * carries `claimedBy`, and the orga sees it on the roster.
 */
const postProfileCharacter = withUser({ csrf: true, body: true }, async ({ user, req, body, res }) => {
    if (body.remove !== undefined) {
        const removed = profiles.removeCharacter(user.id, String(body.remove || ""));
        return ok(res, { removed, profile: ownView(user, req) });
    }
    if (body.edit !== undefined) {
        const key = String(body.edit || "");
        const asked = editInput(body, profiles.findCharacter(profiles.getProfile(user.id), key));
        if (asked.error) return apiError(res, asked.status, asked.code, asked.error);
        const edited = editProfileCharacter(user.id, key, asked.input, { actor: user.id });
        if (edited.error) return apiError(res, edited.code === "not_found" ? 404 : 400, edited.code, edited.error);
        const profile = ownView(user, req);
        return ok(res, { character: profile.characters.find((c) => c.key === edited.character.key), renamed: edited.renamed, moved: edited.moved, profile });
    }

    const name = String(body.name || "").trim();
    if (!name) return apiError(res, 400, "bad_request", "Bitte einen Charakternamen angeben.");
    const source = profiles.CHARACTER_SOURCES.includes(body.source) ? body.source : "manual";
    const config = getConfig();
    const versionId = knownVersion(body.versionId) || mainVersionFor({ config });
    // Other versions hidden (#563): no new character of one (the dialog offers none either).
    if (!isVersionVisible(versionId, config)) {
        return apiError(res, 400, "version_hidden", `${rulesFor(versionId).label} ist ausgeblendet (Einstellungen → Spielversion) – lege den Charakter in ${rulesFor(mainVersionFor({ config })).label} an.`);
    }
    const input = { name, realm: String(body.realm || "").trim(), source, className: body.className, specs: [], versionId };
    let armory = null;

    if (source === "log") {
        const entry = logIndex().get(profiles.characterKey(name));
        if (!entry || !entry.className) return apiError(res, 404, "not_found", "Dieser Charakter taucht in keinem Log auf.");
        input.name = entry.character;
        input.className = entry.className;
        if (entry.specKey) input.specs = [{ key: entry.specKey, gear: "ready" }];
    } else if (source === "armory") {
        armory = await lookupArmory(name, input.realm, versionId, { guildId: guildOfRequest(req) });
        if (armory.className) input.className = armory.className;
        if (armory.fetched) input.armory = { level: armory.level, guild: armory.guild, fetchedAt: Date.now() };
        if (!profiles.normalizeClass(input.className)) {
            return apiError(res, 422, "class_required", "Die Armory liefert gerade nichts – bitte die Klasse von Hand wählen.");
        }
        input.specs = (Array.isArray(body.specs) ? body.specs : []).map((key) => ({ key, gear: "usable" }));
    } else {
        input.specs = (Array.isArray(body.specs) ? body.specs : []).map((key) => ({ key, gear: "usable" }));
    }

    const result = profiles.addCharacter(user.id, input, { name: user.name });
    if (result.error) return apiError(res, 400, "bad_request", result.error);
    const profile = ownView(user, req);
    ok(res, {
        character: profile.characters.find((c) => c.key === result.character.key),
        armory: armory && { linked: !!armory.url, fetched: armory.fetched },
        profile,
    });
});

/**
 * GET /api/profile/raiding?version= — the character tabs of "Mein Profil": the
 * caller's own roster memberships, and per own character of that one game
 * version its loot
 * (services/characters/profileRaiding.js). Stores only, no network; nothing
 * names another account. Without `version` (or with other versions hidden)
 * the main version.
 */
const getProfileRaiding = withUser({}, async ({ user, req, res, url }) => {
    const config = getConfig();
    const { versionId } = resolveVersionQuery(url.searchParams.get("version"), { config });
    // Only the loot of the active Discord server (#919).
    ok(res, profileRaiding(user.id, versionId, { config, guildId: activeGuildFor(req) }));
});

/**
 * GET /api/profile/raids?version=&past=1 — "Meine Raids" (profile agenda, variant C): the caller's own
 * raids on every server of the network they are on - the very list of /meineraids
 * (services/signups/myRaids.js) - with `past=1` their last raids too, with `upcoming=0` only those (the switch
 * "Vergangene Raids" asks them on its own: stores only, no Raid-Helper or Discord wait). Session account only,
 * "Ansicht als Rolle" changes nothing here (web/signups/profileRaids.js).
 */
const getProfileRaids = withUser({}, async ({ user, res, url }) => {
    const config = getConfig();
    const { versionId } = resolveVersionQuery(url.searchParams.get("version"), { config });
    ok(res, await loadProfileRaids({ id: user.id }, {
        config,
        versionId,
        past: url.searchParams.get("past") === "1",
        upcoming: url.searchParams.get("upcoming") !== "0",
    }));
});

/**
 * GET /api/profile/item-search?q=&version= — Wowhead's items for a name on the
 * version's section, for a character's wish items (the same suggestions the
 * guild bank and softres use). Nothing without a Wowhead path for the version;
 * 403 `not_loot_council` when none of the caller's characters of the version
 * may get new wish items (it is no general item search for every member).
 */
const getItemSearch = withUser({}, async ({ user, res, url }) => {
    const config = getConfig();
    const { versionId } = resolveVersionQuery(url.searchParams.get("version"), { config });
    if (!anyWishItemsAllowed(user.id, profiles.getProfile(user.id).characters, versionId, { config })) {
        return apiError(res, 403, "not_loot_council", "Wunsch-Items gibt es nur für Charaktere in einem Loot-Council-Roster.");
    }
    ok(res, { items: await searchWishItems(versionId, url.searchParams.get("q") || "", { config }) });
});

/**
 * The account ids of the active server's members (#925, rights per server): null for a full admin
 * (every server), an empty set when the server or its member list is unknown or too slow - fail closed.
 */
async function memberIdsOfActiveServer(user, req) {
    if (user && user.isAdmin) return null;
    return (await serverMemberIds(activeGuildFor(req))) || new Set();
}

/**
 * GET /api/profile/raiders?q= — raiders with a profile, names only, for the wish picker: the members of
 * the active server only (#925) - a full admin finds everybody.
 */
const getRaiderSearch = withUser({}, async ({ user, req, res, url }) => {
    const q = String(url.searchParams.get("q") || "").slice(0, 32);
    const onlyUserIds = await memberIdsOfActiveServer(user, req);
    ok(res, { raiders: profiles.searchRaiders(q, user.id, 10, { preferVersion: mainVersionFor({ config: getConfig() }), onlyUserIds }) });
});

/**
 * GET /api/profile/user?id= — one raider's profile for the orga, read-only, with wishes. 403 "orga_only" for
 * everybody else (epic #723); a raider this server may not see answers like one without a profile (#1077).
 * Who wished for them, who shares a character and whom they named stay within the same limit.
 */
const getUserProfile = withUser({}, async ({ user, req, res, url }) => {
    if (!userIsOrga(user)) return apiError(res, 403, "orga_only", "Nur die Orga sieht das.");
    const id = String(url.searchParams.get("id") || "").trim();
    const reach = await raiderReachFor(user, req);
    const refusal = id ? outsideReach(reach, id) : "";
    if (refusal === MEMBERS_UNAVAILABLE) return membersUnavailable(res);
    if (!id || !profiles.hasProfile(id) || refusal) return apiError(res, 404, "not_found", "Kein Profil für dieses Konto.");
    const { visible } = reach;
    const all = withinVisible(profiles.listProfiles(), visible);
    const view = profileView(profiles.getProfile(id), { forOrga: true, all, guildId: guildOfRequest(req) });
    ok(res, { profile: { ...view, wishes: withinVisible(view.wishes, visible), avoid: withinVisible(view.avoid, visible) } });
});

/** The characters more than one account has added, counted among the accounts `visible` lets through (#1077). */
function claimsWithin(claims, visible) {
    if (!visible) return claims;
    return claims
        .map((entry) => ({ ...entry, claims: withinVisible(entry.claims, visible) }))
        .filter((entry) => entry.claims.length > 1);
}

/** GET /api/roster/character-claims — characters more than one account has added (orga only, epic #723). */
const getCharacterClaims = withUser({}, async ({ user, req, res }) => {
    if (!userIsOrga(user)) return apiError(res, 403, "orga_only", "Nur die Orga sieht das.");
    ok(res, { claims: claimsWithin(profiles.characterClaims(), await visibleRaidersFor(user, req)) });
});

// ---- Kalender-Abo (#312) ----
//
// The subscription link is the raider's own business: minted and revoked here,
// on the session's account, never on another's. The plaintext token exists in
// exactly one response — the POST that created it — and is never stored, so it
// can be read back by nobody, not by the raider and not by an admin.

/** The token rows plus whether a link can be built at all. */
function calendarPayload(userId) {
    const tokens = calendarTokens.listTokensFor(userId).map((t) => ({
        id: t.id, name: t.name, hint: t.hint, createdAt: t.createdAt, lastUsedAt: t.lastUsedAt, uses: t.uses,
    }));
    return { tokens, max: calendarTokens.MAX_PER_USER, configured: Boolean(userIcsUrl("x")) };
}

/** GET /api/profile/calendar — the caller's own subscription links, without their secrets. */
const getCalendarTokens = withUser({}, async ({ user, res }) => {
    ok(res, calendarPayload(user.id));
});

/**
 * POST /api/profile/calendar — mint a link, or revoke one with `{ revoke: id }`.
 * The secret comes back exactly once, in `token`/`url`.
 */
const postCalendarToken = withUser({ csrf: true, body: true }, async ({ user, body, res }) => {
    if (body.revoke !== undefined) {
        // The store checks the owner, so a foreign id cannot be revoked even if
        // a caller sends one — it comes back as "not removed", like any other.
        const revoked = calendarTokens.revokeToken(String(body.revoke || ""), user.id);
        calendarFeed.clearCache();
        return ok(res, { revoked, ...calendarPayload(user.id) });
    }

    const made = calendarTokens.createToken(user.id, String(body.name || ""));
    if (made.error) return apiError(res, 400, made.code || "invalid", made.error);
    ok(res, { token: made.token, url: userIcsUrl(made.token), record: made.record, ...calendarPayload(user.id) });
});

/** The routes of this module: the router dispatches on them, apiAccess.js gates on their area (docs/web-admin.md). */
const routes = [
    { method: "GET", path: "/api/roster/character-claims", handler: getCharacterClaims, area: "roster", sharedData: true },
    { method: "GET", path: "/api/profile", handler: getProfile, area: "signup", scope: "all" },
    { method: "PUT", path: "/api/profile", handler: putProfile, area: "signup", scope: "all" },
    { method: "GET", path: "/api/profile/log-characters", handler: getLogCharacters, area: "signup", scope: "all" },
    { method: "POST", path: "/api/profile/characters", handler: postProfileCharacter, area: "signup", scope: "all" },
    { method: "GET", path: "/api/profile/calendar", handler: getCalendarTokens, area: "signup", scope: "all" },
    { method: "POST", path: "/api/profile/calendar", handler: postCalendarToken, area: "signup", scope: "all" },
    { method: "GET", path: "/api/profile/raiders", handler: getRaiderSearch, area: "signup", scope: "all" },
    { method: "GET", path: "/api/profile/raiding", handler: getProfileRaiding, area: "signup", scope: "all" },
    { method: "GET", path: "/api/profile/raids", handler: getProfileRaids, area: "signup", scope: "all" },
    { method: "GET", path: "/api/profile/item-search", handler: getItemSearch, area: "signup", scope: "all" },
    { method: "GET", path: "/api/profile/user", handler: getUserProfile, area: "roster", sharedData: true },
];

module.exports = {
    getProfile, putProfile, getLogCharacters, postProfileCharacter, getRaiderSearch, getProfileRaiding, getItemSearch, getUserProfile, getCharacterClaims,
    getCalendarTokens, postCalendarToken,
    pageContext, editInput, nearOf,
    routes,
};
