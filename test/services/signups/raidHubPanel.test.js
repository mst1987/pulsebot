// Gemeinsame Raid-Zentrale: posten (nur auf ihrem Server), herunternehmen,
// löschen, neu zeichnen und eine in Discord gelöschte Nachricht vergessen.
let mockConfig;
jest.mock("../../../src/stores/settings/settingsStore", () => ({ getConfig: () => mockConfig }));
let mockNext = {};
jest.mock("../../../src/services/signups/organizer", () => ({ nextRaidSummary: jest.fn((id) => mockNext[id] || null) }));
jest.mock("../../../src/logger", () => {
    const log = { warn: jest.fn(), debug: jest.fn(), info: jest.fn(), error: jest.fn() };
    log.child = () => log;
    return log;
});
let mockGuilds = new Map();
jest.mock("../../../src/services/discord/servers/serverOf", () => ({
    ...jest.requireActual("../../../src/services/discord/servers/serverOf"),
    storedCategoryGuilds: () => mockGuilds,
}));
// the live categories of each server (mockLive): a category the snapshot does not know still counts
let mockLive = {};
let mockOnline = true;
jest.mock("../../../src/services/discord/discord", () => ({
    isOnline: jest.fn(() => mockOnline),
    listGuilds: jest.fn(() => Object.keys(mockLive).map((id) => ({ id }))),
    isGuildAvailable: jest.fn(() => true),
    listCategories: jest.fn((guildId) => mockLive[guildId] || []),
    postPayload: jest.fn(async (channelId) => ({ guildId: "111111111111111111", channelId, messageId: `m-${channelId}`, url: `https://x/${channelId}` })),
    deleteMessage: jest.fn(async () => true),
    editPayload: jest.fn(async () => ({})),
}));

const discord = require("../../../src/services/discord/discord");
const logger = require("../../../src/logger");
const hubStore = require("../../../src/stores/events/raidHubStore");
const service = require("../../../src/services/signups/raidHubPanel");
const availabilityPanel = require("../../../src/services/signups/availabilityPanel");
const availabilityStore = require("../../../src/stores/events/availabilityStore");
const { tempStoreFile } = require("../../helpers/tempStore");

const G1 = "111111111111111111";
const G2 = "999999999999999999";
const CAT_A = "211111111111111111";
const CAT_B = "222222222222222222";
const CAT_OTHER = "233333333333333333";

const texts = (payload) => JSON.stringify(payload.components[0]).match(/"content":"(?:[^"\\]|\\.)*"/g).map((t) => JSON.parse(`{${t}}`).content);
const customIds = (payload) => JSON.stringify(payload.components[0]).match(/"custom_id":"[^"]*"/g).map((t) => t.slice(13, -1));

function freshHub(categoryIds = [CAT_A, CAT_B], name = "PuG") {
    return hubStore.createHub({ guildId: G1, name, categoryIds }, { by: "u1" }).hub;
}

beforeAll(() => {
    hubStore.useFile(tempStoreFile("eh-raid-hubs-panel.json"));
    availabilityStore.useFile(tempStoreFile("eh-raid-hubs-availability.json"));
});
afterAll(() => {
    hubStore.useFile(null);
    availabilityStore.useFile(null);
});
beforeEach(() => {
    mockConfig = {
        guildId: G1,
        botLanguage: "de",
        categoryIds: [CAT_A, CAT_B, CAT_OTHER],
        discordServers: { servers: [{ guildId: G1 }, { guildId: G2 }] },
        serverSettings: { [G1]: { botLanguage: "de" } },
    };
    mockGuilds = new Map([[CAT_A, G1], [CAT_B, G1], [CAT_OTHER, G2]]);
    mockOnline = true;
    mockLive = {
        [G1]: [{ id: CAT_A, name: "Kara PuG" }, { id: CAT_B, name: "Gruul PuG" }],
        [G2]: [{ id: CAT_OTHER, name: "Fremd" }],
    };
    mockNext = {};
    jest.clearAllMocks();
    for (const h of hubStore.listHubs()) hubStore.deleteHub(h.id);
});

