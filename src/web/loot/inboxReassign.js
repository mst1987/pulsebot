// Taking back an assignment of the Addon-Inbox ("Zuordnung ändern"): the loot of
// an accepted upload leaves its raid and waits in the inbox again, so a wrong
// pick is corrected with the same click as a first one.
//
// Order matters: the card is written first, the rows leave the raid afterwards.
// A crash in between leaves loot twice (visible, fixable), never lost.
const { resolutionFor, reopenAccepted } = require("../../stores/loot/lootInboxStore");
const { rowsOfUpload, releaseItems } = require("../../stores/loot/lootStore");
const { storedVersionOf } = require("../../services/versions/storedVersion");
const { decideUpload } = require("./inboxRaids");

/**
 * Reopen the accepted session `sessionId`. `serverId` is the server its raid
 * belongs to; it always sees the card, whatever raids are found.
 * @returns {Promise<null | { id: string, eventId: string, eventLabel: string, moved: number, missing: number }>}
 *   null when the session is not accepted (any more). `id` is "" when none of its rows were found: then only
 *   the link is gone and the next upload brings a new card. `missing`: rows that were not found.
 */
async function reassignUpload(sessionId, serverId) {
    const before = resolutionFor(sessionId);
    if (!before || before.action !== "accepted") return null;
    const gameVersion = before.gameVersion || storedVersionOf(before.eventId) || "";
    const session = {
        sessionId,
        startedAt: before.startedAt || 0,
        // Older decisions remembered only the label the raid was shown under.
        instance: before.instance === undefined ? (before.contentLabel || "") : before.instance,
        items: rowsOfUpload(before),
    };
    const servers = [...new Set([...(before.servers || []), serverId].map((s) => String(s || "")).filter(Boolean))];
    const decided = await decideUpload(session, { searchIn: servers, keyServers: servers, gameVersion, realm: before.realm || "" });

    // The match awaited: someone else may have taken it back, or a sync appended more rows. From here on no pause.
    const now = resolutionFor(sessionId);
    if (!now || now.action !== "accepted" || now.eventId !== before.eventId) return null;
    const rows = rowsOfUpload(now);
    const entry = reopenAccepted(sessionId, rows, {
        gameVersion,
        instance: session.instance,
        servers: [...new Set([...decided.servers, String(serverId || "")].filter(Boolean))],
        match: { ...decided.match, suggested: null },
    });
    releaseItems(rows.map((r) => r.id));
    const expected = (Number(now.itemCount) || 0) + (Number(now.appended) || 0);
    return {
        id: entry ? entry.id : "",
        eventId: now.eventId,
        eventLabel: now.eventLabel || "",
        moved: rows.length,
        missing: Math.max(0, expected - rows.length),
    };
}

module.exports = { reassignUpload };
