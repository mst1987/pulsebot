// Golden master of server.handle() (#424): every non-API path the server owns,
// with the status, headers and body it answers, recorded before handle() was
// turned into a dispatcher over pageRoutes.js and required to stay identical.
// The collaborators are mocked with answers that name their arguments, so a
// changed call shows up in the body. Run with GOLDEN_UPDATE=1 to re-record
// (only after a deliberate behaviour change) — the diff of
// fixtures/serverRoutes.golden.json is then the review.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

jest.mock("http", () => {
    const fakeServer = { on: jest.fn(), listen: jest.fn() };
    return { __fakeServer: fakeServer, createServer: jest.fn(() => fakeServer) };
});
jest.mock("../../../src/web/http/version", () => ({
    versionInfo: () => ({ commit: "c0ffee", short: "c0ffee", committedAt: "2026-09-01T00:00:00Z", subject: "Stand", startedAt: "2026-09-02T00:00:00Z" }),
}));
jest.mock("../../../src/stores/loot/reportStore", () => ({
    getReport: jest.fn((id) => (id === "abc123" ? { id } : null)),
    deleteReport: jest.fn((id) => id === "abc123"),
}));
jest.mock("../../../src/web/report/render", () => ({
    renderReportPage: jest.fn((report, user) => `REPORT:${report.id}:${user ? user.id : "-"}`),
    renderPlayerPage: jest.fn((report, idx, user) => `PLAYER:${report.id}:${idx}:${user ? user.id : "-"}`),
    renderNotFound: jest.fn(() => "NOT_FOUND"),
    renderError: jest.fn((title, text) => `ERROR:${title}:${text}`),
}));
const mockUsers = {
    admin: { id: "adm", isAdmin: true },
    user: { id: "usr", isAdmin: false },
    orga: { id: "org", isAdmin: false, isOrga: true, access: { raids: { read: true, write: true } } },
    // #725: `raids` write without an orga rank (a raider role) - no setup editor, the public page
    writer: { id: "wrt", isAdmin: false, access: { raids: { read: true, write: true } } },
    raider: { id: "rdr", isAdmin: false, access: { raids: { read: true, write: false }, signup: { read: true, write: true } } },
    viewas: { id: "adm", isAdmin: false, access: { raids: { read: true, write: false } }, viewAs: { roleIds: ["1"], at: 1 } },
};
jest.mock("../../../src/web/http/auth", () => ({
    configured: jest.fn(() => true),
    loginUrl: jest.fn((state) => `https://discord.example/authorize?state=${state}`),
    completeLogin: jest.fn(async (code) => {
        if (code === "good") return "sid-1";
        const e = new Error("exchange failed");
        if (code === "bad-data") e.response = { data: { error: "invalid_grant" } };
        throw e;
    }),
    destroy: jest.fn(),
    // #520 added three sessions for /e/<id>/comp: an orga account with raid write
    // access, a raider with read only, and a full admin viewing the menu as a raider
    // role (getUser already hands out the viewed role's rights; getRealUser would
    // still say admin — the route must ask getUser).
    getUser: jest.fn((req) => mockUsers[req.headers.cookie] || null),
    getRealUser: jest.fn((req) => (req.headers.cookie === "viewas" ? mockUsers.admin : mockUsers[req.headers.cookie] || null)),
    parseCookies: jest.fn((req) => ({ sid: req.headers.cookie || "" })),
    renewSession: jest.fn(),
}));
jest.mock("../../../src/web/http/apiRouter", () => ({
    handle: jest.fn(async (pathname, req, res) => {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(`API:${req.method}:${pathname}`);
    }),
}));
jest.mock("../../../src/web/http/staticClient", () => ({
    serve: jest.fn(async (req, res, pathname) => {
        if (pathname === "/kein-build") return false;
        res.writeHead(200, { "Content-Type": "text/html" });
        res.end(`SPA:${pathname}`);
        return true;
    }),
}));
jest.mock("../../../src/web/pages/eventPublicPage", () => ({ renderEventPage: jest.fn((id) => (id === "eh-1" ? `EVENT:${id}` : null)) }));
jest.mock("../../../src/web/pages/docsPage", () => ({ renderDocsPage: jest.fn((user) => `DOCS:${user ? user.id : "-"}`) }));
jest.mock("../../../src/services/events/icsFeed", () => ({
    buildIcs: jest.fn((event) => (event.id === "eh-leer" ? "" : `ICS:${event.id}`)),
    icsFileName: jest.fn((id) => `raid-${id}.ics`),
}));
jest.mock("../../../src/web/pages/calendarFeed", () => ({ feedFor: jest.fn((token) => (token === "ehc_ok" ? { body: `FEED:${token}` } : null)) }));
jest.mock("../../../src/stores/events/eventStore", () => ({
    ...jest.requireActual("../../../src/stores/events/eventStore"),
    getEvent: jest.fn((id) => {
        if (id === "eh-1" || id === "eh-leer") return { id };
        // an event with an approved setup: the Comp link lands on its #setup section
        return id === "eh-setup" ? { id, setup: { status: "approved", approved: { version: 1, groups: [] } } } : null;
    }),
}));
jest.mock("../../../src/stores/raidplan/raidplanStore", () => ({
    ...jest.requireActual("../../../src/stores/raidplan/raidplanStore"),
    readMap: jest.fn((key) => (key === "bt/supremus" || key === "t/abc/kara" ? { buffer: Buffer.from(`MAP:${key}`), mime: "image/png" } : null)),
}));
jest.mock("../../../src/stores/events/raidArtStore", () => ({
    ...jest.requireActual("../../../src/stores/events/raidArtStore"),
    readArt: jest.fn((id) => (id === "bt" ? { buffer: Buffer.from(`ART:${id}`), mime: "image/jpeg", mtime: 1 } : null)),
}));
jest.mock("../../../src/stores/raidplan/raidplanModelStore", () => ({
    ...jest.requireActual("../../../src/stores/raidplan/raidplanModelStore"),
    readModelFile: jest.fn((key, name) => (key === "boss-3337" && name === "0.png" ? { buffer: Buffer.from(`MODEL:${key}/${name}`), mtime: 1 } : null)),
}));

