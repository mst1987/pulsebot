// Ab-/Anwesenheiten über die API (src/web/apiRoutes/events/availability.js): eigene
// Einträge, die Orga für andere, Vorschau der Raids, Löschen, Panels je Kategorie.
// Die Regeln selbst prüft test/services/signups/availability.test.js.

let mockUser = null;
// #1073: roles count for data of every server on a server with the mark only
let mockTrusted = true;
jest.mock("../../../../src/services/discord/roles/guildRoles", () => ({ ...jest.requireActual("../../../../src/services/discord/roles/guildRoles"), serverIsTrusted: jest.fn(() => mockTrusted) }));
jest.mock("../../../../src/web/http/apiMiddleware", () => require("../../../helpers/http").apiMiddlewareMock({ user: () => mockUser }));
jest.mock("../../../../src/web/http/apiBody", () => require("../../../helpers/http").apiBodyMock());
jest.mock("../../../../src/stores/settings/settingsStore", () => ({ getConfig: () => ({}) }));
jest.mock("../../../../src/stores/events/signupStore", () => ({ getSignup: (eventId) => (eventId === "eh-a" ? { status: "tentative" } : null) }));
jest.mock("../../../../src/services/characters/profileVisibility", () => require("../../../helpers/visibilityMock").visibilityMock());
jest.mock("../../../../src/services/signups/availability", () => ({
    MAX_DAYS: 180,
    today: () => "2030-03-17",
    activeEntries: jest.fn(() => []),
    checkInput: jest.fn((userId, body) => (body.from ? { value: { userId, ...body } } : { error: "Bitte ein gültiges Von- und Bis-Datum angeben." })),
    raidsInRange: jest.fn(() => [{ id: "eh-a", title: "Kara", startTime: 1900000000, categoryName: "Raids" }, { id: "eh-b", title: "Gruul", startTime: 1900100000 }]),
    createEntry: jest.fn(),
    deleteEntry: jest.fn(),
    changeEntry: jest.fn(),
    absentFor: jest.fn(() => false),
}));
jest.mock("../../../../src/services/signups/availabilityPanel", () => ({
    categoryNameFor: (id) => (id === "cat1" ? "Raids TBC" : ""),
    postPanel: jest.fn(),
    removePanel: jest.fn(),
    refreshPanels: jest.fn(async () => ({ edited: 1, failed: 0, unchanged: 0 })),
}));

// #925: the bot's channel cache names a category's server; "g" is the active server, "A" another one
const mockChannels = new Map([
    ["cat1", { id: "cat1", guildId: "g" }], ["c1", { id: "c1", guildId: "g" }], ["c2", { id: "c2", guildId: "g" }],
    ["catA", { id: "catA", guildId: "A" }], ["cA", { id: "cA", guildId: "A" }],
]);
jest.mock("../../../../src/services/discord/discord", () => ({
    resolveUserNames: jest.fn(async () => ({ u1: "Bananajoe#discord" })),
    getClient: () => ({ channels: { cache: mockChannels } }),
}));
jest.mock("../../../../src/services/discord/members/serverMembers", () => ({ serverMemberIds: jest.fn() }));
const { serverMemberIds } = require("../../../../src/services/discord/members/serverMembers");
jest.mock("../../../../src/web/http/activeGuild", () => ({ activeGuildFor: () => "g" }));
jest.mock("../../../../src/services/signups/absenceOverview", () => ({
    buildOverview: jest.fn(() => ({ from: "2030-03-18", raiders: [{ userId: "u1", name: "u1" }], hints: [{ userId: "u2", name: "u2" }], raids: [], tiles: {} })),
    raiderDetail: jest.fn((userId) => ({ userId, name: userId, entries: [], history: [] })),
}));

jest.mock("../../../../src/web/availability/raiderAttendance", () => ({
    raiderAttendance: jest.fn((userId) => ({ userId, categories: [{ id: "cat1", pct: 80, raids: [], upcoming: [] }] })),
}));
jest.mock("../../../../src/web/availability/entryCategories", () => ({
    entryCategories: jest.fn(() => [{ id: "cat1", name: "Raids TBC", icon: "achievement_boss_magtheridon", versionId: "tbc" }]),
    entryCategoryIds: jest.fn(() => ["cat1"]),
    eventCategoryNames: jest.fn((ids) => Object.fromEntries(ids.filter((id) => id === "catEv").map((id) => [id, "Raids Forever"]))),
}));
const mockCat1 = { id: "cat1", name: "Raids TBC", icon: "achievement_boss_magtheridon", versionId: "tbc" };
jest.mock("../../../../src/web/availability/entryServers", () => ({
    scopeWithin: jest.requireActual("../../../../src/web/availability/entryServers").scopeWithin,
    entryServers: jest.fn(async () => [{ guildId: "g", name: "Pulse", icon: "", categories: [mockCat1] }, { guildId: "A", name: "Server A", icon: "", categories: [] }]),
    serverNames: () => ({ g: "Pulse", A: "Server A" }),
}));

const { visibleRaiderIds, raiderVisibility } = require("../../../../src/services/characters/profileVisibility");
const { readJsonBody } = require("../../../../src/web/http/apiBody");
const profiles = require("../../../../src/stores/roster/raiderProfileStore");
const store = require("../../../../src/stores/events/availabilityStore");
const availability = require("../../../../src/services/signups/availability");
const panel = require("../../../../src/services/signups/availabilityPanel");
const route = require("../../../../src/web/apiRoutes/events/availability");
const absenceOverview = require("../../../../src/services/signups/absenceOverview");
const { raiderAttendance } = require("../../../../src/web/availability/raiderAttendance");
const entryCats = require("../../../../src/web/availability/entryCategories");
const entryServersMod = require("../../../../src/web/availability/entryServers");
const { tempStoreFile } = require("../../../helpers/tempStore");
const { mockRes, status, json } = require("../../../helpers/http");

const ANNA = { id: "200000000000000001", name: "Anna", isAdmin: false, access: { signup: { read: true, write: true } } };
// an orga role (config.orgaRoleIds) that may change raids: the raid lead
const ORGA = { id: "200000000000000009", name: "Orga", isAdmin: false, isOrga: true, access: { signup: { read: true, write: true }, raids: { read: true, write: true } } };

const handler = (method, path) => route.routes.find((r) => r.method === method && r.path === path).handler;
async function call(method, path, user, { json: payload = {}, query = "" } = {}) {
    mockUser = user;
    readJsonBody.mockResolvedValue(payload);
    const res = mockRes();
    await handler(method, path)({}, res, new URL(`http://x/api?${query}`));
    return res;
}

const entry = (over = {}) => ({
    id: "e1", userId: ANNA.id, kind: "absence", from: "2030-03-20", to: "2030-03-25", comment: "Urlaub",
    character: "", spec: "", versionId: "", categoryId: "", skip: [], applied: { "eh-a": { ok: true }, "eh-b": { ok: false } },
    createdBy: ANNA.id, createdAt: 1, ...over,
});

beforeAll(() => {
    profiles.useFile(tempStoreFile("eh-availability-route-profiles.json"));
    store.useFile(tempStoreFile("eh-availability-route.json"));
});
afterAll(() => {
    profiles.reset();
    profiles.useFile(null);
    store.useFile(null);
});
beforeEach(() => {
    jest.clearAllMocks();
    profiles.reset();
    profiles.addCharacter(ANNA.id, { name: "Nerathil", className: "Mage", specs: [{ key: "Mage-Arcane", gear: "ready" }, { key: "Mage-Fire", gear: "none" }] }, { name: "Anna" });
    profiles.addCharacter(ANNA.id, { name: "Ohnegear", className: "Priest", specs: [{ key: "Priest-Holy", gear: "none" }] }, { name: "Anna" });
    // #1077: the raiders these tests act for are ones the active server may see
    visibleRaiderIds.mockResolvedValue(new Set(["u1", "u2", ANNA.id, "200000000000000002", "999"]));
});

