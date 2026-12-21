// the real stacking module, with bandsFromEvents watched to see which report end caps the bands
jest.mock("../../../../src/utils/logcheck/consumables/stackingConsumables", () => {
    const actual = jest.requireActual("../../../../src/utils/logcheck/consumables/stackingConsumables");
    return { ...actual, bandsFromEvents: jest.fn(actual.bandsFromEvents) };
});
const { analyzeConsumables } = require("../../../../src/utils/logcheck/consumables/consumables");
const { bandsFromEvents } = require("../../../../src/utils/logcheck/consumables/stackingConsumables");
const { makeWcl: wclDouble } = require("../../../factories/wcl");

// GUIDs taken from src/config/generated/claData.json CONSUMABLES.
const FLASK = "28518";
const BATTLE = "28501";
const GUARDIAN = "28509";
const FOOD = "33257";

function band(start, end) {
    return { startTime: start, endTime: end };
}

// Single boss fight spanning the whole report.
const fights = {
    end: 100,
    fights: [
        { id: 1, boss: 1, start_time: 0, end_time: 100 },
        { id: 2, boss: 0, start_time: 100, end_time: 150 }, // trash, ignored
    ],
};

const makeWcl = (buffsById) => wclDouble({ getBuffs: jest.fn(async (report, start, end, opts) => buffsById[opts.sourceid]) });

describe("logcheck/consumables analyzeConsumables", () => {
    test("player with a flask is fully buffed on the boss fight", async () => {
        const wcl = makeWcl({
            10: { auras: [{ guid: FLASK, abilityIcon: "flask.jpg", bands: [band(0, 100)] }] },
        });
        const players = [{ id: 10, name: "Flasky", type: "Mage" }];
        const { players: rows, icons } = await analyzeConsumables(wcl, "rep", fights, players);

        expect(rows[0]).toMatchObject({
            name: "Flasky", type: "Mage",
            flask: 100, elixir: 0, buffed: 100, food: 0, weaponOiled: false,
        });
        expect(icons.flask).toBe("flask.jpg");
        // only the boss fight is queried, trash is filtered out
        expect(wcl.getBuffs).toHaveBeenCalledTimes(1);
    });

    test("battle + guardian elixir counts as buffed but not as flask", async () => {
        const wcl = makeWcl({
            11: { auras: [
                { guid: BATTLE, bands: [band(0, 100)] },
                { guid: GUARDIAN, bands: [band(0, 100)] },
            ] },
        });
        const rows = (await analyzeConsumables(wcl, "rep", fights, [{ id: 11, name: "Elix", type: "Warrior" }])).players;
        expect(rows[0]).toMatchObject({ flask: 0, elixir: 100, buffed: 100 });
    });

    test("only a battle elixir (no guardian) is NOT counted as buffed", async () => {
        const wcl = makeWcl({
            12: { auras: [{ guid: BATTLE, bands: [band(0, 100)] }] },
        });
        const rows = (await analyzeConsumables(wcl, "rep", fights, [{ id: 12, name: "Half", type: "Rogue" }])).players;
        expect(rows[0]).toMatchObject({ flask: 0, elixir: 0, buffed: 0 });
    });

    test("food-only player: food covered, everything else missing", async () => {
        const wcl = makeWcl({
            13: { auras: [{ guid: FOOD, bands: [band(0, 100)] }] },
        });
        const rows = (await analyzeConsumables(wcl, "rep", fights, [{ id: 13, name: "Hungry", type: "Priest" }])).players;
        expect(rows[0]).toMatchObject({ flask: 0, elixir: 0, buffed: 0, food: 100 });
    });

    test("player with no buffs data (API failure) reports all zeros", async () => {
        const wcl = wclDouble({ getBuffs: jest.fn(async () => { throw new Error("boom"); }) });
        const rows = (await analyzeConsumables(wcl, "rep", fights, [{ id: 14, name: "Nada", type: "Druid" }])).players;
        expect(rows[0]).toMatchObject({ flask: 0, elixir: 0, buffed: 0, food: 0 });
    });

    test("weapon with a temporary enchant is flagged as oiled", async () => {
        const wcl = makeWcl({ 15: { auras: [] } });
        const players = [{
            id: 15, name: "Oiled", type: "Shaman",
            gear: [{ slot: 15, temporaryEnchant: "3789" }],
        }];
        const rows = (await analyzeConsumables(wcl, "rep", fights, players)).players;
        expect(rows[0].weaponOiled).toBe(true);
    });

    test("weapon temporaryEnchant of '0' is not oiled", async () => {
        const wcl = makeWcl({ 16: { auras: [] } });
        const players = [{ id: 16, name: "Dry", type: "Shaman", gear: [{ slot: 15, temporaryEnchant: "0" }] }];
        const rows = (await analyzeConsumables(wcl, "rep", fights, players)).players;
        expect(rows[0].weaponOiled).toBe(false);
    });

    test("partial coverage: flask only on one of two boss fights = 50%", async () => {
        const twoFights = {
            end: 200,
            fights: [
                { id: 1, boss: 1, start_time: 0, end_time: 100 },
                { id: 2, boss: 1, start_time: 100, end_time: 200 },
            ],
        };
        const wcl = makeWcl({
            20: { auras: [
                // present on both fights (some tracked aura), flask only on the first
                { guid: FOOD, bands: [band(0, 200)] },
                { guid: FLASK, bands: [band(0, 99)] },
            ] },
        });
        const rows = (await analyzeConsumables(wcl, "rep", twoFights, [{ id: 20, name: "Semi", type: "Mage" }])).players;
        expect(rows[0].flask).toBe(50);
        expect(rows[0].food).toBe(100);
    });

    test("empty player list returns empty results", async () => {
        const wcl = makeWcl({});
        const out = await analyzeConsumables(wcl, "rep", fights, []);
        expect(out.players).toEqual([]);
    });
});