// The asset files themselves change with every report-style tweak; what the
// server owns is only "ask serveAsset, else 404" (their content: reportAssets tests).
jest.mock("../../../src/web/report/assets", () => ({
    serveAsset: jest.fn((pathname, url, res) => {
        if (pathname !== "/r-assets/report.css") return false;
        res.writeHead(200, { "Content-Type": "text/css; charset=utf-8" });
        res.end(`ASSET:${pathname}${url.search}`);
        return true;
    }),
}));

const http = require("http");
const auth = require("../../../src/web/http/auth");
const reportStore = require("../../../src/stores/loot/reportStore");
const { startWebServer } = require("../../../src/web/http/server.js");

const GOLDEN = path.join(__dirname, "fixtures", "serverRoutes.golden.json");

startWebServer();
const handler = http.createServer.mock.calls[0][0];

function digest(body) {
    if (body === undefined || body === null) return null;
    const text = Buffer.isBuffer(body) ? body.toString("utf8") : String(body);
    if (text.length <= 160) return text;
    return `sha1:${crypto.createHash("sha1").update(text).digest("hex")}:${text.length}`;
}

async function request(method, url, cookie) {
    const out = { status: null, headers: null, body: null };
    auth.destroy.mockClear();
    reportStore.deleteReport.mockClear();
    const res = {
        headersSent: false,
        writeHead(status, headers) { out.status = status; out.headers = headers || null; this.headersSent = true; },
        end(body) { out.body = digest(body); },
    };
    await handler({ method, url, headers: cookie ? { cookie } : {} }, res);
    await new Promise((r) => setImmediate(r));
    const effects = [
        ...auth.destroy.mock.calls.map((c) => `destroy:${c[0]}`),
        ...reportStore.deleteReport.mock.calls.map((c) => `deleteReport:${c[0]}`),
    ];
    return effects.length ? { ...out, effects } : out;
}

