const { renderPrepGrid, STAT_ORDER } = require("../../../../src/web/report/forever/prepGrid");
const { raiders, recommended } = require("../../../../src/web/report/forever/model");
const { withReportVersion } = require("../../../../src/web/report/widgets");
const consTable = require("../../../../src/config/data/foreverConsumables.json");
const { foreverReport } = require("../../../helpers/foreverReport");

const [FLASK, FOOD, WEAPON, ELIXIRS, POTIONS, ENCHANTS] = [1, 2, 3, 4, 5, 6];

function render({ picked = null, report = foreverReport(), filter = () => true } = {}) {
    return withReportVersion(report, () => renderPrepGrid(report, raiders(report, picked).filter(filter), picked));
}

/** The cells of one raider's row; [0] is the raider. */
function rowOf(html, name) {
    return html.split("<tr").find((r) => r.includes(`>${name}<`)).split("</tr>")[0].split("<td").slice(1);
}

/** The icons of a cell: { cls, item, spell, tip, sub, tones, count }; sub = the tooltip's lines below the first. */
function iconsOf(cell) {
    return cell.split(/<(?=(?:a|span) class="ii)/).slice(1).map((s) => {
        const attr = (re) => (s.match(re) || [])[1];
        const lines = JSON.parse((attr(/data-tip-lines="([^"]*)"/) || "[]").replace(/&quot;/g, "\"").replace(/&#39;/g, "'").replace(/&amp;/g, "&"));
        return {
            cls: attr(/class="ii ?([^"]*)"/), item: Number(attr(/item=(\d+)/)) || 0, spell: Number(attr(/spell=(\d+)/)) || 0,
            tip: attr(/data-tip="([^"]*)"/), sub: attr(/data-tip-sub="([^"]*)"/) || lines.slice(1).map((l) => l[1]).join(" · "), tones: lines.map((l) => l[0]).join(" "), count: attr(/<b>(\d+)<\/b>/) || "",
        };
    });
}

const consOf = (report, name) => report.consumables.players.find((p) => p.name === name);

/** The report with Armsy as a protection warrior (the guide names seven elixirs) who drank these. */
function tankWith(list) {
    const report = foreverReport();
    const armsy = consOf(report, "Armsy");
    armsy.spec = "Warrior-Protection";
    armsy.used.elixir = list;
    return report;
}

const aura = (id, name, fights) => ({ id, name, icon: "x", fights });
const MONGOOSE = aura("17538", "Elixir of the Mongoose", [1, 2, 3]);
const JUJU_POWER = aura("16323", "Juju Power", [1, 2, 3]);

describe("forever/prepGrid: one list of icons", () => {
    test("one row per raider, one head line, no words but the names", () => {
        const html = render();
        expect(html.match(/<table/g)).toHaveLength(1);
        expect([...html.matchAll(/<th>([^<]*)<\/th>/g)].map((m) => m[1])).toEqual(["", "Fläschchen", "Essen", "Waffe", "Elixiere", "Tränke", "Verzauberungen"]);
        const words = html.split("</thead>")[1].replace(/<[^>]*>/g, " ").trim().split(/\s+/).filter((w) => !/^[\d–]+$/.test(w));
        expect(words.sort()).toEqual(["Armsy", "Holyone", "Lurker", "Oldlog"]);
    });

    test("the bands: tank, healer, physical, caster; hunters stand with the physical damage", () => {
        const report = tankWith([]);
        consOf(report, "Oldlog").type = "Hunter";
        report.roster.push({ name: "Magus", type: "Mage", armory: [] });
        const bands = render({ report }).split("<tbody").slice(1);
        expect(bands.map((b) => [b.match(/class="band (\w+)"/)[1], (b.match(/class="rn"[^>]*>([^<]+)</g) || []).map((m) => m.split(">")[1].slice(0, -1))])).toEqual([
            ["tank", ["Armsy"]], ["healer", ["Holyone"]], ["physical", ["Oldlog", "Lurker"]], ["caster", ["Magus"]],
        ]);
    });

    test("a damage dealer without a spec goes by what the raider drank", () => {
        const bandOf = (elixirs) => {
            const report = foreverReport();
            const c = consOf(report, "Armsy");
            Object.assign(c, { type: "Shaman", spec: "" });
            report.roster[0].type = "Shaman";
            c.used.elixir = elixirs;
            return render({ report, filter: (r) => r.name === "Armsy" }).match(/class="band (\w+)"/)[1];
        };
        expect(bandOf([JUJU_POWER])).toBe("physical");
        expect(bandOf([MONGOOSE])).toBe("caster");
    });

    test("a picked fight drops the potions and the counts", () => {
        const html = render({ picked: 2, report: tankWith([aura("17538", "Elixir of the Mongoose", [2])]) });
        expect(html).not.toContain("Tränke");
        expect(html).not.toContain("Kämpfen");
        expect(iconsOf(rowOf(html, "Armsy")[ELIXIRS])[0]).toMatchObject({ cls: "ok", item: 13452, sub: "" });
        expect(iconsOf(rowOf(html, "Armsy")[FOOD])[0]).toMatchObject({ cls: "miss bad", tip: "Essen fehlt" });
    });

    test("nobody left after the filter", () => {
        expect(render({ filter: () => false })).toContain("Niemand passt zur Auswahl.");
    });
});

