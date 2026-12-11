// What happens after an own raid picture is uploaded or removed (Systemstatus › Raidbilder,
// web/apiRoutes/system/raidArt.js): every Discord message that shows a raid's picture is drawn
// again at once instead of waiting for its next sweep. Called without being awaited - Discord edits
// are slow and never hold up the upload. Never throws.
//
//   eventMessages  the signup messages of the last two days and the coming ones; the picture's
//                  address carries the upload time (/raid-art/<id>?v=<mtime>), so the payload hash
//                  changes and the sweep edits exactly the messages that show it
//   overviews      the raid overviews of the categories and servers (thumbnail per raid)
//   talkOverview   the raid list of every link (thumbnail per block)
//   covers         the cover of the Discord event of every coming raid of that instance - otherwise
//                  only the next edit of the raid would send it (discordEventCover.js, coverKey)
const logger = require("../../logger").child("raidArt");
const eventStore = require("../../stores/events/eventStore");

/** The coming, not cancelled raids of an instance that have a Discord event (raid group siblings included). */
function raidsWithCover(instanceId, now) {
    const since = Math.floor(now / 1000);
    return eventStore.listEvents("", {
        sinceSeconds: since,
        siblings: true,
        where: (e) => e.status !== "cancelled" && Array.isArray(e.instanceIds) && e.instanceIds.includes(instanceId)
            && !!(e.discordEvent && e.discordEvent.id),
    });
}

/**
 * Redraw everything that shows the picture of `instanceId`.
 * @returns {Promise<Record<string, object>>} per step its result or `{ error }`
 */
async function afterRaidArtChange(instanceId, { now = Date.now() } = {}) {
    // Required here: the event and Discord services pull in a lot, the upload route only needs this function.
    const eventMessage = require("./eventMessage");
    const raidOverview = require("./overview/raidOverview");
    const talkOverview = require("../talk/talkOverview");
    const discordEvent = require("../discord/discordEvent");
    const steps = [
        ["eventMessages", () => eventMessage.sweepEventMessages(now)],
        ["overviews", () => raidOverview.refreshOverviews({ now })],
        ["talkOverview", () => talkOverview.syncOverview()],
        ["covers", async () => {
            const out = { checked: 0, failed: 0 };
            for (const event of raidsWithCover(String(instanceId || ""), now)) {
                out.checked += 1;
                const result = await discordEvent.syncForEvent(event.id).catch((e) => ({ warning: (e && e.message) || String(e) }));
                if (result && result.warning) out.failed += 1;
            }
            return out;
        }],
    ];
    const out = {};
    for (const [name, run] of steps) {
        try {
            out[name] = await run();
        } catch (e) {
            out[name] = { error: (e && e.message) || String(e) };
            logger.warn(`${instanceId} ${name}: ${out[name].error}`);
        }
    }
    logger.info(`${instanceId}: redrawn after a picture change ${JSON.stringify(out)}`);
    return out;
}

module.exports = { afterRaidArtChange, raidsWithCover };
