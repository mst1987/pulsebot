// Consumables where elixirs stack (Forever): src/utils/logcheck/consumables/stackingConsumables.js.
const { stackingPlayer, weaponState } = require("../../../../src/utils/logcheck/consumables/stackingConsumables");
const { consumableTable } = require("../../../../src/config/data/consumables");

const table = consumableTable("forever");
const FIGHTS = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }];
// bands are simply the ids of the fights the aura was up in
const fightsOf = (bands, fights) => new Set(fights.map((f) => f.id).filter((id) => bands.includes(id)));
const aura = (guid, bands, over = {}) => ({ guid, bands, ...over });
const warrior = (over = {}) => ({ name: "Brokk", type: "Warrior", icon: "Warrior-Fury", gear: [], ...over });
const row = (player, auras, icons = {}) => stackingPlayer(table, player, auras, FIGHTS, fightsOf, icons);

describe("stackingPlayer", () => {
    it("counts a flask or a single elixir as buffed", () => {
        const r = row(warrior(), [aura(1293742, [1, 2]), aura(11405, [3]), aura(99, [1, 2, 3, 4])]);
        expect(r).toMatchObject({ name: "Brokk", type: "Warrior", flask: 50, elixir: 25, buffed: 75, food: 0 });
    });

    it("counts two elixirs of one stat once per fight, of different stats both", () => {
        // strength twice, agility once, in every fight
        const r = row(warrior(), [aura(11405, [1, 2, 3, 4]), aura(10667, [1, 2, 3, 4]), aura(17538, [1, 2, 3, 4])]);
        expect(r.elixirAvg).toBe(2);
        expect(r.buffed).toBe(100);
    });

    it("takes a food it does not know by its name, and judges nothing about it", () => {
        for (const name of ["Well Fed", "Satt"]) {
            const r = row(warrior(), [aura(123456, [1, 2, 3, 4], { name })]);
            expect(r).toMatchObject({ food: 100, wrong: [] });
        }
    });

    it("measures against the fights the raider was in", () => {
        // in two of four fights, both with a flask
        expect(row(warrior(), [aura(99, [1, 2]), aura(17626, [1, 2])]).flask).toBe(100);
        expect(row(warrior(), [])).toMatchObject({ flask: 0, elixir: 0, buffed: 0, food: 0, elixirAvg: 0 });
    });

    it("names a flask and a food the spec's guides do not, with the better one", () => {
        const mage = { name: "Ayla", type: "Mage", icon: "Mage-Fire", gear: [] };
        expect(row(mage, [aura(17626, [1]), aura(1249519, [1])]).wrong).toEqual([
            { kind: "flask", name: "Fläschchen der Titanen", better: "Fläschchen mit oberster Macht" },
            { kind: "food", name: "Machtfischsteak", better: "Gebackener Lachs" },
        ]);
        // named second by the guides: fine
        expect(row(warrior(), [aura(17626, [1]), aura(25661, [1])]).wrong).toEqual([]);
    });

    it("names one only if it was up in at least half of the raider's boss fights", () => {
        const mage = { name: "Ayla", type: "Mage", icon: "Mage-Fire", gear: [] };
        const kinds = (...auras) => row(mage, [aura(99, [1, 2, 3, 4]), ...auras]).wrong.map((w) => w.kind);
        expect(kinds(aura(17626, [1]), aura(1249519, [4]))).toEqual([]);
        expect(kinds(aura(17626, [1, 2]), aura(1249519, [4]))).toEqual(["flask"]);
        // the same aura listed twice counts each fight once
        expect(kinds(aura(17626, [1]), aura(17626, [1]))).toEqual([]);
        expect(kinds(aura(17626, [1]), aura(17626, [2]))).toEqual(["flask"]);
    });

    it("never calls the resistance flask wrong, nor anything of a spec without a rule", () => {
        const all = [aura(17629, [1]), aura(17628, [1])];
        expect(row({ name: "A", type: "Mage", icon: "Mage-Fire" }, all).wrong).toEqual([]);
        for (const icon of ["Rogue-Combat", "Priest-Discipline", "Mage", undefined]) {
            expect(row({ name: "A", type: "Mage", icon }, [aura(17626, [1]), aura(1249519, [1])]).wrong).toEqual([]);
        }
    });

    it("collects one icon per column", () => {
        const icons = {};
        row(warrior(), [aura(17626, [1], { abilityIcon: "f.jpg" }), aura(17628, [1], { abilityIcon: "f2.jpg" }), aura(11405, [1], { abilityIcon: "e.jpg" }), aura(5, [1], { name: "Satt", abilityIcon: "w.jpg" })], icons);
        expect(icons).toEqual({ flask: "f.jpg", battle: "e.jpg", food: "w.jpg" });
    });

    it("lists what was worn, fight by fight, for the report page's icons", () => {
        const r = row(warrior({ gear: [{ slot: 15, id: 19019, temporaryEnchant: 2506 }] }), [
            aura(17626, [1, 2], { name: "Flask of the Titans", abilityIcon: "f.jpg" }),
            aura(11405, [1], { name: "Elixir of Giants", abilityIcon: "e.jpg" }),
            aura(10667, [1, 2, 3], { name: "Rage of Ages" }),
            aura(5, [2], { name: "Satt", abilityIcon: "w.jpg" }),
            aura(99, [4]),
        ]);
        expect(r.spec).toBe("Warrior-Fury");
        expect(r.fights).toEqual([1, 2, 3, 4]);
        expect(r.used.flask).toEqual([{ id: 17626, name: "Flask of the Titans", icon: "f.jpg", fights: [1, 2] }]);
        expect(r.used.elixir.map((e) => [e.id, e.fights])).toEqual([[10667, [1, 2, 3]], [11405, [1]]]);
        expect(r.used.food).toEqual([{ id: 5, name: "Satt", icon: "w.jpg", fights: [2] }]);
        expect(r.weaponEnchant).toBe(2506);
    });

    it("lists nothing and no enchant for a raider without consumables", () => {
        expect(row(warrior(), [])).toMatchObject({ fights: [], used: { flask: [], elixir: [], food: [] }, weaponEnchant: null });
    });
});

