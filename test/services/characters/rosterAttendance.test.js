// Attendance and role are derived from three stores — all mocked, so this tests
// the counting rules themselves (see the header of rosterAttendance.js).
const mockListRaidEvents = jest.fn(() => []);
jest.mock("../../../src/stores/events/raidEventStore", () => ({
    listRaidEvents: (...a) => mockListRaidEvents(...a),
}));

const mockListLogs = jest.fn(() => []);
jest.mock("../../../src/stores/loot/logStore", () => ({
    listLogs: (...a) => mockListLogs(...a),
}));

const mockListReports = jest.fn(() => []);
const mockGetReport = jest.fn(() => null);
jest.mock("../../../src/stores/loot/reportStore", () => ({
    listReports: (...a) => mockListReports(...a),
    getReport: (...a) => mockGetReport(...a),
}));

// The EventHelper's own events reach attendance through the real adapter.
const mockListOwnEvents = jest.fn(() => []);
const mockListSignups = jest.fn(() => []);
jest.mock("../../../src/stores/events/eventStore", () => ({
    listEvents: (...a) => mockListOwnEvents(...a),
    getEvent: jest.fn(),
    isOwnEventId: (id) => String(id).startsWith("eh-"),
}));
jest.mock("../../../src/stores/events/signupStore", () => ({ listSignups: (...a) => mockListSignups(...a) }));
jest.mock("../../../src/stores/settings/settingsStore", () => ({ getConfig: () => ({}) }));
// the orga's character assignments over every category ({ categoryId: { userId: name } })
const mockAssignments = jest.fn(() => ({}));
jest.mock("../../../src/stores/roster/raiderCharactersStore", () => ({
    ...jest.requireActual("../../../src/stores/roster/raiderCharactersStore"),
    listAllAssignments: (...a) => mockAssignments(...a),
}));

const {
    buildAttendanceContext, attendanceFor, attendanceForAccounts, categoryInfo, roleFor, roleFromSpec, RAID_WINDOW,
} = require("../../../src/services/characters/rosterAttendance");

const NOW = Date.UTC(2026, 8, 14);
const DAY = 86400000;

const event = (id, daysAgo, over = {}) => ({
    id, guildId: "g1", categoryId: "cat1", title: `Raid ${id}`, startTime: NOW - daysAgo * DAY, signUps: [], ...over,
});

let reportSeq = 0;
function withReports(reports) {
    // reports: [{ id, eventId, names, zone, healers, tanks, rpbRoles }], newest first
    reportSeq += 1;
    mockListReports.mockReturnValue(reports.map((r, i) => ({ id: r.id, zone: r.zone || "", generatedAt: reportSeq * 1000 - i })));
    mockListLogs.mockReturnValue(reports.filter((r) => r.eventId).map((r) => ({ eventId: r.eventId, reportRefId: r.id })));
    mockGetReport.mockImplementation((id) => {
        const r = reports.find((x) => x.id === id);
        if (!r) return null;
        return {
            zone: r.zone || "",
            roster: (r.names || []).map((name) => ({ name, ...(r.classes && r.classes[name] ? { className: r.classes[name] } : {}) })),
            healers: { players: (r.healers || []).map((name) => ({ name })) },
            timeline: { fights: (r.tanks || []).map((name) => ({ healers: { tank: { name } } })) },
            rpb: { roles: r.rpbRoles || {} },
        };
    });
}