describe("GET /api/availability", () => {
    it("liefert die eigenen Einträge und nur Charaktere mit brauchbarem Gear", async () => {
        availability.activeEntries.mockReturnValue([entry(), entry({ id: "e2", kind: "presence", character: "Nerathil", spec: "Mage-Arcane", categoryId: "cat1", createdBy: ORGA.id })]);
        const res = await call("GET", "/api/availability", ANNA);
        expect(status(res)).toBe(200);
        const data = json(res).data;
        // activeGuildId: the server the web shows, picked when a new entry starts
        expect(data).toMatchObject({ userId: ANNA.id, orga: false, today: "2030-03-17", maxDays: 180, activeGuildId: "g" });
        expect(data.entries[0]).toMatchObject({ id: "e1", kind: "absence", comment: "Urlaub", byOrga: false, done: 1, categoryName: "" });
        expect(data.entries[1]).toMatchObject({ kind: "presence", specLabel: "Arkan", categoryName: "Raids TBC", byOrga: true });
        expect(data.characters).toEqual([{ key: "nerathil", name: "Nerathil", className: "Mage", versionId: "tbc", specs: [{ key: "Mage-Arcane", label: "Arkan", gear: "ready" }] }]);
        // one block per server the raider is on, each with its categories; the flat list for older clients
        expect(data.servers.map((s) => [s.guildId, s.categories.map((c) => c.id)])).toEqual([["g", ["cat1"]], ["A", []]]);
        expect(data.categories).toEqual([mockCat1]);
        expect(entryServersMod.entryServers).toHaveBeenCalledWith(ANNA.id, expect.objectContaining({ categoryNames: expect.any(Object) }));
        // an older entry of one category: scope without a server, the one category kept
        expect(data.entries[1]).toMatchObject({ scope: [{ guildId: "", categories: [{ id: "cat1", name: "Raids TBC" }] }], categoryId: "cat1" });
        expect(data.entries[0].scope).toEqual([]);
    });

    it("die eines anderen nur für die Orga, mit den Servern des Raiders", async () => {
        expect(status(await call("GET", "/api/availability", ANNA, { query: "userId=200000000000000002" }))).toBe(403);
        const res = await call("GET", "/api/availability", ORGA, { query: `userId=${ANNA.id}` });
        expect(json(res).data).toMatchObject({ userId: ANNA.id, name: "Anna", orga: true });
        expect(availability.activeEntries).toHaveBeenCalledWith(ANNA.id);
        expect(entryServersMod.entryServers).toHaveBeenCalledWith(ANNA.id, expect.anything());
    });

    it("zeigt nur Einträge des aktiven Servers - die eines anderen Servers bearbeitet man dort", async () => {
        availability.activeEntries.mockReturnValue([
            entry({ id: "hier", scope: [{ guildId: "g", categoryIds: [] }] }),
            entry({ id: "dort", scope: [{ guildId: "A", categoryIds: ["catA"] }] }),
            entry({ id: "beide", scope: [{ guildId: "A", categoryIds: [] }, { guildId: "g", categoryIds: ["cat1"] }] }),
            entry({ id: "altDort", categoryId: "catA" }),
            entry({ id: "altAlles" }),
        ]);
        const ids = json(await call("GET", "/api/availability", ANNA)).data.entries.map((e) => e.id);
        expect(ids).toEqual(["hier", "beide", "altAlles"]);
    });

    it("zeigt Scope mit Servernamen und mehrere Charaktere", async () => {
        availability.activeEntries.mockReturnValue([entry({
            kind: "presence",
            scope: [{ guildId: "g", categoryIds: [] }, { guildId: "A", categoryIds: ["catA"] }],
            characters: [{ character: "Nerathil", spec: "Mage-Arcane", versionId: "tbc" }, { character: "Heiler", spec: "Priest-Holy", versionId: "forever" }],
        })]);
        const e = json(await call("GET", "/api/availability", ANNA)).data.entries[0];
        expect(e.scope).toEqual([{ guildId: "g", name: "Pulse", categories: [] }, { guildId: "A", name: "Server A", categories: [{ id: "catA", name: "" }] }]);
        expect(e.characters.map((c) => [c.character, c.versionId])).toEqual([["Nerathil", "tbc"], ["Heiler", "forever"]]);
        expect(e.characters[0].specLabel).toBe("Arkan");
        // the first character and no single category for older readers
        expect(e).toMatchObject({ character: "Nerathil", spec: "Mage-Arcane", categoryId: "" });
    });

    it("names a category Discord does not know by its events (as the dialog's list)", async () => {
        const added = store.addEntry({ userId: ANNA.id, kind: "absence", from: "2030-03-20", to: "2030-03-25", scope: [{ guildId: "g", categoryIds: ["catEv"] }], createdBy: ANNA.id }).entry;
        availability.activeEntries.mockReturnValue([added]);
        const data = json(await call("GET", "/api/availability", ANNA)).data;
        expect(data.entries[0].scope).toEqual([{ guildId: "g", name: "Pulse", categories: [{ id: "catEv", name: "Raids Forever" }] }]);
        expect(data.entries[0]).toMatchObject({ categoryId: "catEv", categoryName: "Raids Forever" });
        // the Discord name wins, the events are asked only for the unnamed ones
        expect(entryCats.eventCategoryNames).toHaveBeenLastCalledWith(expect.not.arrayContaining(["cat1"]));
        expect(entryServersMod.entryServers).toHaveBeenLastCalledWith(ANNA.id, expect.objectContaining({ categoryNames: expect.objectContaining({ catEv: "Raids Forever" }) }));
        store.removeEntry(added.id);
    });
});

