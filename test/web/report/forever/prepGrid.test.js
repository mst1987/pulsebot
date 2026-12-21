const { renderPrepGrid, KNOWN_STATS } = require("../../../../src/web/report/forever/prepGrid");
const { raiders } = require("../../../../src/web/report/forever/model");
const { withReportVersion } = require("../../../../src/web/report/widgets");
const consTable = require("../../../../src/config/data/foreverConsumables.json");
const { foreverReport } = require("../../../helpers/foreverReport");

function render({ picked = null, report = foreverReport(), filter = () => true } = {}) {
    return withReportVersion(report, () => renderPrepGrid(report, raiders(report, picked).filter(filter), picked));
}

/** The cells of one raider's row in the first or second table. */
function rowOf(html, name, table = 0) {
    const part = html.split("<table")[table + 1];
    const row = part.split("<tr").find((r) => r.includes(`>${name}<`));
    return row.split("<td").slice(1);
}

function withElixirs(list) {
    const report = foreverReport();
    report.consumables.players.find((p) => p.name === "Armsy").used.elixir = list;
    return report;
}

const agility = { id: "17538", name: "Elixir of the Mongoose", icon: "inv_potion_32", fights: [1, 2, 3] };
const strength = { id: "11405", name: "Elixir of Greater Strength", icon: "inv_potion_59", fights: [1, 2] };

