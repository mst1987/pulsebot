// JSON API for the Raid-Event-Detail page. Part A (below) is the read-only
// overview — meta header, Setup tab, Anwesenheit tab, Loot tab — whose payload
// raidDetailView.js builds (#424). Part B (this file's second half) is the
// mutating/external-integration actions: Anmelde-Aufruf, Fehlende-Raider-pingen,
// Raidsheet füllen, Sheet/Softres posten, Softres-Liste erstellen/verlinken.
// Both are faithful JSON ports of the SSR routes in server.js, minus the HTML
// rendering/redirects.
const { ok, error } = require("../../http/apiResponse");
const { withUser, categoryOrgaOfAll } = require("../../http/apiHandler");
const { AppError, sendResult } = require("../../http/apiResult");
const { q } = require("../../http/apiParams");
const { activeGuildFor } = require("../../http/activeGuild");
const { loadEventGroups, eventLookbackSince } = require("../../../services/events/raidEventGroups");
const { getConfig, getNotify, getRaidsheet, resolveEventSheetLink } = require("../../../stores/settings/settingsStore");
const { planningRefusal } = require("../../../services/events/planning");
const { getEventSheet, markEventSheetFilled, markEventSheetPosted } = require("../../../stores/events/eventSheetStore");
const { sourceOfEventId } = require("../../../services/events/eventSources");
const {
    getEventSoftres, saveEventSoftres, setEventSoftresLink,
} = require("../../../stores/events/eventSoftresStore");
const softres = require("../../../utils/loot/softres");
const { setEventLootSystem, lootSystemOf } = require("../../../stores/events/eventLootSystemStore");
const { normalizeLootSystem } = require("../../../services/loot/lootSystem");
const wowhead = require("../../../utils/loot/wowhead");
const { mainVersionFor, versionOfEvent } = require("../../../services/versions/mainVersion");

// Every write here changes one event: an archived one (a hidden game version, #563) is read only.
const BY_EVENT = (body) => body.event;
const { settingsForVersion } = require("../../../services/versions/versionSettings");
const { featureState, sheetVersionRefusal } = require("../../../services/versions/versionCapabilities");
const { createRaidhelperClient } = require("../../../utils/raidhelper/client");
const Drive = require("../../../classes/drive");
const SheetsClient = require("../../../classes/sheets");
const { fillSetupSheet } = require("../../../utils/setup/fillSetup");
const { formatTimestampToDateString } = require("../../../utils/time");
const discord = require("../../../services/discord/discord");
const { postSoftresCard } = require("../../../services/loot/softresStatus");
const { getEvent } = require("../../../stores/events/eventStore");
const { inRaidGroup, raidIndexOf } = require("../../../utils/raidGroup");
const { raidHelperSlots } = require("../../../services/setup/setupEditor");
const { invitePlan, callInvite } = require("../../../services/setup/inviteCall");
const { pingMissingRaiders } = require("../../../services/events/missingPing");
const { buildRaidDetail } = require("../../events/raidDetailView");
const { postRaidplanLink } = require("../../../services/raidplan/raidplanPost");
const { canWriteLibrary, managesRaid } = require("../../raidplan/raidplanAccess");
const { raidViewer } = require("../../../services/signups/eventVisibility");
const { isGlobalRaidOrga, canOrgaRaid } = require("../../events/raidOrgaAccess");
const { requestCache } = require("../../../services/roster/categoryOrga");
const { userCan, userIsOrga } = require("../../../config/permissions");
const { maySeeShort } = require("../../../services/vermerke/vermerkeAccess");
const { expectedRoleIds } = require("../../../services/roster/categoryRoles");
const { mayUseChannel, onlyByRank, rolesCountForSharedData, OTHER_SERVER } = require("../../http/serverQuery");

// Every action of this file is the orga's (permissions.userIsOrga) as well as its area's write right:
// raider roles may hold `raids` write and are still no orga. Posting the raid plan's link is the
// exception - it is area "raidplan", handed to the people who write the tactics (and to the orga of
// the raid's category, #726).
// Every action is also the orga of the raid's category's (`orgaScoped`, epic #723): the signup calls
// (#727: Anmelde-Aufruf, "Fehlende pingen", "Invite callen") and the sheet, softres, its item search and
// the loot system (#728) - a manager of the current roster of the raid's category, for that raid only
// (docs/permissions.md "Kategorie-Orga"). The channel a post goes to is always the server's record.
const ORGA = { orgaScoped: BY_EVENT, write: "raids", csrf: true, body: true, archived: BY_EVENT };
const { embedColor } = require("../../../services/events/embedLook");

