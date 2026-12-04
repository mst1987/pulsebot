// Focused on buildReport()'s in-flight de-dup guard (two submits of the same
// link racing must not build/save the report twice) — the rest of the pipeline
// (analyzers) is mocked out since it's covered by their own unit tests.
const mockGetFights = jest.fn();
const mockGetCasts = jest.fn();
const mockWclCtorArgs = [];
let mockWclCtorError = null;

jest.mock("../../../src/classes/warcraftlogs.js", () => {
    function WarcraftLogsMock(...args) {
        mockWclCtorArgs.push(args);
        if (mockWclCtorError) throw mockWclCtorError;
        this.getFights = mockGetFights;
        this.getCasts = mockGetCasts;
    }
    return WarcraftLogsMock;
});
jest.mock("../../../src/utils/logcheck/gear/gearIssues.js", () => ({
    buildGearIssues: jest.fn(() => []),
    buildArmory: jest.fn(() => ({})),
}));
jest.mock("../../../src/utils/logcheck/consumables/consumables.js", () => ({ analyzeConsumables: jest.fn(async () => null) }));
jest.mock("../../../src/utils/logcheck/consumables/shadowResi.js", () => ({ analyzeShadowResi: jest.fn(() => null) }));
jest.mock("../../../src/utils/logcheck/consumables/drums.js", () => ({ analyzeDrums: jest.fn(async () => null) }));
jest.mock("../../../src/utils/logcheck/consumables/potions.js", () => ({
    ...jest.requireActual("../../../src/utils/logcheck/consumables/potions.js"),
    analyzePotions: jest.fn(async () => null),
    potionsByName: jest.fn(() => ({})),
}));
jest.mock("../../../src/utils/logcheck/buffs/sunder.js", () => ({ analyzeSunder: jest.fn(async () => null) }));
jest.mock("../../../src/utils/logcheck/buffs/bossUptimes.js", () => ({ analyzeBossUptimes: jest.fn(async () => null) }));
jest.mock("../../../src/utils/logcheck/fights/fightTimeline.js", () => ({
    analyzeFightTimeline: jest.fn(async () => ({ fights: [{ id: 1, deaths: [{ at: 1 }] }, { id: 2, deaths: [] }] })),
}));
// The series analyzer writes into the timeline it is handed (the v2 client
// comes from the settings; both are mocked so no credentials are read).
jest.mock("../../../src/utils/logcheck/fights/fightSeries.js", () => ({
    analyzeFightSeries: jest.fn(async (wclV2, reportId, fights, timeline) => {
        for (const f of (timeline && timeline.fights) || []) f.series = { step: 5000, dps: [1], hps: [1], bossHp: [100] };
        return { fights: 2, withSeries: 2, withBossHp: 2, withPlayers: 0 };
    }),
    summarizeFightSeries: jest.fn((timeline) => (timeline ? { players: [{ name: "Alice", type: "Mage", measure: "dps", fights: 2, dipPct: 10, avgDps: 1, avgHps: 0 }] } : null)),
}));
const mockV2Config = { clientId: "", clientSecret: "" };
jest.mock("../../../src/stores/settings/settingsStore.js", () => ({ getConfig: jest.fn(() => ({ warcraftlogsV2: mockV2Config })) }));
jest.mock("../../../src/classes/warcraftlogsV2.js", () => jest.fn().mockImplementation((opts) => ({ opts, isConfigured: () => !!(opts && opts.clientId) })));
jest.mock("../../../src/utils/logcheck/buffs/raidDebuffs.js", () => ({
    analyzeRaidDebuffs: jest.fn(async () => ({ expected: ["sunder", "coe"], rows: [{ key: "sunder", expected: true, missing: 0, avgUptime: 95 }, { key: "coe", expected: true, missing: 1, avgUptime: 60 }] })),
}));
jest.mock("../../../src/utils/logcheck/fights/cooldownTimeline.js", () => ({
    analyzeCooldownTimeline: jest.fn(async () => ({ players: [{ name: "Aldra", possible: 4, missed: 1 }] })),
}));
jest.mock("../../../src/utils/logcheck/buffs/totems.js", () => ({
    analyzeTotems: jest.fn(async () => ({ players: [{ name: "Dorn", wfFights: 2, wfUptimeAvg: 88, twistingFights: 1 }] })),
}));
jest.mock("../../../src/utils/logcheck/fights/mechanics.js", () => ({
    analyzeMechanics: jest.fn(async () => ({ players: [], mechanics: [{ key: "damage:Whirlwind", hits: 4 }], deaths: { total: 3, avoidable: 1, early: 1, nearEnd: 0, repeat: 0 } })),
}));
jest.mock("../../../src/utils/logcheck/fights/activityTimeline.js", () => ({
    analyzeActivityTimeline: jest.fn(async () => ({ players: [{ name: "Aldra", activeAvg: 90, gaps: 2, unexplainedMs: 8000 }] })),
}));
jest.mock("../../../src/utils/logcheck/fights/healers.js", () => ({
    analyzeHealers: jest.fn(async () => ({ players: [{ name: "Elun", healingTotal: 100, overhealTotal: 50, dispels: 2, manaLowFights: 1 }], raid: { dispelsMissed: 1 } })),
}));
jest.mock("../../../src/utils/logcheck/buffs/raidBuffs.js", () => ({
    analyzeRaidBuffs: jest.fn(async () => ({ fights: 2, paladins: 1, players: [{ name: "Dorn", missing: 1 }], rows: [{ key: "kings", label: "Segen der Könige", expected: true, none: 1, partial: 0, missingPlayers: 1 }] })),
}));
jest.mock("../../../src/utils/logcheck/recommendations/recommendations.js", () => ({
    buildRecommendations: jest.fn((report) => ({ generatedAt: 1, raid: [], players: (report.roster || []).map((p) => ({ name: p.name, type: p.type, items: [] })) })),
}));
jest.mock("../../../src/utils/logcheck/rpb/index.js", () => ({
    analyzeRpb: jest.fn(async () => ({ roles: {}, byRole: {} })),
    rpbSummaryLines: jest.fn(() => ["🎭 Rollen: Tank 2"]),
}));
jest.mock("../../../src/utils/logcheck/common.js", () => ({ selectPlayers: jest.fn(() => []) }));
// The real rule sets, unless a test hands in its own for a version (#747).
let mockRulesOverride = null;
jest.mock("../../../src/utils/logcheck/rules.js", () => {
    const actual = jest.requireActual("../../../src/utils/logcheck/rules.js");
    return { ...actual, logcheckRules: (v) => (mockRulesOverride && mockRulesOverride(v)) || actual.logcheckRules(v) };
});
const mockSaveReport = jest.fn();
const mockGetReport = jest.fn();
jest.mock("../../../src/stores/loot/reportStore.js", () => ({
    saveReport: (...args) => mockSaveReport(...args),
    getReport: (...args) => mockGetReport(...args),
}));
jest.mock("../../../src/config/variables.js", () => ({ publicBaseUrl: "http://localhost:3005" }));

