// "Meine Raids" (services/signups/myRaids.js): which raids of which server a member sees with which state — the
// answer, the place in the APPROVED setup per character, raid groups as one entry, raids without an answer only
// where the member may sign up, Raid-Helper raids from the snapshot with the answer only.
const mockEvents = new Map();
const mockSignups = new Map();

jest.mock("../../../src/services/discord/discord", () => ({ memberRoleIds: jest.fn(), getGuild: jest.fn(() => null) }));
jest.mock("../../../src/services/discord/roles/guildRoles", () => ({ ...jest.requireActual("../../../src/services/discord/roles/guildRoles"), serverIds: jest.fn(() => []) }));
jest.mock("../../../src/services/signups/partnerJoinHint", () => ({ serverNameOf: jest.fn((gid) => (gid === "100000000000000001" ? "Pulse" : "PuGs")) }));
jest.mock("../../../src/services/events/raidEventGroups", () => ({ loadEventGroups: jest.fn() }));
jest.mock("../../../src/services/events/overview/raidListing", () => ({
    upcomingRows: (groups) => (groups || []).flatMap((g) => (g.events || []).map((ev) => ({
        id: ev.id, source: ev.source || "raidhelper", title: ev.title || "", startTime: ev.startTime || 0,
        channelId: ev.channelId || "", categoryId: g.categoryId || "", softres: ev.softres || null, versionId: ev.versionId,
    }))),
}));
jest.mock("../../../src/stores/events/eventStore", () => ({ getEvent: jest.fn((id) => mockEvents.get(id) || null) }));
jest.mock("../../../src/stores/events/signupStore", () => ({ getSignup: jest.fn((id, uid) => mockSignups.get(`${id}|${uid}`) || null) }));
jest.mock("../../../src/services/signups/signupAccess", () => ({
    ...jest.requireActual("../../../src/services/signups/signupAccess"),
    signupAccess: jest.fn(() => ({ rule: "open", allowed: true, code: "" })),
}));
jest.mock("../../../src/services/signups/signupService", () => ({ allowedStatuses: jest.fn(() => ["signed", "late", "tentative", "absence"]) }));

const discord = require("../../../src/services/discord/discord");
const { serverIds } = require("../../../src/services/discord/roles/guildRoles");
const { loadEventGroups } = require("../../../src/services/events/raidEventGroups");
const { signupAccess } = require("../../../src/services/signups/signupAccess");
const { allowedStatuses } = require("../../../src/services/signups/signupService");
const linkCheck = require("../../../src/services/discord/linkCheck");
const {
    loadMyRaids, loadEntries, buildMyRaids, raidsOfServer, placesOf, ownCharacters, MY_RAIDS_FILTERS, raidFlags, matchesFilter, normalizeFilter,
} = require("../../../src/services/signups/myRaids");

const USER = "300000000000000001";
const OTHER = "300000000000000002";
const PULSE = "100000000000000001";
const PUGS = "100000000000000002";
const NOW = 1900000000 * 1000;
const T = (hours) => Math.floor(NOW / 1000) + hours * 3600;

/** An approved setup with the member's slot in `group`, or on the bench with group 0. */
function approved(slots = [], bench = []) {
    return { approved: { groups: [{ index: 1, slots: [] }, { index: 2, slots }, { index: 3, slots: [] }], bench } };
}

/** An own event with its stored copy; `answer` the member's answer on the post. */
function own(id, { answer, setup, signup, ...over } = {}) {
    const ev = { id, source: "eventhelper", title: id, startTime: T(24), channelId: "200000000000000001", versionId: "tbc", ...over };
    ev.signUps = answer ? [{ userId: USER, status: answer }] : [];
    mockEvents.set(id, { ...ev, setup });
    if (signup) mockSignups.set(`${id}|${USER}`, signup);
    return ev;
}

const groups = (...events) => [{ categoryId: "cat-1", events }];
const run = (evs, opts = {}) => raidsOfServer(groups(...evs), { guildId: PULSE, serverName: "Pulse", userId: USER, roleIds: [], config: {}, now: NOW, ...opts });