// Aufruf and sheet templates are global records until #1097 builds them per server. On a server
// without the mark (#1073) only a full admin reaches them. The server-admin rank (#1072) needs what its
// roles give on a marked server: the orga with `raids` write, or a manager of this raid's category. One
// rule for reading and using: the lists stay empty and using one answers 403, never one without the other.
// The mark is checked here as well because `categoryOrgaOfAll` does not know it.
async function templatesClosed(user, req, eventId) {
    if (!onlyByRank(user, req, (roles) => userIsOrga(roles) && userCan(roles, "raids", "write"))) return false;
    if (!rolesCountForSharedData(req)) return true;
    // required here, not at the top: tests of this route mock auth without this export
    const { getUserWithoutRank } = require("../../http/auth");
    return !(await categoryOrgaOfAll(getUserWithoutRank(req), eventId, req));
}
const TEMPLATES_CLOSED = "Vorlagen gelten für alle Server: Dafür reichen die Rechte dieses Servers nicht.";

/**
 * The raid part of a raidsheet / softres link card (discord.buildLinkMessage): the raid's name small over the heading, the
 * start short ("05.10.2026 21:00 · in 3 hours", Discord timestamps in the reader's zone and language), the event's colour.
 */
function linkCardOf(found) {
    const start = Number(found && found.startTime) || 0;
    let color;
    try { color = embedColor(found); } catch { color = undefined; }
    return {
        kicker: String((found && found.title) || "").trim(),
        facts: start ? [["Start", `<t:${start}:d> <t:${start}:t> · <t:${start}:R>`]] : [],
        color,
    };
}

/**
 * GET /api/raids/detail?event=<id> — everything the event-detail page needs in
 * one read; built by raidDetailView.js, this is only the HTTP side. Posting the
 * plan's link is area "raidplan", so its step comes only with that write right
 * or to the orga of the raid's category (web/raidplan/raidplanAccess.js, #726).
 * A raider gets only the raids they may see (eventVisibility.js; any other answers
 * 404 like an unknown one) and none of the orga's parts (raidDetailView.js).
 */
const getRaidDetail = withUser({ onServer: (body, query) => query.get("event") }, async ({ user, req, res, url }) => {
    const eventId = (url.searchParams.get("event") || "").trim();
    const guildId = activeGuildFor(req);
    const loadGroups = () => loadEventGroups(guildId, { sinceSeconds: eventLookbackSince() });
    // the manager of the raid's category plans it (#726): the gate of the plan's writes and of its read (#729)
    const managesPlan = await managesRaid(user, eventId, req);
    // the link's state and step follow the gate of POST /api/raids/post-raidplan per event (#726) - for a
    // non-orga as well: the raid plan tab of a tactician or a category's orga posts through it
    const planPost = canWriteLibrary(user) || managesPlan;
    // The orga of this raid (#729): the gate of its actions (`orgaScoped` with `raids` write) - the global orga
    // with `raids` write, or a manager of the current roster of its category. They get the orga's view, the
    // rest of the global orga keeps it as before; anyone else the raider's (eventVisibility.js).
    const canOrga = await canOrgaRaid(user, eventId, req, { loadGroups });
    const viewer = await raidViewer(user, guildId, { cache: requestCache(req) });
    return sendResult(res, await buildRaidDetail({
        guildId, eventId, planPost,
        viewer: canOrga && !viewer.orga ? { ...viewer, orga: true } : viewer,
        rights: {
            canOrga,
            // the "Raidplan" tab: GET /api/raidplan's gate (`raidplan` read, or the category's orga - `orgaRead`)
            canPlan: userCan(user, "raidplan", "read") || managesPlan,
            // "Raidplan aktivieren" of a Raid-Helper event: POST /api/raidplan/link's gate, as the plan's writes
            canSwitchPlan: planPost,
            // the Anmelde-Aufruf of anyone but the global orga with `raids` write pings the category's raider roles only
            categoryRolesOnly: !isGlobalRaidOrga(user),
            // the server's unassigned logs are the "Log zuordnen" dialog's: `cla` write (POST /api/cla/log-link)
            canLogs: userCan(user, "cla", "write"),
            // the Vermerke short form (#981): the one rule of every short form, never `viewer.orga`
            canSeeShort: await maySeeShort(user, guildId, { req }),
            templatesClosed: await templatesClosed(user, req, eventId),
        },
    }));
});

