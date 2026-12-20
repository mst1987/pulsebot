// POST /api/ingest/loot — the main endpoint the loot-sync companion tool talks to
// (plus /api/ingest/raids for its raid list, /api/ingest/events for the in-game calendar, /api/ingest/guildbank for guild
// bank scans, /api/ingest/guildbank/handouts for the in-game hand-out list and
// /api/ingest/levelhelper, a silent placeholder since the dungeon best times are gone).
//
// Unlike every other /api/* route this one has no Discord session behind it: the
// uploader runs unattended on a raidleader's PC and authenticates with a bearer
// token (ingestTokenStore.js). apiAccess.js therefore exempts it from the
// session gate and this handler does the whole auth itself.
//
// Nothing uploaded here becomes loot history on its own. A session lands in the
// inbox for a human to confirm — except when that same session was already
// accepted before, in which case its new items append straight to the event it
// was accepted into (see lootInboxStore.js's header for why that matters).
const { ok, error } = require("../../http/apiResponse");
const { readJsonBody } = require("../../http/apiBody");
const { loadEventGroups, eventLookbackSince } = require("../../../services/events/raidEventGroups");
const { addImport: addLootImport, eventsWithLoot } = require("../../../stores/loot/lootStore");
const { rememberFromLoot } = require("../../../services/characters/characterInfo");
const { parseEventHelperSessions, LootParseError } = require("../../../utils/loot/lootImport");
const { linkItemsForImport, enrichForImport, enrichForUpload } = require("../../../services/loot/lootVersion");
const { bestDayMatch } = require("../../loot/lootEventMatch");
const { scoreCandidates, decideCandidates } = require("../../loot/inboxCandidates");
const { verifyToken, touchToken, bearerFrom } = require("../../../stores/loot/ingestTokenStore");
const { upsertPending, resolutionFor, noteAppended, listPending } = require("../../../stores/loot/lootInboxStore");
const { councilRoster } = require("../../loot/lootCouncil");
const { councilOptsFromQuery, categoryOptions } = require("../../loot/councilQuery");
const { councilSyncPayload, councilSyncPayloadV2, councilSyncPayloadV3, councilSyncPayloadV4 } = require("../../loot/councilSync");
const { councilCategoryIds, categoryInstances, categoryCouncil } = require("../../loot/councilView");
const { getConfig } = require("../../../stores/settings/settingsStore");
const { serverIds, serverLabel } = require("../../../services/discord/roles/guildRoles");
const { versionOfEvent, mainVersionFor } = require("../../../services/versions/mainVersion");
const { wclGuildsOf } = require("../../../services/logcheck/wclGuildSettings");
const { serversOfToken, orgaServersOf, isPersonToken, tokenMayLearnClasses, describeServers, versionHead } = require("../../../services/discord/servers/ingestServers");
const discord = require("../../../services/discord/discord");
const { serverWithoutSession, serverContext, guildOfLootEvent } = require("../../../services/loot/lootServer");
const { listKnownCategories } = require("../../../services/categories/categoryNames");
const { ingestScan } = require("../../../services/guildbank/guildBankStock");
const { queueLookups } = require("../../../services/guildbank/itemMeta");
const { queueItemEmojiSync } = require("../../../services/guildbank/itemEmojis");
const { GuildBankParseError } = require("../../../utils/guildbank/guildBankScan");
const { handoutList, reportHandouts, HandoutReportError } = require("../../../services/guildbank/handouts");
const { advanceWaitlist } = require("../../../services/signups/guildBank");
const { eventsSyncPayload, inWindow, INVITES_VERSION } = require("../../loot/eventsSync");
const { publicEventUrl } = require("../../../services/events/icsFeed");
const eventStore = require("../../../stores/events/eventStore");
const { inviteGroupsOf } = require("../../../services/setup/inviteCall");

// How long GET /api/ingest/events waits for Discord to name the raid leaders.
const LEADER_NAME_WAIT_MS = 1500;

/** The token behind the request, or null after sending the 401. */
function requireToken(req, res) {
    const raw = bearerFrom(req);
    if (!raw) {
        error(res, 401, "no_token", "Kein API-Token übermittelt (Authorization: Bearer …).");
        return null;
    }
    const token = verifyToken(raw);
    if (!token) {
        error(res, 401, "bad_token", "API-Token unbekannt oder zurückgezogen.");
        return null;
    }
    return token;
}

/**
 * The servers the key may work on (services/discord/servers/ingestServers.js): the owner's orga servers
 * for a personal key (#1000), `[guildId]` for a server key (#994), null for an old key (the rules
 * from before #994). A personal key whose owner is orga nowhere (any more) gets the 403
 * `no_server` and `undefined` back - the caller stops.
 * @returns {Promise<string[]|null|undefined>}
 */
