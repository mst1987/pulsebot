// Who took part in a candidate raid of the Addon-Inbox: the log wins over the setup, the setup over the signups.
const mockLogged = {};
jest.mock("../../../src/services/characters/rosterAttendance", () => ({ loggedRaiders: (id) => mockLogged[id] || [] }));
jest.mock("../../../src/stores/roster/characterStore", () => ({ characterMap: jest.fn(() => ({})) }));
jest.mock("../../../src/stores/roster/raiderProfileStore", () => ({
    getProfile: (id) => (id === "u9" ? { characters: [{ name: "Muradin", className: "warrior", versionId: "tbc" }, { name: "Falstad", className: "mage", versionId: "tbc" }] } : null),
    charactersOfVersion: (profile, versionId) => ((profile && profile.characters) || []).filter((c) => c.versionId === versionId),
}));
jest.mock("../../../src/stores/events/eventStore", () => ({ isOwnEventId: (id) => String(id).startsWith("eh-"), getEvent: jest.fn(() => null) }));
jest.mock("../../../src/services/events/raidEventGroups", () => ({ loadEventGroups: jest.fn(async () => ({ groups: [] })), eventLookbackSince: () => 0 }));
jest.mock("../../../src/stores/settings/settingsStore", () => ({ getConfig: () => ({}) }));

const eventStore = require("../../../src/stores/events/eventStore");
const { loadEventGroups } = require("../../../src/services/events/raidEventGroups");
const { recipientKeys } = require("../../../src/web/loot/inboxCandidates");
const { ATTENDEES_WAIT_MS, attendeesOf, raidsById, withAttendees } = require("../../../src/web/loot/inboxAttendees");

const session = (...names) => ({ items: names.map((character) => ({ character })) });
const winners = (...names) => recipientKeys(session(...names));
const sign = (userId, character, over = {}) => ({ userId, character, status: "signed", ...over });
const names = (people) => people.map((p) => p.name);

afterEach(() => {
    for (const k of Object.keys(mockLogged)) delete mockLogged[k];
    eventStore.getEvent.mockReset().mockReturnValue(null);
    loadEventGroups.mockReset().mockResolvedValue({ groups: [] });
});

