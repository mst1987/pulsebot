// /api/raidplan/section/* and /api/raidplan/templates/section/* through the real router: export needs the raid plan's
// read, import its write; the file is read raw with a limit and checked like a save. The file format itself has its
// own suite (test/services/raidplan/raidplanSectionExport.test.js).
const { EventEmitter } = require("events");

let mockUser = null;
let mockCsrf = true;
jest.mock("../../../../src/web/http/auth", () => ({
    getUser: () => mockUser,
    getRealUser: () => mockUser,
    getUserWithoutRank: () => mockUser,
    getActiveGuild: () => "500000",
    checkCsrf: () => mockCsrf,
    csrfToken: () => "tok",
}));
jest.mock("../../../../src/services/discord/roles/guildRoles", () => ({
    ...jest.requireActual("../../../../src/services/discord/roles/guildRoles"),
    serverIsTrusted: jest.fn(() => true),
    resolveServer: jest.fn(({ guildId = "" } = {}) => {
        const id = String(guildId || "");
        if (!id) return "500000";
        return ["500000", "999999"].includes(id) ? id : null;
    }),
}));
const mockEvents = {};
jest.mock("../../../../src/stores/events/eventStore", () => ({
    ...jest.requireActual("../../../../src/stores/events/eventStore"),
    getEvent: jest.fn((id) => mockEvents[id] || null),
    isOwnEventId: jest.fn((id) => String(id).startsWith("eh-")),
}));

const route = require("../../../../src/web/apiRoutes/raidplan/raidplanSection");
const plans = require("../../../../src/stores/raidplan/raidplanStore");
const templates = require("../../../../src/stores/raidplan/raidplanTemplateStore");
const sectionFile = require("../../../../src/services/raidplan/raidplanSectionExport");
const { routerClient, mockRes, status, body } = require("../../../helpers/http");
const { tempStoreFile } = require("../../../helpers/tempStore");
const { ownEvent } = require("../../../factories/events");
const { emptyAccess } = require("../../../../src/config/permissions");
const settingsStore = require("../../../../src/stores/settings/settingsStore");
const profileStore = require("../../../../src/stores/raidplan/raidplanProfileStore");

const { get, handle, urlFor } = routerClient(route);

const ADMIN = { id: "1", name: "Admin", isAdmin: true };
const ORGA = { id: "8", name: "Orga", isAdmin: false, isOrga: true, access: { ...emptyAccess(), raidplan: { read: true, write: true } } };
const READER = { id: "9", name: "Leser", isAdmin: false, isOrga: true, access: { ...emptyAccess(), raidplan: { read: true, write: false } } };
const MEMBER = { id: "7", name: "Raider", isAdmin: false, access: { ...emptyAccess(), signup: { read: true, write: true } } };
const BOSS = "bt/supremus";

const person = (userId, character, spec, role) => ({ userId, character, spec, role });
const APPROVED = {
    version: 1, approvedAt: 1, approvedBy: "orga",
    groups: [{ index: 1, slots: [person("u1", "Tanky", "Warrior-Protection", "tank"), person("u2", "Heally", "Priest-Holy", "healer")] }],
    bench: [],
};

/** A raw upload request: the body comes in chunks like a real socket. */
function rawRequest(buffer) {
    const req = new EventEmitter();
    req.method = "POST";
    req.headers = { "x-csrf-token": "tok", "content-type": "application/json" };
    req.destroy = jest.fn();
    let sent = false;
    const on = req.on.bind(req);
    req.on = (name, listener) => {
        on(name, listener);
        if (name === "end" && !sent) {
            sent = true;
            Promise.resolve().then(() => {
                for (let i = 0; i < buffer.length; i += 64 * 1024) req.emit("data", buffer.subarray(i, i + 64 * 1024));
                req.emit("end");
            });
        }
        return req;
    };
    return req;
}

async function importFile(pathname, query, content) {
    const res = mockRes();
    const buffer = Buffer.isBuffer(content) ? content : Buffer.from(typeof content === "string" ? content : JSON.stringify(content));
    await handle(pathname, rawRequest(buffer), res, urlFor(pathname, query));
    return res;
}

function seedPlan() {
    const board = {
        tokens: [{ userId: "u1", x: 0.2, y: 0.3 }],
        zones: [{ id: "z1", shape: "rect", type: "danger", x: 0.1, y: 0.1, w: 0.2, h: 0.2 }],
        texts: [{ id: "t1", text: "Hier stehen", x: 0.4, y: 0.4 }],
        steps: [{ id: "st1", sentence: "Pull", participants: ["user:u1"] }],
        notes: "Taktik",
    };
    const saved = plans.savePlan("eh-1", { version: 0, bosses: { [BOSS]: board } }, { bossKeys: [BOSS], allowedUserIds: ["u1", "u2"], userId: "8" });
    expect(saved.code).toBeUndefined();
}

