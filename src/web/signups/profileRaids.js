// "Meine Raids" in "Mein Profil" (design canvas, variant C "Agenda"): the very list of /meineraids
// (services/signups/myRaids.js - one logic for the servers, what is visible and where the approved setups put each
// character), worded for the profile page:
//
//   - the coming raids of every server of the network the person is on: the ones they answered, and the ones still
//     open to them (their Discord roles, the signup rules; unknown roles count as no)
//   - each character with its own places (`places`: group or bench per raid of a raid group), never a draft
//   - the version filter of the menu, the raid's icon, PuG badge, deadline and the published raid plan's bosses
//   - with `past`: the last raids of their own signups (own events only), newest first
//
// The account comes from the session alone; every server is best-effort (the service drops one it cannot read).
const discord = require("../../services/discord/discord");
const myRaids = require("../../services/signups/myRaids");
const { serverIds } = require("../../services/discord/roles/guildRoles");
const { serverNameOf } = require("../../services/signups/partnerJoinHint");
const { openToAll } = require("../../services/signups/signupAccess");
const { signupWindow } = require("../../services/signups/signupService");
const { planBosses } = require("../../services/raidplan/raidplanProgress");
const { groupEvents } = require("../../services/events/raidGroup");
const { versionOfEvent } = require("../../services/versions/mainVersion");
const signupStore = require("../../stores/events/signupStore");
const { getEvent } = require("../../stores/events/eventStore");
const { getPlan } = require("../../stores/raidplan/raidplanStore");
const { signupStatus } = require("../../utils/attendance");
const { characterSummary } = require("./signupView");
const { zoneFor, zoneForEvent } = require("../dashboard/dashboardOverview");
const { leadInstance, webRaidArt } = require("../../services/events/embedLook");

// the agenda lists every coming raid; a cap against a runaway list
const UPCOMING = 40;
// "Vergangene Raids": the last nights
const PAST = 10;

const str = (v) => String(v === null || v === undefined ? "" : v).trim();

/** One character as the agenda shows it: class colour, spec label and icon, its own answer and places. */
function characterRow(c) {
    if (!c.name && !c.spec && c.specName) {
        // a Raid-Helper answer: only the spec's name is known
        return { character: "", classColor: "", specKey: str(c.specName), spec: str(c.specName), specIcon: "", status: str(c.status), places: [], setupState: "" };
    }
    const s = characterSummary({ character: c.name, spec: c.spec });
    return {
        character: str(s.character),
        classColor: str(s.classColor),
        specKey: str(s.spec),
        spec: str(s.specLabel),
        specIcon: str(s.specIcon),
        status: str(c.status),
        places: (c.places || []).map((p) => ({ raidIndex: Number(p.raidIndex) || 0, group: Number(p.group) || 0, bench: !!p.bench })),
        setupState: str(c.setupState),
    };
}

/** The bosses of the published raid plan of an own raid - from the plan store and the rule set, no load per raid. */
function planOf(id, stored) {
    const plan = getPlan(id);
    if (!plan || plan.status !== "published" || !plan.publicToken) return { planToken: "", planBosses: [] };
    return { planToken: plan.publicToken, planBosses: planBosses(stored).map((b) => b.name) };
}

/**
 * The raid picture of a row - the very picture Discord shows (embedLook: the leading instance's own upload under
 * System, else Blizzard's zone art): an own event by the raids it names, else - and for a Raid-Helper raid - by
 * the instance its title names. `image` is "" where no instance is known; `imageName` is the instance's name (alt text).
 */
function pictureOf(own, stored, zone) {
    const named = own && Array.isArray(stored.instanceIds) ? stored.instanceIds : [];
    const ids = leadInstance(named) ? named : [zone.contentId].filter(Boolean);
    const inst = leadInstance(ids);
    return { image: inst ? webRaidArt(ids) : "", imageName: inst ? str(inst.name) : "" };
}

