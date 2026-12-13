// Gemeinsame Raid-Zentralen über den echten Router (src/web/apiRoutes/events/raidHubs.js):
// nur der aktive Server, Kategorien und Kanäle nur von dort, Bereich `settings`.
let mockUser = null;
jest.mock("../../../../src/web/http/auth", () => ({ getUser: () => mockUser, checkCsrf: () => true }));
let mockActive = "";
jest.mock("../../../../src/web/http/activeGuild", () => ({ activeGuildFor: () => mockActive }));
let mockChannels = new Map();
jest.mock("../../../../src/services/discord/discord", () => ({
    getGuild: jest.fn((id) => (id === "111111111111111111" ? { id, name: "PuGs" } : null)),
    getClient: () => ({ channels: { cache: { get: (id) => mockChannels.get(id) || null } } }),
}));
let mockConfig = {};
jest.mock("../../../../src/stores/settings/settingsStore", () => ({
    ...jest.requireActual("../../../../src/stores/settings/settingsStore"),
    getConfig: () => mockConfig,
}));
// the category's server: CAT_A/CAT_B on G1, CAT_OTHER on G2
const mockCatGuild = { "211111111111111111": "111111111111111111", "222222222222222222": "111111111111111111", "233333333333333333": "999999999999999999" };
jest.mock("../../../../src/services/signups/raidHubPanel", () => ({
    hubCategories: (hub, cfg) => (hub.categoryIds || []).filter((id) => (cfg.categoryIds || []).includes(id) && mockCatGuild[id] === hub.guildId),
    hubOneVersion: (ids, cfg) => new Set(ids.map((id) => (cfg.categoryVersion || {})[id] || "tbc")).size === 1,
    postHub: jest.fn(),
    removeHub: jest.fn(),
    deleteHub: jest.fn(),
    refreshHubs: jest.fn(async () => {}),
}));
// the server/category context is read once per request and handed to hubCategories (mocked above)
jest.mock("../../../../src/services/categories/categoryGuild", () => ({ categoryContext: jest.fn(() => ({})) }));
jest.mock("../../../../src/services/signups/availabilityPanel", () => ({
    categoryNameFor: (id) => ({ "211111111111111111": "Kara PuG", "222222222222222222": "Gruul PuG" })[id] || "",
}));

const raidHubPanel = require("../../../../src/services/signups/raidHubPanel");
const hubStore = require("../../../../src/stores/events/raidHubStore");
const route = require("../../../../src/web/apiRoutes/events/raidHubs");
const { emptyAccess } = require("../../../../src/config/permissions");
const { tempStoreFile } = require("../../../helpers/tempStore");
const { routerClient, status, body } = require("../../../helpers/http");

const { get, post, request } = routerClient(route);
const G1 = "111111111111111111";
const G2 = "999999999999999999";
const CAT_A = "211111111111111111";
const CAT_B = "222222222222222222";
const CAT_OTHER = "233333333333333333";
const CH_G1 = "311111111111111111";
const CH_G2 = "399999999999999999";
const ADMIN = { id: "1", name: "Admin", isAdmin: true };
const withSettings = (write) => ({ id: "7", name: "Bob", isAdmin: false, access: { ...emptyAccess(), settings: { read: true, write } } });

const makeHub = (guildId = G1, categoryIds = [CAT_A, CAT_B], name = "PuG") => hubStore.createHub({ guildId, name, categoryIds }, { by: "1" }).hub;

beforeAll(() => hubStore.useFile(tempStoreFile("raid-hubs-route.json")));
afterAll(() => hubStore.useFile(null));
beforeEach(() => {
    jest.clearAllMocks();
    for (const h of hubStore.listHubs()) hubStore.deleteHub(h.id);
    mockUser = withSettings(true);
    mockActive = G1;
    mockConfig = { categoryIds: [CAT_A, CAT_B, CAT_OTHER] };
    mockChannels = new Map([[CH_G1, { guildId: G1 }], [CH_G2, { guildId: G2 }]]);
});