const { analyzeConsumables } = require("../../../src/utils/logcheck/consumables/consumables.js");
const { analyzeRpb } = require("../../../src/utils/logcheck/rpb/index.js");
const {
    buildReport, mergeRoster, reportSummaryLines, normalizeSections, stripSection,
    ReportError, IncompleteRaidError, UnsupportedVersionError,
} = require("../../../src/utils/logcheck/report.js");

beforeEach(() => {
    jest.clearAllMocks();
    mockWclCtorArgs.length = 0;
    // A finished raid night by default: buildReport refuses to evaluate one whose
    // final boss is still standing (see the guard tests at the bottom), so every
    // other test here needs a log that actually got to the end.
    mockGetFights.mockResolvedValue({
        title: "SSC + TK", zoneName: "Serpentshrine Cavern", start: 0, end: 100,
        fights: [
            { id: 1, boss: 623, name: "Hydross the Unstable", kill: true },
            { id: 2, boss: 628, name: "Lady Vashj", kill: true },
        ],
    });
    mockGetCasts.mockResolvedValue({ entries: [] });
    mockGetReport.mockReturnValue(null);
    let n = 0;
    mockSaveReport.mockImplementation(() => `id${++n}`);
});

describe("logcheck/report — buildReport dedup", () => {
    it("joins an already-running build for the same report id instead of starting a second one", async () => {
        const [a, b] = await Promise.all([buildReport("RPT1"), buildReport("RPT1")]);
        expect(mockGetFights).toHaveBeenCalledTimes(1);
        expect(mockGetCasts).toHaveBeenCalledTimes(1);
        expect(mockSaveReport).toHaveBeenCalledTimes(1);
        expect(a.id).toBe(b.id);
        expect(a.url).toBe(b.url);
    });

    it("builds fresh again once the previous build for that report id has finished", async () => {
        await buildReport("RPT1");
        await buildReport("RPT1");
        expect(mockGetFights).toHaveBeenCalledTimes(2);
        expect(mockSaveReport).toHaveBeenCalledTimes(2);
    });

    it("does not de-dup two different report ids", async () => {
        await Promise.all([buildReport("RPT1"), buildReport("RPT2")]);
        expect(mockGetFights).toHaveBeenCalledTimes(2);
        expect(mockSaveReport).toHaveBeenCalledTimes(2);
    });

    it("clears the in-flight guard even when the build fails, so a retry is not stuck", async () => {
        mockGetFights.mockRejectedValueOnce(new Error("boom"));
        await expect(buildReport("RPT1")).rejects.toThrow(ReportError);
        mockGetFights.mockResolvedValueOnce({ title: "T", zoneName: "Z", start: 0, end: 1, fights: [{ id: 1, boss: 628, name: "Lady Vashj", kill: true }] });
        await expect(buildReport("RPT1")).resolves.toMatchObject({ id: expect.any(String) });
        expect(mockGetFights).toHaveBeenCalledTimes(2);
    });

    it("rejects a link without a parseable report id before touching the API", async () => {
        await expect(buildReport("https://fresh.warcraftlogs.com/reports/")).rejects.toThrow(ReportError);
        await expect(buildReport("")).rejects.toThrow(ReportError);
        expect(mockGetFights).not.toHaveBeenCalled();
    });

    it("keys the guard by section, so CLA and RPB of one log run side by side", async () => {
        await Promise.all([
            buildReport("RPT1", { sections: ["cla"] }),
            buildReport("RPT1", { sections: ["rpb"] }),
        ]);
        expect(mockSaveReport).toHaveBeenCalledTimes(2);
        expect(analyzeConsumables).toHaveBeenCalledTimes(1);
        expect(analyzeRpb).toHaveBeenCalledTimes(1);
    });
});

describe("logcheck/report — sections", () => {
    it("normalizeSections defaults to both halves and drops unknown values", () => {
        expect(normalizeSections()).toEqual(["cla", "rpb"]);
        expect(normalizeSections("rpb")).toEqual(["rpb"]);
        expect(normalizeSections(["rpb", "cla"])).toEqual(["cla", "rpb"]); // canonical order
        expect(normalizeSections(["nonsense"])).toEqual(["cla", "rpb"]);   // nothing valid → both
    });

    it("runs only the CLA analyzers for the cla section", async () => {
        await buildReport("RPT1", { sections: ["cla"] });
        expect(analyzeConsumables).toHaveBeenCalled();
        expect(analyzeRpb).not.toHaveBeenCalled();
    });

    it("runs only the RPB analyzer for the rpb section", async () => {
        await buildReport("RPT1", { sections: ["rpb"] });
        expect(analyzeRpb).toHaveBeenCalled();
        expect(analyzeConsumables).not.toHaveBeenCalled();
    });

    it("records which sections a report carries", async () => {
        const { report } = await buildReport("RPT1", { sections: ["rpb"] });
        expect(report.sections).toEqual(["rpb"]);
    });
});

