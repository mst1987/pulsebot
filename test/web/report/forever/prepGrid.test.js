const { renderPrepGrid, KNOWN_STATS } = require("../../../../src/web/report/forever/prepGrid");
const { raiders } = require("../../../../src/web/report/forever/model");
const { withReportVersion } = require("../../../../src/web/report/widgets");
const consTable = require("../../../../src/config/data/foreverConsumables.json");
const { foreverReport } = require("../../../helpers/foreverReport");

const CONSUMABLES = 0;
const ELIXIRS = 1;
const ENCHANTS = 2;

function render({ picked = null, report = foreverReport(), filter = () => true } = {}) {
    return withReportVersion(report, () => renderPrepGrid(report, raiders(report, picked).filter(filter), picked));
}

const tableOf = (html, table) => html.split("<table")[table + 1].split("</table>")[0];

/** The cells of one raider's row in one of the three tables; [0] is the raider. */
function rowOf(html, name, table) {
    return tableOf(html, table).split("<tr").find((r) => r.includes(`>${name}<`)).split("</tr>")[0].split("<td").slice(1);
}

/** The words of a table's column heads, without soft hyphens. */
function headsOf(html, table) {
    const head = tableOf(html, table).split("</thead>")[0];
    return [...head.matchAll(/>([^<>]+)<\/th>/g)].map((m) => m[1].replace(/\u00ad/g, ""));
}

const armsyOf = (report) => report.consumables.players.find((p) => p.name === "Armsy");

function withElixirs(list) {
    const report = foreverReport();
    armsyOf(report).used.elixir = list;
    return report;
}

const agility = { id: "17538", name: "Elixir of the Mongoose", icon: "inv_potion_32", fights: [1, 2, 3] };
const strength = { id: "11405", name: "Elixir of Greater Strength", icon: "inv_potion_59", fights: [1, 2] };

describe("forever/prepGrid: elixirs", () => {
    test("every elixir stat of the table has its column", () => {
        const stats = Object.values(consTable.auras).filter((a) => a.kind === "elixir").map((a) => a.stat);
        expect(stats.filter((s) => !KNOWN_STATS.has(s))).toEqual([]);
    });

    test("one column per elixir stat that was used, grouped", () => {
        const html = render({ report: withElixirs([strength, agility]) });
        expect(headsOf(html, ELIXIRS)).toEqual(["Kämpfe", "Angriff", "Schutz", "Beweglichkeit", "Stärke", "Lebensregen."]);
        expect(html).toContain("colspan=\"2\" class=\"gl gh\">Angriff</th>");
    });

    test("the same elixir stands in its column whatever the log's order; other cells stay empty", () => {
        const html = render({ report: withElixirs([strength, agility]) });
        const armsy = rowOf(html, "Armsy", ELIXIRS);
        // raider, fights, agility, strength, health regen
        expect(armsy).toHaveLength(5);
        expect(armsy[2]).toContain("item=13452");
        expect(armsy[3]).toContain("item=9206");
        expect(armsy[4]).toBe(" class=\"gl\"></td>");
        const holy = rowOf(html, "Holyone", ELIXIRS);
        expect(holy[2]).toBe(" class=\"gl\"></td>");
        expect(holy[4]).toContain("item=3826");
    });

    test("a worn elixir has the check, the count stands below only when it was not up in every fight", () => {
        const armsy = rowOf(render({ report: withElixirs([strength, agility]) }), "Armsy", ELIXIRS);
        expect(armsy[1]).toContain(">alle<");
        expect(armsy[2]).toContain("class=\"ii ok\"");
        expect(armsy[2]).not.toContain("<small");
        expect(armsy[3]).toContain("<small data-tip=\"in 2 von 3 Kämpfen\">2/3</small>");
    });

    test("an elixir without a known stat goes to its own column", () => {
        const html = render({ report: withElixirs([{ id: "999999", name: "New Elixir", icon: "x", fights: [1] }]) });
        expect(headsOf(html, ELIXIRS)).toContain("Andere");
        expect(html).toContain("aria-label=\"New Elixir\"");
    });

    test("none at all, no data and an old report's percentages", () => {
        const html = render();
        expect(rowOf(html, "Armsy", ELIXIRS)[1]).toContain("<span class=\"sum mid\">keins</span>");
        expect(rowOf(html, "Lurker", ELIXIRS)[1]).toContain("data-tip=\"Keine Daten\"");
        const old = rowOf(html, "Oldlog", ELIXIRS)[1];
        expect(old).toContain("0 %");
        expect(old).toContain("Vor dem Update ausgewertet");
    });

    test("the raid's foot row counts raiders per elixir", () => {
        const foot = tableOf(render({ report: withElixirs([agility]) }), ELIXIRS).split("<tfoot>")[1];
        expect(foot).toContain("data-tip=\"Raider mit diesem Elixier\">1/4</td>");
    });
});

