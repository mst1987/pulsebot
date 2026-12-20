// The WoW Forever raid loot table: boss names of the rule set, strict separation
// from TBC's table, and the boss rules for exporter rows.
const foreverLoot = require("../../../../src/config/data/forever/foreverLoot");
const tbcContent = require("../../../../src/config/data/tbcContent");
const raw = require("../../../../src/config/data/forever/foreverRaidLoot.json");
const { rulesFor } = require("../../../../src/config/gameVersions");

const forever = rulesFor("forever");

describe("config/data/forever/foreverLoot", () => {
    describe("the data file", () => {
        it("has its sources and a research date", () => {
            expect(raw.about).toEqual(expect.any(String));
            expect(raw.researchedAt).toMatch(/^\d{4}-\d{2}-\d{2}/);
            expect(raw.sources.length).toBeGreaterThan(0);
            expect(foreverLoot.ABOUT.sources).toEqual(raw.sources);
        });

        it("names only raids and bosses of forever.js (Umbrinoth is the one known extra)", () => {
            const extra = [];
            for (const contentId of foreverLoot.raidIds()) {
                const inst = forever.instances.find((i) => i.id === contentId);
                expect(inst).toBeTruthy();
                for (const boss of foreverLoot.bossesOf(contentId)) {
                    if (!foreverLoot.NON_BOSSES.includes(boss.name) && !inst.bosses.includes(boss.name)) extra.push(boss.name);
                }
            }
            expect(extra).toEqual(["Umbrinoth"]);
        });

        it("lists the bosses in the rule set's kill order, then Trash, then the nameless bucket", () => {
            for (const contentId of foreverLoot.raidIds()) {
                const inst = forever.instances.find((i) => i.id === contentId);
                const names = foreverLoot.bossesOf(contentId).map((b) => b.name);
                const known = names.filter((n) => inst.bosses.includes(n));
                expect(known).toEqual(inst.bosses.filter((b) => known.includes(b)));
                const trash = names.indexOf("Trash");
                if (trash >= 0) expect(names.slice(trash + 1).every((n) => n === "")).toBe(true);
            }
        });

        it("gives every item an id, a name, a quality and its evidence", () => {
            for (const contentId of foreverLoot.raidIds()) {
                for (const it of foreverLoot.itemsOf(contentId)) {
                    expect(Number.isInteger(it.id)).toBe(true);
                    expect(it.name).toEqual(expect.any(String));
                    expect(Number.isInteger(it.quality)).toBe(true);
                    expect(it.confirmedBy.length).toBeGreaterThan(0);
                    // one source only = flagged
                    if (it.confirmedBy.length === 1) expect(it.uncertain).toBe(true);
                }
            }
        });
    });

    describe("separation from TBC", () => {
        it("shares no item id with TBC's table", () => {
            for (const contentId of foreverLoot.raidIds()) {
                for (const it of foreverLoot.itemsOf(contentId)) expect(tbcContent.sourceForItem(it.id)).toBeNull();
            }
        });

        it("knows no TBC item", () => {
            // Attumen's first drop and a Hyjal (TBC) item
            for (const id of [23809, 30280]) {
                expect(foreverLoot.sourceForItem(id)).toBeNull();
                expect(foreverLoot.contentForLoot({ itemId: id, boss: "Rage Winterchill" })).toBeNull();
            }
        });
    });

    describe("sourceForItem", () => {
        it("names the one boss that drops an item", () => {
            expect(foreverLoot.sourceForItem(278206)).toEqual({ content: "forever-hyjal", boss: "Bandalar, Summit Guardian" });
            expect(foreverLoot.sourceForItem(279033)).toEqual({ content: "forever-ony", boss: "Onyxia" });
        });

        it("names no boss for an item two bosses list", () => {
            expect(foreverLoot.sourcesForItem(278943).map((s) => s.boss)).toEqual(["Del'lynar Songwood", "Sonya Darkhollow"]);
            expect(foreverLoot.sourceForItem(278943)).toEqual({ content: "forever-barrow", boss: "" });
            expect(foreverLoot.sourceForItem(278411)).toEqual({ content: "forever-hyjal", boss: "" });
        });
    });

    describe("contentForLoot", () => {
        it("lets the table win over a wrong or missing exporter boss", () => {
            const wanted = { contentId: "forever-hyjal", boss: "Bandalar, Summit Guardian" };
            expect(foreverLoot.contentForLoot({ itemId: 278206, boss: "The Wild King" })).toEqual(wanted);
            expect(foreverLoot.contentForLoot({ itemId: 278206, boss: "" })).toEqual(wanted);
            expect(foreverLoot.contentForLoot({ itemId: "278206" })).toEqual(wanted);
        });

        it("keeps the exporter boss of a double-boss item when it is one of them, in the table's spelling", () => {
            expect(foreverLoot.contentForLoot({ itemId: 278943, boss: "Sonya Darkhallow" })).toEqual({ contentId: "forever-barrow", boss: "Sonya Darkhollow" });
            expect(foreverLoot.contentForLoot({ itemId: 278411, boss: "Council of Thorns" })).toEqual({ contentId: "forever-hyjal", boss: "Council of Thorns" });
        });

        it("drops an exporter boss that is none of the listed ones", () => {
            expect(foreverLoot.contentForLoot({ itemId: 278943, boss: "The Wild King" })).toEqual({ contentId: "forever-barrow", boss: "" });
            expect(foreverLoot.contentForLoot({ itemId: 278411, boss: "" })).toEqual({ contentId: "forever-hyjal", boss: "" });
        });

        it("keeps the exporter boss for an item only the nameless bucket lists", () => {
            expect(foreverLoot.contentForLoot({ itemId: 278452, boss: "Elder Minderel" })).toEqual({ contentId: "forever-hyjal", boss: "Elder Minderel" });
        });

        it("returns null for an empty row", () => {
            expect(foreverLoot.contentForLoot(null)).toBeNull();
        });
    });

    describe("bossOrder / itemMeta", () => {
        it("sorts bosses by the table, unknown names before Trash and the nameless bucket", () => {
            expect(foreverLoot.bossOrder("forever-barrow", "Chillhowl")).toBe(0);
            expect(foreverLoot.bossOrder("forever-barrow", "Nobody")).toBe(999);
            expect(foreverLoot.bossOrder("forever-ony", "Trash")).toBe(1000);
            expect(foreverLoot.bossOrder("forever-ony", "")).toBe(1001);
            expect(foreverLoot.bossesOf("nope")).toEqual([]);
        });

        it("describes an item of the table", () => {
            expect(foreverLoot.itemMeta(278206)).toMatchObject({ name: "Dreamcaller's Visage", quality: 4 });
            expect(foreverLoot.itemMeta(1)).toBeNull();
        });
    });
});
