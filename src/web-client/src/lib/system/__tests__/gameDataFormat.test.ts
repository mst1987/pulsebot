import { describe, expect, it } from "vitest";
import { areaGroups, errorCount, hitCount, lineParts, otherCount, processedDays, raidplanTree, sourceRank, staleVersions, toMs } from "../gameDataFormat";
import { gameDataReport, quietReport } from "../../../test/gameDataFixtures";
import type { GameDataItem } from "../../../api";

describe("gameDataFormat", () => {
    it("reads ISO times and epoch ms, 0 for none", () => {
        expect(toMs("2026-12-19T06:00:00Z")).toBe(Date.UTC(2026, 11, 19, 6));
        expect(toMs(1234)).toBe(1234);
        expect(toMs(null)).toBe(0);
        expect(toMs("")).toBe(0);
        expect(toMs("kein Datum")).toBe(0);
    });

    it("counts a line in two areas once, and never the other lines", () => {
        // 4 raid plan lines (one also in logcheck) + elixir + loot + the blue post
        expect(hitCount(gameDataReport())).toBe(7);
        expect(otherCount(gameDataReport())).toBe(4);
        expect(errorCount(gameDataReport())).toBe(1);
        expect(hitCount(quietReport("q", "2026-12-18T06:00:00Z"))).toBe(0);
    });

    it("groups the hits by area in the page's order, other left out", () => {
        const groups = areaGroups(gameDataReport());
        expect(groups.map((g) => g.area)).toEqual(["raidplan", "raidprep", "gearfinder", "phase", "logcheck"]);
        expect(groups[0].hits).toHaveLength(4);
        expect(groups[0].hits[0].item.date).toBe("2026-12-18");
    });

    it("puts an unknown area after the known ones", () => {
        const report = gameDataReport({
            items: [{ source: "x", date: "2026-12-18", title: "", url: "", otherCount: 0, areas: [{ area: "zzz", lines: ["a"] }, { area: "tbc", lines: ["b"] }] }],
        });
        expect(areaGroups(report).map((g) => g.area)).toEqual(["tbc", "zzz"]);
    });

    it("names the versions that are behind and ranks the sources", () => {
        expect(staleVersions(gameDataReport()).map((v) => v.latest)).toEqual(["v0.0.158"]);
        expect(staleVersions(gameDataReport({ versions: [{ source: "wowsims", ours: "v1", latest: "v1", url: "" }] }))).toEqual([]);
        expect(sourceRank("forever-hotfixes")).toBe(0);
        expect(sourceRank("data-prs")).toBe(4);
        expect(sourceRank("new-source")).toBe(5);
    });
});

describe("raidplanTree", () => {
    it("puts every line under its instance and boss and cuts the prefix", () => {
        const tree = raidplanTree(gameDataReport());
        expect(tree).toHaveLength(1);
        expect(tree[0].raid).toBe("Black Temple");
        expect(tree[0].count).toBe(4);
        expect(tree[0].bosses.map((b) => [b.boss, b.hits.length])).toEqual([
            ["Illidan Stormrage", 2], ["", 1], ["Gurtogg Bloodboil", 1],
        ]);
        expect(tree[0].bosses[0].hits.map((h) => h.line)).toEqual([
            "Lunar Mark trifft jetzt nur noch drei Spieler.",
            "Flammen von Azzinoth halten kürzer.",
        ]);
        expect(tree[0].bosses[1].hits[0].line).toBe("Trash vor dem Rat respawnt nicht mehr.");
    });

    it("takes the longest prefix and keeps a line no group claims whole", () => {
        const item: GameDataItem = {
            source: "forever-hotfixes", date: "2026-12-18", title: "", url: "", otherCount: 0,
            areas: [{
                area: "raidplan",
                lines: ["Karazhan – Opera Event – Big Bad Wolf: Rote Kappe hält kürzer.", "Raids: Alle Bosse leben länger.", "Karazhan: Mehr Trash."],
                groups: [{ raid: "Karazhan", count: 2, bosses: [{ boss: "", count: 1 }, { boss: "Opera Event", count: 1 }] }],
            }],
        };
        const tree = raidplanTree(gameDataReport({ items: [item] }));
        const kara = tree.find((r) => r.raid === "Karazhan")!;
        expect(kara.bosses.find((b) => b.boss === "Opera Event")!.hits[0].line).toBe("Big Bad Wolf: Rote Kappe hält kürzer.");
        expect(kara.bosses.find((b) => b.boss === "")!.hits[0].line).toBe("Mehr Trash.");
        const loose = tree.find((r) => r.raid === "")!;
        expect(loose.bosses[0].hits[0].line).toBe("Raids: Alle Bosse leben länger.");
    });

    it("is empty without raid plan lines", () => {
        expect(raidplanTree(quietReport("q", "2026-12-18T06:00:00Z"))).toEqual([]);
    });
});

describe("lineParts", () => {
    const blue = gameDataReport().items[2];

    it("splits a feed line into title and description", () => {
        expect(lineParts(blue.areas[0].lines[0], blue)).toEqual({ main: "Sunwell Plateau Gates Open", sub: "The first wing opens with the weekly reset." });
        expect(lineParts("Sunwell Plateau Gates Open", blue)).toEqual({ main: "Sunwell Plateau Gates Open", sub: "The first wing opens with the weekly reset." });
    });

    it("leaves any other line whole", () => {
        const hotfix = gameDataReport().items[0];
        expect(lineParts("Black Temple: x", hotfix)).toEqual({ main: "Black Temple: x", sub: "" });
        expect(lineParts("Something else", blue)).toEqual({ main: "Something else", sub: "" });
    });
});

describe("processedDays", () => {
    it("merges the report's days with the current ones, current first, days only", () => {
        const report = gameDataReport({ processedThrough: { "forever-hotfixes": "2026-12-14", wowsims: "v1" } });
        expect(processedDays(report)).toEqual({ "forever-hotfixes": "2026-12-14" });
        expect(processedDays(report, { "forever-hotfixes": "2026-12-18", "classic-hotfixes": "2026-12-16" })).toEqual({
            "forever-hotfixes": "2026-12-18", "classic-hotfixes": "2026-12-16",
        });
        expect(processedDays(quietReport("q", "2026-12-18T06:00:00Z"))).toEqual({});
    });
});