beforeEach(() => {
    jest.clearAllMocks();
    // clearAllMocks keeps an implementation: one test puts the real signupAccess in
    signupAccess.mockImplementation(() => ({ rule: "open", allowed: true, code: "" }));
    mockEvents.clear();
    mockSignups.clear();
    jest.spyOn(linkCheck, "messageLink").mockImplementation((g, c, m) => `https://discord.com/channels/${g}/${c}/${m}`);
    jest.spyOn(linkCheck, "webTarget").mockImplementation((kind, id) => (id === "eh-plan" ? "https://example.invalid/p/tok" : ""));
});
afterEach(() => jest.restoreAllMocks());

describe("placesOf", () => {
    it("finds the character's group and bench over the raids, by account and name", () => {
        const raids = [
            { id: "a", setup: approved([{ userId: USER, character: "Kelthira" }]) },
            { id: "b", raidGroupId: "a", raidGroupIndex: 2, setup: approved([], [{ userId: USER, character: "kelthira" }]) },
            { id: "c", setup: { draft: { groups: [{ index: 1, slots: [{ userId: USER, character: "Kelthira" }] }] } } },
        ];
        expect(placesOf(raids, USER, "Kelthira")).toEqual([
            { raidIndex: 1, group: 2, bench: false },
            { raidIndex: 2, group: 0, bench: true },
        ]);
        expect(placesOf(raids, USER, "Malgorn")).toEqual([]);
        expect(placesOf(raids, OTHER, "Kelthira")).toEqual([]);
        // a character without a name is placed by the account
        expect(placesOf(raids, USER, "")).toHaveLength(2);
    });
});

