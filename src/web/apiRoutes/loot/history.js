const log = require("../../../logger").child("lootHistory");
const { ok, error } = require("../../http/apiResponse");
const { withUser } = require("../../http/apiHandler");
const { activeGuildFor } = require("../../http/activeGuild");
const { mayUseServer, onlyByRank } = require("../../http/serverQuery");
const { loadEventGroups, eventLookbackSince } = require("../../../services/events/raidEventGroups");
const { loadRecentEvents, annotateUpcomingExtras } = require("../../dashboard/dashboardData");
const { getConfig, saveConfig } = require("../../../stores/settings/settingsStore");
const { listLogs } = require("../../../stores/loot/logStore");
const { deleteLogKeepingReportGuild } = require("../../../services/logcheck/reportGuild");
const { logPostedAt } = require("../../../services/logcheck/reportList");
const {
    addImport: addLootImport, listByEvent: listLootByEvent, listByCharacter: listLootByCharacter, eventsWithLoot, clearEvent: clearLootEvent,
    setEventCategory: setLootEventCategory, removeItems: removeLootItems, repairItemNames: repairLootItemNames,
    decorate: decorateLootItem, listAll: listAllLoot,
} = require("../../../stores/loot/lootStore");
const { lootStats } = require("../../../services/loot/lootStats");
const { listAwards } = require("../../loot/lootAwards");
const { withClassLook: withLootClassLook, withUploadClassLook } = require("../../loot/lootClassLook");
const { lootCatalog, suggestedContents } = require("../../loot/lootCatalog");
const { reasonCatalog } = require("../../../utils/loot/lootReasons");
const { rememberFromLoot: rememberClassesFromLoot, annotatedCharacters, resolveMissing } = require("../../../services/characters/characterInfo");
const { getCharacter, characterMap } = require("../../../stores/roster/characterStore");
const { loadCharGear } = require("../../../services/characters/charGear");
const { issuesForCharacter } = require("../../characters/charGearIssues");
const { parseLoot, buildManualItem, detectImportDate, nameKeyOf, LootParseError } = require("../../../utils/loot/lootImport");
const { bestDayMatch, formatDayDisplay, dayKey } = require("../../loot/lootEventMatch");
const {
    listPending: listPendingSessions, getPending: getPendingSession, resolvePending: resolvePendingSession,
    listLinked: listLinkedSessions, unlinkEvent: unlinkInboxEvent, resolutionFor: inboxResolutionFor,
    resolvedById: resolvedInboxById, listDismissed: listDismissedSessions, getDismissed: getDismissedSession,
    restorePending: restorePendingSession, pruneDismissed: pruneDismissedSessions, repairItemNames: repairInboxItemNames,
} = require("../../../stores/loot/lootInboxStore");
const guildBankStockStore = require("../../../stores/loot/guildBankStockStore");
const guildBankStock = require("../../../services/guildbank/guildBankStock");
const guildRoles = require("../../../services/discord/roles/guildRoles");
const { sessionContentLabel } = require("../../loot/lootSessionContent");
const { refitCandidates, bestCandidate } = require("../../loot/inboxCandidates");
const { raidsById, withAttendees } = require("../../loot/inboxAttendees");
const { reassignUpload } = require("../../loot/inboxReassign");
const eventStore = require("../../../stores/events/eventStore");
const { previewImport } = require("../../loot/lootImportPreview");
const { CLASS_COLORS, classSpecIconUrl } = require("../../../utils/setup/setupView");
const { armoryUrlFor, wclUrlFor } = require("../../characters/charLinks");
const { buildVersionContext, versionsOfCharacter, versionChoices, eventVersion } = require("../../../services/characters/characterVersions");
const { versionLinks, blizzardFor } = require("../../../services/versions/versionSettings");
const { mainVersionFor, knownVersion, resolveVersionQuery, visibleRows, visibleVersions, versionOfEvent, isVersionVisible, hidesOtherVersions } = require("../../../services/versions/mainVersion");
const { storedVersionOf } = require("../../../services/versions/storedVersion");
const { serverContext, lootOfGuild, lootInGuild, eventInGuild, sessionInGuild, sessionIsBound, guildOfLootEvent } = require("../../../services/loot/lootServer");
const { firstServerId } = require("../../../services/discord/servers/serverOf");
const { linkItemsForImport, enrichForImport } = require("../../../services/loot/lootVersion");
const { inVersionList } = require("../../../services/logcheck/logVersion");
const { userCan } = require("../../../config/permissions");
const { characterLevelMaxOf } = require("../../../config/gameVersions");
const discord = require("../../../services/discord/discord");
const linkCheck = require("../../../services/discord/linkCheck");
const { listKnownCategories } = require("../../../services/categories/categoryNames");
const { versionHead } = require("../../../services/discord/servers/ingestServers");
const { reportGuildResolver } = require("../../../services/logcheck/reportGuild");

