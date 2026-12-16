// scripts/forever-models/upload.js: arguments, folder checks, login and the upload requests - fetch is a mock, no
// request leaves the process.
const fs = require("fs");
const path = require("path");
const upload = require("../../../scripts/forever-models/upload");
const build = require("../../../scripts/forever-models/build");
const { tempStoreFile } = require("../../helpers/tempStore");

const { parseArgs, keysIn, filesOf, sessionOf, uploadKey, main } = upload;

const URL = "http://localhost:3010";
const COOKIE = "c0ffee-session-value";
const CSRF = "csrf-value-123";

/** A meta.json the store accepts. */
function meta(key, dirs = 8) {
    return {
        key, name: "Test", height: 2, dirs, elevation: 35, projection: "orthographic",
        size: { width: 100, height: 256 }, foot: { x: 50, y: 250 }, pxPerYard: 100,
    };
}

/** A folder `<dir>/<key>/` with `dirs` PNG stand-ins and the meta.json; returns the out folder. */
function makeSet(dir, key, { dirs = 8, metaJson = meta(key, dirs), skipPng = -1 } = {}) {
    const folder = path.join(dir, key);
    fs.mkdirSync(folder, { recursive: true });
    for (let i = 0; i < dirs; i++) if (i !== skipPng) fs.writeFileSync(path.join(folder, `${i}.png`), Buffer.from(`png-${i}`));
    fs.writeFileSync(path.join(folder, "meta.json"), typeof metaJson === "string" ? metaJson : JSON.stringify(metaJson));
    return dir;
}

function outDir() {
    return path.dirname(tempStoreFile("x"));
}

/** A fetch answer like the one of node's fetch. */
function answer(status, body) {
    return { ok: status >= 200 && status < 300, status, json: async () => body };
}

/** A fetch mock answering /api/session with `session` and every upload with ok + version. */
function fakeFetch(session = { data: { user: { id: "DEV_SID", isAdmin: true }, csrfToken: CSRF } }) {
    let v = 0;
    return jest.fn(async (url) => (url.endsWith("/api/session") ? answer(200, session) : answer(200, { data: { ok: true, v: ++v } })));
}

describe("parseArgs", () => {
    it("needs an http(s) --url and drops trailing slashes", () => {
        expect(parseArgs(["--url", "http://localhost:3010/"])).toMatchObject({ url: URL, key: "", cookie: "", dir: build.OUT_DIR });
        expect(parseArgs(["--url", "https://example.org"]).url).toBe("https://example.org");
        expect(() => parseArgs([])).toThrow("--url fehlt");
        expect(() => parseArgs(["--url", "localhost:3010"])).toThrow("--url fehlt");
        expect(() => parseArgs(["--url"])).toThrow("unvollständige Option");
        expect(() => parseArgs(["--url", URL, "--host", "x"])).toThrow("Unbekannte");
    });

    it("checks the key shape", () => {
        expect(parseArgs(["--url", URL, "--key", "boss-3337"]).key).toBe("boss-3337");
        expect(() => parseArgs(["--url", URL, "--key", "../boss-1"])).toThrow("kein Modell-Schlüssel");
    });

    it("takes the bare sid value or sid=<value> and nothing else", () => {
        expect(parseArgs(["--url", URL, "--cookie", COOKIE]).cookie).toBe(COOKIE);
        expect(parseArgs(["--url", URL, "--cookie", `sid=${COOKIE}`]).cookie).toBe(COOKIE);
        expect(() => parseArgs(["--url", URL, "--cookie", "sid=a; other=b"])).toThrow("nur den Wert");
    });
});

describe("keysIn", () => {
    it("lists every model folder sorted, or the one asked for", () => {
        const dir = outDir();
        makeSet(dir, "mob-249823");
        makeSet(dir, "boss-3337");
        fs.mkdirSync(path.join(dir, "notes"));
        expect(keysIn(dir, "")).toEqual(["boss-3337", "mob-249823"]);
        expect(keysIn(dir, "boss-3337")).toEqual(["boss-3337"]);
        expect(() => keysIn(dir, "boss-1")).toThrow("gibt es nicht");
    });

    it("stops when there is nothing to upload", () => {
        expect(() => keysIn(outDir(), "")).toThrow("kein Modell-Ordner");
        expect(() => keysIn(path.join(outDir(), "missing"), "")).toThrow("kein Modell-Ordner");
    });
});

describe("filesOf", () => {
    it("sends the PNGs of every direction first and meta.json last", () => {
        const dir = makeSet(outDir(), "boss-3337", { dirs: 3 });
        const files = filesOf(path.join(dir, "boss-3337"), "boss-3337");
        expect(files.map((f) => f.name)).toEqual(["0.png", "1.png", "2.png", "meta.json"]);
        expect(files[1].data.toString()).toBe("png-1");
    });

    it("stops on a missing PNG or a meta.json the server would refuse", () => {
        const dir = outDir();
        makeSet(dir, "boss-1", { skipPng: 5 });
        expect(() => filesOf(path.join(dir, "boss-1"), "boss-1")).toThrow("boss-1: 5.png fehlt.");
        makeSet(dir, "boss-2", { metaJson: { ...meta("boss-2"), foot: { x: 50, y: 381 } } });
        expect(() => filesOf(path.join(dir, "boss-2"), "boss-2")).toThrow("würde vom Server abgelehnt");
        makeSet(dir, "boss-3", { metaJson: "{" });
        expect(() => filesOf(path.join(dir, "boss-3"), "boss-3")).toThrow("würde vom Server abgelehnt");
        fs.mkdirSync(path.join(dir, "boss-4"));
        expect(() => filesOf(path.join(dir, "boss-4"), "boss-4")).toThrow("meta.json fehlt");
    });
});

