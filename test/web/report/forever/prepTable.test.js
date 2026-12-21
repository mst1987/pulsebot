const { renderPrepTable } = require("../../../../src/web/report/forever/prepTable");
const { raiders } = require("../../../../src/web/report/forever/model");
const { withReportVersion } = require("../../../../src/web/report/widgets");
const { foreverReport } = require("../../../helpers/foreverReport");

function render(picked = null, filter = () => true) {
    const report = foreverReport();
    return withReportVersion(report, () => renderPrepTable(report, raiders(report, picked).filter(filter), picked));
}

describe("forever/prepTable", () => {
    test("one sortable table with the areas as columns", () => {
        const html = render();
        expect(html).toContain("<table class=\"g prep\" data-sort style=\"--n:6\">");
        expect(render(2)).toContain("style=\"--n:5\"");
        for (const label of ["Raider", "Aus­rüstung", "Fläsch­chen", "Essen", "Elixiere", "Waffe", "Tränke"]) expect(html).toContain(`>${label}</th>`);
    });

    test("long words carry soft hyphens for the narrow grid", () => {
        const html = render();
        expect(html).toContain(">Aus­rüstung</th>");
    });

    test("item icons link to Wowhead for its tooltip", () => {
        const html = render();
        expect(html).toContain("https://www.wowhead.com/forever/item=274275");
        expect(html).toContain("https://www.wowhead.com/forever/item=13510");
    });

    test("a weaker substitute has the yellow corner and names the better one", () => {
        const html = render();
        expect(html).toContain("class=\"ii sub\"");
        expect(html).toContain("Ersatz, besser: Machtfischsteak · in 1 von 3 Kämpfen");
    });

    test("gaps are counted with words", () => {
        const html = render();
        expect(html).toContain("<span class=\"gap bad\" data-tip=\"Fehlte in 2 von 3 Kämpfen\">1 von 3</span>");
        expect(html).toContain("<span class=\"gap mid\" data-tip=\"Fehlte in 1 von 3 Kämpfen\">2 von 3</span>");
    });

    test("missing things show a pale tile, red when required, yellow when recommended", () => {
        const html = render();
        expect(html).toContain("class=\"ii miss mid\" data-tip=\"Kein Elixier\" data-tip-sub=\"in keinem von 3 Kämpfen\"");
    });

    test("the weapon is an icon with a check mark, or the missing tile; never Wowhead's weapon tooltip", () => {
        const html = render();
        expect(html).toContain("<span class=\"ii ok\" data-tip=\"Öl, Stein oder Gift auf der Waffe\" data-tip-sub=\"auf Gorehowl\" aria-label=\"Waffe behandelt\">");
        expect(html).toContain("<span class=\"ii miss bad\" data-tip=\"Waffe ohne Öl, Stein oder Gift\" aria-label=\"Waffe ohne Öl, Stein oder Gift\">");
        expect(html).not.toContain(">behan­delt<");
        expect(html).not.toContain("item=28773");
    });

    test("a stone or oil the log names shows as that item, linked to Wowhead", () => {
        const report = foreverReport();
        report.consumables.players.find((p) => p.name === "Armsy").weaponEnchant = 2506;
        const html = withReportVersion(report, () => renderPrepTable(report, raiders(report), null));
        expect(html).toMatch(/<a class="ii ok" href="[^"]*item=18262[^"]*"[^>]*data-tip="Elementarwetzstein" data-tip-sub="auf Gorehowl" aria-label="Elementarwetzstein"[^>]*>/);
        expect(html).not.toContain("aria-label=\"Waffe behandelt\"");
    });

    test("a raider without a main hand in the log gets the oil icon", () => {
        const report = foreverReport();
        const rows = raiders(report).map((r) => ({ ...r, weapon: { ...r.weapon, item: null } }));
        const html = withReportVersion(report, () => renderPrepTable(report, rows, null));
        expect(html).toContain("inv_potion_105");
    });

    test("a report from before the icon lists says why the items are missing", () => {
        const report = foreverReport();
        for (const p of report.consumables.players) { delete p.used; p.flask = 100; p.food = 0; p.elixir = 50; }
        const html = withReportVersion(report, () => renderPrepTable(report, raiders(report), null));
        expect(html).toContain("data-tip=\"Fläschchen: 100 % der Kämpfe\" data-tip-sub=\"Vor dem Update ausgewertet, die einzelnen Items fehlen. Erneut auswerten zeigt jedes mit Tooltip.\"");
    });

    test("gear gaps show the items with Wowhead's tooltip, the text and a short count", () => {
        const html = render();
        expect(html).toContain("href=\"https://www.wowhead.com/forever/item=30120\"");
        expect(html).toContain("href=\"https://www.wowhead.com/forever/item=30115\"");
        expect(html).toContain("<span class=\"sh\">2 Lücken</span>");
        expect(html).toContain("<span class=\"cc gear\">");
    });

    test("a raider without aura data gets a neutral dash, never red", () => {
        const report = foreverReport();
        const holy = report.consumables.players.find((p) => p.name === "Holyone");
        holy.fights = [];
        holy.used = { flask: [], food: [], elixir: [] };
        const rows = raiders(report).filter((r) => r.name === "Holyone");
        const html = withReportVersion(report, () => renderPrepTable(report, rows, null));
        expect(html).not.toContain("in keinem von 0");
        expect(html).not.toContain("miss bad");
        expect(html.match(/data-tip="Keine Daten"/g)).toHaveLength(3);
    });

    test("potions show their count in the icon", () => {
        const html = render();
        expect(html).toContain("aria-label=\"3 × Hasttrank\"");
        expect(html).toContain("<b>3</b>");
    });

    test("raider names link to their own page; old-log raiders do not", () => {
        const html = render();
        expect(html).toContain("href=\"/r/f1/p/0\"");
        expect(html).toContain("<span class=\"rn\" style=\"--cc:#69CCF0\">Oldlog</span>");
    });

    test("the foot sums up the raid in words", () => {
        const html = render();
        expect(html).toContain("<tfoot>");
        expect(html).toContain("1 mit Lücken");
        expect(html).toContain("1 von 2 behandelt");
        expect(html).toContain("3 Tränke");
    });

    test("a picked fight drops the potions and the counts", () => {
        const html = render(2);
        expect(html).not.toContain(">Tränke</th>");
        expect(html).not.toContain("von 3");
        expect(html).toContain("data-tip=\"Kein Essen\" data-tip-sub=\"in diesem Kampf\"");
    });

    test("nobody left after the filter", () => {
        expect(render(null, () => false)).toContain("Niemand passt zur Auswahl.");
    });
});