describe("weaponState", () => {
    const weapon = (over = {}) => [{ slot: 15, id: 19019, ...over }];

    it("says whether the main hand carries oil, stone or poison", () => {
        expect(weaponState({ type: "Rogue", gear: weapon({ temporaryEnchant: 2506 }) })).toBe(true);
        expect(weaponState({ type: "Rogue", gear: weapon() })).toBe(false);
        expect(weaponState({ type: "Rogue", gear: weapon({ temporaryEnchant: "0" }) })).toBe(false);
    });

    it("says nothing without a weapon, or of a hunter's bare one", () => {
        expect(weaponState({ type: "Rogue" })).toBeNull();
        expect(weaponState({ type: "Rogue", gear: [{ slot: 15, id: 0 }] })).toBeNull();
        expect(weaponState({ type: "Hunter", gear: weapon() })).toBeNull();
        expect(weaponState({ type: "Hunter", gear: weapon({ temporaryEnchant: 2506 }) })).toBe(true);
    });

    it("reads the temporary enchant as the number a real log gives", () => {
        const report = require("../../../fixtures/wcl/forever-consumables.json");
        const oiled = report.players.filter((p) => (p.gear.find((g) => g.slot === 15) || {}).temporaryEnchant);
        expect(oiled.length).toBeGreaterThan(0);
        for (const p of oiled) expect(weaponState(p)).toBe(true);
    });
});

describe("stackingPlayer against a real Forever report (test/fixtures/wcl/forever-consumables.json)", () => {
    const report = require("../../../fixtures/wcl/forever-consumables.json");
    const real = (guid) => report.auras.find((a) => a.guid === guid);
    const rogue = (icon = "Rogue-Combat") => ({ name: "A", type: "Rogue", icon, gear: [] });

    it("knows every flask, elixir and food the raid wore, and counts the plain Well Fed as food", () => {
        const counted = report.auras.filter((a) => table.auras[String(a.guid)] || /^well fed$/i.test(a.name));
        expect(counted.length).toBeGreaterThan(20);
        for (const a of counted) {
            const r = row(warrior(), [aura(a.guid, [1, 2, 3, 4], a)]);
            expect([a.name, r.flask + r.elixir + r.food]).toEqual([a.name, 100]);
        }
    });

    it("counts no buff that only looks like one: XP food, Noggenfogger", () => {
        for (const guid of [1243969, 16591]) {
            expect(real(guid)).toBeDefined();
            expect(row(warrior(), [aura(guid, [1, 2, 3, 4], real(guid))])).toMatchObject({ flask: 0, elixir: 0, food: 0, buffed: 0 });
        }
    });

    it("lets a rogue wear the Flask of the Titans, as real rogues do, and names a caster flask", () => {
        expect(row(rogue(), [aura(17626, [1, 2, 3, 4], real(17626))]).wrong).toEqual([]);
        for (const id of [1293740, 1293741, 1293742, 1293743]) expect(row(rogue("Rogue-Assassination"), [aura(id, [1, 2])]).wrong).toEqual([]);
        expect(row(rogue("Rogue-Subtlety"), [aura(17627, [1, 2, 3, 4])]).wrong).toEqual([
            { kind: "flask", name: "Fläschchen mit destillierter Weisheit", better: "Fläschchen der natürlichen Genauigkeit" },
        ]);
        // a log names only the class at times: nothing judged
        expect(row(rogue("Rogue"), [aura(17627, [1, 2, 3, 4])]).wrong).toEqual([]);
    });

    it("tells the stats of the elixirs seen in real logs apart", () => {
        // Elixir of Fortitude (health), Lesser Mageblood (mp5), Cleric's Elixir (healing), Elixir of Dodging
        expect(row(warrior(), [1250928, 1250944, 1250925, 27653].map((id) => aura(id, [1, 2, 3, 4]))).elixirAvg).toBe(4);
        // Rage of Ages and the Elixir of Strength both raise strength: once
        expect(row(warrior(), [aura(10670, [1, 2, 3, 4]), aura(1250984, [1, 2, 3, 4])]).elixirAvg).toBe(1);
    });
});

