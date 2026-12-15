jest.mock("../../../src/stores/events/eventStore", () => ({ getEvent: jest.fn(), listEvents: jest.fn() }));
jest.mock("../../../src/stores/events/signupStore", () => ({ listSignups: jest.fn() }));
jest.mock("../../../src/stores/roster/raiderProfileStore", () => ({ listProfiles: jest.fn() }));
jest.mock("../../../src/stores/settings/settingsStore", () => ({ getConfig: jest.fn(), getRaidTemplate: jest.fn() }));
jest.mock("../../../src/services/characters/rosterAttendance", () => ({ buildAttendanceContext: jest.fn(), attendanceFor: jest.fn() }));
jest.mock("../../../src/services/events/eventSources", () => ({ listStoredEvents: jest.fn() }));
jest.mock("../../../src/stores/roster/rosterStore", () => ({ rosterForCategory: jest.fn(() => null) }));
jest.mock("../../../src/stores/roster/leaderFlagsStore", () => ({ allLeads: jest.fn(() => ({})) }));
jest.mock("../../../src/stores/jsonStore", () => {
    const actual = jest.requireActual("../../../src/stores/jsonStore");
    return { ...actual, readJsonFile: jest.fn(actual.readJsonFile) };
});

const { readJsonFile } = require("../../../src/stores/jsonStore");
const eventStore = require("../../../src/stores/events/eventStore");
const signupStore = require("../../../src/stores/events/signupStore");
const profileStore = require("../../../src/stores/roster/raiderProfileStore");
const settingsStore = require("../../../src/stores/settings/settingsStore");
const attendance = require("../../../src/services/characters/rosterAttendance");
const { listStoredEvents } = require("../../../src/services/events/eventSources");
const rosterStore = require("../../../src/stores/roster/rosterStore");
const leaderFlagsStore = require("../../../src/stores/roster/leaderFlagsStore");
const { collectSetupInput, proposeSetup, setupMembers, fixedFromSetup, rosterStatusFor } = require("../../../src/services/setup/setupInput");
const { ownEvent } = require("../../factories/events");

const event = (over = {}) => ownEvent({
    id: "eh-new", guildId: "g1", categoryId: "cat", title: "SSC", startTime: 1000,
    composition: { tank: 1, healer: 2, melee: 0, ranged: 0 },
    fairness: true, wishes: true, setup: null, ...over,
});

function signup(userId, spec, status = "signed") {
    return { userId, character: userId, spec, status, canAlso: [], comment: "", at: 1 };
}

beforeEach(() => {
    const current = event({
        setup: {
            status: "draft",
            groups: [{ index: 2, slots: [{ userId: "u1", spec: "Warrior-Protection", role: "tank", locked: true }, { userId: "u2", locked: false }] }],
            bench: [{ userId: "u9", locked: true }],
        },
    });
    eventStore.getEvent.mockImplementation((id) => (id === "eh-new" ? current : null));
    eventStore.listEvents.mockReturnValue([]);
    signupStore.listSignups.mockReturnValue([signup("u1", "Warrior-Protection"), signup("u2", "Mage-Fire"), signup("u3", "Priest-Holy", "absence")]);
    profileStore.listProfiles.mockReturnValue([{ userId: "u2", wishes: [], characters: [] }, { userId: "other", characters: [] }]);
    settingsStore.getConfig.mockReturnValue({ categoryRaidTemplate: { cat: "tpl" } });
    settingsStore.getRaidTemplate.mockReturnValue({ id: "tpl", requiredBuffs: ["kings"] });
    attendance.buildAttendanceContext.mockReturnValue({ ctx: true });
    attendance.attendanceFor.mockImplementation((ctx, cat, character) => ({ pct: character === "u1" ? 90 : 40 }));
    listStoredEvents.mockReturnValue([]);
});

