// "Meine Raids" for one member (/meineraids, canvas D3): the coming raids of every server of the network the member is
// on, each with the member's answer and where the APPROVED setup puts each of their characters — a draft is never
// shown. Raids the member did not answer yet are listed only where they may sign up (the same rules as the web's
// signup list, signupAccess.js); a raid of a server the member is not on only when they signed up there anyway.
//
// Raid-Helper raids come from the sync snapshot (loadEventGroups → fetchEventsCached) — nothing here asks
// Raid-Helper live (one shared daily limit), and their setup is not known: they show the answer only.
//
// A raid group (#811) is one entry: the raiders sign up at its first raid, every raid has its own setup — a
// placement in a further raid reads "Raid 2 · Gruppe 1".
const discord = require("../discord/discord");
const { serverIds } = require("../discord/roles/guildRoles");
const { serverNameOf } = require("./partnerJoinHint");
const { loadEventGroups } = require("../events/raidEventGroups");
const { upcomingRows } = require("../events/overview/raidListing");
const { getEvent } = require("../../stores/events/eventStore");
const { getSignup } = require("../../stores/events/signupStore");
const { signupAccess, inEventCategories } = require("./signupAccess");
const { allowedStatuses } = require("./signupService");
const { migrateSignup } = require("./signupCharacters");
const { approvedSetupOf } = require("../setup/setupCore");
const { versionOfEvent } = require("../versions/mainVersion");
const { signupStatus } = require("../../utils/attendance");
const { isRaidSibling, raidIndexOf } = require("../../utils/raidGroup");
const linkCheck = require("../discord/linkCheck");

/** How long one server's member lookup may take before its roles count as unknown. */
const ROLE_WAIT_MS = 2500;
/** Answers that put a member into the raid list; "absence" goes to the "Außerdem" line. */
const ATTENDING = new Set(["signed", "late", "tentative", "bench"]);
/**
 * The filters of "Meine Raids" (web chips and the bot's option `filter`): every raid, the ones the member signed up
 * for, or the ones an APPROVED setup puts them in (group or bench).
 */
const MY_RAIDS_FILTERS = ["all", "signedUp", "inSetup"];

const str = (v) => (v === null || v === undefined ? "" : String(v));

/**
 * Every place the approved setups of a raid (group) give one character of the member:
 * `[{ raidIndex, group, bench }]` — `group` the group number, `bench` true on the bench.
 */
function placesOf(raids, userId, character) {
    const uid = str(userId);
    const name = str(character).toLowerCase();
    const same = (s) => s && str(s.userId) === uid && (!name || str(s.character).toLowerCase() === name);
    const out = [];
    for (const ev of raids) {
        const setup = approvedSetupOf(ev);
        if (!setup) continue;
        for (const g of setup.groups || []) {
            if ((g.slots || []).some(same)) out.push({ raidIndex: raidIndexOf(ev), group: Number(g.index) || 0, bench: false });
        }
        if ((setup.bench || []).some(same)) out.push({ raidIndex: raidIndexOf(ev), group: 0, bench: true });
    }
    return out;
}

/** The member's characters of an own raid with their place: `[{ name, spec, status, places, setupState }]`. */
function ownCharacters(raids, eventId, userId, fallbackStatus) {
    const signup = migrateSignup(getSignup(eventId, userId)) || null;
    const chars = signup && Array.isArray(signup.characters) && signup.characters.length
        ? signup.characters
        : [{ character: (signup && signup.character) || "", spec: (signup && signup.spec) || "", status: fallbackStatus }];
    const approved = raids.filter((ev) => approvedSetupOf(ev)).length;
    // Placed nowhere: "Nicht aufgestellt" once every raid of the group has its approved setup, before that "Noch kein Setup".
    const unplaced = approved && approved === raids.length ? "notPlaced" : "noSetup";
    return chars.map((c) => {
        // A character without a name (an old signup with a spec only) is placed by the account.
        const places = placesOf(raids, userId, c.character);
        return {
            name: str(c.character),
            spec: str(c.spec),
            status: str(c.status || fallbackStatus),
            places,
            setupState: places.length ? (places.some((p) => !p.bench) ? "group" : "bench") : unplaced,
        };
    });
}

/** The fields every entry has. */
function baseEntry(row, { guildId, serverName, own, versionId, status }) {
    return {
        id: row.id,
        guildId,
        serverName,
        source: own ? "eventhelper" : "raidhelper",
        title: row.title || "",
        startTime: Number(row.startTime) || 0,
        channelId: row.channelId || "",
        categoryId: row.categoryId || "",
        categoryName: row.categoryName || "",
        versionId,
        status,
        softresUrl: (row.softres && linkCheck.externalLink(row.softres.url)) || "",
    };
}

