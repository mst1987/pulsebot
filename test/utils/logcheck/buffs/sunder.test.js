const { analyzeSunder } = require("../../../../src/utils/logcheck/buffs/sunder");
const { makeWcl: wclDouble } = require("../../../factories/wcl");

const fights = { end: 300 };
const idToPlayer = {
    1: { name: "Warri", type: "Warrior" },
    2: { name: "Pala", type: "Paladin" },
};

const makeWcl = (events) => wclDouble({ getAllEvents: jest.fn(async () => events) });

describe("logcheck/sunder analyzeSunder", () => {
    test("counts applications and how many landed below 5 stacks", async () => {
        const wcl = makeWcl([
            { type: "applydebuff", sourceID: 1, stack: 1 },        // below 5
            { type: "applydebuffstack", sourceID: 1, stack: 3 },   // below 5
            { type: "applydebuffstack", sourceID: 1, stack: 5 },   // at cap
            { type: "refreshdebuff", sourceID: 1, stack: 5 },      // at cap
            { type: "removedebuff", sourceID: 1, stack: 5 },       // ignored type
        ]);
        const rows = await analyzeSunder(wcl, "rep", fights, idToPlayer);
        expect(rows).toEqual([{ name: "Warri", type: "Warrior", total: 4, below5: 2 }]);
    });

    test("applydebuff without a stack field defaults to 1 (below 5)", async () => {
        const wcl = makeWcl([{ type: "applydebuff", sourceID: 2 }]);
        const rows = await analyzeSunder(wcl, "rep", fights, idToPlayer);
        expect(rows[0]).toEqual({ name: "Pala", type: "Paladin", total: 1, below5: 1 });
    });

    test("ignores events from unknown sources and pets, sorts by total", async () => {
        const wcl = makeWcl([
            { type: "applydebuff", sourceID: 1, stack: 1 },
            { type: "applydebuff", sourceID: 2, stack: 1 },
            { type: "applydebuff", sourceID: 2, stack: 2 },
            { type: "applydebuff", sourceID: 99, stack: 1 },  // unknown -> dropped
            { type: "applydebuff", stack: 1 },                 // no sourceID -> dropped
        ]);
        const rows = await analyzeSunder(wcl, "rep", fights, idToPlayer);
        expect(rows.map((r) => r.name)).toEqual(["Pala", "Warri"]);
        expect(rows[0].total).toBe(2);
    });

    describe("refreshes without a stack count (WoW Forever)", () => {
        // the shape of a real Forever log: refreshes carry no stack, two targets at once
        const events = [
            { type: "applydebuff", sourceID: 1, targetID: 10, targetInstance: 1 },
            { type: "applydebuffstack", sourceID: 1, targetID: 10, targetInstance: 1, stack: 5 },
            { type: "applydebuff", sourceID: 2, targetID: 10, targetInstance: 2 },
            { type: "refreshdebuff", sourceID: 1, targetID: 10, targetInstance: 1 },   // at 5
            { type: "refreshdebuff", sourceID: 2, targetID: 10, targetInstance: 2 },   // at 1
            { type: "removedebuff", targetID: 10, targetInstance: 1 },
            { type: "refreshdebuff", sourceID: 1, targetID: 10, targetInstance: 1 },   // gone: 1
        ];

        test("count at the stack the target holds with refreshKeepsStack", async () => {
            const rows = await analyzeSunder(makeWcl(events), "rep", fights, idToPlayer, { refreshKeepsStack: true });
            expect(rows).toEqual([
                { name: "Warri", type: "Warrior", total: 4, below5: 2 },
                { name: "Pala", type: "Paladin", total: 2, below5: 2 },
            ]);
        });

        test("count as stack 1 without the flag, as before", async () => {
            const rows = await analyzeSunder(makeWcl(events), "rep", fights, idToPlayer);
            expect(rows[0]).toEqual({ name: "Warri", type: "Warrior", total: 4, below5: 3 });
        });

        test("a stack from a source outside the raid still counts for the target", async () => {
            const rows = await analyzeSunder(makeWcl([
                { type: "applydebuffstack", sourceID: 99, targetID: 10, stack: 5 },
                { type: "refreshdebuff", sourceID: 1, targetID: 10 },
            ]), "rep", fights, idToPlayer, { refreshKeepsStack: true });
            expect(rows).toEqual([{ name: "Warri", type: "Warrior", total: 1, below5: 0 }]);
        });
    });

    describe("stack-ups logged twice (WoW Forever)", () => {
        // a real Forever log: each stack-up to 3, 4 and 5 comes with a refresh of the same
        // time, source and target; stack 2 and the first apply never do
        const hit = (timestamp, type, stack) => ({ timestamp, type, sourceID: 1, targetID: 10, targetInstance: 1, ...(stack ? { stack } : {}) });
        const events = [
            hit(1000, "applydebuff"),
            hit(2500, "applydebuffstack", 2),
            hit(4000, "applydebuffstack", 3), hit(4000, "refreshdebuff"),
            hit(5500, "applydebuffstack", 4), hit(5500, "refreshdebuff"),
            hit(7000, "applydebuffstack", 5), hit(7000, "refreshdebuff"),
            hit(8500, "refreshdebuff"), // a real refresh at 5
        ];
        const forever = { refreshKeepsStack: true, skipPairedRefresh: true };

        test("count the stack-up once with skipPairedRefresh", async () => {
            const rows = await analyzeSunder(makeWcl(events), "rep", fights, idToPlayer, forever);
            expect(rows).toEqual([{ name: "Warri", type: "Warrior", total: 6, below5: 4 }]);
        });

        test("count the pair twice without it, as TBC does", async () => {
            const rows = await analyzeSunder(makeWcl(events), "rep", fights, idToPlayer, { refreshKeepsStack: true });
            expect(rows[0].total).toBe(9);
        });

        test("keep a refresh at the same time on another target or from another source", async () => {
            const rows = await analyzeSunder(makeWcl([
                hit(4000, "applydebuffstack", 3),
                { ...hit(4000, "refreshdebuff"), targetInstance: 2 },
                { ...hit(4000, "refreshdebuff"), sourceID: 2 },
                hit(4001, "refreshdebuff"),
            ]), "rep", fights, idToPlayer, forever);
            expect(rows.reduce((n, r) => n + r.total, 0)).toBe(4);
        });

        test("keep a refresh after a refresh", async () => {
            const rows = await analyzeSunder(makeWcl([hit(4000, "refreshdebuff"), hit(4000, "refreshdebuff")]), "rep", fights, idToPlayer, forever);
            expect(rows[0].total).toBe(2);
        });
    });

    describe("credit the caster (WoW Forever)", () => {
        // the debuff events name the owner of the stack (1); player 2 cast the second Sunder
        const debuffs = [
            { timestamp: 1000, type: "applydebuff", sourceID: 1, targetID: 10 },
            { timestamp: 2504, type: "applydebuffstack", sourceID: 1, targetID: 10, stack: 2 },
            { timestamp: 4000, type: "applydebuffstack", sourceID: 1, targetID: 10, stack: 3 },
            { timestamp: 9000, type: "applydebuff", sourceID: 1, targetID: 11 },
        ];
        const casts = [
            { timestamp: 1000, type: "cast", sourceID: 1, targetID: 10 },
            { timestamp: 2500, type: "cast", sourceID: 2, targetID: 10 },
            { timestamp: 3000, type: "cast", sourceID: 2, targetID: 10 }, // dodged: no debuff event
            { timestamp: 3999, type: "begincast", sourceID: 2, targetID: 10 },
            { timestamp: 4000, type: "cast", sourceID: 1, targetID: 10 },
        ];
        const wclWith = () => wclDouble({ getAllEvents: jest.fn(async (r, view) => (view === "casts" ? casts : debuffs)) });

        test("gives each application to the player of its cast, else to the debuff's source", async () => {
            const wcl = wclWith();
            const rows = await analyzeSunder(wcl, "rep", fights, idToPlayer, { creditCaster: true });
            expect(rows).toEqual([
                { name: "Warri", type: "Warrior", total: 3, below5: 3 },
                { name: "Pala", type: "Paladin", total: 1, below5: 1 },
            ]);
            expect(wcl.getAllEvents).toHaveBeenCalledWith("rep", "casts", 0, 300, { filter: "ability.name=\"Sunder Armor\"" });
        });

        test("asks for no casts without the flag", async () => {
            const wcl = wclWith();
            const rows = await analyzeSunder(wcl, "rep", fights, idToPlayer);
            expect(rows).toEqual([{ name: "Warri", type: "Warrior", total: 4, below5: 4 }]);
            expect(wcl.getAllEvents).toHaveBeenCalledTimes(1);
        });

        test("a failing casts query falls back to the debuff's source", async () => {
            const wcl = wclDouble({ getAllEvents: jest.fn(async (r, view) => { if (view === "casts") throw new Error("fail"); return debuffs; }) });
            const rows = await analyzeSunder(wcl, "rep", fights, idToPlayer, { creditCaster: true });
            expect(rows).toEqual([{ name: "Warri", type: "Warrior", total: 4, below5: 4 }]);
        });

        test("credits the latest cast before the debuff, not an earlier parried one", async () => {
            const wcl = wclDouble({
                getAllEvents: jest.fn(async (r, view) => (view === "casts"
                    ? [
                        { timestamp: 5000, type: "cast", sourceID: 2, targetID: 10 }, // parried
                        { timestamp: 5010, type: "cast", sourceID: 1, targetID: 10 },
                    ]
                    : [{ timestamp: 5011, type: "applydebuff", sourceID: 2, targetID: 10 }])),
            });
            const rows = await analyzeSunder(wcl, "rep", fights, idToPlayer, { creditCaster: true });
            expect(rows).toEqual([{ name: "Warri", type: "Warrior", total: 1, below5: 1 }]);
        });

        test("credits the tank's cast 30 ms after a parried one", async () => {
            const wcl = wclDouble({
                getAllEvents: jest.fn(async (r, view) => (view === "casts"
                    ? [
                        { timestamp: 5000, type: "cast", sourceID: 2, targetID: 10 }, // parried
                        { timestamp: 5030, type: "cast", sourceID: 1, targetID: 10 },
                    ]
                    : [{ timestamp: 5031, type: "applydebuff", sourceID: 2, targetID: 10 }])),
            });
            const rows = await analyzeSunder(wcl, "rep", fights, idToPlayer, { creditCaster: true });
            expect(rows).toEqual([{ name: "Warri", type: "Warrior", total: 1, below5: 1 }]);
        });

        test("a cast more than 20 ms before the debuff is not its cast", async () => {
            const wcl = wclDouble({
                getAllEvents: jest.fn(async (r, view) => (view === "casts"
                    ? [{ timestamp: 5000, type: "cast", sourceID: 2, targetID: 10 }]
                    : [{ timestamp: 5021, type: "applydebuff", sourceID: 1, targetID: 10 }])),
            });
            const rows = await analyzeSunder(wcl, "rep", fights, idToPlayer, { creditCaster: true });
            expect(rows).toEqual([{ name: "Warri", type: "Warrior", total: 1, below5: 1 }]);
        });
    });

    test("no matching events returns null", async () => {
        expect(await analyzeSunder(makeWcl([]), "rep", fights, idToPlayer)).toBeNull();
    });

    test("API error returns null", async () => {
        const wcl = wclDouble({ getAllEvents: jest.fn(async () => { throw new Error("fail"); }) });
        expect(await analyzeSunder(wcl, "rep", fights, idToPlayer)).toBeNull();
    });
});