describe("setupInput", () => {
    it("hands in who can lead the raid's instances, the instance's short name and the orga's leader (#1036)", () => {
        const flag = (instances) => ({ tbc: { instances, by: "x", at: 1 } });
        leaderFlagsStore.allLeads.mockReturnValue({ u1: flag(["kara"]), u2: flag(["gruul"]), u3: flag(["kara", "gruul"]), other: flag(["kara"]) });
        eventStore.getEvent.mockImplementation((id) => (id === "eh-new" ? event({ versionId: "tbc", instanceIds: ["kara"], setup: { status: "draft", leaderUserId: "u2", groups: [], bench: [] } }) : null));
        const [ev] = collectSetupInput(["eh-new"], { now: 5000 }).events;
        // u2 leads Gruul only - a flag for another instance does not count; "other" is not signed up
        expect(ev.leaders.sort()).toEqual(["u1", "u3"]);
        expect(ev.instanceShort).toBe("Kara");
        expect(ev.leaderUserId).toBe("u2");
        leaderFlagsStore.allLeads.mockReturnValue({});
    });

    it("keeps the orga's leader on their place like a locked one (#1036)", () => {
        const setup = { leaderUserId: "u2", groups: [{ index: 3, slots: [{ userId: "u2", spec: "Mage-Fire", role: "ranged", locked: false }, { userId: "u4", spec: "Mage-Fire", locked: false }] }], bench: [] };
        expect(fixedFromSetup({ id: "x", setup })).toEqual([{ userId: "u2", eventId: "x", group: 3, spec: "Mage-Fire", role: "ranged", character: "" }]);
    });

    it("hands the proposal the roster status of the category's roster (#658), nothing without one", () => {
        expect(collectSetupInput(["eh-new"], { now: 5000 }).rosterStatus).toEqual({});
        rosterStore.rosterForCategory.mockImplementation((cat) => {
            if (cat === "cat") return { members: { u1: { status: "core" }, u2: { status: "bench" }, u7: { status: "pause" } } };
            if (cat === "cat2") return { members: { u1: { status: "trial" }, u8: { status: "trial" } } };
            return null;
        });
        expect(collectSetupInput(["eh-new"], { now: 5000 }).rosterStatus).toEqual({ u1: "core", u2: "bench", u7: "pause" });
        // parallel raids: the first event's roster wins for somebody in both
        expect(rosterStatusFor([{ categoryId: "cat" }, { categoryId: "cat2" }, { categoryId: "" }])).toEqual({ u1: "core", u2: "bench", u7: "pause", u8: "trial" });
        rosterStore.rosterForCategory.mockImplementation(() => null);
    });

    it("asks the injected shadowban lookup for the raid's server only (#981)", () => {
        expect(collectSetupInput(["eh-new"], { now: 5000 }).shadowbanned).toEqual([]);
        const shadowbannedOf = jest.fn(() => [2]);
        const input = collectSetupInput(["eh-new"], { now: 5000, shadowbannedOf });
        expect(shadowbannedOf).toHaveBeenCalledTimes(1);
        const [guildId, ids, opts] = shadowbannedOf.mock.calls[0];
        expect(guildId).toBe("g1");
        expect(ids.sort()).toEqual(["u1", "u2", "u3"]);
        expect(opts).toEqual({ now: 5000 });
        expect(input.shadowbanned).toEqual(["2"]);
        expect(collectSetupInput(["eh-new"], { now: 5000, shadowbannedOf: () => null }).shadowbanned).toEqual([]);
    });

    it("reads the roster of the event's own version (#739)", () => {
        rosterStore.rosterForCategory.mockImplementation((cat, version) => (version === "forever"
            ? { members: { u5: { status: "trial" } } }
            : { members: { u1: { status: "core" } } }));
        expect(rosterStatusFor([{ id: "x1", categoryId: "cat", versionId: "forever" }])).toEqual({ u5: "trial" });
        expect(rosterStatusFor([{ id: "x2", categoryId: "cat", versionId: "tbc" }])).toEqual({ u1: "core" });
        rosterStore.rosterForCategory.mockImplementation(() => null);
    });

    it("hands in the characters that carry the raid ID of a continued raid ({} without one)", () => {
        expect(collectSetupInput(["eh-new"], { now: 5000 }).raidIdHome).toEqual({});
        const raidIdHome = { "eh-new": { alpha: "Karazhan" } };
        expect(collectSetupInput(["eh-new"], { now: 5000, raidIdHome }).raidIdHome).toBe(raidIdHome);
    });

    it("hands in the bench of a continued raid ({} without one) and passes a given one through", () => {
        expect(collectSetupInput(["eh-new"], { now: 5000 }).raidIdBench).toEqual({});
        const raidIdBench = { "eh-new": { alpha: "Karazhan" } };
        expect(collectSetupInput(["eh-new"], { now: 5000, raidIdBench }).raidIdBench).toBe(raidIdBench);
    });

    it("collects event, signups, profiles, attendance, required buffs and fixed places", () => {
        const input = collectSetupInput(["eh-new", "missing"], { now: 5000 });
        expect(input.versionId).toBe("tbc");
        expect(input.events).toEqual([expect.objectContaining({ id: "eh-new", size: 10, requiredBuffs: ["kings"], fairness: true, wishes: true })]);
        expect(input.signups.map((s) => [s.userId, s.eventId])).toEqual([["u1", "eh-new"], ["u2", "eh-new"], ["u3", "eh-new"]]);
        expect(input.profiles.map((p) => p.userId)).toEqual(["u2"]);
        expect(input.attendance).toEqual({ u1: 90, u2: 40 });
        expect(attendance.attendanceFor).toHaveBeenCalledWith({ ctx: true }, "cat", "u1", ["u1"]);
        // within the version of the raid being set up (#740)
        expect(attendance.buildAttendanceContext).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ now: 5000, versionId: "tbc" }));
        expect(input.fixed).toEqual([
            { userId: "u1", eventId: "eh-new", group: 2, spec: "Warrior-Protection", role: "tank", character: "" },
            { userId: "u9", bench: true, locked: true },
        ]);
        expect(input.historySource).toBe("none");
    });

    it("takes ranges and required buffs from the event itself once it was planned (#261)", () => {
        eventStore.getEvent.mockImplementation((id) => (id === "eh-new" ? event({
            composition: { tank: 1, healer: 2, melee: 3, ranged: 2 }, compositionMax: { melee: 5, ranged: null },
            raidTemplateId: "tpl", requiredBuffs: [],
        }) : null));
        const [ev] = collectSetupInput(["eh-new"], { now: 5000 }).events;
        expect(ev.composition).toEqual({ tank: 1, healer: 2, melee: { min: 3, max: 5 }, ranged: 2 });
        // the event dropped the template's buff for this one night
        expect(ev.requiredBuffs).toEqual([]);
    });

    it("asks for the category's template on the raid's server, an event without guildId on its category's (#1076)", () => {
        collectSetupInput(["eh-new"], { now: 5000 });
        expect(settingsStore.getRaidTemplate).toHaveBeenLastCalledWith("g1", "tpl");

        const actual = jest.requireActual("../../../src/stores/jsonStore").readJsonFile;
        readJsonFile.mockImplementation((file, fallback) => (String(file).endsWith("category-names.json")
            ? { guilds: { g2: { cat: "Raids" } } } : actual(file, fallback)));
        eventStore.getEvent.mockImplementation((id) => (id === "eh-new" ? event({ guildId: "" }) : null));
        const [ev] = collectSetupInput(["eh-new"], { now: 5000 }).events;
        readJsonFile.mockImplementation(actual);
        expect(settingsStore.getRaidTemplate).toHaveBeenLastCalledWith("g2", "tpl");
        expect(ev.requiredBuffs).toEqual(["kings"]);
    });

    it("returns null for unknown events", () => {
        expect(collectSetupInput(["nope"])).toBeNull();
        expect(proposeSetup("nope")).toBeNull();
    });

    it("derives the bench history from approved setups of the category only", () => {
        eventStore.listEvents.mockReturnValue([
            event({ id: "eh-old", startTime: 500, setup: { status: "approved", groups: [{ index: 1, slots: [{ userId: "u1" }] }], bench: [{ userId: "u2" }] } }),
            event({ id: "eh-draft", startTime: 600, setup: { status: "draft", groups: [], bench: [{ userId: "u1" }] } }),
            event({ id: "eh-other", startTime: 700, categoryId: "else", setup: { status: "approved", groups: [], bench: [{ userId: "u1" }] } }),
            event({ id: "eh-later", startTime: 2000, setup: { status: "approved", groups: [], bench: [{ userId: "u1" }] } }),
        ]);
        const input = collectSetupInput("eh-new");
        expect(input.historySource).toBe("setups");
        expect(input.history).toEqual([{ eventId: "eh-old", startTime: 500, placed: ["u1"], bench: ["u2"] }]);
        expect(listStoredEvents).not.toHaveBeenCalled();
    });

    it("falls back to the stored signups while no setup was approved", () => {
        listStoredEvents.mockReturnValue([
            { id: "123", categoryId: "cat", startTime: 800, signUps: [{ userId: "u1", status: "signed" }, { userId: "u2", status: "bench" }, { userId: "u3", status: "absence" }] },
            { id: "124", categoryId: "cat", startTime: 900, signUps: [] },
            { id: "125", categoryId: "else", startTime: 900, signUps: [{ userId: "u2", status: "bench" }] },
        ]);
        const input = collectSetupInput("eh-new");
        expect(input.historySource).toBe("signups");
        expect(input.history).toEqual([{ eventId: "123", startTime: 800, placed: ["u1"], bench: ["u2"] }]);
    });

    it("proposes a setup from the collected input", () => {
        const out = proposeSetup("eh-new");
        expect(out.groups).toHaveLength(2);
        const tank = out.groups[1].slots.find((s) => s.userId === "u1");
        expect(tank).toMatchObject({ locked: true, role: "tank" });
        expect(out.checks.buffs.required).toEqual([expect.objectContaining({ key: "kings", present: false })]);
        expect(out.historySource).toBe("none");
    });

    it("reads placed and benched raiders of single and parallel setups", () => {
        expect(setupMembers({ groups: [{ slots: [{ userId: "a" }] }], bench: [{ userId: "a" }, { userId: "b" }] })).toEqual({ placed: ["a"], bench: ["b"] });
        expect(setupMembers({ events: [{ groups: [{ slots: [{ userId: "c" }] }] }], bench: [] })).toEqual({ placed: ["c"], bench: [] });
        expect(fixedFromSetup({ id: "x", setup: null })).toEqual([]);
    });
});