describe("logcheck/report — merging the two halves", () => {
    it("writes into the existing report id instead of creating a second page", async () => {
        mockGetReport.mockReturnValue({ id: "old1", sections: ["cla"], consumables: { players: [1] } });
        const res = await buildReport("RPT1", { sections: ["rpb"], mergeIntoId: "old1" });
        expect(mockSaveReport).toHaveBeenCalledWith(expect.any(Object), "old1");
        expect(res.url).toContain("/r/");
    });

    it("keeps the CLA result when the RPB half is added", async () => {
        const claData = { players: [{ name: "Alice" }] };
        mockGetReport.mockReturnValue({ id: "old1", sections: ["cla"], consumables: claData, drums: { players: [] } });
        const { report } = await buildReport("RPT1", { sections: ["rpb"], mergeIntoId: "old1" });
        expect(report.consumables).toBe(claData);   // untouched by the RPB run
        expect(report.rpb).not.toBeNull();
        expect(report.sections).toEqual(expect.arrayContaining(["cla", "rpb"]));
    });

    it("keeps the RPB result when the CLA half is added", async () => {
        const rpbData = { roles: { Alice: "Caster" } };
        mockGetReport.mockReturnValue({ id: "old1", sections: ["rpb"], rpb: rpbData });
        const { report } = await buildReport("RPT1", { sections: ["cla"], mergeIntoId: "old1" });
        expect(report.rpb).toBe(rpbData);            // untouched by the CLA run
        expect(report.sections).toEqual(expect.arrayContaining(["cla", "rpb"]));
    });

    it("the timeline belongs to the CLA half: an RPB re-run keeps it, a CLA re-run replaces it", async () => {
        const oldTimeline = { fights: [{ id: 9, deaths: [] }] };
        mockGetReport.mockReturnValue({ id: "old1", sections: ["cla"], timeline: oldTimeline });
        const rpbRun = await buildReport("RPT1", { sections: ["rpb"], mergeIntoId: "old1" });
        expect(rpbRun.report.timeline).toBe(oldTimeline);

        const claRun = await buildReport("RPT1", { sections: ["cla"], mergeIntoId: "old1" });
        expect(claRun.report.timeline.fights.map((f) => f.id)).toEqual([1, 2]);
    });

    it("builds the timeline only for the CLA half", async () => {
        const { analyzeFightTimeline } = require("../../../src/utils/logcheck/fights/fightTimeline.js");
        await buildReport("RPT1", { sections: ["rpb"] });
        expect(analyzeFightTimeline).not.toHaveBeenCalled();
        const { report } = await buildReport("RPT1", { sections: ["cla"] });
        expect(analyzeFightTimeline).toHaveBeenCalledTimes(1);
        expect(report.timeline.fights).toHaveLength(2);
    });

    it("hands the timeline to the series analyzer with a v2 client built from the settings", async () => {
        const { analyzeFightSeries } = require("../../../src/utils/logcheck/fights/fightSeries.js");
        const WarcraftLogsV2 = require("../../../src/classes/warcraftlogsV2.js");
        mockV2Config.clientId = "cid";
        mockV2Config.clientSecret = "sec";
        const { report } = await buildReport("RPT1", { sections: ["cla"] });
        expect(WarcraftLogsV2).toHaveBeenCalledWith({ clientId: "cid", clientSecret: "sec" });
        expect(analyzeFightSeries).toHaveBeenCalledTimes(1);
        const [client, reportId, fights, timeline, idToPlayer] = analyzeFightSeries.mock.calls[0];
        expect(client.isConfigured()).toBe(true);
        expect(reportId).toBe("RPT1");
        expect(fights.fights).toHaveLength(2);
        expect(timeline).toBe(report.timeline);
        // the roster map (empty here: selectPlayers is mocked to nobody), so the per-source series can be mapped onto the raiders
        expect(idToPlayer).toEqual({});
        // the series lives in the timeline, so it rides along with the CLA half
        expect(report.timeline.fights.map((f) => f.series)).toEqual([
            { step: 5000, dps: [1], hps: [1], bossHp: [100] },
            { step: 5000, dps: [1], hps: [1], bossHp: [100] },
        ]);
        // ...and the dip summary is its own CLA field, built from the finished timeline
        const { summarizeFightSeries } = require("../../../src/utils/logcheck/fights/fightSeries.js");
        expect(summarizeFightSeries).toHaveBeenCalledWith(report.timeline);
        expect(report.fightSeries).toEqual({ players: [{ name: "Alice", type: "Mage", measure: "dps", fights: 2, dipPct: 10, avgDps: 1, avgHps: 0 }] });
    });

    it("still builds the report when the series analyzer throws", async () => {
        const { analyzeFightSeries } = require("../../../src/utils/logcheck/fights/fightSeries.js");
        analyzeFightSeries.mockRejectedValueOnce(new Error("v2 down"));
        const { report } = await buildReport("RPT1", { sections: ["cla"] });
        expect(report.timeline.fights).toHaveLength(2);
        expect(report.timeline.fights[0].series).toBeUndefined();
    });

    it("does not blank the roster's potion counts when the RPB half is added", async () => {
        // the regression: the Tränke tab kept its numbers while the Raider tab
        // showed nothing but zeros, because the RPB run rebuilt the roster without
        // any potion data and that roster overwrote the CLA's
        mockGetReport.mockReturnValue({
            id: "old1",
            sections: ["cla"],
            roster: [{ name: "Alice", type: "Mage", potions: { destruction: 2, haste: 0, mana: 5 } }],
            potions: { players: [{ name: "Alice", destruction: 2, haste: 0, mana: 5, total: 7 }] },
        });
        const { report } = await buildReport("RPT1", { sections: ["rpb"], mergeIntoId: "old1" });
        expect(report.roster.find((p) => p.name === "Alice").potions).toEqual({ destruction: 2, haste: 0, mana: 5 });
    });

    it("stores the server it was evaluated on, and a merged page keeps its own (#920)", async () => {
        mockGetReport.mockReturnValue(null);
        const fresh = await buildReport("RPT1", { sections: ["cla"], guildId: "g1" });
        expect(fresh.report.guildId).toBe("g1");
        mockGetReport.mockReturnValue({ id: "old1", sections: ["cla"], guildId: "g2" });
        const merged = await buildReport("RPT1", { sections: ["rpb"], mergeIntoId: "old1", guildId: "g1" });
        expect(merged.report.guildId).toBe("g2");
        // without a server the field stays away - the golden master is byte for byte the same
        mockGetReport.mockReturnValue(null);
        const none = await buildReport("RPT2", { sections: ["cla"] });
        expect(none.report).not.toHaveProperty("guildId");
    });

    it("creates a new page when the id to merge into no longer exists", async () => {
        mockGetReport.mockReturnValue(null);
        await buildReport("RPT1", { sections: ["rpb"], mergeIntoId: "gone" });
        expect(mockSaveReport).toHaveBeenCalledWith(expect.any(Object), undefined);
    });

    it("merges the icon maps of both halves", async () => {
        mockGetReport.mockReturnValue({ id: "old1", sections: ["cla"], icons: { flask: "a.jpg" } });
        const { report } = await buildReport("RPT1", { sections: ["cla"], mergeIntoId: "old1" });
        expect(report.icons).toEqual(expect.objectContaining({ flask: "a.jpg" }));
    });
});