describe("forever/prepGrid: consumables", () => {
    test("name beside the icon; check, orange mark and count say how it was", () => {
        const armsy = rowOf(render(), "Armsy", CONSUMABLES);
        expect(armsy[1]).toContain("class=\"ii ok\"");
        expect(armsy[1]).toMatch(/<b>[^<]+<\/b><\/span>/);
        expect(armsy[2]).toContain("class=\"ii sub\"");
        expect(armsy[2]).toContain("<small class=\"bad\">in 1 von 3 Kämpfen</small>");
        expect(armsy[3]).toContain("class=\"ii ok\"");
    });

    test("a substitute says so in the tooltip only", () => {
        const report = foreverReport();
        armsyOf(report).used.food[0].fights = [1, 2, 3];
        const food = rowOf(render({ report }), "Armsy", CONSUMABLES)[2];
        expect(food).toContain("class=\"ii sub\"");
        expect(food).toContain("data-tip-sub=\"Ersatz, besser: Machtfischsteak");
        expect(food).not.toContain("<small");
    });

    test("the right item worn too rarely is no check", () => {
        const report = foreverReport();
        armsyOf(report).used.flask[0].fights = [1];
        const flask = rowOf(render({ report }), "Armsy", CONSUMABLES)[1];
        expect(flask).toContain("class=\"ii sub\"");
        expect(flask).toContain("data-tip=\"Nicht in jedem Kampf\" data-tip-sub=\"in 1 von 3 Kämpfen\"");
    });

    test("nothing worn is a pale tile with its mark, the words are in the tooltip", () => {
        const report = foreverReport();
        armsyOf(report).used.flask = [];
        const html = render({ report });
        const flask = rowOf(html, "Armsy", CONSUMABLES)[1];
        expect(flask).toContain("ii miss bad");
        expect(flask).toContain("in keinem von 3 Kämpfen");
        expect(flask).not.toContain("fehlt");
        const weapon = rowOf(html, "Oldlog", CONSUMABLES)[3];
        expect(weapon).toContain("ii miss bad");
        expect(weapon).toContain("Waffe ohne Öl, Stein oder Gift");
    });

    test("no aura data stays neutral, an old report shows its percentages", () => {
        const html = render();
        for (const i of [1, 2]) expect(rowOf(html, "Lurker", CONSUMABLES)[i]).toContain("data-tip=\"Keine Daten\"");
        expect(rowOf(html, "Oldlog", CONSUMABLES)[1]).toContain("<b class=\"bad\">50 %</b>");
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
        const [kampf, mana] = rowOf(html, "Armsy", CONSUMABLES).slice(-2);
        expect(kampf).toContain("2×");
        // two mana potions, each with its own item icon instead of the group's
        expect(mana).toContain("inv_misc_rune_04");
        expect(mana.match(/class="tl n"/g)).toHaveLength(2);
    });

    test("a potion of an unknown group goes to \"Andere\"", () => {
        const html = render();
        expect(headsOf(html, CONSUMABLES)).toContain("Andere");
        expect(rowOf(html, "Armsy", CONSUMABLES).at(-1)).toContain("aria-label=\"3 × Hasttrank\"");
    });

    test("the foot row sums up the raid", () => {
        const foot = tableOf(render(), CONSUMABLES).split("<tfoot>")[1];
        expect(foot).toContain("1 von 2 behandelt");
        expect(foot).toContain(">3×</td>");
    });
});