describe("POST /api/availability/preview", () => {
    it("nennt die Raids des Zeitraums mit dem eigenen Status", async () => {
        const res = await call("POST", "/api/availability/preview", ANNA, { json: { kind: "absence", from: "2030-03-20", to: "2030-03-25" } });
        expect(json(res).data.raids.map((r) => [r.id, r.status])).toEqual([["eh-a", "tentative"], ["eh-b", ""]]);
    });

    it("gibt den Fehler der Prüfung als 400 zurück", async () => {
        const res = await call("POST", "/api/availability/preview", ANNA, { json: { kind: "absence" } });
        expect(status(res)).toBe(400);
        expect(json(res).error.message).toBe("Bitte ein gültiges Von- und Bis-Datum angeben.");
    });

    it("gibt die Kategorie an die Prüfung weiter, eine unbekannte ist ein 400", async () => {
        await call("POST", "/api/availability/preview", ANNA, { json: { kind: "absence", from: "2030-03-20", to: "2030-03-25", categoryId: "cat1" } });
        expect(availability.checkInput).toHaveBeenCalledWith(ANNA.id, expect.objectContaining({ categoryId: "cat1" }), expect.anything());
        const res = await call("POST", "/api/availability/preview", ANNA, { json: { kind: "absence", from: "2030-03-20", to: "2030-03-25", categoryId: "gone" } });
        expect(status(res)).toBe(400);
        expect(json(res).error.message).toMatch(/Raid-Kategorie gibt es nicht/);
        expect(availability.raidsInRange).toHaveBeenCalledTimes(1);
    });

    it("beim Bearbeiten: schon angewendete Raids und Abwesenheit ohne den Eintrag selbst", async () => {
        const added = store.addEntry({ userId: ANNA.id, kind: "presence", from: "2030-03-20", to: "2030-03-25", characters: [{ character: "Nerathil", spec: "Mage-Arcane", versionId: "tbc" }], scope: [{ guildId: "g", categoryIds: [] }], createdBy: ANNA.id });
        const id = (added.entry || added).id;
        store.markApplied(id, "eh-a", { ok: true });
        availability.absentFor.mockImplementation((userId, e) => e.id === "eh-b");
        const res = await call("POST", "/api/availability/preview", ANNA, { json: { id, kind: "absence", from: "2030-03-20", to: "2030-03-25" } });
        expect(json(res).data.raids.map((r) => [r.id, r.applied, r.absent])).toEqual([["eh-a", true, false], ["eh-b", false, true]]);
        expect(availability.absentFor).toHaveBeenCalledWith(ANNA.id, expect.objectContaining({ id: "eh-a" }), expect.objectContaining({ excludeId: id }));
        // the kind stays the entry's
        expect(availability.checkInput).toHaveBeenCalledWith(ANNA.id, expect.objectContaining({ kind: "presence" }), expect.anything());
        availability.absentFor.mockReset();
        availability.absentFor.mockReturnValue(false);
        // somebody else's entry or an unknown one: 404
        expect(status(await call("POST", "/api/availability/preview", ANNA, { json: { id: "nope", from: "2030-03-20" } }))).toBe(404);
        expect(status(await call("POST", "/api/availability/preview", ORGA, { json: { id, from: "2030-03-20" } }))).toBe(404);
    });

    it("nennt, worauf sich der Eintrag beschränken lässt, und prüft beim Bearbeiten mit dessen Filter", async () => {
        const body = { kind: "absence", from: "2030-03-20", to: "2030-03-25" };
        expect(json(await call("POST", "/api/availability/preview", ANNA, { json: body })).data.filters).toMatchObject({ useful: expect.any(Boolean), leaders: expect.any(Array), series: expect.any(Array) });
        const filter = { weekdays: [4], leaderIds: [], seriesIds: [] };
        const { id } = store.addEntry({ userId: ANNA.id, ...body, filter, scope: [{ guildId: "g", categoryIds: [] }], createdBy: ANNA.id }).entry;
        await call("POST", "/api/availability/preview", ANNA, { json: { ...body, id } });
        expect(availability.checkInput).toHaveBeenLastCalledWith(ANNA.id, expect.objectContaining({ filter }), expect.anything());
        await call("POST", "/api/availability/preview", ANNA, { json: { ...body, id, filter: { leaderIds: ["l1"] } } });
        expect(availability.checkInput).toHaveBeenLastCalledWith(ANNA.id, expect.objectContaining({ filter: { leaderIds: ["l1"] } }), expect.anything());
        store.removeEntry(id);
    });

    it("nennt Serien nur von Servern und Kategorien, die der Dialog anbietet", async () => {
        const series = require("../../../../src/stores/events/eventSeriesStore");
        series.useFile(tempStoreFile("eh-availability-route-series.json"));
        try {
            series.saveSeries({ categoryId: "cat1", guildId: "g", enabled: true, weekdays: [4], time: "19:30", title: "Kara" });
            series.saveSeries({ categoryId: "c2", guildId: "g", enabled: true, weekdays: [5], time: "19:30", title: "Intern" });
            series.saveSeries({ categoryId: "cX", guildId: "X", enabled: true, weekdays: [6], time: "19:30", title: "Fremd" });
            const names = async (scope) => json(await call("POST", "/api/availability/preview", ANNA, { json: { kind: "absence", from: "2030-03-20", to: "2030-03-25", scope } })).data.filters.series.map((s) => s.name);
            expect(await names([{ guildId: "g", categoryIds: [] }])).toEqual(["Kara"]);
            expect(await names(undefined)).toEqual(["Kara"]);
            expect(await names([{ guildId: "X", categoryIds: [] }])).toEqual([]);
        } finally {
            series.useFile(null);
        }
    });

    it("liefert den Filter eines Eintrags mit Namen", async () => {
        const { id } = store.addEntry({ userId: ANNA.id, kind: "absence", from: "2030-03-20", to: "2030-03-25", filter: { weekdays: [6], leaderIds: ["200000000000000011"] }, scope: [{ guildId: "g", categoryIds: [] }], createdBy: ANNA.id }).entry;
        availability.activeEntries.mockReturnValueOnce([store.getEntry(id)]);
        const res = await call("GET", "/api/availability", ANNA);
        expect(json(res).data.entries[0].filter).toEqual({ weekdays: [6], leaders: [{ id: "200000000000000011", name: "" }], series: [] });
        store.removeEntry(id);
    });

    it("eine Scope-Kategorie, die es nicht gibt, ist ein 400", async () => {
        const res = await call("POST", "/api/availability/preview", ANNA, { json: { kind: "absence", from: "2030-03-20", scope: [{ guildId: "g", categoryIds: ["gone"] }] } });
        expect(status(res)).toBe(400);
        expect(availability.raidsInRange).not.toHaveBeenCalled();
    });
});

describe("POST /api/availability", () => {
    it("trägt für sich selbst ein, mit den gewählten Raids", async () => {
        availability.createEntry.mockResolvedValue({ entry: entry(), results: [{ eventId: "eh-a", title: "Kara", startTime: 1, ok: true }], dm: true });
        const res = await call("POST", "/api/availability", ANNA, { json: { kind: "absence", from: "2030-03-20", eventIds: ["eh-a", ""], userId: "" } });
        expect(availability.createEntry).toHaveBeenCalledWith(ANNA.id, expect.objectContaining({ kind: "absence" }), expect.objectContaining({ by: ANNA.id, via: "web", eventIds: ["eh-a"] }));
        expect(json(res).data).toMatchObject({ entry: { id: "e1" }, results: [{ eventId: "eh-a", ok: true, skipped: "", error: "" }], dm: true });
    });

    it("die Orga trägt für einen Raider ein, ein Raider nicht für andere", async () => {
        availability.createEntry.mockResolvedValue({ entry: entry({ createdBy: ORGA.id }), results: [], dm: false });
        expect(status(await call("POST", "/api/availability", ANNA, { json: { userId: "200000000000000002" } }))).toBe(403);
        await call("POST", "/api/availability", ORGA, { json: { kind: "absence", from: "2030-03-20", userId: ANNA.id } });
        expect(availability.createEntry).toHaveBeenCalledWith(ANNA.id, expect.anything(), expect.objectContaining({ by: ORGA.id, eventIds: undefined }));
    });

    it("die Kategorie landet im Eintrag, eine unbekannte ist ein 400 ohne Eintrag", async () => {
        availability.createEntry.mockResolvedValue({ entry: entry({ categoryId: "cat1" }), results: [], dm: false });
        const res = await call("POST", "/api/availability", ANNA, { json: { kind: "absence", from: "2030-03-20", categoryId: "cat1" } });
        expect(availability.createEntry).toHaveBeenCalledWith(ANNA.id, expect.objectContaining({ categoryId: "cat1" }), expect.anything());
        expect(json(res).data.entry).toMatchObject({ categoryId: "cat1", categoryName: "Raids TBC" });
        availability.createEntry.mockClear();
        const bad = await call("POST", "/api/availability", ORGA, { json: { kind: "absence", from: "2030-03-20", categoryId: "gone", userId: ANNA.id } });
        expect(status(bad)).toBe(400);
        expect(availability.createEntry).not.toHaveBeenCalled();
    });

    it("gibt den Fehler des Service als 400 zurück", async () => {
        availability.createEntry.mockResolvedValue({ error: "Der Zeitraum liegt schon in der Vergangenheit." });
        const res = await call("POST", "/api/availability", ANNA, { json: {} });
        expect(status(res)).toBe(400);
    });
});

