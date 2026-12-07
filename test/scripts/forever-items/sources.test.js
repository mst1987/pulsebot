// scripts/forever-items/sources.js: wago.tools build and CSV downloads, listfile icons - all with a fake fetch.
const fs = require("fs");
const path = require("path");
const { csvUrl, matchBuild, resolveBuild, fetchCsvs, fetchIconList, LISTFILE_URL } = require("../../../scripts/forever-items/sources");
const { iconLines } = require("../../../scripts/forever-items/icons");
const { tempStoreFile } = require("../../helpers/tempStore");

const response = (body, status = 200) => ({ ok: status < 400, status, text: async () => body });
const BUILDS = { wow: [{ version: "1.15.8.71309" }], wowf: [{ version: "1.60.0.70000" }, { version: "1.60.1.71309" }] };

describe("csvUrl", () => {
    it("adds the locale of a .deDE table name", () => {
        expect(csvUrl("ItemSparse", "1.60.1.71309")).toBe("https://wago.tools/db2/ItemSparse/csv?build=1.60.1.71309");
        expect(csvUrl("Spell.deDE", "1.60.1.71309")).toBe("https://wago.tools/db2/Spell/csv?build=1.60.1.71309&locale=deDE");
    });
});

describe("matchBuild and resolveBuild", () => {
    it("finds the Forever build of a cache build number", async () => {
        expect(matchBuild(BUILDS, 71309)).toBe("1.60.1.71309");
        const fetchImpl = jest.fn(async () => response(JSON.stringify(BUILDS)));
        await expect(resolveBuild(71309, fetchImpl)).resolves.toBe("1.60.1.71309");
        expect(fetchImpl).toHaveBeenCalledWith("https://wago.tools/api/builds");
    });

    it("names the missing build and failed downloads", async () => {
        expect(() => matchBuild(BUILDS, 99999)).toThrow("wago.tools kennt Build 99999 (wowf) noch nicht");
        expect(() => matchBuild({}, 71309)).toThrow("--build");
        await expect(resolveBuild(71309, async () => response("", 503))).rejects.toThrow("Download fehlgeschlagen (503)");
    });
});

describe("fetchCsvs and fetchIconList", () => {
    it("downloads once and reads the cache afterwards", async () => {
        const cacheDir = path.dirname(tempStoreFile("x"));
        const fetchImpl = jest.fn(async (url) => response(`ID\n${url.includes("locale=deDE") ? 2 : 1}\n`));
        const log = jest.fn();
        const first = await fetchCsvs(["Item", "Item.deDE"], "1.60.1.71309", cacheDir, fetchImpl, log);
        expect(first.get("Item")).toBe("ID\n1\n");
        expect(first.get("Item.deDE")).toBe("ID\n2\n");
        expect(fs.existsSync(path.join(cacheDir, "1.60.1.71309", "Item.deDE.csv"))).toBe(true);
        expect(log).toHaveBeenCalledWith("lade Item ...");

        const again = await fetchCsvs(["Item"], "1.60.1.71309", cacheDir, fetchImpl, log);
        expect(again.get("Item")).toBe("ID\n1\n");
        expect(fetchImpl).toHaveBeenCalledTimes(2);
    });

    it("keeps only the icon lines of the listfile", async () => {
        const cacheDir = path.dirname(tempStoreFile("x"));
        const fetchImpl = jest.fn(async () => response("1;interface/icons/inv_a.blp\n2;sound/b.ogg\n3;interface/icons/inv_c.blp"));
        const text = await fetchIconList(cacheDir, iconLines, fetchImpl);
        expect(text).toBe("1;interface/icons/inv_a.blp\n3;interface/icons/inv_c.blp");
        expect(fetchImpl).toHaveBeenCalledWith(LISTFILE_URL);
        expect(fs.readFileSync(path.join(cacheDir, "listfile-icons.csv"), "utf8")).toBe(text);
    });
});
