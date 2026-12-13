// Golden master of the analyzers WoW Forever runs beyond consumables and potions
// (the timeline, Sunder, boss uptimes and the RPB parts of rules.rpbParts), fed
// with the recorded answers of a real Forever guild report
// (test/fixtures/wcl/forever-real-analyzers.json, anonymized). No network: a
// call the recording does not hold fails the test, so an analyzer that starts
// asking for more shows up here.
//
// A deliberate change to these results regenerates the golden:
//   UPDATE_GOLDEN=1 npx jest test/utils/logcheck/report.foreverReal.test.js
const fs = require("fs");
const path = require("path");
const WarcraftLogs = require("../../../src/classes/warcraftlogs");
const { logcheckRules } = require("../../../src/utils/logcheck/rules");
const { selectPlayers } = require("../../../src/utils/logcheck/common");
const { analyzeSunder } = require("../../../src/utils/logcheck/buffs/sunder");
const { analyzeBossUptimes } = require("../../../src/utils/logcheck/buffs/bossUptimes");
const { analyzeFightTimeline } = require("../../../src/utils/logcheck/fights/fightTimeline");
const { analyzeRpb } = require("../../../src/utils/logcheck/rpb");
const recording = require("../../fixtures/wcl/forever-real-analyzers.json");

const GOLDEN = path.join(__dirname, "..", "..", "fixtures", "reportBuildGolden", "forever-analyzers.json");
const METHODS = ["getFights", "getSummary", "getCasts", "getBuffs", "getDebuffs", "getDamageTaken", "getDamageDone", "getHealing", "getDeaths", "getInterrupts", "getEvents"];

/** A client that answers from the recording only; getAllEvents pages as the real one does. */
function replayClient(asked) {
    const wcl = { getAllEvents: WarcraftLogs.prototype.getAllEvents };
    for (const m of METHODS) {
        wcl[m] = async (...args) => {
            const key = `${m} ${JSON.stringify(args)}`;
            asked.push(key);
            if (!Object.prototype.hasOwnProperty.call(recording.calls, key)) throw new Error(`not recorded: ${key}`);
            return JSON.parse(JSON.stringify(recording.calls[key]));
        };
    }
    return wcl;
}

/** What report.js hands the analyzers, then their results, the way report.js calls them for Forever. */
async function analyze(asked) {
    const wcl = replayClient(asked);
    const id = recording.reportId;
    const rules = logcheckRules("forever");
    const fights = await wcl.getFights(id);
    const table = await wcl.getCasts(id, 0, fights.end || 999999999999);
    const playerEntries = selectPlayers(table, rules);
    const idToPlayer = {};
    for (const p of playerEntries) idToPlayer[p.id] = { name: p.name, type: p.type };
    return {
        sunder: await analyzeSunder(wcl, id, fights, idToPlayer, rules.data.sunderLog || {}),
        bossUptimes: await analyzeBossUptimes(wcl, id, fights),
        timeline: await analyzeFightTimeline(wcl, id, fights, idToPlayer, { versionId: "forever" }),
        rpb: await analyzeRpb(wcl, id, fights, playerEntries, { rules }),
    };
}

function serialize(out) {
    const lines = Object.keys(out).map((k) => `${JSON.stringify(k)}: ${JSON.stringify(out[k])}`);
    return `{\n${lines.join(",\n")}\n}\n`;
}

describe("logcheck — the Forever analyzers on a real, anonymized report", () => {
    let out;
    const asked = [];
    beforeAll(async () => {
        jest.spyOn(console, "error").mockImplementation(() => {});
        out = await analyze(asked);
    });
    afterAll(() => jest.restoreAllMocks());

    it("asks only for what is recorded, and no table of the parts Forever leaves out", () => {
        expect(console.error).not.toHaveBeenCalled();
        const methods = new Set(asked.map((k) => k.split(" ")[0]));
        // roles (getSummary), usage/activity (getCasts per raider, getBuffs) and avoidable damage stay out
        for (const m of ["getSummary", "getBuffs", "getDamageTaken", "getHealing"]) expect(methods.has(m)).toBe(false);
        expect(asked.filter((k) => k.startsWith("getCasts"))).toHaveLength(1);
        // the rule set excludes no encounter for Forever, so no call carries TBC's Kalecgos filter
        expect(asked.some((k) => k.includes("encounterid"))).toBe(false);
    });

    it("finds what the real raid did: bosses, deaths, interrupts, Sunder, debuff uptimes", () => {
        expect(out.timeline.fights.map((f) => f.boss)).toEqual([
            "Chillhowl", "Amethrax", "Elder Tangleclaw", "Elder Tangleclaw", "Khalith the Dreadspinner",
            "Well of Sorrow", "Well of Sorrow", "Well of Sorrow",
        ]);
        expect(out.timeline.fights.every((f) => f.contentId === "forever-barrow")).toBe(true);
        expect(out.bossUptimes.rows).toHaveLength(8);
        expect(out.sunder.map((r) => r.type)).toEqual(["Warrior", "Warrior"]);
        // the Sunder casts are the check: every application belongs to one cast of its
        // player, and a cast the boss dodged or parried applies nothing (a few per cent)
        const castEvents = recording.calls[`getEvents ${JSON.stringify([recording.reportId, "casts", 0, 1797045132800, { filter: "ability.name=\"Sunder Armor\"" }])}`].events;
        const friendlies = recording.calls[`getFights ${JSON.stringify([recording.reportId])}`].friendlies;
        for (const row of out.sunder) {
            const id = friendlies.find((p) => p.name === row.name).id;
            const casts = castEvents.filter((e) => e.type === "cast" && e.sourceID === id).length;
            expect(row.total).toBeLessThanOrEqual(casts);
            expect(row.total).toBeGreaterThanOrEqual(casts * 0.9);
        }
        expect(out.sunder.reduce((n, r) => n + r.total, 0)).toBeLessThanOrEqual(castEvents.length);
        expect(out.rpb.byRole).toBeNull();
        expect(out.rpb.damage.abilities).toBeNull();
        expect(out.rpb.damage.players.length).toBeGreaterThan(0);
        expect(out.rpb.interrupts.players.length).toBeGreaterThan(0);
        expect(out.rpb.validation).toMatchObject({ bossesKilled: 5, bossesTotal: 8, requirementsOnFile: false, valid: null });
    });

    it("carries no player name of the log, only the anonymized ones", () => {
        const names = new Set(JSON.stringify(out).match(/"name":"[^"]*"/g));
        const raiders = [...names].filter((n) => /Spieler \d+/.test(n));
        expect(raiders.length).toBeGreaterThan(0);
        expect(recording.calls[`getFights ${JSON.stringify([recording.reportId])}`].friendlies.every((p) => /^Spieler \d+$/.test(p.name))).toBe(true);
    });

    it("comes out as the golden master", () => {
        const actual = serialize(out);
        if (process.env.UPDATE_GOLDEN) {
            fs.mkdirSync(path.dirname(GOLDEN), { recursive: true });
            fs.writeFileSync(GOLDEN, actual);
        }
        expect(actual).toBe(fs.readFileSync(GOLDEN, "utf8").replace(/\r\n/g, "\n"));
    });
});
