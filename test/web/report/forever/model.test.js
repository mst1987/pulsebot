const model = require("../../../../src/web/report/forever/model");
const { foreverReport } = require("../../../helpers/foreverReport");

const { toneOf, raiders, rolesPresent, fightList, itemOfAura, auraLabel, roleOf, guideFor, gearCell, potionCell } = model;

describe("forever/model — tones", () => {
    test("required: red under 70 %, yellow under 90 %, fine from 90 %", () => {
        expect(toneOf(2, 3, true)).toBe("bad");      // 67 %
        expect(toneOf(7, 10, true)).toBe("mid");     // 70 %
        expect(toneOf(8, 10, true)).toBe("mid");     // 80 %
        expect(toneOf(9, 10, true)).toBe("");        // 90 %
    });

    test("a recommendation turns yellow at most", () => {
        expect(toneOf(0, 3, false)).toBe("mid");
        expect(toneOf(3, 3, false)).toBe("");
    });

    test("no fights means no judgement", () => {
        expect(toneOf(0, 0, true)).toBe("");
    });
});

describe("forever/model — aura to item", () => {
    test("matches the item by the English name of the aura", () => {
        expect(itemOfAura("1293742")).toBe(274275);
        expect(itemOfAura("17626")).toBe(13510);
        expect(itemOfAura("1249519")).toBe(13934);
    });

    test("an unknown aura has no item", () => {
        expect(itemOfAura("999999999", "Nothing at all")).toBeNull();
    });

    test("labels in German, else the logged name", () => {
        expect(auraLabel("17626")).toBe("Fläschchen der Titanen");
        expect(auraLabel("999999999", "Odd Buff")).toBe("Odd Buff");
    });
});

describe("forever/model — roles", () => {
    test("from the spec, else from the class, else dps", () => {
        expect(roleOf("Warrior-Arms", "Warrior")).toBe("melee");
        expect(roleOf("Priest-Holy", "Priest")).toBe("healer");
        expect(roleOf(null, "Mage")).toBe("ranged");
        expect(roleOf(null, "Druid")).toBe("dps");
    });

    test("rolesPresent keeps the fixed order and only what is there", () => {
        const roles = rolesPresent(raiders(foreverReport()));
        expect(roles.map((r) => r.key)).toEqual(["healer", "melee", "ranged"]);
    });
});

describe("forever/model — fights", () => {
    test("numbers the tries per boss", () => {
        const f = fightList(foreverReport());
        expect(f.map((x) => [x.boss, x.try])).toEqual([["Rage Winterchill", 1], ["Rage Winterchill", 2], ["Anetheron", 1]]);
    });

    test("a report without timeline has no fights", () => {
        expect(fightList({})).toEqual([]);
    });
});