describe("forever/prepGrid: enchants", () => {
    /** Armsy's gear with the ids a report since Dec 2026 stores. */
    function withBetter() {
        const report = foreverReport();
        const [, chest, head] = report.roster[0].armory;
        chest.enchant = { status: "missing", enchantId: null, reason: "", better: "1891" };
        head.enchant = { status: "bad", enchantId: "24", reason: "besser: Beweglichkeit", better: "1506" };
        return report;
    }

    test("a column per judged slot in the window's order: check, orange mark, red cross and no words", () => {
        const html = render();
        expect(headsOf(html, ENCHANTS)).toEqual(["Kopf", "Brust", "Waffenhand"]);
        const armsy = rowOf(html, "Armsy", ENCHANTS);
        expect(armsy[1]).toContain("class=\"ii gi q3 gap-mid\"");
        expect(armsy[1]).toContain("data-tip=\"Schwache Verzauberung\" data-tip-sub=\"schwach verzaubert\"");
        expect(armsy[2]).toContain("class=\"ii gi q4 gap-bad\"");
        expect(armsy[2]).toContain("data-tip=\"Verzauberung fehlt\"");
        expect(armsy[3]).toContain("class=\"ii gi q4 ok\"");
        for (const c of armsy.slice(1)) expect(c).not.toContain("<small");
        expect(html).toContain(">1 Lücke</td>");
    });

    test("a missing enchant is red whatever its severity", () => {
        const report = foreverReport();
        report.players[0].issues[0].severity = "medium";
        expect(rowOf(render({ report }), "Armsy", ENCHANTS)[2]).toContain("gap-bad");
    });

    test("beside a gap stands the enchant to take, with Wowhead's tooltip and our short text", () => {
        const armsy = rowOf(render({ report: withBetter() }), "Armsy", ENCHANTS);
        expect(armsy[2]).toMatch(/<a class="ii fix" href="[^"]*spell=\d+"[^>]*data-tip="Empfohlen: [^"]+" data-tip-sub="Jetzt: keine Verzauberung"/);
        expect(armsy[2]).toContain("data-tip-below");
        expect(armsy[1]).toMatch(/<a class="ii fix" href="[^"]*(spell|item)=\d+"[^>]*data-tip="Besser: [^"]+" data-tip-sub="Jetzt: [^"]+"/);
        // the item itself names it too
        expect(armsy[2]).toMatch(/data-tip="Verzauberung fehlt" data-tip-sub="Empfohlen: /);
    });

    test("an older report without the recommended id has the item only", () => {
        expect(rowOf(render(), "Armsy", ENCHANTS).join("")).not.toContain("ii fix");
    });

    test("an empty slot is a gap without an item, a slot without enchant is not judged", () => {
        const report = foreverReport();
        report.players[0].issues.push({ kind: "noItem", slot: 7, severity: "high", label: "kein Gegenstand" });
        report.roster[1].armory = [{ slot: 0, slotName: "Kopf", itemId: 1, itemName: "Hut", enchant: { status: "na" } }];
        const html = render({ report });
        expect(rowOf(html, "Armsy", ENCHANTS).join("")).toContain("class=\"ii miss bad\" data-tip=\"Kein Gegenstand\"");
        for (const c of rowOf(html, "Holyone", ENCHANTS).slice(1)) expect(c).toBe("></td>");
    });

    test("a raider without gear says so; without any gear there is no table", () => {
        expect(rowOf(render(), "Holyone", ENCHANTS)[1]).toContain("keine Ausrüstung im Log");
        const report = foreverReport();
        for (const r of report.roster) r.armory = [];
        report.players = [];
        expect(render({ report })).not.toContain("Verzauberungen");
    });
});

describe("forever/prepGrid: the page", () => {
    test("raiders stand by role, with a headline per role; one role needs none", () => {
        const html = tableOf(render(), CONSUMABLES);
        const at = ["Heiler", "Nahkampf", "Fernkampf"].map((w) => html.indexOf(`>${w} <i>`));
        expect(at[0]).toBeGreaterThan(-1);
        expect([...at].sort((a, b) => a - b)).toEqual(at);
        expect(render({ filter: (r) => r.role === "healer" })).not.toContain("class=\"grp\"");
    });

    test("a picked fight drops the potions and the counts", () => {
        const html = render({ picked: 2, report: withElixirs([strength, agility]) });
        expect(html).not.toContain("Tränke</th>");
        expect(html).not.toContain("/3<");
        expect(rowOf(html, "Armsy", ELIXIRS)[1]).toContain(">2</span>");
        expect(rowOf(html, "Armsy", CONSUMABLES)[2]).toContain("in diesem Kampf");
    });

    test("nobody left after the filter", () => {
        expect(render({ filter: () => false })).toContain("Niemand passt zur Auswahl.");
    });
});
