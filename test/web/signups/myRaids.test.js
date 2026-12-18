// "Meine Raids" in "Mein Profil": which servers are read, which rows a server
// gives (home server vs. a server one only may enter), the version filter, the
// past raids from the own signups and the best-effort per server. The sources
// (event groups, Discord, stores) are mocked; what is tested is what the module
// makes of them.
jest.mock("../../../src/services/events/raidEventGroups", () => ({ loadEventGroups: jest.fn(async () => ({ groups: [], error: null })) }));
jest.mock("../../../src/services/discord/discord", () => ({
    NAME_FETCH_MS: 1500,
    listGuilds: jest.fn(() => []),
    listCategories: jest.fn(() => []),
}));
jest.mock("../../../src/services/discord/roles/guildRoles", () => ({ serverLabel: jest.fn((id) => ({ g1: "Pulse", g2: "PuGs" })[id] || "") }));
jest.mock("../../../src/stores/settings/settingsStore", () => ({ getConfig: jest.fn(() => ({})) }));
jest.mock("../../../src/web/signups/signupView", () => ({
    memberEventList: jest.fn(() => ({ rows: [], rolesUnknown: false })),
    signupSummary: jest.fn((s) => ({ status: s.status, character: s.character, classColor: "#fff", characters: [] })),
}));
jest.mock("../../../src/web/signups/viewerRoles", () => ({ viewerRoles: jest.fn(async () => ({ roleIds: ["r1"], viewAs: false, unknown: false })) }));
jest.mock("../../../src/stores/roster/raiderProfileStore", () => ({ getProfile: jest.fn(() => ({ characters: [] })) }));
jest.mock("../../../src/stores/events/signupStore", () => ({ signupsOfUser: jest.fn(() => ({})) }));
jest.mock("../../../src/stores/events/eventStore", () => ({ getEvent: jest.fn(() => null) }));
jest.mock("../../../src/services/versions/mainVersion", () => ({ versionOfEvent: jest.fn((e) => e.versionId || "tbc") }));
jest.mock("../../../src/services/setup/setupEditor", () => ({ groupPlacementFor: jest.fn(() => ({ placement: null, setupApproved: false })) }));
jest.mock("../../../src/stores/events/eventSoftresStore", () => ({ getEventSoftres: jest.fn(() => null) }));
jest.mock("../../../src/stores/raidplan/raidplanStore", () => ({ getPlan: jest.fn(() => null) }));

const { loadEventGroups } = require("../../../src/services/events/raidEventGroups");
const discord = require("../../../src/services/discord/discord");
const { memberEventList } = require("../../../src/web/signups/signupView");
const { viewerRoles } = require("../../../src/web/signups/viewerRoles");
const signupStore = require("../../../src/stores/events/signupStore");
const { getEvent } = require("../../../src/stores/events/eventStore");
const { groupPlacementFor } = require("../../../src/services/setup/setupEditor");
const { loadMyRaids, ownRaidGuilds, PAST } = require("../../../src/web/signups/myRaids");

const NOW = 1_800_000_000_000;
const user = { id: "u1" };
const HOME = { id: "g1", name: "Pulse", member: true };
const GRANT = { id: "g2", name: "PuGs", member: false };

const row = (over) => ({ id: "e1", source: "eventhelper", title: "Karazhan", startTime: NOW / 1000 + 3600, versionId: "tbc", mine: null, ...over });

beforeEach(() => {
    jest.clearAllMocks();
    loadEventGroups.mockResolvedValue({ groups: [], error: null });
    memberEventList.mockReturnValue({ rows: [], rolesUnknown: false });
    signupStore.signupsOfUser.mockReturnValue({});
    getEvent.mockReturnValue(null);
});

describe("ownRaidGuilds", () => {
    it("lists the servers one may enter, with their name and whether one is at home there", () => {
        discord.listGuilds.mockReturnValue([{ id: "g1", name: "x" }, { id: "g2", name: "PuG-Server" }, { id: "g3", name: "fremd" }]);
        const viewer = { id: "u1", guildAccess: { isAdmin: false, guilds: { g1: { isMember: true }, g2: { isMember: true }, g3: { isMember: false } } } };
        expect(ownRaidGuilds(viewer, "")).toEqual([
            { id: "g1", name: "Pulse", member: true },
            { id: "g2", name: "PuGs", member: true },
        ]);
    });

    it("gives a full admin every server, at home only where a member or on the active one", () => {
        discord.listGuilds.mockReturnValue([{ id: "g1", name: "x" }, { id: "g9", name: "Neun" }, { id: "g8", name: "Acht" }]);
        const viewer = { id: "u1", guildAccess: { isAdmin: true, guilds: { g1: { isMember: true } } } };
        expect(ownRaidGuilds(viewer, "g9")).toEqual([
            { id: "g1", name: "Pulse", member: true },
            { id: "g9", name: "Neun", member: true },
            { id: "g8", name: "Acht", member: false },
        ]);
    });

    it("is empty without a session", () => {
        discord.listGuilds.mockReturnValue([{ id: "g1", name: "x" }]);
        expect(ownRaidGuilds(null)).toEqual([]);
    });
});

