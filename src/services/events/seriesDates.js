// Which raid stands for a date of a recurring series (#289, docs/events.md):
// several raids of one day are possible, so a raid of the category only takes a
// series' date when it is that series' raid. Used by the sweep and the page
// (src/web/events/eventSeries.js) and when a raid is deleted (eventManage.js).

const eventStore = require("../../stores/events/eventStore");

/** Who leads the raids of a series. */
const leaderOf = (series) => String((series && (series.leaderId || series.updatedBy)) || "");

/** The id its events carry (`event.seriesId`). */
const seriesIdOf = (series) => String((series && series.categoryId) || "");

/**
 * Whether an event of the category is the series' raid of its day: one the series
 * made, else one of the same raid leader or of nobody known (Raid-Helper, a raid
 * without a leader). Another leader's raid is their own (several raids a day,
 * docs/events.md). Pure.
 */
function takesDate(series, ev) {
    if (ev.seriesId) return ev.seriesId === seriesIdOf(series);
    const leader = leaderOf(series);
    return !leader || !ev.leaderId || String(ev.leaderId) === leader;
}

/**
 * An event row with the leader and the series of its own event. A Raid-Helper
 * raid counts as nobody's: whoever posted it there, it is the category's raid of
 * that day (a category on its way to EventHelper, docs/raidhelper-retirement.md).
 */
function withSeries(ev) {
    const stored = eventStore.isOwnEventId(ev && ev.id) ? eventStore.getEvent(ev.id) : null;
    return { ...ev, leaderId: (stored && stored.leaderId) || "", seriesId: (stored && stored.seriesId) || "" };
}

module.exports = { leaderOf, seriesIdOf, takesDate, withSeries };