describe("sessionOf", () => {
    it("uses the dev session of a DEV_AUTO_LOGIN instance without a cookie", async () => {
        const fetchImpl = fakeFetch();
        await expect(sessionOf(URL, "", fetchImpl)).resolves.toEqual({ "X-CSRF-Token": CSRF });
        expect(fetchImpl).toHaveBeenCalledWith(`${URL}/api/session`, { headers: {} });
    });

    it("sends the sid cookie when one is given", async () => {
        const fetchImpl = fakeFetch();
        await expect(sessionOf(URL, COOKIE, fetchImpl)).resolves.toEqual({ Cookie: `sid=${COOKIE}`, "X-CSRF-Token": CSRF });
        expect(fetchImpl.mock.calls[0][1].headers).toEqual({ Cookie: `sid=${COOKIE}` });
    });

    it("explains a missing login and a non-admin account", async () => {
        const anon = fakeFetch({ data: { user: null, csrfToken: null } });
        await expect(sessionOf(URL, "", anon)).rejects.toThrow("DEV_AUTO_LOGIN=1");
        await expect(sessionOf(URL, COOKIE, anon)).rejects.toThrow("sid-Cookie gilt");
        const raider = fakeFetch({ data: { user: { isAdmin: false }, csrfToken: CSRF } });
        await expect(sessionOf(URL, COOKIE, raider)).rejects.toThrow("kein Voll-Admin");
        const down = jest.fn(async () => answer(502, null));
        await expect(sessionOf(URL, "", down)).rejects.toThrow("Anmeldung bei http://localhost:3010 fehlgeschlagen: HTTP 502");
    });
});

describe("uploadKey", () => {
    it("posts every file with session headers and its content type, returns the last version", async () => {
        const fetchImpl = fakeFetch();
        const files = [{ name: "0.png", data: Buffer.from("a") }, { name: "meta.json", data: Buffer.from("{}") }];
        const headers = { Cookie: `sid=${COOKIE}`, "X-CSRF-Token": CSRF };
        await expect(uploadKey(URL, "boss-3337", files, headers, fetchImpl)).resolves.toBe(2);
        expect(fetchImpl.mock.calls.map((c) => c[0])).toEqual([
            `${URL}/api/raidplan/models/upload?key=boss-3337&file=0.png`,
            `${URL}/api/raidplan/models/upload?key=boss-3337&file=meta.json`,
        ]);
        expect(fetchImpl.mock.calls[0][1]).toEqual({ method: "POST", headers: { ...headers, "Content-Type": "image/png" }, body: files[0].data });
        expect(fetchImpl.mock.calls[1][1].headers["Content-Type"]).toBe("application/json");
    });

    it("stops at the first refused file with the server's message", async () => {
        const fetchImpl = jest.fn(async () => answer(400, { error: { code: "invalid", message: "meta.json ungültig" } }));
        await expect(uploadKey(URL, "boss-1", [{ name: "meta.json", data: Buffer.from("{}") }], {}, fetchImpl))
            .rejects.toThrow("boss-1/meta.json: 400 invalid: meta.json ungültig");
        const html = jest.fn(async () => ({ ok: false, status: 413, json: async () => { throw new Error("not json"); } }));
        await expect(uploadKey(URL, "boss-1", [{ name: "0.png", data: Buffer.from("a") }], {}, html)).rejects.toThrow("boss-1/0.png: HTTP 413");
        expect(fetchImpl).toHaveBeenCalledTimes(1);
    });
});

describe("main", () => {
    it("uploads every set and never prints the cookie or the CSRF token", async () => {
        const dir = outDir();
        makeSet(dir, "boss-3337");
        makeSet(dir, "mob-249823", { dirs: 1 });
        const lines = [];
        const fetchImpl = fakeFetch();
        const done = await main(["--url", `${URL}/`, "--dir", dir, "--cookie", COOKIE], { log: (l) => lines.push(l), fetchImpl });
        expect(done).toEqual(["boss-3337", "mob-249823"]);
        expect(fetchImpl).toHaveBeenCalledTimes(1 + 9 + 2);
        expect(lines).toEqual([
            "boss-3337: 9 Dateien hochgeladen (Version 9).",
            "mob-249823: 2 Dateien hochgeladen (Version 11).",
            `Fertig: 2 Modelle nach ${URL}.`,
        ]);
        expect(lines.join("\n")).not.toMatch(new RegExp(`${COOKIE}|${CSRF}`));
    });

    it("sends nothing when one of the sets is broken", async () => {
        const dir = outDir();
        makeSet(dir, "boss-3337");
        makeSet(dir, "boss-3338", { skipPng: 0 });
        const fetchImpl = fakeFetch();
        await expect(main(["--url", URL, "--dir", dir], { log: () => {}, fetchImpl })).rejects.toThrow("boss-3338: 0.png fehlt.");
        expect(fetchImpl).not.toHaveBeenCalled();
    });
});