/** One service entry as a row of the agenda. */
function agendaRow(entry, { config, now }) {
    const own = entry.source === "eventhelper";
    const stored = own ? (getEvent(entry.id) || {}) : {};
    const win = own ? signupWindow(stored, now) : { deadline: 0, deadlinePassed: false };
    const zone = own ? zoneForEvent({ ...stored, source: "eventhelper" }) : zoneFor(entry.title, entry.versionId);
    return {
        id: entry.id,
        source: entry.source,
        guildId: entry.guildId,
        serverName: entry.serverName,
        title: entry.title,
        startTime: entry.startTime,
        categoryName: entry.categoryName || "",
        versionId: entry.versionId || "",
        icon: zone.icon,
        ...pictureOf(own, stored, zone),
        // raid | notPlaced | open (no answer yet, may still sign up) | absent | cancelled
        kind: entry.kind,
        status: entry.status || "",
        cancelled: entry.kind === "cancelled",
        openToAll: openToAll(entry.categoryId || stored.categoryId, { config, versionId: entry.versionId }),
        deadline: win.deadline,
        deadlinePassed: win.deadlinePassed,
        // how many raids the raid group has: "Raid 2 · Gruppe 1" only where there are several
        raids: Number(entry.raids) || 1,
        characters: (entry.characters || []).map(characterRow),
        softresUrl: entry.softresUrl || "",
        // the filters "Angemeldet" / "Im Setup": one rule with the bot (myRaids.raidFlags), the client filters by them
        ...myRaids.raidFlags(entry),
        ...(own ? planOf(entry.id, stored) : { planToken: "", planBosses: [] }),
    };
}

/** The category names of a server, best-effort. */
function categoryNames(guildId) {
    try {
        return new Map((discord.listCategories(guildId) || []).map((c) => [c.id, c.name]));
    } catch {
        return new Map();
    }
}

/** The kind of a past raid: cancelled, signed off, or played (with or without a place). */
function pastKind(event, status, characters) {
    if (event.status === "cancelled") return "cancelled";
    if (status === "absence") return "absent";
    return characters.every((c) => c.setupState === "notPlaced") ? "notPlaced" : "raid";
}

/** The person's last raids from their own signups (own events of the network's servers), newest first. */
function pastOf(userId, { config, versionId, now }) {
    const servers = new Set(serverIds(config));
    const names = new Map();
    const nameOf = (gid, cid) => {
        if (!names.has(gid)) names.set(gid, categoryNames(gid));
        return names.get(gid).get(cid) || "";
    };
    return Object.entries(signupStore.signupsOfUser(userId))
        .map(([eventId, signup]) => ({ event: getEvent(eventId), signup }))
        .filter(({ event }) => event && servers.has(str(event.guildId)))
        // the sources list a raid as coming up to its start (start >= now in seconds, eventSources): from then on it
        // is a past one - the exact complement, so a running raid is in neither list twice and never missing
        .filter(({ event }) => (Number(event.startTime) || 0) < Math.floor(now / 1000))
        .map(({ event, signup }) => ({ event, signup, versionId: versionOfEvent(event, { config }) }))
        .filter((p) => !versionId || p.versionId === versionId)
        .sort((a, b) => (Number(b.event.startTime) || 0) - (Number(a.event.startTime) || 0))
        .slice(0, PAST)
        .map(({ event, signup, versionId: version }) => {
            const status = signupStatus(signup) || "signed";
            const raids = groupEvents(event);
            const characters = status === "absence" ? [] : myRaids.ownCharacters(raids, event.id, userId, status);
            return agendaRow({
                id: event.id,
                source: "eventhelper",
                guildId: str(event.guildId),
                serverName: serverNameOf(str(event.guildId), config),
                title: event.title || "",
                startTime: Number(event.startTime) || 0,
                categoryId: event.categoryId || "",
                categoryName: nameOf(str(event.guildId), event.categoryId),
                versionId: version,
                kind: pastKind(event, status, characters),
                status,
                raids: raids.length,
                characters,
                softresUrl: "",
            }, { config, now });
        });
}

/**
 * GET /api/profile/raids: the coming raids of every server, soonest first, and with `past` the last ones.
 * `upcoming: false` skips the coming raids (and with them the sources and Discord): the switch "Vergangene Raids"
 * asks the past ones alone and keeps the coming ones it has.
 * @param {{ id: string }} user the session's account - nothing else names a person
 * @param {{ config: object, versionId?: string, past?: boolean, upcoming?: boolean, now?: number }} opts
 * @returns {Promise<{ raids: object[], past: object[], servers: number }>}
 *   servers: how many servers the shown raids are on (the head names it only with more than one)
 */
async function loadProfileRaids(user, { config = {}, versionId = "", past = false, upcoming = true, now = Date.now() } = {}) {
    const uid = str(user && user.id);
    const entries = upcoming ? await myRaids.loadEntries(uid, { config, now }) : [];
    const raids = entries
        .filter((e) => !versionId || e.versionId === versionId)
        .sort((a, b) => a.startTime - b.startTime)
        .slice(0, UPCOMING)
        .map((e) => agendaRow(e, { config, now }));
    return {
        raids,
        past: past ? pastOf(uid, { config, versionId, now }) : [],
        servers: new Set(raids.map((r) => r.guildId).filter(Boolean)).size,
    };
}

module.exports = { loadProfileRaids, UPCOMING, PAST };
