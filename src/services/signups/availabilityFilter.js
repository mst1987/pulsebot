// The filter of an absence or attendance entry: which raids of its scope it means
// when several people post raids on changing days (the PuG server). Two limits,
// both optional, both also for raids created later:
//
//   filter = { weekdays: [1-7], leaderIds: [], seriesIds: [] }
//
//   * weekdays (1 = Monday, server time): the raid is on one of them;
//   * leaderIds / seriesIds: the raid is by one of these leaders OR was created by
//     one of these series. A raid without a leader is by none of them.
//
// Both limits hold together; an empty one does not limit (so an entry of before
// the filter means every raid of its scope, as it always did). availabilityScope
// .scopeCovers asks here, so every reader of an entry follows the same rule.
const { DateTime, Info } = require("luxon");
const { TIMEZONE } = require("../../config/timezone");
const { filterValue } = require("../../stores/events/availabilityStore");
const seriesStore = require("../../stores/events/eventSeriesStore");
const { tr, dateLocale } = require("../../utils/i18n/botText");

const str = (v) => String(v === undefined || v === null ? "" : v).trim();

/** An entry's filter, complete: every list is there, unknown values are dropped. */
const filterOf = (entry) => filterValue(entry && entry.filter);

/** Whether a filter limits nothing. */
function isEmptyFilter(filter) {
    const f = filterValue(filter);
    return !f.weekdays.length && !f.leaderIds.length && !f.seriesIds.length;
}

/** The weekday a raid starts on, 1 = Monday … 7 = Sunday, server time; 0 without a start. */
function weekdayOf(event) {
    const start = Number(event && event.startTime) || 0;
    return start ? DateTime.fromSeconds(start, { zone: TIMEZONE }).weekday : 0;
}

/**
 * The series that created a raid, "" = none. A raid of before `seriesId` is looked
 * up in the series' run marks (they name the event they created; an "existing" one was made by hand).
 */
function seriesOf(event) {
    const own = str(event && event.seriesId);
    if (own) return own;
    const id = str(event && event.id);
    if (!id) return "";
    const hit = Object.entries(seriesStore.listRuns())
        .find(([, runs]) => Object.values(runs || {}).some((mark) => mark && mark.status !== "existing" && str(mark.eventId) === id));
    return hit ? hit[0] : "";
}

/** Whether a raid passes an entry's filter (its scope and period are availabilityScope's). */
function filterCovers(entry, event) {
    const { weekdays, leaderIds, seriesIds } = filterOf(entry);
    if (weekdays.length && !weekdays.includes(weekdayOf(event))) return false;
    if (!leaderIds.length && !seriesIds.length) return true;
    if (leaderIds.includes(str(event && event.leaderId))) return true;
    return seriesIds.length > 0 && seriesIds.includes(seriesOf(event));
}

/** "Do" / "Thu" for 1 (Monday) … 7 (Sunday); `length` "long" = "Donnerstag". */
function weekdayText(day, lang = "de", length = "short") {
    return Info.weekdays(length, { locale: dateLocale(lang) })[day - 1].replace(/\.$/, "");
}

/** A series in words: "Serie Karazhan", just "Serie" without a name. */
function seriesText(series, lang = "de") {
    return series.name ? tr(lang, "Series {name}", { name: series.name }) : tr(lang, "Series");
}

module.exports = { filterOf, isEmptyFilter, weekdayOf, seriesOf, filterCovers, weekdayText, seriesText };
