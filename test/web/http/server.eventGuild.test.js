// Where the web server makes a raid's server the active one (eventGuild.js): a menu page opened with
// `?event=<id>` before the client is served, and the Comp link `/e/<id>/comp` before it asks for the rights.
jest.mock("http", () => {
    const fakeServer = { on: jest.fn(), listen: jest.fn() };
    return { createServer: jest.fn(() => fakeServer) };
});
const order = [];
jest.mock("../../../src/web/events/eventGuild", () => ({
    enterEventGuild: jest.fn((req, id) => { order.push(`enter:${id}`); return ""; }),
    userOnEventGuild: jest.fn(() => null),
}));
jest.mock("../../../src/web/http/auth", () => ({
    getUser: jest.fn(() => { order.push("getUser"); return { id: "u1", isAdmin: false }; }),
    parseCookies: jest.fn(() => ({})),
    renewSession: jest.fn(),
}));
jest.mock("../../../src/web/http/staticClient", () => ({
    serve: jest.fn(async (req, res) => { res.writeHead(200); res.end("SPA"); return true; }),
}));
jest.mock("../../../src/stores/events/eventStore", () => ({
    ...jest.requireActual("../../../src/stores/events/eventStore"),
    getEvent: jest.fn((id) => (id === "eh-1" ? { id } : null)),
}));
jest.mock("../../../src/web/setup/setupAccess", () => ({ canWriteSetup: jest.fn(async () => false) }));
jest.mock("../../../src/web/pages/eventPublicPage", () => ({ renderEventPage: jest.fn(() => "EVENT_PAGE") }));
jest.mock("../../../src/services/signups/pugMembership", () => ({ pugPageViewer: jest.fn(async () => ({ isMember: null, inviteUrl: "" })) }));
jest.mock("../../../src/config/permissions", () => ({
    ...jest.requireActual("../../../src/config/permissions"),
    userHasMenuAccess: jest.fn(() => true),
}));

const http = require("http");
const { enterEventGuild, userOnEventGuild } = require("../../../src/web/events/eventGuild");
const { canWriteSetup } = require("../../../src/web/setup/setupAccess");
const { renderEventPage } = require("../../../src/web/pages/eventPublicPage");
const { startWebServer } = require("../../../src/web/http/server.js");

startWebServer();
const handler = http.createServer.mock.calls[0][0];

async function request(method, url) {
    const out = { status: null, headers: null };
    const res = {
        headersSent: false,
        writeHead(status, headers) { out.status = status; out.headers = headers || null; this.headersSent = true; },
        end() {},
    };
    // the server's callback does not hand its promise back: wait for the response to be written
    handler({ method, url, headers: {} }, res);
    for (let i = 0; i < 20 && out.status === null; i++) await new Promise((r) => setImmediate(r));
    return out;
}

beforeEach(() => {
    jest.clearAllMocks();
    order.length = 0;
});

describe("server: links into one raid land on its server", () => {
    it("a menu page with ?event= switches before the client is served", async () => {
        await request("GET", "/raids/detail?event=eh-1&tab=setup");
        expect(enterEventGuild).toHaveBeenCalledWith(expect.anything(), "eh-1");
        await request("GET", "/signups?event=eh-2");
        expect(enterEventGuild).toHaveBeenLastCalledWith(expect.anything(), "eh-2");
    });

    it("no switch for a page without ?event= or a built file", async () => {
        await request("GET", "/raids");
        await request("GET", "/assets/index-abc.js?event=eh-1");
        expect(enterEventGuild).not.toHaveBeenCalled();
    });

    it("the public page: the setup link for whoever may edit it with the rights of the raid's server", async () => {
        const there = { id: "u1", isOrga: true };
        userOnEventGuild.mockReturnValueOnce(there);
        canWriteSetup.mockResolvedValueOnce(true);
        await request("GET", "/e/eh-1");
        expect(userOnEventGuild).toHaveBeenCalledWith(expect.anything(), "eh-1", expect.objectContaining({ id: "u1" }));
        expect(canWriteSetup).toHaveBeenCalledWith(there, { id: "eh-1" }, expect.anything());
        expect(renderEventPage).toHaveBeenLastCalledWith("eh-1", expect.objectContaining({ viewer: expect.objectContaining({ canEditSetup: true }) }));
        // the public page never switches the server: only opening the link does
        expect(enterEventGuild).not.toHaveBeenCalled();

        // not on that server (userOnEventGuild null): no link, no rights asked
        await request("GET", "/e/eh-1");
        expect(renderEventPage).toHaveBeenLastCalledWith("eh-1", expect.objectContaining({ viewer: expect.objectContaining({ canEditSetup: false }) }));
        expect(canWriteSetup).toHaveBeenCalledTimes(1);
    });

    it("the Comp link: switched to the raid's server, its orga lands in the setup editor", async () => {
        enterEventGuild.mockImplementationOnce((req, id) => { order.push(`enter:${id}`); return "gB"; });
        userOnEventGuild.mockImplementationOnce((req, id, user) => user);
        canWriteSetup.mockResolvedValueOnce(true);
        const out = await request("GET", "/e/eh-1/comp");
        expect(order).toEqual(["enter:eh-1", "getUser"]);
        expect(out.status).toBe(302);
        expect(out.headers.Location).toBe("/raids/detail?event=eh-1&tab=setup");
    });

    it("the Comp link switches first, then asks for the rights", async () => {
        const out = await request("GET", "/e/eh-1/comp");
        expect(order).toEqual(["enter:eh-1", "getUser"]);
        // no setup right: the public page
        expect(out.status).toBe(302);
        expect(out.headers.Location).toBe("/e/eh-1");
    });
});