async function requireServers(token, res) {
    const servers = await serversOfToken(token);
    if (Array.isArray(servers) && !servers.length) {
        error(res, 403, "no_server", "Dieser Schlüssel gilt gerade für keinen Server: Du bist auf keinem Server Orga.");
        return undefined;
    }
    return servers;
}

/** The servers a key searches: its list, else (old key) every configured one. */
function searchServers(servers) {
    return Array.isArray(servers) ? servers : serverIds(getConfig());
}

/**
 * The servers whose raids a key lists (raid list, in-game calendar): its list, else (old key)
 * every configured one, as /api/ingest/me shows it; the first server only when none is configured.
 * The old key once got just the first server, so the tool showed a second server without raids.
 */
function listServers(servers) {
    const list = searchServers(servers);
    return list.length ? list : [serverWithoutSession()];
}

/**
 * When a session started, in ms. The addon's own session start is the honest
 * answer; the earliest award is the fallback for a payload that didn't carry one.
 */
function sessionTime(session) {
    if (session.startedAt) return session.startedAt;
    const times = session.items.map((i) => i.awardedAt || 0).filter(Boolean);
    return times.length ? Math.min(...times) : 0;
}

/**
 * The Raid-Helper event a session most likely belongs to, as a *suggestion* only
 * — the admin confirms it in the inbox. The upload has no session and the addon
 * does not know the Discord server: a key with a server searches only that
 * server's raids (#994), one without the raids of every server; the match
 * carries its server and the card shows there (#919). Best-effort: if Raid-Helper is
 * unreachable the upload still succeeds without a suggestion, because losing the
 * raid's loot to a failed API call would be far worse than losing the convenience.
 */
async function suggestMatch(session, servers) {
    const at = sessionTime(session);
    if (!at) return null;
    try {
        const all = await eventsOfServers(searchServers(servers));
        const { match, candidates, ambiguous } = bestDayMatch(at, all.map((x) => x.ev));
        const shape = (ev) => {
            const found = all.find((x) => x.ev === ev);
            return {
                eventId: ev.id,
                eventLabel: ev.title || ev.id,
                startTime: Number(ev.startTime) || 0,
                categoryId: found ? (found.g.categoryId || "") : "",
                categoryName: found ? (found.g.categoryName || "") : "",
                guildId: found ? found.guildId : "",
            };
        };
        return {
            ambiguous,
            suggested: match ? shape(match) : null,
            candidates: candidates.map(shape),
        };
    } catch (e) {
        console.error("ingest: event match failed:", (e && e.message) || e);
        return null;
    }
}

/**
 * The raid of an upload that names its game version (#1002, web/loot/inboxCandidates.js): the
 * one raid on the key's servers where most recipients signed up, else waiting with every
 * candidate. A failed raid lookup leaves the upload waiting on the key's servers - the loot is
 * never lost over it.
 */
async function candidateMatch(session, servers, meta) {
    const keyServers = Array.isArray(servers) ? servers : [];
    const at = sessionTime(session);
    let candidates = [];
    if (at) {
        try {
            const rows = await eventsOfServers(searchServers(servers));
            candidates = scoreCandidates(session, rows, {
                gameVersion: meta.gameVersion, realm: meta.realm, at, config: getConfig(),
            });
        } catch (e) {
            console.error("ingest: candidate match failed:", (e && e.message) || e);
        }
    }
    return decideCandidates(candidates, keyServers);
}

/**
 * Where a new inbox card goes: its match, its server and (#1002) whether it waits. With a game
 * version the recipients decide between the raids of the key's servers; without one the plain
 * day match as before. Without a suggestion the card shows only on the key's server (#994); a
 * personal key's on the first of its owner's servers (#1000) - never on every server. A clear
 * match (#1002) goes to its raid's server, a waiting upload to its candidates' servers.
 */
async function inboxPlacement(session, servers, meta) {
    if (!meta.gameVersion) {
        return { match: await suggestMatch(session, servers), guildId: servers ? servers[0] : "" };
    }
    const decided = await candidateMatch(session, servers, meta);
    return {
        match: decided.match,
        guildId: decided.waiting ? "" : decided.match.suggested.guildId,
        gameVersion: meta.gameVersion,
        waiting: decided.waiting,
        servers: decided.servers,
    };
}

