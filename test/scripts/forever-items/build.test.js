// scripts/forever-items/build.js: arguments and the whole run against a made-up client cache and a fake fetch.
const fs = require("fs");
const path = require("path");
const { parseArgs, main, DEFAULTS } = require("../../../scripts/forever-items/build");
const { tempStoreFile } = require("../../helpers/tempStore");
const { wagoTables, hotfixCaches } = require("./fixtures");

const response = (body) => ({ ok: true, status: 200, text: async () => body });

describe("parseArgs", () => {
    it("takes the defaults and overrides them", () => {
        expect(parseArgs([])).toEqual(DEFAULTS);
        expect(parseArgs(["--client", "C:/adb", "--out", "x.json", "--build", "1.60.1.1"])).toEqual({ client: "C:/adb", out: "x.json", build: "1.60.1.1" });
    });

    it.each([[["--foo", "1"]], [["--out"]], [["client", "x"]]])("rejects %j", (argv) => {
        expect(() => parseArgs(argv)).toThrow("Unbekannte oder unvollst");
    });
});

describe("main", () => {
    function setup({ withDe = true } = {}) {
        const dir = path.dirname(tempStoreFile("x"));
        const client = path.join(dir, "ADB");
        const { adbEn, adbDe } = hotfixCaches();
        fs.mkdirSync(path.join(client, "enUS"), { recursive: true });
        fs.writeFileSync(path.join(client, "enUS", "DBCache.bin"), adbEn);
        if (withDe) {
            fs.mkdirSync(path.join(client, "deDE"), { recursive: true });
            fs.writeFileSync(path.join(client, "deDE", "DBCache.bin"), adbDe);
        }
        const tables = wagoTables();
        const fetchImpl = jest.fn(async (url) => {
            if (url.endsWith("/api/builds")) return response(JSON.stringify({ wowf: [{ version: "1.60.1.71309" }] }));
            if (url.includes("wow-listfile")) return response("5001;interface/icons/INV_Helmet_01.blp\n7;sound/x.ogg");
            const [, table] = url.match(/\/db2\/(\w+)\/csv/);
            return response(tables[url.includes("locale=deDE") ? `${table}.deDE` : table]);
        });
        return { dir, client, fetchImpl, out: path.join(dir, "out", "items.json") };
    }

    it("writes the item file of the cache build", async () => {
        const { dir, client, fetchImpl, out } = setup();
        const log = jest.fn();
        const result = await main(["--client", client, "--out", out], { log, fetchImpl, cacheDir: path.join(dir, "cache") });
        const file = JSON.parse(fs.readFileSync(out, "utf8"));
        expect(file).toMatchObject({ format: 3, game: "WoW Forever", build: "1.60.1.71309" });
        expect(file.items.map((i) => i.id)).toEqual([100, 101, 105]);
        expect(file.items[0]).toMatchObject({ icon: "inv_helmet_01", name: { de: "Helm aus Hotfix" } });
        expect(result.out).toBe(out);
        expect(log).toHaveBeenCalledWith("3 Items -> " + out);
        expect(log.mock.calls[0][0]).toContain("deDE-Cache vorhanden");
    });

    it("uses a given build and works without the deDE cache", async () => {
        const { dir, client, fetchImpl, out } = setup({ withDe: false });
        const { file } = await main(["--client", client, "--out", out, "--build", "1.60.1.71309"], { log: () => {}, fetchImpl, cacheDir: path.join(dir, "cache") });
        expect(fetchImpl.mock.calls.some(([url]) => url.endsWith("/api/builds"))).toBe(false);
        expect(file.items[0].name.de).toBe("Plattenhelm");
    });

    it("fails without a hotfix cache", async () => {
        const dir = path.dirname(tempStoreFile("x"));
        await expect(main(["--client", dir], { log: () => {}, fetchImpl: jest.fn() })).rejects.toThrow("Kein Hotfix-Cache");
    });
});
