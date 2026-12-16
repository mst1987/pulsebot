// Uploads model sprites rendered by build.js (one folder <out>/<key>/ with 0.png..7.png and meta.json, default
// data/cache/forever-models/out/) to an EventHelper instance through the admin API
// (POST /api/raidplan/models/upload, full admins only; docs/raidplan/models.md).
//
// Login: against a local dev instance with DEV_AUTO_LOGIN=1 nothing is needed - the instance answers every request
// without a cookie with its dev session. For any other instance --cookie takes the value of the `sid` cookie of a full
// admin's browser session. The cookie and the CSRF token are only sent to --url, never printed or written anywhere.
//
// The PNGs go first and meta.json last: the list of models only names a set once its meta.json is there.

const fs = require("fs");
const path = require("path");
const { isModelKey, parseMeta, MAX_PNG_BYTES, MAX_META_BYTES } = require("../../src/stores/raidplan/raidplanModelStore");
const { OUT_DIR } = require("./build");

const DEFAULTS = { url: "", dir: OUT_DIR, key: "", cookie: "" };
const USAGE = "Aufruf: node scripts/forever-models/upload.js --url <basis, z. B. http://localhost:3010> [--key <boss-|mob-|display-Zahl>] [--dir <ordner>] [--cookie <sid-Wert>]";

function parseArgs(argv) {
    const opts = { ...DEFAULTS };
    for (let i = 0; i < argv.length; i++) {
        const key = argv[i].replace(/^--/, "");
        if (!Object.hasOwn(DEFAULTS, key) || argv[i] === key || i + 1 >= argv.length) throw new Error(`Unbekannte oder unvollständige Option: ${argv[i]}\n${USAGE}`);
        opts[key] = argv[++i];
    }
    if (!/^https?:\/\/[^\s/]+/.test(opts.url)) throw new Error(`--url fehlt oder ist keine http(s)-Adresse.\n${USAGE}`);
    opts.url = opts.url.replace(/\/+$/, "");
    if (opts.key && !isModelKey(opts.key)) throw new Error(`--key "${opts.key}" ist kein Modell-Schlüssel (boss-, mob- oder display-<Zahl>).`);
    // Accept the bare value as well as "sid=<value>" copied from the browser.
    opts.cookie = opts.cookie.trim().replace(/^sid=/, "");
    if (/[\s;,]/.test(opts.cookie)) throw new Error("--cookie erwartet nur den Wert des sid-Cookies.");
    return opts;
}

/** The keys to upload: `key` alone (its folder must exist), else every folder under `dir` named like a model key. */
function keysIn(dir, key) {
    if (key) {
        if (!fs.existsSync(path.join(dir, key))) throw new Error(`Ordner ${path.join(dir, key)} gibt es nicht - erst build.js laufen lassen.`);
        return [key];
    }
    const keys = fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && isModelKey(e.name)).map((e) => e.name).sort() : [];
    if (!keys.length) throw new Error(`Unter ${dir} liegt kein Modell-Ordner - erst build.js laufen lassen.`);
    return keys;
}

/**
 * The files of one model folder in upload order (`0.png`.. then `meta.json`) as `[{ name, data }]`. Checked like the
 * server checks them, so a broken set stops before anything is sent.
 */
function filesOf(folder, key) {
    const metaFile = path.join(folder, "meta.json");
    if (!fs.existsSync(metaFile)) throw new Error(`${key}: meta.json fehlt.`);
    const metaText = fs.readFileSync(metaFile);
    const meta = parseMeta(metaText);
    if (!meta) throw new Error(`${key}: meta.json würde vom Server abgelehnt (Höhe, Richtungen, Größe oder Fußpunkt) - neu bauen.`);
    if (metaText.length > MAX_META_BYTES) throw new Error(`${key}: meta.json ist größer als ${MAX_META_BYTES} Bytes.`);
    const files = [];
    for (let dir = 0; dir < meta.dirs; dir++) {
        const name = `${dir}.png`;
        const file = path.join(folder, name);
        if (!fs.existsSync(file)) throw new Error(`${key}: ${name} fehlt.`);
        const data = fs.readFileSync(file);
        if (data.length > MAX_PNG_BYTES) throw new Error(`${key}: ${name} ist größer als ${MAX_PNG_BYTES} Bytes.`);
        files.push({ name, data });
    }
    files.push({ name: "meta.json", data: metaText });
    return files;
}

