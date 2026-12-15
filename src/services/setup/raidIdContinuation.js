// A raid that continues an earlier one of the same raid ID (docs/setup.md "Raid-ID"):
// raid A did not clear the instance, raid B on a later day of the week goes on in
// A's lockout. The characters of A are no conflict in B - they carry the ID - and
// the proposal prefers them (raidIdConflicts.js marks them `raidIdHome`).
//
// B stores the id of A as `continuationOf` ("" = none), set in the edit dialog
// (PATCH /api/raids, eventCreate.updateEvent). A may continue a raid itself:
// chains A <- B <- C are fine. What A must be, checked on every change and again
// on every read of the chain (B's date can move afterwards):
//   - an own event of the same server, not cancelled, not B and not a raid of B's group
//   - in the same raid ID, with a weekly instance (resetDaysOf 7) in common
//   - started before B, and no loop back to B
// A link that no longer holds ends the chain - the stored id stays, it just counts
// for nothing until it holds again.
const eventStore = require("../../stores/events/eventStore");
const { raidIdOf, DAY_MS } = require("../../utils/time/raidId");
const { raidGroupIdOf, inRaidGroup, raidIndexOf } = require("../../utils/raidGroup");
const { resetDaysOf } = require("../../config/gameVersions");

const str = (v) => (v === undefined || v === null ? "" : String(v).trim());
const MAX_CHAIN = 10;

/** The weekly instances of an event (the ones a raid ID locks). */
function weeklyOf(event) {
    return new Set((Array.isArray(event && event.instanceIds) ? event.instanceIds : []).map(str).filter((i) => i && resetDaysOf(i) === 7));
}

const startOf = (event) => Number(event && event.startTime) || 0;
const raidIdOfEvent = (event) => (startOf(event) > 0 ? raidIdOf(startOf(event) * 1000) : null);

/** Whether following `target`'s stored links leads back to `eventId`. */
function leadsBackTo(target, eventId) {
    const seen = new Set();
    let id = str(target && target.continuationOf);
    while (id && !seen.has(id) && seen.size < MAX_CHAIN * 5) {
        if (id === eventId) return true;
        seen.add(id);
        const next = eventStore.getEvent(id);
        id = str(next && next.continuationOf);
    }
    return false;
}

/**
 * Why `target` (raid A) cannot be what `event` (raid B, with its planned values) continues,
 * as a German message for the orga - or null when it can.
 * @param {object} event  raid B; its startTime/instanceIds as they will be after the edit
 * @param {object|null} target  raid A as the store hands it out
 */
function continuationProblem(event, target) {
    const own = str(event && event.id);
    if (!target || !eventStore.isOwnEventId(str(target.id)) || !str(event && event.guildId) || str(target.guildId) !== str(event.guildId)) {
        return "Diesen Raid gibt es auf diesem Server nicht.";
    }
    if (str(target.id) === own) return "Ein Raid kann nicht seine eigene Fortsetzung sein.";
    if (target.status === "cancelled") return "Ein abgesagter Raid kann keine Raid-ID weitergeben.";
    if (raidGroupIdOf(target) && raidGroupIdOf(target) === raidGroupIdOf(event)) {
        return "Ein Raid derselben Raid-Gruppe kann nicht fortgesetzt werden – die Gruppe teilt sich schon die Anmeldung.";
    }
    const id = raidIdOfEvent(event);
    if (id === null || raidIdOfEvent(target) !== id) return "Der Raid liegt nicht in derselben Raid-ID (Woche).";
    const mine = weeklyOf(event);
    if (![...weeklyOf(target)].some((i) => mine.has(i))) return "Die Raids haben keine gemeinsame Instanz mit wöchentlicher Raid-ID.";
    if (startOf(target) >= startOf(event)) return "Der fortgesetzte Raid muss vor diesem beginnen.";
    if (own && leadsBackTo(target, own)) return "Die Fortsetzung würde eine Schleife bilden.";
    return null;
}

/**
 * The refusal for setting `targetId` as `event`'s continuationOf, or null ("" clears and is always fine).
 * @returns {string|null}
 */
function continuationRefusal(event, targetId) {
    const id = str(targetId);
    if (!id) return null;
    return continuationProblem(event, eventStore.isOwnEventId(id) ? eventStore.getEvent(id) : null);
}

/**
 * The hint for the orga when `event`'s stored link no longer holds (B moved into another
 * raid ID, A was cancelled, …): the link stays stored and rests, it counts for nothing until
 * it holds again. "" while there is no link or it holds. A category orga (categoryScope, see
 * outsideScope) reads the target's title only for raids of its own categories.
 * @param {object|null} event
 * @param {{ categoryScope?: Set<string>|null }} [opts]
 * @returns {string}
 */
