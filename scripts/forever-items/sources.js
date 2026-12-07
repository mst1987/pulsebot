// Downloads the generator's inputs into a git-ignored cache (data/cache/forever-items/): the wago.tools DB2
// CSVs of one build and the icon lines of the wowdev community listfile. Present files are not fetched again.

const fs = require("fs");
const path = require("path");

const WAGO = "https://wago.tools";
const LISTFILE_URL = "https://github.com/wowdev/wow-listfile/releases/latest/download/community-listfile.csv";
const PRODUCT = "wowf"; // WoW Forever on wago.tools

async function fetchText(url, fetchImpl) {
    const res = await fetchImpl(url);
    if (!res.ok) throw new Error(`Download fehlgeschlagen (${res.status}): ${url}`);
    return res.text();
}

/** wago CSV url of a table name ("ItemSparse" or "ItemSparse.deDE"). */
function csvUrl(name, build) {
    const [table, locale] = name.split(".");
    return `${WAGO}/db2/${table}/csv?build=${encodeURIComponent(build)}${locale ? `&locale=${locale}` : ""}`;
}

/**
 * Full build string ("1.60.1.71309") for the build number of the client cache, from the wago build list.
 * Throws when wago does not know the build yet.
 */
function matchBuild(buildList, buildNumber) {
    const versions = (buildList[PRODUCT] || []).map((b) => b.version);
    const hit = versions.find((v) => v.endsWith(`.${buildNumber}`));
    if (!hit) throw new Error(`wago.tools kennt Build ${buildNumber} (${PRODUCT}) noch nicht - mit --build <version> angeben.`);
    return hit;
}

async function resolveBuild(buildNumber, fetchImpl = fetch) {
    return matchBuild(JSON.parse(await fetchText(`${WAGO}/api/builds`, fetchImpl)), buildNumber);
}

/** Reads a cached file or downloads it via `load()` first. */
async function cached(file, load) {
    if (fs.existsSync(file)) return fs.readFileSync(file, "utf8");
    const text = await load();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    return text;
}

/** Downloads all CSVs of `names` for `build` into `<cacheDir>/<build>/`; returns `name -> text`. */
async function fetchCsvs(names, build, cacheDir, fetchImpl = fetch, log = () => {}) {
    const texts = new Map();
    for (const name of names) {
        const file = path.join(cacheDir, build, `${name}.csv`);
        if (!fs.existsSync(file)) log(`lade ${name} ...`);
        texts.set(name, await cached(file, () => fetchText(csvUrl(name, build), fetchImpl)));
    }
    return texts;
}

/** Icon lines of the listfile, cached as `<cacheDir>/listfile-icons.csv`. */
async function fetchIconList(cacheDir, iconLines, fetchImpl = fetch) {
    return cached(path.join(cacheDir, "listfile-icons.csv"), async () => iconLines(await fetchText(LISTFILE_URL, fetchImpl)));
}

module.exports = { csvUrl, matchBuild, resolveBuild, fetchCsvs, fetchIconList, LISTFILE_URL, PRODUCT };