describe("flask bands from buff events (Flask of Natural Precision)", () => {
    const { timedAuraIds, bandsFromEvents, withInferredBands } = require("../../../../src/utils/logcheck/consumables/stackingConsumables");
    const HOURS2 = 7200000;
    const ev = (timestamp, type, targetID = 6, guid = 1293742) => ({ timestamp, type, targetID, ability: { guid, name: "Flask of Natural Precision", abilityIcon: "inv_potionc_3.jpg" } });
    const bandsOf = (events, end = 99999999, id = 6, guid = "1293742") => (bandsFromEvents(table, events, end).get(id) || new Map()).get(guid);

    it("times only the four natural flasks, two hours each", () => {
        expect(timedAuraIds(table).sort()).toEqual([1293740, 1293741, 1293742, 1293743]);
        for (const id of timedAuraIds(table)) expect(table.auras[id].lastsMs).toBe(HOURS2);
        expect(timedAuraIds(null)).toEqual([]);
    });

    it("holds a drunk flask two hours, a refresh extends it, a removal ends it", () => {
        expect(bandsOf([ev(1000, "applybuff")]).bands).toEqual([{ startTime: 1000, endTime: 1000 + HOURS2 }]);
        expect(bandsOf([ev(1000, "applybuff"), ev(5000, "refreshbuff")]).bands).toEqual([{ startTime: 1000, endTime: 5000 + HOURS2 }]);
        expect(bandsOf([ev(1000, "applybuff"), ev(9000, "removebuff")]).bands).toEqual([{ startTime: 1000, endTime: 9000 }]);
        // capped at the report's end
        expect(bandsOf([ev(1000, "applybuff")], 50000).bands).toEqual([{ startTime: 1000, endTime: 50000 }]);
    });

    it("reads a removal without an apply as a flask that ran out, a late apply as a new one", () => {
        expect(bandsOf([ev(HOURS2 + 500, "removebuff")]).bands).toEqual([{ startTime: 500, endTime: HOURS2 + 500 }]);
        expect(bandsOf([ev(300, "removebuff")]).bands).toEqual([{ startTime: 0, endTime: 300 }]);
        const later = HOURS2 + 10000;
        expect(bandsOf([ev(0, "applybuff"), ev(later, "applybuff")]).bands).toEqual([{ startTime: 0, endTime: HOURS2 }, { startTime: later, endTime: later + HOURS2 }]);
    });

    it("counts a first refresh back two hours (drunk before the log), an apply or a later refresh not", () => {
        const t = HOURS2 + 5000;
        expect(bandsOf([ev(t, "refreshbuff")]).bands).toEqual([{ startTime: 5000, endTime: t + HOURS2 }]);
        expect(bandsOf([ev(3000, "refreshbuff")]).bands).toEqual([{ startTime: 0, endTime: 3000 + HOURS2 }]);
        expect(bandsOf([ev(t, "applybuff")]).bands).toEqual([{ startTime: t, endTime: t + HOURS2 }]);
        // the flask ran out after an earlier event, so the next refresh is a new flask from t on
        const late = 3 * HOURS2;
        expect(bandsOf([ev(1000, "removebuff"), ev(late, "refreshbuff")]).bands).toEqual([{ startTime: 0, endTime: 1000 }, { startTime: late, endTime: late + HOURS2 }]);
        // first per raider and flask: another raider's or another flask's events do not count
        expect(bandsOf([ev(1000, "applybuff", 7), ev(1000, "applybuff", 6, 1293741), ev(t, "refreshbuff")]).bands).toEqual([{ startTime: 5000, endTime: t + HOURS2 }]);
    });

    it("ignores auras without a duration and keeps raiders and flasks apart", () => {
        const map = bandsFromEvents(table, [ev(0, "applybuff", 6, 17626), ev(0, "applybuff", 7), ev(10, "applybuff", 6, 1293741), {}], 99999999);
        expect([...map.keys()]).toEqual([7, 6]);
        expect([...map.get(6).keys()]).toEqual(["1293741"]);
    });

    it("adds rebuilt bands beside WCL's own and counts them only in the raider's fights", () => {
        // the rebuilt flask band spans every fight (bands here are fight ids), the raider was only in fights 1 and 2
        const inferred = new Map([["1293742", { guid: 1293742, name: "Flask of Natural Precision", abilityIcon: "f.jpg", bands: [1, 2, 3, 4] }]]);
        const auras = withInferredBands([aura(99, [1, 2])], inferred);
        expect(auras).toHaveLength(2);
        expect(withInferredBands(auras, undefined)).toBe(auras);
        const r = stackingPlayer(table, warrior(), auras, FIGHTS, fightsOf, {});
        expect(r).toMatchObject({ flask: 100, fights: [1, 2], wrong: [] });
        expect(r.used.flask.map((u) => [u.id, u.fights])).toEqual([[1293742, [1, 2]]]);
        // an aura WCL does list keeps its bands and gets the rebuilt ones beside them
        const both = withInferredBands([aura(1293742, [1])], inferred);
        expect(both).toEqual([{ guid: 1293742, bands: [1], extraBands: [1, 2, 3, 4] }]);
    });
});