describe("logcheck/report — mergeRoster", () => {
    const withPotions = [
        { name: "Alice", type: "Mage", issues: [], potions: { destruction: 3, haste: 1, mana: 8 } },
        { name: "Bob", type: "Warrior", issues: [], potions: { destruction: 0, haste: 0, mana: 2 } },
    ];
    // what an RPB-only run builds: potions were never analyzed, so all zero
    const zeroed = [
        { name: "Alice", type: "Mage", issues: [{ x: 1 }], potions: { destruction: 0, haste: 0, mana: 0 } },
        { name: "Bob", type: "Warrior", issues: [], potions: { destruction: 0, haste: 0, mana: 0 } },
    ];

    it("keeps the CLA potion counts when only the RPB half was re-run", () => {
        const merged = mergeRoster(withPotions, zeroed, ["rpb"]);
        expect(merged[0].potions).toEqual({ destruction: 3, haste: 1, mana: 8 });
        expect(merged[1].potions).toEqual({ destruction: 0, haste: 0, mana: 2 });
    });

    it("still takes the fresh gear issues from the RPB run", () => {
        const merged = mergeRoster(withPotions, zeroed, ["rpb"]);
        expect(merged[0].issues).toEqual([{ x: 1 }]);
    });

    it("lets the CLA half overwrite the potion counts — it owns them", () => {
        const fresh = [{ name: "Alice", type: "Mage", issues: [], potions: { destruction: 9, haste: 9, mana: 9 } }];
        expect(mergeRoster(withPotions, fresh, ["cla"])[0].potions).toEqual({ destruction: 9, haste: 9, mana: 9 });
    });

    it("carries nothing over for a raider who was not in the previous roster", () => {
        const fresh = [{ name: "Newcomer", type: "Rogue", issues: [], potions: { destruction: 0, haste: 0, mana: 0 } }];
        expect(mergeRoster(withPotions, fresh, ["rpb"])[0].potions).toEqual({ destruction: 0, haste: 0, mana: 0 });
    });

    it("falls back to the existing roster when the fresh run produced none", () => {
        expect(mergeRoster(withPotions, null, ["rpb"])).toEqual(withPotions);
        expect(mergeRoster(withPotions, [], ["rpb"])).toEqual(withPotions);
        // even for the CLA half — an empty roster is a failed run, not an empty raid
        expect(mergeRoster(withPotions, [], ["cla"])).toEqual(withPotions);
    });

    it("tolerates an existing report that had no roster at all", () => {
        expect(mergeRoster(undefined, zeroed, ["rpb"])).toEqual(zeroed);
    });
});

describe("logcheck/report — stripSection", () => {
    const full = {
        title: "SSC + TK",
        players: [{ name: "A" }],
        roster: [{ name: "A" }],
        sections: ["cla", "rpb"],
        consumables: { players: [1] },
        drums: { players: [1] },
        potions: { players: [1] },
        sunder: [1],
        bossUptimes: { rows: [1] },
        timeline: { fights: [1] },
        raidDebuffs: { rows: [1] },
        cooldowns: { players: [1] },
        totems: { players: [1] },
        mechanics: { players: [1] },
        activity: { players: [1] },
        healers: { players: [1] },
        raidBuffs: { players: [1] },
        shadowResi: { players: [1] },
        rpb: { roles: {} },
    };

    it("drops the RPB half and leaves the CLA data alone", () => {
        const { report, remaining } = stripSection(full, "rpb");
        expect(remaining).toEqual(["cla"]);
        expect(report.rpb).toBeNull();
        expect(report.consumables).toEqual({ players: [1] });
        expect(report.drums).toEqual({ players: [1] });
        expect(report.sections).toEqual(["cla"]);
    });

    it("drops the CLA half and leaves the RPB data alone", () => {
        const { report, remaining } = stripSection(full, "cla");
        expect(remaining).toEqual(["rpb"]);
        expect(report.rpb).toEqual({ roles: {} });
        for (const key of ["consumables", "drums", "potions", "sunder", "bossUptimes", "timeline", "fightSeries", "raidDebuffs", "cooldowns", "totems", "mechanics", "activity", "healers", "raidBuffs", "shadowResi"]) {
            expect(report[key]).toBeNull();
        }
    });

    it("keeps the shared meta in both cases", () => {
        for (const section of ["cla", "rpb"]) {
            const { report } = stripSection(full, section);
            expect(report.title).toBe("SSC + TK");
            expect(report.players).toEqual([{ name: "A" }]);
            expect(report.roster).toEqual([{ name: "A" }]);
        }
    });

    it("does not mutate the input", () => {
        stripSection(full, "rpb");
        expect(full.rpb).toEqual({ roles: {} });
        expect(full.sections).toEqual(["cla", "rpb"]);
    });

    it("infers the sections of an older report that has no sections field", () => {
        const legacy = { consumables: { players: [1] }, rpb: { roles: {} } };
        const { remaining } = stripSection(legacy, "rpb");
        expect(remaining).toEqual(["cla"]);
    });

    it("reports nothing remaining when the only half is dropped", () => {
        const rpbOnly = { sections: ["rpb"], rpb: { roles: {} } };
        expect(stripSection(rpbOnly, "rpb").remaining).toEqual([]);
    });
});

