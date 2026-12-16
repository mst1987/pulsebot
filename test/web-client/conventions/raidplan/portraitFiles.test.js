// The lists of shipped NPC portraits (lib/raidplan/board/portraitFiles.ts) against the folders public/mobs and public/bosses:
// the client asks for /mobs/<npc>.png and /bosses/<id>.jpg only for ids in these lists (no 404 for the many Forever mobs that only
// have a model sprite), so a file added without its id would never be shown, and an id without its file would be a 404 again.
const fs = require("fs");
const path = require("path");
const { read } = require("../../clientSource");

const PUBLIC = path.join(__dirname, "..", "..", "..", "..", "src", "web-client", "public");
const src = read("lib/raidplan/board/portraitFiles.ts");

/** the ids of one exported set, in file order */
function listOf(name) {
    const at = src.indexOf(`export const ${name}`);
    if (at < 0) throw new Error(`no ${name}`);
    const body = src.slice(at, src.indexOf("]);", at));
    return [...body.matchAll(/"(\d+)"/g)].map((m) => m[1]);
}

/** the ids of the files with that extension in a public folder */
function filesOf(dir, ext) {
    return fs.readdirSync(path.join(PUBLIC, dir)).filter((f) => f.endsWith(ext)).map((f) => f.slice(0, -ext.length));
}

const sorted = (a) => [...a].sort((x, y) => Number(x) - Number(y));

describe("shipped NPC portraits (portraitFiles.ts)", () => {
    it("lists exactly the PNGs in public/mobs", () => {
        expect(sorted(listOf("MOB_PORTRAITS"))).toEqual(sorted(filesOf("mobs", ".png")));
    });

    it("lists exactly the JPGs in public/bosses", () => {
        expect(sorted(listOf("BOSS_PORTRAITS"))).toEqual(sorted(filesOf("bosses", ".jpg")));
    });

    it("names no id twice", () => {
        for (const name of ["MOB_PORTRAITS", "BOSS_PORTRAITS"]) {
            const ids = listOf(name);
            expect(new Set(ids).size).toBe(ids.length);
        }
    });
});