describe("raidsOfServer", () => {
    it("an own raid with the member in an approved group", () => {
        const [entry] = run([own("eh-kara", {
            answer: "signed", setup: approved([{ userId: USER, character: "Kelthira" }]),
            signup: { characters: [{ character: "Kelthira", spec: "Mage-Frost", status: "signed" }] },
        })]);
        expect(entry).toMatchObject({ kind: "raid", source: "eventhelper", inSetup: true, raids: 1, serverName: "Pulse", versionId: "tbc" });
        expect(entry.characters).toEqual([expect.objectContaining({ name: "Kelthira", spec: "Mage-Frost", setupState: "group", places: [{ raidIndex: 1, group: 2, bench: false }] })]);
    });

    it("no approved setup yet: 'noSetup'; approved without the member: 'notPlaced'", () => {
        const signup = { characters: [{ character: "Kelthira", spec: "Mage-Frost", status: "signed" }] };
        const [a] = run([own("eh-a", { answer: "signed", signup })]);
        expect(a.kind).toBe("raid");
        expect(a.characters[0].setupState).toBe("noSetup");
        const [b] = run([own("eh-b", { answer: "signed", signup, setup: approved([{ userId: OTHER, character: "X" }]) })]);
        expect(b.kind).toBe("notPlaced");
        expect(b.inSetup).toBe(false);
    });

    it("a raid group is one entry, a further raid's place carries its number", () => {
        const first = own("eh-za", { answer: "signed", setup: approved(), signup: { characters: [{ character: "Kelthira", spec: "Mage-Frost", status: "signed" }] } });
        const second = own("eh-za2", { raidGroupId: "eh-za", raidGroupIndex: 2, setup: approved([{ userId: USER, character: "Kelthira" }]) });
        const list = run([first, second]);
        expect(list).toHaveLength(1);
        expect(list[0]).toMatchObject({ id: "eh-za", raids: 2, inSetup: true });
        expect(list[0].characters[0].places).toEqual([{ raidIndex: 2, group: 2, bench: false }]);
    });

    it("cancelled raids the member answered, absences and the raid plan link", () => {
        const list = run([
            own("eh-bt", { answer: "signed", status: "cancelled" }),
            own("eh-x", { status: "cancelled" }),
            own("eh-mag", { answer: "absence" }),
            own("eh-plan", { answer: "signed" }),
        ]);
        expect(list.map((e) => [e.id, e.kind])).toEqual([["eh-bt", "cancelled"], ["eh-mag", "absent"], ["eh-plan", "raid"]]);
        expect(list[2].raidplanUrl).toBe("https://example.invalid/p/tok");
    });

    it("a raid without an answer only where the member may sign up", () => {
        expect(run([own("eh-open")]).map((e) => e.kind)).toEqual(["open"]);
        // not on the server, or not known (server not cached, lookup timed out)
        expect(run([own("eh-open")], { roleIds: false })).toEqual([]);
        expect(run([own("eh-open")], { roleIds: null })).toEqual([]);
        // not allowed (raider role / roster only)
        signupAccess.mockReturnValueOnce({ rule: "roles", allowed: false, code: "raider_role" });
        expect(run([own("eh-open")])).toEqual([]);
        // closed for signups
        allowedStatuses.mockReturnValueOnce(["absence"]);
        expect(run([own("eh-open")])).toEqual([]);
        expect(run([own("eh-closed", { signupsClosed: true })])).toEqual([]);
        // outside the event categories
        expect(run([own("eh-open")], { config: { categoryIds: ["cat-9"] } })).toEqual([]);
    });

    it("unknown roles count as no even where the REAL signupAccess lets everyone in (Projektfalle 31)", () => {
        const real = jest.requireActual("../../../src/services/signups/signupAccess").signupAccess;
        signupAccess.mockImplementation(real);
        // an open category: signupAccess itself allows a member whose roles are unknown
        expect(real("cat-1", { userId: USER, roleIds: null, config: {}, versionId: "tbc" }).allowed).toBe(true);
        // no entry, so no one-click "Anmelden" for someone who may not be on the server at all
        expect(run([own("eh-open")], { roleIds: null })).toEqual([]);
        // a known member without roles: open category, offered
        expect(run([own("eh-open")], { roleIds: [] }).map((e) => e.kind)).toEqual(["open"]);
        // an answered raid stays even with unknown roles: the answer is the member's own
        expect(run([own("eh-kara", { answer: "signed" })], { roleIds: null }).map((e) => e.kind)).toEqual(["raid"]);
    });

    it("a Raid-Helper raid: the answer only, with the link to its post", () => {
        const rh = { id: "1400000000000000001", title: "Gruul", startTime: T(5), channelId: "200000000000000002", versionId: "tbc", signUps: [{ userId: USER, specName: "Frost" }] };
        const [entry] = run([rh]);
        expect(entry).toMatchObject({ kind: "raid", source: "raidhelper", messageUrl: `https://discord.com/channels/${PULSE}/200000000000000002/1400000000000000001` });
        expect(entry.characters[0].specName).toBe("Frost");
        const open = run([{ ...rh, signUps: [] }]);
        expect(open[0].kind).toBe("open");
        expect(run([{ ...rh, signUps: [], startTime: T(-1) }])).toEqual([]);
    });
});
describe("filters (raidFlags / matchesFilter)", () => {
    it("signedUp is the own answer; inSetup a place in an approved setup", () => {
        expect(raidFlags({ status: "signed" })).toEqual({ signedUp: true, inSetup: false });
        for (const s of ["late", "tentative", "bench"]) expect(raidFlags({ status: s }).signedUp).toBe(true);
        expect(raidFlags({ status: "absence" }).signedUp).toBe(false);
        expect(raidFlags({ status: "" }).signedUp).toBe(false);
        expect(raidFlags({ status: "signed", characters: [{ places: [] }, { places: [{ raidIndex: 1, group: 0, bench: true }] }] }).inSetup).toBe(true);
        expect(raidFlags({ status: "signed", inSetup: true }).inSetup).toBe(true);
        expect(raidFlags(null)).toEqual({ signedUp: false, inSetup: false });
    });

    it("an unknown filter is all", () => {
        expect(normalizeFilter("inSetup")).toBe("inSetup");
        expect(normalizeFilter("setup")).toBe("all");
        expect(normalizeFilter(undefined)).toBe("all");
        expect(matchesFilter({ kind: "open" }, "nope")).toBe(true);
        expect(matchesFilter({ kind: "open" }, "signedUp")).toBe(false);
        expect(MY_RAIDS_FILTERS).toEqual(["all", "signedUp", "inSetup"]);
    });

    it("every case of the seeded test raids", () => {
        const signup = (name) => ({ characters: [{ character: name, spec: "Mage-Frost", status: "signed" }] });
        const list = run([
            own("group", { answer: "signed", setup: approved([{ userId: USER, character: "Kelthira" }]), signup: signup("Kelthira") }),
            own("bench", { answer: "bench", setup: approved([], [{ userId: USER, character: "Kelthira" }]), signup: signup("Kelthira") }),
            own("notplaced", { answer: "signed", setup: approved([{ userId: OTHER, character: "X" }]), signup: signup("Kelthira") }),
            own("nosetup", { answer: "tentative", signup: signup("Kelthira") }),
            own("absent", { answer: "absence" }),
            own("open"),
            own("cancelled-placed", { answer: "signed", status: "cancelled", setup: approved([{ userId: USER, character: "Kelthira" }]) }),
            own("cancelled", { answer: "signed", status: "cancelled" }),
            own("two", {
                answer: "signed", setup: approved([{ userId: USER, character: "Malgorn" }]),
                signup: { characters: [{ character: "Kelthira", spec: "Mage-Frost", status: "signed" }, { character: "Malgorn", spec: "Warrior-Protection", status: "signed" }] },
            }),
        ]);
        const ids = (filter) => list.filter((e) => matchesFilter(e, filter)).map((e) => e.id).sort();
        expect(ids("all")).toHaveLength(9);
        expect(ids("signedUp")).toEqual(["bench", "cancelled", "cancelled-placed", "group", "nosetup", "notplaced", "two"]);
        expect(ids("inSetup")).toEqual(["bench", "cancelled-placed", "group", "two"]);
    });

    it("a cancelled raid the member signed off from is never in the setup, even with a place left over", () => {
        const [entry] = run([own("cancelled-off", { answer: "absence", status: "cancelled", setup: approved([{ userId: USER, character: "Kelthira" }]) })]);
        expect(entry).toMatchObject({ id: "cancelled-off", kind: "cancelled", inSetup: false });
        expect(matchesFilter(entry, "inSetup")).toBe(false);
        expect(matchesFilter(entry, "signedUp")).toBe(false);
    });
});