describe("logcheck/consumables with a version whose elixirs stack", () => {
    const { logcheckRules } = require("../../../../src/utils/logcheck/rules");

    it("uses the version's own tables and marks the result", async () => {
        const wcl = makeWcl({ 1: { auras: [{ guid: 11405, bands: [band(0, 50)] }, { guid: Number(FLASK), bands: [band(0, 100)] }] } });
        const entry = { id: 1, name: "Brokk", type: "Warrior", icon: "Warrior-Fury", gear: [] };
        const result = await analyzeConsumables(wcl, "rep", fights, [entry], logcheckRules("forever"));
        expect(result.stacking).toBe(true);
        // TBC's flask is none of Forever's; the one elixir counts as buffed
        expect(result.players[0]).toMatchObject({ name: "Brokk", flask: 0, elixir: 100, buffed: 100, food: 0 });
    });

    // Flask of Natural Precision is missing from combatantinfo, so WCL's buffs table has no band for it
    const precision = (type, timestamp, targetID = 1) => ({ timestamp, type, sourceID: targetID, targetID, ability: { name: "Flask of Natural Precision", guid: 1293742, abilityIcon: "inv_potionc_3.jpg" } });

    it("rebuilds the natural flasks from their buff events over the whole report", async () => {
        // the raider's other buffs say which fights it was in; the rebuilt flask counts only there
        const wcl = makeWcl({ 1: { auras: [{ guid: 1243, bands: [band(0, 100)] }] } });
        wcl.getAllEvents = jest.fn(async () => [precision("refreshbuff", 10), precision("applybuff", 5, 2)]);
        const entry = { id: 1, name: "Brokk", type: "Warrior", icon: "Warrior-Fury", gear: [] };
        const result = await analyzeConsumables(wcl, "rep", fights, [entry], logcheckRules("forever"));
        expect(result.players[0]).toMatchObject({ name: "Brokk", flask: 100 });
        expect(result.players[0].used.flask).toEqual([expect.objectContaining({ id: 1293742, name: "Flask of Natural Precision" })]);
        // one query for the timed flasks of the whole report, not one per raider or fight
        expect(wcl.getAllEvents).toHaveBeenCalledTimes(1);
        const [report, view, start, end, opts] = wcl.getAllEvents.mock.calls[0];
        expect([report, view, start, end]).toEqual(["rep", "buffs", 0, 100]);
        expect(opts.filter).toBe("ability.id IN (1293740,1293741,1293742,1293743)");
    });

    it("caps the rebuilt bands at the last fight's end, not at v1's epoch report end", async () => {
        // v1's fights.end is epoch ms, the events and end_times are relative to the report start
        const epoch = { end: 1734800000000, fights: fights.fights };
        const wcl = makeWcl({ 1: { auras: [{ guid: 1243, bands: [band(0, 100)] }] } });
        wcl.getAllEvents = jest.fn(async () => [precision("applybuff", 10)]);
        bandsFromEvents.mockClear();
        await analyzeConsumables(wcl, "rep", epoch, [{ id: 1, name: "Brokk", type: "Warrior", icon: "Warrior-Fury", gear: [] }], logcheckRules("forever"));
        expect(wcl.getAllEvents.mock.calls[0][3]).toBe(1734800000000);
        expect(bandsFromEvents).toHaveBeenCalledTimes(1);
        expect(bandsFromEvents.mock.calls[0][2]).toBe(150);
        expect(bandsFromEvents.mock.results[0].value.get(1).get("1293742").bands).toEqual([{ startTime: 10, endTime: 150 }]);
    });

    it("judges by WCL's table alone when the buff events fail, and says so in the log", async () => {
        const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
        const wcl = makeWcl({ 1: { auras: [] } });
        wcl.getAllEvents = jest.fn(async () => { throw new Error("WCL down"); });
        const entry = { id: 1, name: "Brokk", type: "Warrior", icon: "Warrior-Fury", gear: [] };
        const result = await analyzeConsumables(wcl, "rep", fights, [entry], logcheckRules("forever"));
        expect(result.players[0]).toMatchObject({ name: "Brokk", flask: 0 });
        expect(warn).toHaveBeenCalledWith("[warn] [logcheck/consumables]", "flask events of rep failed: WCL down");
        warn.mockRestore();
    });

    it("warns when the buff events were cut short but still uses them", async () => {
        const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
        const wcl = makeWcl({ 1: { auras: [{ guid: 1243, bands: [band(0, 100)] }] } });
        wcl.getAllEvents = jest.fn(async () => Object.assign([precision("applybuff", 10)], { truncated: true }));
        const entry = { id: 1, name: "Brokk", type: "Warrior", icon: "Warrior-Fury", gear: [] };
        const result = await analyzeConsumables(wcl, "rep", fights, [entry], logcheckRules("forever"));
        expect(result.players[0]).toMatchObject({ flask: 100 });
        expect(warn).toHaveBeenCalledWith("[warn] [logcheck/consumables]", expect.stringContaining("flask events of rep cut short after 1 events"));
        warn.mockRestore();
    });

    it("never asks for buff events on TBC", async () => {
        const wcl = makeWcl({ 10: { auras: [{ guid: FLASK, bands: [band(0, 100)] }] } });
        wcl.getAllEvents = jest.fn(async () => [precision("applybuff", 0, 10)]);
        await analyzeConsumables(wcl, "rep", fights, [{ id: 10, name: "Flasky", type: "Mage" }]);
        expect(wcl.getAllEvents).not.toHaveBeenCalled();
    });
});