describe("logcheck/report — reportSummaryLines", () => {
    const report = {
        players: [{ issues: [1, 2] }],
        roster: [{}, {}],
        consumables: { players: [{}] },
        rpb: { byRole: {} },
    };

    it("covers both halves by default", () => {
        const text = reportSummaryLines(report).join("\n");
        expect(text).toContain("Gear");
        expect(text).toContain("Rollen");
    });

    it("restricted to cla, leaves the RPB lines out", () => {
        const text = reportSummaryLines(report, "cla").join("\n");
        expect(text).toContain("Gear");
        expect(text).not.toContain("Rollen");
    });

    it("restricted to rpb, leaves the CLA lines out", () => {
        const text = reportSummaryLines(report, "rpb").join("\n");
        expect(text).not.toContain("Gear");
        expect(text).toContain("Rollen");
    });

    it("always names the raider count", () => {
        expect(reportSummaryLines(report, "rpb")[0]).toContain("Raider");
    });

    it("names the fight timeline with its fight and death counts, only in the CLA half", () => {
        const withTimeline = { ...report, timeline: { fights: [{ deaths: [{}, {}] }, { deaths: [] }, { deaths: [{}] }] } };
        const line = reportSummaryLines(withTimeline, "cla").find((l) => l.includes("Kampfverlauf"));
        expect(line).toContain("3 Kämpfe");
        expect(line).toContain("3 Tode");
        expect(reportSummaryLines(withTimeline, "rpb").join("\n")).not.toContain("Kampfverlauf");
        expect(reportSummaryLines(report, "cla").join("\n")).not.toContain("Kampfverlauf");
    });

    it("counts the expected raid debuffs and how many of them fell short", () => {
        const withDebuffs = {
            ...report,
            raidDebuffs: { rows: [
                { key: "sunder", expected: true, missing: 0, avgUptime: 97 },
                { key: "coe", expected: true, missing: 1, avgUptime: 80 },
                { key: "ff", expected: true, missing: 0, avgUptime: 72 },
                { key: "recklessness", expected: false, missing: 0, avgUptime: 10 },
            ] },
        };
        const line = reportSummaryLines(withDebuffs, "cla").find((l) => l.includes("Raid-Debuffs"));
        expect(line).toContain("3 erwartet, 2 mit Lücken");
        expect(reportSummaryLines(withDebuffs, "rpb").join("\n")).not.toContain("Raid-Debuffs");
    });

    it("sums the cooldown discipline into one line", () => {
        const withCds = { ...report, cooldowns: { players: [{ name: "A", possible: 6, missed: 1 }, { name: "B", possible: 4, missed: 2 }] } };
        expect(reportSummaryLines(withCds, "cla").find((l) => l.includes("Cooldowns"))).toBe("⏳ Cooldowns: 70 % der möglichen genutzt, 3 verpasst");
        const none = { ...report, cooldowns: { players: [{ name: "A", possible: 0, missed: 0 }] } };
        expect(reportSummaryLines(none, "cla").find((l) => l.includes("Cooldowns"))).toBe("⏳ Cooldowns: 1 Spieler");
        expect(reportSummaryLines(withCds, "rpb").join("\n")).not.toContain("Cooldowns:");
    });

    it("sums the shamans' twisting into one line, naming Windfury only when a melee shaman raided", () => {
        const melee = { ...report, totems: { players: [
            { name: "Dorn", wfFights: 3, wfUptimeAvg: 90, twistingFights: 2 },
            { name: "Kel", wfFights: 3, wfUptimeAvg: 80, twistingFights: 0 },
            { name: "Heal", wfFights: 0, wfUptimeAvg: null, twistingFights: 0 },
        ] } };
        const line = reportSummaryLines(melee, "cla").find((l) => l.includes("Totems"));
        expect(line).toContain("3 Schamanen, 2 Kämpfe mit Twisting, Windfury Ø 85 %");
        const healer = { ...report, totems: { players: [{ name: "Heal", wfFights: 0, twistingFights: 0 }] } };
        expect(reportSummaryLines(healer, "cla").find((l) => l.includes("Totems"))).toBe("🪶 Totems: 1 Schamane");
        expect(reportSummaryLines(melee, "rpb").join("\n")).not.toContain("Totems");
    });

    it("tallies the deaths and the mechanic hits into one line", () => {
        const withMech = { ...report, mechanics: { players: [], mechanics: [{ hits: 4 }, { hits: 2 }], deaths: { total: 3, avoidable: 1, early: 1, nearEnd: 0, repeat: 0 } } };
        expect(reportSummaryLines(withMech, "cla").find((l) => l.includes("Tode:"))).toBe("💀 Tode: 3 Tode, 1 vermeidbar, 1 früh · 6 Treffer durch Mechaniken");
        expect(reportSummaryLines(withMech, "rpb").join("\n")).not.toContain("Tode:");
    });

    it("sums the healers into one line: overheal share, dispels, what nobody removed, empty mana", () => {
        const withHeal = { ...report, healers: { players: [{ healingTotal: 300, overhealTotal: 100, dispels: 3, manaLowFights: 1 }, { healingTotal: 500, overhealTotal: 100, dispels: 0, manaLowFights: 0 }], raid: { dispelsMissed: 2 } } };
        expect(reportSummaryLines(withHeal, "cla").find((l) => l.includes("Heiler:"))).toBe("💧 Heiler: 2 Heiler, Ø Overheal 20 %, 3 Dispels, 2 nie entfernt, 1× unter 10 % Mana");
        const clean = { ...report, healers: { players: [{ healingTotal: 300, overhealTotal: 0, dispels: 0, manaLowFights: 0 }], raid: { dispelsMissed: 0 } } };
        expect(reportSummaryLines(clean, "cla").find((l) => l.includes("Heiler:"))).toBe("💧 Heiler: 1 Heiler, Ø Overheal 0 %, 0 Dispels");
        expect(reportSummaryLines({ ...report, healers: { players: [] } }, "cla").find((l) => l.includes("Heiler:"))).toBe("💧 Heiler: keine Daten");
        expect(reportSummaryLines(withHeal, "rpb").join("\n")).not.toContain("Heiler:");
    });

    it("counts the expected raid buffs, how many fell short and where it hurt most", () => {
        const withBuffs = { ...report, raidBuffs: { rows: [
            { key: "kings", label: "Segen der Könige", expected: true, none: 3, partial: 0, missingPlayers: 5 },
            { key: "fortitude", label: "Machtwort: Seelenstärke", expected: true, none: 0, partial: 2, missingPlayers: 2 },
            { key: "motw", label: "Mal der Wildnis", expected: true, none: 0, partial: 0, missingPlayers: 0 },
            { key: "wisdom", label: "Segen der Weisheit", expected: false, none: 0, partial: 0, missingPlayers: 0 },
        ] } };
        expect(reportSummaryLines(withBuffs, "cla").find((l) => l.includes("Raid-Buffs"))).toBe("✨ Raid-Buffs: 3 erwartet, 2 mit Lücken (Segen der Könige auf 5 Spielern)");
        const one = { ...report, raidBuffs: { rows: [{ key: "motw", label: "Mal der Wildnis", expected: true, none: 1, partial: 0, missingPlayers: 1 }] } };
        expect(reportSummaryLines(one, "cla").find((l) => l.includes("Raid-Buffs"))).toBe("✨ Raid-Buffs: 1 erwartet, 1 mit Lücken (Mal der Wildnis auf 1 Spieler)");
        expect(reportSummaryLines({ ...report, raidBuffs: { rows: [] } }, "cla").find((l) => l.includes("Raid-Buffs"))).toBe("✨ Raid-Buffs: keine erwartet");
        expect(reportSummaryLines(withBuffs, "rpb").join("\n")).not.toContain("Raid-Buffs");
        expect(reportSummaryLines(report, "cla").join("\n")).not.toContain("Raid-Buffs");
    });

    it("averages the activity and counts the holes into one line", () => {
        const withAct = { ...report, activity: { players: [{ activeAvg: 90, gaps: 2, unexplainedMs: 8000 }, { activeAvg: 80, gaps: 1, unexplainedMs: 4400 }] } };
        expect(reportSummaryLines(withAct, "cla").find((l) => l.includes("Aktivität:"))).toBe("🕒 Aktivität: Ø 85 % aktiv, 3 Lücken, 12 s unerklärt");
        expect(reportSummaryLines({ ...report, activity: { players: [] } }, "cla").find((l) => l.includes("Aktivität:"))).toBe("🕒 Aktivität: keine Daten");
        expect(reportSummaryLines(withAct, "rpb").join("\n")).not.toContain("Aktivität:");
    });
});