/** The raids of the given servers, each with its group and server; a raid listed twice counts once. */
async function eventsOfServers(guildIds) {
    const seen = new Set();
    const all = [];
    for (const guildId of guildIds) {
        const { groups } = await loadEventGroups(guildId, { sinceSeconds: eventLookbackSince() });
        for (const g of groups) {
            for (const ev of g.events) {
                if (seen.has(ev.id)) continue;
                seen.add(ev.id);
                all.push({ ev, g, guildId });
            }
        }
    }
    return all;
}

/**
 * The server an open inbox card belongs to: its suggested raid's (the stored
 * server, else the raid's own rule), else the server of the key that sent it;
 * "" for no card or a card of a key without server (it shows on every server).
 */
function cardServer(ctx, entry) {
    if (!entry) return "";
    const suggested = entry.match && entry.match.suggested;
    if (suggested && String(suggested.guildId || "").trim()) return String(suggested.guildId).trim();
    if (suggested && suggested.eventId) return guildOfLootEvent(ctx, suggested.eventId, suggested.categoryId || "");
    return String(entry.guildId || "").trim();
}

async function ingestLoot(req, res) {
    const token = requireToken(req, res);
    if (!token) return;
    const servers = await requireServers(token, res);
    if (servers === undefined) return;

    const body = await readJsonBody(req);
    let parsed;
    try {
        parsed = parseEventHelperSessions(body);
    } catch (e) {
        return error(res, 400, "parse_failed", e instanceof LootParseError ? e.message : "Upload konnte nicht gelesen werden.");
    }
    touchToken(token.id);

    const { meta, sessions } = parsed;
    const ctx = serverContext();
    const results = [];
    for (const session of sessions) {
        if (!session.items.length) {
            results.push({ sessionId: session.sessionId, status: "empty", added: 0 });
            continue;
        }
        const prior = resolutionFor(session.sessionId);
        if (prior && prior.action === "dismissed") {
            results.push({ sessionId: session.sessionId, status: "dismissed", added: 0 });
            continue;
        }
        // A key with servers (#994; a personal key #1000) never touches another server's loot: not
        // the raid a session was accepted into, not an open card of the same session.
        // A card waiting for a list of servers (#1002) belongs to them: a key sharing none of them
        // neither adds its items nor rewrites the card's servers.
        if (servers) {
            const card = listPending().find((p) => p.sessionId === String(session.sessionId || ""));
            const accepted = prior && prior.action === "accepted" && prior.eventId;
            const owner = accepted
                ? guildOfLootEvent(ctx, prior.eventId, prior.categoryId, prior.guildId)
                : cardServer(ctx, card);
            const waitingFor = !accepted && card && card.waiting && Array.isArray(card.servers) ? card.servers : [];
            const foreignWaiting = waitingFor.length > 0 && !waitingFor.some((g) => servers.includes(g));
            if (foreignWaiting || (owner && !servers.includes(owner))) {
                results.push({ sessionId: session.sessionId, status: "other_server", added: 0 });
                continue;
            }
        }
        if (prior && prior.action === "accepted" && prior.eventId) {
            // A confirmed session asks the Wowhead section of its event's version (#750).
            await enrichForImport(session.items, { eventId: prior.eventId, categoryId: prior.categoryId });
            // Already confirmed once — the rest of the raid needs no second click.
            linkItemsForImport(session.items, { eventId: prior.eventId, categoryId: prior.categoryId });
            const { added, skipped } = addLootImport(prior.eventId, session.items, {
                categoryId: prior.categoryId,
                eventLabel: prior.eventLabel,
                guildId: prior.guildId || "",
            });
            if (added) {
                // The classes are shared by every server: the rank of one server does not teach them (#1072).
                if (await tokenMayLearnClasses(token, guildOfLootEvent(ctx, prior.eventId, prior.categoryId, prior.guildId))) rememberFromLoot(session.items);
                // Shown as "+n nachgeliefert" in the inbox's linked list.
                noteAppended(session.sessionId, added);
            }
            results.push({
                sessionId: session.sessionId,
                status: "appended",
                eventId: prior.eventId,
                eventLabel: prior.eventLabel,
                added,
                skipped,
            });
            continue;
        }

        const placement = await inboxPlacement(session, servers, meta);
        const match = placement.match;
        // A pending one has no event yet: the version the upload named, else its suggested raid's.
        await enrichForUpload(session.items, { gameVersion: meta.gameVersion, match });
        const { entry, added, created } = upsertPending(session, {
            realm: meta.realm,
            reporter: meta.reporter,
            addonVersion: meta.addonVersion,
            tokenId: token.id,
            tokenName: token.name,
            ...placement,
        });
        results.push({
            sessionId: session.sessionId,
            status: created ? "pending" : "updated",
            inboxId: entry.id,
            added,
            total: entry.itemCount,
            suggested: match && match.suggested ? match.suggested.eventLabel : "",
            // #1002: no clear raid, the orga assigns it in the inbox
            ...(entry.waiting ? { waiting: true } : {}),
        });
    }

    ok(res, { received: sessions.length, results }, 201);
}

