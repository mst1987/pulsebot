// POST /api/ingest/levelhelper through the real router: since the dungeon best times are gone
// (13.12.2026) a silent placeholder - the token gate stays, the upload is answered and dropped.
const { mockRes, status, json, body, jsonRequest } = require("../../../helpers/http");

// The uploader is a machine: no session anywhere.
jest.mock("../../../../src/web/http/auth", () => ({
    getUser: jest.fn(() => null),
    csrfToken: jest.fn(),
    checkCsrf: jest.fn(() => true),
    setActiveGuild: jest.fn(),
}));
jest.mock("../../../../src/stores/loot/ingestTokenStore", () => ({
    verifyToken: jest.fn(),
    touchToken: jest.fn(),
    bearerFrom: jest.requireActual("../../../../src/stores/loot/ingestTokenStore").bearerFrom,
}));

const { verifyToken, touchToken } = require("../../../../src/stores/loot/ingestTokenStore");
const { handle } = require("../../../../src/web/http/apiRouter");

const TOKEN = { id: "t1", name: "Devi-PC" };
// what the released sync app still sends (format "levelhelper-runs" v1)
const payload = () => ({
    format: "levelhelper-runs", v: 1, versionId: "forever", guild: "Pulse",
    runs: [{ id: "lh-1", dungeon: "The Deadmines", seconds: 1902, members: [{ name: "Devira" }] }],
    characters: [{ name: "Devira", points: 340 }],
});

async function upload(data, authorization = "Bearer ehl_good") {
    const req = jsonRequest("POST", "/api/ingest/levelhelper", data, authorization ? { authorization } : {});
    const res = mockRes();
    await handle("/api/ingest/levelhelper", req, res);
    return res;
}

beforeEach(() => {
    jest.clearAllMocks();
    verifyToken.mockReturnValue(TOKEN);
});

describe("POST /api/ingest/levelhelper (placeholder)", () => {
    it("refuses a request without or with an unknown token, without a session", async () => {
        let res = await upload(payload(), "");
        expect(status(res)).toBe(401);
        expect(json(res).error.code).toBe("no_token");
        verifyToken.mockReturnValue(null);
        res = await upload(payload());
        expect(status(res)).toBe(401);
        expect(json(res).error.code).toBe("bad_token");
    });

    it("answers a valid key with ok + ignored and stores nothing", async () => {
        const res = await upload(payload());
        expect(status(res)).toBe(200);
        expect(body(res)).toEqual({ ok: true, ignored: true });
        expect(verifyToken).toHaveBeenCalledWith("ehl_good");
        expect(touchToken).not.toHaveBeenCalled();
    });

    it("does not check the body: even a broken upload is not refused", async () => {
        const res = await upload({ format: "something-else" });
        expect(status(res)).toBe(200);
        expect(body(res)).toEqual({ ok: true, ignored: true });
    });
});
