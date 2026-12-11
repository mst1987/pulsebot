// scripts/forever-raidart/tactKeys.js: keys from TactKey/TactKeyLookup rows, overlaid with the hotfix cache.
const { collectKeys, TABLE } = require("../../../scripts/forever-raidart/tactKeys");
const { readAdb } = require("../../../scripts/forever-items/adb");
const { xfth } = require("../forever-items/fixtures");
const { nameBytes } = require("./fixtures");

const key = (byte) => Buffer.alloc(16, byte);

describe("collectKeys", () => {
    it("pairs key and name rows by id and skips rows without a partner", () => {
        const keys = collectKeys({
            keyRows: new Map([[1, [[...key(1)]]], [2, [[...key(2)]]], [3, [[1, 2, 3]]]]),
            lookupRows: new Map([[1, [[...nameBytes("00000000000000aa")]]], [3, [[...nameBytes("00000000000000cc")]]]]),
        });
        expect([...keys]).toEqual([["00000000000000AA", key(1)]]);
    });

    it("lets the hotfix cache add, replace and delete keys (latest push wins)", () => {
        const adb = readAdb(xfth([
            { table: TABLE.TactKey, id: 1, data: key(9), push: 1 },
            { table: TABLE.TactKey, id: 1, status: 2, push: 2 }, // deleted again
            { table: TABLE.TactKey, id: 2, data: Buffer.concat([key(7), Buffer.from([0xee])]) },
            { table: TABLE.TactKeyLookup, id: 2, data: nameBytes("00000000000000bb") },
            { table: TABLE.TactKey, id: 4, data: Buffer.alloc(3) }, // too short: ignored
        ])).entries;
        const keys = collectKeys({
            keyRows: new Map([[1, [[...key(1)]]], [4, [[...key(4)]]]]),
            lookupRows: new Map([[1, [[...nameBytes("00000000000000aa")]]], [4, [[...nameBytes("00000000000000dd")]]]]),
            adbEntries: adb,
        });
        expect(keys.has("00000000000000AA")).toBe(false);
        expect(keys.get("00000000000000BB")).toEqual(key(7));
        expect(keys.get("00000000000000DD")).toEqual(key(4));
    });

    it("returns an empty map without input", () => {
        expect(collectKeys().size).toBe(0);
    });
});
