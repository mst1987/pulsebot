// scripts/forever-raidart/build.js: arguments, image choice and the whole run against a made-up client and fetch.
const fs = require("fs");
const path = require("path");
const build = require("../../../scripts/forever-raidart/build");
const { TABLE, FDID } = require("../../../scripts/forever-raidart/tactKeys");
const { tempStoreFile } = require("../../helpers/tempStore");
const { xfth } = require("../forever-items/fixtures");
const { nameBytes, plainChunk, encryptedChunk, blte, plainBlte, plainTable, solidBlp, writeClient } = require("./fixtures");

const { parseArgs, pickImage, loadingScreensByMap, encodeFitting, main, DEFAULTS } = build;

const KEY_NAME = "0DA4670DB36FB2A9";
const KEY = Buffer.from("00112233445566778899aabbccddeeff", "hex");
const MAP_CSV = "ID,MapName_lang,LoadingScreenID\n3052,The Barrow Deeps,646\n2981,Hyjal Summit,649\n249,Onyxia's Lair,61\n";
const response = (body) => ({ ok: true, status: 200, text: async () => body });
const BUILDS = JSON.stringify({ wowf: [{ version: "1.60.1.71346" }, { version: "1.60.0.71000" }] });

describe("parseArgs", () => {
    it("takes the defaults and overrides them", () => {
        expect(parseArgs([])).toEqual(DEFAULTS);
        expect(parseArgs(["--client", "C:/WoW", "--out", "x", "--product", "wowf_beta", "--flavor", "_beta_", "--build", "1.60.1.1"]))
            .toEqual({ client: "C:/WoW", out: "x", product: "wowf_beta", flavor: "_beta_", build: "1.60.1.1" });
    });

    it.each([[["--foo", "1"]], [["--out"]], [["client", "x"]], [["--toString", "x"]]])("rejects %j", (argv) => {
        expect(() => parseArgs(argv)).toThrow("Unbekannte oder unvollst");
    });
});

describe("pickImage", () => {
    it("prefers the main image, then 16:9, wide and narrow", () => {
        expect(pickImage([1, 2, 3, 0, 4])).toEqual({ fdid: 4, field: "MainImageFileDataID" });
        expect(pickImage([1, 2, 3, 0, 0])).toEqual({ fdid: 3, field: "WideScreen169FileDataID" });
        expect(pickImage([1, 2, 0, 0, 0])).toEqual({ fdid: 2, field: "WideScreenFileDataID" });
        expect(pickImage([1, 0, 0, 0, 0])).toEqual({ fdid: 1, field: "NarrowScreenFileDataID" });
        expect(pickImage([0, 0, 0, 0, 0])).toBeNull();
    });
});

describe("loadingScreensByMap", () => {
    it("maps map ids to loading screen and name", () => {
        const maps = loadingScreensByMap(MAP_CSV);
        expect(maps.get(3052)).toEqual({ loadingScreen: 646, name: "The Barrow Deeps" });
        expect(maps.get(249).loadingScreen).toBe(61);
    });
});

describe("encodeFitting", () => {
    const image = { width: 16, height: 16, channels: 3, data: Buffer.from(Array.from({ length: 16 * 16 * 3 }, (_, i) => (i * 37) % 256)) };

    it("steps the quality down until the JPEG fits", () => {
        const big = encodeFitting(image, 1e6, [90, 50]);
        expect(big.quality).toBe(90);
        const small = encodeFitting(image, encodeFitting(image, 1e6, [50]).jpeg.length, [90, 50]);
        expect(small.quality).toBe(50);
    });

    it("throws when even the lowest quality is too big", () => {
        expect(() => encodeFitting(image, 10, [90, 50])).toThrow("JPEG bleibt auch mit Qualit");
    });
});

