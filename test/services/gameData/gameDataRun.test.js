// One run of the game-data watch: the first run remembers everything but reports the last 14 days, a known
// section whose hash changed reports only its new lines, a failing source is an "error" entry and keeps its seen
// state, the TBC Blue Tracker feed reports new relevant entries once (US and EU as one), the store keeps 30 reports, and a second run at the same time
// is refused with a BusyError.
const fs = require("fs");
const path = require("path");
const store = require("../../../src/stores/settings/gameDataWatchStore");
const { parseHotfixes } = require("../../../src/services/gameData/hotfixParser");
const { parseFeed } = require("../../../src/services/gameData/blueTrackerFeed");
const run = require("../../../src/services/gameData/gameDataRun");
const { tempStoreFile } = require("../../helpers/tempStore");

const HTML = fs.readFileSync(path.join(__dirname, "../../fixtures/gameData/forever-hotfixes.html"), "utf8");
const NOW = new Date("2026-12-20T06:00:00Z");
const URL = "https://worldofwarcraft.blizzard.com/en-us/news/24315281";
const TBC_FEED = fs.readFileSync(path.join(__dirname, "../../fixtures/gameData/tbc-blue-tracker.xml"), "utf8");

const hotfixes = (sections, id = "forever-hotfixes") => ({ id, url: URL, kind: "hotfixes", sections });
const wowsims = (latest = "v0.0.126") => ({ id: "wowsims", kind: "version", url: "https://github.com/wowsims/tbc-new/releases", ours: "v0.0.126", latest });
const wowhead = (modified = "2026-08-01") => ({ id: "wowhead-bis", kind: "wowhead", url: "https://www.wowhead.com/tbc/guides/x", ours: "2026-09-03", guides: [{ slug: "x", url: "u", modified }] });
const feed = (entries) => ({ id: "classic-hotfixes", url: "https://www.wowhead.com/tbc/blue-tracker", kind: "feed", entries });
const prs = (list = []) => ({ id: "data-prs", kind: "prs", url: "https://github.com/x/pulls", prs: list });

const line = (text, hash, extra = {}) => ({ text, display: text, category: "Dungeons and Raids", labels: ["Hyjal Summit"], game: "", hash, ...extra });
const section = (date, lines, hash) => ({ date, title: `Hotfixes ${date}`, lines, hash });

beforeEach(() => {
    store.useFile(tempStoreFile("game-data-watch.json"));
});
afterAll(() => store.useFile(null));

const runWith = (results, opts = {}) => run.runGameDataCheck({ now: NOW, fetchAll: async () => results, post: jest.fn(), ...opts });

describe("first run", () => {
    it("remembers every section but reports only the last 14 days", async () => {
        const sections = parseHotfixes(HTML);
        const report = await runWith([hotfixes(sections), wowsims(), wowhead(), prs()]);
        const dates = [...new Set(report.items.map((i) => i.date))];
        expect(dates).toEqual(["2026-12-18", "2026-12-17", "2026-12-16", "2026-12-14", "2026-12-11"]);
        expect(report.items.some((i) => i.date === "2026-11-05")).toBe(false);
        expect(report.sources[0]).toMatchObject({ id: "forever-hotfixes", status: "changed", url: URL });
        expect(report.sources[0].detail).toContain("erster Lauf");
        expect(report.quiet).toBe(false);
        const seen = store.readAll().seen["forever-hotfixes"].sections;
        expect(Object.keys(seen).sort()).toEqual(["2026-11-05", "2026-12-11", "2026-12-14", "2026-12-16", "2026-12-17", "2026-12-18"]);

        const raid = report.items.flatMap((i) => i.areas).filter((a) => a.area === "raidplan").flatMap((a) => a.lines);
        expect(raid.some((l) => /Lunar Mark/.test(l))).toBe(true);

        // the second run finds nothing new
        const again = await runWith([hotfixes(sections), wowsims(), wowhead(), prs()], { now: new Date("2026-12-21T06:00:00Z") });
        expect(again.items).toEqual([]);
        expect(again.quiet).toBe(true);
        expect(again.sources[0].detail).toBe("Keine Änderung");
    });

    it("an empty first window is quiet and says so", async () => {
        const report = await runWith([hotfixes([section("2026-10-01", [line("Lunar Mark fix", "a")], "s1")])]);
        expect(report.items).toEqual([]);
        expect(report.sources[0]).toMatchObject({ status: "ok", detail: "Erster Lauf, Stand gemerkt" });
    });
});

