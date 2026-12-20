// The "is this raid actually over?" rule that guards every CLA/RPB evaluation
// (src/utils/logcheck/raid/raidProgress.js).
//
// Two failure modes matter and pull in opposite directions: letting an
// evaluation run over a raid that is still going (the numbers are half a raid
// short and change with every further pull), and blocking one that is finished
// because the raid could not be identified. The second is the worse one — an
// admin cannot argue with a guard — so anything unrecognised has to pass.
const { analyzeRaidProgress, progressSummary } = require("../../../../src/utils/logcheck/raid/raidProgress");

/** A WCL fights response with the given boss pulls. */
function report(fights, zoneName = "") {
    return {
        zoneName,
        fights: fights.map((f, i) => ({
            id: i + 1,
            boss: f.boss === 0 ? 0 : (f.boss || 100 + i),
            name: f.name,
            kill: !!f.kill,
        })),
    };
}

describe("raidProgress — a raid still running", () => {
    it("is incomplete while the final boss is not down", () => {
        const p = analyzeRaidProgress(report([
            { name: "Hydross the Unstable", kill: true },
            { name: "Leotheras the Blind", kill: true },
            { name: "Lady Vashj", kill: false },
        ]));
        expect(p.complete).toBe(false);
        expect(p.pending).toEqual(["Höhle des Schlangenschreins"]);
        expect(p.killCount).toBe(2);
        expect(p.bossCount).toBe(3);
        expect(p.lastKill).toBe("Leotheras the Blind");
        expect(p.lastPull).toBe("Lady Vashj");
    });

    it("is complete once the final boss is killed", () => {
        const p = analyzeRaidProgress(report([
            { name: "Hydross the Unstable", kill: true },
            { name: "Lady Vashj", kill: true },
        ]));
        expect(p.complete).toBe(true);
        expect(p.pending).toEqual([]);
    });

    it("does not count a wipe on the final boss as a kill", () => {
        const p = analyzeRaidProgress(report([
            { name: "Lady Vashj", kill: false },
            { name: "Lady Vashj", kill: false },
        ]));
        expect(p.complete).toBe(false);
    });

    it("reads German encounter names as the same bosses", () => {
        // WCL hands back whatever the uploading client called them.
        const p = analyzeRaidProgress(report([
            { name: "Fürstin Vashj", kill: true },
        ]));
        expect(p.complete).toBe(true);
    });
});

describe("raidProgress — several raids in one night", () => {
    it("requires the final boss of every raid the log touches", () => {
        // Gruul + Magtheridon on one evening is one log with two raids in it.
        const p = analyzeRaidProgress(report([
            { name: "High King Maulgar", kill: true },
            { name: "Gruul the Dragonkiller", kill: true },
            { name: "Magtheridon", kill: false },
        ]));
        expect(p.complete).toBe(false);
        expect(p.pending).toEqual(["Magtheridons Kammer"]);
    });

    it("is complete when both are finished", () => {
        const p = analyzeRaidProgress(report([
            { name: "Gruul the Dragonkiller", kill: true },
            { name: "Magtheridon", kill: true },
        ]));
        expect(p.complete).toBe(true);
    });
});

describe("raidProgress — Karazhan's optional last boss", () => {
    it("counts Prince Malchezaar as the end, with Nightbane skipped", () => {
        // Nightbane is optional and regularly not summoned; waiting for it would
        // block nearly every Karazhan night.
        const p = analyzeRaidProgress(report([
            { name: "Attumen the Huntsman", kill: true },
            { name: "Prince Malchezaar", kill: true },
        ]));
        expect(p.complete).toBe(true);
    });
});

describe("raidProgress — what it refuses to judge", () => {
    it("lets an unknown zone through instead of blocking on it", () => {
        // A raid this table does not know (a fresh tier, a private server's own
        // encounter) must not become unevaluatable.
        const p = analyzeRaidProgress(report([
            { name: "Some Unknown Boss", kill: true },
        ], "Neue Instanz"));
        expect(p.complete).toBe(true);
        expect(p.known).toBe(false);
    });

    it("never calls a log without a single kill finished, even in an unknown zone", () => {
        // A log posted at the first pull: no boss, no zone it knows — and still
        // not a raid night that is over (Oct 2026, "Raider: 0" evaluations).
        const p = analyzeRaidProgress(report([{ name: "Some Unknown Boss", kill: false }], "Neue Instanz"));
        expect(p.complete).toBe(false);
        expect(p.raids).toEqual([]);
        expect(progressSummary(p)).toBe("Im Log ist noch kein Boss gelegt (1 Pull ohne Kill).");
    });

    it("blocks a zone it knows even when no boss was pulled at all", () => {
        // Trash-only so far is exactly the "raid just started" case.
        const p = analyzeRaidProgress(report([{ name: "Trash", boss: 0 }], "Black Temple"));
        expect(p.complete).toBe(false);
        expect(p.pending).toEqual(["Der Schwarze Tempel"]);
    });

    it("survives a report with no fights at all — and does not call it finished", () => {
        expect(analyzeRaidProgress({}).complete).toBe(false);
        expect(analyzeRaidProgress(null).complete).toBe(false);
        expect(progressSummary(analyzeRaidProgress({}))).toBe("Im Log ist noch kein Boss gelegt.");
    });
});