describe("forever/model — raiders", () => {
    const byName = (list, name) => list.find((r) => r.name === name);

    test("one row per roster raider plus consumables-only raiders", () => {
        const list = raiders(foreverReport());
        expect(list.map((r) => r.name).sort()).toEqual(["Armsy", "Holyone", "Lurker", "Oldlog"]);
        expect(byName(list, "Armsy").idx).toBe(0);
        expect(byName(list, "Oldlog").idx).toBe(-1);
    });

    test("counts each column over the raider's fights", () => {
        const a = byName(raiders(foreverReport()), "Armsy");
        const cell = (k) => a.cells.find((c) => c.key === k);
        expect(cell("flask")).toMatchObject({ have: 3, of: 3, tone: "", required: true });
        expect(cell("food")).toMatchObject({ have: 1, of: 3, tone: "bad", required: true });
        expect(cell("elixir")).toMatchObject({ have: 0, of: 3, tone: "mid", required: false });
        expect(cell("flask").items[0]).toMatchObject({ itemId: 274275, fights: 3 });
        expect(cell("food").items[0].better).toBe("Machtfischsteak");
    });

    test("a picked fight judges that fight alone", () => {
        const a = byName(raiders(foreverReport(), 2), "Armsy");
        const food = a.cells.find((c) => c.key === "food");
        expect(food.of).toBe(1);
        expect(food.have).toBe(0);
        expect(food.tone).toBe("bad");
    });

    test("a roster raider without consumables gets empty cells", () => {
        const l = byName(raiders(foreverReport()), "Lurker");
        expect(l.cells.every((c) => c.none)).toBe(true);
    });

    test("empty aura lists are no data: neutral cells, never 'in none of 0 fights'", () => {
        const report = foreverReport();
        const holy = report.consumables.players.find((p) => p.name === "Holyone");
        holy.fights = [];
        holy.used = { flask: [], food: [], elixir: [] };
        const h = byName(raiders(report), "Holyone");
        expect(h.nodata).toBe(true);
        expect(h.cells.every((c) => c.nodata && c.tone === "" && c.of === 0)).toBe(true);
        expect(byName(raiders(report), "Armsy").nodata).toBe(false);
    });

    test("with a fight picked, a death there or missing data keeps a raider present", () => {
        const report = foreverReport();
        const holy = report.consumables.players.find((p) => p.name === "Holyone");
        holy.fights = [2, 3];
        expect(byName(raiders(report, 1), "Holyone").present).toBe(true);
        expect(byName(raiders(report, 1), "Armsy").present).toBe(true);
        holy.fights = [3];
        expect(byName(raiders(report, 2), "Holyone").present).toBe(false);
        expect(byName(raiders(report, 2), "Lurker").present).toBe(true);
    });

    test("an old log keeps its shares in percent", () => {
        const o = byName(raiders(foreverReport()), "Oldlog");
        const flask = o.cells.find((c) => c.key === "flask");
        expect(flask).toMatchObject({ pct: true, have: 50, tone: "bad" });
        expect(o.weapon.state).toBe("missing");
    });

    test("weapon, potions and gear", () => {
        const list = raiders(foreverReport());
        const a = byName(list, "Armsy");
        expect(a.weapon.state).toBe("ok");
        expect(a.weapon.item.itemName).toBe("Gorehowl");
        expect(a.potions.total).toBe(3);
        expect(a.gear.tone).toBe("bad");
        expect(a.gear.count).toBe(2);
        expect(a.gear.slots).toEqual([4, 0]);
        expect(byName(list, "Holyone").weapon.state).toBe("none");
        // no enchant id stored (an older report): treated, but by what is not said
        expect(a.weapon.treatment).toBeNull();
    });

    test("a weapon enchant the table knows names its stone or oil", () => {
        const withEnchant = (enchant, oiled = true) => {
            const report = foreverReport();
            Object.assign(report.consumables.players.find((p) => p.name === "Armsy"), { weaponEnchant: enchant, weaponOiled: oiled });
            return byName(raiders(report), "Armsy").weapon;
        };
        expect(withEnchant(2506).treatment).toEqual({ itemId: 18262, label: "Elementarwetzstein", icon: "inv_stone_02" });
        expect(withEnchant(2627).treatment).toEqual({ itemId: 20750, label: "Zauberöl", icon: "inv_potion_104" });
        // Windfury (25) or a poison no source ties to an item stays unnamed
        expect(withEnchant(25).treatment).toBeNull();
        expect(withEnchant(2506, false).treatment).toBeNull();
    });
});

describe("forever/model — single cells", () => {
    test("gearCell without issues is fine", () => {
        expect(gearCell([], []).count).toBe(0);
    });

    test("gearCell names an issue without a slot plainly, never 'Platz NaN'", () => {
        const cell = gearCell([{ kind: "badEnchant", label: "kaputt", itemName: "Ring", severity: "high" }], []);
        expect(cell.lines[0]).toBe("Ausrüstung: Ring, kaputt");
        expect(cell.lines[0]).not.toContain("NaN");
        expect(gearCell([{ kind: "noItem", slot: 2, label: "leer" }], []).lines[0]).toBe("Platz 3: leer");
    });

    test("potionCell without potions totals zero", () => {
        expect(potionCell(null, []).total).toBe(0);
    });

    test("guideFor names the best flask and food of a spec", () => {
        expect(Array.isArray(guideFor("Warrior-Arms"))).toBe(true);
        expect(guideFor("Nope-Nothing")).toEqual([]);
    });
});