describe("forever/prepGrid: flask, food, weapon", () => {
    test("worn: checked, with name and fights in the tooltip", () => {
        const [flask] = iconsOf(rowOf(render(), "Armsy")[FLASK]);
        expect(flask).toMatchObject({ cls: "ok", item: 274275, sub: "In allen 3 Kämpfen" });
        expect(flask.tip).toMatch(/^Fläschchen/);
        expect(iconsOf(rowOf(render(), "Armsy")[WEAPON])[0].cls).toBe("ok");
    });

    test("a substitute or one worn too rarely is orange", () => {
        expect(iconsOf(rowOf(render(), "Armsy")[FOOD])[0]).toMatchObject({ cls: "sub", sub: "In 1 von 3 Kämpfen · Ersatz, besser: Machtfischsteak" });
        const report = foreverReport();
        consOf(report, "Armsy").used.flask[0].fights = [1];
        expect(iconsOf(rowOf(render({ report }), "Armsy")[FLASK])[0]).toMatchObject({ cls: "sub", sub: "In 1 von 3 Kämpfen" });
    });

    test("two foods are one icon, the second is named", () => {
        const report = foreverReport();
        consOf(report, "Holyone").used.food.push(aura("1248422", "Steaming Stag Steak", [1]));
        const food = iconsOf(rowOf(render({ report }), "Holyone")[FOOD]);
        expect(food).toHaveLength(1);
        expect(food[0].sub).toBe("In allen 3 Kämpfen · Auch: Dampfendes Hirschsteak");
    });

    test("missing: the recommended one in grey with a cross; without a guide the plain icon", () => {
        const report = foreverReport();
        consOf(report, "Armsy").used.flask = [];
        const armsy = iconsOf(rowOf(render({ report }), "Armsy")[FLASK])[0];
        expect(armsy).toMatchObject({ cls: "miss bad", item: 274275, tip: "Fläschchen fehlt" });
        expect(armsy.sub).toMatch(/^In keinem von 3 Kämpfen · Empfohlen: Fläschchen /);
        expect(iconsOf(rowOf(render(), "Oldlog")[WEAPON])[0]).toMatchObject({ cls: "miss bad", item: 0, tip: "Waffe ohne Öl, Stein oder Gift" });
    });

    test("no aura data stays neutral, an old report judges its percentages", () => {
        const html = render();
        for (const i of [FLASK, FOOD, ELIXIRS]) expect(rowOf(html, "Lurker")[i]).toContain("data-tip=\"Keine Daten\"");
        const old = rowOf(html, "Oldlog");
        expect(iconsOf(old[FLASK])[0]).toMatchObject({ cls: "sub", tip: "Fläschchen: 50 % der Kämpfe" });
        expect(iconsOf(old[FOOD])[0].cls).toBe("ok");
        expect(iconsOf(old[ELIXIRS])[0]).toMatchObject({ cls: "miss", tip: "Elixiere: 0 % der Kämpfe" });
        expect(old[ELIXIRS]).toContain("Vor dem Update ausgewertet");
    });
});

describe("forever/prepGrid: elixirs", () => {
    test("every elixir stat of the table has its place in the row", () => {
        const stats = Object.values(consTable.auras).filter((a) => a.kind === "elixir").map((a) => a.stat);
        expect(stats.filter((s) => !STAT_ORDER.includes(s))).toEqual([]);
    });

    test("one icon per stat of the guide in a fixed order, what was not used is grey without a cross", () => {
        const list = iconsOf(rowOf(render({ report: tankWith([JUJU_POWER, MONGOOSE]) }), "Armsy")[ELIXIRS]);
        const stats = new Set(recommended("Warrior-Protection", "elixirs").map((g) => g.stat));
        expect(list).toHaveLength(stats.size);
        expect(list.slice(0, 2)).toMatchObject([{ cls: "ok", item: 13452 }, { cls: "ok", item: 12451 }]);
        for (const i of list.slice(2)) {
            expect(i).toMatchObject({ cls: "miss", tip: "Elixier fehlt" });
            expect(i.sub).toMatch(/^Empfohlen: \S/);
            expect(i.item).toBeGreaterThan(0);
        }
    });

    test("two of one stat are one icon that counts both; a weaker or a rare one is orange", () => {
        const both = [aura("17538", "Elixir of the Mongoose", [1, 2]), aura("11334", "Elixir of Greater Agility", [3])];
        const [agility] = iconsOf(rowOf(render({ report: tankWith(both) }), "Armsy")[ELIXIRS]);
        expect(agility).toMatchObject({ cls: "ok", item: 13452 });
        expect(agility.sub).toMatch(/^In allen 3 Kämpfen · Auch: \S/);
        const [rare] = iconsOf(rowOf(render({ report: tankWith([aura("17538", "Elixir of the Mongoose", [1])]) }), "Armsy")[ELIXIRS]);
        expect(rare).toMatchObject({ cls: "sub", sub: "In 1 von 3 Kämpfen" });
        const [weak] = iconsOf(rowOf(render({ report: tankWith([aura("11328", "Elixir of Agility", [1, 2, 3])]) }), "Armsy")[ELIXIRS]);
        expect(weak.cls).toBe("sub");
        expect(weak.sub).toMatch(/Besser: \S/);
    });

    test("an elixir the guide does not ask for has no mark and says so", () => {
        const report = tankWith([aura("17539", "Greater Arcane Elixir", [1, 2, 3])]);
        const arcane = iconsOf(rowOf(render({ report }), "Armsy")[ELIXIRS]).find((i) => i.item === 13454);
        expect(arcane).toMatchObject({ cls: "", sub: "In allen 3 Kämpfen · Für die Spezialisierung nicht empfohlen" });
    });

    test("a spec without elixirs in the guide: what was used is fine, nothing used is one grey icon", () => {
        expect(iconsOf(rowOf(render(), "Armsy")[ELIXIRS])).toMatchObject([{ cls: "miss", tip: "Kein Elixier", sub: "In keinem von 3 Kämpfen" }]);
        const report = foreverReport();
        consOf(report, "Armsy").used.elixir = [MONGOOSE, aura("999999", "New Elixir", [1, 2, 3])];
        const list = iconsOf(rowOf(render({ report }), "Armsy")[ELIXIRS]);
        expect(list.map((i) => [i.cls, i.item, i.spell])).toEqual([["ok", 13452, 0], ["ok", 0, 999999]]);
    });
});