describe("services/characters/rosterAttendance", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockListRaidEvents.mockReturnValue([]);
        withReports([]);
    });

    it("counts a night the character is in the log as attended, and one it is missing from as missed", () => {
        mockListRaidEvents.mockReturnValue([event("e1", 7), event("e2", 14)]);
        withReports([
            { id: "r1", eventId: "e1", names: ["Anna-Thunderstrike"] },
            { id: "r2", eventId: "e2", names: ["Bob"] },
        ]);
        const ctx = buildAttendanceContext("g1", { now: NOW, versionId: "tbc" });

        const a = attendanceFor(ctx, "cat1", "Anna");

        expect(a).toMatchObject({ attended: 1, total: 2, pct: 50 });
        expect(a.missed).toEqual([{ eventId: "e2", title: "Raid e2", startTime: NOW - 14 * DAY, status: "noSignup", detail: "notInLog", reason: "nicht im Log" }]);
        expect(a.raids.map((r) => r.attended)).toEqual([true, false]);
        expect(a.raids[0]).toMatchObject({ status: "present", detail: "inLog" });
    });

    it("falls back to the Raid-Helper signups of the assigned raider when a night has no log", () => {
        mockListRaidEvents.mockReturnValue([
            event("e1", 7, { signUps: [{ userId: "u1", status: "signed" }] }),
            event("e2", 14, { signUps: [{ userId: "u1", status: "absence" }] }),
            event("e3", 21, { signUps: [{ userId: "u2", status: "signed" }] }),
            event("e4", 28, { signUps: [{ userId: "u1", status: "bench" }] }),
            event("e5", 35, { signUps: [{ userId: "u1", status: "late" }] }),
        ]);
        const ctx = buildAttendanceContext("g1", { now: NOW, versionId: "tbc" });

        const a = attendanceFor(ctx, "cat1", "Anna", ["u1"]);

        // #677: the bench night counts as attended (it was 2 of 5 before)
        expect(a).toMatchObject({ attended: 3, total: 5, pct: 60 });
        expect(a.missed.map((m) => [m.eventId, m.status, m.reason])).toEqual([
            ["e2", "absence", "abgemeldet"], ["e3", "noSignup", "keine Anmeldung"],
        ]);
        expect(a.raids.map((r) => [r.eventId, r.status, r.detail])).toEqual([
            ["e1", "present", "signed"], ["e2", "absence", "absence"], ["e3", "noSignup", "noSignup"],
            ["e4", "bench", "benchSignup"], ["e5", "present", "late"],
        ]);
    });

    it("does not count a night without a log for a character no raider is assigned to", () => {
        mockListRaidEvents.mockReturnValue([event("e1", 7, { signUps: [{ userId: "u1", status: "signed" }] })]);
        const ctx = buildAttendanceContext("g1", { now: NOW, versionId: "tbc" });
        expect(attendanceFor(ctx, "cat1", "Anna", [])).toMatchObject({ attended: 0, total: 0, pct: null, missed: [] });
    });

    it("keeps the signed-off reason on a logged night the character missed", () => {
        mockListRaidEvents.mockReturnValue([event("e1", 7, { signUps: [{ userId: "u1", status: "absence" }] })]);
        withReports([{ id: "r1", eventId: "e1", names: ["Bob"] }]);
        const ctx = buildAttendanceContext("g1", { now: NOW, versionId: "tbc" });
        expect(attendanceFor(ctx, "cat1", "Anna", ["u1"]).missed[0].reason).toBe("abgemeldet");
    });

    it("looks at the category's last nights with evidence only, never at future or empty events", () => {
        const events = [event("future", -3, { signUps: [{ userId: "u1", status: "signed" }] }), event("empty", 1)];
        for (let i = 0; i < RAID_WINDOW + 3; i += 1) {
            events.push(event(`e${i}`, 7 * (i + 1), { signUps: [{ userId: "u1", status: "signed" }] }));
        }
        events.push(event("other", 2, { categoryId: "cat2", signUps: [{ userId: "u1", status: "absence" }] }));
        mockListRaidEvents.mockReturnValue(events);
        const ctx = buildAttendanceContext("g1", { now: NOW, versionId: "tbc" });

        const a = attendanceFor(ctx, "cat1", "Anna", ["u1"]);

        expect(a.total).toBe(RAID_WINDOW);
        expect(a.raids[0].eventId).toBe("e0");
        expect(a.raids.some((r) => r.eventId === "future" || r.eventId === "empty")).toBe(false);
        expect(mockListRaidEvents).toHaveBeenCalledWith("g1");
    });

    it("takes the role the character last played in a log over the spec", () => {
        withReports([
            { id: "new", names: ["Dorn"], healers: ["Dorn"] },
            { id: "old", names: ["Dorn", "Brok", "Rex"], tanks: ["Dorn"], rpbRoles: { Rex: "Tank" } },
        ]);
        const ctx = buildAttendanceContext("g1", { now: NOW, versionId: "tbc" });

        expect(roleFor(ctx, "Dorn", "Druid", "Feral")).toBe("healer");
        expect(roleFor(ctx, "Rex", "Warrior", "Arms")).toBe("tank");
        expect(roleFor(ctx, "Brok", "Warrior", "Protection")).toBe("dps");
        expect(roleFor(ctx, "Nobody", "Paladin", "Holy")).toBe("healer");
    });

    it("derives a role from the spec alone", () => {
        expect(roleFromSpec("Warrior", "Protection")).toBe("tank");
        expect(roleFromSpec("Shaman", "Restoration")).toBe("healer");
        expect(roleFromSpec("Mage", "Fire")).toBe("dps");
        expect(roleFromSpec("Mage", "")).toBe("");
    });

    it("describes a category by its counted nights, its raids and the newest raid's boss icon", () => {
        mockListRaidEvents.mockReturnValue([
            event("e1", 7, { title: "Hyjal + BT" }),
            event("e2", 14, { title: "egal" }),
        ]);
        withReports([{ id: "r2", eventId: "e2", names: ["Anna"], zone: "Serpentshrine Cavern" }]);
        const ctx = buildAttendanceContext("g1", { now: NOW, versionId: "tbc" });
        mockListRaidEvents.mockReturnValue([]);

        // e1 has neither signups nor a log, so it is not a counted night
        expect(categoryInfo(ctx, "cat1")).toEqual({ raids: 1, contents: ["SSC"], icon: "achievement_boss_ladyvashj" });
        expect(categoryInfo(ctx, "nothing")).toEqual({ raids: 0, contents: [], icon: "" });
    });

    it("counts the EventHelper's own raids with their own signups like Raid-Helper's", () => {
        const secondsAgo = (days) => Math.floor(Date.now() / 1000) - days * 86400;
        const own = (id, days) => ({
            id, source: "eventhelper", guildId: "g1", categoryId: "cat1", categoryName: "Raids", channelId: "c",
            channelName: "c", title: `EH ${id}`, startTime: secondsAgo(days), versionId: "tbc", instanceIds: [], size: 25,
        });
        mockListOwnEvents.mockReturnValue([own("eh-1", 2), own("eh-2", 9)]);
        mockListSignups.mockImplementation((eventId) => (eventId === "eh-1"
            ? [{ userId: "u1", spec: "Mage-Fire", role: "ranged", status: "signed" }]
            : [{ userId: "u1", status: "absence" }]));
        try {
            const ctx = buildAttendanceContext("g1", { versionId: "tbc" });
            const result = attendanceFor(ctx, "cat1", "Anna", ["u1"]);
            expect(result).toMatchObject({ attended: 1, total: 2, pct: 50 });
            expect(result.missed).toEqual([expect.objectContaining({ eventId: "eh-2", reason: "abgemeldet" })]);
        } finally {
            mockListOwnEvents.mockReturnValue([]);
            mockListSignups.mockReturnValue([]);
        }
    });
});

