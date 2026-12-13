const { areasOf, renderErrors, renderDebuffs, renderFights } = require("../../../../src/web/report/forever/areas");
const { withReportVersion } = require("../../../../src/web/report/widgets");
const { foreverReport } = require("../../../helpers/foreverReport");

const NAMES = ["Armsy", "Holyone", "Lurker"];
const linkFor = (name) => (name === "Armsy" ? "/r/f1/p/0" : "");
const run = (report, fn) => withReportVersion(report, fn);

describe("forever/areas — which areas ran", () => {
    test("all four with full data", () => {
        expect(areasOf(foreverReport()).map((a) => a.key)).toEqual(["vorbereitung", "fehler", "debuffs", "kaempfe"]);
    });

    test("areas without data do not appear", () => {
        const report = foreverReport({ rpb: {}, bossUptimes: {}, sunder: [] });
        report.timeline.fights.forEach((f) => { f.deaths = []; });
        expect(areasOf(report).map((a) => a.key)).toEqual(["vorbereitung", "kaempfe"]);
    });

    test("an empty report has none", () => {
        expect(areasOf({})).toEqual([]);
    });
});

describe("forever/areas — Fehler", () => {
    test("deaths, friendly fire and interrupts over all fights", () => {
        const report = foreverReport();
        const html = run(report, () => renderErrors(report, { picked: null, names: NAMES, linkFor }));
        expect(html).toContain("1 Tod");
        expect(html).toContain("12.345 Schaden");
        expect(html).toContain("2 unterbrochen");
        expect(html).toContain("spell=1766");
        expect(html).toContain(">Friendly Fire</th>");
        expect(html).toContain("href=\"/r/f1/p/0\"");
    });

    test("a picked fight keeps the deaths and points out what exists only over all fights", () => {
        const report = foreverReport();
        const html = run(report, () => renderErrors(report, { picked: 2, names: NAMES, linkFor }));
        expect(html).not.toContain(">Friendly Fire</th>");
        expect(html).not.toContain(">Unterbrechungen</th>");
        expect(html).not.toContain("1 Tod");
        expect(html).toContain("Friendly Fire und Unterbrechungen gibt es nur über alle Kämpfe.");
    });
});

describe("forever/areas — Debuffs", () => {
    test("boss uptimes without all-zero metrics, plus the sunder table", () => {
        const report = foreverReport();
        const html = renderDebuffs(report, { picked: null });
        expect(html).toContain("Debuffs am Boss");
        expect(html).toContain(">Rüstung zerreißen</th>");
        expect(html).not.toContain("Fluch der Elemente");
        expect(html).toContain("Rage Winterchill, Versuch 2");
        expect(html).toContain("40 gesetzt");
        expect(html).toContain("6 unter 5 Stapeln");
    });

    test("a picked fight keeps its row and notes the sunder scope", () => {
        const html = renderDebuffs(foreverReport(), { picked: 3 });
        expect(html).toContain("Anetheron");
        expect(html).not.toContain("Versuch 1");
        expect(html).toContain("Rüstung zerreißen gibt es nur über alle Kämpfe.");
    });

    test("rows with a fight id follow the id, not the order", () => {
        const report = foreverReport();
        report.bossUptimes.rows = [
            { fightId: 3, boss: "Anetheron", kill: true, sunder: 90, curse: 0 },
            { fightId: 1, boss: "Rage Winterchill", kill: false, sunder: 80, curse: 0 },
        ];
        const html = renderDebuffs(report, { picked: 3 });
        expect(html).toContain("Anetheron");
        expect(html).not.toContain("Rage Winterchill");
        expect(html).not.toContain("lässt sich ein Kampf zuordnen");
    });

    test("rows without ids and a different count say they cannot be matched", () => {
        const report = foreverReport();
        report.bossUptimes.rows = report.bossUptimes.rows.slice(0, 2);
        const html = renderDebuffs(report, { picked: 2 });
        expect(html).toContain("Nicht jeder Zeile lässt sich ein Kampf zuordnen");
        expect(renderDebuffs(report, { picked: null })).not.toContain("lässt sich ein Kampf zuordnen");
    });

    test("nothing without data", () => {
        expect(renderDebuffs(foreverReport({ bossUptimes: {}, sunder: [] }), { picked: null })).toBe("");
    });
});

describe("forever/areas — Kämpfe", () => {
    const state = { kampf: "", rolle: "", bereich: "kaempfe" };

    test("the fight list links each fight", () => {
        const html = renderFights(foreverReport(), { picked: null, state, linkFor });
        expect(html).toContain("href=\"?kampf=1&amp;bereich=kaempfe\"");
        expect(html).toContain("Wipe, Boss bei 53 %");
        expect(html).toContain("2:00");
        expect(html).not.toContain("Tode in diesem Kampf");
    });

    test("a picked fight lists its deaths", () => {
        const report = foreverReport();
        const html = run(report, () => renderFights(report, { picked: 1, state, linkFor }));
        expect(html).toContain("<tr class=\"on\">");
        expect(html).toContain("Tode in diesem Kampf");
        expect(html).toContain("1:01");
        expect(html).toContain("Frostnova");
    });

    test("a fight without deaths says so", () => {
        const html = renderFights(foreverReport(), { picked: 2, state, linkFor });
        expect(html).toContain("Niemand ist gestorben.");
    });
});