describe("raidProgress — the raids the linked event planned", () => {
    it("waits for a planned raid the log has not reached yet", () => {
        // "Hyjal + BT": Hyjal is done, Black Temple not entered — not over yet.
        const p = analyzeRaidProgress(report([{ name: "Archimonde", kill: true }], "Hyjal Summit"), { plannedIds: ["hyjal", "bt"] });
        expect(p.complete).toBe(false);
        expect(p.raids.map((r) => r.contentId)).toEqual(["hyjal", "bt"]);
        expect(p.pending).toEqual(["Der Schwarze Tempel"]);
        expect(progressSummary(p)).toContain("Illidan Stormrage");
    });

    it("is complete once every planned raid's final boss lies", () => {
        const p = analyzeRaidProgress(report([
            { name: "Archimonde", kill: true },
            { name: "Illidan Stormrage", kill: true },
        ]), { plannedIds: ["hyjal", "bt"] });
        expect(p.complete).toBe(true);
    });

    it("ignores planned ids it does not know", () => {
        const p = analyzeRaidProgress(report([{ name: "Archimonde", kill: true }]), { plannedIds: ["nope", ""] });
        expect(p.raids.map((r) => r.contentId)).toEqual(["hyjal"]);
        expect(p.complete).toBe(true);
    });
});

describe("progressSummary", () => {
    it("names the missing raid, its final boss and where the night stands", () => {
        const p = analyzeRaidProgress(report([
            { name: "Najentus", kill: true },
            { name: "Supremus", kill: true },
            { name: "Illidan Stormrage", kill: false },
        ], "Black Temple"));
        const text = progressSummary(p);
        expect(text).toContain("Der Schwarze Tempel");
        expect(text).toContain("Illidan Stormrage");
        expect(text).toContain("2 von 3");
        expect(text).toContain("Supremus");
    });

    it("says nothing about a finished raid", () => {
        const p = analyzeRaidProgress(report([{ name: "Illidan Stormrage", kill: true }]));
        expect(progressSummary(p)).toBe("");
    });
});

describe("raidProgress — the encounter grid and the list summary", () => {
    const { raidSummary, encountersFor } = require("../../../../src/utils/logcheck/raid/raidProgress");

    it("lists every encounter of a raid with what lies", () => {
        const p = analyzeRaidProgress(report([
            { name: "Rage Winterchill", kill: true },
            { name: "Anetheron", kill: true },
            { name: "Kaz'rogal", kill: true },
            { name: "Azgalor", kill: false },
        ], "Hyjal Summit"));
        expect(p.raids[0].short).toBe("Hyjal");
        expect(p.raids[0].bosses).toEqual([
            { name: "Rage Winterchill", killed: true },
            { name: "Anetheron", killed: true },
            { name: "Kaz'rogal", killed: true },
            { name: "Azgalor", killed: false },
            { name: "Archimonde", killed: false },
        ]);
        expect(raidSummary(p)).toEqual([{
            contentId: "hyjal", label: "Hyjal", killed: 3, total: 5, finalKilled: false, finalBoss: "Archimonde",
            missing: ["Azgalor", "Archimonde"], bosses: p.raids[0].bosses,
        }]);
    });

    it("counts Karazhan by its encounters: one opera, no rare spawns", () => {
        expect(encountersFor("kara")).toHaveLength(11);
        expect(encountersFor("kara")).toContain("Opera Event");
        expect(encountersFor("kara")).not.toContain("The Big Bad Wolf");
        const p = analyzeRaidProgress(report([{ name: "The Big Bad Wolf", kill: true }, { name: "Prince Malchezaar", kill: true }]));
        const [kara] = raidSummary(p);
        expect(kara).toMatchObject({ killed: 2, total: 11, finalKilled: true });
    });

    it("marks a final boss killed under its German name as down in the grid", () => {
        const p = analyzeRaidProgress(report([{ name: "Illidan Sturmgrimm", kill: true }]));
        const bt = p.raids.find((r) => r.contentId === "bt");
        expect(bt.bosses[bt.bosses.length - 1]).toEqual({ name: "Illidan Stormrage", killed: true });
    });

    it("reads a progress stored before the grid existed", () => {
        const [ssc] = raidSummary({ raids: [{ contentId: "ssc", label: "Höhle des Schlangenschreins", finalBosses: ["Lady Vashj"], done: false, killed: 4 }] });
        expect(ssc).toEqual({
            contentId: "ssc", label: "SSC", killed: 4, total: 6, finalKilled: false, finalBoss: "Lady Vashj", missing: ["Lady Vashj"], bosses: [],
        });
        expect(raidSummary(null)).toEqual([]);
    });
});