describe("services/characters/rosterAttendance — attendanceForAccounts (per Discord account)", () => {
    const acc = (userId, chars) => ({ userId, chars });
    const ch = (name, className, manual = false) => ({ name, className, manual });

    beforeEach(() => {
        jest.clearAllMocks();
        mockListRaidEvents.mockReturnValue([event("e1", 7), event("e2", 14)]);
    });

    it("counts a night when any character of the account stands in the log — a twink night is not an absence", () => {
        withReports([
            { id: "r1", eventId: "e1", names: ["Mainchar"] },
            { id: "r2", eventId: "e2", names: ["Twink"] },
        ]);
        const ctx = buildAttendanceContext("g1", { now: NOW, versionId: "tbc" });
        const out = attendanceForAccounts(ctx, "cat1", [acc("u1", [ch("Mainchar", "Druid", true), ch("Twink", "Mage", true)])]);
        expect(out.get("u1")).toMatchObject({ attended: 2, total: 2, pct: 100, link: "manual", inferred: 0, missed: [] });
        expect(out.get("u1")).not.toHaveProperty("raids");
    });

    it("hands out every counted night with `nights: true` (the Kaderplaner)", () => {
        withReports([{ id: "r1", eventId: "e1", names: ["Mainchar"] }, { id: "r2", eventId: "e2", names: ["Else"] }]);
        const ctx = buildAttendanceContext("g1", { now: NOW, versionId: "tbc" });
        const out = attendanceForAccounts(ctx, "cat1", [acc("u1", [ch("Mainchar", "Druid", true)])], { nights: true });
        expect(out.get("u1").raids.map((r) => [r.eventId, r.attended, r.reason])).toEqual([
            ["e1", true, "im Log"],
            ["e2", false, "nicht im Log"],
        ]);
    });

    it("counts only the nights `comparable` accepts and takes the last eleven of those — one category, two kinds of raid", () => {
        // 30 nights, alternating a Karazhan night and an SSC night; u1 only ever joins SSC
        const nights = Array.from({ length: 30 }, (_, i) => event(`e${i + 1}`, (i + 1) * 3, { title: i % 2 ? "SSC" : "Karazhan" }));
        mockListRaidEvents.mockReturnValue(nights);
        withReports(nights.map((n, i) => ({ id: `r${i}`, eventId: n.id, names: [n.title === "SSC" ? "Anna" : "Bob"] })));
        const ctx = buildAttendanceContext("g1", { now: NOW, versionId: "tbc" });
        const accounts = [acc("u1", [ch("Anna", "Priest", true)])];

        // the whole category: about half of the last eleven are nights she never joins
        expect(attendanceForAccounts(ctx, "cat1", accounts).get("u1").pct).toBeLessThan(100);

        const same = attendanceForAccounts(ctx, "cat1", accounts, { comparable: (raid) => raid.title === "SSC" }).get("u1");
        expect(same).toMatchObject({ attended: RAID_WINDOW, total: RAID_WINDOW, pct: 100 });
    });

    it("counts over the category's own window instead of the last eleven", () => {
        const nights = Array.from({ length: 20 }, (_, i) => event(`e${i + 1}`, (i + 1) * 3));
        mockListRaidEvents.mockReturnValue(nights);
        withReports(nights.map((n, i) => ({ id: `r${i}`, eventId: n.id, names: [i < 4 ? "Anna" : "Bob"] })));
        const ctx = buildAttendanceContext("g1", { now: NOW, versionId: "tbc" });
        const accounts = [acc("u1", [ch("Anna", "Priest", true)])];
        expect(attendanceForAccounts(ctx, "cat1", accounts, { window: 4 }).get("u1")).toMatchObject({ attended: 4, total: 4, pct: 100 });
        expect(attendanceForAccounts(ctx, "cat1", accounts, { window: 16 }).get("u1")).toMatchObject({ attended: 4, total: 16 });
        expect(attendanceForAccounts(ctx, "cat1", accounts, { window: 16, comparable: () => true }).get("u1").total).toBe(16);
    });

    it("badges the link \"auto\" while only signup characters stand behind it", () => {
        withReports([{ id: "r1", eventId: "e1", names: ["Mainchar"] }, { id: "r2", eventId: "e2", names: ["Mainchar"] }]);
        const ctx = buildAttendanceContext("g1", { now: NOW, versionId: "tbc" });
        const out = attendanceForAccounts(ctx, "cat1", [acc("u1", [ch("Mainchar", "Druid", false)])]);
        expect(out.get("u1")).toMatchObject({ pct: 100, link: "auto" });
    });

    it("explains a missed night by class when an unclaimed log player of that class was there — and says so (auto)", () => {
        withReports([
            { id: "r1", eventId: "e1", names: ["Mainchar", "Stranger"], classes: { Mainchar: "Druid", Stranger: "Mage" } },
            { id: "r2", eventId: "e2", names: ["Mainchar"], classes: { Mainchar: "Druid" } },
        ]);
        const ctx = buildAttendanceContext("g1", { now: NOW, versionId: "tbc" });
        const out = attendanceForAccounts(ctx, "cat1", [
            acc("u1", [ch("Mainchar", "Druid", true)]),
            acc("u2", [ch("Elsewhere", "Mage", true)]),
        ]);
        // u2 was not seen by name, but an unclaimed mage stood in the first night's log; the second night has none
        expect(out.get("u2")).toMatchObject({ attended: 1, total: 2, pct: 50, inferred: 1, link: "auto" });
        expect(out.get("u2").missed).toEqual([{ eventId: "e2", title: "Raid e2", startTime: NOW - 14 * DAY, status: "noSignup", detail: "notInLog", reason: "nicht im Log" }]);
        expect(out.get("u1")).toMatchObject({ pct: 100, inferred: 0, link: "manual" });
    });

    it("does not guess when more accounts of a class are missing than unclaimed players of it", () => {
        withReports([{ id: "r1", eventId: "e1", names: ["Stranger"], classes: { Stranger: "Mage" } }, { id: "r2", eventId: "e2", names: ["Stranger"], classes: { Stranger: "Mage" } }]);
        const ctx = buildAttendanceContext("g1", { now: NOW, versionId: "tbc" });
        const out = attendanceForAccounts(ctx, "cat1", [acc("a", [ch("A", "Mage", true)]), acc("b", [ch("B", "Mage", true)])]);
        expect(out.get("a")).toMatchObject({ attended: 0, inferred: 0 });
        expect(out.get("b")).toMatchObject({ attended: 0, inferred: 0 });
    });

    it("never guesses over a signed-off night (the reason stays)", () => {
        mockListRaidEvents.mockReturnValue([event("e1", 7, { signUps: [{ userId: "u1", status: "absence" }] })]);
        withReports([{ id: "r1", eventId: "e1", names: ["Stranger"], classes: { Stranger: "Mage" } }]);
        const ctx = buildAttendanceContext("g1", { now: NOW, versionId: "tbc" });
        const out = attendanceForAccounts(ctx, "cat1", [acc("u1", [ch("Mage1", "Mage", true)])]);
        expect(out.get("u1")).toMatchObject({ attended: 0, total: 1 });
        expect(out.get("u1").missed[0].reason).toBe("abgemeldet");
    });

    it("gives null instead of a percentage while no raid is countable, and skips accounts without characters", () => {
        mockListRaidEvents.mockReturnValue([]);
        const ctx = buildAttendanceContext("g1", { now: NOW, versionId: "tbc" });
        const out = attendanceForAccounts(ctx, "cat1", [acc("u1", [ch("Anna", "Priest", true)]), acc("u2", [])]);
        expect(out.get("u1")).toMatchObject({ total: 0, pct: null });
        expect(out.has("u2")).toBe(false);
    });
});

