// Extracts the loading screens of the WoW Forever raids from the locally installed client into
// data/cache/forever-raidart/<instanceId>.jpg (git-ignored: the images are Blizzard's and never go into the repo).
//
// Chain: wago.tools Map.csv (map -> LoadingScreenID) -> LoadingScreens.db2 from the client's CASC (newer rows are
// encrypted; the TACT keys come from the client's own TactKey tables and hotfix cache) -> BLP2 texture ->
// crop to the opaque banner -> at most MAX_WIDTH wide -> JPEG under MAX_BYTES. The client is only read.
// Usage and background: docs/gear-finder.md ("Raid-Ladebildschirme").

const fs = require("fs");
const path = require("path");
const { openCasc } = require("./casc");
const { parseDb2 } = require("./db2");
const { keyNameHex } = require("./blte");
const { collectKeys, FDID } = require("./tactKeys");
const { decodeBlp } = require("./blp");
const { cropOpaque, flattenAlpha, fitWidth } = require("./image");
const { encodeJpeg } = require("./jpeg");
const { readAdb } = require("../forever-items/adb");
const { toObjs } = require("../forever-items/csv");
const sources = require("../forever-items/sources");

const ROOT = path.resolve(__dirname, "../..");
const CACHE_DIR = path.join(ROOT, "data", "cache", "forever-raidart");
const LOADING_SCREENS_FDID = 1266541;
const MAX_WIDTH = 1280;
const MAX_BYTES = 900 * 1000; // nginx accepts 1 MB per upload
const QUALITIES = [88, 82, 76, 70, 62, 54];

// Raid instance id (src/config/gameVersions) -> map id (wago Map.csv of build 1.60.1.71346: "The Barrow Deeps",
// "Hyjal Summit", "Onyxia's Lair" - Forever has no own Onyxia map, it keeps the classic one).
const INSTANCES = [
    { id: "forever-barrow", mapId: 3052 },
    { id: "forever-hyjal", mapId: 2981 },
    { id: "forever-ony", mapId: 249 },
];

// LoadingScreens.db2 field order (wago CSV columns after ID).
const LS_FIELD = { narrow: 0, wide: 1, wide169: 2, mainImage: 4 };

const DEFAULTS = {
    client: "D:/Spiele/World of Warcraft",
    product: "wowf",
    flavor: "_forever_",
    out: CACHE_DIR,
    build: "", // wago build for Map.csv; empty = the client's build, looked up in the wago build list
};
const USAGE = "Aufruf: node scripts/forever-raidart/build.js [--client <WoW-Ordner>] [--product wowf] [--flavor _forever_] [--out <ordner>] [--build <version>]";

function parseArgs(argv) {
    const opts = { ...DEFAULTS };
    for (let i = 0; i < argv.length; i++) {
        const key = argv[i].replace(/^--/, "");
        if (!Object.hasOwn(DEFAULTS, key) || argv[i] === key || i + 1 >= argv.length) throw new Error(`Unbekannte oder unvollständige Option: ${argv[i]}\n${USAGE}`);
        opts[key] = argv[++i];
    }
    return opts;
}

/** Picks the image of a LoadingScreens row: the new main image first, then the classic wide/narrow textures. */
function pickImage(row) {
    for (const [field, label] of [["mainImage", "MainImageFileDataID"], ["wide169", "WideScreen169FileDataID"], ["wide", "WideScreenFileDataID"], ["narrow", "NarrowScreenFileDataID"]]) {
        const fdid = row[LS_FIELD[field]];
        if (typeof fdid === "number" && fdid > 0) return { fdid, field: label };
    }
    return null;
}

/** LoadingScreenID per map id from the wago Map.csv text. */
function loadingScreensByMap(mapCsv) {
    const out = new Map();
    for (const row of toObjs(mapCsv)) out.set(Number(row.ID), { loadingScreen: Number(row.LoadingScreenID), name: row.MapName_lang });
    return out;
}

/** Encodes with falling quality until the JPEG fits `maxBytes`: `{ jpeg, quality }`. */
function encodeFitting(image, maxBytes = MAX_BYTES, qualities = QUALITIES) {
    for (const quality of qualities) {
        const jpeg = encodeJpeg(image, quality);
        if (jpeg.length <= maxBytes) return { jpeg, quality };
    }
    throw new Error(`JPEG bleibt auch mit Qualität ${qualities[qualities.length - 1]} über ${maxBytes} Byte.`);
}

/** BLP bytes -> JPEG within the size limits: `{ jpeg, quality, width, height, source: {width, height} }`. */
function toJpeg(blp) {
    const decoded = decodeBlp(blp);
    const image = fitWidth(flattenAlpha(cropOpaque(decoded)), MAX_WIDTH);
    return { ...encodeFitting(image), width: image.width, height: image.height, source: { width: decoded.width, height: decoded.height } };
}

/**
 * Reads a DB2 from CASC. Encrypted parts stay zero-filled and show up in `table.encrypted`. All tables read here
 * are taken by fixed field position, so a table without id list (inline id) is refused instead of read shifted.
 */
