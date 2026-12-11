// The raid plan API (src/web/apiRoutes/raidplan/raidplan.js): the area gate, the editor's
// payload, saving with the version check, publishing, map upload, profiles and
// the public read view. The stores are real, on scratch files.
let mockUser = null;
let mockViewer = null;
let mockTrusted = true;
jest.mock("../../../../src/web/http/apiMiddleware", () => require("../../../helpers/http").apiMiddlewareMock({ user: () => mockUser }));
jest.mock("../../../../src/web/http/apiBody", () => require("../../../helpers/http").apiBodyMock());
let mockRoleUser = null;
jest.mock("../../../../src/web/http/auth", () => ({ getUser: jest.fn(() => mockViewer), getActiveGuild: jest.fn(() => "500000"), getUserWithoutRank: jest.fn(() => mockRoleUser) }));
const mockEvents = {};
jest.mock("../../../../src/services/discord/roles/guildRoles", () => ({
    ...jest.requireActual("../../../../src/services/discord/roles/guildRoles"),
    serverIsTrusted: jest.fn(() => mockTrusted),
}));
jest.mock("../../../../src/stores/events/eventStore", () => ({
    ...jest.requireActual("../../../../src/stores/events/eventStore"),
    getEvent: jest.fn((id) => mockEvents[id] || null),
    isOwnEventId: jest.fn((id) => /^eh[-_]/.test(String(id))),
}));

const { readJsonBody, readRawBody } = require("../../../../src/web/http/apiBody");
const { requireCsrf } = require("../../../../src/web/http/apiMiddleware");
const { tempStoreFile } = require("../../../helpers/tempStore");
const { ownEvent } = require("../../../factories/events");
const store = require("../../../../src/stores/raidplan/raidplanStore");
const profiles = require("../../../../src/stores/raidplan/raidplanProfileStore");
const route = require("../../../../src/web/apiRoutes/raidplan/raidplan");
const { checkAccess, areasFor, UNGATED } = require("../../../../src/web/http/apiAccess");

// The orga is a role setting (permissions.userIsOrga), no area right: raider roles hold "raids" too.
const ORGA = { id: "orga", name: "Orga", isAdmin: false, isOrga: true, access: { raidplan: { read: true, write: true } } };
const READER = { id: "reader", isAdmin: false, access: { raidplan: { read: true, write: false } } };
const MEMBER = { id: "m", isAdmin: false, access: { signup: { read: true, write: true } } };
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);

const person = (userId, character, spec, role) => ({ userId, character, spec, role });
const APPROVED = {
    version: 1, approvedAt: 1, approvedBy: "orga",
    groups: [{ index: 1, slots: [person("u1", "Tanky", "Warrior-Protection", "tank"), person("u2", "Heally", "Priest-Holy", "healer")] }],
    bench: [person("u3", "Benchy", "Mage-Fire", "ranged")],
};

function eventWith(setup) {
    // #925: a raid of the active server (auth.getActiveGuild above); an unknown server would answer 404.
    return ownEvent({ id: "eh_1", guildId: "500000", title: "Black Temple", startTime: 1800000000, instanceIds: ["bt"], setup });
}

const { mockRes, status, json } = require("../../../helpers/http");
const body = (r) => { const p = json(r); return p.data || p.error; };

async function call(handler, user, payload, query = "") {
    mockUser = user;
    readJsonBody.mockResolvedValue(payload ? { libraryGuildId: "500000", ...payload } : {});
    const r = mockRes();
    await handler({ headers: {} }, r, new URL(`http://x/api/raidplan${query ? `?${query}` : ""}`));
    return r;
}

// A raider sees only the raids of the categories they may see (services/signups/eventVisibility.js):
// no event categories configured means every category, so the readers below see eh_1.
const settingsStore = require("../../../../src/stores/settings/settingsStore");
const rosterStore = require("../../../../src/stores/roster/rosterStore");
const realConfig = settingsStore.getConfig();
jest.spyOn(settingsStore, "getConfig");

beforeEach(() => {
    jest.clearAllMocks();
    settingsStore.getConfig.mockReturnValue({ ...realConfig, categoryIds: [], categoryRoles: {} });
    store.useFile(tempStoreFile("raidplans.json"));
    profiles.useFile(tempStoreFile("profiles.json"));
    mockViewer = null;
    for (const k of Object.keys(mockEvents)) delete mockEvents[k];
    mockEvents.eh_1 = eventWith({ groups: [{ index: 1, slots: [person("u1", "Tanky", "Warrior-Protection", "tank"), person("u9", "Drafty", "Rogue-Combat", "melee")] }], bench: [], approved: APPROVED });
});
afterAll(() => {
    store.useFile();
    profiles.useFile();
});