/**
 * Status of each recent raid event for the loot-sync tool's raid list: whether
 * loot is already in the history for it ("done"), whether an upload for it
 * waits unconfirmed in the Addon-Inbox ("pending"), whether one of the tool's
 * local sessions falls on its day and could be uploaded for it ("ready"), or
 * neither ("empty"). Pure and side-effect-free — the caller supplies
 * everything read from disk/the Raid-Helper API, so this is unit-testable with
 * plain object literals, no mocking needed.
 *
 * A session already sitting in the inbox (pending or resolved) is never
 * offered as "ready" again — re-clicking upload for a raid that was already
 * sent would just look like nothing happened. "done" means the loot really is
 * in the history (or the session was accepted into the event); an inbox card
 * that only *suggests* the event is "pending", whichever PC uploaded it. It
 * used to count as "done", and the tool then showed "Importiert" for a raid
 * whose loot page was still empty.
 *
 * @param {object[]} events    recent events (both sources), as loadEventGroups() gives them,
 *                             each already carrying its own `categoryId`/`categoryName`
 * @param {object[]} sessions  the sync tool's local sessions:
 *                             { sessionId, startedAt, items, gargul, rclc, excluded }
 * @param {{ lootedEventIds: Set<string>, pending: object[], resolutionFor: (id: string) => object|null }} known
 */
function computeRaidStatus(events, sessions, { lootedEventIds, pending, resolutionFor: resolveSession }) {
    const pendingBySession = new Map(pending.map((p) => [p.sessionId, p]));
    const alreadySent = (sessionId) => pendingBySession.has(sessionId) || Boolean(resolveSession(sessionId));

    const doneEventIds = new Set(lootedEventIds);
    for (const session of sessions) {
        const sessionId = String(session.sessionId || "");
        if (!sessionId) continue;
        const resolved = resolveSession(sessionId);
        if (resolved && resolved.eventId) doneEventIds.add(resolved.eventId);
    }

    // Every unconfirmed inbox card that names an event — not only the ones
    // this PC sent: a card from another raidleader's upload waits just as much.
    const inboxByEventId = new Map();
    for (const entry of pending) {
        const eventId = entry?.match?.suggested?.eventId;
        if (eventId && !inboxByEventId.has(eventId)) inboxByEventId.set(eventId, entry);
    }

    const readyByEventId = new Map();
    for (const session of sessions) {
        if (session.excluded) continue;
        const sessionId = String(session.sessionId || "");
        if (!sessionId || alreadySent(sessionId)) continue;
        const at = Number(session.startedAt) || 0;
        if (!at) continue;
        const { match } = bestDayMatch(at, events);
        if (match && !readyByEventId.has(match.id)) readyByEventId.set(match.id, session);
    }

    return events
        .map((ev) => {
            const done = doneEventIds.has(ev.id);
            const inbox = done ? null : inboxByEventId.get(ev.id) || null;
            const session = done || inbox ? null : readyByEventId.get(ev.id) || null;
            return {
                eventId: ev.id,
                title: ev.title || ev.id,
                startTime: Number(ev.startTime) || 0,
                categoryId: ev.categoryId || "",
                categoryName: ev.categoryName || "",
                // The raid's server and game version (#1001): a personal key lists every
                // orga server's raids together, the tool groups them by both.
                guildId: ev.guildId || "",
                gameVersion: ev.gameVersion || "",
                source: ev.source || "",
                status: done ? "done" : inbox ? "pending" : session ? "ready" : "empty",
                matchedSessionId: session ? session.sessionId : null,
                itemCount: session ? Number(session.items) || 0 : null,
                gargul: session ? Number(session.gargul) || 0 : null,
                rclc: session ? Number(session.rclc) || 0 : null,
                // How much waits in the inbox card — "41 Items warten auf Bestätigung".
                inboxItems: inbox ? Number(inbox.itemCount) || (inbox.items || []).length : null,
            };
        })
        .sort((a, b) => b.startTime - a.startTime);
}