describe("a known section changes", () => {
    it("reports only the lines with a new hash; a new date reports all its lines", async () => {
        const old = section("2026-12-10", [line("Lunar Mark hits 3 targets.", "l1")], "h1");
        await runWith([hotfixes([old])]);
        const grown = section("2026-12-10", [line("Lunar Mark hits 3 targets.", "l1"), line("Ruination now deals less damage.", "l2")], "h2");
        const fresh = section("2026-12-19", [line("Hyjal Summit trash respawns slower.", "l3"), line("Fixed a typo.", "l4", { category: "General", labels: [] })], "h3");
        const report = await runWith([hotfixes([fresh, grown])]);
        expect(report.items.map((i) => i.date)).toEqual(["2026-12-19", "2026-12-10"]);
        const changed = report.items[1];
        expect(changed.areas).toEqual([{
            area: "raidplan",
            lines: ["Ruination now deals less damage."],
            groups: [{ raid: "Hyjal Summit", count: 1, bosses: [{ boss: "", count: 1 }] }],
        }]);
        expect(changed.otherCount).toBe(0);
        expect(report.items[0].otherCount).toBe(1);
        expect(report.sources[0].status).toBe("changed");
        expect(store.readAll().seen["forever-hotfixes"].sections["2026-12-10"]).toEqual({ hash: "h2", lines: ["l1", "l2"] });
    });

    it("two sections with the same date are one: their lines are seen together", async () => {
        const a = section("2026-12-10", [line("Lunar Mark hits 3 targets.", "l1")], "h1");
        const b = section("2026-12-10", [line("Ruination now deals less damage.", "l2")], "h2");
        const first = await runWith([hotfixes([a, b])]);
        expect(first.items).toHaveLength(1);
        expect(first.items[0].areas[0].lines).toEqual(["Lunar Mark hits 3 targets.", "Ruination now deals less damage."]);
        expect(store.readAll().seen["forever-hotfixes"].sections["2026-12-10"]).toEqual({ hash: "h1+h2", lines: ["l1", "l2"] });
        const again = await runWith([hotfixes([a, b])], { now: new Date("2026-12-21T06:00:00Z") });
        expect(again.items).toEqual([]);
    });

    it("groups the raid plan per instance and boss", async () => {
        const lines = [
            line("Lunar Mark hits 3 targets.", "g1", { labels: ["Hyjal Summit", "Anara Chillwind"] }),
            line("Lunar Mark cooldown increased.", "g2", { labels: ["Hyjal Summit", "Anara Chillwind"] }),
            line("Ruination now deals less damage.", "g3", { labels: ["Hyjal Summit", "Sylvestris Dusksong"] }),
        ];
        const report = await runWith([hotfixes([section("2026-12-19", lines, "g")])]);
        expect(report.items[0].areas[0].groups).toEqual([
            { raid: "Hyjal Summit", count: 3, bosses: [{ boss: "Anara Chillwind", count: 2 }, { boss: "Sylvestris Dusksong", count: 1 }] },
        ]);
    });

    it("folds the raid plan groups of the real page onto our instance and boss names", async () => {
        const report = await runWith([hotfixes(parseHotfixes(HTML))]);
        const groups = report.items.flatMap((i) => i.areas).filter((a) => a.area === "raidplan").flatMap((a) => a.groups);
        const raids = new Set(groups.map((g) => g.raid));
        expect(raids.has("The Barrow Deeps")).toBe(false);
        expect(raids.has("Barrow Deeps")).toBe(true);
        expect(raids.has("Onyxia's Lair")).toBe(true);
        const bossesOf = (raid) => groups.filter((g) => g.raid === raid).flatMap((g) => g.bosses.map((b) => b.boss));
        expect(bossesOf("Barrow Deeps")).toEqual(expect.arrayContaining(["Khalith the Dreadspinner", "Del'lynar Songwood", "Sonya Darkhollow"]));
        expect(bossesOf("Barrow Deeps")).not.toContain("Khalith");
        expect(bossesOf("Hyjal Summit")).toEqual(expect.arrayContaining(["Kathris the Haunted"]));
        expect(bossesOf("Hyjal Summit")).not.toContain("Kathris");
        expect(bossesOf("Hyjal Summit")).not.toContain("Onyxia");
        expect(bossesOf("Onyxia's Lair")).toEqual(["Onyxia"]);
    });

    it("merges the spellings of one instance and boss into one group", async () => {
        const lines = [
            line("Web Spray hits harder.", "n1", { labels: ["The Barrow Deeps", "Khalith"] }),
            line("Web Spray cooldown increased.", "n2", { labels: ["Barrow Deeps", "Khalith the Dreadspinner"] }),
            line("Moonfire deals less damage.", "n3", { labels: ["The Barrow Deeps", "Del’lynar Songwood"] }),
            line("Moonfire range reduced.", "n4", { labels: ["Barrow Deeps", "Del'lynar Songwood"] }),
            line("Haunt lasts longer.", "n5", { labels: ["Hyjal Summit", "Kathris"] }),
            line("Haunt now ticks faster.", "n6", { labels: ["Hyjal Summit", "Kathris the Haunted"] }),
            line("Deep Breath deals less damage.", "n7", { labels: ["Hyjal Summit", "Onyxia"] }),
        ];
        const report = await runWith([hotfixes([section("2026-12-19", lines, "n")])]);
        expect(report.items[0].areas.find((a) => a.area === "raidplan").groups).toEqual([
            { raid: "Barrow Deeps", count: 4, bosses: [{ boss: "Khalith the Dreadspinner", count: 2 }, { boss: "Del'lynar Songwood", count: 2 }] },
            { raid: "Hyjal Summit", count: 2, bosses: [{ boss: "Kathris the Haunted", count: 2 }] },
            { raid: "Onyxia's Lair", count: 1, bosses: [{ boss: "Onyxia", count: 1 }] },
        ]);
    });

    it("new lines without any area are counted but keep the source ok", async () => {
        await runWith([hotfixes([section("2026-12-10", [line("x", "l1")], "h1")])]);
        const report = await runWith([hotfixes([section("2026-12-10", [line("x", "l1"), line("Fixed a typo.", "l2", { category: "General", labels: [] })], "h2")])]);
        expect(report.items[0]).toMatchObject({ areas: [], otherCount: 1 });
        expect(report.sources[0]).toMatchObject({ status: "ok", detail: "1 neue Zeilen, keine betrifft uns" });
        expect(report.quiet).toBe(true);
    });
});