describe("logcheck/report — the unfinished-raid guard", () => {
    /** A report whose raid is still running: SSC with Vashj still up. */
    function stillRunning() {
        mockGetFights.mockResolvedValue({
            title: "SSC", zoneName: "Serpentshrine Cavern", start: 0, end: 100,
            fights: [
                { id: 1, boss: 623, name: "Hydross the Unstable", kill: true },
                { id: 2, boss: 628, name: "Lady Vashj", kill: false },
            ],
        });
    }

    it("refuses to evaluate a raid whose final boss is still up", async () => {
        stillRunning();
        await expect(buildReport("RPT1")).rejects.toThrow(IncompleteRaidError);
        expect(mockSaveReport).not.toHaveBeenCalled();
    });

    it("refuses before spending the analysis, not after", async () => {
        // The fight list is the one request the guard needs — and the one that
        // was already made. Everything else must not have been touched.
        stillRunning();
        await expect(buildReport("RPT1")).rejects.toThrow(IncompleteRaidError);
        expect(mockGetFights).toHaveBeenCalledTimes(1);
        expect(mockGetCasts).not.toHaveBeenCalled();
        expect(analyzeConsumables).not.toHaveBeenCalled();
        expect(analyzeRpb).not.toHaveBeenCalled();
    });

    it("carries the progress, so the caller can say what is missing", async () => {
        stillRunning();
        const err = await buildReport("RPT1").catch((e) => e);
        expect(err).toBeInstanceOf(IncompleteRaidError);
        expect(err.progress.pending).toEqual(["Höhle des Schlangenschreins"]);
        expect(err.message).toContain("Lady Vashj");
    });

    it("builds anyway when forced", async () => {
        stillRunning();
        await expect(buildReport("RPT1", { force: true })).resolves.toMatchObject({ id: expect.any(String) });
        expect(mockSaveReport).toHaveBeenCalledTimes(1);
    });

    it("keeps the forced build apart from the refusing one", async () => {
        // Both are in flight for the same report id and answer different
        // questions — joining them would have one return the other's result.
        stillRunning();
        const [refused, forced] = await Promise.all([
            buildReport("RPT1").catch((e) => e),
            buildReport("RPT1", { force: true }),
        ]);
        expect(refused).toBeInstanceOf(IncompleteRaidError);
        expect(forced.id).toEqual(expect.any(String));
    });

    it("records on the report that the raid was not finished", async () => {
        stillRunning();
        await buildReport("RPT1", { force: true });
        const saved = mockSaveReport.mock.calls[0][0];
        expect(saved.raidProgress.complete).toBe(false);
        expect(saved.raidProgress.pending).toEqual(["Höhle des Schlangenschreins"]);
    });

    it("lets a finished raid straight through", async () => {
        await expect(buildReport("RPT1")).resolves.toMatchObject({ id: expect.any(String) });
        expect(mockGetCasts).toHaveBeenCalled();
    });
});