describe("PUT /api/availability", () => {
    const add = (over = {}) => {
        const added = store.addEntry({ userId: ANNA.id, kind: "absence", from: "2030-03-20", to: "2030-03-25", scope: [{ guildId: "g", categoryIds: [] }], createdBy: ANNA.id, ...over });
        return (added.entry || added).id;
    };

    it("ändert den eigenen Eintrag über den Service, mit den gewählten Raids", async () => {
        const id = add();
        availability.changeEntry.mockResolvedValue({ entry: entry({ id, scope: [{ guildId: "g", categoryIds: [] }] }), results: [{ eventId: "eh-c", ok: true }], dm: true });
        const res = await call("PUT", "/api/availability", ANNA, { json: { id, from: "2030-03-21", to: "2030-03-28", scope: [{ guildId: "g", categoryIds: [] }], eventIds: ["eh-c", ""] } });
        expect(status(res)).toBe(200);
        expect(availability.changeEntry).toHaveBeenCalledWith(id, expect.objectContaining({ from: "2030-03-21" }), expect.objectContaining({ userId: ANNA.id, orga: false, eventIds: ["eh-c"] }));
        expect(json(res).data).toMatchObject({ entry: { id, scope: [{ guildId: "g", name: "Pulse" }] }, results: [{ eventId: "eh-c", ok: true }], dm: true });
    });

    it("ein unbekannter oder fremder Eintrag ist ein 404, ein Prüffehler ein 400", async () => {
        availability.changeEntry.mockResolvedValueOnce({ error: "Eintrag nicht gefunden.", code: "not_found" });
        expect(status(await call("PUT", "/api/availability", ANNA, { json: { id: "nope" } }))).toBe(404);
        availability.changeEntry.mockResolvedValueOnce({ error: "Bitte mindestens einen Server oder eine Kategorie wählen." });
        const bad = await call("PUT", "/api/availability", ANNA, { json: { id: add(), scope: [] } });
        expect([status(bad), json(bad).error.message]).toEqual([400, "Bitte mindestens einen Server oder eine Kategorie wählen."]);
        const gone = await call("PUT", "/api/availability", ANNA, { json: { id: add(), scope: [{ guildId: "g", categoryIds: ["gone"] }] } });
        expect(status(gone)).toBe(400);
        expect(availability.changeEntry).toHaveBeenCalledTimes(2);
    });

    it("die Orga ändert fremde Einträge nur auf Servern, die sie nutzen darf", async () => {
        const onA = add({ scope: [{ guildId: "A", categoryIds: [] }] });
        expect(status(await call("PUT", "/api/availability", ORGA, { json: { id: onA, from: "2030-03-20" } }))).toBe(404);
        const onG = add();
        const moved = await call("PUT", "/api/availability", ORGA, { json: { id: onG, scope: [{ guildId: "g", categoryIds: [] }, { guildId: "A", categoryIds: [] }] } });
        expect([status(moved), json(moved).error.code]).toEqual([403, "other_server"]);
        expect(availability.changeEntry).not.toHaveBeenCalled();
        availability.changeEntry.mockResolvedValueOnce({ entry: entry({ id: onG }), results: [], dm: false });
        expect(status(await call("PUT", "/api/availability", ORGA, { json: { id: onG, scope: [{ guildId: "g", categoryIds: [] }] } }))).toBe(200);
        expect(availability.changeEntry).toHaveBeenCalledWith(onG, expect.anything(), expect.objectContaining({ userId: ORGA.id, orga: true }));
        // its owner changes it on any server
        availability.changeEntry.mockResolvedValueOnce({ entry: entry({ id: onA }), results: [], dm: false });
        expect(status(await call("PUT", "/api/availability", ANNA, { json: { id: onA, scope: [{ guildId: "A", categoryIds: [] }] } }))).toBe(200);
    });

    it("ein Raider bearbeitet einen Orga-Eintrag als er selbst: ohne Orga-Rechte, die Ablehnung kommt durch", async () => {
        const id = add({ createdBy: ORGA.id, via: "web" });
        availability.changeEntry.mockResolvedValueOnce({
            entry: entry({ id, createdBy: ANNA.id, via: "web", scope: [{ guildId: "g", categoryIds: [] }] }),
            results: [{ eventId: "eh-c", ok: false, error: "Die Anmeldung ist geschlossen." }],
            dm: true,
        });
        const res = await call("PUT", "/api/availability", ANNA, { json: { id, from: "2030-03-20", to: "2030-03-28", scope: [{ guildId: "g", categoryIds: [] }] } });
        expect(status(res)).toBe(200);
        // the route hands over who edits - never the orga that once entered it
        expect(availability.changeEntry).toHaveBeenCalledWith(id, expect.anything(), expect.objectContaining({ userId: ANNA.id, orga: false }));
        expect(json(res).data.results).toMatchObject([{ eventId: "eh-c", ok: false, error: "Die Anmeldung ist geschlossen." }]);
    });

    it("gehört zum Bereich Anmeldung", () => {
        expect(route.routes.find((r) => r.method === "PUT" && r.path === "/api/availability").area).toBe("signup");
    });
});

describe("Rechte-Helfer", () => {
    const { mayTouchEntry, mayUseScope, knownCategory } = route._internal;
    const req = {};
    it("mayTouchEntry: eigener, alles-Eintrag, Server und Alt-Kategorie", () => {
        expect(mayTouchEntry(ORGA, req, { userId: ORGA.id, scope: [{ guildId: "A", categoryIds: [] }] })).toBe(true);
        expect(mayTouchEntry(ORGA, req, { userId: ANNA.id, categoryId: "" })).toBe(true);
        expect(mayTouchEntry(ORGA, req, { userId: ANNA.id, scope: [{ guildId: "g", categoryIds: [] }] })).toBe(true);
        expect(mayTouchEntry(ORGA, req, { userId: ANNA.id, scope: [{ guildId: "g", categoryIds: [] }, { guildId: "A", categoryIds: [] }] })).toBe(false);
        expect(mayTouchEntry(ORGA, req, { userId: ANNA.id, categoryId: "catA" })).toBe(false);
        expect(mayTouchEntry(ORGA, req, { userId: ANNA.id, categoryId: "cat1" })).toBe(true);
    });
    it("mayUseScope: Scope-Server oder alte Kategorie", () => {
        expect(mayUseScope(ORGA, req, { scope: [{ guildId: "g" }] })).toBe(true);
        expect(mayUseScope(ORGA, req, { scope: [{ guildId: "A" }] })).toBe(false);
        expect(mayUseScope(ORGA, req, { categoryId: "catA" })).toBe(false);
        expect(mayUseScope(ORGA, req, {})).toBe(true);
    });
    it("knownCategory: alle Scope-Kategorien müssen bekannt sein", () => {
        expect(knownCategory({ scope: [{ guildId: "g", categoryIds: ["cat1"] }] }, {})).toBe(true);
        expect(knownCategory({ scope: [{ guildId: "g", categoryIds: ["cat1", "x"] }] }, {})).toBe(false);
        expect(knownCategory({ scope: [{ guildId: "g", categoryIds: [] }] }, {})).toBe(true);
        expect(knownCategory({ categoryId: "x" }, {})).toBe(false);
    });
});

describe("DELETE /api/availability", () => {
    it("löscht über den Service, mit Orga-Recht nur für die Orga", async () => {
        availability.deleteEntry.mockReturnValueOnce({ error: "Eintrag nicht gefunden.", code: "not_found" });
        expect(status(await call("DELETE", "/api/availability", ANNA, { json: { id: "x" } }))).toBe(404);
        expect(availability.deleteEntry).toHaveBeenLastCalledWith("x", { userId: ANNA.id, orga: false });
        availability.deleteEntry.mockReturnValueOnce({ entry: { id: "e1" } });
        const res = await call("DELETE", "/api/availability", ORGA, { json: { id: "e1" } });
        expect(json(res).data).toEqual({ id: "e1" });
        expect(availability.deleteEntry).toHaveBeenLastCalledWith("e1", { userId: ORGA.id, orga: true });
    });
});

describe("Panels", () => {
    it("listet, postet und entfernt Panels", async () => {
        store.setPanel({ categoryId: "cat1", guildId: "g", channelId: "c1", messageId: "m1" }, { now: 5 });
        const list = await call("GET", "/api/availability/panels", ORGA);
        expect(json(list).data.panels).toEqual([{ categoryId: "cat1", channelId: "c1", postedAt: 5, url: "" }]);

        panel.postPanel.mockResolvedValue({ panel: { categoryId: "cat1", guildId: "g", channelId: "c2", messageId: "m2", postedAt: 6 }, url: "https://discord.com/channels/g/c2/m2" });
        const posted = await call("POST", "/api/availability/panel", ORGA, { json: { categoryId: "cat1", channelId: "c2" } });
        expect(panel.postPanel).toHaveBeenCalledWith({ categoryId: "cat1", channelId: "c2", by: ORGA.id });
        expect(json(posted).data.panel).toMatchObject({ channelId: "c2", url: "https://discord.com/channels/g/c2/m2" });

        panel.postPanel.mockResolvedValue({ error: "Kein Kanal gewählt." });
        expect(status(await call("POST", "/api/availability/panel", ORGA, { json: { categoryId: "cat1" } }))).toBe(400);

        panel.removePanel.mockResolvedValueOnce({ categoryId: "cat1" }).mockResolvedValueOnce(null);
        expect(json(await call("DELETE", "/api/availability/panel", ORGA, { json: { categoryId: "cat1" } })).data).toEqual({ categoryId: "cat1" });
        expect(status(await call("DELETE", "/api/availability/panel", ORGA, { json: { categoryId: "cat1" } }))).toBe(404);
    });
});

