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

    test("no matching events returns null", async () => {
        expect(await analyzeSunder(makeWcl([]), "rep", fights, idToPlayer)).toBeNull();
    });

    test("API error returns null", async () => {
        const wcl = wclDouble({ getAllEvents: jest.fn(async () => { throw new Error("fail"); }) });
        expect(await analyzeSunder(wcl, "rep", fights, idToPlayer)).toBeNull();
    });
});
