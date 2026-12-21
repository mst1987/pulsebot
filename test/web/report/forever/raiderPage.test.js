const { renderForeverRaider, summary, visibleRecs } = require("../../../../src/web/report/forever/raiderPage");
const { withReportVersion } = require("../../../../src/web/report/widgets");
const { renderPlayerPage } = require("../../../../src/web/report/playerPage");
const { foreverReport } = require("../../../helpers/foreverReport");

function page(idx, over, user = null) {
    const report = foreverReport(over);
    return withReportVersion(report, () => renderForeverRaider(report, idx, user));
}
/** The rows of "Je Kampf". */
const perFight = (html) => html.split("perfight")[1].split("</table>")[0].split("<tr").slice(2);
const LEAD = { isAdmin: false, access: { cla: { read: true, write: true } } };
const READER = { isAdmin: false, access: { cla: { read: true, write: false } } };

describe("forever/raiderPage", () => {
    test("a gap in the gear shows the enchant to take", () => {
        const report = foreverReport();
        const chest = report.roster[0].armory[1];
        const page = () => renderForeverRaider(report, 0, {});
        expect(page()).not.toContain("<small class=\"bad\">Empfohlen:");
        chest.enchant = { status: "missing", enchantId: null, reason: "", better: "1891" };
        expect(page()).toMatch(/<a class="ii gap-bad" href="[^"]*spell=\d+"/);
        expect(page()).toMatch(/Brustplatte<\/span><small class="bad">Empfohlen: [^<]+<\/small>/);
    });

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

    test("the raider's row of the preparation tab, without name and enchants", () => {
        const row = page(0).split("grid solo")[1].split("</table>")[0];
        expect([...row.matchAll(/<th>([^<]*)<\/th>/g)].map((m) => m[1])).toEqual(["Fläschchen", "Essen", "Waffe", "Elixiere", "Tränke"]);
        expect(row).toContain("item=274275");
        expect(row).toContain("class=\"ii sub\"");
        expect(row).toContain("In 1 von 3 Kämpfen");
        expect(row).toContain("3-mal getrunken");
        expect(row).not.toContain(">Armsy<");
    });

    test("an elixir keeps its place, grey in the fights it was not up", () => {
        const rows = perFight(page(1));
        const elixir = (r) => r.split("<td>")[4];
        expect(elixir(rows[1])).toContain("class=\"ii\"");
        expect(elixir(rows[2])).toContain("class=\"ii miss\"");
        expect(elixir(rows[2])).toContain("data-tip=\"Elixier fehlt\"");
    });

    test("gear per slot with quality and enchant state", () => {
        const html = page(0);
        expect(html).toContain("class=\"ii gi q4 ok\" href=\"https://www.wowhead.com/forever/item=28773?ench=2667\"");
        expect(html).toContain("class=\"ii gi q4 gap-bad\"");
        expect(html).toContain("<small class=\"bad\">Verzauberung fehlt</small>");
        expect(html).toContain("class=\"ii gi q3 gap-mid\"");
        expect(html).toContain("<small class=\"mid\">Glyphe zu schwach</small>");
        expect(html).toContain("<span class=\"qn iq4\">Gorehowl</span></span>");
        expect(html).toContain("<span data-tip=\"Gegenstandsstufe\">115</span>");
    });

    test("a table per fight", () => {
        const html = page(0);
        expect(html).toContain("<h2 class=\"h2\">Je Kampf</h2>");
        const rows = perFight(html);
        expect(rows).toHaveLength(3);
        expect(rows[0]).toContain("<small>Versuch 1</small>");
        // the weaker food in the first fight, none in the second
        expect(rows[0]).toContain("class=\"ii sub\"");
        expect(rows[1]).toContain("data-tip=\"Essen fehlt\"");
    });

    test("unreleased recommendations show only to a lead, released ones to everyone", () => {
        const LINK = "Empfehlungen in der klassischen Ansicht";
        // the fixture's one point for Armsy is not reviewed yet
        expect(page(0, {}, LEAD)).toContain(LINK);
        expect(page(0, {}, READER)).not.toContain(LINK);
        expect(page(0)).not.toContain(LINK);
        expect(page(0)).toContain("href=\"/r/f1/p/0?ansicht=klassisch\"");
        const released = { recommendationReview: { players: { Armsy: { x: { approved: true } } } } };
        expect(page(0, released, READER)).toContain(LINK);
        expect(page(0, released)).toContain(LINK);
        const rejected = { recommendationReview: { players: { Armsy: { x: { approved: false } } } } };
        expect(page(0, rejected, READER)).not.toContain(LINK);
        expect(page(1, {}, LEAD)).not.toContain(LINK);
    });

    test("visibleRecs counts what the user may see", () => {
        const two = { players: [{ name: "Armsy", items: [{ key: "a" }, { key: "b" }] }] };
        expect(visibleRecs({}, "Armsy", LEAD)).toBe(0);
        expect(visibleRecs({ recommendations: two, recommendationReview: { players: { Armsy: { a: { approved: true } } } } }, "Armsy", READER)).toBe(1);
        expect(visibleRecs({ recommendations: two }, "Armsy", { isAdmin: true })).toBe(2);
        expect(visibleRecs({ recommendations: { players: [] } }, "Armsy", { isAdmin: true })).toBe(0);
    });

    test("a raider without consumables says so and is never complete", () => {
        const html = page(2);
        expect(html).toContain("Keine Verbrauchsgüter im Log.");
        expect(html).not.toContain("Alles vollständig.");
        expect(html).toContain("data-tip=\"Keine Daten\"");
    });

    test("a raider with empty aura lists counts as no data, not as missing everything", () => {
        const report = foreverReport();
        const holy = report.consumables.players.find((p) => p.name === "Holyone");
        holy.fights = [];
        holy.used = { flask: [], food: [], elixir: [] };
        const html = withReportVersion(report, () => renderForeverRaider(report, 1, null));
        expect(html).toContain("<p class=\"lead\">Keine Verbrauchsgüter im Log.</p>");
        expect(html).not.toContain("fehlt");
        // the death in fight 1 still gives that fight a row
        expect(html).toContain("<small>Versuch 1</small>");
        expect(html).toContain("Gestorben nach 1:01");
    });

    test("a report from before the icon lists shows its shares and no items per fight", () => {
        const report = foreverReport();
        const p = report.consumables.players.find((x) => x.name === report.roster[0].name);
        delete p.used;
        p.flask = 80;
        const html = withReportVersion(report, () => renderForeverRaider(report, 0, null));
        expect(html).toContain("data-tip=\"Fläschchen: 80 % der Kämpfe\"");
        for (const row of perFight(html)) expect(row.match(/class="none"/g)).toHaveLength(3);
    });

    test("an unknown raider is not found", () => {
        expect(page(9)).toContain("<title>Nicht gefunden</title>");
        expect(page(-1)).toContain("<title>Nicht gefunden</title>");
    });

    test("summary of a raider without gaps", () => {
        expect(summary({ cells: [{ key: "flask", have: 3, of: 3 }], weapon: { state: "ok" }, gear: { count: 0 }, fights: [1, 2, 3] })).toBe("Alles vollständig.");
        expect(summary({ cells: [{ key: "flask", have: 1, of: 1 }], weapon: { state: "missing" }, gear: { count: 0 }, fights: [] })).toContain("Waffe ohne");
        expect(summary({ cells: [{ key: "flask", nodata: true }], weapon: { state: "missing" }, gear: { count: 1, text: "Brust ohne Verzauberung" }, fights: [] }))
            .toBe("Keine Verbrauchsgüter im Log. Waffe ohne Öl oder Stein. Ausrüstung: Brust ohne Verzauberung.");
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