describe("apiRoutes/raidHubs", () => {
    it("lists only the active server's hubs and raid categories", async () => {
        const own = makeHub();
        makeHub(G2, [CAT_OTHER], "Fremd");
        const res = await get("/api/raid-hubs");
        expect(status(res)).toBe(200);
        const data = body(res);
        expect(data.guildId).toBe(G1);
        expect(data.hubs.map((h) => h.id)).toEqual([own.id]);
        expect(data.hubs[0]).toEqual(expect.objectContaining({ name: "PuG", categoryIds: [CAT_A, CAT_B], channelId: "", url: "" }));
        expect(data.categories).toEqual([{ id: CAT_A, name: "Kara PuG" }, { id: CAT_B, name: "Gruul PuG" }]);
        expect(data.maxLinks).toBe(5);
        expect(data.featureKeys.length).toBeGreaterThan(0);
    });

    it("says whether a hub's categories play different game versions", async () => {
        makeHub();
        expect(body(await get("/api/raid-hubs")).hubs[0].mixedVersions).toBe(false);
        mockConfig.categoryVersion = { [CAT_A]: "tbc", [CAT_B]: "forever" };
        expect(body(await get("/api/raid-hubs")).hubs[0].mixedVersions).toBe(true);
    });

    it("lists nothing without an active server", async () => {
        mockActive = "";
        mockUser = ADMIN;
        makeHub();
        const data = body(await get("/api/raid-hubs"));
        expect(data.hubs).toEqual([]);
        expect(data.categories).toEqual([]);
    });

    it("creates a hub, the server's name when no name is given", async () => {
        const res = await post("/api/raid-hubs", { categoryIds: [CAT_A] });
        expect(status(res)).toBe(200);
        expect(body(res).hub).toEqual(expect.objectContaining({ name: "PuGs", categoryIds: [CAT_A] }));
        expect(hubStore.listHubs(G1)).toHaveLength(1);
        const named = await post("/api/raid-hubs", { name: "Alle Raids", categoryIds: [CAT_A, CAT_B] });
        expect(body(named).hub.name).toBe("Alle Raids");
    });

    it("refuses a category of another server (403) and a create without a server (400)", async () => {
        const res = await post("/api/raid-hubs", { name: "X", categoryIds: [CAT_A, CAT_OTHER] });
        expect(status(res)).toBe(403);
        expect(body(res).error.code).toBe("other_server");
        expect(hubStore.listHubs()).toHaveLength(0);
        mockActive = "";
        expect(status(await post("/api/raid-hubs", { categoryIds: [CAT_A] }))).toBe(400);
    });

    it("refuses a category the bot sees live on another server (403), on create and update", async () => {
        const hub = makeHub(G1, [CAT_B]);
        mockChannels.set(CAT_A, { guildId: G2 }); // moved: the stored records still say G1
        expect(status(await post("/api/raid-hubs", { name: "X", categoryIds: [CAT_A] }))).toBe(403);
        expect(status(await request("PUT", "/api/raid-hubs", { id: hub.id, name: "Y", categoryIds: [CAT_A, CAT_B] }))).toBe(403);
        mockChannels.set(CAT_A, { guildId: G1 });
        expect(status(await post("/api/raid-hubs", { name: "X", categoryIds: [CAT_A] }))).toBe(200);
    });

    it("answers a store refusal with 400", async () => {
        const res = await post("/api/raid-hubs", { name: "X", categoryIds: [] });
        expect(status(res)).toBe(400);
    });

    it("updates name and categories and redraws a posted hub", async () => {
        const hub = makeHub();
        hubStore.setHubPanel(hub.id, { channelId: CH_G1, messageId: "411111111111111111" });
        const res = await request("PUT", "/api/raid-hubs", { id: hub.id, name: "Neu", categoryIds: [CAT_B] });
        expect(status(res)).toBe(200);
        expect(body(res).hub).toEqual(expect.objectContaining({ name: "Neu", categoryIds: [CAT_B] }));
        expect(raidHubPanel.refreshHubs).toHaveBeenCalledWith({ hubId: hub.id });
    });

    it("hides a hub of another server (404) and refuses a foreign category on update (403)", async () => {
        const foreign = makeHub(G2, [CAT_OTHER], "Fremd");
        expect(status(await request("PUT", "/api/raid-hubs", { id: foreign.id, name: "X", categoryIds: [CAT_OTHER] }))).toBe(404);
        expect(status(await request("DELETE", "/api/raid-hubs", { id: foreign.id }))).toBe(404);
        expect(status(await request("PUT", "/api/raid-hub/links", { id: foreign.id, links: [] }))).toBe(404);
        const own = makeHub();
        expect(status(await request("PUT", "/api/raid-hubs", { id: own.id, name: "X", categoryIds: [CAT_OTHER] }))).toBe(403);
        expect(status(await request("PUT", "/api/raid-hubs", { id: "h000000000000", name: "X", categoryIds: [] }))).toBe(404);
    });

    it("deletes a hub through the panel service", async () => {
        const hub = makeHub();
        raidHubPanel.deleteHub.mockResolvedValueOnce({ id: hub.id }).mockResolvedValueOnce(null);
        const res = await request("DELETE", "/api/raid-hubs", { id: hub.id });
        expect(body(res)).toEqual({ id: hub.id });
        expect(raidHubPanel.deleteHub).toHaveBeenCalledWith(hub.id);
        expect(status(await request("DELETE", "/api/raid-hubs", { id: hub.id }))).toBe(404);
    });

    it("posts a hub into a channel of its server", async () => {
        const hub = makeHub();
        raidHubPanel.postHub.mockResolvedValue({ hub: { ...hub, channelId: CH_G1, messageId: "m1", postedAt: 9 }, url: "https://discord.com/channels/x" });
        const res = await post("/api/raid-hub/panel", { id: hub.id, channelId: CH_G1 });
        expect(status(res)).toBe(200);
        expect(raidHubPanel.postHub).toHaveBeenCalledWith({ hubId: hub.id, channelId: CH_G1, by: "7" });
        expect(body(res).hub).toEqual(expect.objectContaining({ channelId: CH_G1, postedAt: 9, url: "https://discord.com/channels/x" }));
    });

    it("refuses a channel of another server: 403 for the server rank, 400 for a full admin", async () => {
        const hub = makeHub();
        expect(status(await post("/api/raid-hub/panel", { id: hub.id, channelId: CH_G2 }))).toBe(403);
        mockUser = ADMIN;
        const res = await post("/api/raid-hub/panel", { id: hub.id, channelId: CH_G2 });
        expect(status(res)).toBe(400);
        expect(body(res).error.code).toBe("channel_other_server");
        expect(raidHubPanel.postHub).not.toHaveBeenCalled();
    });

    it("maps the service's other_server and errors to 400", async () => {
        const hub = makeHub();
        mockUser = ADMIN;
        raidHubPanel.postHub.mockResolvedValueOnce({ error: "x", code: "other_server" }).mockResolvedValueOnce({ error: "Kein Kanal gewählt." });
        const first = await post("/api/raid-hub/panel", { id: hub.id, channelId: "355555555555555555" });
        expect(body(first).error.code).toBe("channel_other_server");
        const second = await post("/api/raid-hub/panel", { id: hub.id });
        expect(status(second)).toBe(400);
        expect(body(second).error.code).toBe("bad_request");
    });

    it("takes the message down, 404 when it is not posted", async () => {
        const hub = makeHub();
        raidHubPanel.removeHub.mockResolvedValueOnce(hub).mockResolvedValueOnce(null);
        const res = await request("DELETE", "/api/raid-hub/panel", { id: hub.id });
        expect(status(res)).toBe(200);
        expect(body(res).hub.id).toBe(hub.id);
        expect(status(await request("DELETE", "/api/raid-hub/panel", { id: hub.id }))).toBe(404);
    });

    it("saves links (400 on a bad one) and features", async () => {
        const hub = makeHub();
        const links = [{ label: "WCL", url: "https://www.warcraftlogs.com/guild/x" }];
        const res = await request("PUT", "/api/raid-hub/links", { id: hub.id, links });
        expect(status(res)).toBe(200);
        expect(body(res).hub.links).toEqual([expect.objectContaining({ label: "WCL", url: links[0].url })]);
        expect(status(await request("PUT", "/api/raid-hub/links", { id: hub.id, links: [{ label: "X", url: "kein-link" }] }))).toBe(400);
        const [key] = body(await get("/api/raid-hubs")).featureKeys;
        const feat = await request("PUT", "/api/raid-hub/features", { id: hub.id, features: { [key]: false } });
        expect(status(feat)).toBe(200);
        expect(body(feat).hub.features[key]).toBe(false);
    });

    it("refuses writes with read-only settings (403)", async () => {
        mockUser = withSettings(false);
        expect(status(await get("/api/raid-hubs"))).toBe(200);
        expect(status(await post("/api/raid-hubs", { categoryIds: [CAT_A] }))).toBe(403);
    });
});