/** Further raids of a raid group (#811) by the id of the group's first raid. */
function siblingMap(events) {
    const out = new Map();
    for (const e of events) {
        if (!isRaidSibling(e)) continue;
        const list = out.get(str(e.raidGroupId)) || [];
        list.push(e);
        out.set(str(e.raidGroupId), list);
    }
    return out;
}

/** A raid and the further raids of its group, in order (their stored copies where there are). */
function groupRaids(stored, siblings) {
    return [stored, ...siblings.map((s) => getEvent(s.id) || s)].sort((a, b) => raidIndexOf(a) - raidIndexOf(b));
}

/** The entry of a raid the member is signed up for (signed / tentative / late). */
function attendingEntry(base, { own, row, stored, siblings, uid, answer, guildId }) {
    if (!own) {
        return {
            ...base,
            kind: "raid",
            characters: [{ name: "", spec: "", specName: str(answer.specName), status: base.status, places: [], setupState: "" }],
            messageUrl: linkCheck.messageLink(guildId, row.channelId, row.id),
        };
    }
    const raids = groupRaids(stored, siblings);
    const characters = ownCharacters(raids, row.id, uid, base.status);
    const placed = characters.some((c) => c.places.length);
    const notPlaced = !placed && characters.every((c) => c.setupState === "notPlaced");
    return {
        ...base,
        kind: notPlaced ? "notPlaced" : "raid",
        raids: raids.length,
        characters,
        inSetup: placed,
        raidplanUrl: linkCheck.webTarget("raidplan", row.id),
    };
}

/**
 * A raid without an answer counts only where the member may sign up, never on a server they are not on. Unknown roles
 * (null: server not cached, lookup timed out) count as no (Projektfalle 31, docs/signups.md): an open or PuG category
 * would let anyone through, and the one-click signup does not check membership itself.
 */
function mayOpen({ own, row, ev, stored, categoryId, versionId, uid, roleIds, config, now }) {
    if (!Array.isArray(roleIds)) return false;
    if (!inEventCategories(row.categoryId, config)) return false;
    const access = signupAccess(categoryId, { userId: uid, roleIds, config, versionId });
    if (access.allowed !== true) return false;
    if (!own) return (Number(row.startTime) || 0) * 1000 > now;
    return !stored.signupsClosed && allowedStatuses({ ...stored, ...ev }, { now }).includes("signed");
}

/**
 * The raids of one server, from its loadEventGroups() groups.
 * @param {object[]} groups
 * @param {{ guildId: string, serverName: string, userId: string, roleIds: string[]|null|false, config: object, now?: number }} opts
 *   roleIds: the member's roles there, null when unknown, false when the member is not on the server.
 * @returns {object[]} entries (see buildMyRaids)
 */
function raidsOfServer(groups, { guildId, serverName = "", userId, roleIds, config = {}, now = Date.now() }) {
    const uid = str(userId);
    const byId = new Map((groups || []).flatMap((g) => (g.events || []).map((e) => [e.id, e])));
    const siblingsOf = siblingMap(byId.values());
    const out = [];
    for (const row of upcomingRows(groups)) {
        const ev = byId.get(row.id) || {};
        if (isRaidSibling(ev)) continue;
        const own = (row.source || "raidhelper") === "eventhelper";
        const stored = own ? (getEvent(row.id) || {}) : {};
        const categoryId = stored.categoryId || row.categoryId;
        const versionId = versionOfEvent({ ...stored, ...ev, categoryId }, { config });
        const answer = [...(ev.signUps || [])].reverse().find((s) => s && str(s.userId) === uid) || null;
        const status = answer ? signupStatus(answer) : "";
        const base = baseEntry(row, { guildId, serverName, own, versionId, status });
        if (own && stored.status === "cancelled") {
            // the place it had stays known: the filter "Im Setup" keeps a cancelled raid the member stood in - but only
            // while the answer still attends; a sign-off never counts as a setup place, even if one was left over
            const raids = groupRaids(stored, siblingsOf.get(str(row.id)) || []);
            const inSetup = ATTENDING.has(status) && placesOf(raids, uid, "").length > 0;
            if (answer) out.push({ ...base, kind: "cancelled", inSetup });
        } else if (status === "absence") {
            out.push({ ...base, kind: "absent" });
        } else if (answer && ATTENDING.has(status)) {
            out.push(attendingEntry(base, { own, row, stored, siblings: siblingsOf.get(str(row.id)) || [], uid, answer, guildId }));
        } else if (!answer && mayOpen({ own, row, ev, stored, categoryId, versionId, uid, roleIds, config, now })) {
            out.push({ ...base, kind: "open", messageUrl: own ? "" : linkCheck.messageLink(guildId, row.channelId, row.id) });
        }
    }
    return out;
}

