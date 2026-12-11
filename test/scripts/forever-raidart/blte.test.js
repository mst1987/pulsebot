// scripts/forever-raidart/blte.js: plain, zlib and encrypted chunks, missing keys.
const zlib = require("zlib");
const { decodeBlte, keyNameHex, chunksOf } = require("../../../scripts/forever-raidart/blte");
const { blte, plainChunk, encryptedChunk } = require("./fixtures");

const KEY_NAME = "0011223344556677";
const KEY = Buffer.from("000102030405060708090a0b0c0d0e0f", "hex");

describe("keyNameHex", () => {
    it("reads the 8 name bytes as a little-endian number", () => {
        expect(keyNameHex(Buffer.from("7766554433221100", "hex"))).toBe(KEY_NAME);
    });
});

describe("decodeBlte", () => {
    it("decodes a headerless plain file", () => {
        const buf = blte([{ data: plainChunk(Buffer.from("hallo")) }], { headerless: true });
        expect(decodeBlte(buf)).toEqual({ data: Buffer.from("hallo"), missing: [], used: [] });
    });

    it("joins plain and zlib chunks", () => {
        const z = Buffer.concat([Buffer.from("Z"), zlib.deflateSync(Buffer.from("welt"))]);
        const buf = blte([{ data: plainChunk(Buffer.from("hallo ")), size: 6 }, { data: z, size: 4 }]);
        expect(decodeBlte(buf).data.toString()).toBe("hallo welt");
    });

    it("decrypts an encrypted chunk with its index in the nonce", () => {
        const buf = blte([
            { data: plainChunk(Buffer.from("ab")), size: 2 },
            { data: encryptedChunk(plainChunk(Buffer.from("geheim")), KEY_NAME, KEY, { index: 1 }), size: 6 },
        ]);
        const out = decodeBlte(buf, { keys: new Map([[KEY_NAME, KEY]]) });
        expect(out.data.toString()).toBe("abgeheim");
        expect(out.used).toEqual([KEY_NAME]);
    });

    it("throws on a missing key, or zero-fills and reports it with missingKey zero", () => {
        const buf = blte([{ data: encryptedChunk(plainChunk(Buffer.from("geheim")), KEY_NAME, KEY), size: 6 }]);
        expect(() => decodeBlte(buf)).toThrow(`Schlüssel ${KEY_NAME} fehlt`);
        expect(decodeBlte(buf, { missingKey: "zero" })).toEqual({ data: Buffer.alloc(6), missing: [{ chunk: 0, key: KEY_NAME }], used: [] });
    });

    it("cannot zero-fill a headerless encrypted file (size unknown)", () => {
        const buf = blte([{ data: encryptedChunk(plainChunk(Buffer.from("x")), KEY_NAME, KEY) }], { headerless: true });
        expect(() => decodeBlte(buf, { missingKey: "zero" })).toThrow("ohne bekannte Größe");
    });

    it("rejects unknown chunk modes, ciphers and broken containers", () => {
        expect(() => decodeBlte(blte([{ data: Buffer.from("Qx"), size: 1 }]))).toThrow("unbekannter Chunk-Typ 'Q'");
        const arc4 = encryptedChunk(plainChunk(Buffer.from("x")), KEY_NAME, KEY);
        arc4[1 + 1 + 8 + 1 + 4] = "A".charCodeAt(0);
        expect(() => decodeBlte(blte([{ data: arc4, size: 1 }]))).toThrow("Verschlüsselung 'A'");
        expect(() => chunksOf(Buffer.from("NOPE1234"))).toThrow("Kopf fehlt");
        const cut = blte([{ data: plainChunk(Buffer.from("abc")), size: 3 }]);
        expect(() => chunksOf(cut.subarray(0, cut.length - 1))).toThrow("abgeschnitten");
    });
});
