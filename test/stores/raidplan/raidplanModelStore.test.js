// The model sprites of the raid plan stage (docs/raidplan/models.md): keys and file names, the checked meta.json,
// save/list/read/delete and the index kept in memory.
const fs = require("fs");
const path = require("path");
const store = require("../../../src/stores/raidplan/raidplanModelStore");
const { tempStoreFile } = require("../../helpers/tempStore");

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 7)]);
const META = { key: "boss-3337", height: 4.12, dirs: 8, size: { width: 228, height: 256 }, foot: { x: 114, y: 214.5 }, standIn: true };
const metaBuffer = (meta = META) => Buffer.from(JSON.stringify(meta));

let dir;
beforeEach(() => {
    dir = path.dirname(tempStoreFile("x"));
    store.useDir(dir);
});
afterAll(() => store.useDir());

describe("stores/raidplan/raidplanModelStore", () => {
    it.each([
        ["boss-3337", true], ["mob-249823", true], ["display-130229", true],
        ["boss-0", false], ["npc-1", false], ["boss-", false], ["boss-1234567890", false], ["../boss-1", false], ["", false], [null, false],
    ])("knows the key %p: %p", (key, expected) => {
        expect(store.isModelKey(key)).toBe(expected);
    });

    it.each([
        ["0.png", true], ["7.png", true], ["meta.json", true],
        ["8.png", false], ["0.jpg", false], ["../0.png", false], ["meta.json.tmp", false], ["", false],
    ])("knows the file name %p: %p", (name, expected) => {
        expect(store.isModelFile(name)).toBe(expected);
    });

    describe("parseMeta", () => {
        it("keeps a valid meta as it came", () => {
            expect(store.parseMeta(JSON.stringify(META))).toEqual(META);
        });

        it("reads a meta saved with a byte order mark", () => {
            expect(store.parseMeta(`\uFEFF${JSON.stringify(META)}`)).toEqual(META);
        });

        it.each([
            ["no JSON", "{"],
            ["an array", "[]"],
            ["no height", JSON.stringify({ ...META, height: undefined })],
            ["a height of 0", JSON.stringify({ ...META, height: 0 })],
            ["nine directions", JSON.stringify({ ...META, dirs: 9 })],
            ["half a direction", JSON.stringify({ ...META, dirs: 1.5 })],
            ["no size", JSON.stringify({ ...META, size: null })],
            ["a broken size", JSON.stringify({ ...META, size: { width: 10.5, height: 256 } })],
            ["a foot outside the picture", JSON.stringify({ ...META, foot: { x: 300, y: 10 } })],
            ["no foot", JSON.stringify({ ...META, foot: undefined })],
        ])("refuses %s", (_label, text) => {
            expect(store.parseMeta(text)).toBeNull();
        });
    });

    it("lists only models with a valid meta, with what the stage reads", () => {
        expect(store.listModels()).toEqual({});
        expect(store.saveModelFile("boss-3337", "0.png", PNG)).toEqual({ ok: true, v: expect.any(Number) });
        // a picture without a meta is stored but not listed yet
        expect(store.listModels()).toEqual({});
        const saved = store.saveModelFile("boss-3337", "meta.json", metaBuffer());
        expect(saved.ok).toBe(true);
        expect(store.listModels()).toEqual({
            "boss-3337": { v: saved.v, height: 4.12, dirs: 8, size: { width: 228, height: 256 }, foot: { x: 114, y: 214.5 } },
        });
    });

    it("moves the version forward with every upload and keeps the meta on a new picture", () => {
        const first = store.saveModelFile("mob-249823", "meta.json", metaBuffer());
        const second = store.saveModelFile("mob-249823", "3.png", PNG);
        expect(second.v).toBeGreaterThan(first.v);
        expect(store.listModels()["mob-249823"]).toMatchObject({ v: second.v, height: 4.12 });
    });

    it("reads a stored file back and nothing outside the shapes", () => {
        store.saveModelFile("display-150", "2.png", PNG);
        expect(store.readModelFile("display-150", "2.png")).toEqual({ buffer: PNG, mtime: expect.any(Number) });
        expect(store.readModelFile("display-150", "3.png")).toBeNull();
        expect(store.readModelFile("../display-150", "2.png")).toBeNull();
        expect(store.readModelFile("display-150", "../2.png")).toBeNull();
    });

    it.each([
        ["a bad key", "x-1", "0.png", PNG, "invalid"],
        ["a bad file name", "boss-1", "0.gif", PNG, "invalid"],
        ["an empty file", "boss-1", "0.png", Buffer.alloc(0), "invalid"],
        ["no buffer", "boss-1", "0.png", "text", "invalid"],
        ["a file that is no PNG", "boss-1", "0.png", Buffer.from("<svg></svg>..."), "invalid"],
        ["a broken meta", "boss-1", "meta.json", Buffer.from("{\"height\":1}"), "invalid"],
        ["a picture over 512 KB", "boss-1", "0.png", Buffer.concat([PNG, Buffer.alloc(store.MAX_PNG_BYTES)]), "too_large"],
        ["a meta over 16 KB", "boss-1", "meta.json", Buffer.alloc(store.MAX_META_BYTES + 1, 32), "too_large"],
    ])("refuses %s and writes nothing", (_label, key, name, buffer, code) => {
        expect(store.saveModelFile(key, name, buffer)).toMatchObject({ code, error: expect.any(String) });
        expect(fs.readdirSync(dir)).toEqual([]);
    });

    it("builds the index from the folder after a restart", () => {
        const saved = store.saveModelFile("boss-3337", "meta.json", metaBuffer());
        store.saveModelFile("boss-3337", "0.png", PNG);
        // a stray folder and a folder with a broken meta are left out
        fs.mkdirSync(path.join(dir, "notes"));
        fs.mkdirSync(path.join(dir, "mob-5"));
        fs.writeFileSync(path.join(dir, "mob-5", "meta.json"), "{");
        store.useDir(dir);
        const list = store.listModels();
        expect(Object.keys(list)).toEqual(["boss-3337"]);
        expect(list["boss-3337"].v).toBeGreaterThanOrEqual(saved.v - 1);
    });

    it("deletes a model with all its files and says when there was none", () => {
        store.saveModelFile("boss-3337", "meta.json", metaBuffer());
        store.saveModelFile("boss-3337", "0.png", PNG);
        expect(store.deleteModel("boss-3337")).toBe(true);
        expect(store.listModels()).toEqual({});
        expect(fs.readdirSync(dir)).toEqual([]);
        expect(store.deleteModel("boss-3337")).toBe(false);
        expect(store.deleteModel("../x")).toBe(false);
    });
});