/**
 * POST /api/ingest/raids — same bearer-token auth as ingestLoot above. The
 * loot-sync tool sends its local sessions' aggregate fields (no item detail
 * needed) and gets back the recent raids with their status, so its raid list
 * can show "done"/"pending"/"ready"/"empty" without re-implementing the Europe/Berlin
 * day-match this project already trusts for the real upload (see
 * computeRaidStatus() and lootEventMatch.js's bestDayMatch()).
 */
async function ingestRaidStatus(req, res) {
    const token = requireToken(req, res);
    if (!token) return;
    const servers = await requireServers(token, res);
    if (servers === undefined) return;
    touchToken(token.id);

    const body = await readJsonBody(req);
    const sessions = Array.isArray(body.sessions) ? body.sessions : [];

    // No session behind the token: the key's servers (#994; a personal key every orga server of
    // its owner together, #1000), an old key every configured server, as /api/ingest/me lists them.
    const found = await eventsOfServers(listServers(servers));
    const config = getConfig();
    const events = found.map(({ ev, g, guildId }) => {
        const categoryId = g.categoryId || "";
        return {
            ...ev,
            categoryId,
            categoryName: g.categoryName || "",
            guildId,
            gameVersion: versionOfEvent({ ...ev, categoryId }, { config }),
        };
    });

    const raids = computeRaidStatus(events, sessions, {
        lootedEventIds: new Set(eventsWithLoot().map((e) => e.eventId)),
        pending: listPending(),
        resolutionFor,
    });

    ok(res, { raids });
}

/**
 * The leaders' display names of the raids, keyed "guildId:userId" — best
 * effort: a leader Discord does not answer for within the wait stays out ("").
 */
async function leaderNamesOf(found) {
    const idsByGuild = new Map();
    for (const { ev, guildId } of found) {
        if (!ev.leaderId) continue;
        if (!idsByGuild.has(guildId)) idsByGuild.set(guildId, new Set());
        idsByGuild.get(guildId).add(String(ev.leaderId));
    }
    // Every server at once, so the answer waits at most one LEADER_NAME_WAIT_MS.
    const answers = await Promise.all([...idsByGuild].map(async ([guildId, ids]) => {
        try {
            return [guildId, (await discord.resolveUserNames(guildId, [...ids], { waitMs: LEADER_NAME_WAIT_MS })) || {}];
        } catch {
            return [guildId, {}];
        }
    }));
    const names = {};
    for (const [guildId, answer] of answers) {
        for (const [id, name] of Object.entries(answer)) if (name) names[`${guildId}:${id}`] = String(name);
    }
    return names;
}

/**
 * GET /api/ingest/events — the upcoming raids of the key's servers for the sync
 * tool, which writes them into EventsData.lua; the EventHelperSync addon creates
 * guild signup events in the in-game calendar from them. Same bearer-token auth
 * and server scoping as /api/ingest/raids, both sources (own + Raid-Helper),
 * from 6 h ago to 28 days ahead, soonest first, cancelled raids flagged
 * (web/loot/eventsSync.js, docs/loot-import.md).
 */
async function ingestEvents(req, res, url) {
    const token = requireToken(req, res);
    if (!token) return;
    const servers = await requireServers(token, res);
    if (servers === undefined) return;
    touchToken(token.id);

    const now = Date.now();
    const nowSeconds = Math.floor(now / 1000);
    const found = (await eventsOfServers(listServers(servers)))
        .filter(({ ev }) => inWindow(ev.startTime, nowSeconds));
    const config = getConfig();
    // Version 2 (the setup's invite list) only for a reader asking for it: a
    // published sync tool knowing version 1 rejects any higher one. The list goes
    // only to a personal key, for the raids its owner leads.
    const params = url ? url.searchParams : new URLSearchParams();
    const version = Number(params.get("v")) >= INVITES_VERSION ? INVITES_VERSION : 1;
    const ownerId = version >= INVITES_VERSION && isPersonToken(token) ? String(token.ownerId).trim() : "";
    const ownRaids = ownerId ? storedRaidsLedBy(found, ownerId) : new Map();
    ok(res, eventsSyncPayload(found, {
        now,
        leaderNames: await leaderNamesOf(found),
        versionOf: (ev) => versionOfEvent(ev, { config }),
        labelOf: (guildId) => serverLabel(guildId, config),
        urlOf: (ev) => publicEventUrl(ev.id),
        version,
        ownerId,
        raidOf: (ev) => ownRaids.get(String(ev.id)) || null,
        groupsOf: inviteGroupsOf,
    }));
}

/**
 * The stored raids of the own rows `ownerId` leads, keyed by the raid's id — a
 * further raid of a raid group (#811) is a row of its own with its own leader
 * and setup. The rows carry no setup, hence one pass over the event store, and
 * none when the owner leads no row.
 */
