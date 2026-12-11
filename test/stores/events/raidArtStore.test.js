// Own raid pictures per instance: known ids only, JPEG/PNG by their bytes,
// size limit, replace across types, index survives a fresh start.
const fs = require("fs");
const path = require("path");
const store = require("../../../src/stores/events/raidArtStore");
const { tempStoreFile } = require("../../helpers/tempStore");

const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 1)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 2)]);
const GIF = Buffer.from("GIF89a-not-allowed-here");

let dir;
beforeEach(() => {
    dir = path.dirname(tempStoreFile("x"));
    store.useDir(dir);
});
afterAll(() => store.useDir());

describe("raidArtStore", () => {
    it("knows only instance ids of the rule sets", () => {
        expect(store.isArtId("forever-barrow")).toBe(true);
        expect(store.isArtId("bt")).toBe(true);
        expect(store.isArtId("nope")).toBe(false);
        expect(store.isArtId("../bt")).toBe(false);
        expect(store.isArtId("BT")).toBe(false);
        expect(store.isArtId("")).toBe(false);
    });

    it("sniffs JPEG and PNG by their first bytes", () => {
        expect(store.sniffArt(JPG).mime).toBe("image/jpeg");
        expect(store.sniffArt(PNG).mime).toBe("image/png");
        expect(store.sniffArt(GIF)).toBeNull();
        expect(store.sniffArt("text")).toBeNull();
    });

    it("refuses unknown ids, empty, too large and foreign files", () => {
        expect(store.saveArt("nope", JPG)).toMatchObject({ code: "invalid" });
        expect(store.saveArt("../../etc", JPG)).toMatchObject({ code: "invalid" });
        expect(store.saveArt("bt", Buffer.alloc(0))).toMatchObject({ code: "invalid" });
        expect(store.saveArt("bt", GIF)).toMatchObject({ code: "invalid" });
        const big = Buffer.concat([JPG, Buffer.alloc(store.MAX_BYTES)]);
        expect(store.saveArt("bt", big)).toMatchObject({ code: "too_large" });
        expect(fs.readdirSync(dir)).toEqual([]);
    });

    it("stores, reads, replaces across types and deletes a picture", () => {
        expect(store.artVersion("forever-barrow")).toBe(0);
        expect(store.readArt("forever-barrow")).toBeNull();
        const saved = store.saveArt("forever-barrow", JPG);
        expect(saved).toMatchObject({ ok: true, mime: "image/jpeg" });
        expect(store.artVersion("forever-barrow")).toBe(saved.mtime);
        expect(store.readArt("forever-barrow")).toMatchObject({ mime: "image/jpeg", mtime: saved.mtime });
        expect(store.readArt("forever-barrow").buffer.equals(JPG)).toBe(true);

        expect(store.saveArt("forever-barrow", PNG)).toMatchObject({ ok: true, mime: "image/png" });
        expect(fs.readdirSync(dir)).toEqual(["forever-barrow.png"]);
        expect(store.readArt("forever-barrow").mime).toBe("image/png");
        expect(store.listArt()).toEqual({ "forever-barrow": expect.any(Number) });

        expect(store.deleteArt("forever-barrow")).toBe(true);
        expect(store.deleteArt("forever-barrow")).toBe(false);
        expect(store.artVersion("forever-barrow")).toBe(0);
        expect(store.listArt()).toEqual({});
        expect(store.deleteArt("nope")).toBe(false);
    });

    it("keeps the old picture of the other type when the new one cannot be put in place", () => {
        store.saveArt("bt", JPG);
        const rename = jest.spyOn(fs, "renameSync").mockImplementationOnce(() => { throw new Error("EPERM"); });
        try {
            expect(() => store.saveArt("bt", PNG)).toThrow("EPERM");
        } finally {
            rename.mockRestore();
        }
        expect(fs.existsSync(path.join(dir, "bt.jpg"))).toBe(true);
        expect(store.readArt("bt").mime).toBe("image/jpeg");
    });

    it("reads the folder again after a restart and skips stray files", () => {
        store.saveArt("bt", JPG);
        fs.writeFileSync(path.join(dir, "nope.jpg"), JPG);
        fs.writeFileSync(path.join(dir, "notes.txt"), "x");
        store.useDir(dir);
        expect(store.artVersion("bt")).toBeGreaterThan(0);
        expect(store.listArt()).toEqual({ bt: expect.any(Number) });
        expect(store.readArt("nope")).toBeNull();
    });

    it("forgets a picture whose file vanished behind its back", () => {
        store.saveArt("bt", JPG);
        fs.rmSync(path.join(dir, "bt.jpg"));
        expect(store.readArt("bt")).toBeNull();
        expect(store.artVersion("bt")).toBe(0);
    });

    it("has nothing when the folder does not exist", () => {
        store.useDir(path.join(dir, "missing"));
        expect(store.listArt()).toEqual({});
    });
});