describe("buildMyRaids", () => {
    it("sorts, splits and counts", () => {
        const out = buildMyRaids([
            { id: "b", kind: "raid", startTime: 2, inSetup: false, versionId: "forever", serverName: "PuGs" },
            { id: "a", kind: "raid", startTime: 1, inSetup: true, versionId: "tbc", serverName: "Pulse" },
            { id: "c", kind: "open", startTime: 3, versionId: "tbc", serverName: "Pulse" },
            { id: "d", kind: "notPlaced", startTime: 4, versionId: "tbc", serverName: "Pulse" },
            { id: "e", kind: "cancelled", startTime: 0, versionId: "tbc", serverName: "Pulse" },
        ]);
        expect(out.raids.map((e) => e.id)).toEqual(["a", "b", "c"]);
        expect(out.others.map((e) => e.id)).toEqual(["e", "d"]);
        expect(out.counts).toEqual({ mine: 3, inSetup: 1, noAnswer: 1 });
        expect(out.versions).toEqual(["tbc", "forever"]);
        expect(out.servers).toEqual(["Pulse", "PuGs"]);
    });

    it("a filter shapes the list, the counts and the line below", () => {
        const entries = [
            { id: "a", kind: "raid", status: "signed", startTime: 1, inSetup: true, versionId: "tbc", serverName: "Pulse" },
            { id: "b", kind: "raid", status: "tentative", startTime: 2, inSetup: false, versionId: "tbc", serverName: "Pulse" },
            { id: "c", kind: "open", status: "", startTime: 3, versionId: "tbc", serverName: "Pulse" },
            { id: "d", kind: "notPlaced", status: "signed", startTime: 4, inSetup: false, versionId: "tbc", serverName: "Pulse" },
            { id: "e", kind: "absent", status: "absence", startTime: 5, versionId: "tbc", serverName: "Pulse" },
            { id: "f", kind: "cancelled", status: "signed", startTime: 0, inSetup: false, versionId: "tbc", serverName: "Pulse" },
        ];
        const signed = buildMyRaids(entries, { filter: "signedUp" });
        expect(signed.raids.map((e) => e.id)).toEqual(["a", "b"]);
        expect(signed.others.map((e) => e.id)).toEqual(["f", "d"]);
        expect(signed.counts).toEqual({ mine: 3, inSetup: 1, noAnswer: 0 });
        const setup = buildMyRaids(entries, { filter: "inSetup" });
        expect(setup.raids.map((e) => e.id)).toEqual(["a"]);
        expect(setup.others).toEqual([]);
        expect(setup.counts).toEqual({ mine: 1, inSetup: 1, noAnswer: 0 });
        expect(buildMyRaids(entries, { filter: "bogus" }).raids).toHaveLength(3);
    });
});