function storedRaidsLedBy(found, ownerId) {
    const ids = new Set(found
        .filter(({ ev }) => ev.source === "eventhelper" && String(ev.leaderId || "").trim() === ownerId)
        .map(({ ev }) => String(ev.id)));
    const byId = new Map();
    if (!ids.size) return byId;
    for (const raid of eventStore.listEvents("", { siblings: true, where: (e) => ids.has(String(e.id)) })) {
        byId.set(String(raid.id), raid);
    }
    return byId;
}

/**
 * GET /api/ingest/council - the slim loot-council roster for the sync tool,
 * same bearer-token auth as the uploads. The tool writes it into a Lua file the
 * in-game addon reads: each raider's need weighting and what they received.
 *
 * Four versions (docs/loot-import.md):
 *   v4 - `?v=4` (or higher) and no `category`: the version 3 categories grouped
 *        by server and game version, with realm and WoW guilds (#1001) - a
 *        personal key works on several servers.
 *   v3 - `?v=3` and no `category`: version 2 with every council
 *        role, the roster status, loot points, tenure and each category's own
 *        weighting and item classes (#670) - the sync tools from 1.14.0.
 *   v2 - `?v=2` (or `?categories=council`) and no `category`: every category
 *        whose loot system is Loot-Council, each built with the view the orga
 *        stored for it on the council page (role, tiers, raids, BiS list,
 *        version) through the page's own path, armory step included
 *        (councilView.js) - the game shows exactly what the page shows.
 *   v1 - everything else, unchanged for the sync tools up to 1.9.0, which send
 *        `category`/`role` and accept only version 1: one category, filtered by
 *        those two only, stored data only.
 */
async function ingestCouncil(req, res, url) {
    const token = requireToken(req, res);
    if (!token) return;
    const servers = await requireServers(token, res);
    if (servers === undefined) return;
    touchToken(token.id);

    const params = url ? url.searchParams : new URLSearchParams();
    if (!params.has("category") && Number(params.get("v")) >= 4) {
        return ok(res, councilSyncPayloadV4(await councilServers(servers)));
    }
    if (!params.has("category") && Number(params.get("v")) >= 3) {
        return ok(res, councilSyncPayloadV3(await councilEntries(servers)));
    }
    if (!params.has("category") && (params.get("v") === "2" || params.get("categories") === "council")) {
        return ok(res, councilSyncPayloadV2(await councilEntries(servers)));
    }
    // v1: only the two documented filters count; the tool never narrows by tier or version.
    // No session: the asked category's server when the key may work on it, else the key's (first)
    // server (#994, #1000); an old key the asked category's server, else the first server (#919).
    // A key with servers never reads a category of another server.
    const ctx = serverContext();
    const asked = params.get("category") || "";
    const askedServer = asked ? serverWithoutSession(asked, ctx) : "";
    const category = servers && asked && !servers.includes(askedServer) ? "" : asked;
    const guildId = servers ? (category ? askedServer : servers[0]) : serverWithoutSession(category, ctx);
    const opts = councilOptsFromQuery(new URLSearchParams({
        category,
        role: params.get("role") || "",
    }), { guildId });
    const built = councilRoster(opts);
    ok(res, councilSyncPayload(built, {
        categoryId: opts.categoryId,
        categories: servers
            ? categoryOptions(guildId).filter((c) => servers.includes(serverWithoutSession(c.id, ctx)))
            : categoryOptions(guildId),
        role: opts.role,
        bisTierDerived: !opts.bisTier,
    }));
}

/**
 * Every Loot-Council category with its profile's view, one after another (the
 * armory cache is shared) - what versions 2 and 3 are built from.
 *
 * Since #676 a council runs per roster: a roster with category runs on the
 * category's loot system, so "every Loot-Council roster with category" plus
 * "every Loot-Council category without roster" is exactly the list of
 * Loot-Council categories - `id` stays the category id, weights and view come
 * from the roster's profile (categoryCouncil). A roster WITHOUT category is
 * left out: the addon picks a council by the raid's instances, and such a
 * roster has no raid template to name them (docs/loot-import.md).
 *
 * `guildIds` (the upload key's servers, #994/#1000): only the categories of
 * those servers (the same rule categoryCouncil() places them by); null = every
 * server (an old key).
 */