describe("services/characters/rosterAttendance — Status je Abend und Overrides (#677)", () => {
    const { tempStoreFile, removeTempStores } = require("../../helpers/tempStore");
    const availabilityStore = require("../../../src/stores/events/availabilityStore");
    const overridesStore = require("../../../src/stores/events/attendanceOverridesStore");
    const { nightStatus } = require("../../../src/services/characters/rosterAttendance");
    const { DateTime } = require("luxon");
    const S = Math.floor(NOW / 1000);
    // events in unix seconds, as the stores keep them
    const ev = (id, daysAgo, over = {}) => ({ id, guildId: "g1", categoryId: "cat1", title: `Raid ${id}`, startTime: S - daysAgo * 86400, signUps: [], ...over });
    const day = (daysAgo) => DateTime.fromSeconds(S - daysAgo * 86400, { zone: "Europe/Berlin" }).toFormat("yyyy-MM-dd");
    const own = (id, daysAgo, setup) => ({
        id, source: "eventhelper", guildId: "g1", categoryId: "cat1", categoryName: "Raids", channelId: "c", channelName: "c",
        title: `EH ${id}`, startTime: S - daysAgo * 86400, versionId: "tbc", instanceIds: [], size: 25, setup,
    });

    beforeAll(() => {
        availabilityStore.useFile(tempStoreFile("availability.json"));
        overridesStore.useFile(tempStoreFile("attendance-overrides.json"));
    });
    afterAll(() => {
        availabilityStore.useFile(null);
        overridesStore.useFile(null);
        removeTempStores();
    });
    beforeEach(() => {
        jest.clearAllMocks();
        withReports([]);
        mockListRaidEvents.mockReturnValue([]);
        mockListOwnEvents.mockReturnValue([]);
        mockListSignups.mockReturnValue([]);
        for (const e of availabilityStore.listEntries()) availabilityStore.removeEntry(e.id);
        for (const [eventId, users] of Object.entries(overridesStore.listOverrides())) {
            for (const userId of Object.keys(users)) overridesStore.clearOverride(eventId, userId);
        }
    });

    it("gives every night one of the statuses: Dabei, Bench, Urlaub, Abgemeldet, Nicht angemeldet, Nicht erschienen, Vielleicht", () => {
        mockListRaidEvents.mockReturnValue([
            ev("present", 7),
            ev("benchSignup", 14, { signUps: [{ userId: "u1", status: "bench" }] }),
            ev("vacation", 21, { signUps: [{ userId: "u1", status: "absence" }] }),
            ev("absence", 28, { signUps: [{ userId: "u1", status: "absence" }] }),
            ev("noSignup", 35),
            ev("noShow", 42, { signUps: [{ userId: "u1", status: "signed" }] }),
            ev("tentative", 49, { signUps: [{ userId: "u1", status: "tentative" }] }),
        ]);
        withReports([
            { id: "r1", eventId: "present", names: ["Anna"] },
            { id: "r2", eventId: "benchSignup", names: ["Bob"] },
            { id: "r5", eventId: "noSignup", names: ["Bob"] },
            { id: "r6", eventId: "noShow", names: ["Bob"] },
        ]);
        availabilityStore.addEntry({ userId: "u1", kind: "absence", from: day(22), to: day(20), categoryId: "" });

        const a = attendanceFor(buildAttendanceContext("g1", { now: NOW, versionId: "tbc" }), "cat1", "Anna", ["u1"]);

        expect(a.raids.map((r) => [r.eventId, r.status, r.attended])).toEqual([
            ["present", "present", true],
            ["benchSignup", "bench", true],
            ["vacation", "vacation", false],
            ["absence", "absence", false],
            ["noSignup", "noSignup", false],
            // signed up, the night has a log, not in it: counted as bench for now (Oct 2026)
            ["noShow", "bench", true],
            // tentative and not set up: shown, but neutral - neither attended nor missed
            ["tentative", "tentative", false],
        ]);
        expect(a).toMatchObject({ attended: 3, total: 6, pct: 50 });
        expect(a.missed.map((m) => m.eventId)).not.toContain("tentative");
        expect(a.raids.find((r) => r.eventId === "vacation").reason).toBe("Urlaub");
        expect(a.raids.find((r) => r.eventId === "noShow")).toMatchObject({ detail: "benchNotInLog", reason: "angemeldet, nicht im Log (Ersatzbank)" });
    });

    it("counts a signup (also late) missing from the night's log as bench, a tentative one not set up as neutral", () => {
        mockListRaidEvents.mockReturnValue([
            ev("signed", 7, { signUps: [{ userId: "u1", status: "signed" }] }),
            ev("late", 14, { signUps: [{ userId: "u1", status: "late" }] }),
            ev("tentative", 21, { signUps: [{ userId: "u1", status: "tentative" }] }),
            ev("none", 28),
        ]);
        withReports([
            { id: "r1", eventId: "signed", names: ["Bob"] },
            { id: "r2", eventId: "late", names: ["Bob"] },
            { id: "r3", eventId: "tentative", names: ["Bob"] },
            { id: "r4", eventId: "none", names: ["Bob"] },
        ]);

        const a = attendanceFor(buildAttendanceContext("g1", { now: NOW, versionId: "tbc" }), "cat1", "Anna", ["u1"]);

        expect(a.raids.map((r) => [r.eventId, r.status, r.detail, r.attended])).toEqual([
            ["signed", "bench", "benchNotInLog", true],
            ["late", "bench", "benchNotInLog", true],
            ["tentative", "tentative", "tentativeNotPlaced", false],
            ["none", "noSignup", "notInLog", false],
        ]);
        expect(a.raids.find((n) => n.eventId === "tentative").reason).toBe("vorläufig, nicht aufgestellt (zählt nicht)");
        expect(a).toMatchObject({ attended: 2, total: 3 });
        // the orga still has to decide those two: the open mark, on them only
        expect(a.raids.map((r) => r.pending || "")).toEqual(["notInLog", "notInLog", "", ""]);
    });

    it("expects a tentative only when the setup placed them: missing from the log is then not shown", () => {
        const placed = { groups: [{ index: 1, slots: [{ userId: "u1" }] }], bench: [], pool: [], approved: { groups: [{ index: 1, slots: [{ userId: "u1" }] }], bench: [] } };
        const other = { groups: [{ index: 1, slots: [{ userId: "u9" }] }], bench: [], pool: [], approved: { groups: [{ index: 1, slots: [{ userId: "u9" }] }], bench: [] } };
        mockListOwnEvents.mockReturnValue([own("eh-placed", 7, placed), own("eh-left-out", 14, other), own("eh-no-log", 21, placed)]);
        mockListSignups.mockReturnValue([{ userId: "u1", status: "tentative" }]);
        withReports([
            { id: "r1", eventId: "eh-placed", names: ["Bob"] },
            { id: "r2", eventId: "eh-left-out", names: ["Bob"] },
        ]);

        const a = attendanceFor(buildAttendanceContext("g1", { now: NOW, versionId: "tbc" }), "cat1", "Anna", ["u1"]);

        expect(a.raids.map((r) => [r.eventId, r.status, r.detail])).toEqual([
            ["eh-placed", "noShow", "tentativePlaced"],
            ["eh-left-out", "tentative", "tentativeNotPlaced"],
            ["eh-no-log", "present", "tentativePlaced"],
        ]);
        expect(a).toMatchObject({ attended: 1, total: 2 });
    });

    it("finds an account in the log by a character assigned to it in another category, or by the one its signup named", () => {
        mockListRaidEvents.mockReturnValue([
            ev("rogue", 7, { categoryId: "pug", signUps: [{ userId: "u1", status: "signed" }] }),
            ev("named", 14, { categoryId: "pug", signUps: [{ userId: "u1", status: "signed", character: "Zweitchar" }] }),
            ev("missing", 21, { categoryId: "pug", signUps: [{ userId: "u1", status: "signed" }] }),
        ]);
        withReports([
            { id: "r1", eventId: "rogue", names: ["Schleich"] },
            { id: "r2", eventId: "named", names: ["Zweitchar"] },
            { id: "r3", eventId: "missing", names: ["Bob"] },
        ]);
        // the rogue is assigned to u1 under another category only
        mockAssignments.mockReturnValue({ montag: { u1: "Schleich" }, pug: {} });

        const out = attendanceForAccounts(buildAttendanceContext("g1", { now: NOW, versionId: "tbc" }), "pug", [{ userId: "u1", chars: [{ name: "Heilbert", className: "Priest", manual: true }] }], { nights: true });

        expect(out.get("u1").raids.map((r) => [r.eventId, r.status, r.detail])).toEqual([
            ["rogue", "present", "inLog"],
            ["named", "present", "inLog"],
            ["missing", "bench", "benchNotInLog"],
        ]);
        expect(out.get("u1")).toMatchObject({ attended: 3, total: 3, link: "manual" });
        mockAssignments.mockReturnValue({});
    });

    it("counts an account with no character of its own but one assigned elsewhere", () => {
        mockListRaidEvents.mockReturnValue([ev("e1", 7, { categoryId: "pug", signUps: [{ userId: "u1", status: "signed" }] })]);
        withReports([{ id: "r1", eventId: "e1", names: ["Schleich"] }]);
        mockAssignments.mockReturnValue({ montag: { u1: "Schleich" } });
        const out = attendanceForAccounts(buildAttendanceContext("g1", { now: NOW, versionId: "tbc" }), "pug", [{ userId: "u1", chars: [] }]);
        expect(out.get("u1")).toMatchObject({ attended: 1, total: 1 });
        mockAssignments.mockReturnValue({});
    });

    it("takes an absence limited to a leader or a series as Urlaub only for those raids", () => {
        mockListOwnEvents.mockReturnValue([
            { ...own("eh-1", 7), leaderId: "lead1" }, { ...own("eh-2", 14), leaderId: "lead2" }, { ...own("eh-3", 21), leaderId: "lead2", seriesId: "s1" },
        ]);
        mockListSignups.mockReturnValue([{ userId: "u1", status: "absence" }]);
        availabilityStore.addEntry({ userId: "u1", kind: "absence", from: day(30), to: day(1), filter: { leaderIds: ["lead1"], seriesIds: ["s1"] } });
        const a = attendanceFor(buildAttendanceContext("g1", { now: NOW, versionId: "tbc" }), "cat1", "Anna", ["u1"]);
        expect(a.raids.map((r) => [r.eventId, r.status])).toEqual([["eh-1", "vacation"], ["eh-2", "absence"], ["eh-3", "vacation"]]);
    });

    it("tells Urlaub from Abgemeldet only by an absence entry of the raider that covers the raid's category and day", () => {
        mockListRaidEvents.mockReturnValue([
            ev("a", 7, { signUps: [{ userId: "u1", status: "absence" }] }),
            ev("b", 14, { categoryId: "cat1", signUps: [{ userId: "u1", status: "absence" }] }),
        ]);
        availabilityStore.addEntry({ userId: "u2", kind: "absence", from: day(8), to: day(6), categoryId: "" });
        availabilityStore.addEntry({ userId: "u1", kind: "absence", from: day(15), to: day(13), categoryId: "otherCat" });
        const a = attendanceFor(buildAttendanceContext("g1", { now: NOW, versionId: "tbc" }), "cat1", "Anna", ["u1"]);
        expect(a.raids.map((r) => r.status)).toEqual(["absence", "absence"]);

        const skipped = availabilityStore.addEntry({ userId: "u1", kind: "absence", from: day(8), to: day(6), categoryId: "cat1", skip: ["a"] });
        expect(attendanceFor(buildAttendanceContext("g1", { now: NOW, versionId: "tbc" }), "cat1", "Anna", ["u1"]).raids[0].status).toBe("absence");
        availabilityStore.removeEntry(skipped.entry.id);
        availabilityStore.addEntry({ userId: "u1", kind: "absence", from: day(8), to: day(6), categoryId: "cat1" });
        expect(attendanceFor(buildAttendanceContext("g1", { now: NOW, versionId: "tbc" }), "cat1", "Anna", ["u1"]).raids[0].status).toBe("vacation");
    });

    it("counts Urlaub only for an entry of the raid's server (scope per server)", () => {
        mockListRaidEvents.mockReturnValue([ev("a", 7, { signUps: [{ userId: "u1", status: "absence" }] })]);
        const other = availabilityStore.addEntry({ userId: "u1", kind: "absence", from: day(8), to: day(6), scope: [{ guildId: "g2", categoryIds: [] }] });
        expect(attendanceFor(buildAttendanceContext("g1", { now: NOW, versionId: "tbc" }), "cat1", "Anna", ["u1"]).raids[0].status).toBe("absence");
        availabilityStore.removeEntry(other.entry.id);
        availabilityStore.addEntry({ userId: "u1", kind: "absence", from: day(8), to: day(6), scope: [{ guildId: "g1", categoryIds: ["cat1"] }] });
        expect(attendanceFor(buildAttendanceContext("g1", { now: NOW, versionId: "tbc" }), "cat1", "Anna", ["u1"]).raids[0].status).toBe("vacation");
    });

    it("counts the setup's explicit bench as Bench — the approved lineup first, the pool never", () => {
        mockListOwnEvents.mockReturnValue([
            own("eh-draft", 7, { groups: [], bench: [{ userId: "u1" }], pool: [{ userId: "u2" }] }),
            own("eh-approved", 14, { groups: [{ index: 1, slots: [{ userId: "u1" }] }], bench: [], pool: [], approved: { groups: [], bench: [{ userId: "u1" }] } }),
            own("eh-placed", 21, { groups: [{ index: 1, slots: [{ userId: "u1" }] }], bench: [{ userId: "u1" }], pool: [] }),
        ]);
        mockListSignups.mockReturnValue([{ userId: "u1", status: "absence" }, { userId: "u2", status: "absence" }]);
        const ctx = buildAttendanceContext("g1", { now: NOW, versionId: "tbc" });

        expect(attendanceFor(ctx, "cat1", "Anna", ["u1"]).raids.map((r) => [r.eventId, r.status, r.detail])).toEqual([
            ["eh-draft", "bench", "benchSetup"],
            ["eh-approved", "bench", "benchSetup"],
            ["eh-placed", "absence", "absence"],
        ]);
        // the pool ("Angemeldet") is no bench
        expect(attendanceFor(ctx, "cat1", "Zed", ["u2"]).raids[0].status).toBe("absence");
    });

    it("counts a bench night as present for the quota of an account", () => {
        mockListRaidEvents.mockReturnValue([
            ev("e1", 7, { signUps: [{ userId: "u1", status: "bench" }] }),
            ev("e2", 14),
        ]);
        withReports([{ id: "r1", eventId: "e1", names: ["Bob"] }, { id: "r2", eventId: "e2", names: ["Anna"] }]);
        const out = attendanceForAccounts(buildAttendanceContext("g1", { now: NOW, versionId: "tbc" }), "cat1", [{ userId: "u1", chars: [{ name: "Anna", className: "Mage", manual: true }] }], { nights: true });
        expect(out.get("u1")).toMatchObject({ attended: 2, total: 2, pct: 100, missed: [] });
        expect(out.get("u1").raids.map((r) => r.status)).toEqual(["bench", "present"]);
    });

    it("lets the orga's override win over the automatic verdict, and 'Automatisch' brings the automatic one back", () => {
        mockListRaidEvents.mockReturnValue([ev("e1", 7, { signUps: [{ userId: "u1", status: "absence" }] })]);
        withReports([{ id: "r1", eventId: "e1", names: ["Bob"] }]);
        overridesStore.setOverride("e1", "u1", { status: "bench", reason: "hat gewartet", by: "m1", byName: "Marc" }, { now: 5 });

        const ctx = buildAttendanceContext("g1", { now: NOW, versionId: "tbc" });
        const one = attendanceFor(ctx, "cat1", "Anna", ["u1"]);
        expect(one).toMatchObject({ attended: 1, total: 1 });
        expect(one.raids[0]).toMatchObject({
            status: "bench", detail: "override", attended: true,
            override: { status: "bench", reason: "hat gewartet", by: "m1", byName: "Marc", at: 5 },
        });
        const acc = attendanceForAccounts(ctx, "cat1", [{ userId: "u1", chars: [{ name: "Anna", className: "Mage" }] }]).get("u1");
        expect(acc).toMatchObject({ attended: 1, total: 1, pct: 100 });

        // an override may also say "missed" where the log says present
        overridesStore.setOverride("e1", "u2", { status: "noShow" });
        expect(attendanceFor(buildAttendanceContext("g1", { now: NOW, versionId: "tbc" }), "cat1", "Bob", ["u2"]).raids[0]).toMatchObject({ status: "noShow", attended: false });

        overridesStore.clearOverride("e1", "u1");
        const back = attendanceFor(buildAttendanceContext("g1", { now: NOW, versionId: "tbc" }), "cat1", "Anna", ["u1"]);
        expect(back.raids[0]).toMatchObject({ status: "absence", detail: "absence", attended: false });
        expect(back.raids[0]).not.toHaveProperty("override");
    });

    it("asks the orga about a signup missing from the log until it decides (pending notInLog)", () => {
        mockListRaidEvents.mockReturnValue([ev("e1", 7, { signUps: [{ userId: "u1", status: "signed" }] })]);
        withReports([{ id: "r1", eventId: "e1", names: ["Bob"] }]);
        const open = () => attendanceForAccounts(buildAttendanceContext("g1", { now: NOW, versionId: "tbc" }), "cat1",
            [{ userId: "u1", chars: [{ name: "Anna", className: "Mage" }] }], { nights: true }).get("u1");
        // counts as bench meanwhile
        expect(open()).toMatchObject({ attended: 1, total: 1 });
        expect(open().raids[0]).toMatchObject({ status: "bench", detail: "benchNotInLog", pending: "notInLog" });

        overridesStore.setOverride("e1", "u1", { status: "noShow", reason: "kam nicht" });
        const decided = open();
        expect(decided).toMatchObject({ attended: 0, total: 1 });
        expect(decided.raids[0]).toMatchObject({ status: "noShow", override: { status: "noShow", reason: "kam nicht" } });
        expect(decided.raids[0]).not.toHaveProperty("pending");
    });

    it("counts an account with several characters as present without asking when one of them stands in the log", () => {
        mockListRaidEvents.mockReturnValue([ev("e1", 7, { signUps: [{ userId: "u1", status: "signed", character: "Anna" }] })]);
        withReports([{ id: "r1", eventId: "e1", names: ["Bob", "Twink"] }]);
        const out = attendanceForAccounts(buildAttendanceContext("g1", { now: NOW, versionId: "tbc" }), "cat1",
            [{ userId: "u1", chars: [{ name: "Anna", className: "Mage" }, { name: "Twink", className: "Priest" }] }], { nights: true }).get("u1");
        expect(out).toMatchObject({ attended: 1, total: 1 });
        expect(out.raids[0]).toMatchObject({ status: "present", detail: "inLog", attended: true });
        expect(out.raids[0]).not.toHaveProperty("pending");
    });

    it("never explains an overridden night by a class match", () => {
        mockListRaidEvents.mockReturnValue([ev("e1", 7)]);
        withReports([{ id: "r1", eventId: "e1", names: ["Stranger"], classes: { Stranger: "Mage" } }]);
        overridesStore.setOverride("e1", "u1", { status: "noSignup" });
        const out = attendanceForAccounts(buildAttendanceContext("g1", { now: NOW, versionId: "tbc" }), "cat1", [{ userId: "u1", chars: [{ name: "Mage1", className: "Mage" }] }]);
        expect(out.get("u1")).toMatchObject({ attended: 0, inferred: 0 });
    });

    it("decides a single night without the stores (nightStatus)", () => {
        const raid = { id: "x", logs: [], signUps: [{ userId: "u1", status: "late" }], bench: new Set(), vacation: new Set(), overrides: {} };
        expect(nightStatus(raid, "anna", ["u1"])).toMatchObject({ status: "present", detail: "late", attended: true });
        expect(nightStatus(raid, "anna", [])).toBeNull();
        expect(nightStatus({ ...raid, signUps: [] }, "anna", ["u1"])).toMatchObject({ status: "noSignup", attended: false });
        expect(nightStatus({ ...raid, signUps: [{ userId: "u1", status: "weird" }] }, "anna", ["u1"])).toMatchObject({ status: "absence" });
        // old raid objects without the #677 fields still work
        expect(nightStatus({ id: "y", logs: [], signUps: [{ userId: "u1", status: "signed" }] }, "anna", ["u1"])).toMatchObject({ status: "present" });
    });
});

