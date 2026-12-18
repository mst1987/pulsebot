// "Meine Raids" in "Mein Profil" (design canvas, variant C "Agenda"): the
// raider's own raids on every server they may enter - where they are signed
// up, where the approved setup puts them, and which raids still wait for their
// answer. Own data only:
//
//   - the servers are the ones the person may enter (guildChoice.enterableGuilds,
//     the switcher's list); on a server they are a member of (or the active one)
//     the rows are those of "Anmeldungen" / "Für dich" - own signups plus the
//     raids their Discord roles let them sign up for (memberEventList, the very
//     rule the save checks); on any other server (a full admin's, a grant of
//     their own) only their own signups
//   - the setup place is the approved one, a raid group's further raids
//     included (setupEditor.groupPlacementFor), never a draft
//   - the past raids (`past`) come from their own signups alone
//
// Every server is best-effort: one that fails (Raid-Helper, Discord) drops out,
// the others still show.
const discord = require("../../services/discord/discord");
const { loadEventGroups } = require("../../services/events/raidEventGroups");
const { memberEventList, signupSummary } = require("./signupView");
const { viewerRoles } = require("./viewerRoles");
const { upcomingRow } = require("../dashboard/dashboardPersonal");
const profiles = require("../../stores/roster/raiderProfileStore");
const signupStore = require("../../stores/events/signupStore");
const { getEvent } = require("../../stores/events/eventStore");
const { versionOfEvent } = require("../../services/versions/mainVersion");
const { groupPlacementFor } = require("../../services/setup/setupEditor");
const { instanceById } = require("../../config/gameVersions");
const { serverLabel } = require("../../services/discord/roles/guildRoles");
const { enterableGuilds } = require("../http/guildChoice");
const log = require("../../logger").child("myRaids");

// the agenda lists every coming raid; a cap against a runaway list
const UPCOMING = 40;
// "Vergangene Raids": the last nights
const PAST = 10;
// a raid stays "coming" until 6 h after its start, as on "Anmeldungen"
const STILL_UPCOMING_MS = 6 * 3600 * 1000;

const str = (v) => String(v === null || v === undefined ? "" : v).trim();

/**
 * The servers to read: every server the person may enter, each with its shown
 * name and whether the person is at home there (`member`: a Discord member per
 * session, or the active server - the one "Für dich" reads too).
 * @param {{ id: string, guildAccess: object }|null} viewer the real session (auth.guildViewerOf)
 * @param {string} activeGuildId
 */
function ownRaidGuilds(viewer, activeGuildId = "") {
    const guilds = (viewer && viewer.guildAccess && viewer.guildAccess.guilds) || {};
    return enterableGuilds(viewer).map((g) => ({
        id: g.id,
        name: serverLabel(g.id) || g.name || "",
        member: !!(guilds[g.id] && guilds[g.id].isMember) || g.id === activeGuildId,
    }));
}

/** The named characters of an own signup as the row shows them; [] for a Raid-Helper signup. */
function charactersOf(mine) {
    return ((mine && mine.characters) || []).map((c) => ({
        character: str(c.character),
        classColor: str(c.classColor),
        specKey: str(c.spec),
        spec: str(c.specLabel),
        specIcon: str(c.specIcon),
        status: str(c.status),
    }));
}

/** One raid as the agenda shows it: the "Für dich" row plus server, class colour and every named character. */
function agendaRow(row, guild) {
    const mine = row.mine || null;
    return {
        ...upcomingRow(row),
        guildId: guild.id,
        serverName: guild.name,
        classColor: mine ? str(mine.classColor) : "",
        characters: charactersOf(mine),
    };
}

/** A server's coming raids for the person; [] when it cannot be read. */
async function upcomingOf(guild, user, { config, versionId, now }) {
    try {
        const { groups } = await loadEventGroups(guild.id);
        // the person's own roles - never "Ansicht als Rolle", this is their own page; off their home only their signups count
        const roles = guild.member
            ? await viewerRoles(guild.id, { id: user.id }, { now, absentAs: [], waitMs: discord.NAME_FETCH_MS })
            : { roleIds: [] };
        const { rows } = memberEventList(groups || [], {
            userId: user.id, guildId: guild.id, config, roleIds: roles.roleIds, profile: profiles.getProfile(user.id), now,
        });
        return rows
            .filter((r) => !versionId || versionOfEvent(r, { config }) === versionId)
            // a raid one never answered counts only where one may still answer it; a cancelled one only with an own signup
            .filter((r) => r.mine || (guild.member && !r.cancelled))
            .map((r) => agendaRow(r, guild));
    } catch (err) {
        log.warn(`Server ${guild.id} nicht lesbar: ${err.message}`);
        return [];
    }
}

/** The category names of a server, best-effort. */
function categoryNames(guildId) {
    try {
        return new Map((discord.listCategories(guildId) || []).map((c) => [c.id, c.name]));
    } catch {
        return new Map();
    }
}

/** The person's last raids from their own signups (own events only), newest first. */
function pastOf(user, guilds, { config, versionId, now }) {
    const byId = new Map(guilds.map((g) => [g.id, g]));
    const names = new Map();
    const nameOf = (gid, cid) => {
        if (!names.has(gid)) names.set(gid, categoryNames(gid));
        return names.get(gid).get(cid) || "";
    };
    const uid = str(user.id);
    return Object.entries(signupStore.signupsOfUser(uid))
        .map(([eventId, signup]) => ({ event: getEvent(eventId), signup }))
        .filter(({ event }) => event && byId.has(event.guildId))
        .filter(({ event }) => (Number(event.startTime) || 0) * 1000 <= now - STILL_UPCOMING_MS)
        .filter(({ event }) => !versionId || versionOfEvent(event, { config }) === versionId)
        .sort((a, b) => (Number(b.event.startTime) || 0) - (Number(a.event.startTime) || 0))
        .slice(0, PAST)
        .map(({ event, signup }) => {
            const first = (event.instanceIds || []).map((id) => instanceById(id)).find(Boolean);
            const row = {
                id: event.id,
                source: "eventhelper",
                title: event.title,
                startTime: event.startTime,
                categoryName: nameOf(event.guildId, event.categoryId),
                instanceIcon: (first && first.icon) || "",
                mine: signupSummary(signup),
                cancelled: event.status === "cancelled",
                ...groupPlacementFor(event, uid),
            };
            return agendaRow(row, byId.get(event.guildId));
        });
}

/**
 * GET /api/profile/raids: the coming raids of every given server, soonest
 * first, and with `past` the last ones.
 * @param {{ id: string }} user the session's account - nothing else names a person
 * @param {{ guilds: {id,name,member}[], config: object, versionId: string, past?: boolean, now?: number }} opts
 */
async function loadMyRaids(user, { guilds, config, versionId = "", past = false, now = Date.now() }) {
    const lists = await Promise.all((guilds || []).map((g) => upcomingOf(g, user, { config, versionId, now })));
    const raids = lists.flat().sort((a, b) => a.startTime - b.startTime).slice(0, UPCOMING);
    return {
        raids,
        past: past ? pastOf(user, guilds || [], { config, versionId, now }) : [],
        servers: (guilds || []).length,
    };
}

module.exports = { loadMyRaids, ownRaidGuilds, UPCOMING, PAST };
