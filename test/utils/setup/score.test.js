const score = require("../../../src/utils/setup/score");
const { buildModel, limitFor, fairnessMap } = require("../../../src/utils/setup/model");
const { su } = require("./fixtures");

describe("setup score", () => {
    it("resolves weights: defaults, overrides, clamped", () => {
        const w = score.resolveWeights({ fairness: 0, wishes: 9999, status: -5, gear: "abc" });
        expect(w.fairness).toBe(0);
        expect(w.wishes).toBe(score.MAX_WEIGHT);
        expect(w.status).toBe(0);
        expect(w.gear).toBe(score.DEFAULT_WEIGHTS.gear);
        expect(w.mainSpec).toBe(score.DEFAULT_WEIGHTS.mainSpec);
    });

    it("keeps the hard constants above any weight setting", () => {
        // every soft goal, the last one "balance" (#1038): 14 weights at most MAX_WEIGHT each
        expect(Object.keys(score.DEFAULT_WEIGHTS)).toContain("balance");
        expect(score.DEFAULT_WEIGHTS.balance).toBe(100);
        expect(score.SOFT_GOALS).toBeGreaterThanOrEqual(Object.keys(score.DEFAULT_WEIGHTS).length);
        expect(score.SOFT_GOALS).toBe(14);
        const maxSoft = score.SOFT_GOALS * score.MAX_WEIGHT;
        expect(score.BENCH_STATUS).toBeGreaterThan(maxSoft);
        expect(score.LEADER_MIN).toBeGreaterThan(score.FILL);
        expect(score.FILL).toBeGreaterThan(score.BENCH_STATUS);
        expect(score.ROLE_MIN).toBeGreaterThan(score.FILL);
        // a continuation's character beats every soft goal, never the bench rule's order nor FILL
        expect(score.RAID_ID_HOME).toBeGreaterThan(maxSoft);
        expect(score.RAID_ID_HOME + maxSoft).toBeLessThan(score.FILL);
        // the bench of the continued raid comes right after its characters
        expect(score.RAID_ID_BENCH).toBeGreaterThan(maxSoft);
        expect(score.RAID_ID_BENCH).toBeLessThan(score.RAID_ID_HOME);
        expect(score.RAID_ID_BENCH + maxSoft).toBeLessThan(score.FILL);
    });

    it("adds the bench-of-the-continued-raid part only when one is handed in, never for the bench", () => {
        const signups = [su("a", "Mage-Fire"), su("b", "Mage-Frost", { status: "bench" }), su("c", "Rogue-Combat")];
        const events = [{ id: "e", size: 5, composition: {} }];
        const w = score.resolveWeights();
        const plain = buildModel({ events, signups }, w);
        expect(plain.raidIdBenchOn).toBe(false);
        expect(score.staticParts(plain, plain.cands[0], plain.cands[0].options[0], w)).not.toHaveProperty("raidIdBench");
        const model = buildModel({ events, signups, raidIdBench: { e: { a: "Karazhan", b: "Karazhan" } } }, w);
        expect(model.raidIdBenchOn).toBe(true);
        const partOf = (userId) => {
            const cand = model.cands.find((c) => c.userId === userId);
            return score.staticParts(model, cand, cand.options[0], w).raidIdBench;
        };
        expect(partOf("a")).toBe(score.RAID_ID_BENCH);
        expect(partOf("b")).toBe(0);
        expect(partOf("c")).toBe(0);
    });

    it("adds the raid-ID part only in a raid that continues another, never for the bench", () => {
        const signups = [su("a", "Mage-Fire"), su("b", "Mage-Frost", { status: "bench" }), su("c", "Rogue-Combat")];
        const events = [{ id: "e", size: 5, composition: {} }];
        const w = score.resolveWeights();
        const plain = buildModel({ events, signups }, w);
        expect(plain.raidIdHomeOn).toBe(false);
        expect(score.staticParts(plain, plain.cands[0], plain.cands[0].options[0], w)).not.toHaveProperty("raidIdHome");
        const model = buildModel({ events, signups, raidIdHome: { e: { a: "Karazhan", b: "Karazhan" } } }, w);
        expect(model.raidIdHomeOn).toBe(true);
        const partOf = (userId) => {
            const cand = model.cands.find((c) => c.userId === userId);
            return score.staticParts(model, cand, cand.options[0], w).raidIdHome;
        };
        expect(partOf("a")).toBe(score.RAID_ID_HOME);
        expect(partOf("b")).toBe(0);
        expect(partOf("c")).toBe(0);
    });

    it("reads composition entries as exact tanks/healers and dps minimums or ranges", () => {
        expect(limitFor("tank", 3)).toEqual({ min: 3, max: 3 });
        expect(limitFor("melee", 5)).toEqual({ min: 5, max: null });
        expect(limitFor("melee", 0)).toEqual({ min: 0, max: null });
        expect(limitFor("ranged", { min: 4, max: 2 })).toEqual({ min: 4, max: 4 });
        expect(limitFor("ranged", { min: 2, max: null })).toEqual({ min: 2, max: null });
    });

    it("derives fairness from the latest nights of each raider", () => {
        const map = fairnessMap([
            { eventId: "n2", startTime: 2, placed: ["a"], bench: ["b"] },
            { eventId: "n1", startTime: 1, placed: ["b"], bench: ["a", "c"] },
            { eventId: "now", startTime: 3, placed: [], bench: ["a"] },
        ], new Set(["now"]));
        expect(map.get("a")).toMatchObject({ last: "placed", benchCount: 1, nights: 2 });
        expect(map.get("b")).toMatchObject({ last: "bench", benchCount: 1 });
        expect(map.get("b").priority).toBeGreaterThan(map.get("a").priority);
        expect(map.get("c").priority).toBeGreaterThan(0);
    });

    describe("group buffs", () => {
        function groupValue(specs) {
            const signups = specs.map((spec, i) => su(`u${i}`, spec));
            const model = buildModel({ events: [{ id: "e", size: 5, composition: {} }], signups }, score.resolveWeights());
            const members = model.cands.map((c) => ({ cand: c, opt: c.options[0] }));
            const credit = [];
            return { value: score.groupBuffValue(model, members, credit), credit };
        }

        it("counts one air totem per shaman", () => {
            const one = groupValue(["Shaman-Enhancement", "Rogue-Combat", "Mage-Fire"]);
            const air = one.credit.filter((c) => c.buff.slot === "air");
            expect(air).toHaveLength(1);
            const two = groupValue(["Shaman-Enhancement", "Shaman-Elemental", "Rogue-Combat", "Mage-Fire", "Warlock-Destruction"]);
            const byShaman = Object.fromEntries(two.credit.filter((c) => c.buff.slot === "air").map((c) => [c.member.opt.spec, c.buff.key]));
            expect(byShaman).toEqual({ "Shaman-Enhancement": "windfury", "Shaman-Elemental": "wrathOfAir" });
            expect(two.value).toBeGreaterThan(one.value);
        });

        it("counts a buff only once per group", () => {
            const one = groupValue(["Druid-Balance", "Mage-Fire"]);
            const two = groupValue(["Druid-Balance", "Druid-Balance", "Mage-Fire"]);
            const moonkin = (r) => r.credit.filter((c) => c.buff.key === "moonkinAura");
            expect(moonkin(one)).toHaveLength(1);
            expect(moonkin(two)).toHaveLength(1);
        });

        it("prefers Mana Spring for casters over the universal Healing Stream", () => {
            const r = groupValue(["Shaman-Restoration", "Mage-Fire", "Warlock-Destruction", "Priest-Holy"]);
            const water = r.credit.filter((c) => c.buff.slot === "water").map((c) => c.buff.key);
            expect(water[0]).toBe("manaSpring");
        });
    });

    describe("raid buffs", () => {
        const there = (specs, requiredBuffs = [], versionId = "forever") => {
            const model = buildModel({ versionId, events: [{ id: "e", size: 10, composition: {}, requiredBuffs }], signups: specs.map((spec, i) => su(`u${i}`, spec)) }, score.resolveWeights());
            const facts = score.makeScorer(model).breakdown(Int32Array.from(specs.map(() => 0)), Int32Array.from(specs.map(() => 0)));
            return model.raidBuffs.filter((b) => facts.events[0].raid[b.idx] === 1).map((b) => b.key);
        };

        it("needs two shamans for Windfury and Grace of Air where both are raid-wide (Forever)", () => {
            expect(there(["Shaman-Enhancement"])).toEqual(["windfury", "strengthOfEarth"]);
            expect(there(["Shaman-Enhancement", "Shaman-Elemental"])).toEqual(["windfury", "graceOfAir", "strengthOfEarth"]);
        });

        it("lets the one shaman bring the required air totem", () => {
            expect(there(["Shaman-Enhancement"], ["graceOfAir"])).toEqual(["graceOfAir", "strengthOfEarth"]);
        });

        it("counts a buff brought twice once", () => {
            expect(there(["Mage-Fire", "Mage-Frost", "Mage-Arcane"])).toEqual(["intellect"]);
        });
    });

    it("scores a broken hard rule as -Infinity", () => {
        const signups = [su("a", "Warrior-Protection"), su("b", "Paladin-Protection")];
        const model = buildModel({ events: [{ id: "e", size: 5, composition: { tank: 1, healer: 0 } }], signups }, score.resolveWeights());
        const scorer = score.makeScorer(model);
        expect(scorer.evaluate(Int32Array.from([0, -1]), Int32Array.from([0, -1]))).toBeGreaterThan(0);
        expect(scorer.evaluate(Int32Array.from([0, 0]), Int32Array.from([0, 0]))).toBe(-Infinity);
        expect(scorer.breakdown(Int32Array.from([0, 0]), Int32Array.from([0, 0]))).toBeNull();
    });
});
