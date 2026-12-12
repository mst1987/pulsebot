// Wiederkehrende Events (#289) in the client: the rules behind the series page
// (lib/raids/eventSeries.ts), run for real. The page's shape is checked on the
// source in test/web-client/eventSeries.test.js.
import { afterEach, describe, expect, it } from "vitest";
import { switchLang } from "../../../test/i18n";
import * as mod from "../eventSeries";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the tests hand the lib loose fixtures, as the Jest version did
const lib: any = mod;
const ms = (iso: string) => Date.parse(iso);
const date = (over: Record<string, unknown> = {}) => ({
    date: "2026-09-23", startTime: ms("2026-09-23T17:30:00Z") / 1000, createAt: ms("2026-09-17T17:30:00Z"), skipped: false,
    state: "planned", eventId: "", channelName: "", error: "", at: 0, attempts: 0, willRetry: false, ...over,
});

describe("the lines a date reads as", () => {
    it("names calendar days the German way", () => {
        expect(lib.dayLabel("2026-09-23")).toBe("Mi 23.09.");
        expect(lib.dayLabel("2026-10-25")).toBe("So 25.10.");
        expect(lib.momentDay(ms("2026-09-17T17:30:00Z"))).toBe("Do 17.09.");
        expect(lib.momentTime(ms("2026-09-17T17:30:00Z"))).toBe("19:30");
    });

    it("says when a date will be created and, afterwards, as what", () => {
        expect(lib.dateLine(date())).toBe("wird am Do 17.09. um 19:30 angelegt");
        expect(lib.dateLine(date({ state: "created", at: ms("2026-09-17T17:31:00Z"), channelName: "mi-23-09-ssc-tk" })))
            .toBe("angelegt am Do 17.09. 19:31 als #mi-23-09-ssc-tk");
        expect(lib.dateLine(date({ state: "cancelled" }))).toMatch(/nicht neu angelegt/);
        expect(lib.dateLine(date({ state: "skipped" }))).toMatch(/übersprungen/);
        expect(lib.dateLine(date({ state: "deleted" }))).toBe("Event gelöscht — wird nicht neu angelegt");
        expect(lib.dateLine(date({ state: "failed", error: "fehlende Rechte", willRetry: true }))).toBe("fehlgeschlagen: fehlende Rechte · neuer Versuch folgt");
        expect(lib.dateLine(date({ state: "existing", channelName: "mi-23" }))).toMatch(/gab es schon als #mi-23/);
    });

    it("gives every state a badge and a tone", () => {
        for (const s of ["planned", "due", "creating", "interrupted", "created", "existing", "cancelled", "deleted", "failed", "skipped", "off"]) {
            expect(lib.stateBadge(s).label).toBeTruthy();
        }
        expect(lib.stateBadge("deleted").label).toBe("gelöscht");
        expect(lib.stateBadge("failed").tone).toBe("bad");
        expect(lib.stateBadge("created").tone).toBe("ok");
    });

    it("names the next date the series still has to act on, and what it created last", () => {
        expect(lib.nextDate([date({ date: "a", state: "skipped" }), date({ date: "b" })]).date).toBe("b");
        expect(lib.nextDate([date({ date: "a", state: "created" }), date({ date: "b" })]).date).toBe("b");
        expect(lib.nextDate([date({ date: "a", state: "deleted" }), date({ date: "b" })]).date).toBe("b");
        expect(lib.nextDate([date({ date: "a", state: "skipped" }), date({ date: "b", state: "created" })]).date).toBe("b");
        expect(lib.nextDate([])).toBeNull();
        expect(lib.channelOf(date({ previewName: "mi-23" }))).toBe("mi-23");
        expect(lib.channelOf(date({ state: "failed", channelName: "real", previewName: "mi-23" }))).toBe("real");
        // a created date names its channel in its own line, not twice
        expect(lib.channelOf(date({ state: "created", channelName: "real" }))).toBe("");
        expect(lib.lastCreatedLine({ date: "2026-09-21", at: ms("2026-09-16T17:57:00Z"), channelName: "mo-21-09-ssc-tk" }))
            .toBe("zuletzt angelegt: Mo 21.09. als #mo-21-09-ssc-tk (am Mi 16.09.)");
        expect(lib.lastCreatedLine(null)).toBe("");
    });
});

describe("the weekdays", () => {
    afterEach(() => switchLang("de"));

    it("keep their stored numbers and are named in the menu language", async () => {
        expect(lib.WEEKDAYS.map((d: { value: number }) => d.value)).toEqual([1, 2, 3, 4, 5, 6, 7]);
        expect(lib.weekdayShort(3)).toBe("Mi");
        expect(lib.weekdayLong(7)).toBe("Sonntag");
        await switchLang("en");
        expect(lib.weekdayShort(3)).toBe("Wed");
        expect(lib.weekdayLong(7)).toBe("Sunday");
    });
});

describe("the lines in English", () => {
    afterEach(() => switchLang("de"));

    it("names days, states and what happens to a date in English", async () => {
        await switchLang("en");
        expect(lib.dayLabel("2026-09-23")).toBe("Wed 23/09");
        expect(lib.dateLine(date())).toBe("will be created on Thu 17/09 at 19:30");
        expect(lib.dateLine(date({ state: "created", at: ms("2026-09-17T17:31:00Z"), channelName: "mi-23-09-ssc-tk" })))
            .toBe("created on Thu 17/09 19:31 as #mi-23-09-ssc-tk");
        expect(lib.dateLine(date({ state: "failed", error: "", willRetry: true }))).toBe("failed: unknown error · will be retried");
        expect(lib.stateBadge("deleted").label).toBe("deleted");
        expect(lib.stateBadge("bogus").label).toBe("planned");
        expect(lib.lastCreatedLine({ date: "2026-09-21", at: ms("2026-09-16T17:57:00Z"), channelName: "mo-21-09-ssc-tk" }))
            .toBe("last created: Mon 21/09 as #mo-21-09-ssc-tk (on Wed 16/09)");
    });
});

describe("the modal's draft", () => {
    it("starts from the stored series or from Wednesday 19:30, 6 days before", () => {
        expect(lib.draftOf(null, "cat", "l1")).toEqual({ id: "", categoryId: "cat", leaderId: "l1", enabled: true, weekdays: [3], time: "19:30", raidTemplateId: "", daysBefore: 6, title: "", skipDates: [] });
        const stored = { id: "s1", categoryId: "cat", leaderId: "l2", enabled: false, weekdays: [3, 6], time: "20:00", raidTemplateId: "t", daysBefore: 4, title: "X", skipDates: ["2026-12-23"] };
        expect(lib.draftOf(stored, "cat", "l1")).toEqual(stored);
    });

    it("finds what the address opens: a series, a new one, or a category's first", () => {
        const a = { id: "cat", series: [{ id: "cat" }, { id: "s2" }] };
        const b = { id: "empty", series: [] };
        const open = (key: string) => lib.editTarget([a, b], key);
        expect(open("s2")).toEqual({ category: a, series: { id: "s2" } });
        expect(open("cat")).toEqual({ category: a, series: { id: "cat" } });
        expect(open(lib.newSeriesKey("cat"))).toEqual({ category: a, series: null });
        expect(open("empty")).toEqual({ category: b, series: null });
        expect(open("gone")).toBeNull();
        // the category's first series was deleted: its id still leads to the category
        expect(lib.editTarget([{ id: "cat", series: [{ id: "s2" }] }], "cat").series).toEqual({ id: "s2" });
    });

    it("toggles weekdays and skipped dates, and becomes the preview query", () => {
        let d = lib.draftOf(null, "cat");
        d = lib.toggleWeekday(d, 6);
        d = lib.toggleWeekday(d, 1);
        expect(d.weekdays).toEqual([1, 3, 6]);
        d = lib.toggleSkip(d, "2026-09-23");
        expect(d.skipDates).toEqual(["2026-09-23"]);
        expect(lib.toggleSkip(d, "2026-09-23").skipDates).toEqual([]);
        const q = new URLSearchParams(lib.previewQuery(d));
        expect(Object.fromEntries(q)).toEqual({ category: "cat", id: "", leader: "", weekdays: "1,3,6", time: "19:30", daysBefore: "6", template: "", skip: "2026-09-23", enabled: "1" });
    });
});

describe("the page's filter", () => {
    const tpl = (instanceIds: string[], name = "") => ({ id: "t", name, instanceIds, size: 25 });
    const s = (over: Record<string, unknown> = {}) => ({
        id: "s", leaderId: "l1", enabled: true, weekdays: [3], title: "", summary: "Mi 19:30 · Hyjal 25er · 6 Tage vorher",
        template: tpl(["hyjal"], "Hyjal 25er"), upcoming: [date({ previewName: "mi-23-09-hyjal" })], ...over,
    });
    const hyjal = s({ id: "a" });
    const kara = s({ id: "b", leaderId: "l2", weekdays: [6], title: "Kara", summary: "Sa 20:00 · Kara · 4 Tage vorher", template: tpl(["kara"], "Kara"),
        upcoming: [date({ date: "2026-09-26", previewName: "sa-26-09-kara" })] });
    const paused = s({ id: "c", enabled: false, template: tpl(["ssc", "tk"], "SSC + TK"), upcoming: [date({ state: "failed" })] });
    const cats = [
        { id: "c1", name: "Mittwoch", source: "eventhelper", series: [hyjal, kara] },
        { id: "c2", name: "Samstag", source: "eventhelper", series: [paused] },
        { id: "c3", name: "Leer", source: "eventhelper", series: [] },
    ];
    const names: Record<string, string> = { l1: "Devihra", l2: "Frosty" };
    const run = (over: Record<string, unknown>) => lib.filterCategories(cats, { ...lib.NO_FILTER, ...over }, (id: string) => names[id] || "");
    const ids = (r: { categories: { series: { id: string }[] }[] }) => r.categories.flatMap((c) => c.series.map((x) => x.id));

    it("leaves the list alone without a filter, empty categories included", () => {
        const r = run({});
        expect(r.categories).toBe(cats);
        expect([r.shown, r.total]).toEqual([3, 3]);
        expect(lib.isFiltered(lib.NO_FILTER)).toBe(false);
        expect(lib.isFiltered({ ...lib.NO_FILTER, q: "  " })).toBe(false);
    });

    it("narrows by state: running, paused (also a resting category) and with errors", () => {
        expect(ids(run({ state: "active" }))).toEqual(["a", "b"]);
        expect(ids(run({ state: "off" }))).toEqual(["c"]);
        expect(ids(run({ state: "problem" }))).toEqual(["c"]);
        expect(lib.seriesRuns({ source: "raidhelper" }, hyjal)).toBe(false);
        expect(lib.seriesRuns({ source: "eventhelper", inactive: true }, hyjal)).toBe(false);
    });

    it("narrows by raid, leader and weekday, and drops categories without a match", () => {
        const r = run({ raid: "tk" });
        expect(ids(r)).toEqual(["c"]);
        expect(r.categories.map((c: { id: string }) => c.id)).toEqual(["c2"]);
        expect([r.shown, r.total]).toEqual([1, 3]);
        expect(ids(run({ leader: "l2" }))).toEqual(["b"]);
        expect(ids(run({ day: 6 }))).toEqual(["b"]);
        expect(ids(run({ day: 3, leader: "l1" }))).toEqual(["a", "c"]);
    });

    it("searches title, summary, leader, category, channel and raid name", () => {
        expect(ids(run({ q: "kara" }))).toEqual(["b"]);
        expect(ids(run({ q: "FROSTY" }))).toEqual(["b"]);
        expect(ids(run({ q: "samstag" }))).toEqual(["c"]);
        expect(ids(run({ q: "mi-23-09-hyjal" }))).toEqual(["a"]);
        expect(ids(run({ q: "Festung der Stürme" }))).toEqual(["c"]);
        expect(ids(run({ q: "gibt es nicht" }))).toEqual([]);
    });

    it("offers only the raids, leaders and weekdays the series have", () => {
        expect(lib.filterOptions(cats)).toEqual({ raids: ["hyjal", "kara", "ssc", "tk"], leaders: ["l1", "l2"], days: [3, 6] });
        expect(lib.seriesRaids(s({ template: null }))).toEqual([]);
    });
});