// Order matters: the login with ?next= leaves a state the callback after it redeems.
const CASES = [
    ["GET", "/api/session"],
    ["POST", "/api/raids/notify"],
    ["GET", "/admin"],
    ["GET", "/admin/"],
    ["GET", "/admin/recruitment?view=posts"],
    ["GET", "/admin2"],
    ["GET", "/admin2/history?tab=awards"],
    ["POST", "/admin/x"],
    ["GET", "/administration"],
    ["GET", "/auth/login"],
    ["GET", "/auth/login?next=/p/abcdefghij"],
    ["GET", "/auth/callback?code=good&state=0a0a0a0a0a0a0a0a0a0a0a0a"],
    ["GET", "/auth/login?next=https://evil.example"],
    ["GET", "/auth/callback?code=good&state=0a0a0a0a0a0a0a0a0a0a0a0a"],
    ["GET", "/auth/callback?code=good&state=unbekannt"],
    ["GET", "/auth/callback?code=good"],
    ["GET", "/auth/callback?error=access_denied"],
    ["GET", "/auth/callback"],
    ["GET", "/auth/callback?code=bad"],
    ["GET", "/auth/callback?code=bad-data"],
    ["POST", "/auth/login"],
    ["GET", "/auth/logout", "user"],
    ["GET", "/auth/unbekannt"],
    ["DELETE", "/r/abc123"],
    ["DELETE", "/r/abc123", "user"],
    ["DELETE", "/r/abc123", "admin"],
    ["DELETE", "/r/abc123/", "admin"],
    ["DELETE", "/r/weg", "admin"],
    ["DELETE", "/r/abc123/p/1", "admin"],
    ["PUT", "/r/abc123"],
    ["POST", "/"],
    ["HEAD", "/health"],
    ["HEAD", "/"],
    ["GET", "/health"],
    ["GET", "/health/"],
    ["GET", "/r/cal/user/ehc_ok.ics"],
    ["GET", "/r/cal/user/ehc_weg.ics"],
    ["GET", "/r/cal/user/a/b.ics"],
    ["GET", "/r/cal/eh-1.ics"],
    ["GET", "/r/cal/eh-leer.ics"],
    ["GET", "/r/cal/eh-weg.ics"],
    ["GET", "/r/cal/..%2f..%2f.env.ics"],
    ["GET", "/e/eh-1"],
    ["GET", "/e/eh-1/"],
    ["GET", "/e/eh-weg"],
    ["GET", "/e/a/b"],
    ["GET", "/e/../../.env"],
    // the Comp link of the event message (#520)
    ["GET", "/e/eh-1/comp"],
    ["GET", "/e/eh-1/comp", "user"],
    ["GET", "/e/eh-1/comp", "raider"],
    ["GET", "/e/eh-1/comp", "viewas"],
    ["GET", "/e/eh-1/comp", "orga"],
    ["GET", "/e/eh-1/comp", "writer"],
    ["GET", "/e/eh-1/comp/", "admin"],
    ["GET", "/e/eh-weg/comp", "admin"],
    ["GET", "/e/eh-1/comp/x", "admin"],
    ["POST", "/e/eh-1/comp", "admin"],
    // the setup message links here too: with an approved setup straight to its section
    ["GET", "/e/eh-setup/comp"],
    ["GET", "/e/eh-setup/comp", "raider"],
    ["GET", "/e/eh-setup/comp", "orga"],
    ["GET", "/rp-map/bt/supremus?v=1"],
    ["GET", "/rp-map/t/abc/kara"],
    ["GET", "/rp-map/bt"],
    ["GET", "/rp-map/BT"],
    ["GET", "/rp-map/bt/a/b"],
    ["GET", "/raid-art/bt?v=1"],
    ["GET", "/raid-art/nope"],
    ["GET", "/raid-art/BT"],
    ["GET", "/raid-art/..%2f.env"],
    ["GET", "/raid-art/bt.jpg"],
    ["GET", "/rp-model/boss-3337/0.png?v=1"],
    ["GET", "/rp-model/boss-3337/1.png"],
    ["GET", "/rp-model/boss-3337/8.png"],
    ["GET", "/rp-model/npc-1/0.png"],
    ["GET", "/rp-model/boss-3337/meta.json"],
    ["GET", "/rp-model/..%2fboss-3337/0.png"],
    ["GET", "/r-assets/report.css?v=1"],
    ["GET", "/r-assets/report.js?v=old"],
    ["GET", "/r-assets/nope.js"],
    ["GET", "/r-assets/"],
    ["GET", "/docs"],
    ["GET", "/docs/", "admin"],
    ["GET", "/docs/x"],
    ["GET", "/r/abc123/p/2"],
    ["GET", "/r/abc123/p/2/", "admin"],
    ["GET", "/r/weg/p/2"],
    ["GET", "/r/abc123"],
    ["GET", "/r/abc123/", "admin"],
    ["GET", "/r/weg"],
    ["GET", "/r/a-b"],
    ["GET", "/p/abcdefghijklmnopqrstuv"],
    ["GET", "/"],
    ["GET", "/raids/detail?event=eh-1"],
    ["GET", "/kein-build"],
    ["GET", "/%E0%A4%A"],
];

describe("server.handle() golden master (#424)", () => {
    beforeAll(() => {
        jest.spyOn(crypto, "randomBytes").mockImplementation((n) => Buffer.alloc(n, 10));
        jest.spyOn(console, "warn").mockImplementation(() => {});
        jest.spyOn(console, "error").mockImplementation(() => {});
    });
    afterAll(() => jest.restoreAllMocks());

    it("answers every path exactly as recorded", async () => {
        const actual = [];
        for (const [method, url, cookie] of CASES) {
            actual.push({ request: `${method} ${url}${cookie ? ` (${cookie})` : ""}`, ...(await request(method, url, cookie)) });
        }
        if (process.env.GOLDEN_UPDATE === "1") fs.writeFileSync(GOLDEN, `${JSON.stringify(actual, null, 2)}\n`);
        expect(actual).toEqual(JSON.parse(fs.readFileSync(GOLDEN, "utf8")));
    });
});