describe("Links des Organizers", () => {
    const wcl = { label: "WCL", url: "https://www.warcraftlogs.com/x" };
    beforeEach(() => {
        for (const id of Object.keys(store.listLinks())) store.setLinks(id, []);
    });

    it("GET panels liefert die Links je Kategorie und die Obergrenze mit", async () => {
        store.setLinks("cat1", [wcl]);
        const data = json(await call("GET", "/api/availability/panels", ORGA)).data;
        expect(data.links).toEqual({ cat1: [wcl] });
        expect(data.maxLinks).toBe(5);
        expect(data.panels).toEqual(expect.any(Array));
    });

    it("GET panels ohne Links liefert ein leeres Objekt", async () => {
        const data = json(await call("GET", "/api/availability/panels", ORGA)).data;
        expect(data).toMatchObject({ links: {}, maxLinks: 5 });
    });

    it("PUT links speichert zugeschnittene Links und zeichnet das Panel der Kategorie neu", async () => {
        const res = await call("PUT", "/api/availability/links", ORGA, {
            json: { categoryId: "cat1", links: [{ label: "  WCL ", url: " https://www.warcraftlogs.com/x " }, { label: "", url: "" }] },
        });
        expect(status(res)).toBe(200);
        expect(json(res).data).toEqual({ categoryId: "cat1", links: [wcl] });
        expect(store.getLinks("cat1")).toEqual([wcl]);
        expect(panel.refreshPanels).toHaveBeenCalledWith({ categoryId: "cat1" });
    });

    it("PUT links speichert das Emoji eines Links und lehnt ein ungültiges mit 400 ab", async () => {
        const ok = await call("PUT", "/api/availability/links", ORGA, { json: { categoryId: "cat1", links: [{ label: "WCL", url: wcl.url, emoji: " 📊 " }] } });
        expect(status(ok)).toBe(200);
        expect(json(ok).data.links).toEqual([{ ...wcl, emoji: "📊" }]);
        const bad = await call("PUT", "/api/availability/links", ORGA, { json: { categoryId: "cat1", links: [{ label: "WCL", url: wcl.url, emoji: "wcl" }] } });
        expect(status(bad)).toBe(400);
        expect(json(bad).error.message).toContain("kein einzelnes Emoji");
        expect(store.getLinks("cat1")).toEqual([{ ...wcl, emoji: "📊" }]);
    });

    it("PUT links mit leerer Liste entfernt die Links", async () => {
        store.setLinks("cat1", [wcl]);
        const res = await call("PUT", "/api/availability/links", ORGA, { json: { categoryId: "cat1", links: [] } });
        expect(json(res).data).toEqual({ categoryId: "cat1", links: [] });
        expect(store.listLinks()).toEqual({});
    });

    it("PUT links gibt den Fehler als 400 zurück und speichert nichts", async () => {
        store.setLinks("cat1", [wcl]);
        const res = await call("PUT", "/api/availability/links", ORGA, { json: { categoryId: "cat1", links: [{ label: "Info", url: "ftp://x" }] } });
        expect(status(res)).toBe(400);
        expect(json(res).error.message).toBe("„Info“ braucht eine Adresse mit https://.");
        expect(store.getLinks("cat1")).toEqual([wcl]);
        expect(panel.refreshPanels).not.toHaveBeenCalled();

        const noCat = await call("PUT", "/api/availability/links", ORGA, { json: { links: [wcl] } });
        expect(status(noCat)).toBe(400);
        expect(json(noCat).error.message).toBe("Keine Kategorie gewählt.");
    });

    it("PUT links wartet nicht auf Discord und übersteht einen Fehler beim Neuzeichnen", async () => {
        panel.refreshPanels.mockRejectedValueOnce(new Error("offline"));
        const res = await call("PUT", "/api/availability/links", ORGA, { json: { categoryId: "cat1", links: [wcl] } });
        expect(status(res)).toBe(200);
    });

    it("beide Link-Routen gehören zum Bereich Einstellungen", () => {
        for (const [method, path] of [["GET", "/api/availability/panels"], ["PUT", "/api/availability/links"]]) {
            expect(route.routes.find((r) => r.method === method && r.path === path).area).toBe("settings");
        }
    });
});

describe("Bereiche der Raid-Zentrale (#969)", () => {
    const ALL_ON = { nextRaid: true, attendance: true, evaluation: true, guildBank: true, links: true };
    afterEach(() => {
        for (const id of Object.keys(store.listFeatures())) store.setFeatures(id, ALL_ON);
    });

    it("GET panels liefert die Schalter je Kategorie und ihre Schlüssel mit", async () => {
        store.setFeatures("cat1", { evaluation: false });
        const data = json(await call("GET", "/api/availability/panels", ORGA)).data;
        expect(data.features).toEqual({ cat1: { ...ALL_ON, evaluation: false } });
        expect(data.featureKeys).toEqual(["nextRaid", "attendance", "evaluation", "guildBank", "links"]);
    });

    it("PUT features speichert und zeichnet das Panel der Kategorie neu", async () => {
        const res = await call("PUT", "/api/availability/features", ORGA, { json: { categoryId: "cat1", features: { guildBank: false } } });
        expect(status(res)).toBe(200);
        expect(json(res).data).toEqual({ categoryId: "cat1", features: { ...ALL_ON, guildBank: false } });
        expect(store.getFeatures("cat1").guildBank).toBe(false);
        expect(panel.refreshPanels).toHaveBeenCalledWith({ categoryId: "cat1" });
    });

    it("PUT features lehnt eine unbekannte Kategorie und einen unbekannten Bereich mit 400 ab", async () => {
        expect(status(await call("PUT", "/api/availability/features", ORGA, { json: { categoryId: "nope", features: { links: false } } }))).toBe(400);
        expect(status(await call("PUT", "/api/availability/features", ORGA, { json: { features: { links: false } } }))).toBe(400);
        const bad = await call("PUT", "/api/availability/features", ORGA, { json: { categoryId: "cat1", features: { bogus: false } } });
        expect(status(bad)).toBe(400);
        expect(store.listFeatures()).toEqual({});
        expect(panel.refreshPanels).not.toHaveBeenCalled();
    });

    it("PUT features für eine Kategorie eines anderen Servers ergibt 403", async () => {
        expect(status(await call("PUT", "/api/availability/features", ORGA, { json: { categoryId: "catA", features: { links: false } } }))).toBe(403);
        expect(store.listFeatures()).toEqual({});
    });

    it("gehört zum Bereich Einstellungen", () => {
        expect(route.routes.find((r) => r.method === "PUT" && r.path === "/api/availability/features").area).toBe("settings");
    });
});

describe("the orga's overview", () => {
    it("hands the weeks and the category on, the reasons and editing only to the raid lead, with Discord names", async () => {
        const res = await call("GET", "/api/availability/overview", ORGA, { query: "weeks=4&category=cat1" });
        expect(status(res)).toBe(200);
        // one server at a time: the active one
        expect(absenceOverview.buildOverview).toHaveBeenCalledWith(expect.objectContaining({ weeks: 4, categoryId: "cat1", withReasons: true, guildId: "g" }));
        expect(json(res).data).toMatchObject({ canEdit: true, withReasons: true, raiders: [{ userId: "u1", name: "Bananajoe#discord" }], hints: [{ userId: "u2", name: "u2" }] });

        // an orga role that may not change raids: the overview, without reasons and editing
        const reader = { ...ANNA, isOrga: true, access: { roster: { read: true } } };
        const read = await call("GET", "/api/availability/overview", reader);
        expect(absenceOverview.buildOverview).toHaveBeenLastCalledWith(expect.objectContaining({ weeks: 8, categoryId: "", withReasons: false }));
        expect(json(read).data).toMatchObject({ canEdit: false, withReasons: false });
    });

    it("keeps everybody's absences from a raider role, even one that may read the roster", async () => {
        const raider = { ...ANNA, access: { roster: { read: true }, raids: { read: true, write: true } } };
        absenceOverview.buildOverview.mockClear();
        const res = await call("GET", "/api/availability/overview", raider);
        expect(status(res)).toBe(403);
        expect(json(res).error.code).toBe("orga_only");
        expect(absenceOverview.buildOverview).not.toHaveBeenCalled();
        expect(status(await call("GET", "/api/availability/overview/raider", raider, { query: "userId=u1" }))).toBe(403);
    });

    it("answers one raider's detail and needs a raider", async () => {
        const res = await call("GET", "/api/availability/overview/raider", ORGA, { query: "userId=u1" });
        expect(json(res).data).toMatchObject({ userId: "u1", name: "Bananajoe#discord", canEdit: true });
        expect(absenceOverview.raiderDetail).toHaveBeenCalledWith("u1", expect.objectContaining({ withReasons: true, guildId: "g", servers: { g: "Pulse", A: "Server A" }, categoryNames: expect.any(Object) }));
        expect(status(await call("GET", "/api/availability/overview/raider", ORGA))).toBe(400);
    });

    it("is gated on the roster area", () => {
        const { checkAccess } = require("../../../../src/web/http/apiAccess");
        expect(checkAccess("/api/availability/overview", "GET", ANNA)).toMatchObject({ status: 403 });
        expect(checkAccess("/api/availability/overview", "GET", { ...ANNA, access: { roster: { read: true } } })).toBeNull();
    });
});