/**
 * What a raid of "Meine Raids" is for the filters - the one rule of the web (as flags on each row) and the bot:
 *   signedUp  the member's own answer is signed, late, tentative or bench (a cancelled raid keeps its answer)
 *   inSetup   an approved setup puts at least one of their characters in a group or on the bench
 * Raid-Helper raids have no known setup: never inSetup.
 * @param {{ status?: string, inSetup?: boolean, characters?: { places?: object[] }[] }} entry
 * @returns {{ signedUp: boolean, inSetup: boolean }}
 */
function raidFlags(entry) {
    const e = entry || {};
    return {
        signedUp: ATTENDING.has(str(e.status)),
        inSetup: e.inSetup === true || (e.characters || []).some((c) => c && Array.isArray(c.places) && c.places.length > 0),
    };
}

/** A filter of MY_RAIDS_FILTERS; anything else is "all". */
function normalizeFilter(filter) {
    return MY_RAIDS_FILTERS.includes(filter) ? filter : "all";
}

/** Whether a raid passes a filter (see raidFlags). */
function matchesFilter(entry, filter) {
    const f = normalizeFilter(filter);
    return f === "all" || raidFlags(entry)[f] === true;
}

/**
 * The whole list over every server, soonest first; with a `filter` only the raids it keeps, so the counts and the
 * line below the raids follow it.
 * @returns {{ raids: object[], others: object[], counts: { mine: number, inSetup: number, noAnswer: number },
 *   versions: string[], servers: string[] }}
 *   raids: the sections (kind "raid" with the member's answer, kind "open" without one); others: cancelled,
 *   signed off ("absent") and not placed raids for the line below them.
 */
function buildMyRaids(entries, { filter = "all" } = {}) {
    const all = (entries || []).filter((e) => matchesFilter(e, filter)).sort((a, b) => a.startTime - b.startTime);
    const raids = all.filter((e) => e.kind === "raid" || e.kind === "open");
    const others = all.filter((e) => ["cancelled", "absent", "notPlaced"].includes(e.kind));
    const mine = all.filter((e) => e.kind === "raid" || e.kind === "notPlaced");
    const shown = [...raids, ...others];
    return {
        raids,
        others,
        counts: {
            mine: mine.length,
            inSetup: mine.filter((e) => e.inSetup).length,
            noAnswer: raids.filter((e) => e.kind === "open").length,
        },
        versions: [...new Set(shown.map((e) => e.versionId).filter(Boolean))],
        servers: [...new Set(shown.map((e) => e.serverName).filter(Boolean))],
    };
}

/**
 * Load "Meine Raids" of a member over every server of the network (see the head comment). Each server's member lookup
 * waits at most ROLE_WAIT_MS; a server whose raids cannot be read is left out.
 * @param {string} userId
 * @param {{ config: object, now?: number, filter?: string }} opts  filter: one of MY_RAIDS_FILTERS (default "all")
 */
async function loadMyRaids(userId, { config = {}, now = Date.now(), filter = "all" } = {}) {
    return buildMyRaids(await loadEntries(userId, { config, now }), { filter });
}

/**
 * The entries of every server of the network, unsorted (raidsOfServer per server): loadMyRaids' list before
 * buildMyRaids splits it. The web's "Meine Raids" (web/signups/profileRaids.js) words the same entries for the profile.
 * @param {string} userId
 * @param {{ config: object, now?: number }} opts
 * @returns {Promise<object[]>}
 */
async function loadEntries(userId, { config = {}, now = Date.now() } = {}) {
    const uid = str(userId);
    const lists = await Promise.all(serverIds(config).map(async (guildId) => {
        try {
            const [roleIds, loaded] = await Promise.all([
                discord.memberRoleIds(guildId, uid, { absentAs: false, waitMs: ROLE_WAIT_MS }),
                loadEventGroups(guildId),
            ]);
            return raidsOfServer((loaded && loaded.groups) || [], {
                guildId, serverName: serverNameOf(guildId, config), userId: uid, roleIds, config, now,
            });
        } catch {
            return [];
        }
    }));
    return lists.flat();
}

module.exports = {
    loadMyRaids, loadEntries, buildMyRaids, raidsOfServer, placesOf, ownCharacters,
    MY_RAIDS_FILTERS, raidFlags, matchesFilter, normalizeFilter,
};
