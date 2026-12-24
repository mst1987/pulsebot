// GET /api/raids/setup/gear, /logs and /history — the gear and the last raids of a raider in the setup
// panel: orga of the raid only, signed-up characters only; what the armory answers has its own suite
// (test/services/characters/characterArmory.test.js).
let mockUser = null;
jest.mock("../../../../src/web/http/apiMiddleware", () => require("../../../helpers/http").apiMiddlewareMock({ user: () => mockUser }));
jest.mock("../../../../src/stores/settings/settingsStore", () => ({ getConfig: () => ({}), getRaidTemplate: () => null }));
jest.mock("../../../../src/services/discord/discord", () => ({ listAllChannels: () => [], listGuilds: () => [{ id: "g1" }] }));
const mockEvents = new Map();
jest.mock("../../../../src/stores/events/eventStore", () => ({
    getEvent: (id) => (mockEvents.has(id) ? JSON.parse(JSON.stringify(mockEvents.get(id))) : null),
    listEvents: () => [],
    isOwnEventId: (id) => String(id || "").startsWith("eh-"),
}));
let mockSignup = null;
jest.mock("../../../../src/stores/events/signupStore", () => ({ getSignup: (event, user) => (mockSignup && mockSignup.userId === user ? mockSignup : null), listSignups: () => [] }));
jest.mock("../../../../src/services/characters/characterArmory", () => ({
    ...jest.requireActual("../../../../src/services/characters/characterArmory"),
    characterSheet: jest.fn(async () => ({ state: "found", gear: [], stats: {} })),
}));
jest.mock("../../../../src/web/setup/setupAttendance", () => ({ setupAttendance: jest.fn(() => ({})) }));
jest.mock("../../../../src/services/setup/raiderHistory", () => ({ raiderHistory: jest.fn(() => ({ nights: [], loot: null, signoffs: null })) }));
jest.mock("../../../../src/services/setup/raiderLogs", () => ({ raiderLogs: jest.fn(() => null) }));
jest.mock("../../../../src/services/logcheck/raiderLogsFetch", () => ({ wantRaid: jest.fn(() => true) }));
jest.mock("../../../../src/services/vermerke/vermerkeAccess", () => ({ maySeeShort: jest.fn(async () => false) }));
jest.mock("../../../../src/services/characters/attendanceAccess", () => ({ canEditAttendance: jest.fn(async () => true) }));
const { canEditAttendance } = require("../../../../src/services/characters/attendanceAccess");

const { setupAttendance } = require("../../../../src/web/setup/setupAttendance");
const { raiderHistory } = require("../../../../src/services/setup/raiderHistory");
const { raiderLogs } = require("../../../../src/services/setup/raiderLogs");
const { wantRaid } = require("../../../../src/services/logcheck/raiderLogsFetch");
const { maySeeShort } = require("../../../../src/services/vermerke/vermerkeAccess");
const { characterSheet } = require("../../../../src/services/characters/characterArmory");
const profiles = require("../../../../src/stores/roster/raiderProfileStore");
const route = require("../../../../src/web/apiRoutes/events/setupGear");
const { checkAccess } = require("../../../../src/web/http/apiAccess");
const { tempStoreFile } = require("../../../helpers/tempStore");
const { mockRes, status, body } = require("../../../helpers/http");
const { ownEvent } = require("../../../factories/events");

const ID = "eh-kara";
const U = "100000000000000001";
const ORGA = { id: "orga", name: "Orga", isAdmin: false, isOrga: true, access: { raids: { read: true, write: true } } };
const READER = { id: "reader", isAdmin: false, access: { raids: { read: true, write: false } } };

async function call(user, query, handler = route.getSetupGear) {
    mockUser = user;
    const r = mockRes();
    await handler({ headers: {} }, r, new URL(`http://x/api/raids/setup/gear?${new URLSearchParams(query)}`));
    return r;
}

beforeAll(() => profiles.useFile(tempStoreFile("eh-profiles-setup-gear.json")));
afterAll(() => profiles.useFile(null));
beforeEach(() => {
    jest.clearAllMocks();
    profiles.reset();
    mockEvents.clear();
    mockEvents.set(ID, ownEvent({ id: ID, guildId: "g1", versionId: "tbc", startTime: 2000000000, setup: { groups: [{ index: 1, slots: [{ userId: U, character: "Altname" }] }] } }));
    mockSignup = { userId: U, character: "Gentle", spec: "Druid-Restoration", status: "signed" };
});

describe("GET /api/raids/setup/gear", () => {
    it("is for who may edit the setup", async () => {
        expect(checkAccess("/api/raids/setup/gear", "GET", { id: "m", access: {} })).toMatchObject({ status: 403 });
        expect(status(await call(READER, { event: ID, user: U, character: "Gentle" }))).toBe(403);
        expect(characterSheet).not.toHaveBeenCalled();
    });

    it("answers the armory's sheet with the character's key in the profile and its realm", async () => {
        profiles.addCharacter(U, { name: "Gentle", realm: "Spineshatter", className: "Druid", source: "manual" });
        const r = await call(ORGA, { event: ID, user: U, character: "Gentle" });
        expect(status(r)).toBe(200);
        expect(body(r)).toMatchObject({ userId: U, character: "Gentle", versionId: "tbc", profileKey: "gentle", state: "found" });
        expect(characterSheet).toHaveBeenCalledWith("Gentle", "tbc", { realm: "Spineshatter", guildId: "g1" });
    });

    it("has no key for a character that only stands in the signup, and takes the one the setup still shows", async () => {
        expect(body(await call(ORGA, { event: ID, user: U, character: "Gentle" })).profileKey).toBe("");
        expect(status(await call(ORGA, { event: ID, user: U, character: "Altname" }))).toBe(200);
    });

    it("looks up nobody else", async () => {
        for (const query of [{ event: ID, user: U, character: "Fremder" }, { event: ID, user: "2", character: "Gentle" }, { event: ID, user: U }]) {
            expect(status(await call(ORGA, query))).toBe(404);
        }
        expect(status(await call(ORGA, { event: "eh-weg", user: U, character: "Gentle" }))).toBe(404);
        expect(characterSheet).not.toHaveBeenCalled();
    });
});