/**
 * Resolve an event's channel + title server-side (never trust client-sent
 * ids), the same "re-derive from Raid-Helper" pattern used by ping-missing and
 * both post-* actions below.
 * @returns {Promise<{ found: object|null, errorMessage: string|null }>}
 */
async function resolveEventForPost(req, eventId) {
    const guildId = activeGuildFor(req);
    const { groups, error: groupsError } = await loadEventGroups(guildId, { sinceSeconds: eventLookbackSince() });
    if (groupsError) return { found: null, errorMessage: groupsError, code: "events_unavailable" };
    const hit = groups.flatMap((g) => g.events.map((e) => ({ e, g }))).find((x) => x.e.id === eventId);
    if (!hit) return { found: null, errorMessage: "Event nicht gefunden.", code: "not_found" };
    // categoryId comes along because the sheet a raid links may be the fixed one
    // assigned to its category (settingsStore's categorySheets).
    return { found: hit.e, categoryId: hit.g.categoryId, errorMessage: null, code: null };
}

/**
 * The 409 for an action ("sheet" | "raidplan") the event's category does not plan with
 * (services/events/planning.js), or null. Without a `categoryId` the event is looked up;
 * one that cannot be found is left to the action itself (it answers its own 404/400).
 */
async function planningBlock(req, eventId, action, categoryId) {
    let category = categoryId;
    if (category === undefined) {
        const hit = await resolveEventForPost(req, eventId);
        if (hit.errorMessage) return null;
        category = hit.categoryId;
    }
    return planningRefusal(action, category, getConfig());
}

/**
 * POST /api/raids/notify — post an Anmelde-Aufruf into the event channel, pinging the chosen roles. Body: { event, templateId, channelId, roleIds }.
 * The orga of the raid's category (#727) posts into that raid's own channel only: the channel is the
 * server's record of the event, a `channelId` in the body does not count for them; and they ping only the
 * raider roles of the raid's category (categoryRoles.expectedRoleIds), any other role id is 400 "role_not_allowed".
 */
const postNotify = withUser(ORGA, async ({ user, body, req, res }) => {
    if (await templatesClosed(user, req, q.str(body, "event"))) return error(res, 403, "forbidden", TEMPLATES_CLOSED); // until #1097
    const template = getNotify(q.str(body, "templateId"));
    const eventId = q.str(body, "event");
    let channelId = q.str(body, "channelId");
    const roleIds = (Array.isArray(body.roleIds) ? body.roleIds : []).map((id) => String(id || "").trim()).filter(Boolean);
    if (!isGlobalRaidOrga(user)) {
        const lookup = await resolveEventForPost(req, eventId);
        if (!lookup.found) return error(res, lookup.code === "not_found" ? 404 : 400, lookup.code || "not_found", lookup.errorMessage || "Event nicht gefunden.");
        channelId = String(lookup.found.channelId || "");
        // ... and pings only the raider roles of the raid's category (in the raid's version): a role
        // outside them is refused as a whole - the dialog offers every role of the server, so a
        // silently shortened ping would reach other people than the ones picked
        const allowed = new Set(expectedRoleIds(lookup.categoryId, getConfig(), {
            versionId: versionOfEvent({ ...lookup.found, categoryId: lookup.categoryId }, { config: getConfig() }),
        }));
        const foreign = roleIds.filter((id) => !allowed.has(id));
        if (foreign.length) {
            return error(res, 400, "role_not_allowed", "Du kannst nur die Raider-Rollen der Kategorie dieses Raids pingen.");
        }
    }
    if (!template || !channelId) return error(res, 400, "missing_fields", "Vorlage oder Channel fehlt.");
    // rights per server (#925): the server-wide orga names the channel itself - one of the active server
    // only (a full admin everywhere); the category orga's channel is the raid's own (looked up above)
    if (isGlobalRaidOrga(user) && !mayUseChannel(user, req, channelId)) return error(res, 403, "other_server", OTHER_SERVER);
    try {
        // the raid channel only (#894): the roles are the raid server's, so everyone who holds one is reached there
        await discord.postAnnouncement(channelId, template, roleIds);
        return ok(res, { message: "Anmelde-Aufruf gepostet." });
    } catch (e) {
        throw new AppError("post_failed", 500, e.message || "Posten fehlgeschlagen.");
    }
});