describe("access", () => {
    it("puts every path under raidplan, the public view under nothing but the token", () => {
        for (const p of ["/api/raidplan", "/api/raidplan/publish", "/api/raidplan/map", "/api/raidplan/map/delete", "/api/raidplan/profiles"]) {
            expect(areasFor(p)).toEqual(["raidplan"]);
            expect(checkAccess(p, "GET", READER)).toBeNull();
            expect(checkAccess(p, "PUT", READER)).toMatchObject({ status: 403 });
            expect(checkAccess(p, "POST", ORGA)).toBeNull();
            expect(checkAccess(p, "GET", MEMBER)).toMatchObject({ status: 403 });
            expect(checkAccess(p, "GET", null)).toMatchObject({ status: 401 });
        }
        expect(UNGATED.has("/api/raidplan/public")).toBe(true);
        expect(checkAccess("/api/raidplan/public", "GET", null)).toBeNull();
    });

    // The plan is its own area: running the events no longer brings the tactics along.
    it("refuses the event orga without a raidplan grant, on every path", () => {
        const EVENT_ORGA = { id: "eo", isAdmin: false, access: { raids: { read: true, write: true } } };
        const paths = route.routes.filter((r) => !r.auth).map((r) => r.path);
        expect(paths.length).toBeGreaterThan(20);
        for (const p of paths) {
            expect(checkAccess(p, "GET", EVENT_ORGA)).toMatchObject({ status: 403 });
            expect(checkAccess(p, "POST", EVENT_ORGA)).toMatchObject({ status: 403 });
        }
    });

    it("lets the canWrite of the editor follow raidplan write, not raids write", async () => {
        const both = { id: "b", isAdmin: false, access: { raids: { read: true, write: true }, raidplan: { read: true, write: false } } };
        expect(body(await call(route.getPlan, both, null, "event=eh_1")).canWrite).toBe(false);
    });

    it("answers a raider the plan of a raid of a foreign category with the 404 of an unknown one (eventVisibility.js)", async () => {
        // the event's category "cat1" is no event category: hidden from a raider, the orga sees it
        mockEvents.eh_1 = { ...mockEvents.eh_1, categoryId: "cat1" };
        settingsStore.getConfig.mockReturnValue({ ...realConfig, categoryIds: ["other"], categoryRoles: {} });
        const r = await call(route.getPlan, READER, null, "event=eh_1");
        expect(status(r)).toBe(404);
        expect(json(r).error.code).toBe("not_found");
        expect(status(await call(route.getPlan, ORGA, null, "event=eh_1"))).toBe(200);
        // the roster of cat1 opened its raids to everybody: the raider sees the plan too
        const roster = jest.spyOn(rosterStore, "rosterForCategory").mockReturnValue({ categoryId: "cat1", publicRaids: true, members: {} });
        expect(status(await call(route.getPlan, READER, null, "event=eh_1"))).toBe(200);
        roster.mockRestore();
    });
});