describe("errors and other sources", () => {
    it("a failing source is an error entry, keeps its seen state, and the others still run", async () => {
        await runWith([hotfixes([section("2026-12-10", [line("x", "l1")], "h1")])]);
        const before = store.readAll().seen["forever-hotfixes"];
        const report = await runWith([{ id: "forever-hotfixes", url: URL, error: "timeout of 20000ms exceeded" }, wowsims(), prs([{ number: 7, title: "Daten", url: "https://github.com/x/pull/7" }])]);
        expect(report.sources[0]).toEqual({ id: "forever-hotfixes", status: "error", detail: "timeout of 20000ms exceeded", url: URL });
        expect(report.sources[1].status).toBe("ok");
        expect(report.openPrs).toEqual([{ number: 7, title: "Daten", url: "https://github.com/x/pull/7" }]);
        expect(report.quiet).toBe(false);
        expect(store.readAll().seen["forever-hotfixes"]).toEqual(before);
    });

    it("the TBC feed: first run reports the relevant entries of 14 days, US and EU as one, then only new guids", async () => {
        const entries = parseFeed(TBC_FEED);
        const report = await runWith([feed(entries)]);
        expect(report.items).toHaveLength(1);
        expect(report.items[0]).toMatchObject({
            source: "classic-hotfixes",
            date: "2026-12-14",
            title: "Fury of the Sunwell PTR Testing is now Underway",
            url: "https://www.wowhead.com/tbc/blue-tracker/topic/us/2450837",
            description: "Burning Crusade Classic - Fury of the Sunwell PTR",
        });
        expect(report.items[0].areas.map((a) => a.area)).toContain("tbc");
        expect(report.sources[0]).toMatchObject({ id: "classic-hotfixes", status: "changed", detail: "1 neuer Eintrag (erster Lauf: letzte 14 Tage)" });
        // everything inside 180 days is remembered, the October hotfix post too, the February thread is not
        expect(Object.keys(store.readAll().seen["classic-hotfixes"].entries)).toHaveLength(3);

        const again = await runWith([feed(entries)], { now: new Date("2026-12-21T06:00:00Z") });
        expect(again.items).toEqual([]);
        expect(again.sources[0]).toMatchObject({ status: "ok", detail: "Keine Änderung" });

        const hotfix = { guid: "g-new", link: "https://www.wowhead.com/tbc/blue-tracker/topic/us/1", title: "The Burning Crusade Hotfixes - Updated December 20", date: "2026-12-20", description: "Kael'thas now casts Pyroblast less often." };
        const chatter = { guid: "g-chat", link: "https://www.wowhead.com/tbc/blue-tracker/topic/us/2", title: "Mob armor values incorrect?", date: "2026-12-20", description: "" };
        const third = await runWith([feed([hotfix, chatter, ...entries])], { now: new Date("2026-12-21T06:00:00Z") });
        expect(third.items.map((i) => i.title)).toEqual([hotfix.title]);
        expect(third.items[0].areas.find((a) => a.area === "tbc").lines).toEqual([`${hotfix.title} – ${hotfix.description}`]);
        expect(third.sources[0].detail).toBe("1 neuer Eintrag");
    });

    it("new feed entries without a relevant title are only counted", async () => {
        await runWith([feed([])]);
        const chatter = { guid: "g1", link: "l", title: "Mob armor values incorrect?", date: "2026-12-19", description: "" };
        const report = await runWith([feed([chatter])]);
        expect(report.items).toEqual([]);
        expect(report.sources[0]).toMatchObject({ status: "ok", detail: "1 neuer Eintrag, keiner betrifft uns" });
    });

    it("carries how far the data is worked in (processedThrough), only source ids with a day", async () => {
        const report = await runWith([wowsims()]);
        expect(report.processedThrough).toEqual(run.processedThrough());
        expect(report.processedThrough["forever-hotfixes"]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(run.processedThrough({ "forever-hotfixes": "2026-12-18", "classic-hotfixes": "bald", note: "x", other: "2026-01-01" })).toEqual({ "forever-hotfixes": "2026-12-18" });
        expect(run.processedThrough(null)).toEqual({});
    });

    it("a new wowsims release is changed once, then ok; versions are always filled", async () => {
        const first = await runWith([wowsims("v0.0.130")]);
        expect(first.sources[0]).toMatchObject({ status: "changed", detail: "Neues Release v0.0.130 (wir: v0.0.126)" });
        expect(first.versions).toEqual([{ source: "wowsims", ours: "v0.0.126", latest: "v0.0.130", url: "https://github.com/wowsims/tbc-new/releases" }]);
        const second = await runWith([wowsims("v0.0.130")]);
        expect(second.sources[0].status).toBe("ok");
        expect(second.versions[0].latest).toBe("v0.0.130");
    });

    it("Wowhead: newer guide changed once; nothing readable is unchecked", async () => {
        expect((await runWith([wowhead("2026-10-02")])).sources[0].status).toBe("changed");
        expect((await runWith([wowhead("2026-10-02")])).sources[0].status).toBe("ok");
        const unread = await runWith([wowhead(null)]);
        expect(unread.sources[0]).toMatchObject({ status: "unchecked", detail: "Guides nicht lesbar" });
        expect(unread.quiet).toBe(true);
    });
});

describe("store and post", () => {
    it("keeps the newest 30 reports, sets lastRun and the report form", async () => {
        for (let i = 0; i < 32; i++) await runWith([prs()], { now: new Date(NOW.getTime() + i * 60000), trigger: "schedule" });
        const data = store.readAll();
        expect(data.reports).toHaveLength(30);
        expect(data.lastRun).toBe(new Date(NOW.getTime() + 31 * 60000).toISOString());
        expect(data.reports[0].at).toBe(data.lastRun);
        expect(Object.keys(data.reports[0]).sort()).toEqual(["at", "id", "items", "openPrs", "posted", "processedThrough", "quiet", "sources", "trigger", "versions"]);
        expect(data.reports[0]).toMatchObject({ id: "gd-20261220063100", trigger: "schedule" });
    });

    it("posts the report; a failing post does not fail the run", async () => {
        const post = jest.fn().mockRejectedValue(new Error("Missing Access"));
        const report = await runWith([prs()], { post });
        expect(post).toHaveBeenCalledWith(report);
        expect(store.readAll().reports[0].id).toBe(report.id);
    });

    it("keeps whether the post went out: true, null without a channel, false on an error", async () => {
        expect((await runWith([prs()], { post: jest.fn().mockResolvedValue({ id: "m1" }) })).posted).toBe(true);
        expect(store.readAll().reports[0].posted).toBe(true);
        expect((await runWith([prs()], { post: jest.fn().mockResolvedValue(null) })).posted).toBeNull();
        expect(store.readAll().reports[0].posted).toBeNull();
        expect((await runWith([prs()], { post: jest.fn().mockRejectedValue(new Error("Missing Access")) })).posted).toBe(false);
        expect(store.readAll().reports[0].posted).toBe(false);
    });

    it("postPending posts a failed report of the last 24 hours once more", async () => {
        const report = await runWith([prs()], { post: jest.fn().mockRejectedValue(new Error("down")) });
        const post = jest.fn().mockResolvedValue({ id: "m2" });
        expect(await run.postPending({ now: new Date(NOW.getTime() + 10 * 60000), post })).toBe(true);
        expect(post).toHaveBeenCalledWith(expect.objectContaining({ id: report.id }));
        expect(store.readAll().reports[0].posted).toBe(true);
        expect(await run.postPending({ now: new Date(NOW.getTime() + 20 * 60000), post })).toBeUndefined();
        expect(post).toHaveBeenCalledTimes(1);
    });

    it("postPending leaves old, posted and channel-less reports alone", async () => {
        const post = jest.fn().mockResolvedValue({ id: "m2" });
        await runWith([prs()], { post: jest.fn().mockRejectedValue(new Error("down")) });
        expect(await run.postPending({ now: new Date(NOW.getTime() + run.CATCH_UP_MS), post })).toBeUndefined();
        await runWith([prs()], { post: jest.fn().mockResolvedValue(null) });
        expect(await run.postPending({ now: NOW, post })).toBeUndefined();
        await runWith([prs()], { post: jest.fn().mockResolvedValue({ id: "m1" }) });
        expect(await run.postPending({ now: NOW, post })).toBeUndefined();
        store.writeAll({ ...store.readAll(), reports: [{ id: "gd-old", at: NOW.toISOString(), sources: [], items: [] }] });
        expect(await run.postPending({ now: NOW, post })).toBeUndefined();
        expect(post).not.toHaveBeenCalled();
    });

    it("refuses a second run while one is going on", async () => {
        let release;
        const slow = new Promise((resolve) => { release = resolve; });
        const first = run.runGameDataCheck({ now: NOW, fetchAll: () => slow, post: jest.fn() });
        expect(run.isRunning()).toBe(true);
        await expect(runWith([prs()])).rejects.toMatchObject({ code: "busy" });
        release([prs()]);
        await first;
        expect(run.isRunning()).toBe(false);
    });
});