/** The message of an API error answer `{ error: { code, message } }`, else the status. */
async function errorText(res) {
    try {
        const body = await res.json();
        if (body && body.error) return `${res.status} ${body.error.code}: ${body.error.message}`;
    } catch {
        // not JSON: the status says enough
    }
    return `HTTP ${res.status}`;
}

/**
 * The request headers of the session: `{ Cookie?, "X-CSRF-Token" }`, after checking that it is a full admin's.
 * Without a cookie this only works against a dev instance with DEV_AUTO_LOGIN=1.
 */
async function sessionOf(url, cookie, fetchImpl = fetch) {
    const headers = cookie ? { Cookie: `sid=${cookie}` } : {};
    const res = await fetchImpl(`${url}/api/session`, { headers });
    if (!res.ok) throw new Error(`Anmeldung bei ${url} fehlgeschlagen: ${await errorText(res)}`);
    const body = await res.json();
    const data = (body && body.data) || {};
    if (!data.user || !data.csrfToken) {
        throw new Error(cookie
            ? `Nicht angemeldet: das sid-Cookie gilt bei ${url} nicht (abgelaufen oder von einer anderen Instanz).`
            : `Nicht angemeldet: ${url} hat keine Dev-Anmeldung. Lokal DEV_AUTO_LOGIN=1 setzen, sonst --cookie <sid-Wert> angeben.`);
    }
    if (!data.user.isAdmin) throw new Error("Das Konto ist kein Voll-Admin - Modelle hochladen dürfen nur Super-Admins.");
    return { ...headers, "X-CSRF-Token": data.csrfToken };
}

/** Uploads one model folder; returns the version the server gave the set. */
async function uploadKey(url, key, files, headers, fetchImpl = fetch) {
    let v = null;
    for (const { name, data } of files) {
        const res = await fetchImpl(`${url}/api/raidplan/models/upload?key=${encodeURIComponent(key)}&file=${encodeURIComponent(name)}`, {
            method: "POST",
            headers: { ...headers, "Content-Type": name.endsWith(".png") ? "image/png" : "application/json" },
            body: data,
        });
        if (!res.ok) throw new Error(`${key}/${name}: ${await errorText(res)}`);
        const body = await res.json();
        v = body && body.data ? body.data.v : v;
    }
    return v;
}

async function main(argv = process.argv.slice(2), { log = console.log, fetchImpl = fetch } = {}) {
    const opts = parseArgs(argv);
    const keys = keysIn(opts.dir, opts.key);
    // Check every folder before the first request: a broken set must not leave the others half sent.
    const sets = keys.map((key) => ({ key, files: filesOf(path.join(opts.dir, key), key) }));
    const headers = await sessionOf(opts.url, opts.cookie, fetchImpl);
    const done = [];
    for (const { key, files } of sets) {
        const v = await uploadKey(opts.url, key, files, headers, fetchImpl);
        log(`${key}: ${files.length} Dateien hochgeladen (Version ${v}).`);
        done.push(key);
    }
    log(`Fertig: ${done.length} Modell${done.length === 1 ? "" : "e"} nach ${opts.url}.`);
    return done;
}

if (require.main === module) {
    main().catch((err) => {
        console.error(err.message);
        process.exit(1);
    });
}

module.exports = { parseArgs, keysIn, filesOf, sessionOf, uploadKey, main };