describe("raidHubPanel", () => {
    it("nimmt nur Raid-Kategorien des eigenen Servers, in der Reihenfolge der Zentrale", () => {
        const hub = { guildId: G1, categoryIds: [CAT_B, CAT_OTHER, "244444444444444444", CAT_A] };
        expect(service.hubCategories(hub, mockConfig)).toEqual([CAT_B, CAT_A]);
        expect(service.hubCategories(null, mockConfig)).toEqual([]);
    });

    it("ordnet eine Kategorie ohne Snapshot nach ihrem Live-Server zu, nicht nach dem ersten Server", () => {
        const CAT_NEW = "255555555555555555";
        mockConfig.categoryIds.push(CAT_NEW);
        mockLive[G2].push({ id: CAT_NEW, name: "Neu" }); // not in mockGuilds (the snapshot)
        expect(service.hubCategories({ guildId: G1, categoryIds: [CAT_A, CAT_NEW] }, mockConfig)).toEqual([CAT_A]);
        expect(service.hubCategories({ guildId: G2, categoryIds: [CAT_NEW, CAT_OTHER] }, mockConfig)).toEqual([CAT_NEW, CAT_OTHER]);
    });

    it("lässt eine live gelöschte Kategorie weg", () => {
        mockLive[G1] = [{ id: CAT_A, name: "Kara PuG" }];
        expect(service.hubCategories({ guildId: G1, categoryIds: [CAT_A, CAT_B] }, mockConfig)).toEqual([CAT_A]);
    });

    it("zeigt die Gildenbank nur, wenn alle Kategorien dieselbe Spielversion haben", () => {
        const hub = freshHub();
        mockConfig.serverSettings[G1].guildBankChannelId = "411111111111111111";
        mockConfig.categoryVersion = { [CAT_A]: "tbc", [CAT_B]: "tbc" };
        expect(service.hubOneVersion([CAT_A, CAT_B], mockConfig)).toBe(true);
        expect(customIds(service.currentHubPayload(hub, mockConfig))).toContain(`availability:b:${hub.id}`);
        mockConfig.categoryVersion = { [CAT_A]: "tbc", [CAT_B]: "forever" };
        expect(service.hubOneVersion([CAT_A, CAT_B], mockConfig)).toBe(false);
        expect(customIds(service.currentHubPayload(hub, mockConfig))).not.toContain(`availability:b:${hub.id}`);
    });

    it("liest Server und Kategorien beim Neuzeichnen einmal für alle Zentralen", async () => {
        const one = freshHub([CAT_A], "Eins");
        const two = freshHub([CAT_B], "Zwei");
        await service.postHub({ hubId: one.id, channelId: "c1" });
        await service.postHub({ hubId: two.id, channelId: "c2" });
        discord.listGuilds.mockClear();
        mockNext = { [CAT_A]: { startTime: 1900000000, attending: 3 }, [CAT_B]: { startTime: 1900000000, attending: 4 } };
        await service.refreshHubs({});
        expect(discord.editPayload).toHaveBeenCalledTimes(2);
        expect(discord.listGuilds).toHaveBeenCalledTimes(1);
    });

    it("spricht die gemeinsame Sprache der Kategorien, sonst die des Servers", () => {
        const hub = { guildId: G1 };
        mockConfig.categoryLanguage = { [CAT_A]: "en", [CAT_B]: "en" };
        expect(service.hubLang(hub, [CAT_A, CAT_B], mockConfig)).toBe("en");
        mockConfig.categoryLanguage = { [CAT_A]: "en" };
        expect(service.hubLang(hub, [CAT_A, CAT_B], mockConfig)).toBe("de");
    });

    it("postet die Zentrale mit einer Zeile je Kategorie und ihrer ID in den Knöpfen", async () => {
        const hub = freshHub();
        mockNext = { [CAT_A]: { startTime: 1900000000, attending: 12 } };
        mockConfig.categoryLanguage = { [CAT_A]: "en", [CAT_B]: "en" };
        const res = await service.postHub({ hubId: hub.id, channelId: "c1", by: "u2" });
        expect(res).toMatchObject({ url: "https://x/c1", hub: { channelId: "c1", messageId: "m-c1", postedBy: "u2" } });
        expect(discord.postPayload).toHaveBeenCalledWith("c1", expect.any(Object), { guildId: G1 });
        const payload = discord.postPayload.mock.calls[0][1];
        const all = texts(payload).join("\n");
        expect(texts(payload)[0]).toContain("Raid hub · PuG");
        expect(all).toContain("**Kara PuG** · <t:1900000000:d>");
        expect(all).toContain("12 signed up");
        expect(all).toContain("**Gruul PuG** · No raid planned yet.");
        expect(customIds(payload)).toContain(`availability:r:${hub.id}`);
        expect(customIds(payload)).toContain(`availability:a:${hub.id}`);
        expect(customIds(payload).some((id) => id.endsWith(CAT_A))).toBe(false);
        expect(hubStore.getHub(hub.id).hash).toMatch(/^[0-9a-f]+$/);
    });

    it("lehnt einen Kanal auf einem anderen Server ab und speichert nichts", async () => {
        const hub = freshHub();
        discord.postPayload.mockRejectedValueOnce(Object.assign(new Error("Kanal liegt auf einem anderen Server."), { code: "wrong_guild" }));
        expect(await service.postHub({ hubId: hub.id, channelId: "c9" })).toEqual({ error: "Der Kanal liegt auf einem anderen Server.", code: "other_server" });
        expect(hubStore.getHub(hub.id).messageId).toBe("");
    });

    it("meldet unbekannte Zentrale, fehlenden Kanal und Discord-Fehler", async () => {
        expect(await service.postHub({ hubId: "h000000000000", channelId: "c1" })).toEqual({ error: "Unbekannte Raid-Zentrale." });
        const hub = freshHub();
        expect(await service.postHub({ hubId: hub.id, channelId: " " })).toEqual({ error: "Kein Kanal gewählt." });
        discord.postPayload.mockRejectedValueOnce(new Error("Missing Access"));
        expect((await service.postHub({ hubId: hub.id, channelId: "c1" })).error).toContain("Missing Access");
    });

    it("löscht beim Neu-Posten die alte Nachricht", async () => {
        const hub = freshHub();
        await service.postHub({ hubId: hub.id, channelId: "c1" });
        await service.postHub({ hubId: hub.id, channelId: "c2" });
        expect(discord.deleteMessage).toHaveBeenCalledWith("c1", "m-c1");
        expect(hubStore.getHub(hub.id)).toMatchObject({ channelId: "c2", messageId: "m-c2" });
    });

    it("nimmt die Nachricht herunter, die Zentrale bleibt; Löschen nimmt beides", async () => {
        const hub = freshHub();
        await service.postHub({ hubId: hub.id, channelId: "c1" });
        expect((await service.removeHub(hub.id)).messageId).toBe("m-c1");
        expect(discord.deleteMessage).toHaveBeenCalledWith("c1", "m-c1");
        expect(hubStore.getHub(hub.id).messageId).toBe("");
        await service.postHub({ hubId: hub.id, channelId: "c3" });
        expect((await service.deleteHub(hub.id)).id).toBe(hub.id);
        expect(discord.deleteMessage).toHaveBeenCalledWith("c3", "m-c3");
        expect(hubStore.getHub(hub.id)).toBeNull();
        expect(await service.removeHub(hub.id)).toBeNull();
        expect(await service.deleteHub(hub.id)).toBeNull();
    });

    it("zeichnet nur veraltete Zentralen neu und lässt eine verschwundene Kategorie still weg", async () => {
        const hub = freshHub();
        await service.postHub({ hubId: hub.id, channelId: "c1" });
        freshHub([CAT_A], "Ohne Nachricht");
        expect(await service.refreshHubs({ onlyStale: true })).toEqual({ edited: 0, failed: 0, unchanged: 1 });
        mockConfig.categoryIds = [CAT_A];
        expect(await service.refreshHubs({ onlyStale: true })).toEqual({ edited: 1, failed: 0, unchanged: 0 });
        const payload = discord.editPayload.mock.calls[0][2];
        expect(texts(payload).join("\n")).not.toContain("Gruul PuG");
        expect(await service.refreshHubs({ hubId: "h000000000000" })).toEqual({ edited: 0, failed: 0, unchanged: 0 });
        expect(await service.refreshHubs({ hubId: hub.id })).toEqual({ edited: 1, failed: 0, unchanged: 0 });
    });

    it("warnt bei einem scheiternden Neuzeichnen nur einmal und behält den Fingerabdruck", async () => {
        const hub = freshHub();
        await service.postHub({ hubId: hub.id, channelId: "c1" });
        const before = hubStore.getHub(hub.id).hash;
        discord.editPayload.mockRejectedValue(new Error("Unknown Channel"));
        try {
            expect(await service.refreshHubs()).toEqual({ edited: 0, failed: 1, unchanged: 0 });
            expect(await service.refreshHubs()).toEqual({ edited: 0, failed: 1, unchanged: 0 });
            expect(logger.warn).toHaveBeenCalledTimes(1);
            expect(hubStore.getHub(hub.id).hash).toBe(before);
        } finally {
            discord.editPayload.mockReset();
            discord.editPayload.mockImplementation(async () => ({}));
        }
    });

    it("zeichnet die Zentralen in der Runde der Panels neu", async () => {
        jest.useFakeTimers();
        try {
            const hub = freshHub();
            await service.postHub({ hubId: hub.id, channelId: "c1" });
            mockNext = { [CAT_B]: { startTime: 1900000000, attending: 3 } };
            availabilityPanel.startPanelRefresh({ firstDelayMs: 1000 });
            await jest.advanceTimersByTimeAsync(1000);
            expect(discord.editPayload).toHaveBeenCalledWith("c1", "m-c1", expect.any(Object));
        } finally {
            availabilityPanel.stopPanelRefresh();
            jest.useRealTimers();
        }
    });

    it("vergisst eine in Discord gelöschte Nachricht", async () => {
        const hub = freshHub();
        await service.postHub({ hubId: hub.id, channelId: "c1" });
        expect(service.onHubMessageDeleted("m-c1")).toBe(hub.id);
        expect(hubStore.getHub(hub.id).messageId).toBe("");
        expect(service.onHubMessageDeleted("m-c1")).toBe("");
    });

    it("zeichnet ohne Discord die Zeilen ohne Namen", () => {
        const hub = freshHub();
        mockOnline = false;
        mockLive = {};
        mockConfig.categoryLanguage = { [CAT_A]: "en", [CAT_B]: "en" };
        const payload = service.currentHubPayload(hub, mockConfig);
        expect(texts(payload).join("\n")).toContain("No raid planned yet.");
    });
});