describe("forever/prepGrid", () => {
    test("every elixir stat of the table has its column", () => {
        const stats = Object.values(consTable.auras).filter((a) => a.kind === "elixir").map((a) => a.stat);
        expect(stats.filter((s) => !KNOWN_STATS.has(s))).toEqual([]);
    });

    test("one column per elixir stat that was used, grouped", () => {
        const html = render({ report: withElixirs([strength, agility]) });
        expect(html).toContain("colspan=\"2\" class=\"gl gh\">Angriff</th>");
        expect(html).toContain("colspan=\"1\" class=\"gl gh\">Schutz</th>");
        expect(html).not.toContain(">Mana</th>");
        expect(html.indexOf(">Beweg\u00adlichkeit</th>")).toBeLessThan(html.indexOf(">Stärke</th>"));
    });

    test("the same elixir stands in its column whatever the log's order; other cells stay empty", () => {
        const html = render({ report: withElixirs([strength, agility]) });
        const armsy = rowOf(html, "Armsy");
        // raider, flask, food, weapon, elixir sum, agility, strength, health regen, potions
        expect(armsy).toHaveLength(9);
        expect(armsy[5]).toContain("item=13452");
        expect(armsy[6]).toContain("item=9206");
        expect(armsy[7]).toBe(" class=\"gl\"></td>");
        const holy = rowOf(html, "Holyone");
        expect(holy[5]).toBe(" class=\"gl\"></td>");
        expect(holy[7]).toContain("item=3826");
    });

    test("the count stands below only when it was not up in every fight", () => {
        const armsy = rowOf(render({ report: withElixirs([strength, agility]) }), "Armsy");
        expect(armsy[4]).toContain(">alle<");
        expect(armsy[5]).toContain("<small></small>");
        expect(armsy[6]).toContain("<small data-tip=\"in 2 von 3 Kämpfen\">2/3</small>");
    });

    test("an elixir without a known stat goes to its own column", () => {
        const html = render({ report: withElixirs([{ id: "999999", name: "New Elixir", icon: "x", fights: [1] }]) });
        expect(html).toContain(">Andere</th>");
        expect(html).toContain("aria-label=\"New Elixir\"");
    });

    test("flask, food and weapon say below the icon what is wrong", () => {
        const html = render();
        const armsy = rowOf(html, "Armsy");
        expect(armsy[1]).toContain("<small></small>");
        expect(armsy[2]).toContain("class=\"ii sub\"");
        expect(armsy[2]).toContain("<small class=\"bad\" data-tip=\"Fehlte in 2 von 3 Kämpfen\">1/3</small>");
        expect(armsy[3]).toContain("class=\"ii ok\"");
        expect(armsy[4]).toContain("<span class=\"mid\">keins</span>");
        expect(rowOf(html, "Oldlog")[3]).toContain("<small class=\"bad\">fehlt</small>");
    });

    test("a weaker substitute worn in every fight reads \"Ersatz\"", () => {
        const report = foreverReport();
        report.consumables.players.find((p) => p.name === "Armsy").used.food[0].fights = [1, 2, 3];
        expect(rowOf(render({ report }), "Armsy")[2]).toContain("<small class=\"mid\">Ersatz</small>");
    });

    test("nothing worn is a pale tile with \"fehlt\"", () => {
        const report = foreverReport();
        report.consumables.players.find((p) => p.name === "Armsy").used.flask = [];
        const flask = rowOf(render({ report }), "Armsy")[1];
        expect(flask).toContain("ii miss bad");
        expect(flask).toContain("in keinem von 3 Kämpfen");
        expect(flask).toContain("<small class=\"bad\">fehlt</small>");
    });

    test("no aura data stays neutral, an old report shows its percentages", () => {
        const html = render();
        const lurker = rowOf(html, "Lurker");
        for (const i of [1, 2, 4]) expect(lurker[i]).toContain("data-tip=\"Keine Daten\"");
        const old = rowOf(html, "Oldlog");
        expect(old[1]).toContain("<small class=\"bad\">50 %</small>");
        expect(old[4]).toContain("0 %");
        expect(old[4]).toContain("Vor dem Update ausgewertet");
    });

    test("the potions stand by their group with the count below", () => {
        const report = foreverReport();
        report.potions.types = [
            { key: "mana", group: "mana", label: "Erheblicher Manatrank", icon: "inv_potion_76", itemId: 13444 },
            { key: "rune", group: "mana", label: "Dunkle Rune", icon: "inv_potion_76", itemId: 12662 },
            { key: "rage", group: "combat", label: "Mächtiger Wuttrank", icon: "inv_potion_125", itemId: 13442 },
        ];
        report.potions.players = [{ name: "Armsy", total: 6, byType: { mana: 3, rune: 1, rage: 2 } }];
        const html = render({ report });
        expect(html).toContain("colspan=\"2\" class=\"gl gh\">Tränke</th>");
        const [kampf, mana] = rowOf(html, "Armsy").slice(-2);
        expect(kampf).toContain("2×");
        // two mana potions, each with its own item icon instead of the group's
        expect(mana).toContain("inv_misc_rune_04");
        expect(mana.match(/class="tl"/g)).toHaveLength(2);
    });

    test("a potion of an unknown group goes to \"Andere\"", () => {
        expect(rowOf(render(), "Armsy").at(-1)).toContain("aria-label=\"3 × Hasttrank\"");
    });

    test("raiders stand by role, with a line per role; one role needs none", () => {
        const html = render();
        expect(html.indexOf(">Heiler<")).toBeLessThan(html.indexOf(">Nahkampf<"));
        expect(html.indexOf(">Nahkampf<")).toBeLessThan(html.indexOf(">Fernkampf<"));
        expect(render({ filter: (r) => r.role === "healer" })).not.toContain("class=\"grp\"");
    });

    test("the raid's foot row counts raiders per elixir", () => {
        const foot = render({ report: withElixirs([agility]) }).split("<tfoot>")[1].split("</tfoot>")[0];
        expect(foot).toContain("data-tip=\"Raider mit diesem Elixier\">1/4</td>");
        expect(foot).toContain("data-tip=\"Waffen behandelt\">1/2</td>");
        expect(foot).toContain("data-tip=\"im ganzen Raid\">3×</td>");
    });

    test("a picked fight drops the potions and the counts", () => {
        const html = render({ picked: 2, report: withElixirs([strength, agility]) });
        expect(html).not.toContain("Tränke</th>");
        expect(html).not.toContain("/3<");
        expect(rowOf(html, "Armsy")[4]).toContain(">2</td>");
        expect(rowOf(html, "Armsy")[2]).toContain("in diesem Kampf");
    });

    test("the enchants: a column per judged slot in the window's order, gaps as the item", () => {
        const html = render();
        expect(html).toContain("<h2 class=\"h2\">Verzauberungen</h2>");
        const heads = html.split("Verzauberungen</h2>")[1].split("</thead>")[0];
        expect(heads.match(/>([^<>]+)<\/th>/g)).toEqual([">Raider</th>", ">Kopf</th>", ">Brust</th>", ">Waffenhand</th>"]);
        const armsy = rowOf(html, "Armsy", 1);
        expect(armsy[1]).toContain("item=30115");
        expect(armsy[1]).toContain("<small class=\"mid\" data-tip=\"schwach verzaubert\">schwach</small>");
        expect(armsy[2]).toContain("<small class=\"bad\" data-tip=\"ohne Verzauberung\">fehlt</small>");
        expect(armsy[3]).toContain("data-tip=\"Gorehowl\"");
        expect(rowOf(html, "Holyone", 1)[1]).toContain("keine Ausrüstung im Log");
        expect(html).toContain(">1 Lücke</td>");
    });

    test("an empty slot is a gap without an item, a slot without enchant is not judged", () => {
        const report = foreverReport();
        report.players[0].issues.push({ kind: "noItem", slot: 7, severity: "high", label: "kein Gegenstand" });
        report.roster[1].armory = [{ slot: 0, slotName: "Kopf", itemId: 1, itemName: "Hut", enchant: { status: "na" } }];
        const html = render({ report });
        expect(html).toContain(">Platz 8</th>");
        expect(rowOf(html, "Armsy", 1).join("")).toContain("<span class=\"ii miss bad\"></span><small class=\"bad\" data-tip=\"kein Gegenstand\">leer</small>");
        const holy = rowOf(html, "Holyone", 1);
        expect(holy[1]).toContain("Nicht bewertet");
        expect(holy[2]).toBe("></td>");
    });

    test("without any gear in the log there is no enchant table", () => {
        const report = foreverReport();
        for (const r of report.roster) r.armory = [];
        report.players = [];
        expect(render({ report })).not.toContain("Verzauberungen");
    });

    test("nobody left after the filter", () => {
        expect(render({ filter: () => false })).toContain("Niemand passt zur Auswahl.");
    });
});
