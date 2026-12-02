// The store of the recurring events: several series per category, the marks of
// their dates, and who takes over the marks of a deleted one.
const fs = require("fs");
const { tempStoreFile } = require("../../helpers/tempStore");
const store = require("../../../src/stores/events/eventSeriesStore");

let file;
beforeEach(() => {
    file = tempStoreFile("event-series.json");
    store.useFile(file);
});
afterAll(() => store.useFile(null));

const save = (over = {}) => store.saveSeries({ categoryId: "cat1", leaderId: "l1", ...over });

describe("stores/events/eventSeriesStore", () => {
    it("gives the first series its category's id and each further one its own", () => {
        const [a, b, other] = [save(), save({ leaderId: "l2" }), save({ categoryId: "cat2" })];
        expect([a.id, other.id]).toEqual(["cat1", "cat2"]);
        expect(b.id).toMatch(/^[0-9a-f]{12}$/);
        expect(store.seriesOfCategory("cat1").map((s) => s.leaderId)).toEqual(["l1", "l2"]);
        expect(store.seriesOfCategory("")).toEqual([]);
        // saving with an id changes that one
        expect(store.saveSeries({ ...b, title: "Kara" })).toMatchObject({ id: b.id, title: "Kara" });
        expect(Object.keys(store.listSeries()).sort()).toEqual(["cat1", "cat2", b.id].sort());
        expect(store.saveSeries({ title: "nowhere" })).toBeNull();
    });

    it("reads a file of before there were several", () => {
        fs.writeFileSync(file, JSON.stringify({ series: { cat1: { categoryId: "cat1", time: "19:30" }, cat2: { time: "20:00" }, bad: null }, runs: { cat1: { "2026-09-16": { status: "created", eventId: "eh-1" } } } }));
        expect(store.listSeries()).toEqual({ cat1: { id: "cat1", categoryId: "cat1", time: "19:30" }, cat2: { id: "cat2", categoryId: "cat2", time: "20:00" } });
        expect(store.seriesOfEvent("eh-1")).toBe("cat1");
    });

    it("hands a deleted series' marks to the next one of its leader only", () => {
        save();
        store.setRun("cat1", "2026-09-16", { status: "created", eventId: "eh-1" });
        expect(store.deleteSeries("cat1")).toBe(true);
        expect(store.deleteSeries("cat1")).toBe(false);
        expect(store.categoryOfSeries("cat1")).toBe("cat1");

        // another leader starts with a clean slate
        expect(store.former({ categoryId: "cat1", leaderId: "l2" })).toEqual({ id: "", runs: {} });
        const theirs = save({ leaderId: "l2" });
        expect(theirs.id).not.toBe("cat1");
        expect(store.getRuns(theirs.id)).toEqual({});

        expect(store.former({ categoryId: "cat1", leaderId: "l1" })).toEqual({ id: "cat1", runs: { "2026-09-16": expect.objectContaining({ eventId: "eh-1" }) } });
        expect(save().id).toBe("cat1");
        expect(Object.keys(store.getRuns("cat1"))).toEqual(["2026-09-16"]);
        // taken over once: the next one is new again
        expect(save().id).not.toBe("cat1");
    });

    it.each([["the first", 0], ["the second", 1]])("keeps the dates of both when a leader's two series are deleted, %s first, and set up as one", (_, first) => {
        const ids = [save({ weekdays: [3] }).id, save({ weekdays: [6] }).id];
        const theirs = save({ leaderId: "l2" }).id;
        store.setRun(ids[0], "2026-09-16", { status: "deleted" });
        store.setRun(ids[1], "2026-09-19", { status: "deleted" });
        store.setRun(ids[1], "2026-09-26", { status: "failed", attempts: 3 });
        store.setRun(theirs, "2026-09-23", { status: "deleted" });
        store.deleteSeries(ids[first]);
        store.deleteSeries(ids[1 - first]);
        store.deleteSeries(theirs);

        expect(Object.keys(store.former({ categoryId: "cat1", leaderId: "l1" }).runs)).toEqual(expect.arrayContaining(["2026-09-16", "2026-09-19"]));
        // one series for both days, then a second one: neither creates a deleted date again
        for (const again of [save({ weekdays: [3, 6] }), save({ weekdays: [6] })]) {
            expect(ids).toContain(again.id);
            expect(store.claimDate(again.id, "2026-09-16")).toBe(false);
            expect(store.claimDate(again.id, "2026-09-19")).toBe(false);
            // another leader's marks are theirs
            expect(store.claimDate(again.id, "2026-09-23")).toBe(true);
        }
    });

    it("takes the marks of a series deleted before there were several for the category's", () => {
        fs.writeFileSync(file, JSON.stringify({ series: {}, runs: { cat1: { "2026-09-16": { status: "deleted" } } } }));
        expect(save({ leaderId: "anyone" }).id).toBe("cat1");
        expect(store.claimDate("cat1", "2026-09-16")).toBe(false);
    });

    it("deletes every series of a closed category and forgets them with their last mark", () => {
        const a = save();
        const b = save({ leaderId: "l2" });
        const c = save({ categoryId: "cat2" });
        store.setRun(b.id, "2026-09-16", { status: "failed" });
        store.setRun(c.id, "2026-09-16", { status: "failed" });
        expect(store.deleteSeriesOfCategory("cat1")).toBe(2);
        expect(store.deleteSeriesOfCategory("cat1")).toBe(0);
        expect([store.getSeries(a.id), store.getSeries(b.id), store.getSeries(c.id).id]).toEqual([null, null, "cat2"]);
        expect(store.categoryOfSeries(b.id)).toBe("cat1");
        expect(store.pruneRuns("2026-12-16")).toBe(2);
        expect(JSON.parse(fs.readFileSync(file, "utf8"))).toMatchObject({ runs: {}, gone: {} });

        store.setRun("cat2", "2026-12-16", { status: "failed" });
        store.deleteSeries("cat2");
        expect(store.clearRun("cat2", "2026-12-16")).toBe(true);
        expect(store.clearRun("cat2", "2026-12-16")).toBe(false);
        expect(JSON.parse(fs.readFileSync(file, "utf8")).gone).toEqual({});
    });
});