describe("services/characters/rosterAttendance je Spielversion (#543, #740)", () => {
    const configStore = require("../../../src/stores/settings/configStore");
    let getConfigSpy;

    beforeEach(() => {
        jest.clearAllMocks();
        withReports([]);
        getConfigSpy = jest.spyOn(configStore, "getConfig").mockReturnValue({});
    });

    afterEach(() => {
        getConfigSpy.mockRestore();
    });

    it("zaehlt nur die Raids der genannten Version", () => {
        mockListRaidEvents.mockReturnValue([
            event("e1", 7, { signUps: [{ userId: "u1", status: "signed" }] }),
            event("e2", 14, { versionId: "forever", signUps: [{ userId: "u1", status: "absence" }] }),
        ]);
        const tbc = attendanceFor(buildAttendanceContext("g1", { now: NOW, versionId: "tbc" }), "cat1", "Anna", ["u1"]);
        expect(tbc).toMatchObject({ attended: 1, total: 1, pct: 100 });
        const forever = attendanceFor(buildAttendanceContext("g1", { now: NOW, versionId: "forever" }), "cat1", "Anna", ["u1"]);
        expect(forever).toMatchObject({ attended: 0, total: 1, pct: 0 });
    });

    it("verlangt eine Version: ohne (oder mit einer unbekannten) wirft der Aufruf ausserhalb der Produktion", () => {
        expect(() => buildAttendanceContext("g1", { now: NOW })).toThrow(/versionId/);
        expect(() => buildAttendanceContext("g1")).toThrow(/versionId/);
        expect(() => buildAttendanceContext("g1", { now: NOW, versionId: "gibts-nicht" })).toThrow(/versionId/);
    });

    it("zaehlt in der Produktion ohne Version die Hauptversion und schreibt eine Warnung", () => {
        const before = process.env.NODE_ENV;
        const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
        process.env.NODE_ENV = "production";
        try {
            getConfigSpy.mockReturnValue({ mainVersion: "forever" });
            mockListRaidEvents.mockReturnValue([
                event("e1", 7, { versionId: "tbc", signUps: [{ userId: "u1", status: "signed" }] }),
                event("e2", 14, { versionId: "forever", signUps: [{ userId: "u1", status: "signed" }] }),
            ]);
            const ctx = buildAttendanceContext("g1", { now: NOW });
            expect(ctx.versionId).toBe("forever");
            expect(attendanceFor(ctx, "cat1", "Anna", ["u1"]).raids.map((r) => r.eventId)).toEqual(["e2"]);
            expect(warn).toHaveBeenCalledWith(expect.stringContaining("attendance"), expect.stringContaining("versionId"));
        } finally {
            process.env.NODE_ENV = before;
            warn.mockRestore();
        }
    });

    it("eine Kategorie mit 11 TBC-Raids wird auf Forever umgestellt, danach 2 Forever-Raids: Forever zaehlt 2, TBC die 11", () => {
        // the 11 TBC nights, stored with their version, then two Forever nights after the switch
        const tbcNights = Array.from({ length: 11 }, (_, i) => event(`t${i + 1}`, 21 + i * 7, { versionId: "tbc", signUps: [{ userId: "u1", status: "signed" }] }));
        const foreverNights = [
            event("f1", 7, { versionId: "forever", signUps: [{ userId: "u1", status: "signed" }] }),
            event("f2", 14, { versionId: "forever", signUps: [{ userId: "u1", status: "absence" }] }),
        ];
        mockListRaidEvents.mockReturnValue([...foreverNights, ...tbcNights]);
        getConfigSpy.mockReturnValue({ categoryVersion: { cat1: "forever" } });

        const forever = attendanceFor(buildAttendanceContext("g1", { now: NOW, versionId: "forever" }), "cat1", "Anna", ["u1"]);
        expect(forever).toMatchObject({ attended: 1, total: 2, pct: 50 });
        expect(forever.raids.map((r) => r.eventId)).toEqual(["f1", "f2"]);

        const tbc = attendanceFor(buildAttendanceContext("g1", { now: NOW, versionId: "tbc" }), "cat1", "Anna", ["u1"]);
        // the window is the last eleven *TBC* nights - the two Forever nights push none of them out
        expect(tbc).toMatchObject({ attended: 11, total: 11, pct: 100 });
        expect(tbc.raids.map((r) => r.eventId)).toEqual(tbcNights.map((e) => e.id));
    });

    it("startet die Forever-Quote nach dem Umstellen leer: null statt 0 %", () => {
        mockListRaidEvents.mockReturnValue([event("t1", 7, { versionId: "tbc", signUps: [{ userId: "u1", status: "signed" }] })]);
        getConfigSpy.mockReturnValue({ categoryVersion: { cat1: "forever" } });
        const ctx = buildAttendanceContext("g1", { now: NOW, versionId: "forever" });
        expect(attendanceFor(ctx, "cat1", "Anna", ["u1"])).toMatchObject({ attended: 0, total: 0, pct: null, raids: [] });
        const accounts = attendanceForAccounts(ctx, "cat1", [{ userId: "u1", chars: [{ name: "Anna", className: "Mage", manual: true }] }]);
        expect(accounts.get("u1")).toMatchObject({ attended: 0, total: 0, pct: null });
        // who signed up there in any version: "Meine Anwesenheit" still shows the category
        expect(ctx.signedAnyVersion.get("cat1").has("u1")).toBe(true);
    });

    it("benennt einen alten TBC-Abend mit TBC-Inhalten, auch wenn die Kategorie heute Forever spielt", () => {
        mockListRaidEvents.mockReturnValue([event("t1", 7, { versionId: "tbc", title: "egal" })]);
        withReports([{ id: "r1", eventId: "t1", names: ["Anna"], zone: "Serpentshrine Cavern" }]);
        getConfigSpy.mockReturnValue({ categoryVersion: { cat1: "forever" } });
        const ctx = buildAttendanceContext("g1", { now: NOW, versionId: "tbc" });
        expect(ctx.raidsByCategory.get("cat1")[0].versionId).toBe("tbc");
        expect(categoryInfo(ctx, "cat1")).toEqual({ raids: 1, contents: ["SSC"], icon: "achievement_boss_ladyvashj" });
    });
});

describe("services/characters/rosterAttendance - only past nights count", () => {
    // stored start times are seconds; callers hand in `now` as milliseconds or seconds
    const SEC = Math.floor(NOW / 1000);
    const snap = (id, offsetDays) => ({
        id, guildId: "g1", categoryId: "cat1", title: `Raid ${id}`, startTime: SEC + offsetDays * 86400,
        signUps: [{ userId: "u1", status: "signed", name: "Anna" }],
    });
    beforeEach(() => {
        jest.clearAllMocks();
        withReports([]);
        mockListOwnEvents.mockReturnValue([]);
        mockListRaidEvents.mockReturnValue([snap("past", -7), snap("coming", 3)]);
    });

    it.each([["milliseconds", NOW], ["seconds", SEC]])("leaves out a coming Raid-Helper raid with signups (now in %s)", (_unit, now) => {
        const ctx = buildAttendanceContext("g1", { now, versionId: "tbc" });
        expect(ctx.raidsByCategory.get("cat1").map((r) => r.id)).toEqual(["past"]);
    });
});
