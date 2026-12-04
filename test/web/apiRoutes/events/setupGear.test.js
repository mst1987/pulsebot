// GET /api/raids/setup/gear — the gear of a raider in the setup panel: orga of the
// raid only, signed-up characters only; what the armory answers has its own suite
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

async function call(user, query) {
    mockUser = user;
    const r = mockRes();
    await route.getSetupGear({ headers: {} }, r, new URL(`http://x/api/raids/setup/gear?${new URLSearchParams(query)}`));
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