describe("main", () => {
    const screens = (opts) => plainTable([4, 4, 4, 4, 4], [[646, [0, 0, 0, 0, 5001]], [649, [0, 0, 5002, 0, 0]], [61, [0, 5003, 0, 0, 0]]], opts);

    function setup({ keysInAdb = false, screenOpts = {}, files = {} } = {}) {
        const dir = path.dirname(tempStoreFile("x"));
        const client = path.join(dir, "WoW");
        const barrow = solidBlp(32, 16, [200, 40, 40]);
        const table = new Map([
            [FDID.TactKey, plainBlte(plainTable([16], keysInAdb ? [] : [[8334, [KEY]]]))],
            [FDID.TactKeyLookup, plainBlte(plainTable([8], keysInAdb ? [] : [[8334, [nameBytes(KEY_NAME)]]]))],
            [1266541, plainBlte(screens(screenOpts))],
            [5001, blte([{ data: encryptedChunk(plainChunk(barrow), KEY_NAME, KEY), size: barrow.length }])],
            [5002, plainBlte(solidBlp(16, 8, [40, 200, 40]))],
            [5003, plainBlte(solidBlp(8, 8, [40, 40, 200]))],
        ]);
        for (const [fdid, data] of Object.entries(files)) {
            if (data) table.set(Number(fdid), data);
            else table.delete(Number(fdid));
        }
        writeClient(client, table);
        if (keysInAdb) {
            const adbDir = path.join(client, "_forever_", "Cache", "ADB", "enUS");
            fs.mkdirSync(adbDir, { recursive: true });
            fs.writeFileSync(path.join(adbDir, "DBCache.bin"), xfth([
                { table: TABLE.TactKey, id: 8334, data: KEY },
                { table: TABLE.TactKeyLookup, id: 8334, data: nameBytes(KEY_NAME) },
            ]));
        }
        const fetchImpl = jest.fn(async (url) => {
            if (url.endsWith("/api/builds")) return response(BUILDS);
            expect(url).toContain("/db2/Map/csv");
            return response(MAP_CSV);
        });
        const out = path.join(dir, "out");
        const run = (extra = []) => main(["--client", client, "--out", out, ...extra], { log: jest.fn(), fetchImpl, cacheDir: path.join(dir, "cache") });
        return { out, fetchImpl, run, client };
    }

    it("writes one JPEG per raid and decrypts the encrypted image", async () => {
        const { out, fetchImpl, run } = setup();
        const results = await run();
        expect(results.map((r) => [r.id, r.mapId, r.loadingScreen, r.fdid, r.field])).toEqual([
            ["forever-barrow", 3052, 646, 5001, "MainImageFileDataID"],
            ["forever-hyjal", 2981, 649, 5002, "WideScreen169FileDataID"],
            ["forever-ony", 249, 61, 5003, "WideScreenFileDataID"],
        ]);
        for (const r of results) {
            const jpeg = fs.readFileSync(path.join(out, `${r.id}.jpg`));
            expect(jpeg.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
            expect(jpeg.length).toBe(r.bytes);
        }
        expect(fetchImpl.mock.calls.map(([url]) => url.replace(/^.*wago\.tools/, ""))).toEqual(["/api/builds", "/db2/Map/csv?build=1.60.1.71346"]);
    });

    it("takes the Map.csv build from --build without asking wago for the build list", async () => {
        const { fetchImpl, run } = setup();
        await run(["--build", "1.60.0.71000"]);
        expect(fetchImpl).toHaveBeenCalledTimes(1);
        expect(fetchImpl.mock.calls[0][0]).toContain("/db2/Map/csv?build=1.60.0.71000");
    });

    it("names the client build and --build when wago does not know the build", async () => {
        const { fetchImpl, run } = setup();
        fetchImpl.mockImplementation(async () => response(JSON.stringify({ wowf: [{ version: "1.60.0.71000" }] })));
        await expect(run()).rejects.toThrow("wago.tools kennt Build 71346 (wowf) noch nicht - mit --build <version> angeben.");
    });

    it("refuses a table whose ids are inline instead of read with shifted fields", async () => {
        const inline = plainBlte(plainTable([4, 4, 4, 4, 4], [[646, [0, 0, 0, 0, 5001]]], { flags: 0 }));
        await expect(setup({ files: { 1266541: inline } }).run()).rejects.toThrow("LoadingScreens.db2: DB2: Tabelle hat keine ID-Liste");
    });

    it("says where the keys come from when an image key is missing", async () => {
        // Empty TactKey tables and no hotfix cache: neither source has the key of the barrow image.
        const { run, client } = setup({ keysInAdb: true });
        fs.rmSync(path.join(client, "_forever_", "Cache"), { recursive: true });
        await expect(run()).rejects.toThrow(`Bild 5001 (forever-barrow): BLTE: Schlüssel ${KEY_NAME} fehlt`);
        await expect(run()).rejects.toThrow("den Client einmal starten und einloggen");
    });

    it("takes the keys from the hotfix cache", async () => {
        const { run } = setup({ keysInAdb: true });
        expect((await run()).map((r) => r.fdid)).toEqual([5001, 5002, 5003]);
    });

    it("names the key of a locked LoadingScreens section", async () => {
        const { run } = setup({ keysInAdb: true, screenOpts: { sectionKey: "DA0E7785727A0A65", zeroBody: true } });
        await expect(run()).rejects.toThrow("LoadingScreen 646 (forever-barrow) fehlt in LoadingScreens.db2 - verschlüsselt mit DA0E7785727A0A65, Schlüssel fehlt. Die Schlüssel stammen aus TactKey.db2");
    });

    it("names a row without image, a missing image and a missing table", async () => {
        const noImage = plainBlte(plainTable([4, 4, 4, 4, 4], [[646, [0, 0, 0, 0, 0]]]));
        await expect(setup({ files: { 1266541: noImage } }).run()).rejects.toThrow("LoadingScreen 646 (forever-barrow) hat kein Bild");
        await expect(setup({ files: { 5002: null } }).run()).rejects.toThrow("Bild 5002 (forever-hyjal) liegt nicht im Client");
        await expect(setup({ files: { 1266541: null } }).run()).rejects.toThrow("LoadingScreens.db2 (FileDataID 1266541) liegt nicht im Client");
    });

    it("names a map missing from Map.csv", async () => {
        const { run, fetchImpl } = setup();
        fetchImpl.mockImplementation(async (url) => response(url.endsWith("/api/builds") ? BUILDS : "ID,MapName_lang,LoadingScreenID\n3052,The Barrow Deeps,646\n"));
        await expect(run()).rejects.toThrow("Map 2981 (forever-hyjal) fehlt in Map.csv 1.60.1.71346");
    });
});