/**
 * POST /api/raids/ping-missing — ping the raiders who have a role assigned to
 * this event's category but have not reacted to the signup yet. Body: { event, text }.
 * Missing raiders are re-derived server-side; the client never gets to supply
 * the list of who to ping.
 */
const postPingMissing = withUser(ORGA, async ({ body, req, res }) => {
    const eventId = q.str(body, "event");
    const guildId = activeGuildFor(req);
    const result = await pingMissingRaiders({ guildId, eventId, text: body.text });
    if (result.error) return sendResult(res, result);
    ok(res, result.delivery ? { message: result.message, delivery: result.delivery } : { message: result.message });
});

/**
 * POST /api/raids/invite-call — "Invite callen": ping the raid groups of the
 * approved setup (1..ceil(size / 5)) in the event channel with "/w <Charakter> inv",
 * the character being the caller's own (inviteCall.js). Body: `{ event, dryRun }`;
 * `dryRun` answers who and what without posting (the dialog's preview), with
 * `inviteGroups` (groups 1..n are called) and `lastGroup` (groups above n wait).
 */
const postInviteCall = withUser(ORGA, async ({ user, body, req, res }) => {
    const eventId = q.str(body, "event");
    const guildId = activeGuildFor(req);
    if (body.dryRun) {
        const event = getEvent(eventId);
        const plan = event && (!guildId || event.guildId === guildId)
            ? invitePlan(event, user.id)
            : { error: { status: 404, code: "not_found", message: "Event nicht gefunden." } };
        if (plan.error) return sendResult(res, plan);
        return ok(res, {
            count: plan.userIds.length, text: plan.text, groups: plan.groups,
            inviteGroups: plan.inviteGroups, lastGroup: plan.lastGroup,
        });
    }
    const result = await callInvite({ guildId, eventId, userId: user.id, byName: user.name || "" });
    if (result.error) return sendResult(res, result);
    ok(res, { message: result.message, count: result.count, text: result.text, inviteGroups: result.inviteGroups });
});

/**
 * POST /api/raids/fill — fill a raidsheet from the event's Raid-Helper setup.
 * Each raid gets its OWN copy of the source raidsheet: copy it, share it by
 * link, fill the copy, link it on the event page, and schedule its deletion 3
 * days after the raid. The source raidsheet is never written to or deleted.
 * Body: { event, sheetId, tank3, eventTitle, eventStartTime }.
 */