// A manually-labelled loot bucket's synthetic event id: "manual-<slug>".
const slugify = (label) => String(label || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

/**
 * A character's class in the character store holds for every server (saveCharacter
 * overwrites what is there, by name), so learning it from an import takes a right
 * of its own: the rank Server-Admin (#1072) alone only gets the loot saved.
 */
function mayLearnClasses(user, req) {
    return !onlyByRank(user, req, (roles) => userCan(roles, "history", "write"));
}

/** Whether only the rank (#1072) gives this user the inbox at `level`. */
function inboxOnlyByRank(user, req, level) {
    return onlyByRank(user, req, (roles) => userCan(roles, "history", level));
}

/**
 * An inbox card this user may see and decide on the active server. A card no
 * server is tied to shows everywhere (#919); whoever has the inbox by the rank
 * alone (`rankOnly`, #1072) leaves it be, or it could read and take another
 * server's upload.
 */
function sessionForUser(rankOnly, ctx, session, guildId) {
    return sessionInGuild(ctx, session, guildId) && (!rankOnly || sessionIsBound(session));
}

/** Whether only the rank (#1072) shows this user a character's page. */
function charOnlyByRank(user, req) {
    return onlyByRank(user, req, (roles) => userCan(roles, "history") || userCan(roles, "loot"));
}

/** The gear findings of a character: for the rank alone (`rankOnly`, #1072) only from its own server's evaluations. */
function gearIssuesFor(rankOnly, req, name) {
    if (!rankOnly) return issuesForCharacter(name);
    const active = activeGuildFor(req);
    const guildOf = reportGuildResolver(listLogs());
    return issuesForCharacter(name, { accept: (meta) => !!active && guildOf(meta) === active });
}

// Class colour + spec icon for anything that renders a raider's name. Computed
// server-side like every other class colour in the app (see ClassSpec.tsx's
// header comment), so the client never owns a second copy of the palette.
const withClassLook = (c) => ({
    ...c,
    classColor: CLASS_COLORS[c.className] || "",
    iconUrl: c.className ? classSpecIconUrl(c.className, c.spec) : "",
});

/**
 * The same payload shape as getHistoryData(), reduced to what the loot tabs use:
 * the imported loot buckets and the category names they are labelled with. The
 * remaining fields stay present but empty, so the client keeps one type.
 */
function lootOnlyHistoryData(guildId, versionId) {
    return {
        events: [],
        upcomingRaids: { events: [], error: null },
        pastRaids: { events: [], error: null },
        lootEvents: lootEventRows(getConfig(), undefined, guildId).filter((e) => e.versionId === versionId),
        logs: [],
        categories: listKnownCategories(guildId),
        categoryLootTool: {},
        activeGuildId: guildId,
        chars: [],
    };
}

/**
 * The loot buckets, each with the version of its raid (#563: the "Loot" view
 * follows the content switch), without those of a hidden version and (#919)
 * only those of the active Discord server.
 */
function lootEventRows(cfg, versionCtx = buildVersionContext({ config: cfg }), guildId, serverCtx = serverContext({ config: cfg })) {
    const buckets = lootOfGuild(eventsWithLoot(), guildId, serverCtx);
    return visibleRows(buckets.map((e) => ({
        ...e,
        versionId: eventVersion(versionCtx, e.eventId),
        // the bucket's Discord server (#919): the client's second filter
        guildId: guildOfLootEvent(serverCtx, e.eventId, e.categoryId, e.guildId),
    })), (e) => e.versionId, cfg);
}

/** Every loot row of the active Discord server (#919); `serverCtx`: the request's one server context. */
function guildLoot(guildId, serverCtx) {
    return lootOfGuild(listAllLoot(), guildId, serverCtx);
}

/** The loot characters of the active Discord server only (#919): their items too. */
function guildCharacters(guildId, serverCtx) {
    return annotatedCharacters({ rows: guildLoot(guildId, serverCtx) });
}

/**
 * A raid id the request may file loot under or change (#919): only one of the
 * active server. A bucket without loot yet passes when its raid is on the server.
 */
function outsideActiveGuild(req, eventId) {
    const guildId = activeGuildFor(req);
    if (!eventId) return false;
    // No active server: no raid is the request's (fail closed).
    if (!guildId) return true;
    const ctx = serverContext();
    const rows = listLootByEvent(eventId);
    if (rows.length) return !rows.some((row) => lootInGuild(ctx, row, guildId));
    return !eventInGuild(ctx, eventId, guildId);
}

/**
 * A bucket without a raid (#919): the same label on two servers ("Raid vom
 * 12.10.") must not end up in one bucket. The first server keeps the plain id
 * (every bucket imported before #919), every other one gets its own suffix.
 */
function manualBucketId(base, guildId) {
    const first = firstServerId(getConfig());
    // No server configured (single-server install): the plain id, as before #919.
    if (!guildId || !first || guildId === first) return base;
    return `${base}-s${guildId}`;
}

const OTHER_SERVER = "Dieser Raid gehört zu einem anderen Discord-Server – oben den passenden Server wählen.";

/**
 * GET /api/history[?version=<id>] — everything the "Alle Raids/Import/Loot/Logs/Loot-Tools"
 * tabs need; the logs of one game version (#741, the content switch).
 */
const getHistoryData = withUser({}, async ({ user, req, res, url }) => {
    const guildId = activeGuildFor(req);
    // Someone who only holds "Loot-Ansichten" gets exactly what those four tabs
    // read and nothing else — the raid lists, the logs and the character table
    // belong to "Historie & Loot". Skipping them also spares the Raid-Helper and
    // Discord round-trips below, which that caller has no use for.
    const cfg = getConfig();
    const { versionId } = resolveVersionQuery(url && url.searchParams.get("version"), { config: cfg });
    if (!userCan(user, "history")) return ok(res, lootOnlyHistoryData(guildId, versionId));
    // One game version (#741): the raids, loot buckets and characters of the page's
    // version only (the client filters the same way; this is the second safety line).
    // resolveVersionQuery answers with the main version while the others are hidden (#563).
    const rowVersion = (e) => versionOfEvent(e, { config: cfg });
    const ofPageVersion = (rows) => visibleRows(rows, rowVersion, cfg).filter((e) => rowVersion(e) === versionId);
    const { groups, error: upcomingError } = await loadEventGroups(guildId);
    const allUpcoming = ofPageVersion(groups.flatMap((g) => g.events));
    const events = allUpcoming.map((ev) => ({ id: ev.id, title: ev.title, startTime: ev.startTime, categoryId: ev.categoryId }));
    const upcomingRaids = { events: annotateUpcomingExtras(allUpcoming, guildId), error: upcomingError };
    const past = await loadRecentEvents(guildId, Infinity);
    // Only a channel that still exists is linked (#537).
    const pastRaids = { ...past, events: linkCheck.withChannelState(guildId, ofPageVersion(past.events)) };
    // Per game version (#543): each character says which versions it has loot in,
    // the "Charaktere" tab filters by it (the main version first).
    const versionCtx = buildVersionContext({ config: cfg });
    // One server context per request (#919): the characters and the loot buckets share it.
    const serverCtx = serverContext({ config: cfg });
    const visible = new Set(visibleVersions(cfg));
    const allChars = guildCharacters(guildId, serverCtx)
        .map((c) => ({
            ...withClassLook(c),
            versionIds: versionsOfCharacter(versionCtx, { name: c.character, items: c.items, categoryIds: c.categoryIds }).filter((v) => visible.has(v)),
        }))
        .filter((c) => c.versionIds.length);
    const chars = allChars.filter((c) => c.versionIds.includes(versionId));
    const mainVersion = mainVersionFor({ config: cfg });
    // Each loot bucket carries the version of its raid (#563): the "Loot" tab follows the content switch.
    const lootEvents = lootEventRows(cfg, versionCtx, guildId, serverCtx).filter((e) => e.versionId === versionId);

    ok(res, {
        events,
        upcomingRaids,
        pastRaids,
        lootEvents,
        // postedAt: when the WCL link was actually posted in the channel (falls
        // back through the message-id snowflake to detectedAt) — same field the
        // legacy SSR page and the dashboard's "Latest Events" card show. One
        // game version (#741): a log without a raid in every one, a linked log in its raid's.
        // Only the active server's logs (#920), as on the Log-Auswertung page.
        logs: listLogs().filter((l) => !!guildId && l.guildId === guildId && inVersionList(l, versionId)).map((l) => ({ ...l, postedAt: logPostedAt(l) })),
        // For labelling the loot rows' category ids, so one that Discord no
        // longer lists keeps its name (categoryNames.js). The import form's
        // validation stays on the live list — see pickedCategory().
        categories: listKnownCategories(guildId),
        categoryLootTool: cfg.categoryLootTool || {},
        activeGuildId: guildId,
        chars,
        mainVersion,
        // The picker offers every visible version that has characters, not only the page's.
        versions: versionChoices(allChars, mainVersion, { config: cfg }),
    });
});

/**
 * GET /api/history/loot-stats — the two cross-raid overviews: loot per raider
 * broken down by award reason, and every looted item with its recipients.
 * Own endpoint rather than part of /api/history: it carries every loot row that
 * was ever imported, which the five older tabs have no use for.
 */
const getLootStats = withUser({}, async ({ req, res, url }) => {
    // Same one-time backfill the event/character pages do — an item without a
    // name is unusable in a table that is sorted and filtered by name.
    await repairLootItemNames();
    // One game version (#563, the menu's content switch): `?version=`, else the main version.
    const { versionId } = resolveVersionQuery(url.searchParams.get("version"), { config: getConfig() });
    // Only the active Discord server's loot (#919).
    const stats = lootStats({ versionId, guildId: activeGuildFor(req) });
    ok(res, {
        ...stats,
        characters: stats.characters.map(withClassLook),
        items: stats.items.map((it) => ({ ...it, awards: it.awards.map(withClassLook) })),
    });
});

/**
 * GET /api/history/loot-awards — one page of the "Latest Loot" tab: awards
 * newest first, filtered and cut into pages of 25 (see lootAwards.js).
 *
 * Query: page, top ("0" widens the list from the configured top items to all
 * loot), q (item name/id or character), category, content, reason, sort
 * (date, item, character, reason, raid) and dir (asc/desc).
 *
 * Paged on the server rather than in the browser: the loot store holds every row
 * ever imported, and the tab only ever shows one page of it.
 */
const getLootAwards = withUser({}, async ({ req, res, url }) => {
    // Same one-time backfill as the other loot views — a row without a name is
    // unusable in a list that is searched by name.
    await repairLootItemNames();
    const q = url.searchParams;
    ok(res, listAwards({
        topOnly: q.get("top") !== "0",
        search: q.get("q") || "",
        categoryId: q.get("category") || "",
        contentId: q.get("content") || "",
        reason: q.get("reason") || "",
        page: Number(q.get("page")) || 1,
        sort: q.get("sort") || "date",
        dir: q.get("dir") === "asc" ? "asc" : "desc",
        versionId: resolveVersionQuery(q.get("version"), { config: getConfig() }).versionId,
        guildId: activeGuildFor(req),
    }));
});

/** POST /api/history/log-delete — body: { logId }. */
const deleteHistoryLog = withUser({ csrf: true, body: true }, async ({ user, req, body, res }) => {
    const logId = String(body.logId || "").trim();
    // a log of another server does not exist here (#925): only a full admin reaches every server
    const log = listLogs().find((l) => String(l.id) === logId);
    if (!log || !mayUseServer(user, req, log.guildId)) return error(res, 404, "not_found", "Log nicht gefunden.");
    deleteLogKeepingReportGuild(logId);
    return ok(res, { id: body.logId });
});

/**
 * A raid category picked by hand (import form / loot list), checked against the
 * guild's live Discord categories so a stale or typo'd id can't file loot under
 * a category that does not exist. Only checked when that list is actually
 * available: with the Discord gateway offline it comes back empty, and a local
 * instance must stay able to assign one. "" (= no category) is always allowed.
 * @returns {{id: string}|{error: string}}
 */
function pickedCategory(req, requested) {
    const id = String(requested || "").trim();
    if (!id) return { id: "" };
    // A category that plays a hidden version (#563) is no choice: its raids are archive.
    const cfg = getConfig();
    if (hidesOtherVersions(cfg) && !isVersionVisible(mainVersionFor({ categoryId: id, config: cfg }), cfg)) return { error: "Unbekannte Kategorie." };
    const guildId = activeGuildFor(req);
    const known = guildId ? discord.listCategories(guildId) : [];
    if (known.length && !known.some((c) => c.id === id)) return { error: "Unbekannte Kategorie." };
    return { id };
}

/** `events` of one game version (#741); all of them while `versionId` is "". */
function eventsOfVersion(events, versionId) {
    const cfg = getConfig();
    return versionId ? events.filter((ev) => versionOfEvent(ev, { config: cfg }) === versionId) : events;
}

/**
 * The game version an import belongs to: the one the client sends (`version`, the
 * content switch), the main version while the others are hidden (#563), else the
 * fallback ("" = not known, nothing is narrowed, as before).
 */
function importVersion(body, fallback = "") {
    const cfg = getConfig();
    const asked = String((body && body.version) || "").trim();
    if (asked || hidesOtherVersions(cfg)) return resolveVersionQuery(asked, { config: cfg }).versionId;
    return fallback;
}

/**
 * Which event a batch of loot items should be filed under. Shared by the paste
 * import and the addon inbox, so both understand the same three answers for
 * `event`: a real event id, "__auto__" (match by the loot's own date) or
 * "__manual__" (a hand-typed label, no Raid-Helper event involved).
 *
 * `versionId` (#741) narrows the date match to the raids of that game version, so
 * a Forever night is never filed under a TBC raid of the same day; "" = no
 * narrowing (the version is not known). An explicitly chosen event id is kept.
 *
 * Only raids of the active Discord server (#919): an event or bucket of another
 * server is refused with 403 `other_server`.
 *
 * @returns {{ eventId, eventLabel, categoryId, guildId } | { error, status, code }}
 */
async function resolveImportTarget(req, { event, manualLabel, items, versionId = "" }) {
    const eventId = String(event || "").trim();
    const manualTitle = String(manualLabel || "").trim();
    // The active Discord server (#919): stored on the rows, so a bucket without
    // a raid stays with the server it was imported on (services/loot/lootServer.js).
    const guildId = activeGuildFor(req);

    if (eventId === "__manual__") {
        if (!manualTitle) {
            return { error: "Bitte ein Event wählen oder eine Bezeichnung eingeben.", status: 400, code: "no_label" };
        }
        return { eventId: manualBucketId(`manual-${slugify(manualTitle)}`, guildId), eventLabel: manualTitle, categoryId: "", guildId };
    }

    if (eventId === "__auto__" || !eventId) {
        const detected = detectImportDate(items);
        const { groups } = await loadEventGroups(guildId, { sinceSeconds: eventLookbackSince() });
        const allEvents = eventsOfVersion(groups.flatMap((g) => g.events), versionId);
        const { match, ambiguous } = detected ? bestDayMatch(detected, allEvents) : { match: null, ambiguous: false };
        if (ambiguous) {
            return {
                error: `Mehrere Events am ${formatDayDisplay(detected)} gefunden — bitte unten das passende Event auswählen.`,
                status: 409,
                code: "ambiguous",
            };
        }
        if (match) {
            const g = groups.find((gr) => gr.events.includes(match));
            return {
                eventId: match.id,
                eventLabel: manualTitle || match.title || match.id,
                categoryId: g ? (g.categoryId || "") : "",
                guildId,
            };
        }
        const label = manualTitle || (detected ? `Raid vom ${formatDayDisplay(detected)}` : "");
        if (!label) {
            return {
                error: "Kein Event am erkannten Datum gefunden und kein Datum im Export erkannt — bitte Event wählen oder einen Titel eingeben.",
                status: 400,
                code: "no_match",
            };
        }
        return {
            eventId: manualBucketId(`manual-${slugify(label)}${detected ? `-${dayKey(detected)}` : ""}`, guildId),
            eventLabel: label,
            categoryId: "",
            guildId,
        };
    }

    const { groups } = await loadEventGroups(guildId, { sinceSeconds: eventLookbackSince() });
    const found = groups.flatMap((g) => g.events.map((ev) => ({ ev, g }))).find((x) => x.ev.id === eventId);
    // Loot only goes into a raid of the active server (#919): one of its listed
    // raids, else a raid/bucket the server rule assigns to it.
    if (!found && outsideActiveGuild(req, eventId)) return { error: OTHER_SERVER, status: 403, code: "other_server" };
    return {
        eventId,
        eventLabel: found ? (found.ev.title || eventId) : eventId,
        categoryId: found ? (found.g.categoryId || "") : "",
        guildId,
    };
}

/**
 * POST /api/history/import — body: { data, tool, event, manualLabel, categoryId }.
 * `event` is a real event id, "__auto__" (match by the export's own date) or
 * "__manual__" (a hand-typed label, no Raid-Helper event involved).
 * `categoryId` is the raid category to file the loot under; it only applies when
 * no event supplied one (manual import / no match) — an event's own Discord
 * category always wins over a hand-picked one.
 */
const importLoot = withUser({ csrf: true, body: true }, async ({ user, body, req, res }) => {
    const data = String(body.data || "").trim();
    if (!data) return error(res, 400, "no_data", "Kein Loot-Text eingefügt.");
    const tool = (body.tool || "auto").trim();
    let items;
    try {
        items = parseLoot(data, tool);
    } catch (e) {
        return error(res, 400, "parse_failed", e instanceof LootParseError ? e.message : "Import fehlgeschlagen.");
    }
    if (!items.length) return error(res, 400, "empty", "Keine Loot-Einträge im Export gefunden.");
    const picked = pickedCategory(req, body.categoryId);
    if (picked.error) return error(res, 400, "bad_category", picked.error);
    const target = await resolveImportTarget(req, {
        event: body.event,
        manualLabel: body.manualLabel,
        items,
        versionId: importVersion(body),
    });
    if (target.error) return error(res, target.status, target.code, target.error);
    const { eventId, eventLabel } = target;

    // Only where the event left a gap — see the header comment.
    const categoryId = target.categoryId || picked.id;
    // The Wowhead links of the event's version (#542).
    linkItemsForImport(items, { eventId, categoryId });
    await enrichForImport(items, { eventId, categoryId });

    const { added, skipped } = addLootImport(eventId, items, { categoryId, eventLabel, guildId: target.guildId });
    // RCLootcouncil exports carry the raider's class — keep it right away, so the
    // character list only has to fall back to the logs for what is still missing.
    if (mayLearnClasses(user, req)) rememberClassesFromLoot(items);
    if (categoryId && (tool === "gargul" || tool === "rclc")) {
        saveConfig({ categoryLootTool: { [categoryId]: tool } });
    }
    ok(res, { eventId, eventLabel, categoryId, added, skipped }, 201);
});

/**
 * POST /api/history/import-preview — body: { data, tool, event }. What the
 * import would do with this export, without storing anything: item count,
 * format, the raid(s) the items come from, the event the export's date matches
 * and how many rows that event already holds (see lootImportPreview.js). The
 * events are loaded with the same lookback the import's own date match uses, so
 * the suggestion is the event the import would pick.
 */
const previewLootImport = withUser({ csrf: true, body: true }, async ({ body, req, res }) => {
    const { groups } = await loadEventGroups(activeGuildFor(req), { sinceSeconds: eventLookbackSince() });
    const result = previewImport({
        data: body.data,
        tool: body.tool,
        event: body.event,
        events: eventsOfVersion(groups.flatMap((g) => g.events), importVersion(body)),
    });
    if (!result.ok) return error(res, 400, "parse_failed", result.error);
    const preview = { ...result };
    delete preview.ok;
    ok(res, preview);
});

/**
 * GET /api/history/loot-picker?event=<id> — everything the "Item nachtragen"
 * form offers: the raid drop tables to pick an item from, which raid(s) this
 * event was, the award reasons, and the raiders already known by name.
 *
 * The catalogue is the drop table of the event's version (TBC: config/data/tbcContent.js
 * + tbcLootNames.js, Forever: config/data/forever/foreverLoot.js) and comes
 * over in full: a raid is 30-200 items, and having them client-side is what
 * lets the picker filter as you type without a round trip per keystroke.
 */
const getLootPicker = withUser({}, async ({ req, res, url }) => {
    const eventId = (url.searchParams.get("event") || "").trim();
    // The version of the event the award goes into (#741): its stored one, else the page's.
    const cfg = getConfig();
    const versionId = storedVersionOf(eventId) || resolveVersionQuery(url.searchParams.get("version"), { config: cfg }).versionId;
    const versionCtx = buildVersionContext({ config: cfg });
    const title = (url.searchParams.get("title") || "").trim();
    // One server context per request (#919): the raid's loot and the raiders share it.
    const guildId = activeGuildFor(req);
    const serverCtx = serverContext({ config: cfg });
    const items = eventId ? lootOfGuild(listLootByEvent(eventId), guildId, serverCtx) : [];
    ok(res, {
        contents: lootCatalog(versionId),
        // Which raid to open the picker on. The event's own loot decides where
        // it can, its title otherwise — see suggestedContents().
        suggested: suggestedContents({ title, items, versionId }),
        reasons: reasonCatalog(),
        // Who can be credited: every character the app already knows (from the
        // imports and the log evaluations), class look included so the dropdown
        // reads like the loot table it writes into. A name that is not in the
        // list can still be typed — a trial's first item is exactly that case.
        // Only the active Discord server's raiders (#919).
        characters: guildCharacters(guildId, serverCtx)
            .filter((c) => versionsOfCharacter(versionCtx, { name: c.character, items: c.items, categoryIds: c.categoryIds }).includes(versionId))
            .map(withClassLook).map((c) => ({
                character: c.character,
                className: c.className || "",
                spec: c.spec || "",
                classColor: c.classColor || "",
                iconUrl: c.iconUrl || "",
            })),
    });
});

/**
 * Strictly one version per raid (#741): a character already known from another
 * version only is no recipient here. A name nobody knows yet (a trial) passes,
 * and so does an event with no stored version.
 * @returns {string} the German refusal, "" when the award may be filed
 */
function characterOutsideEventVersion(character, eventId) {
    const versionId = storedVersionOf(eventId);
    if (!versionId) return "";
    const key = nameKeyOf(character);
    const known = annotatedCharacters().find((c) => nameKeyOf(c.character) === key);
    if (!known) return "";
    const versions = versionsOfCharacter(buildVersionContext({ config: getConfig() }), { name: known.character, items: known.items, categoryIds: known.categoryIds });
    if (versions.includes(versionId)) return "";
    return `${known.character} spielt diese Spielversion nicht – der Raid gehört zu einer anderen Version.`;
}

/**
 * POST /api/history/loot-add — body:
 * { event, itemId, character, boss, contentId, response, offspec, awardedAt }.
 * Files one hand-entered award under an event, for what the addons missed (an
 * item handed out after the raid, a night nobody logged). Everything is
 * re-derived server-side: the event's label/category from Raid-Helper, the
 * item's name/icon from the drop table, the raid from the item id.
 */
const addLootItem = withUser({ csrf: true, body: true }, async ({ user, body, req, res }) => {
    const eventId = String(body.event || "").trim();
    if (!eventId) return error(res, 400, "no_event", "Kein Event angegeben.");
    const item = buildManualItem({
        itemId: body.itemId,
        character: body.character,
        boss: body.boss,
        instance: body.instance,
        response: body.response,
        offspec: body.offspec,
        awardedAt: body.awardedAt,
        awardedBy: user.username || "",
    });
    if (!item) return error(res, 400, "missing_fields", "Item und Charakter sind Pflicht.");
    const wrongVersion = characterOutsideEventVersion(item.character, eventId);
    if (wrongVersion) return error(res, 400, "wrong_version", wrongVersion);
    // Name/icon/quality: from the drop table for a raid item, from Wowhead for
    // anything it doesn't list (a badge item, a BoE) — the same enrichment the
    // Gargul import runs, so a hand-entered row is indistinguishable from an
    // imported one in the table.
    const target = await resolveImportTarget(req, { event: eventId, manualLabel: body.manualLabel, items: [item] });
    if (target.error) return error(res, target.status, target.code, target.error);
    linkItemsForImport([item], target);
    await enrichForImport([item], target);

    const { added, skipped } = addLootImport(target.eventId, [item], {
        categoryId: target.categoryId,
        eventLabel: target.eventLabel,
        guildId: target.guildId,
    });
    // Submitting the same award twice hits the dedup key rather than doubling
    // the row (see buildManualItem) — say so instead of reporting a success
    // that added nothing.
    if (!added) {
        return error(res, 409, "duplicate", `„${item.itemName || `Item ${item.itemId}`}" ist für ${item.character} in diesem Raid bereits eingetragen.`);
    }
    ok(res, { eventId: target.eventId, eventLabel: target.eventLabel, added, skipped, item: decorateLootItem({ ...item, eventId: target.eventId, categoryId: target.categoryId }) }, 201);
});

/**
 * POST /api/history/loot-category — body: { event, categoryId }.
 * Files an already-imported loot bucket under a raid category, or clears it with
 * an empty id. The point of it: loot imported without a Raid-Helper event has no
 * category at all and is therefore missing from every category-grouped overview
 * ("Charaktere", "Loot-Gründe") — this assigns one after the fact.
 */
const setLootCategory = withUser({ csrf: true, body: true }, async ({ body, req, res }) => {
    const eventId = String(body.event || "").trim();
    if (!eventId) return error(res, 400, "no_event", "Kein Event angegeben.");
    if (outsideActiveGuild(req, eventId)) return error(res, 403, "other_server", OTHER_SERVER);
    const picked = pickedCategory(req, body.categoryId);
    if (picked.error) return error(res, 400, "bad_category", picked.error);
    const updated = setLootEventCategory(eventId, picked.id);
    ok(res, { eventId, categoryId: picked.id, updated });
});

/**
 * POST /api/history/loot-delete — body: { id } or { ids: [...] }.
 * Deletes single loot rows by their stored id, wherever they are shown (raid
 * detail, event history, character history) — the fine-grained counterpart to
 * /api/history/clear, which throws away a whole import.
 */
const deleteLootItems = withUser({ csrf: true, body: true }, async ({ body, req, res }) => {
    const ids = Array.isArray(body.ids) ? body.ids : [body.id];
    const asked = ids.map((id) => String(id || "").trim()).filter(Boolean);
    if (!asked.length) return error(res, 400, "no_id", "Kein Loot-Eintrag angegeben.");
    // Only rows of the active Discord server (#919); another server's row counts as not found.
    const guildId = activeGuildFor(req);
    // No active server: nothing is the user's to delete (fail closed).
    const own = new Set(guildId ? guildLoot(guildId).map((row) => row.id) : []);
    const wanted = asked.filter((id) => own.has(id));
    const removed = wanted.length ? removeLootItems(wanted) : 0;
    // An id that matched nothing is a stale view (someone else deleted it, or
    // the import was cleared) — say so instead of reporting a silent success.
    if (!removed) return error(res, 404, "not_found", "Loot-Eintrag nicht gefunden — die Ansicht ist veraltet.");
    ok(res, { removed });
});

/**
 * POST /api/history/clear — body: { event }. Deletes all loot stored for one
 * event and unlinks the addon sessions accepted into it (`unlinked`), so the
 * sync tool's next upload lands in the inbox again instead of refilling it.
 */
const clearHistoryEvent = withUser({ csrf: true, body: true }, async ({ body, req, res }) => {
    const eventId = String(body.event || "").trim();
    if (outsideActiveGuild(req, eventId)) return error(res, 403, "other_server", OTHER_SERVER);
    const removed = clearLootEvent(eventId);
    const unlinked = unlinkInboxEvent(eventId);
    ok(res, { removed, unlinked });
});

// ---- addon inbox: sessions uploaded by the loot-sync tool, awaiting a decision ----

// How long the inbox waits for its icon backfill.
const INBOX_REPAIR_WAIT_MS = 3000;

/** The backfill the other loot views run, but a slow Wowhead must not hold the page: the run goes on and a later view has the icons. */
async function inboxRepairWithinTime() {
    let timer = null;
    const late = new Promise((resolve) => {
        timer = setTimeout(resolve, INBOX_REPAIR_WAIT_MS);
        if (timer.unref) timer.unref();
    });
    try {
        await Promise.race([repairInboxItemNames().catch((err) => log.warn(`Inbox icon backfill: ${err && err.message}`)), late]);
    } finally {
        clearTimeout(timer);
    }
}

/**
 * GET /api/history/inbox — the raid sessions the WoW addon uploaded but nobody
 * has filed yet, each with the event it was matched to (a suggestion only) and
 * its loot, so the admin can see what they are accepting before they accept it.
 */
const getLootInbox = withUser({}, async ({ user, req, res, url }) => {
    await inboxRepairWithinTime();
    // One game version (#741): a session matched to a raid only under that raid's
    // version, one without a match under every version (like a log without a raid).
    const cfg = getConfig();
    const { versionId } = resolveVersionQuery(url && url.searchParams.get("version"), { config: cfg });
    const versionCtx = buildVersionContext({ config: cfg });
    const inVersion = (eventId) => !eventId || eventVersion(versionCtx, eventId) === versionId;
    // Only the active Discord server's cards (#919): a session matched to a raid
    // under that raid's server, one without a match on every server (the addon
    // does not know the server; accepting files it under one of the active server).
    // No active server: nothing (fail closed).
    const guildId = activeGuildFor(req);
    const serverCtx = serverContext({ config: cfg });
    const linkedInGuild = (s) => lootInGuild(serverCtx, { eventId: s.eventId, categoryId: s.categoryId, guildId: s.guildId }, guildId);
    const suggestedOf = (s) => (s && s.match && s.match.suggested ? s.match.suggested.eventId : "");
    // Decorated like stored loot (reason badge, raid, tier) even though it isn't
    // stored yet — the preview should look like the history it is about to be.
    // An upload that names its game version (#1002) shows under that version only.
    const ofVersion = (s) => (s.gameVersion ? s.gameVersion === versionId : inVersion(suggestedOf(s)));
    const rankOnly = inboxOnlyByRank(user, req, "read");
    const visible = (s) => ofVersion(s) && sessionForUser(rankOnly, serverCtx, s, guildId);
    const decorate = (s) => {
        // Welcher Raid das war, notfalls aus den Item-IDs — das Addon kann es
        // nicht immer wissen (siehe lootSessionContent.js).
        const content = sessionContentLabel(s);
        return {
            ...s,
            items: withUploadClassLook((s.items || []).map((it) => decorateLootItem(it, { versionId: s.gameVersion || versionId }))),
            contentLabel: content.label,
            contentSource: content.source,
            contentMatched: content.derived.matched,
        };
    };
    const pending = listPendingSessions().filter(visible);
    const names = serverNames(cfg);
    // Uploads that wait for the orga of several servers (#1002): with their
    // candidates, each naming its server and whether it is the active one.
    const fullAdmin = !!(user && user.isAdmin);
    const waitingCards = pending.filter((s) => s.waiting);
    // Who took part, only for raids the viewer may assign: the active server's, for a full admin every candidate's.
    const candidateServers = fullAdmin ? pending.flatMap((s) => ((s.match && s.match.candidates) || []).map((c) => String(c.guildId || ""))) : [];
    const [leaders, raids] = await Promise.all([
        leaderNames(waitingCards),
        pending.length ? raidsById([String(guildId || ""), ...candidateServers]) : new Map(),
    ]);
    const known = characterMap();
    const attend = (s, candidates) => withAttendees(s, candidates, raids, { versionId: s.gameVersion || versionId, known });
    const waiting = waitingCards.map((s) => withCandidates(decorate(s), guildId, names, fullAdmin, cfg, leaders))
        .map((s) => ({ ...s, candidates: attend(s, s.candidates) }));
    const sessions = pending.filter((s) => !s.waiting).map((s) => withFits(decorate(s), versionId)).map((s) => withMatchAttendees(s, attend));
    // Dismissed uploads past their 14 days leave the file too (writes only when one is due).
    pruneDismissedSessions();
    const dismissed = listDismissedSessions().filter(visible).map((s) => withCandidates(decorate(s), guildId, names, fullAdmin, cfg));
    // Accepted sessions that keep appending by themselves — so nobody wonders where
    // last night's second half went, and a wrong assignment can be taken back.
    ok(res, {
        sessions,
        waiting,
        dismissed,
        waitingBanks: waitingBanksFor(guildId, versionId, names, cfg),
        linked: listLinkedSessions(Infinity).filter((s) => s && inVersion(s.eventId) && linkedInGuild(s)).slice(0, LINKED_SHOWN),
    });
});

/** How many assigned uploads the inbox lists, newest decision first. */
const LINKED_SHOWN = 40;
/** How long the inbox waits for Discord's names of the raid leaders. */
const LEADER_NAMES_WAIT_MS = 1500;

/** The leader of a candidate raid: stored with it, else (an older card) the own event's. */
function leaderIdOf(candidate) {
    if (candidate.leaderId) return String(candidate.leaderId);
    const own = eventStore.isOwnEventId(candidate.eventId) ? eventStore.getEvent(candidate.eventId) : null;
    return own && own.leaderId ? String(own.leaderId) : "";
}

/** "guildId:userId" -> name for the leaders of these cards' raids; bounded, empty when the bot is offline. */
async function leaderNames(cards) {
    const byGuild = new Map();
    for (const c of cards.flatMap((s) => (s.match && s.match.candidates) || [])) {
        const id = leaderIdOf(c);
        if (id && c.guildId) byGuild.set(c.guildId, [...(byGuild.get(c.guildId) || []), id]);
    }
    const names = new Map();
    await Promise.all([...byGuild].map(async ([guildId, ids]) => {
        try {
            const found = await discord.resolveUserNames(guildId, ids, { waitMs: LEADER_NAMES_WAIT_MS });
            for (const [id, name] of Object.entries(found || {})) names.set(`${guildId}:${id}`, name);
        } catch { /* bot offline: the raid is listed without its leader */ }
    }));
    return names;
}

/**
 * An upload of a day with several raids, matched by the day alone (an addon without a game version):
 * its candidates say whether their instance fits. The only fitting one becomes the suggestion, a raid of
 * another instance never is.
 */
function withFits(session, versionId) {
    const match = session.match;
    if (!match || !Array.isArray(match.candidates) || !match.candidates.length) return session;
    const candidates = refitCandidates(session, match.candidates, session.gameVersion || versionId);
    const fitting = candidates.filter((c) => c.fits === "yes");
    const only = match.ambiguous && fitting.length === 1 && candidates.every((c) => c.fits !== "unknown") ? fitting[0] : null;
    if (only) return { ...session, match: { ...match, candidates, ambiguous: false, suggested: only } };
    const known = match.suggested && candidates.find((c) => c.eventId === match.suggested.eventId);
    return { ...session, match: { ...match, candidates, suggested: known && known.fits === "no" ? null : match.suggested } };
}

/** A ready card's match with the participants of its candidates and of its suggestion (`attend`: getLootInbox). */
function withMatchAttendees(session, attend) {
    const match = session.match;
    if (!match) return session;
    const [suggested = null] = match.suggested ? attend(session, [match.suggested]) : [];
    return { ...session, match: { ...match, suggested, candidates: attend(session, match.candidates || []) } };
}

/** Server id -> its name for the Addon-Inbox: the label of the server list, else Discord's name. */
function serverNames(cfg) {
    const names = new Map();
    try {
        for (const g of discord.listGuilds()) names.set(String(g.id), g.name || "");
    } catch { /* bot offline: labels only */ }
    for (const gid of guildRoles.eventGuildIds(cfg)) {
        const label = guildRoles.serverLabel(gid, cfg);
        if (label) names.set(String(gid), label);
    }
    return names;
}

/**
 * A waiting or dismissed upload with its candidates ready for the tab (#1002).
 * `assignable`: the active server's raids, for a full admin every server's (like the banks, #926).
 * `versionShort`: the version's short name as the sync app shows it (`versionHead`, #1001).
 */
function withCandidates(session, guildId, names, fullAdmin = false, cfg = undefined, leaders = new Map()) {
    const match = session.match || {};
    // The raid an upload was just taken from is not suggested again.
    const takenFrom = (session.reopenedFrom && session.reopenedFrom.eventId) || "";
    const fitted = refitCandidates(session, Array.isArray(match.candidates) ? match.candidates : [], session.gameVersion);
    const best = bestCandidate(fitted.filter((c) => c.eventId !== takenFrom));
    const candidates = fitted.map((c) => ({
        ...c,
        leaderName: leaders.get(`${c.guildId}:${leaderIdOf(c)}`) || "",
        serverName: names.get(String(c.guildId || "")) || "",
        ownServer: String(c.guildId || "") === String(guildId),
        assignable: String(c.guildId || "") === String(guildId) || (fullAdmin && !!c.guildId),
        suggested: !!best && c.eventId === best,
    }));
    return { ...session, versionShort: versionShortOf(session.gameVersion, guildId, cfg), candidates, servers: Array.isArray(session.servers) ? session.servers : [] };
}

/** "TBC" for "tbc" on this server, "" without a version. */
function versionShortOf(versionId, guildId, cfg) {
    return versionId ? versionHead(versionId, guildId, cfg).short : "";
}

/** Guild banks waiting for the orga of the active server (#1002): new banks of a personal key. */
function waitingBanksFor(guildId, versionId, names, cfg = undefined) {
    const active = String(guildId || "");
    if (!active) return [];
    return guildBankStockStore.listBanks()
        .filter((b) => b.pending && b.waitingFor.includes(active) && (!versionId || b.gameVersion === versionId))
        .map((b) => ({
            key: b.key, gameVersion: b.gameVersion, versionShort: versionShortOf(b.gameVersion, active, cfg), realm: b.realm, guild: b.guild, faction: b.faction,
            receivedAt: b.receivedAt, uploadedBy: b.uploadedBy, items: b.counts.items,
            servers: b.waitingFor.map((gid) => ({ guildId: gid, name: names.get(gid) || "", ownServer: gid === active })),
        }));
}

const GONE = "Diese Session liegt nicht mehr in der Inbox.";
const TAKEN = "Diese Session hat schon ein anderer Server zugeordnet.";
const DISMISSED = "Dieser Upload wurde inzwischen verworfen.";
const EVENT_GONE = "Diesen Raid gibt es auf dem anderen Server nicht mehr.";
const NO_CATEGORY = "Dieser Raid liegt auf dem anderen Server in keiner Kategorie.";

/** Why a card left the inbox: 409 for the first decision taken elsewhere, else 404. */
function goneAnswer(res, id) {
    const done = resolvedInboxById(id);
    if (done && done.action === "accepted") return error(res, 409, "already_assigned", TAKEN);
    if (done && done.action === "dismissed") return error(res, 409, "already_dismissed", DISMISSED);
    return error(res, 404, "not_found", GONE);
}

/**
 * The candidate raid of a waiting upload on another server than the active one,
 * when a full admin picks it (#1002, like the banks #926): it is filed under
 * that raid and server. The candidate list only names it: the raid itself is
 * looked up on that server again (it may have been deleted since the upload), and
 * its category comes from there - never the active server's. null for anything
 * else - the active server's raids go through resolveImportTarget; a 403 for
 * anyone but a full admin, a 404 for a raid that is gone, a 409 for one without
 * a category.
 */
async function foreignCandidate(user, entry, eventId, active) {
    if (!entry.waiting || !eventId) return null;
    const list = entry.match && Array.isArray(entry.match.candidates) ? entry.match.candidates : [];
    const hit = list.find((c) => c && String(c.eventId) === eventId);
    if (!hit || !hit.guildId || String(hit.guildId) === String(active)) return null;
    // Everyone else only assigns the raids of the server they work on (#919).
    if (!user || !user.isAdmin) return { error: OTHER_SERVER, status: 403, code: "other_server" };
    const guildId = String(hit.guildId);
    const { groups } = await loadEventGroups(guildId, { sinceSeconds: eventLookbackSince() });
    for (const g of groups || []) {
        const ev = (g.events || []).find((e) => e && String(e.id) === String(hit.eventId));
        if (!ev) continue;
        if (!g.categoryId) return { error: NO_CATEGORY, status: 409, code: "no_category" };
        return { eventId: String(ev.id), eventLabel: ev.title || hit.eventLabel || String(ev.id), categoryId: String(g.categoryId), guildId };
    }
    return { error: EVENT_GONE, status: 404, code: "event_gone" };
}

/**
 * POST /api/history/inbox-accept — body: { id, event, manualLabel, categoryId }.
 * Files a pending session's loot under an event and takes it out of the inbox.
 * `event` defaults to the suggested match; the admin can override it with any
 * event id, "__auto__" or "__manual__" (same vocabulary as the paste import).
 */
const acceptLootInbox = withUser({ csrf: true, body: true }, async ({ user, body, req, res }) => {
    const id = String(body.id || "").trim();
    const entry = getPendingSession(id);
    // First decision wins (#1002): the other server learns it was taken or dismissed.
    if (!entry) return goneAnswer(res, id);
    // A card the active server does not show is not this server's to file (#919).
    if (!sessionForUser(inboxOnlyByRank(user, req, "write"), serverContext(), entry, activeGuildFor(req))) return error(res, 403, "other_server", OTHER_SERVER);

    const picked = pickedCategory(req, body.categoryId);
    if (picked.error) return error(res, 400, "bad_category", picked.error);

    // No explicit choice → take the match the upload already suggested, and only
    // fall back to re-matching by date when there was none.
    const suggested = entry.match && entry.match.suggested ? entry.match.suggested.eventId : "";
    const asked = String(body.event || "").trim();
    const foreign = await foreignCandidate(user, entry, asked, activeGuildFor(req));
    const target = foreign || await resolveImportTarget(req, {
        event: asked || suggested || "__auto__",
        manualLabel: body.manualLabel,
        items: entry.items,
        // The version the session was matched under (the inbox lists it there), else the
        // upload's own (#1002), else the client's.
        versionId: importVersion(body, storedVersionOf(suggested) || entry.gameVersion || ""),
    });
    if (target.error) return error(res, target.status, target.code, target.error);
    // The match above awaited: another server may have assigned or dismissed the upload
    // meanwhile. From here on everything runs without a pause, so exactly one decision wins.
    if (!getPendingSession(entry.id)) return goneAnswer(res, entry.id);

    // A foreign raid keeps its own server's category; the picked one belongs to the active server.
    const categoryId = foreign ? target.categoryId : (target.categoryId || picked.id);
    linkItemsForImport(entry.items, { eventId: target.eventId, categoryId });
    const { added, skipped } = addLootImport(target.eventId, entry.items, {
        categoryId,
        eventLabel: target.eventLabel,
        guildId: target.guildId,
        sessionId: entry.sessionId,
    });
    if (mayLearnClasses(user, req)) rememberClassesFromLoot(entry.items);
    // Remembered on the session, so the rest of the raid night appends here by
    // itself on the next upload instead of asking again.
    resolvePendingSession(entry.id, "accepted", {
        eventId: target.eventId,
        eventLabel: target.eventLabel,
        categoryId,
        guildId: target.guildId,
        contentLabel: sessionContentLabel(entry).label,
    });
    ok(res, { eventId: target.eventId, eventLabel: target.eventLabel, categoryId, added, skipped }, 201);
});

/**
 * POST /api/history/inbox-dismiss — body: { id }. Throws a session away without
 * importing it. The decision sticks: the sync tool re-uploads the same session
 * as long as it is in the addon's SavedVariables, and it must not come back.
 */
const dismissLootInbox = withUser({ csrf: true, body: true }, async ({ user, body, req, res }) => {
    const id = String(body.id || "").trim();
    const entry = getPendingSession(id);
    if (!entry) return goneAnswer(res, id);
    // Same rule as the list (#919): only a card the active server shows.
    if (!sessionForUser(inboxOnlyByRank(user, req, "write"), serverContext(), entry, activeGuildFor(req))) return error(res, 403, "other_server", OTHER_SERVER);
    const removed = resolvePendingSession(id, "dismissed", { by: (user && (user.name || user.username || user.id)) || "" });
    if (!removed) return error(res, 404, "not_found", GONE);
    ok(res, { id: removed.id, sessionId: removed.sessionId });
});

/**
 * POST /api/history/inbox-restore — body: { id }. Brings a dismissed upload of
 * the last 14 days back into the inbox (#1002), on a server that saw it.
 */
const restoreLootInbox = withUser({ csrf: true, body: true }, async ({ user, body, req, res }) => {
    const id = String(body.id || "").trim();
    const entry = getDismissedSession(id);
    if (!entry) return error(res, 404, "not_found", "Diese Session ist nicht mehr unter „Verworfen“.");
    if (!sessionForUser(inboxOnlyByRank(user, req, "write"), serverContext(), entry, activeGuildFor(req))) return error(res, 403, "other_server", OTHER_SERVER);
    const restored = restorePendingSession(id);
    if (!restored) return error(res, 404, "not_found", "Diese Session ist nicht mehr unter „Verworfen“.");
    ok(res, { id: restored.id, sessionId: restored.sessionId, waiting: !!restored.waiting });
});

const NOT_LINKED = "Dieser Upload ist keinem Raid mehr zugeordnet.";

/**
 * POST /api/history/inbox-reassign — body: { sessionId }. Takes back the assignment
 * of an accepted upload: its loot leaves the raid and waits in the inbox again.
 * Only on the server its raid belongs to, like everything done to that raid's loot.
 */
const reassignLootInbox = withUser({ csrf: true, body: true }, async ({ user, body, req, res }) => {
    const sessionId = String(body.sessionId || "").trim();
    const link = inboxResolutionFor(sessionId);
    if (!link || link.action !== "accepted") return error(res, 404, "not_found", NOT_LINKED);
    const ctx = serverContext();
    const active = activeGuildFor(req);
    const owner = guildOfLootEvent(ctx, link.eventId, link.categoryId, link.guildId);
    const mine = lootInGuild(ctx, link, active) && (!!owner || !inboxOnlyByRank(user, req, "write"));
    if (!mine) return error(res, 403, "other_server", OTHER_SERVER);
    const result = await reassignUpload(sessionId, owner || active);
    if (!result) return error(res, 404, "not_found", NOT_LINKED);
    ok(res, result);
});

/**
 * POST /api/history/inbox-bank-assign — body: { key, guildId }. Gives a guild
 * bank that waits for several servers (#1002) to one of them. Only a server the
 * bank waits for, and only one the user may act on (a non-admin: the active one).
 * The first to pick decides: a bank that has a server already answers 409.
 */
const assignInboxBank = withUser({ csrf: true, body: true }, async ({ user, body, req, res }) => {
    const key = String(body.key || "").trim();
    const guildId = String(body.guildId || "").trim();
    const bank = key ? guildBankStockStore.getBank(key) : null;
    if (!bank) return error(res, 404, "not_found", "Gildenbank nicht gefunden.");
    if (!bank.pending) return error(res, 409, "already_assigned", "Diese Gildenbank hat schon ein Server bekommen.");
    const active = String(activeGuildFor(req) || "");
    if (!active || !bank.waitingFor.includes(active)) return error(res, 403, "other_server", OTHER_SERVER);
    if (!guildId || !bank.waitingFor.includes(guildId) || !mayUseServer(user, req, guildId)) {
        return error(res, 403, "other_server", "Diesen Server kannst du hier nicht wählen.");
    }
    const result = guildBankStock.assignBank(key, guildId);
    if (result.code) return error(res, result.code === "not_found" ? 404 : 400, result.code, result.error);
    ok(res, { key, guildId: result.bank.guildId });
});

/**
 * GET /api/history/event?event=<id> — the loot imported for one event, with the
 * game version of its raid (#741: a link to a raid of another version switches
 * the menu's content version to it).
 */
const getHistoryEvent = withUser({}, async ({ req, res, url }) => {
    const eventId = url.searchParams.get("event") || "";
    // Backfill names/icons on rows imported before enrichment existed, so old
    // records stop showing as "Item <id>" (persisted — a one-time repair).
    await repairLootItemNames();
    // Only the active Discord server's loot (#919): another server's raid reads as empty.
    const items = withLootClassLook(lootOfGuild(listLootByEvent(eventId), activeGuildFor(req)));
    const label = (items[0] && items[0].eventLabel) || eventId;
    const versionId = eventVersion(buildVersionContext({ config: getConfig() }), eventId);
    ok(res, { eventId, label, items, versionId });
});

/**
 * POST /api/history/characters-resolve — fill in the class/spec that is still
 * missing for the loot characters: from the export, from an already evaluated
 * CLA report, else from the Warcraft-Logs report of the raid.
 */
const resolveCharacters = withUser({ csrf: true }, async ({ user, req, res }) => {
    // Writes the classes of every server's characters: not by the rank alone (#1072).
    if (!mayLearnClasses(user, req)) return error(res, 403, "forbidden", "Das betrifft alle Server, dafür reicht der Rang Server-Admin nicht.");
    const r = await resolveMissing();
    if (r.error) return error(res, 502, "wcl_unavailable", r.error);
    const filled = r.fromExport + r.fromReports + r.fromWcl;
    const parts = [`${filled} Charakter(e) ergänzt`];
    if (r.checkedReports) parts.push(`${r.checkedReports} Log(s) ausgewertet`);
    // Say what was NOT covered, so an empty result is never mistaken for "done".
    if (r.pendingReports) parts.push(`${r.pendingReports} weitere(s) Log(s) offen — nochmal ausführen`);
    if (r.unlinked.length) parts.push(`${r.unlinked.length} ohne zugeordnetes Log (Log im CLA-Menü dem Event zuordnen)`);
    if (r.missing.length) parts.push(`${r.missing.length} weiterhin ohne Klasse`);
    ok(res, { ...r, message: `${parts.join(", ")}.` });
});

/**
 * GET /api/history/char?name=<name>[&version=<id>] — loot history plus live Blizzard gear
 * (paperdoll) and diagnostics for one character. `version` (#543) picks the
 * game version (armory, realm, Wowhead of versionSettings); `versionIds` says which
 * versions the character has.
 */
const getHistoryChar = withUser({}, async ({ user, req, res, url }) => {
    const name = url.searchParams.get("name") || "";
    const cfg = getConfig();
    // While other versions are hidden (#563) the page's version is the main one, whatever is asked.
    const askedRaw = url.searchParams.get("version");
    const askedVersion = knownVersion(askedRaw) ? resolveVersionQuery(askedRaw, { config: cfg }).versionId : "";
    await repairLootItemNames(); // see getHistoryEvent
    // Only the loot this character got on the active Discord server (#919).
    const items = withLootClassLook(lootOfGuild(listLootByCharacter(name), activeGuildFor(req)));
    // The character's version (#543): the one asked for, else its own (the main
    // version when it has that one too) — realm, armory, Wowhead all follow it (#542).
    const versionIds = versionsOfCharacter(buildVersionContext({ config: cfg }), { name, items });
    const mainVersion = mainVersionFor({ config: cfg });
    // The version asked for (the menu's content version, #741) only when the character
    // plays it; else its own — the page then switches the menu to that one.
    const asked = askedVersion && (!versionIds.length || versionIds.includes(askedVersion)) ? askedVersion : "";
    const versionId = asked || (versionIds.includes(mainVersion) ? mainVersion : versionIds[0]) || mainVersion;
    // the server the page is shown for (#923): its own realm and templates win
    const guildId = activeGuildFor(req);
    const links = versionLinks(versionId, { config: cfg, guildId });
    const bz = blizzardFor(versionId, { config: cfg, guildId });
    const realm = (items[0] && items[0].realm) || links.settings.blizzardRealmSlug || "";
    const armoryUrl = armoryUrlFor(name, versionId, guildId);
    const wclUrl = wclUrlFor(name, versionId, guildId);
    const client = bz.client;
    const gearConfigured = !!client;
    const gearNamespace = bz.namespace;
    let gear = null;
    // A version without realm/namespace says so instead of asking Blizzard the TBC realm.
    let gearError = bz.reason === "version_not_configured" || bz.reason === "feature_off" ? bz.message : "";
    let charSummary = null;
    if (gearConfigured && name) {
        // The summary's level/last-login reveal whether the profile is the right
        // character (a level 60/80 hit on a level-70 TBC char means a
        // wrong-namespace match → wrong-era gear). Both requests side by side,
        // a found character kept for 10 minutes (services/characters/charGear.js).
        const loaded = await loadCharGear(bz, name);
        charSummary = loaded.charSummary;
        gear = loaded.gear;
        if (gear === null) {
            const e = loaded.error || {};
            // Forever (no realms): the path is "<first>-<last>", a character shows from level 10 after a logout.
            if (e.status === 404 && client.realmless) gearError = `Charakter „${name}" nicht in der Blizzard-API gefunden (404, Namespace ${gearNamespace}). Vor- und Nachnamen prüfen — Charaktere erscheinen erst ab Stufe 10 und nach einem Logout.`;
            else if (e.status === 404) gearError = `Charakter „${name}" nicht in der Blizzard-API gefunden (404, Namespace ${gearNamespace}). Realm-Slug „${bz.realmSlug}"/Schreibweise prüfen oder den Namespace in Einstellungen → Spielversion ändern.`;
            else if (e.status === 403 && client.realmless) gearError = `Zugriff verweigert (403) — die Profile-API ist für den Namespace ${gearNamespace} evtl. nicht freigegeben.`;
            else if (e.status === 403) gearError = "Zugriff verweigert (403) — die Profile-API ist für diesen Realm evtl. nicht freigegeben.";
            else if (e.status === 401) gearError = "Authentifizierung fehlgeschlagen (401) — Battle.net Client-ID/Secret prüfen.";
            else if (e.status) gearError = `Blizzard-API-Fehler (${e.status}).`;
            else gearError = `Blizzard-API nicht erreichbar (${e.message || "Netzwerkfehler"}).`;
        }
    }
    const rankOnly = charOnlyByRank(user, req);
    ok(res, {
        character: name,
        realm,
        items,
        versionIds,
        armoryUrl,
        wclUrl,
        gear,
        gearConfigured,
        gearError,
        charSummary,
        gearNamespace,
        // The level cap of the version (TBC 70, Classic 60; 0 = none, e.g. Forever): the page
        // warns about a wrong namespace only when the profile level differs from it.
        expectedLevel: characterLevelMaxOf(versionId),
        versionId,
        // The Wowhead path of that version for the gear links ("" = no links).
        wowheadPath: links.wowheadPath,
        // The character store is global: the rank alone (#1072) only learns about a name its server has loot for.
        info: rankOnly && !items.length ? null : enrichCharInfo(getCharacter(name)),
        // What the last CLA evaluation found on this character's gear — the
        // detail behind the roster overview's issue count.
        gearIssues: gearIssuesFor(rankOnly, req, name),
    });
});

// Add the same color/icon fields the "Charaktere" tab gets, so the char-detail
// header can render the class/spec suffix without duplicating CLASS_COLORS.
function enrichCharInfo(info) {
    if (!info) return null;
    return {
        ...info,
        classColor: CLASS_COLORS[info.className] || "",
        iconUrl: info.className ? classSpecIconUrl(info.className, info.spec) : "",
    };
}

/** The routes of this module: the router dispatches on them, apiAccess.js gates on their area (docs/web-admin.md). */
const routes = [
    { method: "GET", path: "/api/history", handler: getHistoryData, area: ["history", "loot"] },
    { method: "GET", path: "/api/history/loot-stats", handler: getLootStats, area: ["history", "loot"] },
    { method: "GET", path: "/api/history/loot-awards", handler: getLootAwards, area: ["history", "loot"] },
    { method: "POST", path: "/api/history/log-delete", handler: deleteHistoryLog, area: "history" },
    { method: "POST", path: "/api/history/import", handler: importLoot, area: "history" },
    { method: "POST", path: "/api/history/import-preview", handler: previewLootImport, area: "history" },
    { method: "GET", path: "/api/history/inbox", handler: getLootInbox, area: "history" },
    { method: "POST", path: "/api/history/inbox-accept", handler: acceptLootInbox, area: "history" },
    { method: "POST", path: "/api/history/inbox-dismiss", handler: dismissLootInbox, area: "history" },
    { method: "POST", path: "/api/history/inbox-restore", handler: restoreLootInbox, area: "history" },
    { method: "POST", path: "/api/history/inbox-reassign", handler: reassignLootInbox, area: "history" },
    { method: "POST", path: "/api/history/inbox-bank-assign", handler: assignInboxBank, area: "history" },
    { method: "POST", path: "/api/history/loot-category", handler: setLootCategory, area: "history" },
    { method: "POST", path: "/api/history/loot-delete", handler: deleteLootItems, area: "history" },
    { method: "GET", path: "/api/history/loot-picker", handler: getLootPicker, area: "history" },
    { method: "POST", path: "/api/history/loot-add", handler: addLootItem, area: "history" },
    { method: "POST", path: "/api/history/clear", handler: clearHistoryEvent, area: "history" },
    { method: "GET", path: "/api/history/event", handler: getHistoryEvent, area: ["history", "loot"] },
    { method: "POST", path: "/api/history/characters-resolve", handler: resolveCharacters, area: "history" },
    { method: "GET", path: "/api/history/char", handler: getHistoryChar, area: ["history", "loot"] },
];

module.exports = {
    getLootInbox, acceptLootInbox, dismissLootInbox, restoreLootInbox, reassignLootInbox, assignInboxBank,
    getHistoryData, getLootStats, getLootAwards, deleteHistoryLog, importLoot, setLootCategory, deleteLootItems, clearHistoryEvent, getHistoryEvent,
    getLootPicker, addLootItem, previewLootImport,
    resolveCharacters, getHistoryChar,
    routes,
};