async function councilEntries(guildIds = null) {
    const list = Array.isArray(guildIds) ? guildIds : null;
    const config = getConfig();
    // Live names first, else the ones seen earlier (categoryNames.js). The token
    // request has no session and the categories span every server (#919): each
    // name comes from the server that has the category.
    const names = new Map();
    for (const gid of list || serverIds(config)) {
        for (const c of listKnownCategories(gid)) if (c.name && !names.has(c.id)) names.set(c.id, c.name);
    }
    const ctx = serverContext();
    const ids = councilCategoryIds(config).filter((id) => !list || list.includes(serverWithoutSession(id, ctx)));
    const entries = [];
    for (const id of ids) {
        const { opts, built, profile, roster } = await categoryCouncil(id);
        entries.push({ id, name: names.get(id) || id, opts, built, instances: categoryInstances(config, id, opts.guildId), profile, roster });
    }
    return entries;
}

/**
 * The Loot-Council categories of version 4 (#1001), grouped: per server of the
 * key (an old key: every server) its Discord name and settings label, per game
 * version its realm (version settings of that server) and the WoW guilds the
 * server set up for it (WCL guilds), below them the categories as
 * councilEntries() builds them. A category belongs to the server
 * categoryCouncil() places it on and to its category's main version.
 * @param {string[]|null} guildIds
 */
async function councilServers(guildIds = null) {
    const config = getConfig();
    const ctx = serverContext();
    const entries = await councilEntries(guildIds);
    const names = new Map((discord.listGuilds() || []).map((g) => [String(g.id), String(g.name || "")]));
    const serverOf = new Map(entries.map((entry) => [entry.id, String(serverWithoutSession(entry.id, ctx) || "")]));
    // An old key (null) gets every category, as in v3: besides the configured servers also the
    // server of a category that is missing from discordServers.servers (#926) - or "" when no
    // server is configured at all.
    const ids = Array.isArray(guildIds) ? guildIds : [...new Set([...serverIds(config), ...serverOf.values()])];
    return ids.map((guildId) => {
        const byVersion = new Map();
        for (const entry of entries) {
            if (serverOf.get(entry.id) !== guildId) continue;
            const versionId = mainVersionFor({ categoryId: entry.id, config });
            if (!byVersion.has(versionId)) byVersion.set(versionId, []);
            byVersion.get(versionId).push(entry);
        }
        const guilds = wclGuildsOf(guildId, { config });
        return {
            guildId,
            name: names.get(guildId) || "",
            label: serverLabel(guildId, config),
            versions: [...byVersion].map(([id, list]) => ({
                ...versionHead(id, guildId, config),
                guilds: guilds.filter((g) => g.versionId === id)
                    .map((g) => ({ name: g.guildName, realm: g.realm, region: g.region })),
                entries: list,
            })),
        };
    });
}

/**
 * POST /api/ingest/guildbank — a guild bank scan from the sync tool
 * (`eventhelper-guildbank` v1, utils/guildbank/guildBankScan.js), same
 * bearer-token auth as the loot upload. The scan replaces the bank's stock;
 * what the orga decided per item stays (stores/loot/guildBankStockStore.js). Item
 * names are looked up on Wowhead only after the answer went out.
 */
async function ingestGuildBank(req, res) {
    const token = requireToken(req, res);
    if (!token) return;
    const servers = await requireServers(token, res);
    if (servers === undefined) return;

    const body = await readJsonBody(req);
    let result;
    try {
        result = ingestScan(body, { token, servers });
    } catch (e) {
        if (e instanceof GuildBankParseError) return error(res, 400, "parse_failed", e.message);
        throw e;
    }
    touchToken(token.id);
    // another server's bank (#994): nothing stored, no waiting list, no DMs
    if (result.code) return error(res, 403, result.code, result.error);

    const { scan, status, bank, newItems, lookups } = result;
    ok(res, {
        status,
        bankKey: bank.key,
        gameVersion: bank.gameVersion,
        guild: bank.guild,
        realm: bank.realm,
        pending: bank.pending,
        scannedAt: bank.scannedAt,
        tabs: scan.tabs.length,
        items: Object.keys(scan.items).length,
        newItems: newItems.length,
    }, 201);
    if (lookups.length) queueLookups(bank.gameVersion, lookups);
    // items already on "give" get (or keep) their emoji (#633); the sync runs in the background
    if (status !== "stale" && bank.counts && bank.counts.give > 0) queueItemEmojiSync();
    // new stock: the waiting list moves up (#775), cards and DMs in the background
    if (status !== "stale") advanceWaitlist({ bankKey: bank.key }).catch(() => {});
}

/**
 * GET /api/ingest/guildbank/handouts[?bank=<key>] — the confirmed guild bank
 * requests per bank for the addon's hand-out list (#634), same bearer-token
 * auth. Format "eventhelper-guildbank-handouts" v1, services/guildbank/handouts.js.
 */
