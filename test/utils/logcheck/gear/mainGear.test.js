// The gear of most boss fights out of a whole raid's gear list (src/utils/logcheck/gear/mainGear.js).
const { withMainGear } = require("../../../../src/utils/logcheck/gear/mainGear");

const FIGHTS = { fights: [
    { id: 1, boss: 0, end_time: 50 }, { id: 2, boss: 11, end_time: 100 }, { id: 3, boss: 12, end_time: 200 }, { id: 4, boss: 13, end_time: 300 },
] };
const AMULET = { slot: 1, id: 19491, name: "Amulet", permanentEnchant: 904 };
const HORN = { slot: 1, id: 275736, name: "Horn" };
const HEAD = { slot: 0, id: 5, name: "Helm" };

const pull = (fight, neck, more = {}) => ({ type: "combatantinfo", fight, sourceID: 1, gear: [{ id: 5 }, neck], ...more });
const worn = (item) => ({ id: item.id, ...(item.permanentEnchant ? { permanentEnchant: item.permanentEnchant } : {}) });
const tableOf = (...gear) => ({ total: 1, entries: [{ id: 1, name: "Brokk", gear }, { id: 2, name: "Ayla", gear: [HEAD] }] });
const client = (events) => ({ getAllEvents: jest.fn(async () => events) });
const run = (wcl, table) => withMainGear(wcl, "AbC", FIGHTS, table);

afterEach(() => jest.restoreAllMocks());

describe("withMainGear", () => {
    it("keeps the item of most boss fights and leaves the table as it was", async () => {
        const table = tableOf(HEAD, HORN, AMULET);
        const out = await run(client([pull(2, worn(AMULET)), pull(3, worn(HORN)), pull(4, worn(AMULET))]), table);
        expect(out.entries[0].gear).toEqual([HEAD, AMULET]);
        expect(out.entries[1]).toBe(table.entries[1]);
        expect(table.entries[0].gear).toEqual([HEAD, HORN, AMULET]);
    });

    it("asks once, for the combatant info of the whole report, and not at all when nobody swapped", async () => {
        const wcl = client([]);
        await run(wcl, tableOf(HEAD, AMULET));
        expect(wcl.getAllEvents).not.toHaveBeenCalled();
        await run(wcl, tableOf(HORN, AMULET));
        expect(wcl.getAllEvents.mock.calls).toEqual([["AbC", "summary", 0, 300, { filter: "type=\"combatantinfo\"" }]]);
    });

    it("counts boss fights only; at a tie the item worn first stands", async () => {
        const out = await run(client([pull(1, worn(HORN)), pull(1, worn(HORN)), pull(2, worn(AMULET)), pull(3, worn(HORN))]), tableOf(HORN, AMULET));
        expect(out.entries[0].gear).toEqual([AMULET]);
    });

    it("takes the enchant of the last fight the item was worn in", async () => {
        const out = await run(client([pull(2, { id: 19491 }), pull(3, worn(AMULET)), pull(4, worn(HORN))]), tableOf(HORN, { slot: 1, id: 19491, name: "Amulet" }));
        expect(out.entries[0].gear).toEqual([AMULET]);
        const bare = await run(client([pull(2, worn(AMULET)), pull(3, { id: 19491 })]), tableOf(HORN, AMULET));
        expect(bare.entries[0].gear).toEqual([{ slot: 1, id: 19491, name: "Amulet" }]);
    });

    it("leaves a slot empty that was empty in most fights (a two-hander's off hand)", async () => {
        const events = [pull(2, { id: 0 }), pull(3, { id: 0 }), pull(4, worn(HORN))];
        expect((await run(client(events), tableOf(HEAD, HORN, AMULET))).entries[0].gear).toEqual([HEAD]);
        const empty = { slot: 1, id: 0 };
        expect((await run(client(events), tableOf(HEAD, { ...HEAD, id: 6 }, HORN, empty))).entries[0].gear).toEqual([HEAD, empty]);
    });

    it("keeps the first item where the events say nothing about the slot or name an unknown item", async () => {
        const ring = { slot: 10, id: 7 };
        const out = await run(client([pull(2, { id: 999 })]), tableOf(HORN, AMULET, ring, { slot: 10, id: 8 }));
        expect(out.entries[0].gear).toEqual([HORN, ring]);
    });

    it("keeps the gear as it was without an answer, without boss fights and without a table", async () => {
        jest.spyOn(console, "error").mockImplementation(() => {});
        const table = tableOf(HORN, AMULET);
        expect(await run({ getAllEvents: async () => { throw new Error("429"); } }, table)).toBe(table);
        expect(console.error).toHaveBeenCalledWith("main gear failed:", "429");
        expect((await run(client(null), table)).entries[0].gear).toEqual([HORN, AMULET]);
        expect(await withMainGear(client([]), "AbC", { fights: [{ id: 1, boss: 0 }] }, table)).toBe(table);
        expect(await run(client([]), null)).toBeNull();
    });
});