describe("loadMyRaids", () => {
    it("asks every server of the network and keeps going when one fails", async () => {
        serverIds.mockReturnValue([PULSE, PUGS]);
        discord.memberRoleIds.mockResolvedValue([]);
        own("eh-kara", { answer: "signed" });
        loadEventGroups.mockImplementation(async (gid) => {
            if (gid === PUGS) throw new Error("down");
            return { groups: groups(mockEvents.get("eh-kara")) };
        });
        const out = await loadMyRaids(USER, { config: {}, now: NOW });
        expect(discord.memberRoleIds).toHaveBeenCalledWith(PULSE, USER, expect.objectContaining({ absentAs: false }));
        expect(loadEventGroups).toHaveBeenCalledTimes(2);
        expect(out.raids.map((e) => [e.id, e.serverName])).toEqual([["eh-kara", "Pulse"]]);
        // the filter goes through: no approved setup, so "Im Setup" is empty
        const filtered = await loadMyRaids(USER, { config: {}, now: NOW, filter: "inSetup" });
        expect(filtered.raids).toEqual([]);
    });
});

describe("loadEntries", () => {
    it("is the unsorted list of every server with the category of each raid", async () => {
        serverIds.mockReturnValue([PULSE]);
        discord.memberRoleIds.mockResolvedValue(null);
        own("eh-late", { answer: "signed", startTime: T(48) });
        own("eh-soon", { answer: "bench", startTime: T(2) });
        loadEventGroups.mockResolvedValue({ groups: [{ categoryId: "cat-1", categoryName: "Raids", events: [mockEvents.get("eh-late"), mockEvents.get("eh-soon")] }] });
        const out = await loadEntries(USER, { config: {}, now: NOW });
        expect(out.map((e) => [e.id, e.categoryId, e.status])).toEqual([["eh-late", "cat-1", "signed"], ["eh-soon", "cat-1", "bench"]]);
    });
});

describe("ownCharacters", () => {
    it("gives every character of the signup its own places", () => {
        const raids = [{ id: "eh-two", setup: approved([{ userId: USER, character: "Kelthira" }], [{ userId: USER, character: "Malgorn" }]) }];
        mockSignups.set(`eh-two|${USER}`, { characters: [
            { character: "Kelthira", spec: "holy_paladin", status: "signed" },
            { character: "Malgorn", spec: "arms_warrior", status: "tentative" },
        ] });
        expect(ownCharacters(raids, "eh-two", USER, "signed").map((c) => [c.name, c.status, c.setupState, c.places])).toEqual([
            ["Kelthira", "signed", "group", [{ raidIndex: 1, group: 2, bench: false }]],
            ["Malgorn", "tentative", "bench", [{ raidIndex: 1, group: 0, bench: true }]],
        ]);
    });
});