describe("Meine Anwesenheit", () => {
    it("answers a raider their own attendance, never somebody else's", async () => {
        const res = await call("GET", "/api/availability/attendance", ANNA);
        expect(status(res)).toBe(200);
        // #990: the own view is neutral - "left early" reads as present
        expect(raiderAttendance).toHaveBeenCalledWith(ANNA.id, expect.objectContaining({ categoryNames: expect.any(Object), neutral: true }));
        expect(json(res).data).toMatchObject({ userId: ANNA.id, own: true, orga: false, categories: [{ id: "cat1", pct: 80 }] });
        expect(status(await call("GET", "/api/availability/attendance", ANNA, { query: "userId=999" }))).toBe(403);
    });

    it("lets the orga look at any raider", async () => {
        const res = await call("GET", "/api/availability/attendance", ORGA, { query: "userId=u1" });
        expect(json(res).data).toMatchObject({ userId: "u1", name: "Bananajoe#discord", own: false, orga: true });
        // the orga sees the night as set ("left early"), not neutralised
        expect(raiderAttendance).toHaveBeenLastCalledWith("u1", expect.objectContaining({ neutral: false }));
    });
});

// #1072: profiles and attendance are global. The server-admin rank alone reaches the members of its server, on its server.
describe("the server-admin rank alone", () => {
    const access = { signup: { read: true, write: true }, raids: { read: true, write: true } };
    const RANK = { id: "200000000000000020", name: "Rang", isAdmin: false, isOrga: true, isServerAdmin: true, access };
    const NO_ROLES = { ...RANK, isOrga: false, isServerAdmin: false, access: {} };
    const MEMBER = "200000000000000030";
    const STRANGER = "200000000000000031";
    let withoutRank;

    beforeEach(() => {
        withoutRank = jest.spyOn(require("../../../../src/web/http/auth"), "getUserWithoutRank").mockReturnValue(NO_ROLES);
        serverMemberIds.mockResolvedValue(new Set([MEMBER]));
        // an orga by role also reaches a raider signed up here (#1077); the rank alone only members
        visibleRaiderIds.mockResolvedValue(new Set([MEMBER, STRANGER]));
        raiderAttendance.mockReturnValueOnce({ userId: MEMBER, categories: [{ id: "cat1", raids: [], upcoming: [] }, { id: "catA", raids: [], upcoming: [] }] });
    });
    afterEach(() => {
        withoutRank.mockRestore();
        raiderAttendance.mockReset();
        raiderAttendance.mockImplementation((userId) => ({ userId, categories: [{ id: "cat1", pct: 80, raids: [], upcoming: [] }] }));
    });

    it("refuses an account who is no member of the active server, also when the member list is unknown", async () => {
        for (const [method, path, opts] of [
            ["GET", "/api/availability", { query: `userId=${STRANGER}` }],
            ["GET", "/api/availability/attendance", { query: `userId=${STRANGER}` }],
            ["POST", "/api/availability/preview", { json: { userId: STRANGER, from: "2030-03-20", scope: [{ guildId: "g" }] } }],
            ["POST", "/api/availability", { json: { userId: STRANGER, from: "2030-03-20", scope: [{ guildId: "g" }] } }],
        ]) {
            const res = await call(method, path, RANK, opts);
            expect(status(res)).toBe(403);
            expect(json(res).error.code).toBe("other_server");
        }
        expect(availability.createEntry).not.toHaveBeenCalled();
        serverMemberIds.mockResolvedValue(null);
        const unread = await call("GET", "/api/availability", RANK, { query: `userId=${MEMBER}` });
        expect([status(unread), json(unread).error.code]).toEqual([503, "members_unavailable"]);
    });

    it("shows a member's characters and only the attendance of its own server", async () => {
        expect(status(await call("GET", "/api/availability", RANK, { query: `userId=${MEMBER}` }))).toBe(200);
        const res = await call("GET", "/api/availability/attendance", RANK, { query: `userId=${MEMBER}` });
        expect(status(res)).toBe(200);
        expect(json(res).data.categories.map((c) => c.id)).toEqual(["cat1"]);
    });

    it("previews a member only on its own server", async () => {
        const body = (guildId) => ({ json: { userId: MEMBER, from: "2030-03-20", scope: [{ guildId }] } });
        expect(status(await call("POST", "/api/availability/preview", RANK, body("g")))).toBe(200);
        expect(status(await call("POST", "/api/availability/preview", RANK, body("A")))).toBe(403);
    });

    it("leaves the own view of the rank holder alone", async () => {
        raiderAttendance.mockReset();
        raiderAttendance.mockReturnValue({ userId: RANK.id, categories: [{ id: "cat1", raids: [], upcoming: [] }, { id: "catA", raids: [], upcoming: [] }] });
        expect(status(await call("GET", "/api/availability", RANK))).toBe(200);
        const res = await call("GET", "/api/availability/attendance", RANK);
        expect(json(res).data.categories.map((c) => c.id)).toEqual(["cat1", "catA"]);
        expect(serverMemberIds).not.toHaveBeenCalled();
    });

    it("leaves somebody who holds the right by a role next to the rank, and a full admin, as they were", async () => {
        withoutRank.mockReturnValue({ ...NO_ROLES, access });
        const res = await call("GET", "/api/availability/attendance", RANK, { query: `userId=${STRANGER}` });
        expect(status(res)).toBe(200);
        expect(json(res).data.categories.map((c) => c.id)).toEqual(["cat1", "catA"]);
        const preview = { json: { userId: STRANGER, from: "2030-03-20", scope: [{ guildId: "A" }] } };
        expect(status(await call("POST", "/api/availability/preview", RANK, preview))).toBe(200);
        const ADMIN = { id: "1", name: "Admin", isAdmin: true, access: {} };
        expect(status(await call("GET", "/api/availability", ADMIN, { query: `userId=${STRANGER}` }))).toBe(200);
        expect(serverMemberIds).not.toHaveBeenCalled();
    });

    describe("one raider in the orga's overview", () => {
        const PATH = "/api/availability/overview/raider";

        it("refuses an account of no member, and says so when the member list is unknown", async () => {
            const res = await call("GET", PATH, RANK, { query: `userId=${STRANGER}` });
            expect([status(res), json(res).error.code]).toEqual([403, "other_server"]);
            serverMemberIds.mockResolvedValue(null);
            const unread = await call("GET", PATH, RANK, { query: `userId=${MEMBER}` });
            expect([status(unread), json(unread).error.code]).toEqual([503, "members_unavailable"]);
            expect(absenceOverview.raiderDetail).not.toHaveBeenCalled();
        });

        it("shows a member and the rank holder itself", async () => {
            expect(status(await call("GET", PATH, RANK, { query: `userId=${MEMBER}` }))).toBe(200);
            expect(serverMemberIds).toHaveBeenCalledTimes(1);
            expect(status(await call("GET", PATH, RANK, { query: `userId=${RANK.id}` }))).toBe(200);
            expect(serverMemberIds).toHaveBeenCalledTimes(1);
        });

        it("shows an orga role, even without raids write, every raider it sees, and a full admin everybody", async () => {
            withoutRank.mockReturnValue({ ...NO_ROLES, isOrga: true });
            expect(status(await call("GET", PATH, RANK, { query: `userId=${STRANGER}` }))).toBe(200);
            expect(absenceOverview.raiderDetail.mock.lastCall[1].showEntry(entry({ userId: STRANGER }))).toBe(true);
            const ADMIN = { id: "1", name: "Admin", isAdmin: true, access: {} };
            expect(status(await call("GET", PATH, ADMIN, { query: `userId=${STRANGER}` }))).toBe(200);
            expect(absenceOverview.raiderDetail.mock.lastCall[1]).not.toHaveProperty("showEntry");
            expect(serverMemberIds).not.toHaveBeenCalled();
        });
    });

    describe("an entry without a scope concerns every server", () => {
        const older = (over = {}) => entry({ userId: MEMBER, createdBy: MEMBER, ...over });
        const SCOPED = { id: "e2", scope: [{ guildId: "g", categoryIds: [] }] };
        const stored = () => {
            const added = store.addEntry({ userId: MEMBER, kind: "absence", from: "2030-03-20", to: "2030-03-25", createdBy: MEMBER });
            return (added.entry || added).id;
        };

        it("is neither changed nor removed nor previewed by the rank", async () => {
            const id = stored();
            expect(status(await call("PUT", "/api/availability", RANK, { json: { id, from: "2030-03-21", scope: [{ guildId: "g" }] } }))).toBe(404);
            expect(status(await call("DELETE", "/api/availability", RANK, { json: { id } }))).toBe(404);
            expect(status(await call("POST", "/api/availability/preview", RANK, { json: { id, userId: MEMBER, from: "2030-03-20", scope: [{ guildId: "g" }] } }))).toBe(404);
            expect(availability.changeEntry).not.toHaveBeenCalled();
            expect(availability.deleteEntry).not.toHaveBeenCalled();
        });

        it("stays with an orga by role and with its owner", async () => {
            const id = stored();
            availability.deleteEntry.mockReturnValue({ entry: { id } });
            withoutRank.mockReturnValue({ ...NO_ROLES, access });
            expect(status(await call("DELETE", "/api/availability", RANK, { json: { id } }))).toBe(200);
            expect(status(await call("POST", "/api/availability/preview", RANK, { json: { id, userId: MEMBER, from: "2030-03-20", scope: [{ guildId: "g" }] } }))).toBe(200);
            withoutRank.mockReturnValue(NO_ROLES);
            expect(status(await call("DELETE", "/api/availability", { ...ANNA, id: MEMBER }, { json: { id } }))).toBe(200);
            expect(status(await call("DELETE", "/api/availability", ORGA, { json: { id } }))).toBe(200);
        });

        it("is left out of the dialog's list for the rank, not for a role or the owner", async () => {
            availability.activeEntries.mockReturnValue([older(), entry({ userId: MEMBER, createdBy: MEMBER, ...SCOPED })]);
            const ids = async (user, query) => json(await call("GET", "/api/availability", user, { query })).data.entries.map((e) => e.id);
            expect(await ids(RANK, `userId=${MEMBER}`)).toEqual(["e2"]);
            withoutRank.mockReturnValue({ ...NO_ROLES, access });
            expect(await ids(RANK, `userId=${MEMBER}`)).toEqual(["e1", "e2"]);
            withoutRank.mockReturnValue(NO_ROLES);
            expect(await ids({ ...ANNA, id: MEMBER }, "")).toEqual(["e1", "e2"]);
            expect(await ids(ORGA, `userId=${MEMBER}`)).toEqual(["e1", "e2"]);
        });

        it("is left out of the list for a role on a server without the mark, not for the owner (#1073)", async () => {
            availability.activeEntries.mockReturnValue([older(), entry({ userId: MEMBER, createdBy: MEMBER, ...SCOPED })]);
            const ids = async (user, query) => json(await call("GET", "/api/availability", user, { query })).data.entries.map((e) => e.id);
            mockTrusted = false;
            try {
                expect(await ids(ORGA, `userId=${MEMBER}`)).toEqual(["e2"]);
                expect(await ids({ ...ANNA, id: MEMBER }, "")).toEqual(["e1", "e2"]);
            } finally {
                mockTrusted = true;
            }
        });

        it("leaves a category of unknown server out of the dialog's list for the rank alone (#1077)", async () => {
            const HERE = "400000000000000001";
            const NOWHERE = "400000000000000002";
            const server = jest.spyOn(require("../../../../src/services/events/eventServer"), "guildOfCategory").mockImplementation((id) => (id === HERE ? "g" : ""));
            try {
                availability.activeEntries.mockReturnValue([
                    older({ id: "unknown", scope: [{ guildId: "", categoryIds: [NOWHERE] }] }),
                    older({ id: "older-unknown", categoryId: NOWHERE }),
                    older({ id: "proven", scope: [{ guildId: "", categoryIds: [HERE] }] }),
                    older({ ...SCOPED, id: "named" }),
                ]);
                const ids = async (user, query) => json(await call("GET", "/api/availability", user, { query })).data.entries.map((e) => e.id);
                expect(await ids(RANK, `userId=${MEMBER}`)).toEqual(["proven", "named"]);
                const all = ["unknown", "older-unknown", "proven", "named"];
                // the rank holder's own stay, as a raider needs a page to see and delete them on
                expect(await ids(RANK, `userId=${RANK.id}`)).toEqual(all);
                expect(await ids({ ...ANNA, id: MEMBER }, "")).toEqual(all);
                expect(await ids({ id: "1", name: "Admin", isAdmin: true, access: {} }, `userId=${MEMBER}`)).toEqual(all);
                withoutRank.mockReturnValue({ ...NO_ROLES, access });
                expect(await ids(RANK, `userId=${MEMBER}`)).toEqual(all);
            } finally {
                server.mockRestore();
            }
        });

        it("is left out of the overviews for the rank, its own stay", async () => {
            await call("GET", "/api/availability/overview", RANK);
            await call("GET", "/api/availability/overview/raider", RANK, { query: `userId=${MEMBER}` });
            for (const { showEntry } of [absenceOverview.buildOverview.mock.lastCall[0], absenceOverview.raiderDetail.mock.lastCall[1]]) {
                expect(showEntry(older())).toBe(false);
                expect(showEntry(entry({ userId: MEMBER, ...SCOPED }))).toBe(true);
                expect(showEntry(entry({ userId: RANK.id }))).toBe(true);
            }
        });

        it("shows a role or an orga without the rank such an entry only of an account it sees (#1077)", async () => {
            const FOREIGN = "200000000000000099";
            withoutRank.mockReturnValue({ ...NO_ROLES, isOrga: true });
            for (const user of [RANK, ORGA]) {
                await call("GET", "/api/availability/overview", user);
                const { showEntry } = absenceOverview.buildOverview.mock.lastCall[0];
                expect(showEntry(entry({ userId: MEMBER }))).toBe(true);
                expect(showEntry(entry({ userId: STRANGER }))).toBe(true);
                expect(showEntry(entry({ userId: FOREIGN }))).toBe(false);
                expect(showEntry(entry({ userId: FOREIGN, ...SCOPED }))).toBe(true);
            }
        });

        it("adds no filter to the overview of a full admin", async () => {
            await call("GET", "/api/availability/overview", { id: "1", name: "Admin", isAdmin: true, access: {} });
            expect(absenceOverview.buildOverview.mock.lastCall[0]).not.toHaveProperty("showEntry");
        });
    });
});