describe("logcheck/report — the whole build (characterisation, #431)", () => {
    // Pinned before buildReportForId was split into phases: which analyzers
    // run in which order with what, and what the saved page looks like.
    const { buildGearIssues } = require("../../../src/utils/logcheck/gear/gearIssues.js");
    const { selectPlayers } = require("../../../src/utils/logcheck/common.js");
    const potionsMod = require("../../../src/utils/logcheck/consumables/potions.js");
    const { analyzeDrums } = require("../../../src/utils/logcheck/consumables/drums.js");
    const { analyzeShadowResi } = require("../../../src/utils/logcheck/consumables/shadowResi.js");
    const { analyzeSunder } = require("../../../src/utils/logcheck/buffs/sunder.js");
    const { analyzeBossUptimes } = require("../../../src/utils/logcheck/buffs/bossUptimes.js");
    const { analyzeFightTimeline } = require("../../../src/utils/logcheck/fights/fightTimeline.js");
    const { analyzeFightSeries } = require("../../../src/utils/logcheck/fights/fightSeries.js");
    const { analyzeRaidDebuffs } = require("../../../src/utils/logcheck/buffs/raidDebuffs.js");
    const { analyzeCooldownTimeline } = require("../../../src/utils/logcheck/fights/cooldownTimeline.js");
    const { analyzeTotems } = require("../../../src/utils/logcheck/buffs/totems.js");
    const { analyzeMechanics } = require("../../../src/utils/logcheck/fights/mechanics.js");
    const { analyzeActivityTimeline } = require("../../../src/utils/logcheck/fights/activityTimeline.js");
    const { analyzeHealers } = require("../../../src/utils/logcheck/fights/healers.js");
    const { analyzeRaidBuffs } = require("../../../src/utils/logcheck/buffs/raidBuffs.js");
    const { buildRecommendations } = require("../../../src/utils/logcheck/recommendations/recommendations.js");

    function twoRaiders() {
        selectPlayers.mockReturnValue([{ id: 1, name: "Aldra", type: "Mage" }, { id: 2, name: "Dorn", type: "Shaman" }]);
        buildGearIssues.mockReturnValue([{ name: "Aldra", issues: [{ slot: "head" }] }]);
        potionsMod.potionsByName.mockReturnValue({ Aldra: { destruction: 2, haste: 0, mana: 1 } });
        analyzeConsumables.mockResolvedValueOnce({ icons: { flask: "f.jpg" }, players: [] });
        potionsMod.analyzePotions.mockResolvedValueOnce({ icons: { destruction: "d.jpg", haste: "h.jpg", mana: "m.jpg" } });
        analyzeDrums.mockResolvedValueOnce({ icon: "dr.jpg" });
        analyzeShadowResi.mockReturnValueOnce({ sr: 1 });
        analyzeSunder.mockResolvedValueOnce({ su: 1 });
        analyzeBossUptimes.mockResolvedValueOnce({ bu: 1 });
    }

    afterEach(() => {
        selectPlayers.mockReturnValue([]);
        buildGearIssues.mockReturnValue([]);
        potionsMod.potionsByName.mockReturnValue({});
        mockWclCtorError = null;
        jest.restoreAllMocks();
    });

    it("runs every analyzer in order, with the roster map and the shared timeline", async () => {
        twoRaiders();
        jest.spyOn(Date, "now").mockReturnValue(1234);
        const { id, url, report } = await buildReport("RPT1");
        expect(mockGetCasts).toHaveBeenCalledWith("RPT1", 0, 100);
        const order = {
            analyzeConsumables, analyzeDrums, analyzePotions: potionsMod.analyzePotions, analyzeShadowResi, analyzeSunder, analyzeBossUptimes,
            analyzeFightTimeline, analyzeFightSeries, analyzeRaidDebuffs, analyzeCooldownTimeline, analyzeTotems, analyzeMechanics,
            analyzeActivityTimeline, analyzeHealers, analyzeRaidBuffs, analyzeRpb, buildRecommendations,
        };
        const called = Object.entries(order).sort(([, a], [, b]) => a.mock.invocationCallOrder[0] - b.mock.invocationCallOrder[0]).map(([name]) => name);
        expect(called).toEqual(Object.keys(order));
        const idToPlayer = { 1: { name: "Aldra", type: "Mage" }, 2: { name: "Dorn", type: "Shaman" } };
        expect(analyzeSunder.mock.calls[0][3]).toEqual(idToPlayer);
        expect(analyzeRaidBuffs.mock.calls[0][4]).toEqual(idToPlayer);
        expect(analyzeHealers.mock.calls[0][4]).toBe(report.timeline);
        expect(analyzeRpb.mock.calls[0][3]).toEqual(selectPlayers.mock.results[0].value);

        expect(id).toBe("id1");
        expect(url).toBe("http://localhost:3005/r/id1");
        expect(Object.keys(report)).toEqual([
            "title", "zone", "date", "reportId", "reportUrl", "reportHost", "versionId", "generatedAt", "sections", "raidProgress", "players",
            "consumables", "shadowResi", "drums", "potions", "sunder", "bossUptimes", "timeline", "fightSeries", "raidDebuffs",
            "cooldowns", "totems", "mechanics", "activity", "healers", "raidBuffs", "rpb", "roster", "kills", "icons", "recommendations",
        ]);
        expect(report).toEqual(expect.objectContaining({
            title: "SSC + TK", zone: "Serpentshrine Cavern", date: "", reportId: "RPT1",
            // a bare id links on the site of its version; this suite has none set (config/variables is mocked)
            reportUrl: "", reportHost: "", versionId: "tbc", generatedAt: 1234, sections: ["cla", "rpb"],
            players: [{ name: "Aldra", issues: [{ slot: "head" }] }],
            consumables: { icons: { flask: "f.jpg" }, players: [] }, shadowResi: { sr: 1 }, drums: { icon: "dr.jpg" },
            potions: { icons: { destruction: "d.jpg", haste: "h.jpg", mana: "m.jpg" } }, sunder: { su: 1 }, bossUptimes: { bu: 1 },
            rpb: { roles: {}, byRole: {} },
        }));
        expect(report.roster).toEqual([
            { name: "Aldra", type: "Mage", armory: {}, issues: [{ slot: "head" }], potions: { destruction: 2, haste: 0, mana: 1 } },
            { name: "Dorn", type: "Shaman", armory: {}, issues: [], potions: { destruction: 0, haste: 0, mana: 0 } },
        ]);
        expect(report.icons).toEqual({ flask: "f.jpg", destruction: "d.jpg", haste: "h.jpg", mana: "m.jpg", drums: "dr.jpg" });
        expect(mockSaveReport).toHaveBeenCalledWith(report, undefined);
    });

    it("leaves a failed analyzer's field empty and keeps the rest", async () => {
        analyzeConsumables.mockRejectedValueOnce(new Error("down"));
        analyzeRpb.mockRejectedValueOnce(new Error("down"));
        jest.spyOn(console, "error").mockImplementation(() => {});
        const { report } = await buildReport("RPT1");
        expect(report.consumables).toBeNull();
        expect(report.rpb).toBeNull();
        expect(report.totems).toEqual({ players: [{ name: "Dorn", wfFights: 2, wfUptimeAvg: 88, twistingFights: 1 }] });
        expect(report.icons).toEqual({ destruction: null, haste: null, mana: null, drums: null });
        expect(console.error).toHaveBeenCalledWith("consumables failed:", "down");
        expect(console.error).toHaveBeenCalledWith("rpb failed:", "down");
    });

    it("keeps the raid lead's review when the page is rebuilt into an existing one", async () => {
        const review = { raid: { "raid.lust": { approved: true } } };
        mockGetReport.mockReturnValue({ id: "old1", sections: ["rpb"], rpb: { roles: {} }, recommendationReview: review });
        const { report } = await buildReport("RPT1", { sections: ["cla"], mergeIntoId: "old1" });
        expect(report.recommendationReview).toBe(review);
        expect(report.sections).toEqual(["rpb", "cla"]);
    });

    it("says so when the WCL key is missing", async () => {
        mockWclCtorError = new Error("no key");
        await expect(buildReport("RPT1")).rejects.toThrow("WCL-API-Key fehlt (WARCRAFTLOGS_API_KEY in .env).");
    });

    it("names the HTTP status when the fights or the casts cannot be loaded", async () => {
        mockGetFights.mockRejectedValueOnce(new Error("offline"));
        await expect(buildReport("RPT1")).rejects.toThrow("Report konnte nicht geladen werden. Stimmt der Link und ist der Report öffentlich?");
        mockGetCasts.mockRejectedValueOnce(Object.assign(new Error("nope"), { response: { status: 403 } }));
        await expect(buildReport("RPT1")).rejects.toThrow("Report konnte nicht geladen werden (HTTP 403). Stimmt der Link und ist der Report öffentlich?");
    });
});