function continuationNotice(event, { categoryScope = null } = {}) {
    const id = str(event && event.continuationOf);
    if (!id) return "";
    const target = eventStore.isOwnEventId(id) ? eventStore.getEvent(id) : null;
    const problem = continuationProblem(event, target);
    if (!problem) return "";
    const named = target && !outsideScope(target, categoryScope) ? str(target.title) : "";
    const title = named || "dem verknüpften Raid";
    return `Fortsetzung von ${title} passt nicht mehr und wirkt nicht: ${problem}`;
}

/**
 * The raids `event` continues, nearest first: [A, the raid A continues, …] - each link
 * checked again, the first that no longer holds ends the chain.
 * @returns {object[]}
 */
function continuationChain(event) {
    const chain = [];
    const seen = new Set([str(event && event.id)]);
    let cur = event;
    while (cur && chain.length < MAX_CHAIN) {
        const id = str(cur.continuationOf);
        if (!id || seen.has(id)) break;
        const prev = eventStore.isOwnEventId(id) ? eventStore.getEvent(id) : null;
        if (!prev || continuationProblem(cur, prev)) break;
        chain.push(prev);
        seen.add(id);
        cur = prev;
    }
    return chain;
}

/** A raid as the web lists it: { id, title, startTime, raidNo } (raidNo: the place in its raid group, 0 outside one). */
function continuationSummary(e) {
    return { id: str(e.id), title: str(e.title), startTime: startOf(e), raidNo: inRaidGroup(e) ? raidIndexOf(e) : 0 };
}

/**
 * The raid `event` continues, for the raid page's head ("Fortsetzung von <Titel>"): only a
 * link that still holds (continuationChain), null without one.
 * @param {object|null} event
 * @param {{ sameCategory?: boolean, categoryScope?: Set<string>|null }} [opts]  sameCategory: only a
 *   raid of event's category (a raider's view); categoryScope: only a raid of these categories (a category orga)
 * @returns {{ id: string, title: string, startTime: number, raidNo: number }|null}
 */
function continuationHead(event, { sameCategory = false, categoryScope = null } = {}) {
    if (!event || !str(event.continuationOf)) return null;
    const prev = continuationChain(event)[0];
    if (!prev || (sameCategory && str(prev.categoryId) !== str(event.categoryId))) return null;
    if (outsideScope(prev, categoryScope)) return null;
    return continuationSummary(prev);
}

/**
 * Whether a category orga's scope (eventCreateAccess.eventCategoryScope: null = global orga,
 * else the Set of its category ids) leaves `target` out - a category orga only sees and links
 * raids it may organise itself (#729).
 */
function outsideScope(target, categoryScope) {
    if (!categoryScope) return false;
    return !categoryScope.has(str(target && target.categoryId));
}

/**
 * The raids `event` may continue, by start: { id, title, startTime, raidNo } (raidNo: the
 * place in its raid group, 0 outside one). For GET /api/raids/continuation-candidates.
 * @param {object} event
 * @param {{ categoryScope?: Set<string>|null }} [opts]  categoryScope: only raids of these categories (a category orga)
 */
function continuationCandidates(event, { categoryScope = null } = {}) {
    const id = raidIdOfEvent(event);
    if (!event || id === null || !weeklyOf(event).size || !str(event.guildId)) return [];
    const own = str(event.id);
    const where = (raw) => str(raw.id) !== own && raw.status !== "cancelled" && raidIdOfEvent(raw) === id && !outsideScope(raw, categoryScope);
    return (eventStore.listEvents(str(event.guildId), {
        sinceSeconds: Math.floor((id - DAY_MS) / 1000), untilSeconds: Math.floor((id + 8 * DAY_MS) / 1000), siblings: true, where,
    }) || [])
        .filter((e) => !continuationProblem(event, e))
        .sort((a, b) => startOf(a) - startOf(b))
        .map(continuationSummary);
}

/**
 * Whether two sets of raids (a raid with its group's further raids) are linked by a
 * continuation, either way - one goes on in the other's lockout.
 * @param {object[]} a
 * @param {object[]} b
 */
function linkedByContinuation(a, b) {
    const idsOf = (list) => new Set((list || []).map((e) => str(e && e.id)).filter(Boolean));
    const reaches = (from, to) => {
        const targets = idsOf(to);
        return (from || []).some((e) => continuationChain(e).some((prev) => targets.has(str(prev.id))));
    };
    return reaches(a, b) || reaches(b, a);
}

module.exports = {
    continuationProblem, continuationRefusal, continuationChain, continuationCandidates, continuationHead, linkedByContinuation,
    continuationNotice, outsideScope,
};