beforeEach(() => {
    mockUser = ORGA;
    mockCsrf = true;
    plans.useFile(tempStoreFile("plans.json"));
    templates.useFile(tempStoreFile("templates.json"));
    for (const k of Object.keys(mockEvents)) delete mockEvents[k];
    mockEvents["eh-1"] = ownEvent({ id: "eh-1", guildId: "500000", title: "BT", instanceIds: ["bt"], setup: { approved: APPROVED } });
});
afterAll(() => {
    plans.useFile();
    templates.useFile();
});

describe("routes", () => {
    it("puts all four paths under the raid plan area", () => {
        expect(route.routes.map((r) => [r.method, r.path, r.area])).toEqual([
            ["GET", "/api/raidplan/section/export", "raidplan"],
            ["GET", "/api/raidplan/templates/section/export", "raidplan"],
            ["POST", "/api/raidplan/section/import", "raidplan"],
            ["POST", "/api/raidplan/templates/section/import", "raidplan"],
        ]);
    });
});

describe("plan section", () => {
    it("exports the saved section without players", async () => {
        seedPlan();
        const r = await get("/api/raidplan/section/export", { event: "eh-1", boss: BOSS });
        expect(status(r)).toBe(200);
        const { file, players } = body(r);
        expect(file).toMatchObject({ format: sectionFile.FORMAT, v: 1, gameVersion: "tbc", instanceId: "bt", bossKey: BOSS });
        expect(file.board.texts[0].text).toBe("Hier stehen");
        expect(file.board.tokens).toEqual([]);
        expect(JSON.stringify(file.board)).not.toContain("\"u1\"");
        expect(players).toEqual({ converted: 1, dropped: 0 });
    });

    it("lets a reader export but not import, and a raider neither", async () => {
        seedPlan();
        mockUser = READER;
        const r = await get("/api/raidplan/section/export", { event: "eh-1", boss: BOSS });
        expect(status(r)).toBe(200);
        expect(status(await importFile("/api/raidplan/section/import", { event: "eh-1", boss: BOSS }, body(r).file))).toBe(403);
        mockUser = MEMBER;
        expect(status(await get("/api/raidplan/section/export", { event: "eh-1", boss: BOSS }))).toBe(403);
        mockUser = null;
        expect(status(await get("/api/raidplan/section/export", { event: "eh-1", boss: BOSS }))).toBe(401);
    });

    it("answers 404 for an unknown section or event", async () => {
        expect(status(await get("/api/raidplan/section/export", { event: "eh-1", boss: "bt/nope" }))).toBe(404);
        expect(status(await get("/api/raidplan/section/export", { event: "eh-404", boss: BOSS }))).toBe(404);
        expect(status(await importFile("/api/raidplan/section/import", { event: "eh-1", boss: "bt/nope" }, {}))).toBe(404);
    });

    it("round trip: imports an exported file as a cleaned board and saves nothing", async () => {
        seedPlan();
        const before = plans.getPlan("eh-1");
        const file = body(await get("/api/raidplan/section/export", { event: "eh-1", boss: BOSS })).file;
        const r = await importFile("/api/raidplan/section/import", { event: "eh-1", boss: BOSS }, file);
        expect(status(r)).toBe(200);
        const d = body(r);
        expect(d.warnings).toEqual([]);
        expect(d.board.texts[0].text).toBe("Hier stehen");
        expect(d.board.steps[0].sentence).toBe("Pull");
        expect(d.board.tokens).toEqual([]);
        expect(plans.getPlan("eh-1")).toEqual(before);
    });

    it("warns about a file of another game version or boss and drops what that version does not know", async () => {
        seedPlan();
        const file = body(await get("/api/raidplan/section/export", { event: "eh-1", boss: BOSS })).file;
        const foreign = { ...file, gameVersion: "forever", bossKey: "bt/najentus", board: { ...file.board, mobs: [{ id: "d:nicht-da", name: "Fremd", icon: "" }] } };
        const d = body(await importFile("/api/raidplan/section/import", { event: "eh-1", boss: BOSS }, foreign));
        expect(d.warnings).toEqual([{ code: "version", from: "forever", to: "tbc" }, { code: "boss", from: "bt/najentus", to: BOSS }]);
        expect(d.droppedRefs).toEqual([{ ref: "d:nicht-da", name: "Fremd" }]);
        expect(d.board.mobs.map((m) => m.id)).not.toContain("d:nicht-da");
    });

    it("refuses an invalid file, a foreign format and an oversized body", async () => {
        const q = { event: "eh-1", boss: BOSS };
        const bad = await importFile("/api/raidplan/section/import", q, "{kein json");
        expect(status(bad)).toBe(400);
        expect(status(await importFile("/api/raidplan/section/import", q, { format: "something-else", v: 1, board: {} }))).toBe(400);
        const big = await importFile("/api/raidplan/section/import", q, Buffer.alloc(sectionFile.LIMITS.fileBytes + 1, 32));
        expect(status(big)).toBe(413);
    });

    it("needs the CSRF token to import", async () => {
        mockCsrf = false;
        expect(status(await importFile("/api/raidplan/section/import", { event: "eh-1", boss: BOSS }, {}))).toBe(403);
    });

    it("keeps the plan of another server's raid out: export and import answer 404", async () => {
        seedPlan();
        const file = body(await get("/api/raidplan/section/export", { event: "eh-1", boss: BOSS })).file;
        mockEvents["eh-2"] = ownEvent({ id: "eh-2", guildId: "999999", title: "BT fremd", instanceIds: ["bt"] });
        expect(status(await get("/api/raidplan/section/export", { event: "eh-2", boss: BOSS }))).toBe(404);
        expect(status(await importFile("/api/raidplan/section/import", { event: "eh-2", boss: BOSS }, file))).toBe(404);
    });

    it("refuses an import into an archived raid with 409 archived", async () => {
        seedPlan();
        const file = body(await get("/api/raidplan/section/export", { event: "eh-1", boss: BOSS })).file;
        const config = jest.spyOn(settingsStore, "getConfig").mockReturnValue({ mainVersion: "forever", hideOtherVersions: true });
        try {
            const r = await importFile("/api/raidplan/section/import", { event: "eh-1", boss: BOSS }, file);
            expect(status(r)).toBe(409);
            expect(body(r).error.code).toBe("archived");
        } finally {
            config.mockRestore();
        }
    });

    it("keeps a profile the raid knows and lists an unknown one as dropped", async () => {
        seedPlan();
        const file = body(await get("/api/raidplan/section/export", { event: "eh-1", boss: BOSS })).file;
        const list = jest.spyOn(profileStore, "listProfiles").mockReturnValue([
            { id: "p-own", name: "Eigenes", builtin: false },
            { id: "def:forever-boss", name: "Mitgeliefert", builtin: true, versionId: "forever" },
        ]);
        const withProfile = (profileId) => importFile("/api/raidplan/section/import", { event: "eh-1", boss: BOSS }, { ...file, board: { ...file.board, profileId } });
        try {
            const kept = body(await withProfile("p-own"));
            expect(list).toHaveBeenCalledWith("500000");
            expect(kept.board.profileId).toBe("p-own");
            expect(kept.droppedRefs).toEqual([]);
            // a shipped profile of another game version is not one this tbc raid knows
            for (const id of ["def:forever-boss", "gibt-es-nicht"]) {
                const gone = body(await withProfile(id));
                expect(gone.board.profileId || "").toBe("");
                expect(gone.droppedRefs).toEqual(expect.arrayContaining([expect.objectContaining({ ref: `profile:${id}` })]));
            }
        } finally {
            list.mockRestore();
        }
    });
});