const postFill = withUser(ORGA, async ({ user, body, req, res }) => {
    if (await templatesClosed(user, req, q.str(body, "event"))) return error(res, 403, "forbidden", TEMPLATES_CLOSED); // until #1097
    const eventId = q.str(body, "event");
    const sheet = getRaidsheet(q.str(body, "sheetId"));
    if (!sheet) return error(res, 400, "sheet_not_found", "Raidsheet nicht gefunden.");
    // A category that plans with the raid plan gets no sheet (Einstellungen → Kategorien).
    const blocked = await planningBlock(req, eventId, "sheet");
    if (blocked) return error(res, blocked.status, blocked.code, blocked.message);
    // The sheet is laid out for TBC only (#751): another version never gets a wrongly filled TBC sheet.
    const resolved = await resolveEventForPost(req, eventId);
    if (resolved.found) {
        const config = getConfig();
        const noLayout = sheetVersionRefusal(versionOfEvent({ versionId: resolved.found.versionId, categoryId: resolved.categoryId }, { config }), { config });
        if (noLayout) return error(res, noLayout.status, noLayout.code, noLayout.message);
    }
    // An own event fills the sheet from its approved setup (#263) — never from a draft.
    const own = sourceOfEventId(eventId) === "eventhelper";
    const ownSlots = own ? raidHelperSlots(getEvent(eventId)) : null;
    if (own && !ownSlots.length) {
        return error(res, 400, "no_approved_setup", "Dieses Event hat noch kein freigegebenes Setup – erst im Tab „Setup“ freigeben, dann das Sheet füllen.");
    }
    if (!sheet.spreadsheetId) return error(res, 400, "no_spreadsheet_id", "Raidsheet hat keine Spreadsheet-ID (in den Einstellungen ergänzen).");
    try {
        // Event meta (title + start) is only needed for the copy name and the
        // deletion schedule — take it from the request body (the detail page's
        // already-loaded event) instead of a full getAllEvents round-trip. Both
        // are cosmetic, so trusting the client here is fine; fall back to the
        // sheet name / "now".
        const startMs = (Number(body.eventStartTime) || 0) * 1000;
        const raidDate = startMs ? formatTimestampToDateString(startMs).split(" - ")[0].trim() : "";
        const copyName = `${q.str(body, "eventTitle") || sheet.name || "Raidsheet"}${raidDate ? ` — ${raidDate}` : ""}`;
        // Delete 3 days after the raid (fallback: 3 days from now if start unknown).
        const deleteAfter = (startMs || Date.now()) + 3 * 24 * 60 * 60 * 1000;

        const drive = new Drive();
        const prev = getEventSheet(eventId);

        // The Raid-Helper setup fetch and the Drive copy don't depend on each
        // other — run them concurrently so the two biggest latencies overlap
        // instead of summing. Don't touch the previous copy yet: if the setup
        // turns out empty we keep it and only discard the fresh (orphan) copy.
        const [result, copy] = await Promise.all([
            own ? { setup: ownSlots } : createRaidhelperClient().getSetup(eventId),
            drive.copyFile(sheet.spreadsheetId, copyName),
        ]);

        if (!result || !result.setup || !result.setup.length) {
            drive.deleteFile(copy.id).catch((e) => console.error("orphan copy cleanup failed:", e.message));
            return error(res, 400, "empty_setup", "Setup nicht gefunden oder leer.");
        }

        // Commit to the new copy: record it (so a later failure still leaves a
        // sweepable copy), share it so the service account can write, and delete
        // the previous copy off the critical path (background, best-effort).
        markEventSheetFilled(eventId, {
            spreadsheetId: copy.id, url: copy.url,
            sourceSheetId: sheet.spreadsheetId, deleteAfter,
        });
        if (prev && prev.spreadsheetId && prev.spreadsheetId !== copy.id) {
            drive.deleteFile(prev.spreadsheetId).catch((e) => console.error("previous copy delete failed:", e.message));
        }
        await drive.shareAnyoneWriter(copy.id);
        const client = new SheetsClient({ spreadsheetId: copy.id, sheetName: sheet.sheetName, gid: sheet.gid });
        const summary = await fillSetupSheet(client, result.setup, { tab: sheet.sheetName || "Setup", tank3: q.str(body, "tank3") });
        markEventSheetFilled(eventId, { sheetId: sheet.id, sheetName: sheet.name, playerCount: summary.playerCount });
        const delDate = formatTimestampToDateString(deleteAfter).split(" - ")[0].trim();
        ok(res, {
            message: `Neues Sheet erstellt & gefüllt: ${summary.playerCount} Spieler. Wird am ${delDate} automatisch gelöscht.`,
            playerCount: summary.playerCount,
        });
    } catch (e) {
        throw new AppError("fill_failed", 500, e.message || "Füllen fehlgeschlagen.");
    }
});

