// The raids an addon upload is compared with: those of its servers, scored and
// decided by inboxCandidates.js. Shared by the upload (apiRoutes/loot/ingest.js)
// and by taking back an assignment (inboxReassign.js).
const { loadEventGroups, eventLookbackSince } = require("../../services/events/raidEventGroups");
const { getConfig } = require("../../stores/settings/settingsStore");
const { scoreCandidates, decideCandidates } = require("./inboxCandidates");

/** When a session happened: its own start, else its earliest award; 0 when neither is known. */
function sessionTime(session) {
    if (session.startedAt) return session.startedAt;
    const times = (session.items || []).map((i) => i.awardedAt || 0).filter(Boolean);
    return times.length ? Math.min(...times) : 0;
}

/** Every raid of these servers as [{ ev, g, guildId }], each raid once. */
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
 * The decision for an upload with a known game version (decideCandidates): `searchIn` are the servers
 * whose raids count, `keyServers` who sees it when no raid fits. A failed event load leaves it waiting.
 */
async function decideUpload(session, { searchIn, keyServers, gameVersion, realm }) {
    const at = sessionTime(session);
    let candidates = [];
    if (at) {
        try {
            const rows = await eventsOfServers(searchIn);
            candidates = scoreCandidates(session, rows, { gameVersion, realm, at, config: getConfig() });
        } catch (e) {
            console.error("inbox: candidate match failed:", (e && e.message) || e);
        }
    }
    return decideCandidates(candidates, keyServers);
}

module.exports = { sessionTime, eventsOfServers, decideUpload };