function readTable(casc, fdid, keys, name) {
    const file = casc.readFile(fdid, { missingKey: "zero", keys });
    if (!file) throw new Error(`${name} (FileDataID ${fdid}) liegt nicht im Client.`);
    try {
        return { file, table: parseDb2(file.data, { keyName: keyNameHex, requireIdList: true }) };
    } catch (err) {
        throw new Error(`${name}: ${err.message}`, { cause: err });
    }
}

/** Says where the TACT keys come from, for every message about a missing key. */
function keyHint(adbFile) {
    return `Die Schlüssel stammen aus TactKey.db2 und dem Hotfix-Cache ${adbFile} - den Client einmal starten und einloggen, dann erneut versuchen.`;
}

/** Reads a texture; a missing TACT key becomes a message that says where the keys come from. */
function readImage(casc, image, keys, inst, adbFile) {
    let file;
    try {
        file = casc.readFile(image.fdid, { keys });
    } catch (err) {
        if (!/^BLTE: Schlüssel/.test(err.message)) throw err;
        throw new Error(`Bild ${image.fdid} (${inst.id}): ${err.message} ${keyHint(adbFile)}`, { cause: err });
    }
    if (!file) throw new Error(`Bild ${image.fdid} (${inst.id}) liegt nicht im Client.`);
    return file;
}

async function main(argv = process.argv.slice(2), { log = console.log, fetchImpl = fetch, cacheDir = CACHE_DIR } = {}) {
    const opts = parseArgs(argv);
    const casc = openCasc(opts.client, opts.product, { log });
    try {
        const clientVersion = casc.info.Version;
        const build = opts.build || (await sources.resolveBuild(clientVersion.split(".").pop(), fetchImpl));
        log(`Client ${opts.product} ${clientVersion}, Map.csv von wago.tools für ${build}${opts.build ? " (--build)" : ""}`);

        const adbFile = path.join(opts.client, opts.flavor, "Cache", "ADB", "enUS", "DBCache.bin");
        const adbEntries = fs.existsSync(adbFile) ? readAdb(fs.readFileSync(adbFile)).entries : [];
        if (!adbEntries.length) log(`Hinweis: kein Hotfix-Cache unter ${adbFile} - nur Schlüssel aus dem CASC.`);
        const keys = collectKeys({
            keyRows: readTable(casc, FDID.TactKey, new Map(), "TactKey.db2").table.rows,
            lookupRows: readTable(casc, FDID.TactKeyLookup, new Map(), "TactKeyLookup.db2").table.rows,
            adbEntries,
        });
        log(`TACT-Schlüssel: ${keys.size}`);

        const { table: screens } = readTable(casc, LOADING_SCREENS_FDID, keys, "LoadingScreens.db2");
        if (screens.encrypted.length) log(`Hinweis: LoadingScreens-Abschnitte ohne Schlüssel: ${screens.encrypted.map((e) => `${e.key} (${e.records} Zeilen)`).join(", ")}`);

        const texts = await sources.fetchCsvs(["Map"], build, cacheDir, fetchImpl, log);
        const maps = loadingScreensByMap(texts.get("Map"));

        fs.mkdirSync(opts.out, { recursive: true });
        const results = [];
        for (const inst of INSTANCES) {
            const map = maps.get(inst.mapId);
            if (!map) throw new Error(`Map ${inst.mapId} (${inst.id}) fehlt in Map.csv ${build}.`);
            const row = screens.rows.get(map.loadingScreen);
            if (!row) {
                const locked = screens.encrypted.map((e) => e.key).join(", ");
                throw new Error(`LoadingScreen ${map.loadingScreen} (${inst.id}) fehlt in LoadingScreens.db2${locked ? ` - verschlüsselt mit ${locked}, Schlüssel fehlt. ${keyHint(adbFile)}` : "."}`);
            }
            const image = pickImage(row);
            if (!image) throw new Error(`LoadingScreen ${map.loadingScreen} (${inst.id}) hat kein Bild.`);
            const file = readImage(casc, image, keys, inst, adbFile);
            const out = toJpeg(file.data);
            const target = path.join(opts.out, `${inst.id}.jpg`);
            fs.writeFileSync(target, out.jpeg);
            const via = file.used.length ? `, entschlüsselt mit ${file.used.join(", ")}` : "";
            log(`${inst.id}: ${map.name} (Map ${inst.mapId}) -> LoadingScreen ${map.loadingScreen} -> ${image.field} ${image.fdid} (${out.source.width}x${out.source.height}${via}) -> ${out.width}x${out.height}, Qualität ${out.quality}, ${Math.round(out.jpeg.length / 1024)} KB -> ${target}`);
            results.push({ ...inst, loadingScreen: map.loadingScreen, fdid: image.fdid, field: image.field, bytes: out.jpeg.length, file: target });
        }
        return results;
    } finally {
        casc.close();
    }
}

if (require.main === module) {
    main().catch((err) => {
        console.error(err.message);
        process.exit(1);
    });
}

module.exports = { parseArgs, pickImage, loadingScreensByMap, encodeFitting, toJpeg, main, INSTANCES, DEFAULTS, USAGE, MAX_WIDTH, MAX_BYTES };