/** POST /api/raids/post-sheet — post the filled raidsheet link into the event channel, with an optional message. Body: { event, message }. */
const postPostSheet = withUser(ORGA, async ({ body, req, res }) => {
    const eventId = q.str(body, "event");
    const es = getEventSheet(eventId);
    // Resolve the event's channel + title server-side; never trust posted ids.
    // Past raids included — the detail page is reachable for them too.
    const { found, categoryId, errorMessage, code } = await resolveEventForPost(req, eventId);
    if (errorMessage) return error(res, code === "not_found" ? 404 : 400, code, errorMessage);
    const blocked = await planningBlock(req, eventId, "sheet", categoryId);
    if (blocked) return error(res, blocked.status, blocked.code, blocked.message);
    // The app-made copy wins; without one the category's fixed sheet is posted.
    const link = resolveEventSheetLink(es, categoryId);
    if (!link) {
        return error(res, 400, "no_sheet", "Für dieses Event gibt es weder ein gefülltes Sheet noch ein der Kategorie zugewiesenes.");
    }
    // "message" present (even "") means the caller set it explicitly; otherwise
    // (quick re-post with no edit) keep whatever text was posted last time.
    const message = body.message !== undefined ? body.message : ((es && es.postedMessage) || "");
    const linkOpts = { ...linkCardOf(found), url: link.url, title: "Raidsheet", message, label: "Raidsheet öffnen" };
    const alreadyPosted = Boolean(es && es.postedChannelId && es.postedMessageId);
    try {
        let posted;
        if (alreadyPosted) {
            try {
                posted = await discord.editLink(es.postedChannelId, es.postedMessageId, linkOpts);
            } catch {
                posted = await discord.postLink(found.channelId, linkOpts);
            }
        } else {
            posted = await discord.postLink(found.channelId, linkOpts);
        }
        markEventSheetPosted(eventId, {
            channelId: posted.channelId, messageId: posted.messageId, message, createIfMissing: true,
        });
        ok(res, { message: alreadyPosted ? "Raidsheet-Nachricht aktualisiert." : "Raidsheet in den Channel gepostet." });
    } catch (e) {
        throw new AppError("post_failed", 500, e.message || "Posten fehlgeschlagen.");
    }
});

/** POST /api/raids/post-softres — post the softres list link into the event channel, with an optional message. Body: { event, message }. */
const postPostSoftres = withUser(ORGA, async ({ body, req, res }) => {
    const eventId = q.str(body, "event");
    const sr = getEventSoftres(eventId);
    if (!sr || !sr.url) return error(res, 400, "no_softres", "Für dieses Event gibt es noch keine Softres-Liste.");
    // Resolve the event's channel + title server-side; never trust posted ids.
    // Past raids included — the detail page is reachable for them too.
    const { found, categoryId, errorMessage, code } = await resolveEventForPost(req, eventId);
    if (errorMessage) return error(res, code === "not_found" ? 404 : 400, code, errorMessage);
    // Without a message the card keeps its text (a raid group's: the one on its shared card).
    const message = body.message;
    try {
        // The card reads softres.it fresh (softresStatus.js): "Signed up x / y" and "Who is missing?".
        // A raid of a raid group posts or edits the group's one card (#811).
        const { edited, group } = await postSoftresCard({ eventId, event: { ...found, categoryId: found.categoryId || categoryId }, message });
        const text = group
            ? (edited ? "Gemeinsame Softres-Karte der Raid-Gruppe aktualisiert." : "Gemeinsame Softres-Karte der Raid-Gruppe gepostet.")
            : (edited ? "Softres-Nachricht aktualisiert." : "Softres-Link in den Channel gepostet.");
        ok(res, { message: text, group: Boolean(group) });
    } catch (e) {
        throw new AppError("post_failed", 500, e.message || "Posten fehlgeschlagen.");
    }
});

/**
 * POST /api/raids/post-raidplan (#502) — post the raid plan's read link
 * (/p/<token>) into the event channel, publishing the plan first when needed;
 * a second post edits the same message. Body: { event, message? } — without
 * `message` the text of the last post stays. `raidplan` write for every raid,
 * else the orga of the raid's category (#726, `orgaScoped` as the plan's routes).
 */
const postPostRaidplan = withUser({ orgaScoped: BY_EVENT, globalByWrite: true, write: "raidplan", csrf: true, body: true, archived: BY_EVENT }, async ({ user, body, req, res }) => {
    const eventId = q.str(body, "event");
    // The channel, title and start come from the server's own event list, never from the body.
    const { found, categoryId, errorMessage, code } = await resolveEventForPost(req, eventId);
    if (errorMessage) return error(res, code === "not_found" ? 404 : 400, code, errorMessage);
    // A category that plans with a sheet has no raid plan to post.
    const blocked = await planningBlock(req, eventId, "raidplan", categoryId);
    if (blocked) return error(res, blocked.status, blocked.code, blocked.message);
    const message = body.message !== undefined ? String(body.message || "").slice(0, 500) : undefined;
    sendResult(res, await postRaidplanLink({ event: found, message, userId: user.id }));
});