describe("GET /api/raidplan", () => {
    it("hands the editor the bosses, the current lineup (draft first) and the empty plan", async () => {
        const r = await call(route.getPlan, ORGA, null, "event=eh_1");
        expect(status(r)).toBe(200);
        const d = body(r);
        expect(d.canWrite).toBe(true);
        expect(d.plan).toMatchObject({ version: 0, status: "draft", publicPath: "", bosses: {} });
        // the event's Standard (#524) first, then "Allgemein" and the bosses
        expect(d.bosses[0]).toMatchObject({ key: "defaults", defaults: true, name: "Standard" });
        expect(d.bosses[1]).toMatchObject({ key: "general" });
        expect(d.bosses[2]).toMatchObject({ key: "bt/high-warlord-najentus", mapUrl: "" });
        expect(d.roster.map((p) => p.userId)).toEqual(["u1", "u9"]);
        expect(d.roster[0]).toMatchObject({ character: "Tanky", role: "tank", classColor: "#C79C6E", group: 1 });
        expect(d.roster[0].iconUrl).toMatch(/^https:\/\/wow\.zamimg\.com\/images\/wow\/icons\//);
        expect(d.hasApprovedSetup).toBe(true);
        expect(d.profiles).toEqual([]);
    });

    it("falls back to the approved lineup and tells a reader they may not write", async () => {
        mockEvents.eh_1 = eventWith({ approved: APPROVED });
        const d = body(await call(route.getPlan, READER, null, "event=eh_1"));
        expect(d.canWrite).toBe(false);
        expect(d.roster.map((p) => p.userId)).toEqual(["u1", "u2", "u3"]);
    });

    it("has no players and a hint without any setup, and no bosses without an instance", async () => {
        mockEvents.eh_1 = { ...eventWith(null), instanceIds: [] };
        const d = body(await call(route.getPlan, ORGA, null, "event=eh_1"));
        expect(d.roster).toEqual([]);
        expect(d.hasApprovedSetup).toBe(false);
        expect(d.bosses).toEqual([]);
    });

    it("answers 409 for a Raid-Helper event and 404 for a missing one", async () => {
        // #925: a Raid-Helper id no server knows is foreign to the orga (404, fail closed); a full admin learns it is one (409).
        expect(status(await call(route.getPlan, ORGA, null, "event=12345"))).toBe(404);
        expect(status(await call(route.getPlan, { ...ORGA, isAdmin: true }, null, "event=12345"))).toBe(409);
        expect(status(await call(route.getPlan, ORGA, null, "event=eh_nope"))).toBe(404);
    });

    it("shows the url of the boss map or of the instance map", async () => {
        store.saveMap("bt", PNG);
        store.saveMap("bt/supremus", PNG);
        const d = body(await call(route.getPlan, ORGA, null, "event=eh_1"));
        expect(d.bosses.find((b) => b.key === "bt/high-warlord-najentus")).toMatchObject({ mapUrl: expect.stringMatching(/^\/rp-map\/bt\?v=\d+$/), ownMap: false, instanceMap: true });
        expect(d.bosses.find((b) => b.key === "bt/supremus")).toMatchObject({ mapUrl: expect.stringMatching(/^\/rp-map\/bt\/supremus\?v=\d+$/), ownMap: true });
    });
});

describe("PUT /api/raidplan", () => {
    const tokens = [{ userId: "u1", x: 0.3, y: 0.4 }, { userId: "u2", x: 0.5, y: 0.5 }];

    it("saves for players of the current lineup only and answers with the new version", async () => {
        const r = await call(route.putPlan, ORGA, { event: "eh_1", version: 0, bosses: { "bt/supremus": { tokens, targets: [{ title: "MT", userIds: ["u1", "u9"] }] } } });
        expect(status(r)).toBe(200);
        const d = body(r);
        expect(d.plan.version).toBe(1);
        // u2 is only in the approved setup, not in the draft the editor works on
        expect(d.plan.bosses["bt/supremus"].tokens.map((t) => t.userId)).toEqual(["u1"]);
        expect(d.plan.bosses["bt/supremus"].targets[0].userIds).toEqual(["u1", "u9"]);
        expect(d.dropped).toBe(1);
    });

    it("answers 409 on a stale version and 400 on a malformed plan", async () => {
        await call(route.putPlan, ORGA, { event: "eh_1", version: 0, bosses: {} });
        const stale = await call(route.putPlan, ORGA, { event: "eh_1", version: 0, bosses: {} });
        expect(status(stale)).toBe(409);
        expect(body(stale).code).toBe("conflict");
        expect(status(await call(route.putPlan, ORGA, { event: "eh_1", version: 1, bosses: "x" }))).toBe(400);
    });

    it("refuses a reader, a missing CSRF token and a foreign event", async () => {
        expect(status(await call(route.putPlan, READER, { event: "eh_1", version: 0, bosses: {} }))).toBe(403);
        requireCsrf.mockReturnValueOnce(false);
        const r = await call(route.putPlan, ORGA, { event: "eh_1", version: 0, bosses: {} });
        expect(r.writeHead).not.toHaveBeenCalled();
        expect(store.getPlan("eh_1")).toBeNull();
        expect(status(await call(route.putPlan, ORGA, { event: "999", version: 0, bosses: {} }))).toBe(404); // #925: unknown server
        expect(status(await call(route.putPlan, { ...ORGA, isAdmin: true }, { event: "999", version: 0, bosses: {} }))).toBe(409);
    });

    it("only keeps a profile id that exists", async () => {
        const { profile } = profiles.createProfile("500000", { name: "Tanks" });
        const d = body(await call(route.putPlan, ORGA, {
            event: "eh_1", version: 0,
            bosses: { "bt/supremus": { profileId: profile.id }, "bt/shade-of-akama": { profileId: "ghost", notes: "x" } },
        }));
        expect(d.plan.bosses["bt/supremus"].profileId).toBe(profile.id);
        expect(d.plan.bosses["bt/shade-of-akama"].profileId).toBe("");
    });
});

describe("suggestions (#501: role of the row, tanks, load)", () => {
    beforeEach(() => {
        const slots = [person("m1", "Tankmage", "Mage-Frost", "ranged"), person("m2", "Frosty", "Mage-Frost", "ranged"),
            person("s1", "Enhy", "Shaman-Enhancement", "melee"), person("s2", "Elly", "Shaman-Elemental", "ranged")];
        mockEvents.eh_1 = eventWith({ groups: [{ index: 1, slots }], bench: [], approved: { ...APPROVED, groups: [{ index: 1, slots }], bench: [] } });
    });
    it("passes the row's role and the board's other rows (a mage tank) to the ranking", async () => {
        const kick = (extra) => call(route.postSuggest, ORGA, { event: "eh_1", type: "kick", slots: [], ...extra }).then(body);
        const tankRow = { id: "t", type: "tank", assignees: ["user:m1"], targets: [] };
        expect((await kick({ preferredClasses: ["Mage"], context: [tankRow] })).assignments[0].assignees).toEqual(["user:m2"]);
        expect((await kick({ preferredClasses: ["Mage"] })).assignments[0].assignees).toEqual(["user:m1", "user:m2"]);
        const ranged = await kick({ preferredClasses: ["Shaman"], preferredRole: "ranged" });
        expect(ranged.assignments[0]).toMatchObject({ assignees: ["user:s2", "user:s1"], preferredRole: "ranged" });
        expect((await kick({ preferredClasses: ["Shaman"], preferredRole: "nonsense" })).assignments[0].assignees).toEqual(["user:s1", "user:s2"]);
    });
});

describe("publishing", () => {
    it("publishes with a link, withdraws it and rotates it", async () => {
        const on = body(await call(route.postPublish, ORGA, { event: "eh_1", published: true }));
        expect(on.plan.status).toBe("published");
        expect(on.plan.publicPath).toMatch(/^\/p\/[A-Za-z0-9_-]{16,}$/);
        const off = body(await call(route.postPublish, ORGA, { event: "eh_1", published: false }));
        expect(off.plan.status).toBe("draft");
        expect(off.plan.publicPath).toBe(on.plan.publicPath);
        const rotated = body(await call(route.postPublish, ORGA, { event: "eh_1", published: true, rotate: true }));
        expect(rotated.plan.publicPath).not.toBe(on.plan.publicPath);
    });

    it("needs write access", async () => {
        expect(status(await call(route.postPublish, READER, { event: "eh_1", published: true }))).toBe(403);
        expect(store.getPlan("eh_1")).toBeNull();
    });
});

describe("room map upload", () => {
    const upload = async (user, key, buffer) => {
        mockUser = user;
        readRawBody.mockResolvedValue(buffer);
        const r = mockRes();
        await route.postMap({ headers: {} }, r, new URL(`http://x/api/raidplan/map?key=${encodeURIComponent(key)}&libraryGuildId=500000`));
        return r;
    };

    it("stores a real image and removes it again", async () => {
        expect(status(await upload(ORGA, "bt/supremus", PNG))).toBe(200);
        expect(store.readMap("bt/supremus").mime).toBe("image/png");
        const r = await call(route.postMapDelete, ORGA, { key: "bt/supremus" });
        expect(body(r)).toMatchObject({ removed: true });
        expect(store.readMap("bt/supremus")).toBeNull();
    });

    it("refuses other files, huge files, unknown keys and readers", async () => {
        expect(status(await upload(ORGA, "bt/supremus", Buffer.from("<svg onload=alert(1)></svg>")))).toBe(400);
        expect(status(await upload(ORGA, "bt/supremus", null))).toBe(413);
        expect(status(await upload(ORGA, "../../x", PNG))).toBe(400);
        expect(status(await upload(READER, "bt/supremus", PNG))).toBe(403);
        expect(store.readMap("bt/supremus")).toBeNull();
        expect(status(await call(route.postMapDelete, ORGA, { key: "nope" }))).toBe(400);
    });

    it("refuses an upload and a removal that name no map at all", async () => {
        mockUser = ORGA;
        readRawBody.mockResolvedValue(PNG);
        const r = mockRes();
        await route.postMap({ headers: {} }, r, new URL("http://x/api/raidplan/map?libraryGuildId=500000"));
        expect(status(r)).toBe(400);
        expect(status(await call(route.postMapDelete, ORGA, {}))).toBe(400);
    });

    // A default map serves every server (store.mapForBoss): the server-admin rank alone may not touch
    // it, the maps of a raid or of a server's template stay open to it.
    describe("with the server-admin rank (#1072)", () => {
        const templates = require("../../../../src/stores/raidplan/raidplanTemplateStore");
        const RANK = { id: "rank", name: "Rang", isAdmin: false, isOrga: true, isServerAdmin: true, access: { raidplan: { read: true, write: true } } };
        const NO_ROLE = { id: "rank", isAdmin: false, access: {} };
        const ROLE_RAIDPLAN = { id: "rank", isAdmin: false, access: { raidplan: { read: true, write: true } } };

        beforeEach(() => { templates.useFile(tempStoreFile("templates.json")); });
        afterAll(() => { templates.useFile(); });

        it("refuses an upload to a default map when only the rank gives the right", async () => {
            mockRoleUser = NO_ROLE;
            const r = await upload(RANK, "bt/supremus", PNG);
            expect(status(r)).toBe(403);
            expect(body(r).code).toBe("forbidden");
            expect(store.readMap("bt/supremus")).toBeNull();
        });

        it("refuses deleting a default map when only the rank gives the right", async () => {
            store.saveMap("bt/supremus", PNG);
            mockRoleUser = NO_ROLE;
            const r = await call(route.postMapDelete, RANK, { key: "bt/supremus" });
            expect(status(r)).toBe(403);
            expect(body(r).code).toBe("forbidden");
            expect(store.readMap("bt/supremus").mime).toBe("image/png");
        });

        it("keeps both for a Discord admin with a role that holds raidplan", async () => {
            mockRoleUser = ROLE_RAIDPLAN;
            expect(status(await upload(RANK, "bt/supremus", PNG))).toBe(200);
            expect(store.readMap("bt/supremus").mime).toBe("image/png");
            expect(status(await call(route.postMapDelete, RANK, { key: "bt/supremus" }))).toBe(200);
            expect(store.readMap("bt/supremus")).toBeNull();
        });

        it("leaves the maps of a raid and of a template open to the rank", async () => {
            mockRoleUser = NO_ROLE;
            const template = templates.createTemplate("500000", { name: "Montag", category: "Raid", instanceIds: ["bt"] }).template;
            mockEvents["eh-map"] = eventWith({ approved: APPROVED });
            for (const key of ["e/eh-map/bt/supremus", `t/${template.id}/bt/supremus`]) {
                expect(status(await upload(RANK, key, PNG))).toBe(200);
                expect(store.readMap(key).mime).toBe("image/png");
                expect(status(await call(route.postMapDelete, RANK, { key }))).toBe(200);
                expect(store.readMap(key)).toBeNull();
            }
        });

        // #1073: a default map serves every server, so a role on a server without the mark opens none:
        // getUserWithoutRank leaves the roles out there (auth.test.js), for the holder of no rank as well.
        describe("on a server without the mark", () => {
            beforeEach(() => {
                mockTrusted = false;
                mockRoleUser = NO_ROLE;
            });
            afterEach(() => { mockTrusted = true; });

            it.each([["the rank with a role", RANK], ["a role without the rank", { ...RANK, isServerAdmin: undefined }]])("refuses %s on a default map", async (_who, user) => {
                const refused = await upload(user, "bt/supremus", PNG);
                expect(status(refused)).toBe(403);
                expect(body(refused).code).toBe("forbidden");
                expect(store.readMap("bt/supremus")).toBeNull();
                store.saveMap("bt/supremus", PNG);
                expect(status(await call(route.postMapDelete, user, { key: "bt/supremus" }))).toBe(403);
                expect(store.readMap("bt/supremus").mime).toBe("image/png");
                store.deleteMap("bt/supremus");
            });

            it("leaves the maps of a raid and of a template open", async () => {
                const template = templates.createTemplate("500000", { name: "Montag", category: "Raid", instanceIds: ["bt"] }).template;
                mockEvents["eh-map"] = eventWith({ approved: APPROVED });
                for (const key of ["e/eh-map/bt/supremus", `t/${template.id}/bt/supremus`]) {
                    expect(status(await upload(RANK, key, PNG))).toBe(200);
                }
            });

            it("leaves a full admin untouched", async () => {
                const admin = { id: "a", name: "A", isAdmin: true, isOrga: true, access: { raidplan: { read: true, write: true } } };
                expect(status(await upload(admin, "bt/supremus", PNG))).toBe(200);
                expect(store.readMap("bt/supremus").mime).toBe("image/png");
            });
        });

        it("does not ask anyone without the rank", async () => {
            const { getUserWithoutRank } = require("../../../../src/web/http/auth");
            expect(status(await upload(ORGA, "bt/supremus", PNG))).toBe(200);
            expect(getUserWithoutRank).not.toHaveBeenCalled();
        });
    });
});

describe("tactic profiles", () => {
    it("creates, lists, renames and deletes", async () => {
        const created = body(await call(route.postProfile, ORGA, { name: "Tanks", category: "Tank", targets: [{ title: "MT" }] }));
        expect(created.profile).toMatchObject({ name: "Tanks", category: "Tank" });
        expect(created.categories).toEqual(expect.arrayContaining(["Tank"]));
        const list = body(await call(route.getProfiles, READER));
        expect(list.profiles.filter((p) => !p.builtin)).toHaveLength(1);
        const renamed = body(await call(route.patchProfile, ORGA, { id: created.profile.id, name: "Tanks P2" }));
        expect(renamed.profile.name).toBe("Tanks P2");
        expect(status(await call(route.deleteProfile, ORGA, { id: created.profile.id }))).toBe(200);
        expect(status(await call(route.deleteProfile, ORGA, { id: created.profile.id }))).toBe(404);
        expect(status(await call(route.patchProfile, ORGA, { id: "nope", name: "x" }))).toBe(404);
    });

    it("answers 400 for a bad profile and refuses a reader", async () => {
        expect(status(await call(route.postProfile, ORGA, { name: "" }))).toBe(400);
        expect(status(await call(route.postProfile, READER, { name: "x" }))).toBe(403);
        expect(profiles.listProfiles("500000").filter((p) => !p.builtin)).toEqual([]);
    });

    it("also arrives in the editor payload", async () => {
        profiles.createProfile("500000", { name: "Heiler", category: "Heiler" });
        expect(body(await call(route.getPlan, ORGA, null, "event=eh_1")).profiles).toHaveLength(1);
    });
});

describe("GET /api/raidplan/public", () => {
    async function publish() {
        await call(route.putPlan, ORGA, {
            event: "eh_1", version: 0,
            bosses: {
                "bt/supremus": {
                    tokens: [{ userId: "u1", x: 0.2, y: 0.3 }, { userId: "u9", x: 0.6, y: 0.6 }],
                    targets: [{ title: "Main-Tank", userIds: ["u1", "u9"] }], notes: "Hi",
                },
            },
        });
        const on = body(await call(route.postPublish, ORGA, { event: "eh_1", published: true }));
        return on.plan.publicPath.replace("/p/", "");
    }

    const publicGet = async (token, viewer = null) => {
        mockViewer = viewer;
        const r = mockRes();
        await route.getPublic({ headers: {} }, r, new URL(`http://x/api/raidplan/public?token=${token}`));
        return r;
    };

    it("needs no login and names only what the approved setup knows (never a draft)", async () => {
        const token = await publish();
        const r = await publicGet(token);
        expect(status(r)).toBe(200);
        const d = body(r);
        expect(d.event).toEqual({ title: "Black Temple", startTime: 1800000000 });
        expect(d.bosses).toHaveLength(1);
        expect(d.bosses[0]).toMatchObject({ key: "bt/supremus", name: "Supremus", notes: "Hi", profileName: "" });
        // u9 exists only in the draft: not on the public page, on no row
        expect(d.bosses[0].tokens.map((t) => t.userId)).toEqual(["u1"]);
        // the old task rows are handed out as assignments: title = the task, the player who is in the approved setup = the assignee
        expect(d.bosses[0].targets).toEqual([]);
        expect(d.bosses[0].assignments[0]).toMatchObject({ type: "other", assignees: ["user:u1"] });
        expect(d.roster.map((p) => p.userId)).toEqual(["u1"]);
        expect(JSON.stringify(d)).not.toContain("Drafty");
        expect(d).toMatchObject({ me: "", loggedIn: false });
    });

    it("hands out the raid's game version with its colour, the page's accent (#742)", async () => {
        const d = body(await publicGet(await publish()));
        expect(d.version).toMatchObject({ id: "tbc", custom: false });
        expect(d.version.color).toMatch(/^#[0-9a-f]{6}$/i);
    });

    it("marks the viewer's own token when they are logged in and in the plan", async () => {
        const token = await publish();
        expect(body(await publicGet(token, { id: "u1" }))).toMatchObject({ me: "u1", loggedIn: true });
        expect(body(await publicGet(token, { id: "outsider" }))).toMatchObject({ me: "", loggedIn: true });
    });

    it("shows the name of the profile the board was built from", async () => {
        const { profile } = profiles.createProfile("500000", { name: "Tanks P1" });
        await call(route.putPlan, ORGA, { event: "eh_1", version: 0, bosses: { "bt/supremus": { profileId: profile.id, notes: "x" } } });
        const on = body(await call(route.postPublish, ORGA, { event: "eh_1", published: true }));
        expect(body(await publicGet(on.plan.publicPath.replace("/p/", ""))).bosses[0].profileName).toBe("Tanks P1");
    });

    it("carries an ETag and answers a bare 304 while nothing changed, a new body after a save (#555)", async () => {
        const token = await publish();
        const first = await publicGet(token);
        const tag = first.writeHead.mock.calls[0][1].ETag;
        expect(tag).toMatch(/^"[\w-]{27}"$/);
        const again = mockRes();
        await route.getPublic({ headers: { "if-none-match": tag } }, again, new URL(`http://x/api/raidplan/public?token=${token}`));
        expect(status(again)).toBe(304);
        expect(again.writeHead.mock.calls[0][1].ETag).toBe(tag);
        expect(again.end).toHaveBeenCalledWith();
        const plan = store.getPlan("eh_1");
        await call(route.putPlan, ORGA, { event: "eh_1", version: plan.version, bosses: { "bt/supremus": { tokens: [{ userId: "u1", x: 0.2, y: 0.3 }], notes: "Changed" } } });
        const after = mockRes();
        await route.getPublic({ headers: { "if-none-match": tag } }, after, new URL(`http://x/api/raidplan/public?token=${token}`));
        expect(status(after)).toBe(200);
        expect(after.writeHead.mock.calls[0][1].ETag).not.toBe(tag);
        expect(body(after).bosses[0].notes).toBe("Changed");
    });

    it("answers one and the same 404 for unknown, malformed, withdrawn and orphaned tokens", async () => {
        const token = await publish();
        for (const bad of ["", "x", "aaaaaaaaaaaaaaaaaaaaaaaa"]) expect(status(await publicGet(bad))).toBe(404);
        await call(route.postPublish, ORGA, { event: "eh_1", published: false });
        const withdrawn = await publicGet(token);
        expect(status(withdrawn)).toBe(404);
        await call(route.postPublish, ORGA, { event: "eh_1", published: true });
        delete mockEvents.eh_1;
        const orphan = await publicGet(token);
        expect(status(orphan)).toBe(404);
        expect(orphan.end.mock.calls[0][0]).toBe(withdrawn.end.mock.calls[0][0]);
    });

    describe("sections left out of the sheet", () => {
        async function publishTwo(flags) {
            await call(route.putPlan, ORGA, {
                event: "eh_1", version: 0,
                bosses: {
                    "bt/supremus": { tokens: [{ userId: "u1", x: 0.2, y: 0.3 }], notes: "BOSS-SECRET-NOTE", ...(flags.boss || {}) },
                    "bt/trash": { notes: "TRASH-SECRET-NOTE", texts: [{ text: "TRASH-TEXT", x: 0.5, y: 0.5 }], ...(flags.trash || {}) },
                },
            });
            const on = body(await call(route.postPublish, ORGA, { event: "eh_1", published: true }));
            return on.plan.publicPath.replace("/p/", "");
        }

        it("delivers every section by default (a plan from before the switch: all in)", async () => {
            const d = body(await publicGet(await publishTwo({})));
            expect(d.bosses.map((b) => b.key)).toEqual(["bt/supremus", "bt/trash"]);
            expect(d.hiddenCount).toBe(0);
        });

        it("does not deliver an excluded section at all: no chip, no notes, no objects, no players", async () => {
            const d = body(await publicGet(await publishTwo({ trash: { inSheet: false } })));
            expect(d.bosses.map((b) => b.key)).toEqual(["bt/supremus"]);
            expect(d.hiddenCount).toBe(1);
            const text = JSON.stringify(d);
            expect(text).not.toContain("TRASH-SECRET-NOTE");
            expect(text).not.toContain("TRASH-TEXT");
            expect(text).toContain("BOSS-SECRET-NOTE");
        });

        it("a player only an excluded section names is not in the public roster", async () => {
            const d = body(await publicGet(await publishTwo({ boss: { inSheet: false } })));
            expect(d.bosses.map((b) => b.key)).toEqual(["bt/trash"]);
            expect(d.roster).toEqual([]);
            expect(JSON.stringify(d)).not.toContain("BOSS-SECRET-NOTE");
        });

        it("all sections excluded: nothing is delivered, only how many are held back", async () => {
            const d = body(await publicGet(await publishTwo({ boss: { inSheet: false }, trash: { inSheet: false } })));
            expect(d.bosses).toEqual([]);
            expect(d.roster).toEqual([]);
            expect(d.hiddenCount).toBe(2);
            expect(JSON.stringify(d)).not.toContain("SECRET");
        });

        it("the editor still gets the excluded section with all its data", async () => {
            await publishTwo({ trash: { inSheet: false } });
            const v = body(await call(route.getPlan, ORGA, null, "event=eh_1"));
            expect(v.plan.bosses["bt/trash"]).toMatchObject({ inSheet: false, notes: "TRASH-SECRET-NOTE" });
        });
    });

    describe("a section without its map", () => {
        async function publishMap(showMap) {
            await call(route.putPlan, ORGA, {
                event: "eh_1", version: 0,
                bosses: { "bt/supremus": { showMap, tokens: [{ userId: "u1", x: 0.2, y: 0.3 }], texts: [{ text: "MAP-TEXT", x: 0.5, y: 0.5 }], notes: "Hi", autoPos: { "t:r1:1": { x: 0.25, y: 0.75 } }, autoStyle: { "t:r1:1": { size: 19 } }, autoScale: 0.5 } },
            });
            const on = body(await call(route.postPublish, ORGA, { event: "eh_1", published: true }));
            return body(await publicGet(on.plan.publicPath.replace("/p/", ""))).bosses[0];
        }

        it("sends a task row's \"Auf Map setzen\" (#498): the page derives its tokens like a tank row's", async () => {
            await call(route.putPlan, ORGA, {
                event: "eh_1", version: 0,
                bosses: { "bt/supremus": { assignments: [{ id: "k1", type: "kick", title: "", spell: null, assignees: ["slot:melee:1"], targets: [], note: "", onMap: true }], autoPos: { "t:k1:1": { x: 0.4, y: 0.6 } } } },
            });
            const on = body(await call(route.postPublish, ORGA, { event: "eh_1", published: true }));
            const b = body(await publicGet(on.plan.publicPath.replace("/p/", ""))).bosses[0];
            expect(b.assignments[0]).toMatchObject({ id: "k1", type: "kick", onMap: true });
            expect(b.autoPos).toEqual({ "t:k1:1": { x: 0.4, y: 0.6 } });
        });

        it("sends the map and its objects while it is shown", async () => {
            const b = await publishMap(true);
            expect(b.showMap).toBe(true);
            expect(b.tokens).toHaveLength(1);
            // the page derives what the tank rows put on the map: it gets the switch and the moved positions
            expect(b).toMatchObject({ autoPlace: true, autoPos: { "t:r1:1": { x: 0.25, y: 0.75 } }, autoStyle: { "t:r1:1": { size: 19 } }, autoScale: 0.5 });
            expect(JSON.stringify(b)).toContain("MAP-TEXT");
        });

        it("sends no map url and no objects when it is hidden, the rest of the section stays", async () => {
            const b = await publishMap(false);
            expect(b).toMatchObject({ key: "bt/supremus", showMap: false, mapUrl: "", notes: "Hi", tokens: [], marks: [], icons: [], zones: [], lines: [], texts: [], autoPos: {}, autoStyle: {} });
            expect(JSON.stringify(b)).not.toContain("MAP-TEXT");
            // the editor still holds the objects
            const v = body(await call(route.getPlan, ORGA, null, "event=eh_1"));
            expect(v.plan.bosses["bt/supremus"]).toMatchObject({ showMap: false, tokens: [{ userId: "u1" }] });
        });
    });

    it("a role group names every raider of that role for the page (\"Meine Aufgaben\"), a flex role on the boss wins; the flex roles go along", async () => {
        await call(route.putPlan, ORGA, { event: "eh_1", version: 0, bosses: { "bt/supremus": { assignments: [{ id: "a", type: "other", assignees: ["role:ranged"], targets: [] }], roles: { u1: "ranged" } } } });
        const on = body(await call(route.postPublish, ORGA, { event: "eh_1", published: true }));
        const d = body(await publicGet(on.plan.publicPath.replace("/p/", "")));
        // u1 is a tank who plays ranged here; u3 (ranged by spec) sits on the bench: not part of the plan (#529); u2 (healer) is not named
        expect(d.roster.map((p) => p.userId).sort()).toEqual(["u1"]);
        expect(d.bosses[0].roles).toEqual({ u1: "ranged" });
        expect(d.bosses[0].assignments[0].assignees).toEqual(["role:ranged"]);
    });

    it("leaves out bosses nobody planned", async () => {
        const token = await publish();
        expect(body(await publicGet(token)).bosses.map((b) => b.key)).toEqual(["bt/supremus"]);
    });
});

describe("what a raider counts as", () => {
    const { resolveRole } = require("../../../../src/web/raidplan/raidplan");
    const spec = (role) => ({ role });

    it("takes the placed role when it is one of the four, else the spec's, else dps", () => {
        expect(resolveRole("melee", spec("ranged"))).toBe("melee");
        expect(resolveRole("tank", spec("melee"))).toBe("tank");
        expect(resolveRole("", spec("ranged"))).toBe("ranged");
        expect(resolveRole("dps", spec("melee"))).toBe("melee");
        expect(resolveRole("", null)).toBe("dps");
        expect(resolveRole(undefined, spec("weird"))).toBe("dps");
    });

    it("classifies every TBC spec of the rule set as tank, healer, melee or ranged", () => {
        const { rulesFor } = require("../../../../src/config/gameVersions");
        const roles = {};
        for (const c of rulesFor("tbc").classes) for (const sp of c.specs) roles[sp.key] = resolveRole("", sp);
        for (const key of ["Rogue-Combat", "Warrior-Arms", "Warrior-Fury", "Paladin-Retribution", "Shaman-Enhancement", "Druid-Feral"]) expect(roles[key]).toBe("melee");
        for (const key of ["Mage-Fire", "Warlock-Destruction", "Hunter-BeastMastery", "Priest-Shadow", "Shaman-Elemental", "Druid-Balance"]) expect(roles[key]).toBe("ranged");
        for (const key of ["Warrior-Protection", "Paladin-Protection", "Druid-Guardian"]) expect(roles[key]).toBe("tank");
        for (const key of ["Priest-Holy", "Priest-Discipline", "Paladin-Holy", "Shaman-Restoration", "Druid-Restoration"]) expect(roles[key]).toBe("healer");
        expect(Object.values(roles).filter((r) => r === "dps")).toEqual([]);
    });
});

describe("the event's Standard (#524): saved with the plan, inherited by every boss in the read view", () => {
    const heal = (id, assignees, targets, extra = {}) => ({ id, type: "heal", title: "", spell: null, assignees, targets, note: "", suggested: false, ...extra });
    async function publishWith(bosses) {
        const saved = await call(route.putPlan, ORGA, { event: "eh_1", version: 0, bosses });
        expect(status(saved)).toBe(200);
        const on = body(await call(route.postPublish, ORGA, { event: "eh_1", published: true }));
        mockViewer = null;
        const r = mockRes();
        await route.getPublic({ headers: {} }, r, new URL(`http://x/api/raidplan/public?token=${on.plan.publicPath.replace("/p/", "")}`));
        return body(r);
    }

    it("saves the Standard; a boss without a board of its own shows its inherited rows, the boss target resolved for it", async () => {
        const d = await publishWith({
            defaults: { assignments: [
                { id: "d1", type: "tank", title: "", spell: null, assignees: ["user:u1"], targets: [{ kind: "mob", ref: "b:this", name: "", icon: "" }], note: "", suggested: false },
                heal("d2", ["class:Priest:1"], [{ kind: "player", ref: "u1" }]),
            ] },
        });
        expect(store.getPlan("eh_1").bosses.defaults.assignments.map((a) => a.id)).toEqual(["d1", "d2"]);
        // every boss and the trash inherit, "Allgemein" does not; the Standard itself is no section of the sheet
        expect(d.bosses.map((b) => b.key)).not.toContain("defaults");
        expect(d.bosses.map((b) => b.key)).not.toContain("general");
        const sup = d.bosses.find((b) => b.key === "bt/supremus");
        expect(sup.assignments.map((a) => a.type)).toEqual(["tank", "heal"]);
        expect(sup.assignments[0]).toMatchObject({ assignees: ["user:u1"], origin: "d1", targets: [{ kind: "mob", ref: "b:bt/supremus", name: "Supremus" }] });
        // the class reference is resolved against the approved setup, like any row of the section
        expect(sup.assignments[1].assignees).toEqual(["user:u2"]);
        expect(d.bosses.find((b) => b.key === "bt/trash").assignments[0].targets).toEqual([]);
    });

    it("a boss that deviated shows its own row in the default's place, a hidden row not at all", async () => {
        const d = await publishWith({
            defaults: { assignments: [heal("d1", ["user:u2"], [{ kind: "player", ref: "u1" }]), heal("d2", ["user:u2"], [{ kind: "group", ref: "1" }])] },
            "bt/supremus": { assignments: [heal("own", ["user:u1"], [{ kind: "player", ref: "u2" }], { origin: "d1" })], inheritOff: ["d1"] },
            "bt/gurtogg-bloodboil": { inheritOff: ["d2"] },
        });
        const sup = d.bosses.find((b) => b.key === "bt/supremus");
        expect(sup.assignments.map((a) => a.id)).toEqual(["own", "d2"]);
        const gur = d.bosses.find((b) => b.key === "bt/gurtogg-bloodboil");
        expect(gur.assignments.map((a) => a.id)).toEqual(["d1"]);
    });

    it("a plan without a Standard reads as before: only boards of its own are listed", async () => {
        const d = await publishWith({ "bt/supremus": { notes: "x" } });
        expect(d.bosses.map((b) => b.key)).toEqual(["bt/supremus"]);
    });
});
