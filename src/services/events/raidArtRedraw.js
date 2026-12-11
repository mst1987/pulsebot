// What happens after an own raid picture is uploaded or removed (Systemstatus › Raidbilder,
// web/apiRoutes/system/raidArt.js): every Discord message that shows a raid's picture is drawn
// again at once instead of waiting for its next sweep. Called without being awaited - Discord edits
// are slow and never hold up the upload. Never rejects; runs one after the other, so two uploads in
// a row cannot land the older picture last.
//
//   eventMessages  the signup messages of the last two days and the coming ones; the picture's
//                  address carries the upload time (/raid-art/<id>?v=<mtime>), so the payload hash
//                  changes and the sweep edits exactly the messages that show it
//   overviews      the raid overviews of the categories and servers (thumbnail per raid), through
//                  raidOverview.scheduleRefresh - debounced and serialised with its own sweep
//   talkOverview   the raid list of every link (thumbnail per block)
//   covers         the cover of the Discord event of every coming raid whose cover changes with it -
//                  otherwise only the next edit of the raid would send it (discordEventCover.js, coverKey)
const logger = require("../../logger").child("raidArt");
const eventStore = require("../../stores/events/eventStore");

/**
 * The coming, not cancelled raids of an instance whose Discord event shows another cover than the one
 * they would get now (raid group siblings included). A raid whose cover does not change - its own image,
 * another leading instance, the cover switched off - is left alone: syncForEvent would send the whole
 * Discord event again and overwrite changes made there by hand.
 */
function raidsWithCover(instanceId, now, { coverUrlFor, coverEnabled, config }) {
    const since = Math.floor(now / 1000);
    return eventStore.listEvents("", {
        sinceSeconds: since,
        siblings: true,
        where: (e) => e.status !== "cancelled" && Array.isArray(e.instanceIds) && e.instanceIds.includes(instanceId)
            && !!(e.discordEvent && e.discordEvent.id),
    }).filter((e) => coverEnabled(config, e.guildId || "") && coverUrlFor(e) && coverUrlFor(e) !== (e.discordEvent.coverKey || ""));
}

async function run(instanceId, now) {
    const out = {};
    const step = async (name, fn) => {
        try {
            out[name] = await fn();
        } catch (e) {
            out[name] = { error: (e && e.message) || String(e) };
            logger.warn(`${instanceId} ${name}: ${out[name].error}`);
        }
    };
    // Required here: the event and Discord services pull in a lot, the upload route only needs this function.
    await step("eventMessages", () => require("./eventMessage").sweepEventMessages(now));
    await step("overviews", () => ({ scheduled: !!require("./overview/raidOverview").scheduleRefresh({ delayMs: 0 }) }));
    await step("talkOverview", () => require("../talk/talkOverview").syncOverview());
    await step("covers", async () => {
        const discordEvent = require("../discord/discordEvent");
        const cover = require("../discord/discordEventCover");
        const { getConfig } = require("../../stores/settings/settingsStore");
        const result = { checked: 0, failed: 0 };
        for (const event of raidsWithCover(instanceId, now, { coverUrlFor: cover.coverUrlFor, coverEnabled: cover.coverEnabled, config: getConfig() })) {
            result.checked += 1;
            const synced = await discordEvent.syncForEvent(event.id).catch((e) => ({ warning: (e && e.message) || String(e) }));
            if (synced && synced.warning) result.failed += 1;
        }
        return result;
    });
    logger.info(`${instanceId}: redrawn after a picture change ${JSON.stringify(out)}`);
    return out;
}

let chain = Promise.resolve();

/**
 * Redraw everything that shows the picture of `instanceId`, after a run that is still going.
 * @returns {Promise<Record<string, object>>} per step its result or `{ error }`; null when the run itself failed
 */
function afterRaidArtChange(instanceId, { now } = {}) {
    const id = String(instanceId || "");
    const next = chain.then(() => run(id, now === undefined ? Date.now() : now)).catch((e) => {
        logger.warn(`${id}: redraw failed: ${(e && e.message) || e}`);
        return null;
    });
    chain = next;
    return next;
}

module.exports = { afterRaidArtChange, raidsWithCover };