/**
 * GET /api/raids/softres/item-search?event=&q=&edition= — Wowhead item search for the softres hard-reserve
 * picker of one raid: the orga, or the orga of that raid's category (#728 - the picker names its raid).
 */
const getItemSearch = withUser({ orgaScoped: (body, query) => query.get("event") }, async ({ res, url }) => {
    const term = url.searchParams.get("q") || "";
    // The softres list's edition picks the Wowhead branch; without one the main
    // version's Wowhead path (#542), and a version without one searches nothing.
    const edition = url.searchParams.get("edition") || "";
    const path = edition ? "" : settingsForVersion(mainVersionFor()).wowheadPath;
    const items = edition || path ? await wowhead.searchItems(term, { edition, path }) : [];
    ok(res, { items });
});

/**
 * The note of a new softres list: "Raid n · Titel" for a raid of a raid group
 * (#811), then the orga's own note; "" when neither is there.
 */
function softresNote(eventId, own) {
    const raw = getEvent(eventId);
    const label = raw && inRaidGroup(raw) ? `Raid ${raidIndexOf(raw)} · ${raw.title || ""}`.trim() : "";
    return [label, String(own || "").trim().slice(0, 500)].filter(Boolean).join("\n");
}

/**
 * POST /api/raids/softres — create a softres.it soft-reserve list for this
 * event (instances derived from the title, but editable), with the chosen
 * number of reserves and hard reserves.
 * Body: { event, instanceCodes, amount, faction, hardReserves, hideReserves, protection, note? }.
 * The dialog of a raid group sends the id of the raid picked there (#811): the
 * router checks server, category and archive for exactly that id, and the raids
 * of a group share all three, so any raid of the group may be named. For a group
 * raid the list's note starts with "Raid n · Titel", so softres.it shows which
 * raid the list is for.
 * `protection` (softres.it's "User Protection": reserving needs a login and each
 * raider may only edit their own reserves) is on unless explicitly false.
 */
const postSoftresCreate = withUser(ORGA, async ({ body, res }) => {
    const eventId = q.str(body, "event");
    const codes = Array.isArray(body.instanceCodes) ? body.instanceCodes : [];
    if (!codes.length) return error(res, 400, "no_instances", "Mindestens eine Instanz wählen.");
    // Softres only for a version with an edition that has it switched on (#761, Einstellungen → Spielversion).
    const config = getConfig();
    const softresState = featureState(versionOfEvent({ id: eventId }, { config }), "softres", { config });
    if (!softresState.on) return error(res, 409, softresState.reason === "disabled" ? "feature_off" : "no_softres_edition", softresState.message);
    // All chosen instances must belong to one edition (a softres list is single-edition).
    const editions = [...new Set(codes.map((c) => softres.editionOf(c)).filter(Boolean))];
    if (editions.length !== 1) {
        return error(res, 400, "mixed_edition", "Alle gewählten Instanzen müssen zur selben Erweiterung gehören.");
    }
    const hardReserves = Array.isArray(body.hardReserves) ? body.hardReserves : [];
    const note = softresNote(eventId, q.str(body, "note"));
    try {
        const created = await softres.createRaid({
            instances: codes,
            edition: editions[0],
            amount: body.amount,
            faction: q.str(body, "faction"),
            hardReserves,
            hideReserves: body.hideReserves === true,
            protection: body.protection !== false,
            ...(note ? { note } : {}),
        });
        saveEventSoftres(eventId, {
            raidId: created.raidId,
            token: created.token,
            url: created.url,
            editUrl: created.editUrl,
            edition: editions[0],
            instances: codes,
            amount: Number(body.amount) || 1,
            hardReserveCount: hardReserves.length,
        });
        // The list itself is created either way; hard reserves are a follow-up
        // write on softres.it and can fail on their own. Say so instead of
        // reporting a clean success the raidlead would not verify.
        const message = created.hardReserveError
            ? `Softres-Liste erstellt, aber die Hardreserves konnten nicht gesetzt werden: ${created.hardReserveError}`
            : "Softres-Liste erstellt.";
        ok(res, { message }, 201);
    } catch (e) {
        throw new AppError("softres_failed", 500, e.message || "Softres-Erstellung fehlgeschlagen.");
    }
});