describe("web/loot/inboxAttendees", () => {
    it("lists the signups without absences, winners marked, and who got loot without being signed up", () => {
        const ev = { id: "r1", signUps: [sign("u1", "Thrall"), sign("u2", "Arthas"), sign("u3", "Jaina", { status: "absence" }), sign("u4", "Uther", { status: "tentative" })] };
        const a = attendeesOf(ev, winners("Arthas", "Jaina"), { known: {} });
        expect(a.source).toBe("signup");
        expect(a.people.map((p) => [p.name, p.loot, p.reserve])).toEqual([["Arthas", true, false], ["Thrall", false, false], ["Uther", false, true]]);
        expect(names(a.missing)).toEqual(["Jaina"]);
        expect(a.unnamed).toBe(0);
    });

    it("prefers the approved setup: placed people first, the rest without a place, nobody twice", () => {
        eventStore.getEvent.mockReturnValue({ setup: {
            groups: [{ slots: [{ userId: "u7", character: "Draft" }] }],
            approved: { groups: [{ slots: [{ userId: "u1", character: "Thrall" }, null] }], bench: [{ userId: "u2", character: "Arthas" }] },
        } });
        const ev = { id: "eh-1", signUps: [sign("u1", "Rexxar"), sign("u2", "Arthas"), sign("u3", "Jaina")] };
        const a = attendeesOf(ev, winners("Thrall"), { known: {} });
        expect(a.source).toBe("setup");
        expect(a.people.map((p) => [p.name, p.reserve])).toEqual([["Arthas", true], ["Jaina", true], ["Thrall", false]]);
        expect(a.missing).toEqual([]);
    });

    it("reads a setup without placed characters as no setup", () => {
        eventStore.getEvent.mockReturnValue({ setup: { groups: [{ slots: [] }] } });
        expect(attendeesOf({ id: "eh-1", signUps: [sign("u1", "Thrall")] }, winners(), { known: {} }).source).toBe("signup");
    });

    it("lets the log say who really was there", () => {
        mockLogged.r1 = [{ name: "Jaina", className: "mage" }];
        const a = attendeesOf({ id: "r1", signUps: [sign("u1", "Thrall")] }, winners("Jaina", "Thrall"), { known: {} });
        expect(a.source).toBe("log");
        expect(a.people).toEqual([expect.objectContaining({ name: "Jaina", loot: true, reserve: false })]);
        expect(a.people[0].classColor).not.toBe("");
        expect(names(a.missing)).toEqual(["Thrall"]);
    });

    it("names an account from its profile, as the character that got loot, and counts those without one", () => {
        const ev = { id: "r1", signUps: [{ userId: "u9", specName: "Fury" }, { userId: "u8", specName: "Fire" }] };
        expect(names(attendeesOf(ev, winners("Falstad"), { versionId: "tbc", known: {} }).people)).toEqual(["Falstad"]);
        const other = attendeesOf(ev, winners(), { versionId: "tbc", known: {} });
        expect(names(other.people)).toEqual(["Muradin"]);
        expect(other.unnamed).toBe(1);
    });

    it("gives a winner nobody else knows the look of the upload's own loot rows", () => {
        const card = { items: [{ character: "Jaina", classColor: "#3fc7eb", specIconUrl: "/mage.png" }] };
        const raids = new Map([["r1", { id: "r1", signUps: [sign("u1", "Thrall")] }]]);
        const [c] = withAttendees(card, [{ eventId: "r1" }], raids, { known: {} });
        expect(c.attendees.missing).toEqual([{ name: "Jaina", classColor: "#3fc7eb", specIconUrl: "/mage.png" }]);
    });

    it("lists a signup with several characters once, and a stored class colours a missing winner", () => {
        const ev = { id: "r1", signUps: [{ userId: "u1", characters: [{ character: "Thrall" }, { character: "Rexxar" }] }] };
        const a = attendeesOf(ev, winners("Rexxar", "Uther"), { known: { uther: { className: "Paladin", spec: "Holy" } } });
        expect(names(a.people)).toEqual(["Rexxar"]);
        expect(a.missing[0].classColor).not.toBe("");
        expect(a.missing[0].specIconUrl).not.toBe("");
    });

    it("knows nothing about a raid without signups, setup or log", () => {
        expect(attendeesOf({ id: "r1", signUps: [] }, winners("Arthas"), { known: {} })).toBeNull();
    });

    it("attaches the list only to raids it was given", () => {
        const raids = new Map([["r1", { id: "r1", signUps: [sign("u1", "Arthas")] }]]);
        const out = withAttendees(session("Arthas"), [{ eventId: "r1" }, { eventId: "r2" }], raids, { known: {} });
        expect(out[0].attendees.people).toHaveLength(1);
        expect(out[1]).toEqual({ eventId: "r2" });
        expect(withAttendees(session("Arthas"), out, new Map())).toBe(out);
    });

    it("loads each server once and survives a failed or slow load", async () => {
        loadEventGroups.mockResolvedValue({ groups: [{ events: [{ id: "r1" }] }] });
        expect([...(await raidsById(["g1", "g1", ""])).keys()]).toEqual(["r1"]);
        expect(loadEventGroups).toHaveBeenCalledTimes(1);

        const quiet = jest.spyOn(console, "error").mockImplementation(() => {});
        loadEventGroups.mockRejectedValue(new Error("down"));
        expect((await raidsById(["g1"])).size).toBe(0);
        quiet.mockRestore();

        jest.useFakeTimers();
        loadEventGroups.mockReturnValue(new Promise(() => {}));
        const slow = raidsById(["g1"]);
        await jest.advanceTimersByTimeAsync(ATTENDEES_WAIT_MS);
        expect((await slow).size).toBe(0);
        jest.useRealTimers();
    });
});
