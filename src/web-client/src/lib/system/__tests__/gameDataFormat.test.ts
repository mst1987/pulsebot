import { describe, expect, it } from "vitest";
import { areaGroups, errorCount, hitCount, otherCount, sourceRank, staleVersions, toMs } from "../gameDataFormat";
import { gameDataReport, quietReport } from "../../../test/gameDataFixtures";

describe("gameDataFormat", () => {
    it("reads ISO times and epoch ms, 0 for none", () => {
        expect(toMs("2026-12-19T06:00:00Z")).toBe(Date.UTC(2026, 11, 19, 6));
        expect(toMs(1234)).toBe(1234);
        expect(toMs(null)).toBe(0);
        expect(toMs("")).toBe(0);
        expect(toMs("kein Datum")).toBe(0);
    });

    it("counts a line in two areas once, and never the other lines", () => {
        // 2 raid plan lines (one also in logcheck) + elixir + loot
        expect(hitCount(gameDataReport())).toBe(4);
        expect(otherCount(gameDataReport())).toBe(4);
        expect(errorCount(gameDataReport())).toBe(1);
        expect(hitCount(quietReport("q", "2026-12-18T06:00:00Z"))).toBe(0);
    });

    it("groups the hits by area in the page's order, other left out", () => {
        const groups = areaGroups(gameDataReport());
        expect(groups.map((g) => g.area)).toEqual(["raidplan", "raidprep", "gearfinder", "logcheck"]);
        expect(groups[0].hits.map((h) => h.line)).toEqual(["Lunar Mark trifft jetzt nur noch drei Spieler.", "Ruination verursacht 20 % weniger Schaden."]);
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
