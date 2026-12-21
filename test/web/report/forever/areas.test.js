const { areasOf, killer, renderErrors, renderDebuffs, renderFights } = require("../../../../src/web/report/forever/areas");
const { raiders } = require("../../../../src/web/report/forever/model");
const { withReportVersion } = require("../../../../src/web/report/widgets");
const { foreverReport } = require("../../../helpers/foreverReport");

const run = (report, fn) => withReportVersion(report, fn);
const peopleOf = (report) => new Map(raiders(report).map((r) => [r.name, r]));
/** The row of a raider or boss: from its <tr to the next one. */
const rowOf = (html, name) => html.split("<tr").find((r) => r.includes(`>${name}<`)) || "";

describe("forever/areas: which areas ran", () => {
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

describe("forever/areas: killer", () => {
    test("the plain swing has a German name and no Wowhead page", () => {
        expect(killer({ ability: "Melee", abilityId: 1, abilityIcon: "inv_axe_02.jpg" })).toEqual({ label: "Nahkampfangriff", icon: "inv_axe_02.jpg", spellId: 0 });
        expect(killer({ ability: "Rain of Chaos", abilityId: 1295722, abilityIcon: "x" })).toMatchObject({ label: "Rain of Chaos", spellId: 1295722 });
        expect(killer({})).toMatchObject({ label: "Unbekannt", spellId: 0 });
    });
});

describe("forever/areas: Fehler", () => {
    const render = (report, picked = null, filter = () => true) => run(report, () => renderErrors(report, { picked, rows: raiders(report, picked).filter(filter) }));

    test("deaths as the killers' icons, friendly fire as a number, interrupts as spells", () => {
        const html = render(foreverReport());
        const holy = rowOf(html, "Holyone");
        expect(holy).toContain("data-tip=\"1 Tod\">1</b>");
        expect(holy).toContain("data-tip=\"Frostnova\"");
        expect(holy).toContain("Rage Winterchill");
        expect(holy).toContain("Versuch 1, Wipe, nach 1:01");
        expect(rowOf(html, "Armsy")).toContain("data-tip=\"12.345 Schaden an der eigenen Gruppe\"");
        expect(rowOf(html, "Lurker")).toContain("spell=1766");
        expect(rowOf(html, "Lurker")).toContain("2-mal unterbrochen");
        expect(html).toContain("<th>Friendly Fire</th>");
        expect(rowOf(html, "Armsy")).toContain("href=\"/r/f1/p/0\"");
    });

    test("who never died gets a check", () => {
        expect(rowOf(render(foreverReport()), "Armsy")).toMatch(/class="ii ok" data-tip="Nie gestorben"/);
    });

    test("several deaths by one spell on one boss are one icon with a count; other bosses stand apart", () => {
        const report = foreverReport();
        const death = (at) => ({ name: "Armsy", type: "Warrior", at, ability: "Tod und Verfall", abilityId: 77, abilityIcon: "x" });
        report.timeline.fights[0].deaths.push(death(5000));
        report.timeline.fights[1].deaths.push(death(6000));
        report.timeline.fights[2].deaths.push(death(7000));
        const row = rowOf(render(report), "Armsy");
        expect(row.match(/aria-label="\d × Tod und Verfall"/g)).toEqual(["aria-label=\"2 × Tod und Verfall\"", "aria-label=\"1 × Tod und Verfall\""]);
        expect(row).toContain("Versuch 1, Wipe, nach 0:05");
        expect(row).toContain("Versuch 2, Kill, nach 0:06");
        expect(row).toContain("&quot;Kill, nach 0:07&quot;");
    });

    test("the raiders stand in the same bands as on the preparation tab", () => {
        const html = render(foreverReport());
        expect([...html.matchAll(/class="band (\w+)"/g)].map((m) => m[1])).toEqual(["healer", "physical", "caster"]);
    });

    test("a picked fight keeps the deaths and points out what exists only over all fights", () => {
        const html = render(foreverReport(), 2);
        expect(html).not.toContain("<th>Friendly Fire</th>");
        expect(html).not.toContain("<th>Unterbrechungen</th>");
        expect(html).not.toContain("Frostnova");
        expect(html).toContain("Friendly Fire und Unterbrechungen gibt es nur über alle Kämpfe.");
    });

    test("nobody left after the filter", () => {
        expect(render(foreverReport(), null, () => false)).toContain("Niemand passt zur Auswahl.");
    });
});

describe("forever/areas: Debuffs", () => {
    test("one bar per debuff and fight without all-zero metrics, plus the sunder list", () => {
        const report = foreverReport();
        const html = renderDebuffs(report, { picked: null, people: peopleOf(report) });
        expect(html).not.toContain("Fluch der Elemente");
        expect(html.match(/class="up /g)).toHaveLength(3);
        expect(html).toContain("<small>Versuch 2</small>");
        expect(html).toContain("data-tip-sub=\"80 % der Kampfzeit\"");
        expect(html).toContain("40-mal gesetzt");
        expect(html).toContain("6 zum Aufbau, Ziel unter 5 Stapeln");
        expect(html).toContain("34 zum Auffrischen");
    });

    test("green from 90 %, red under 50 %, orange between", () => {
        const report = foreverReport();
        report.bossUptimes.rows[0].sunder = 49;
        report.bossUptimes.rows[1].sunder = 50;
        report.bossUptimes.rows[2].sunder = 90;
        const html = renderDebuffs(report, { picked: null });
        expect([...html.matchAll(/class="up (\w+)"/g)].map((m) => m[1])).toEqual(["bad", "mid", "ok"]);
    });

    test("a known debuff has its icon in the head", () => {
        const report = foreverReport({ bossUptimes: { metrics: [{ key: "faerie", label: "Faerie Fire" }], rows: [{ fightId: 3, boss: "Anetheron", kill: true, faerie: 90 }] } });
        const html = run(report, () => renderDebuffs(report, { picked: null }));
        expect(html).toContain("spell=9907");
        expect(html).toContain("spell_nature_faeriefire");
    });

    test("a picked fight keeps its row and notes the sunder scope", () => {
        const html = renderDebuffs(foreverReport(), { picked: 3 });
        expect(html).toContain("Anetheron");
        expect(html).not.toContain("Versuch 1");
        expect(html).toContain("Rüstung zerreißen gibt es nur über alle Kämpfe.");
        expect(html).not.toContain("40-mal gesetzt");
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
        expect(html).not.toContain("<table");
        expect(renderDebuffs(report, { picked: null })).not.toContain("lässt sich ein Kampf zuordnen");
    });

    test("nothing without data", () => {
        expect(renderDebuffs(foreverReport({ bossUptimes: {}, sunder: [] }), { picked: null })).toBe("");
    });
});

describe("forever/areas: Kämpfe", () => {
    const state = { kampf: "", rolle: "", bereich: "kaempfe" };
    const render = (report, picked = null) => run(report, () => renderFights(report, { picked, state, people: peopleOf(report) }));

    test("one row per fight: linked name, marked picture, duration, the boss's rest, what killed", () => {
        const html = render(foreverReport());
        expect(html).toContain("href=\"?kampf=1&amp;bereich=kaempfe#kampf-1\"");
        expect(html).toContain("<tr id=\"kampf-1\" class=\"wipe\">");
        expect(html).toMatch(/class="ii gap-bad" data-tip="Rage Winterchill"[^>]*aria-label="Wipe, Boss bei 53 %"/);
        expect(html).toMatch(/class="ii ok" data-tip="Anetheron"[^>]*aria-label="Kill"/);
        expect(html).toContain("<i style=\"width:53%\"></i><b>53 %</b>");
        expect(html).toContain("2:00");
        expect(html).toContain("1:01 Holyone");
        expect(html).not.toContain("class=\"dl\"");
    });

    test("the boss's own picture where the encounter has one", () => {
        const report = foreverReport();
        report.timeline.fights[2].encounterId = 3349;
        expect(render(report)).toContain("src=\"/bosses/3349.jpg\"");
        expect(render(foreverReport())).not.toContain("/bosses/");
    });

    test("without a wipe there is no column for the boss's rest", () => {
        const report = foreverReport();
        expect(render(report)).toContain("<th>Boss übrig</th>");
        report.timeline.fights.shift();
        expect(render(report)).not.toContain("<th>Boss übrig</th>");
    });

    test("a picked fight opens with its deaths in order, its name closes it", () => {
        const html = render(foreverReport(), 1);
        expect(html).toContain("<tr id=\"kampf-1\" class=\"wipe on\">");
        expect(html).toContain("href=\"?bereich=kaempfe#kampf-1\"");
        const list = html.split("<ol class=\"dl\"")[1].split("</ol>")[0];
        expect(list.match(/<li>/g)).toHaveLength(1);
        expect(list).toContain("1:01");
        expect(list).toContain("data-tip=\"Frostnova\"");
        expect(list).toContain("href=\"/r/f1/p/1\"");
    });

    test("a fight without deaths says so", () => {
        expect(render(foreverReport(), 2)).toContain("Niemand ist gestorben.");
    });

    test("a long list of victims is cut in the tooltip", () => {
        const report = foreverReport();
        report.timeline.fights[0].deaths = Array.from({ length: 12 }, (_, i) => ({ name: `R${i}`, type: "Mage", at: i * 1000, ability: "Flut", abilityId: 9, abilityIcon: "x" }));
        const html = render(report);
        expect(html).toContain("0:08 R8");
        expect(html).not.toContain("0:09 R9");
        expect(html).toContain("und 3 weitere");
    });
});