describe("one game version per view (#740)", () => {
    it("hands every attendance view the asked version, the main version for none or \"all\"", async () => {
        await call("GET", "/api/availability/attendance", ANNA, { query: "version=forever" });
        expect(raiderAttendance).toHaveBeenLastCalledWith(ANNA.id, expect.objectContaining({ versionId: "forever" }));
        await call("GET", "/api/availability/attendance", ANNA);
        expect(raiderAttendance).toHaveBeenLastCalledWith(ANNA.id, expect.objectContaining({ versionId: "tbc" }));
        await call("GET", "/api/availability/attendance", ANNA, { query: "version=all" });
        expect(raiderAttendance).toHaveBeenLastCalledWith(ANNA.id, expect.objectContaining({ versionId: "tbc" }));

        await call("GET", "/api/availability/overview", ORGA, { query: "weeks=4&version=forever" });
        expect(absenceOverview.buildOverview).toHaveBeenLastCalledWith(expect.objectContaining({ versionId: "forever" }));
        await call("GET", "/api/availability/overview/raider", ORGA, { query: "userId=u1&version=forever" });
        expect(absenceOverview.raiderDetail).toHaveBeenLastCalledWith("u1", expect.objectContaining({ versionId: "forever" }));
    });
});

describe("the orga reaches only raiders this server may see (#1077)", () => {
    const FOREIGN = "200000000000000077";
    const ADMIN = { id: "1", name: "Admin", isAdmin: true, access: {} };
    const ways = [
        ["GET /api/availability", () => call("GET", "/api/availability", ORGA, { query: `userId=${FOREIGN}` })],
        ["GET /api/availability/attendance", () => call("GET", "/api/availability/attendance", ORGA, { query: `userId=${FOREIGN}` })],
        ["GET /api/availability/overview/raider", () => call("GET", "/api/availability/overview/raider", ORGA, { query: `userId=${FOREIGN}` })],
        ["POST /api/availability/preview", () => call("POST", "/api/availability/preview", ORGA, { json: { userId: FOREIGN, from: "2030-03-20", to: "2030-03-25" } })],
        ["POST /api/availability", () => call("POST", "/api/availability", ORGA, { json: { userId: FOREIGN, kind: "absence", from: "2030-03-20", to: "2030-03-25" } })],
    ];

    it.each(ways)("%s answers 403 other_server and reads nothing of them", async (_way, send) => {
        const res = await send();
        expect([status(res), json(res).error.code]).toEqual([403, "other_server"]);
        expect(raiderAttendance).not.toHaveBeenCalled();
        expect(absenceOverview.raiderDetail).not.toHaveBeenCalled();
        expect(availability.createEntry).not.toHaveBeenCalled();
    });

    it.each(ways)("%s answers 503 members_unavailable when only the member list is missing", async (_way, send) => {
        raiderVisibility.mockResolvedValueOnce({ ids: new Set(), membersKnown: false });
        const res = await send();
        expect([status(res), json(res).error.code]).toEqual([503, "members_unavailable"]);
        expect(raiderAttendance).not.toHaveBeenCalled();
        expect(absenceOverview.raiderDetail).not.toHaveBeenCalled();
        expect(availability.createEntry).not.toHaveBeenCalled();
    });

    it("lets them through once they are in reach, as after a signup on this server", async () => {
        visibleRaiderIds.mockResolvedValue(new Set([FOREIGN]));
        expect(status(await call("GET", "/api/availability/attendance", ORGA, { query: `userId=${FOREIGN}` }))).toBe(200);
        expect(raiderAttendance).toHaveBeenCalledWith(FOREIGN, expect.anything());
    });

    it("keeps the caller's own view, whatever the member list says", async () => {
        visibleRaiderIds.mockResolvedValue(new Set());
        expect(status(await call("GET", "/api/availability", ANNA))).toBe(200);
        expect(status(await call("GET", "/api/availability", ORGA, { query: `userId=${ORGA.id}` }))).toBe(200);
    });

    it("leaves a full admin without a limit and without a member list", async () => {
        expect(status(await call("GET", "/api/availability/attendance", ADMIN, { query: `userId=${FOREIGN}` }))).toBe(200);
        expect(visibleRaiderIds).not.toHaveBeenCalled();
    });
});

