// scripts/forever-raidart/db2.js: WDC5 storage types, id list, copy table, encrypted sections and the limits.
const { parseDb2, readBits, STORAGE } = require("../../../scripts/forever-raidart/db2");
const { keyNameHex } = require("../../../scripts/forever-raidart/blte");
const { wdc5, plainTable } = require("./fixtures");

/** Writes `values` ([[offsetBits, bits, value]]) into a little-endian bit record of `size` bytes. */
function bitRecord(size, values) {
    const rec = Buffer.alloc(size);
    for (const [offset, bits, value] of values) {
        for (let i = 0; i < bits; i++) if ((value >>> i) & 1) rec[(offset + i) >> 3] |= 1 << ((offset + i) & 7);
    }
    return rec;
}

function u32s(...values) {
    const buf = Buffer.alloc(values.length * 4);
    values.forEach((v, i) => buf.writeUInt32LE(v, i * 4));
    return buf;
}

describe("readBits", () => {
    it("reads across byte borders", () => {
        expect(readBits(Buffer.from([0b10000000, 0b00000001]), 7, 2)).toBe(3);
        expect(readBits(Buffer.from([0xff, 0xff, 0xff, 0xff]), 0, 32)).toBe(0xffffffff);
    });
});

describe("parseDb2", () => {
    it("reads plain fields by the id list, wide fields as bytes", () => {
        const key = Buffer.from("00112233445566778899aabbccddeeff", "hex");
        const { rows, header } = parseDb2(plainTable([4, 16], [[7, [42, key]], [9, [5, Buffer.alloc(16)]]]));
        expect(header.recordCount).toBe(2);
        expect(rows.get(7)).toEqual([42, [...key]]);
        expect(rows.get(9)[0]).toBe(5);
    });

    it("decodes bitpacked, signed, pallet, pallet array and common data", () => {
        const fields = [
            { type: STORAGE.BITPACKED, offsetBits: 0, sizeBits: 5, v2: 5 },
            { type: STORAGE.BITPACKED_SIGNED, offsetBits: 5, sizeBits: 4, v2: 4 },
            { type: STORAGE.PALLET, offsetBits: 9, sizeBits: 2, v2: 2, additional: 8 },
            { type: STORAGE.PALLET_ARRAY, offsetBits: 11, sizeBits: 1, v2: 1, v3: 2, additional: 16 },
            { type: STORAGE.COMMON, offsetBits: 0, sizeBits: 0, v1: 5, additional: 8 },
        ];
        const records = [
            bitRecord(2, [[0, 5, 17], [5, 4, 13], [9, 2, 1], [11, 1, 1]]),
            bitRecord(2, [[0, 5, 3], [5, 4, 2], [9, 2, 0], [11, 1, 0]]),
        ];
        const buf = wdc5({
            fields,
            records,
            ids: [1, 2],
            pallet: u32s(111, 777, 10, 20, 30, 40),
            common: u32s(2, 99),
            copies: [[5, 1]],
        });
        const { rows } = parseDb2(buf);
        expect(rows.get(1)).toEqual([17, -3, 777, [30, 40], 5]);
        expect(rows.get(2)).toEqual([3, 2, 111, [10, 20], 99]);
        expect(rows.get(5)).toEqual(rows.get(1));
    });

    it("keeps inline ids and sets the new id in copied rows", () => {
        const fields = [{ type: STORAGE.NONE, offsetBits: 0, sizeBits: 32 }, { type: STORAGE.NONE, offsetBits: 32, sizeBits: 32 }];
        const { rows } = parseDb2(wdc5({ fields, records: [u32s(4, 50)], copies: [[8, 4], [9, 404]] }));
        expect(rows.get(4)).toEqual([4, 50]);
        expect(rows.get(8)).toEqual([8, 50]);
        expect(rows.has(9)).toBe(false);
    });

    it("refuses a table without id list when the caller needs one", () => {
        const fields = [{ type: STORAGE.NONE, offsetBits: 0, sizeBits: 32 }, { type: STORAGE.NONE, offsetBits: 32, sizeBits: 32 }];
        const inline = wdc5({ fields, records: [u32s(4, 50)] });
        expect(() => parseDb2(inline, { requireIdList: true })).toThrow("keine ID-Liste");
        const listed = wdc5({ fields, records: [u32s(50, 60)], ids: [4] });
        expect(parseDb2(listed, { requireIdList: true }).rows.get(4)).toEqual([50, 60]);
    });

    it("reports a still zero-filled encrypted section and reads a decrypted one", () => {
        const opts = { sectionKey: "0011223344556677" };
        const locked = parseDb2(plainTable([4], [[1, [5]]], { ...opts, zeroBody: true }), { keyName: keyNameHex });
        expect(locked.encrypted).toEqual([{ key: "0011223344556677", records: 1 }]);
        expect(locked.rows.size).toBe(0);
        const open = parseDb2(plainTable([4], [[1, [5]]], opts), { keyName: keyNameHex });
        expect(open.encrypted).toEqual([]);
        expect(open.rows.get(1)).toEqual([5]);
    });

    it("refuses other formats, offset maps and unknown storage types", () => {
        const other = Buffer.alloc(204);
        other.write("WDC3", 0, "latin1");
        expect(() => parseDb2(other)).toThrow("WDC3");
        expect(() => parseDb2(plainTable([4], [[1, [5]]], { flags: 1 }))).toThrow("Offset-Map");
        const odd = wdc5({ fields: [{ type: 9, offsetBits: 0, sizeBits: 8 }], records: [Buffer.alloc(4)], ids: [1] });
        expect(() => parseDb2(odd)).toThrow("Speichertyp 9");
    });
});
