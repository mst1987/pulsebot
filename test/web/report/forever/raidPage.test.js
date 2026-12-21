const { renderForeverReport, stateOf } = require("../../../../src/web/report/forever/raidPage");
const { withReportVersion } = require("../../../../src/web/report/widgets");
const { renderReportPage } = require("../../../../src/web/report/reportPage");
const { foreverReport } = require("../../../helpers/foreverReport");

function page(opts = {}, over) {
    const report = foreverReport(over);
    return withReportVersion(report, () => renderForeverReport(report, null, opts));
}

describe("forever/raidPage — state", () => {
    test("takes only fights and areas the report has", () => {
        const report = foreverReport();
        expect(stateOf(report, { kampf: "2", bereich: "fehler", rolle: "healer" })).toMatchObject({ kampf: "2", picked: 2, bereich: "fehler", rolle: "healer" });
        expect(stateOf(report, { kampf: "99", bereich: "quatsch" })).toMatchObject({ kampf: "", picked: null, bereich: "" });
        expect(stateOf(report, { rolle: "quatsch" }).rolle).toBe("");
        expect(stateOf(report, { rolle: "tank" }).rolle).toBe("tank");
    });
});

describe("forever/raidPage", () => {
    test("head with raid, day, raiders and progress", () => {
        const html = page();
        expect(html).toContain("<h1>Hyjal</h1>");
        expect(html).toContain("Donnerstag, 10.12.2026");
        expect(html).toContain("4 Raider");
        expect(html).toContain("2 von 5 Bossen, 1 Wipe");
        expect(html).toContain("Auf Warcraft Logs öffnen");
        expect(html).toContain("data-copy");
    });

    test("the fight picker counts all fights and groups the tries", () => {
        const html = page();
        expect(html).toContain("<option value=\"\">Alle Kämpfe (3)</option>");
        expect(html).toContain("<optgroup label=\"Rage Winterchill\">");
        expect(html).toContain("Rage Winterchill, Versuch 1 · Wipe, Boss bei 53 %");
        expect(html).toContain("data-autosubmit");
    });

    test("the role picker offers only present roles", () => {
        const html = page();
        expect(html).toContain("<option value=\"healer\">Heiler</option>");
        expect(html).not.toContain("<option value=\"tank\">");
    });

    test("tabs only for areas that ran", () => {
        const html = page();
        expect(html).toContain("<nav class=\"tabs\"");
        expect(html).toContain("href=\"?bereich=debuffs\"");
        const bare = foreverReport({ rpb: {}, bossUptimes: {}, sunder: [], timeline: { fights: [] } });
        const one = withReportVersion(bare, () => renderForeverReport(bare, null, {}));
        expect(one).not.toContain("<nav class=\"tabs\"");
        expect(one).not.toContain("Debuffs");
    });

    test("the preparation tab is the default; the details have a legend, the overview none", () => {
        const html = page();
        expect(html).not.toContain("Rot unter");
        expect(page({ darstellung: "liste" })).toContain("Rot unter 70 %, gelb unter 90 %");
        expect(html).toContain("href=\"/r/f1?ansicht=klassisch\"");
    });

    test("the role filter narrows the table", () => {
        const html = page({ rolle: "healer" });
        expect(html).toContain(">Holyone</a>");
        expect(html).not.toContain(">Armsy</a>");
    });

    test("other tabs show their table", () => {
        expect(page({ bereich: "fehler" })).toContain(">Friendly Fire</th>");
        expect(page({ bereich: "debuffs" })).toContain("Debuffs am Boss");
        expect(page({ bereich: "kaempfe", kampf: "1" })).toContain("Tode in diesem Kampf");
    });

    test("a raider without aura data who died in the picked fight stays in the table", () => {
        const html = page({ kampf: "1" }, {
            consumables: { players: [{ name: "Holyone", type: "Priest", spec: "Priest-Holy", fights: [], used: { flask: [], food: [], elixir: [] } }] },
        });
        expect(html).toContain(">Holyone</a>");
    });

    test("the preparation tab switches between overview and details by link", () => {
        const grid = page();
        expect(grid).toContain("<nav class=\"views\" aria-label=\"Darstellung\">");
        expect(grid).toContain("href=\"?darstellung=liste\">Details</a>");
        expect(grid).toContain("<div class=\"fa wide\">");
        expect(grid).toContain("<table class=\"grid\">");
        // a link shared before it became the default
        expect(page({ darstellung: "raster" })).toBe(grid);
        const list = page({ darstellung: "liste", rolle: "healer" });
        expect(list).toContain("<table class=\"g prep\"");
        expect(list).toContain("href=\"?rolle=healer\">Überblick</a>");
        // the pickers and tabs keep the drawing
        expect(list).toContain("<input type=\"hidden\" name=\"darstellung\" value=\"liste\">");
        expect(list).toContain("bereich=debuffs&amp;darstellung=liste");
    });

    test("an unknown drawing falls back; the other tabs have no switch", () => {
        expect(page({ darstellung: "quatsch" })).toContain("<table class=\"grid\">");
        const other = page({ darstellung: "liste", bereich: "fehler" });
        expect(other).not.toContain("class=\"views\"");
        expect(other).not.toContain("fa wide");
    });

    test("a picked fight keeps the picker on it", () => {
        expect(page({ kampf: "3" })).toContain("<option value=\"3\" selected>");
    });
});

describe("renderReportPage — version switch", () => {
    test("a Forever report shows the new view", () => {
        const html = renderReportPage(foreverReport(), null, {});
        expect(html).toContain("<div class=\"fa wide\">");
        expect(html).toContain("report-forever.css");
        expect(html).not.toContain("class=\"kpis\"");
    });

    test("?ansicht=klassisch keeps the old page for Forever", () => {
        const html = renderReportPage(foreverReport(), null, { ansicht: "klassisch" });
        expect(html).not.toContain("<div class=\"fa");
        expect(html).toContain("class=\"view-bar\"");
    });

    test("TBC and reports without version keep the old page", () => {
        for (const versionId of ["tbc", undefined]) {
            const html = renderReportPage(foreverReport({ versionId }), null, {});
            expect(html).not.toContain("<div class=\"fa");
            expect(html).not.toContain("report-forever.css");
            expect(html).toContain("class=\"kpis\"");
        }
    });
});