// Rights per server (#925): the orga of the active server sees and changes nothing of another server.
describe("rights per server (#925)", () => {
    const ADMIN = { id: "1", name: "Admin", isAdmin: true, access: {} };
    beforeEach(() => {
        for (const id of Object.keys(store.listLinks())) store.setLinks(id, []);
        store.setPanel({ categoryId: "cat1", guildId: "g", channelId: "c1", messageId: "m1" }, { now: 5 });
        store.setPanel({ categoryId: "catA", guildId: "A", channelId: "cA", messageId: "m2" }, { now: 6 });
        store.setLinks("cat1", [{ label: "G", url: "https://g.example" }]);
        store.setLinks("catA", [{ label: "A", url: "https://a.example" }]);
    });

    it("lists panels and links of the active server only, a full admin sees all", async () => {
        let data = json(await call("GET", "/api/availability/panels", ORGA)).data;
        expect(data.panels.map((p) => p.categoryId)).toEqual(["cat1"]);
        expect(Object.keys(data.links)).toEqual(["cat1"]);
        data = json(await call("GET", "/api/availability/panels", ADMIN)).data;
        expect(data.panels.map((p) => p.categoryId).sort()).toEqual(["cat1", "catA"]);
    });

    it("refuses posting, removing and linking for another server", async () => {
        expect(status(await call("POST", "/api/availability/panel", ORGA, { json: { categoryId: "catA", channelId: "c1" } }))).toBe(403);
        expect(status(await call("POST", "/api/availability/panel", ORGA, { json: { categoryId: "cat1", channelId: "cA" } }))).toBe(403);
        expect(status(await call("POST", "/api/availability/panel", ORGA, { json: { categoryId: "unknown", channelId: "c1" } }))).toBe(403);
        expect(status(await call("DELETE", "/api/availability/panel", ORGA, { json: { categoryId: "catA" } }))).toBe(404);
        expect(status(await call("PUT", "/api/availability/links", ORGA, { json: { categoryId: "catA", links: [] } }))).toBe(403);
        expect(panel.postPanel).not.toHaveBeenCalled();
        expect(panel.removePanel).not.toHaveBeenCalled();
        expect(store.listLinks().catA).toHaveLength(1);
    });

    it("lets a full admin act on every server", async () => {
        panel.removePanel.mockResolvedValueOnce({ categoryId: "catA" });
        expect(status(await call("DELETE", "/api/availability/panel", ADMIN, { json: { categoryId: "catA" } }))).toBe(200);
    });

    it("keeps a panel on its category's server, for a full admin too", async () => {
        const res = await call("POST", "/api/availability/panel", ADMIN, { json: { categoryId: "catA", channelId: "c1" } });
        expect(status(res)).toBe(400);
        expect(panel.postPanel).not.toHaveBeenCalled();
    });

    it("hides somebody else's entry of another server from the orga, its owner still deletes it", async () => {
        const other = store.addEntry({ userId: ANNA.id, kind: "absence", from: "2030-03-20", to: "2030-03-25", categoryId: "catA", createdBy: ANNA.id });
        const id = (other.entry || other).id;
        expect(status(await call("DELETE", "/api/availability", ORGA, { json: { id } }))).toBe(404);
        expect(availability.deleteEntry).not.toHaveBeenCalled();
        availability.deleteEntry.mockReturnValueOnce({ entry: { id } });
        expect(status(await call("DELETE", "/api/availability", ANNA, { json: { id } }))).toBe(200);
    });

    it("offers the orga only the raider's servers it may use, the raider all of theirs", async () => {
        let data = json(await call("GET", "/api/availability", ORGA, { query: `userId=${ANNA.id}` })).data;
        expect(data.servers.map((s) => s.guildId)).toEqual(["g"]);
        expect(data.categories).toEqual([mockCat1]);
        data = json(await call("GET", "/api/availability", ANNA)).data;
        expect(data.servers.map((s) => s.guildId)).toEqual(["g", "A"]);
        data = json(await call("GET", "/api/availability", ADMIN, { query: `userId=${ANNA.id}` })).data;
        expect(data.servers.map((s) => s.guildId)).toEqual(["g", "A"]);
    });

    it("refuses an entry for somebody else in a category of another server", async () => {
        entryCats.entryCategoryIds.mockReturnValueOnce(["cat1", "catA"]);
        const res = await call("POST", "/api/availability", ORGA, { json: { userId: ANNA.id, kind: "absence", from: "2030-03-20", to: "2030-03-25", categoryId: "catA" } });
        expect([status(res), json(res).error.code]).toEqual([403, "other_server"]);
        expect(availability.createEntry).not.toHaveBeenCalled();
    });

    it("refuses an entry for somebody else whose scope names another server, the raider may", async () => {
        const body = { userId: ANNA.id, kind: "absence", from: "2030-03-20", to: "2030-03-25", scope: [{ guildId: "g", categoryIds: [] }, { guildId: "A", categoryIds: [] }] };
        const res = await call("POST", "/api/availability", ORGA, { json: body });
        expect([status(res), json(res).error.code]).toEqual([403, "other_server"]);
        expect(availability.createEntry).not.toHaveBeenCalled();
        availability.createEntry.mockResolvedValue({ entry: entry({ scope: body.scope }), results: [], dm: true });
        const own = await call("POST", "/api/availability", ANNA, { json: { ...body, userId: "" } });
        expect(status(own)).toBe(200);
        expect(json(own).data.entry.scope.map((s) => s.name)).toEqual(["Pulse", "Server A"]);
    });
});