describe("loadMyRaids", () => {
    it("on the home server: own signups plus raids still to answer, with the own roles", async () => {
        memberEventList.mockReturnValue({
            rows: [
                row({ id: "a", mine: { status: "signed", character: "Malgorn", classColor: "#c79c6e", characters: [{ character: "Malgorn", spec: "Warrior-Protection", specLabel: "Schutz", status: "signed" }] } }),
                row({ id: "b", startTime: NOW / 1000 + 60 }),
                row({ id: "c", cancelled: true }),
            ],
        });
        const data = await loadMyRaids(user, { guilds: [HOME], config: {}, versionId: "tbc", now: NOW });
        expect(viewerRoles).toHaveBeenCalledWith("g1", { id: "u1" }, expect.objectContaining({ absentAs: [] }));
        expect(memberEventList).toHaveBeenCalledWith([], expect.objectContaining({ userId: "u1", guildId: "g1", roleIds: ["r1"] }));
        expect(data.raids.map((r) => r.id)).toEqual(["b", "a"]);
        expect(data.raids[1]).toMatchObject({
            guildId: "g1", serverName: "Pulse", status: "signed", character: "Malgorn", classColor: "#c79c6e",
            characters: [{ character: "Malgorn", specKey: "Warrior-Protection", spec: "Schutz", status: "signed" }],
        });
        expect(data.raids[0]).toMatchObject({ status: "", characters: [] });
        expect(data.past).toEqual([]);
        expect(data.servers).toBe(1);
    });

    it("on a server one only may enter: own signups alone, without reading roles", async () => {
        memberEventList.mockReturnValue({ rows: [row({ id: "a", mine: { status: "tentative", character: "K" } }), row({ id: "b" })] });
        const data = await loadMyRaids(user, { guilds: [GRANT], config: {}, now: NOW });
        expect(viewerRoles).not.toHaveBeenCalled();
        expect(memberEventList).toHaveBeenCalledWith([], expect.objectContaining({ roleIds: [] }));
        expect(data.raids.map((r) => [r.id, r.serverName, r.status])).toEqual([["a", "PuGs", "tentative"]]);
    });

    it("keeps a cancelled raid only with an own signup", async () => {
        memberEventList.mockReturnValue({ rows: [row({ id: "a", cancelled: true, mine: { status: "signed" } }), row({ id: "b", cancelled: true })] });
        const data = await loadMyRaids(user, { guilds: [HOME], config: {}, now: NOW });
        expect(data.raids.map((r) => [r.id, r.cancelled])).toEqual([["a", true]]);
    });

    it("shows one game version at a time", async () => {
        memberEventList.mockReturnValue({ rows: [row({ id: "t", mine: { status: "signed" } }), row({ id: "f", versionId: "forever", mine: { status: "signed" } })] });
        const data = await loadMyRaids(user, { guilds: [HOME], config: {}, versionId: "forever", now: NOW });
        expect(data.raids.map((r) => r.id)).toEqual(["f"]);
    });

    it("merges every server by start time; a server that fails drops out alone", async () => {
        loadEventGroups.mockImplementation(async (gid) => {
            if (gid === "g3") throw new Error("Discord weg");
            return { groups: [], error: null };
        });
        memberEventList.mockImplementation((_, { guildId }) => ({
            rows: [row({ id: `${guildId}-x`, startTime: guildId === "g2" ? NOW / 1000 + 10 : NOW / 1000 + 20, mine: { status: "signed" } })],
        }));
        const data = await loadMyRaids(user, { guilds: [HOME, GRANT, { id: "g3", name: "kaputt", member: true }], config: {}, now: NOW });
        expect(data.raids.map((r) => r.id)).toEqual(["g2-x", "g1-x"]);
        expect(data.servers).toBe(3);
    });

    it("with past: the last own raids of the listed servers, newest first, with setup place", async () => {
        const events = {
            old: { id: "old", guildId: "g1", title: "Gruul", startTime: NOW / 1000 - 7 * 86400, categoryId: "c1", instanceIds: [] },
            older: { id: "older", guildId: "g1", title: "Mag", startTime: NOW / 1000 - 14 * 86400, instanceIds: [] },
            foreign: { id: "foreign", guildId: "g7", title: "Fremd", startTime: NOW / 1000 - 86400, instanceIds: [] },
            soon: { id: "soon", guildId: "g1", title: "Bald", startTime: NOW / 1000 + 86400, instanceIds: [] },
            cancelled: { id: "cancelled", guildId: "g1", title: "Abgesagt", startTime: NOW / 1000 - 3 * 86400, status: "cancelled", instanceIds: [] },
        };
        getEvent.mockImplementation((id) => events[id] || null);
        signupStore.signupsOfUser.mockReturnValue(Object.fromEntries(Object.keys(events).map((id) => [id, { status: "signed", character: "Malgorn" }])));
        discord.listCategories.mockReturnValue([{ id: "c1", name: "Donnerstag" }]);
        groupPlacementFor.mockImplementation((e) => (e.id === "old" ? { placement: { group: 2 }, setupApproved: true } : { placement: null, setupApproved: false }));
        const data = await loadMyRaids(user, { guilds: [HOME], config: {}, past: true, now: NOW });
        expect(signupStore.signupsOfUser).toHaveBeenCalledWith("u1");
        expect(data.past.map((r) => r.id)).toEqual(["cancelled", "old", "older"]);
        expect(data.past[0]).toMatchObject({ cancelled: true });
        expect(data.past[1]).toMatchObject({ categoryName: "Donnerstag", serverName: "Pulse", placement: { group: 2 }, setupApproved: true, status: "signed", character: "Malgorn" });
    });

    it("keeps at most PAST past raids", async () => {
        const events = {};
        for (let i = 0; i < PAST + 5; i++) events[`e${i}`] = { id: `e${i}`, guildId: "g1", title: "R", startTime: NOW / 1000 - (i + 1) * 86400, instanceIds: [] };
        getEvent.mockImplementation((id) => events[id] || null);
        signupStore.signupsOfUser.mockReturnValue(Object.fromEntries(Object.keys(events).map((id) => [id, { status: "signed" }])));
        const data = await loadMyRaids(user, { guilds: [HOME], config: {}, past: true, now: NOW });
        expect(data.past).toHaveLength(PAST);
        expect(data.past[0].id).toBe("e0");
    });
});