describe("the enchant check in the answer", () => {
    it("judges the gear for the spec asked for, only in a version with enchant data", async () => {
        const gear = [{ slot: "BACK", itemId: 1, enchantId: 849, enchants: ["Agility +3"] }];
        characterSheet.mockResolvedValue({ state: "found", gear, stats: {} });
        const ask = () => call(ORGA, { event: ID, user: U, character: "Gentle", spec: "Rogue-Combat" });
        expect(body(await ask()).enchants).toBeNull();
        mockEvents.set(ID, { ...mockEvents.get(ID), versionId: "forever" });
        expect(body(await ask()).enchants).toMatchObject({ weak: 1, items: [{ slot: "BACK", status: "weak", worn: { label: "Beweglichkeit +3" } }] });
        characterSheet.mockResolvedValue({ state: "found", gear: [], stats: {} });
    });
});

describe("GET /api/raids/setup/logs", () => {
    const ask = (user, event = ID) => call(user, { event }, route.getSetupLogs);

    it("is for who may edit the setup of an existing raid", async () => {
        expect(checkAccess("/api/raids/setup/logs", "GET", { id: "m", access: {} })).toMatchObject({ status: 403 });
        expect(status(await ask(READER))).toBe(403);
        expect(status(await ask(ORGA, "eh-weg"))).toBe(404);
        expect(raiderLogs).not.toHaveBeenCalled();
    });

    it("hands the logs on and says whether more is on its way", async () => {
        raiderLogs.mockReturnValueOnce({ title: "Karazhan", people: {} });
        expect(body(await ask(ORGA))).toMatchObject({ logs: { title: "Karazhan" }, busy: true });
        expect(wantRaid).toHaveBeenCalledWith(expect.objectContaining({ id: ID }));
    });

    it("asks Warcraft Logs for nothing where there is nothing to show", async () => {
        expect(body(await ask(ORGA))).toMatchObject({ logs: null, busy: false });
        expect(wantRaid).not.toHaveBeenCalled();
    });
});

describe("GET /api/raids/setup/history", () => {
    const ask = (user, query = { event: ID, user: U, character: "Gentle" }) => call(user, query, route.getSetupHistory);
    beforeEach(() => route.forgetNights());

    it("is for who may edit the setup, about who is signed up", async () => {
        expect(checkAccess("/api/raids/setup/history", "GET", { id: "m", access: {} })).toMatchObject({ status: 403 });
        expect(status(await ask(READER))).toBe(403);
        expect(status(await ask(ORGA, { event: ID, user: U, character: "Fremder" }))).toBe(404);
        expect(status(await ask(ORGA, { event: "eh-weg", user: U, character: "Gentle" }))).toBe(404);
        expect(raiderHistory).not.toHaveBeenCalled();
    });

    it("hands the raider's nights on, loot and sign-offs only with the right to them", async () => {
        setupAttendance.mockReturnValue({ [U]: { raids: [1] } });
        expect(status(await ask(ORGA))).toBe(200);
        expect(setupAttendance).toHaveBeenCalledWith([expect.objectContaining({ id: ID })], { nights: true });
        expect(raiderHistory).toHaveBeenLastCalledWith(expect.objectContaining({ id: ID }), { userId: U, character: "Gentle" }, { attendance: { raids: [1] }, loot: false, signoffs: false });
        maySeeShort.mockResolvedValueOnce(true);
        await ask({ ...ORGA, access: { ...ORGA.access, loot: { read: true } } });
        expect(raiderHistory).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), { attendance: { raids: [1] }, loot: true, signoffs: true });
        // worked out once for the whole raid, not per raider opened
        expect(setupAttendance).toHaveBeenCalledTimes(1);
    });

    it("says whether the caller may set the raider's nights by hand (the raid's category and version)", async () => {
        mockEvents.set(ID, { ...mockEvents.get(ID), categoryId: "cat1" });
        expect(body(await ask(ORGA))).toMatchObject({ canEdit: true });
        expect(canEditAttendance).toHaveBeenLastCalledWith(expect.objectContaining({ id: "orga" }), "cat1", { versionId: "tbc" });
        canEditAttendance.mockResolvedValueOnce(false);
        expect(body(await ask(ORGA))).toMatchObject({ canEdit: false });
    });

    it("answers without the nights when the attendance cannot be read", async () => {
        setupAttendance.mockImplementationOnce(() => { throw new Error("kaputt"); });
        expect(status(await ask(ORGA))).toBe(200);
        expect(raiderHistory.mock.calls[0][2].attendance).toBeNull();
    });
});