/**
 * POST /api/raids/softres/link — point the event at a manually chosen
 * softres.it link (e.g. one already set up directly on softres.it) instead of
 * one created via the API above. Body: { event, softresUrl, softresEditUrl }.
 */
const postSoftresLink = withUser(ORGA, async ({ body, res }) => {
    const eventId = q.str(body, "event");
    const softresUrl = q.str(body, "softresUrl");
    if (!/^https:\/\/(www\.)?softres\.it\/raid\/[a-zA-Z0-9]+/i.test(softresUrl)) {
        return error(res, 400, "invalid_url", "Das muss ein softres.it-Raid-Link sein (https://softres.it/raid/...).");
    }
    setEventSoftresLink(eventId, { url: softresUrl, editUrl: q.str(body, "softresEditUrl") });
    ok(res, { message: "Softres-Link aktualisiert." });
});

/**
 * POST /api/raids/loot-system — this raid's loot system where it differs from
 * its category's, plus "Softres zusätzlich". Body: { event, system, softres }
 * (`system` "" = like the category). Answers the resolved loot system.
 */
const postLootSystem = withUser(ORGA, async ({ user, body, req, res }) => {
    const eventId = q.str(body, "event");
    const system = q.str(body, "system");
    if (system && !normalizeLootSystem(system)) return error(res, 400, "invalid_system", "Unbekanntes Lootsystem.");
    const { groups, error: groupsError } = await loadEventGroups(activeGuildFor(req), { sinceSeconds: eventLookbackSince() });
    const found = groups.flatMap((g) => g.events.map((e) => ({ e, g }))).find((x) => x.e.id === eventId);
    if (!found) return error(res, groupsError ? 400 : 404, groupsError ? "events_unavailable" : "not_found", groupsError || "Event nicht gefunden.");
    setEventLootSystem(eventId, { system, softres: body.softres === true, by: user.id, byName: user.name });
    const lootSystem = lootSystemOf(eventId, found.g.categoryId);
    ok(res, { lootSystem, message: `Lootsystem: ${lootSystem.label}${lootSystem.softresExtra ? " + Softres" : ""}.` });
});

/** The routes of this module: the router dispatches on them, apiAccess.js gates on their area (docs/web-admin.md). */
const routes = [
    { method: "GET", path: "/api/raids/detail", handler: getRaidDetail, area: "raids" },
    { method: "POST", path: "/api/raids/notify", handler: postNotify, area: "raids" },
    { method: "POST", path: "/api/raids/ping-missing", handler: postPingMissing, area: "raids" },
    { method: "POST", path: "/api/raids/invite-call", handler: postInviteCall, area: "raids" },
    { method: "POST", path: "/api/raids/fill", handler: postFill, area: "raids" },
    { method: "POST", path: "/api/raids/post-sheet", handler: postPostSheet, area: "raids" },
    { method: "POST", path: "/api/raids/post-softres", handler: postPostSoftres, area: "raids" },
    // publishes the plan when needed: a raid plan write, not an event one
    { method: "POST", path: "/api/raids/post-raidplan", handler: postPostRaidplan, area: "raidplan" },
    { method: "GET", path: "/api/raids/softres/item-search", handler: getItemSearch, area: "raids" },
    { method: "POST", path: "/api/raids/softres", handler: postSoftresCreate, area: "raids" },
    { method: "POST", path: "/api/raids/softres/link", handler: postSoftresLink, area: "raids" },
    { method: "POST", path: "/api/raids/loot-system", handler: postLootSystem, area: "raids" },
];

module.exports = {
    getRaidDetail,
    postNotify,
    postPingMissing,
    postInviteCall,
    postFill,
    postPostSheet,
    postPostSoftres,
    postPostRaidplan,
    getItemSearch,
    postSoftresCreate,
    postSoftresLink,
    postLootSystem,
    routes,
};
