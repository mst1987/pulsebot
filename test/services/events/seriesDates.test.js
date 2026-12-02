// Which raid stands for a date of a series: its own, its leader's or nobody's.
jest.mock("../../../src/stores/events/eventStore", () => ({
    isOwnEventId: (id) => String(id).startsWith("eh-"),
    getEvent: jest.fn(() => null),
}));

jest.mock("../../../src/stores/events/eventSeriesStore", () => ({
    getSeries: (id) => (id === "cat1" ? { id } : null),
    seriesOfEvent: (id) => (id === "eh-old" ? "cat1" : ""),
}));

const eventStore = require("../../../src/stores/events/eventStore");
const { leaderOf, seriesIdOf, takesDate, withSeries } = require("../../../src/services/events/seriesDates");

const SERIES = { categoryId: "cat1", leaderId: "l1" };

describe("services/events/seriesDates", () => {
    it("knows a series' leader: its own, else who saved it last", () => {
        expect(leaderOf(SERIES)).toBe("l1");
        expect(leaderOf({ updatedBy: "l2" })).toBe("l2");
        expect(leaderOf(null)).toBe("");
        expect(seriesIdOf(SERIES)).toBe("cat1");
        expect(seriesIdOf({ ...SERIES, id: "s2" })).toBe("s2");
    });

    it("takes a raid of the series, of its leader or of nobody", () => {
        expect(takesDate(SERIES, { seriesId: "cat1", leaderId: "l2" })).toBe(true);
        expect(takesDate(SERIES, { leaderId: "l1" })).toBe(true);
        expect(takesDate(SERIES, {})).toBe(true);
        expect(takesDate({ categoryId: "cat1" }, { leaderId: "l2" })).toBe(true);
        expect(takesDate(SERIES, { leaderId: "l2" })).toBe(false);
        expect(takesDate(SERIES, { seriesId: "other", leaderId: "l1" })).toBe(false);
    });

    it("reads leader and series from the own event; a Raid-Helper raid is nobody's", () => {
        eventStore.getEvent.mockReturnValue({ leaderId: "l2", seriesId: "cat1" });
        expect(withSeries({ id: "eh-1", title: "Kara" })).toEqual({ id: "eh-1", title: "Kara", leaderId: "l2", seriesId: "cat1" });
        expect(withSeries({ id: "123", leaderId: "l9" })).toEqual({ id: "123", leaderId: "", seriesId: "" });
    });

    it("finds the series of an older raid by its mark, and drops one that is deleted", () => {
        eventStore.getEvent.mockReturnValue({ leaderId: "l2" });
        expect(withSeries({ id: "eh-old" }).seriesId).toBe("cat1");
        expect(withSeries({ id: "eh-2" }, { leaderId: "l3", seriesId: "deleted" })).toEqual({ id: "eh-2", leaderId: "l3", seriesId: "" });
    });
});