async function ingestHandoutList(req, res, url) {
    const token = requireToken(req, res);
    if (!token) return;
    const servers = await requireServers(token, res);
    if (servers === undefined) return;
    touchToken(token.id);
    const bankKey = url ? url.searchParams.get("bank") || "" : "";
    ok(res, handoutList({ token, servers, bankKey }));
}

/**
 * POST /api/ingest/guildbank/handouts { done: [id | { id, via, by, at }] } —
 * what was ticked off (or mailed) in game: each confirmed request is handed
 * out. Idempotent; per-id results, never a failure for a bad id.
 */
async function ingestHandoutReport(req, res) {
    const token = requireToken(req, res);
    if (!token) return;
    const servers = await requireServers(token, res);
    if (servers === undefined) return;
    const body = await readJsonBody(req);
    let result;
    try {
        result = await reportHandouts(body, { token, servers });
    } catch (e) {
        if (e instanceof HandoutReportError) return error(res, 400, "parse_failed", e.message);
        throw e;
    }
    touchToken(token.id);
    ok(res, result);
}

/**
 * POST /api/ingest/levelhelper - silent placeholder: the dungeon best times are gone (13.12.2026),
 * but the released sync app still uploads the LevelHelper runs every few minutes and would show an
 * error on a 404. Same bearer-token auth as the loot upload; nothing is read, checked or stored.
 * Answer: `{ ok: true, ignored: true }`.
 * Remove once a sync app without the LevelHelper upload is released (docs/loot-import.md).
 */
async function ingestLevelHelperRuns(req, res) {
    const token = requireToken(req, res);
    if (!token) return;
    ok(res, { ok: true, ignored: true });
}

/**
 * GET /api/ingest/me - who the sync app is connected as (#1000): `owner: { name }` for a personal key
 * (its Discord name, else the name saved at creation; null for a server or an old key) and every server
 * the key works on with its Discord name, label, the owner's role there and its versions
 * (`{ id, short, realm }`). `legacy: { guildId }` for a server key (its one server, role ""); null for
 * a personal key and for an old key (which lists every server: the rules from before #994). A
 * personal key whose owner is orga nowhere answers with an empty list, not a 403 - the app shows why.
 */
async function ingestMe(req, res) {
    const token = requireToken(req, res);
    if (!token) return;
    touchToken(token.id);
    const config = getConfig();
    const own = String(token.guildId || "").trim();
    let servers;
    let owner = null;
    if (isPersonToken(token)) {
        let name = "";
        servers = await orgaServersOf(token.ownerId, { config });
        for (const { guildId } of servers) {
            try {
                const names = (await discord.resolveUserNames(guildId, [token.ownerId])) || {};
                name = String(names[token.ownerId] || "");
            } catch {
                name = "";
            }
            if (name) break;
        }
        const saved = String(token.createdBy || "").trim();
        owner = { name: name || (saved !== String(token.ownerId) ? saved : "") };
    } else {
        servers = (own ? [own] : serverIds(config)).map((guildId) => ({ guildId, role: "" }));
    }
    ok(res, {
        owner,
        servers: describeServers(servers, { config }),
        legacy: !isPersonToken(token) && own ? { guildId: own } : null,
    });
}

/** The routes of this module: the router dispatches on them, apiAccess.js gates on their area (docs/web-admin.md). */
const routes = [
    { method: "GET", path: "/api/ingest/me", handler: ingestMe, auth: "token" },
    { method: "POST", path: "/api/ingest/loot", handler: ingestLoot, auth: "token" },
    { method: "POST", path: "/api/ingest/raids", handler: ingestRaidStatus, auth: "token" },
    { method: "GET", path: "/api/ingest/events", handler: ingestEvents, auth: "token" },
    { method: "GET", path: "/api/ingest/council", handler: ingestCouncil, auth: "token" },
    { method: "POST", path: "/api/ingest/guildbank", handler: ingestGuildBank, auth: "token" },
    { method: "GET", path: "/api/ingest/guildbank/handouts", handler: ingestHandoutList, auth: "token" },
    { method: "POST", path: "/api/ingest/guildbank/handouts", handler: ingestHandoutReport, auth: "token" },
    { method: "POST", path: "/api/ingest/levelhelper", handler: ingestLevelHelperRuns, auth: "token" },
];

module.exports = {
    ingestMe, ingestLoot, ingestRaidStatus, ingestEvents, ingestCouncil, ingestGuildBank, ingestHandoutList, ingestHandoutReport, ingestLevelHelperRuns,
    computeRaidStatus, routes,
};
