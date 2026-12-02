// The filter of an absence or attendance (src/services/signups/availabilityFilter.js):
// weekdays, raid leaders and series - which raids pass it.
const seriesStore = require("../../../src/stores/events/eventSeriesStore");
const { filterOf, isEmptyFilter, weekdayOf, seriesOf, filterCovers, weekdayText, seriesText } = require("../../../src/services/signups/availabilityFilter");
const { tempStoreFile } = require("../../helpers/tempStore");

// 2030-03-21 is a Thursday, 20:00 server time (CET)
const THURSDAY = Date.UTC(2030, 2, 21, 19) / 1000;
const event = (over = {}) => ({ id: "eh-1", startTime: THURSDAY, leaderId: "lead1", categoryId: "cat1", ...over });
const covers = (filter, over) => filterCovers({ filter }, event(over));

beforeAll(() => seriesStore.useFile(tempStoreFile("eh-availability-filter-series.json")));
afterAll(() => seriesStore.useFile(null));

describe("filterOf / isEmptyFilter", () => {
    it("reads an entry without a filter as one that limits nothing", () => {
        for (const entry of [null, {}, { filter: null }, { filter: { weekdays: [], leaderIds: [], seriesIds: [] } }]) {
            expect(filterOf(entry)).toEqual({ weekdays: [], leaderIds: [], seriesIds: [] });
            expect(isEmptyFilter(filterOf(entry))).toBe(true);
        }
        expect(isEmptyFilter({ weekdays: [4] })).toBe(false);
        expect(isEmptyFilter({ leaderIds: ["lead1"] })).toBe(false);
        expect(isEmptyFilter({ seriesIds: ["cat1"] })).toBe(false);
    });

    it("drops what is no weekday and takes all seven as no limit", () => {
        expect(filterOf({ filter: { weekdays: ["6", 4, 4, 0, 8, "x"], leaderIds: [" lead1 ", ""] } })).toEqual({ weekdays: [4, 6], leaderIds: ["lead1"], seriesIds: [] });
        expect(filterOf({ filter: { weekdays: [1, 2, 3, 4, 5, 6, 7] } }).weekdays).toEqual([]);
    });
});

describe("weekdayOf", () => {
    it("is the day in server time, also around midnight", () => {
        expect(weekdayOf(event())).toBe(4);
        // 23:30 UTC on Thursday is Friday 00:30 on the server
        expect(weekdayOf(event({ startTime: Date.UTC(2030, 2, 21, 23, 30) / 1000 }))).toBe(5);
        expect(weekdayOf({})).toBe(0);
    });
});

describe("filterCovers", () => {
    it("lets every raid pass without a filter, also an entry of before it", () => {
        expect(filterCovers({}, event())).toBe(true);
        expect(filterCovers({}, event({ leaderId: "" }))).toBe(true);
    });

    it("takes only the chosen weekdays", () => {
        expect(covers({ weekdays: [4, 6] })).toBe(true);
        expect(covers({ weekdays: [6] })).toBe(false);
    });

    it("takes the chosen leaders' raids, a raid without a leader is nobody's", () => {
        expect(covers({ leaderIds: ["lead1", "lead2"] })).toBe(true);
        expect(covers({ leaderIds: ["lead2"] })).toBe(false);
        expect(covers({ leaderIds: ["lead2"] }, { leaderId: "" })).toBe(false);
    });

    it("takes a raid by a chosen leader or of a chosen series, and the weekday has to fit as well", () => {
        const filter = { leaderIds: ["lead2"], seriesIds: ["s1"] };
        expect(covers(filter, { seriesId: "s1" })).toBe(true);
        expect(covers(filter, { leaderId: "lead2" })).toBe(true);
        expect(covers(filter, { seriesId: "s2" })).toBe(false);
        expect(covers({ ...filter, weekdays: [6] }, { seriesId: "s1", leaderId: "lead2" })).toBe(false);
    });

    it("knows a raid of before `seriesId` by its series' run marks, not one made by hand on a series' date", () => {
        seriesStore.setRun("cat1", "2030-03-21", { status: "created", eventId: "eh-old" });
        seriesStore.setRun("cat1", "2030-03-28", { status: "existing", eventId: "eh-hand" });
        expect(seriesOf(event({ id: "eh-old" }))).toBe("cat1");
        expect(seriesOf(event({ id: "eh-hand" }))).toBe("");
        expect(seriesOf(event())).toBe("");
        expect(seriesOf({})).toBe("");
        expect(covers({ seriesIds: ["cat1"] }, { id: "eh-old" })).toBe(true);
        expect(covers({ seriesIds: ["cat1"] }, { id: "eh-hand" })).toBe(false);
    });
});

describe("in words", () => {
    it("names weekdays and series in the raider's language", () => {
        expect([weekdayText(4), weekdayText(4, "en"), weekdayText(7, "de", "long"), weekdayText(7, "en", "long")]).toEqual(["Do", "Thu", "Sonntag", "Sunday"]);
        expect([seriesText({ name: "Kara" }), seriesText({ name: "" }), seriesText({ name: "Kara" }, "en")]).toEqual(["Serie Kara", "Serie", "Series Kara"]);
    });
});