describe("template section", () => {
    function makeTemplate(serverId = "500000") {
        const created = templates.createTemplate(serverId, { name: "Montags-Raid", instanceIds: ["bt"] }).template;
        const board = { texts: [{ id: "t1", text: "Vorlage", x: 0.5, y: 0.5 }], slots: [{ id: "s1", kind: "tank", n: 1, label: "", x: 0.3, y: 0.3 }] };
        return templates.updateTemplate(serverId, created.id, { version: created.version, bosses: { [BOSS]: board } }).template;
    }

    it("exports and imports a template section of the active server", async () => {
        const t = makeTemplate();
        const r = await get("/api/raidplan/templates/section/export", { id: t.id, boss: BOSS });
        expect(status(r)).toBe(200);
        const file = body(r).file;
        expect(file).toMatchObject({ gameVersion: t.versionId, bossKey: BOSS });
        expect(file.board.slots).toEqual([expect.objectContaining({ kind: "tank", n: 1 })]);
        const imp = await importFile("/api/raidplan/templates/section/import", { id: t.id, boss: BOSS, libraryGuildId: "500000" }, file);
        expect(status(imp)).toBe(200);
        expect(body(imp).board.texts[0].text).toBe("Vorlage");
    });

    it("keeps a template of another server out and refuses a reader's import", async () => {
        const other = makeTemplate("999999");
        expect(status(await get("/api/raidplan/templates/section/export", { id: other.id, boss: BOSS, guildId: "999999" }))).toBe(404);
        const t = makeTemplate();
        const file = body(await get("/api/raidplan/templates/section/export", { id: t.id, boss: BOSS })).file;
        expect(status(await importFile("/api/raidplan/templates/section/import", { id: t.id, boss: BOSS, libraryGuildId: "999999" }, file))).toBe(409);
        mockUser = READER;
        expect(status(await importFile("/api/raidplan/templates/section/import", { id: t.id, boss: BOSS, libraryGuildId: "500000" }, file))).toBe(403);
        mockUser = ADMIN;
        expect(status(await get("/api/raidplan/templates/section/export", { id: other.id, boss: BOSS, guildId: "999999" }))).toBe(200);
    });
});
