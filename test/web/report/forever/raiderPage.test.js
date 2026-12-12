const { renderForeverRaider, summary } = require("../../../../src/web/report/forever/raiderPage");
const { withReportVersion } = require("../../../../src/web/report/widgets");
const { renderPlayerPage } = require("../../../../src/web/report/playerPage");
const { foreverReport } = require("../../../helpers/foreverReport");

function page(idx, over) {
    const report = foreverReport(over);
    return withReportVersion(report, () => renderForeverRaider(report, idx, null));
}

describe("forever/raiderPage", () => {
    test("the head names class, spec, role and fights and sums up the gaps", () => {
        const html = page(0);
        expect(html).toContain("<p class=\"meta\">Krieger, Waffen · Nahkampf · 3 Kämpfe</p>");
        expect(html).toContain("Essen fehlte in 2 von 3 Kämpfen. Elixiere fehlten in 3 von 3 Kämpfen.");
    });

    test("previous and next raider as links", () => {
        const first = page(0);
        expect(first).not.toContain("rel=\"prev\"");
        expect(first).toContain("href=\"/r/f1/p/1\" rel=\"next\"");
        const mid = page(1);
        expect(mid).toContain("href=\"/r/f1/p/0\" rel=\"prev\"");
        expect(mid).toContain("href=\"/r/f1/p/2\" rel=\"next\"");
        expect(page(2)).not.toContain("rel=\"next\"");
    });

    test("used consumables with Wowhead links and the substitute's corner", () => {
        const html = page(0);
        expect(html).toContain("<h2 class=\"h2\">Benutzt</h2>");
        expect(html).toContain("item=274275");
        expect(html).toContain("class=\"ii sub\"");
        expect(html).toContain("in 1 von 3 Kämpfen");
        expect(html).toContain("3-mal");
    });

    test("gear per slot with quality and enchant state", () => {
        const html = page(0);
        expect(html).toContain("class=\"ii gi q4\" href=\"https://www.wowhead.com/forever/item=28773?ench=2667\"");
        expect(html).toContain(">fehlt</span>");
        expect(html).toContain(">schwach</span>");
        expect(html).toContain("Glyphe zu schwach");
        expect(html).toContain("<span class=\"okt\">ok</span>");
        expect(html).toContain("Stufe 115");
    });

    test("a table per fight", () => {
        const html = page(0);
        expect(html).toContain("<h2 class=\"h2\">Je Kampf</h2>");
        expect(html).toContain("Rage Winterchill, Versuch 1");
        expect(html).toContain("data-tip=\"Kein Essen\"");
    });

    test("recommendations point to the classic view", () => {
        expect(page(0)).toContain("Empfehlungen in der klassischen Ansicht");
        expect(page(1)).not.toContain("Empfehlungen in der klassischen Ansicht");
        expect(page(1)).toContain("href=\"/r/f1/p/1?ansicht=klassisch\"");
    });

    test("a raider without consumables", () => {
        expect(page(2)).toContain("Keine Verbrauchsgüter im Log.");
    });

    test("an unknown raider is not found", () => {
        expect(page(9)).toContain("<title>Nicht gefunden</title>");
        expect(page(-1)).toContain("<title>Nicht gefunden</title>");
    });

    test("summary of a raider without gaps", () => {
        expect(summary({ cells: [{ key: "flask", have: 3, of: 3 }], weapon: { state: "ok" }, gear: { count: 0 }, fights: [1, 2, 3] })).toBe("Alles vollständig.");
        expect(summary({ cells: [], weapon: { state: "missing" }, gear: { count: 0 }, fights: [] })).toContain("Waffe ohne");
    });
});

describe("renderPlayerPage — version switch", () => {
    test("a Forever report shows the new raider page", () => {
        expect(renderPlayerPage(foreverReport(), 0, null, {})).toContain("<div class=\"fa\">");
    });

    test("?ansicht=klassisch and TBC reports keep the old page", () => {
        expect(renderPlayerPage(foreverReport(), 0, null, { ansicht: "klassisch" })).not.toContain("<div class=\"fa\">");
        expect(renderPlayerPage(foreverReport({ versionId: "tbc" }), 0, null, {})).not.toContain("<div class=\"fa\">");
        expect(renderPlayerPage(foreverReport({ versionId: undefined }), 0, null)).not.toContain("<div class=\"fa\">");
    });
});
