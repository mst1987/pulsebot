// scripts/forever-raidart/salsa20.js: the ECRYPT test vector and the XOR round trip.
const { salsa20 } = require("../../../scripts/forever-raidart/salsa20");

describe("salsa20", () => {
    it("matches the ECRYPT vector (128-bit key 80 00.., IV 0, set 1 vector 0)", () => {
        const key = Buffer.alloc(16);
        key[0] = 0x80;
        const stream = salsa20(key, Buffer.alloc(8), Buffer.alloc(64));
        expect(stream.toString("hex").toUpperCase()).toBe(
            "4DFA5E481DA23EA09A31022050859936DA52FCEE218005164F267CB65F5CFD7F"
            + "2B4F97E0FF16924A52DF269515110A07F9E460BC65EF95DA58F740B7D1DBB0AA",
        );
    });

    it("decrypts what it encrypted, over several blocks and with a 32-byte key", () => {
        const key = Buffer.from("00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff", "hex");
        const nonce = Buffer.from("0102030405060708", "hex");
        const plain = Buffer.from("a".repeat(200));
        const cipher = salsa20(key, nonce, plain);
        expect(cipher.equals(plain)).toBe(false);
        expect(salsa20(key, nonce, cipher).equals(plain)).toBe(true);
    });

    it("rejects wrong key and nonce sizes", () => {
        expect(() => salsa20(Buffer.alloc(8), Buffer.alloc(8), Buffer.alloc(1))).toThrow("Schlüssel");
        expect(() => salsa20(Buffer.alloc(16), Buffer.alloc(4), Buffer.alloc(1))).toThrow("Nonce");
    });
});
