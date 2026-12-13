// Shared raid hubs (stores/events/raidHubStore.js).
const fs = require("fs");
const { tempStoreFile } = require("../../helpers/tempStore");
const store = require("../../../src/stores/events/raidHubStore");

const FILE = tempStoreFile("raid-hubs.json");

beforeEach(() => {
    store.useFile(FILE);
    fs.rmSync(FILE, { force: true });
});
afterAll(() => store.useFile(null));

const create = (over = {}) => store.createHub({ guildId: "900001", name: "PuGs", categoryIds: ["100001", "100002"], ...over }, { by: "u1", now: 1000 });

describe("stores/events/raidHubStore", () => {
    it("starts empty", () => {
        expect(store.listHubs()).toEqual([]);
        expect(store.getHub("h000000000000")).toBeNull();
        expect(store.hubOfMessage("m1")).toBeNull();
        expect(store.hubOfMessage("")).toBeNull();
    });

    it("creates a hub with an id that is never a snowflake", () => {
        const { hub } = create();
        expect(hub.id).toMatch(/^h[0-9a-f]{12}$/);
        expect(store.isHubId(hub.id)).toBe(true);
        expect(store.isHubId("100001")).toBe(false);
        expect(hub).toMatchObject({
            guildId: "900001", name: "PuGs", categoryIds: ["100001", "100002"], links: [], channelId: "", messageId: "",
            createdAt: 1000, createdBy: "u1",
        });
        expect(hub.features).toEqual({ nextRaid: true, attendance: true, evaluation: true, guildBank: true, links: true });
        expect(store.getHub(hub.id)).toEqual(hub);
    });

    it("refuses what does not make a hub", () => {
        expect(create({ guildId: "" }).error).toMatch(/Server/);
        expect(create({ name: " " }).error).toMatch(/Namen/);
        expect(create({ name: "x".repeat(store.NAME_MAX + 1) }).error).toMatch(/zu lang/);
        expect(create({ categoryIds: [] }).error).toMatch(/Kategorie/);
        expect(create({ categoryIds: ["abc"] }).error).toMatch(/Unbekannte Kategorie/);
        const many = Array.from({ length: store.MAX_CATEGORIES + 1 }, (_, i) => String(200000 + i));
        expect(create({ categoryIds: many }).error).toMatch(/Höchstens/);
        expect(store.listHubs()).toEqual([]);
    });

    it("drops duplicate categories and limits the hubs per server", () => {
        expect(create({ categoryIds: ["100001", "100001"] }).hub.categoryIds).toEqual(["100001"]);
        for (let i = 1; i < store.MAX_HUBS; i++) create();
        expect(create().error).toMatch(/Höchstens/);
        expect(create({ guildId: "900002" }).hub).toBeTruthy();
        expect(store.listHubs("900001")).toHaveLength(store.MAX_HUBS);
        expect(store.listHubs("900002")).toHaveLength(1);
    });

    it("edits name and categories", () => {
        const { hub } = create();
        expect(store.updateHub(hub.id, { name: "Alle", categoryIds: ["100003"] }).hub).toMatchObject({ name: "Alle", categoryIds: ["100003"] });
        expect(store.updateHub(hub.id, { name: "", categoryIds: ["100003"] }).error).toBeTruthy();
        expect(store.updateHub("h000000000000", { name: "x", categoryIds: ["100003"] })).toBeNull();
    });

    it("keeps links checked like a category's", () => {
        const { hub } = create();
        const links = [{ label: "WCL", url: "https://www.warcraftlogs.com/x", emoji: "🔗" }, { label: "", url: "" }];
        expect(store.setHubLinks(hub.id, links).hub.links).toEqual([{ label: "WCL", url: "https://www.warcraftlogs.com/x", emoji: "🔗" }]);
        expect(store.setHubLinks(hub.id, [{ label: "x", url: "ftp://x" }]).error).toMatch(/https/);
        expect(store.setHubLinks("h000000000000", [])).toBeNull();
        expect(store.setHubLinks(hub.id, []).hub.links).toEqual([]);
    });

    it("stores only switched-off sections", () => {
        const { hub } = create();
        expect(store.setHubFeatures(hub.id, { links: false }).hub.features.links).toBe(false);
        expect(JSON.parse(fs.readFileSync(FILE, "utf8")).hubs[0].features).toEqual({ links: false });
        expect(store.setHubFeatures(hub.id, { links: true }).hub.features.links).toBe(true);
        expect(JSON.parse(fs.readFileSync(FILE, "utf8")).hubs[0].features).toEqual({});
        expect(store.setHubFeatures(hub.id, { nope: false }).error).toBeTruthy();
        expect(store.setHubFeatures("h000000000000", { links: false })).toBeNull();
    });

    it("remembers, marks and forgets the posted message", () => {
        const { hub } = create();
        expect(store.markHubDrawn(hub.id, "x")).toBe(false);
        expect(store.clearHubPanel(hub.id)).toBeNull();
        const posted = store.setHubPanel(hub.id, { channelId: "300001", messageId: "400001", postedBy: "u2", hash: "a" }, { now: 5 });
        expect(posted).toMatchObject({ channelId: "300001", messageId: "400001", postedBy: "u2", postedAt: 5, hash: "a" });
        expect(store.hubOfMessage("400001").id).toBe(hub.id);
        expect(store.markHubDrawn(hub.id, "b")).toBe(true);
        expect(store.getHub(hub.id).hash).toBe("b");
        expect(store.clearHubPanel(hub.id).messageId).toBe("400001");
        expect(store.getHub(hub.id)).toMatchObject({ channelId: "", messageId: "", hash: "" });
        expect(store.setHubPanel("h000000000000", { channelId: "1", messageId: "2" })).toBeNull();
        expect(store.markHubDrawn("h000000000000", "x")).toBe(false);
    });

    it("deletes a hub", () => {
        const { hub } = create();
        expect(store.deleteHub(hub.id).id).toBe(hub.id);
        expect(store.deleteHub(hub.id)).toBeNull();
        expect(store.listHubs()).toEqual([]);
    });

    it("drops broken records when reading", () => {
        fs.writeFileSync(FILE, JSON.stringify({ hubs: [{ id: "bad", guildId: "1" }, { id: "h0123456789ab", guildId: "" }, null, { id: "h0123456789ab", guildId: "9" }] }));
        expect(store.listHubs().map((h) => h.id)).toEqual(["h0123456789ab"]);
    });
});