describe("flask bands against real buff events (test/fixtures/wcl/forever-flask-events.json)", () => {
    const { bandsFromEvents, withInferredBands } = require("../../../../src/utils/logcheck/consumables/stackingConsumables");
    const { reports } = require("../../../fixtures/wcl/forever-flask-events.json");
    const overlap = (bands, fights) => new Set(fights.filter((f) => bands.some((b) => b.startTime <= f.end_time && b.endTime >= f.start_time)).map((f) => f.id));
    // the raider was in every boss fight (all other buffs span the report), the flask is not in the table
    const flaskFights = (code, playerId) => {
        const r = reports[code];
        const fights = r.boss.map(([s, e], i) => ({ id: i + 1, start_time: s, end_time: e }));
        const auras = withInferredBands([{ guid: 1243, name: "Power Word: Fortitude", bands: [{ startTime: 0, endTime: r.end }] }], bandsFromEvents(table, r.events, r.end).get(playerId));
        const row = stackingPlayer(table, warrior(), auras, fights, overlap, {});
        return { row, before: stackingPlayer(table, warrior(), auras.slice(0, 1), fights, overlap, {}) };
    };

    it("finds the flask after a lone refresh (a warrior's refresh with its cast, no apply)", () => {
        const { row, before } = flaskFights("nLdHNr3CDqzvp8Vf", 6);
        expect(before.flask).toBe(0);
        // a first refresh at 7083550 ran before it, so the band spans 0 to 7083550 + 2 h: boss fights 1 to 18 of 20
        expect(row.used.flask).toEqual([expect.objectContaining({ id: 1293742, name: "Flask of Natural Precision", fights: [...Array(18).keys()].map((i) => i + 1) })]);
        expect(row.flask).toBe(90);
    });

    it("finds the flask before a lone removal as the two hours it ran", () => {
        const shunar = flaskFights("2R7TP4baWF6pxMqC", 20).row;
        // removed at 7392889, two hours back reach the first of 15 boss fights
        expect(shunar.used.flask[0].fights).toEqual([...Array(15).keys()].map((i) => i + 1));
        expect(shunar.flask).toBe(100);
        const fnRd = flaskFights("4XhWYwfx32a98CpB", 92).row;
        // removed at 25586025 during fight 17: fights 1 to 17 had it, 18 and 19 not
        expect(fnRd.used.flask[0].fights).toEqual([...Array(17).keys()].map((i) => i + 1));
    });
});