describe("logcheck/report — the version of a log (#746)", () => {
    it("asks the classic v1 host for a TBC log, as before, and keeps the host the link was posted with", async () => {
        const { report } = await buildReport("https://fresh.warcraftlogs.com/reports/RPT1#fight=3");
        expect(mockWclCtorArgs).toEqual([[undefined, { site: "https://classic.warcraftlogs.com" }]]);
        expect(report).toMatchObject({
            reportId: "RPT1", versionId: "tbc", reportHost: "fresh.warcraftlogs.com",
            reportUrl: "https://fresh.warcraftlogs.com/reports/RPT1",
        });
    });

    it("a host no version names (classic., www.) is TBC and still links where it was posted", async () => {
        const { report } = await buildReport("https://www.warcraftlogs.com/reports/RPT9");
        expect(report).toMatchObject({ versionId: "tbc", reportUrl: "https://www.warcraftlogs.com/reports/RPT9" });
    });

    it("refuses a Forever log from its raid clearly, before any request to Warcraft Logs", async () => {
        const run = buildReport("https://fresh.warcraftlogs.com/reports/RPT1", { event: { id: "e1", versionId: "forever" } });
        await expect(run).rejects.toThrow(UnsupportedVersionError);
        await expect(run).rejects.toThrow("Logs von WoW Forever werden noch nicht ausgewertet.");
        await expect(run).rejects.toMatchObject({ unsupported: true, versionId: "forever" });
        expect(mockWclCtorArgs).toEqual([]);
        expect(mockGetFights).not.toHaveBeenCalled();
        expect(mockSaveReport).not.toHaveBeenCalled();
    });

    it("the stored version of a tracked log decides when no raid is handed in", async () => {
        await expect(buildReport("RPT1", { versionId: "forever" })).rejects.toThrow(ReportError);
        await expect(buildReport("RPT1", { versionId: "classic" })).rejects.toMatchObject({ unsupported: true, versionId: "classic" });
        expect(mockGetFights).not.toHaveBeenCalled();
    });

    it("carries the version and host into a merged page", async () => {
        mockGetReport.mockReturnValue({ id: "abc123", title: "old", sections: ["cla"], roster: [] });
        const { report } = await buildReport("https://fresh.warcraftlogs.com/reports/RPT1", { sections: ["rpb"], mergeIntoId: "abc123" });
        expect(report).toMatchObject({ versionId: "tbc", reportHost: "fresh.warcraftlogs.com" });
    });
});

describe("logcheck/report — the rule set of the version (#747)", () => {
    const rules = jest.requireActual("../../../src/utils/logcheck/rules.js");
    const { selectPlayers } = require("../../../src/utils/logcheck/common.js");
    const { buildGearIssues } = require("../../../src/utils/logcheck/gear/gearIssues.js");
    const { analyzeFightTimeline } = require("../../../src/utils/logcheck/fights/fightTimeline.js");
    const { analyzeShadowResi } = require("../../../src/utils/logcheck/consumables/shadowResi.js");
    const { analyzeDrums } = require("../../../src/utils/logcheck/consumables/drums.js");
    const { analyzeTotems } = require("../../../src/utils/logcheck/buffs/totems.js");
    const { analyzeSunder } = require("../../../src/utils/logcheck/buffs/sunder.js");
    const { analyzeRaidBuffs } = require("../../../src/utils/logcheck/buffs/raidBuffs.js");

    afterEach(() => { mockRulesOverride = null; });

    it("hands TBC's rule set to the class filter, the gear check, Shadow-Resi and the RPB, and the version to the timeline", async () => {
        const tbc = rules.logcheckRules("tbc");
        await buildReport("RPT1");
        expect(selectPlayers).toHaveBeenCalledWith({ entries: [] }, tbc);
        expect(buildGearIssues).toHaveBeenCalledWith({ entries: [] }, { gemsToConsider: 3, rules: tbc });
        expect(analyzeShadowResi.mock.calls[0][2]).toBe(tbc);
        expect(analyzeFightTimeline.mock.calls[0][4]).toEqual({ versionId: "tbc" });
        expect(analyzeRpb.mock.calls[0][4]).toEqual({ rules: tbc });
    });

    it("runs only the analyzers its rule set lists and checks no gear without gear rules", async () => {
        // TBC's classes with fewer analyzers and no gear data
        mockRulesOverride = (v) => (v === "tbc" ? rules.makeRuleSet({
            versionId: "tbc", classDefs: rules.logcheckRules("tbc").classDefs, analyzers: ["sunder", "timeline", "raidBuffs"], ready: true, data: { gear: null },
            apiSite: rules.logcheckRules("tbc").apiSite,
        }) : null);
        const { report } = await buildReport("RPT1");
        for (const fn of [analyzeDrums, analyzeTotems, analyzeShadowResi, analyzeRpb, buildGearIssues]) expect(fn).not.toHaveBeenCalled();
        for (const fn of [analyzeSunder, analyzeRaidBuffs, analyzeFightTimeline]) expect(fn).toHaveBeenCalledTimes(1);
        expect(report).toMatchObject({ drums: null, totems: null, shadowResi: null, rpb: null, players: [] });
        expect(report.raidBuffs).not.toBeNull();
        // the page keeps its shape: every CLA field is there, null where nothing ran
        expect(Object.keys(report)).toEqual(expect.arrayContaining(["drums", "totems", "shadowResi", "rpb"]));
    });
});
