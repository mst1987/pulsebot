// "Mein Profil", a character's tab (docs/roster-profile.md "Raider-Profil"):
// what the raider's own characters of ONE game version have to do with raiding,
// read from the stores only - no network, no Armory, no gear:
//
//   rosters     the raider's memberships in the open rosters of the version
//               (rosterStore) - the person's status, and which of their
//               characters the roster lists. Only the caller's own entries.
//   characters  per profile character of the version, by its key:
//                 loot      the items it received in raids of that version
//                           (lootStore, by name; the raid's stored version
//                           decides, characterVersions.eventVersion) - a count,
//                           the newest date and the newest LOOT_SHOWN rows
//   gearCheck   whether the version has the data of the gear check
//               (raidPrep.js; only WoW Forever) - the tab shows "Gearcheck" and
//               "Raidvorbereitung" only then and loads them on their own
//               (GET /api/profile/gearcheck, the armory is asked there).
//
// The route is GET /api/profile/raiding (apiRoutes/roster/profile.js, area `signup`).
const profiles = require("../../stores/roster/raiderProfileStore");
const rosterStore = require("../../stores/roster/rosterStore");
const lootStore = require("../../stores/loot/lootStore");
const { serverContext, lootOfGuild } = require("../loot/lootServer");
const { eventVersion } = require("./characterVersions");
const { wishItemsAllowed } = require("./wishItems");
const { prepTable } = require("./raidPrep");
const { spec: specOfVersion, LEGACY_VERSION } = require("../../config/gameVersions");

/** How many loot rows the tab lists; the history page has the rest. */
const LOOT_SHOWN = 5;

const versionOf = (c) => c.versionId || LEGACY_VERSION;

/** The caller's memberships in the open rosters of `versionId`, roster name order. */
function rosterMemberships(userId, versionId) {
    const uid = String(userId || "");
    return rosterStore.listRosters()
        .filter((r) => r.versionId === versionId && !rosterStore.isClosed(r) && r.members[uid])
        .map((r) => {
            const m = r.members[uid];
            const s = m.spec ? specOfVersion(m.spec, versionId) : null;
            return {
                id: r.id,
                name: r.name,
                categoryId: r.categoryId || "",
                status: m.status,
                since: m.since || "",
                trialUntil: m.trialUntil || null,
                chars: m.chars,
                charNames: m.charNames,
                spec: s ? { key: s.key, label: s.label, icon: s.icon || "" } : null,
            };
        });
}

/** The loot of one character in raids of `versionId`, newest first. */
function lootOf(character, versionId, ctx, guildId) {
    // Only the loot of the active Discord server (#919; undefined = every server, "" = none).
    const rows = lootOfGuild(lootStore.listByCharacter(character.name), guildId, ctx.server).filter((it) => eventVersion(ctx, it.eventId) === versionId);
    return {
        count: rows.length,
        lastAt: rows.length ? rows[0].awardedAt || 0 : 0,
        items: rows.slice(0, LOOT_SHOWN).map((it) => ({ ...lootStore.charLootPreview(it), boss: it.boss || "" })),
    };
}

/**
 * Everything the character tabs of the profile need for `userId`'s characters
 * of `versionId` - see the head of this file.
 * @param {string} userId
 * @param {string} versionId  a known version (the route resolves it)
 * @param {{ config?: object, guildId?: string }} [opts]  the settings; the active server for the loot (#919)
 */
function profileRaiding(userId, versionId, { config, guildId } = {}) {
    const profile = profiles.getProfile(String(userId || ""));
    const chars = (profile.characters || []).filter((c) => versionOf(c) === versionId);
    // the raid of a loot row decides its version (the stored one, #737), read once per raid - as /loot does
    const ctx = { eventCache: new Map(), server: guildId === undefined ? null : serverContext({ config }) };
    const characters = {};
    for (const c of chars) {
        characters[c.key] = {
            loot: lootOf(c, versionId, ctx, guildId),
            // the category runs as Loot-Council: the character may keep wish items (services/characters/wishItems.js)
            lootCouncil: wishItemsAllowed(userId, c, { config }),
        };
    }
    // whether the version has a gear check (raidPrep.js) - only then the tab shows its two parts
    const gearCheck = !!prepTable(versionId);
    return { versionId, gearCheck, rosters: rosterMemberships(userId, versionId), characters };
}

module.exports = { profileRaiding, rosterMemberships, lootOf, LOOT_SHOWN };