describe("forever/prepGrid: potions", () => {
    test("the potions by group with their number in the corner", () => {
        const report = foreverReport();
        report.potions.types = [
            { key: "mana", group: "mana", label: "Erheblicher Manatrank", icon: "inv_potion_76", itemId: 13444 },
            { key: "rune", group: "mana", label: "Dunkle Rune", icon: "inv_potion_76", itemId: 12662 },
            { key: "rage", group: "combat", label: "Mächtiger Wuttrank", icon: "inv_potion_125", itemId: 13442 },
        ];
        report.potions.players = [{ name: "Armsy", total: 6, byType: { mana: 3, rune: 1, rage: 2 } }];
        const cell = rowOf(render({ report }), "Armsy")[POTIONS];
        expect(iconsOf(cell).map((i) => [i.item, i.count, i.sub])).toEqual([[13442, "2", "2-mal getrunken"], [13444, "3", "3-mal getrunken"], [12662, "", "1-mal getrunken"]]);
        // the rune has its own item icon instead of the group's
        expect(cell).toContain("inv_misc_rune_04");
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

    test("only the gaps, in the window's order: orange weak, red missing whatever its severity", () => {
        const report = foreverReport();
        report.players[0].issues[0].severity = "medium";
        expect(iconsOf(rowOf(render({ report }), "Armsy")[ENCHANTS])).toMatchObject([
            { cls: "gi q3 gap-mid", item: 30115, tip: "Kopf: schwache Verzauberung" },
            { cls: "gi q4 gap-bad", item: 30120, tip: "Brust: Verzauberung fehlt" },
        ]);
    });

    test("the tooltip is the enchant to take with our short text", () => {
        const [head, chest] = iconsOf(rowOf(render({ report: withBetter() }), "Armsy")[ENCHANTS]);
        expect(chest).toMatchObject({ cls: "gap-bad", item: 0, tip: "Brust: Verzauberung fehlt" });
        expect(chest.spell).toBeGreaterThan(0);
        expect(chest.sub).toMatch(/^Brustplatte · Empfohlen: \S/);
        // red what is wrong, the item in its quality, green the enchant
        expect(chest.tones).toBe("bad q4 ench");
        expect(head.cls).toBe("gap-mid");
        expect(head.item + head.spell).toBeGreaterThan(0);
        expect(head.sub).toMatch(/^Helm · Jetzt: .+ · Besser: \S/);
        expect(head.tones).toBe("mid q3 m ench");
    });

    test("an empty slot is a gap without an item", () => {
        const report = foreverReport();
        report.players[0].issues = [{ kind: "noItem", slot: 7, severity: "high", label: "kein Gegenstand" }];
        expect(iconsOf(rowOf(render({ report }), "Armsy")[ENCHANTS])).toMatchObject([{ cls: "miss bad", tip: "Platz 8: kein Gegenstand" }]);
    });

    test("no gap is one checked icon; no gear and nothing judged stay neutral", () => {
        const report = foreverReport();
        report.players = [];
        report.roster[1].armory = [{ slot: 0, slotName: "Kopf", itemId: 1, itemName: "Hut", enchant: { status: "na" } }];
        const html = render({ report });
        expect(iconsOf(rowOf(html, "Armsy")[ENCHANTS])).toMatchObject([{ cls: "ok", tip: "Alle Verzauberungen passen" }]);
        expect(iconsOf(rowOf(html, "Holyone")[ENCHANTS])).toEqual([]);
        expect(rowOf(html, "Lurker")[ENCHANTS]).toContain("Keine Ausrüstung im Log");
    });
});