// Classic raids come from the game version rule set (config/gameVersions).
describe("raidProgress — Classic Era", () => {
    const { raidSummary } = require("../../../../src/utils/logcheck/raid/raidProgress");

    it("blocks Molten Core until Ragnaros is down", () => {
        const p = analyzeRaidProgress(report([
            { name: "Lucifron", kill: true },
            { name: "Magmadar", kill: true },
            { name: "Ragnaros", kill: false },
        ], "Molten Core"));
        expect(p.complete).toBe(false);
        expect(p.pending).toEqual(["Geschmolzener Kern"]);
        expect(p.raids[0].bosses).toHaveLength(10);
    });

    it("is complete once the final boss is killed, German name included", () => {
        expect(analyzeRaidProgress(report([{ name: "Ragnaros", kill: true }])).complete).toBe(true);
        const aq20 = analyzeRaidProgress(report([
            { name: "Kurinnaxx", kill: true },
            { name: "Ossirian der Narbenlose", kill: true },
        ]));
        expect(aq20.complete).toBe(true);
        expect(aq20.raids.map((r) => r.contentId)).toEqual(["aq20"]);
    });

    it("knows every Classic final boss", () => {
        for (const [boss, id] of [["Onyxia", "ony"], ["Nefarian", "bwl"], ["Hakkar", "zg"], ["C'Thun", "aq40"], ["Kel'Thuzad", "naxx"]]) {
            const p = analyzeRaidProgress(report([{ name: boss, kill: false }]));
            expect(p.raids.map((r) => r.contentId)).toEqual([id]);
            expect(p.complete).toBe(false);
        }
    });

    it("counts a Classic raid in the list summary", () => {
        const p = analyzeRaidProgress(report([{ name: "Razorgore the Untamed", kill: true }], "Blackwing Lair"));
        expect(raidSummary(p)[0]).toMatchObject({ contentId: "bwl", label: "BWL", killed: 1, total: 8, finalKilled: false, finalBoss: "Nefarian" });
    });

    describe("version-aware lookup (#749)", () => {
        it("places the Forever Hyjal's bosses within a Forever log and waits for The Wild King", () => {
            const early = analyzeRaidProgress(report([{ name: "Bandalar, Summit Guardian", kill: true }], "Hyjal Summit (Forever)"), { versionId: "forever" });
            expect(early.raids.map((r) => r.contentId)).toEqual(["forever-hyjal"]);
            expect(early.complete).toBe(false);
            expect(early.raids[0].killed).toBe(1);
            const done = analyzeRaidProgress(report([{ name: "The Wild King", kill: true }], "Hyjal Summit (Forever)"), { versionId: "forever" });
            expect(done.complete).toBe(true);
        });

        it("counts Forever bosses WCL writes short or with \"&\" as ours", () => {
            const hyjal = analyzeRaidProgress(report([{ name: "Bandalar", kill: true }], "Hyjal Summit (Forever)"), { versionId: "forever" });
            expect(hyjal.raids.map((r) => r.contentId)).toEqual(["forever-hyjal"]);
            expect(hyjal.raids[0].bosses.find((b) => b.name === "Bandalar, Summit Guardian").killed).toBe(true);
            const barrow = analyzeRaidProgress(report([
                { name: "Ravus & Darlissa", kill: true }, { name: "Elder Tangleclaw", kill: true }, { name: "Khalith the Dreadspinner", kill: true },
            ], "Barrow Deeps"), { versionId: "forever" });
            expect(barrow.raids.map((r) => r.contentId)).toEqual(["forever-barrow"]);
            expect(barrow.raids[0].killed).toBe(3);
            expect(barrow.raids[0].bosses.filter((b) => b.killed).map((b) => b.name))
                .toEqual(["Khalith the Dreadspinner", "Ravus and Darlissa", "Elder Tangleclaw"]);
        });

        it("ends the Barrow Deeps at WCL's \"Sonya Darkhallow\" (the rule set writes Darkhollow)", () => {
            const barrow = analyzeRaidProgress(report([
                { name: "Del'lynar Songwood", kill: true }, { name: "Sonya Darkhallow", kill: true },
            ], "Barrow Deeps"), { versionId: "forever" });
            expect(barrow.raids.map((r) => r.contentId)).toEqual(["forever-barrow"]);
            expect(barrow.complete).toBe(true);
            expect(barrow.raids[0].done).toBe(true);
            expect(barrow.raids[0].bosses.find((b) => b.name === "Sonya Darkhollow").killed).toBe(true);
        });

        it("reads the same fights as the TBC Hyjal for a TBC log (default)", () => {
            const tbc = analyzeRaidProgress(report([{ name: "Archimonde", kill: true }], "Hyjal Summit"), { versionId: "tbc" });
            expect(tbc.raids.map((r) => r.contentId)).toEqual(["hyjal"]);
            expect(analyzeRaidProgress(report([{ name: "Archimonde" }], "Hyjal Summit")).raids[0].contentId).toBe("hyjal");
        });

        it("reads a zone naming Forever as Forever even without a version", () => {
            expect(analyzeRaidProgress({ zoneName: "Hyjal Summit (Forever)", fights: [] }).raids.map((r) => r.contentId)).toEqual(["forever-hyjal"]);
        });
    });
});
