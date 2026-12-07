// Builds the WoW Forever item file (format 3, docs/gear-finder.md) for the Gear Finder upload.
//
//   node scripts/forever-items/build.js [--client <ADB-Ordner>] [--out <datei>] [--build <version>]
//
// Sources: the wago.tools DB2 CSVs of the client build plus the client's hotfix cache
// (<ADB-Ordner>/enUS/DBCache.bin, optional deDE/DBCache.bin for German names), icon names from the wowdev
// community listfile. The client is only read. Downloads are cached in data/cache/forever-items/ (git-ignored);
// the result is never committed - a super admin uploads it under System › Gear Finder.

const fs = require("fs");
const path = require("path");
const { readAdb } = require("./adb");
const { CSV_TABLES, loadItems, loadSpells } = require("./tables");
const { parseListfile, iconLines } = require("./icons");
const { assemble } = require("./assemble");
const sources = require("./sources");

const ROOT = path.resolve(__dirname, "../..");
const CACHE_DIR = path.join(ROOT, "data", "cache", "forever-items");
const DEFAULTS = {
    client: "D:/Spiele/World of Warcraft/_forever_/Cache/ADB",
    out: path.join(CACHE_DIR, "items-forever.json"),
    build: null,
};
const USAGE = "Aufruf: node scripts/forever-items/build.js [--client <ADB-Ordner>] [--out <datei>] [--build <version>]";

function parseArgs(argv) {
    const opts = { ...DEFAULTS };
    for (let i = 0; i < argv.length; i++) {
        const key = argv[i].replace(/^--/, "");
        if (!(key in DEFAULTS) || argv[i] === key || i + 1 >= argv.length) throw new Error(`Unbekannte oder unvollständige Option: ${argv[i]}\n${USAGE}`);
        opts[key] = argv[++i];
    }
    return opts;
}

const readIf = (file) => (fs.existsSync(file) ? fs.readFileSync(file) : null);

async function main(argv = process.argv.slice(2), { log = console.log, fetchImpl = fetch, cacheDir = CACHE_DIR } = {}) {
    const opts = parseArgs(argv);
    const adbEn = readIf(path.join(opts.client, "enUS", "DBCache.bin"));
    if (!adbEn) throw new Error(`Kein Hotfix-Cache unter ${path.join(opts.client, "enUS", "DBCache.bin")} - --client angeben.`);
    const adbDe = readIf(path.join(opts.client, "deDE", "DBCache.bin"));
    const cacheBuild = readAdb(adbEn).build;
    const build = opts.build || (await sources.resolveBuild(cacheBuild, fetchImpl));
    log(`Build ${build} (Cache ${cacheBuild}), deDE-Cache ${adbDe ? "vorhanden" : "fehlt"}`);

    const texts = await sources.fetchCsvs(CSV_TABLES, build, cacheDir, fetchImpl, log);
    const csv = (name) => texts.get(name);
    const items = loadItems(csv, adbEn, adbDe);
    const spellData = loadSpells(csv, adbEn, adbDe);
    const icons = parseListfile(await sources.fetchIconList(cacheDir, iconLines, fetchImpl));
    const { file, diag } = assemble(items, spellData, icons, build);

    fs.mkdirSync(path.dirname(opts.out), { recursive: true });
    fs.writeFileSync(opts.out, JSON.stringify(file));
    log(`Hotfixes: ${JSON.stringify(items.hotfixes)}`);
    log(`Diagnose: ${JSON.stringify(diag)}`);
    log(`${file.items.length} Items -> ${opts.out}`);
    return { file, diag, out: opts.out };
}

if (require.main === module) {
    main().catch((err) => {
        console.error(err.message);
        process.exit(1);
    });
}

module.exports = { parseArgs, main, DEFAULTS, USAGE };
