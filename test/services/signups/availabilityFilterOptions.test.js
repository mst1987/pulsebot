// What an absence or attendance can be limited to, with names
// (src/services/signups/availabilityFilterOptions.js): leaders, series, the filter in words.
const mockEvents = [];
jest.mock("../../../src/stores/events/eventStore", () => ({
    listEvents: (_guildId, { sinceSeconds = 0 } = {}) => mockEvents.filter((e) => e.startTime >= sinceSeconds),
}));
let mockConfig = {};
jest.mock("../../../src/stores/settings/settingsStore", () => ({ getConfig: () => mockConfig }));
const mockMembers = { g1: new Map(), g2: new Map() };
jest.mock("../../../src/services/discord/discord", () => ({
    getGuild: jest.fn((id) => ({ members: { cache: mockMembers[id] } })),
    resolveUserNames: jest.fn(async () => ({})),
}));
// which categories are open to everyone (the PuG server)
let mockOpen = [];
jest.mock("../../../src/services/signups/signupAccess", () => ({
    openToAll: (id) => mockOpen.includes(id),
    inEventCategories: (id) => id !== "other",
}));

const discord = require("../../../src/services/discord/discord");
const seriesStore = require("../../../src/stores/events/eventSeriesStore");
const templateStore = require("../../../src/stores/events/raidTemplateStore");
const profiles = require("../../../src/stores/roster/raiderProfileStore");
const { LOOK_BACK_DAYS, filterOptions, loadFilterOptions, warmFilterNames, filterView, filterText } = require("../../../src/services/signups/availabilityFilterOptions");
const { tempStoreFile } = require("../../helpers/tempStore");

const DAY = 86400;
// Thursday 2030-03-21
const NOW = Date.UTC(2030, 2, 21, 11);
const SEC = NOW / 1000;
const LEAD1 = "200000000000000011";
const LEAD2 = "200000000000000012";
let nr = 0;
const raid = (days, leaderId, over = {}) => mockEvents.push({ id: `eh-${++nr}`, guildId: "g1", categoryId: "pugs", startTime: SEC + days * DAY, leaderId, status: "active", ...over });
const PUGS = { scope: [{ guildId: "g1", categoryIds: ["pugs"] }] };
const options = (entry = PUGS) => filterOptions(entry, { now: NOW });

beforeAll(() => {
    seriesStore.useFile(tempStoreFile("eh-filter-options-series.json"));
    templateStore.useFile(tempStoreFile("eh-filter-options-templates.json"));
    profiles.useFile(tempStoreFile("eh-filter-options-profiles.json"));
});
afterAll(() => {
    seriesStore.useFile(null);
    templateStore.useFile(null);
    profiles.useFile(null);
});
beforeEach(() => {
    jest.clearAllMocks();
    mockEvents.length = 0;
    mockOpen = [];
    mockConfig = { guildId: "g1", discordServers: { servers: [{ guildId: "g1" }, { guildId: "g2" }] } };
    mockMembers.g1 = new Map([[LEAD1, { displayName: "Devihra" }]]);
    mockMembers.g2 = new Map([[LEAD2, { user: { username: "joe" } }]]);
    profiles.reset();
    for (const id of Object.keys(seriesStore.listSeries())) seriesStore.deleteSeries(id);
});

describe("filterOptions", () => {
    it("offers the leaders of the scope's raids, who leads most first, from the recent past on", () => {
        profiles.addCharacter(LEAD2, { name: "Joerogan", className: "Mage", specs: [{ key: "Mage-Fire", gear: "ready" }] });
        raid(1, LEAD2);
        raid(2, LEAD1);
        raid(-5, LEAD1);
        raid(3, "");
        raid(-(LOOK_BACK_DAYS + 1), "old");
        raid(4, "cancelled", { status: "cancelled" });
        raid(4, "foreign", { guildId: "g2" });
        raid(4, "noRaidCategory", { categoryId: "other" });
        // LEAD2 is unknown on g1: the profile's character names them
        expect(options().leaders).toEqual([{ id: LEAD1, name: "Devihra" }, { id: LEAD2, name: "Joerogan" }]);
    });

    it("offers the scope's running series with days, time and name - its title, else its template's", () => {
        // a template needs a real server id
        const REAL = "100000000000000001";
        const tpl = templateStore.saveRaidTemplate(REAL, { name: "Karazhan", versionId: "tbc", instanceIds: ["kara"], size: 10 });
        const templateId = tpl.template.id;
        seriesStore.saveSeries({ categoryId: "pugs", guildId: REAL, enabled: true, weekdays: [4, 6], time: "19:30", title: "", raidTemplateId: templateId });
        seriesStore.saveSeries({ categoryId: "cat2", guildId: REAL, enabled: true, weekdays: [1], time: "20:00", title: "Gruul" });
        seriesStore.saveSeries({ categoryId: "cat3", guildId: REAL, enabled: false, weekdays: [2], time: "20:00", title: "Aus" });
        expect(options({ scope: [{ guildId: REAL, categoryIds: ["pugs"] }] }).series).toEqual([{ id: "pugs", name: "Karazhan", weekdays: [4, 6], time: "19:30" }]);
        expect(options({ scope: [{ guildId: REAL, categoryIds: [] }] }).series.map((s) => s.name)).toEqual(["Karazhan", "Gruul"]);
    });

    it("names the leader of series that read the same, as far as the leader is offered", () => {
        const same = { categoryId: "pugs", guildId: "g1", enabled: true, weekdays: [4], time: "19:30", title: "Kara" };
        seriesStore.saveSeries({ ...same, leaderId: LEAD1 });
        seriesStore.saveSeries({ ...same, leaderId: "unseen" });
        seriesStore.saveSeries({ ...same, leaderId: LEAD1, time: "21:00" });
        raid(1, LEAD1);
        expect(options().series.map((s) => [s.name, s.time])).toEqual([["Kara · Devihra", "19:30"], ["Kara", "19:30"], ["Kara", "21:00"]]);
    });

    it("keeps offering what the entry names, whatever became of it", () => {
        seriesStore.saveSeries({ categoryId: "cat3", guildId: "g1", enabled: false, weekdays: [2], time: "20:00", title: "Aus" });
        const CAT3 = { scope: [{ guildId: "g1", categoryIds: ["pugs", "cat3"] }] };
        raid(-400, LEAD1);
        const found = options({ ...CAT3, filter: { leaderIds: [LEAD1], seriesIds: ["cat3", "gone"] } });
        expect(found.useful).toBe(true);
        expect(found.leaders).toEqual([{ id: LEAD1, name: "Devihra" }]);
        expect(found.series).toEqual([{ id: "cat3", name: "Aus", weekdays: [2], time: "20:00" }, { id: "gone", name: "", weekdays: [], time: "" }]);
    });

    it("names nobody and nothing of another place, but keeps the ids", () => {
        seriesStore.saveSeries({ categoryId: "secret", guildId: "g2", enabled: true, weekdays: [2], time: "20:00", title: "Geheim" });
        raid(1, LEAD2, { guildId: "g2", categoryId: "secret" });
        const filter = { leaderIds: [LEAD1, LEAD2], seriesIds: ["secret"] };
        // LEAD1 is a member of g1 without ever having led a raid, LEAD2 leads on g2 only
        const found = options({ ...PUGS, filter });
        expect(found.leaders).toEqual([{ id: LEAD1, name: "" }, { id: LEAD2, name: "" }]);
        expect(found.series).toEqual([{ id: "secret", name: "", weekdays: [], time: "" }]);
        expect(filterView({ ...PUGS, filter })).toEqual({ weekdays: [], leaders: found.leaders, series: [{ id: "secret", name: "" }] });
    });

    it("is useful only where there is something to choose between", () => {
        expect(options().useful).toBe(false);
        // one fixed raid night, one leader
        raid(0, LEAD1);
        raid(7, LEAD1);
        expect(options().useful).toBe(false);
        raid(2, LEAD1);
        expect(options().useful).toBe(true); // a second weekday
        mockEvents.length = 0;
        raid(0, LEAD1);
        raid(7, LEAD2);
        expect(options().useful).toBe(true); // a second leader
        mockEvents.length = 0;
        mockOpen = ["pugs"];
        expect(options().useful).toBe(true); // anybody may post there
        expect(options({ scope: [{ guildId: "g1", categoryIds: ["mon"] }] }).useful).toBe(false);
    });

    it("survives a bot that is offline", () => {
        raid(0, LEAD1);
        discord.getGuild.mockImplementation(() => { throw new Error("offline"); });
        expect(options().leaders).toEqual([{ id: LEAD1, name: "" }]);
        discord.getGuild.mockImplementation((id) => ({ members: { cache: mockMembers[id] } }));
    });
});

describe("loadFilterOptions / warmFilterNames", () => {
    it("asks Discord for the leaders on the scope's servers first, and not where nobody leads", async () => {
        await loadFilterOptions(PUGS, { now: NOW });
        expect(discord.resolveUserNames).not.toHaveBeenCalled();
        raid(0, LEAD1);
        raid(2, LEAD2);
        discord.resolveUserNames.mockImplementationOnce(async () => {
            mockMembers.g1.set(LEAD2, { displayName: "Joe" });
            return {};
        });
        const found = await loadFilterOptions(PUGS, { now: NOW });
        expect(discord.resolveUserNames).toHaveBeenCalledWith("g1", expect.arrayContaining([LEAD1, LEAD2]), { waitMs: 1500 });
        expect(found.leaders.map((l) => l.name)).toEqual(["Devihra", "Joe"]);
    });

    it("names a single leader too, though there is nothing to choose between (the picker always shows the leaders)", async () => {
        raid(0, LEAD2);
        raid(7, LEAD2);
        expect(options().useful).toBe(false);
        discord.resolveUserNames.mockImplementationOnce(async () => {
            mockMembers.g1.set(LEAD2, { displayName: "Joe" });
            return {};
        });
        const found = await loadFilterOptions(PUGS, { now: NOW });
        expect(discord.resolveUserNames).toHaveBeenCalledWith("g1", [LEAD2], { waitMs: 1500 });
        expect(found.leaders).toEqual([{ id: LEAD2, name: "Joe" }]);
    });

    it("goes on without Discord's answer", async () => {
        raid(0, LEAD1);
        raid(2, LEAD1);
        discord.resolveUserNames.mockRejectedValueOnce(new Error("offline"));
        expect((await loadFilterOptions(PUGS, { now: NOW })).leaders).toEqual([{ id: LEAD1, name: "Devihra" }]);
    });

    it("warms the names only of entries limited to leaders, an older entry's on every server", async () => {
        // one question per server, whatever the number of entries
        await warmFilterNames([PUGS, { categoryId: "pugs", filter: { leaderIds: [LEAD2] } }, { ...PUGS, filter: { leaderIds: [LEAD1, LEAD2] } }]);
        expect(discord.resolveUserNames.mock.calls.map(([g, ids]) => [g, ids])).toEqual([["g1", [LEAD2, LEAD1]], ["g2", [LEAD2]]]);
    });
});

describe("filterView / filterText", () => {
    it("names what an entry is limited to", () => {
        seriesStore.saveSeries({ categoryId: "pugs", guildId: "g1", enabled: true, weekdays: [4], time: "19:30", title: "Kara" });
        raid(-400, LEAD1);
        const entry = { ...PUGS, filter: { weekdays: [6, 4], leaderIds: [LEAD1, "999"], seriesIds: ["pugs"] } };
        expect(filterView(entry)).toEqual({ weekdays: [4, 6], leaders: [{ id: LEAD1, name: "Devihra" }, { id: "999", name: "" }], series: [{ id: "pugs", name: "Kara" }] });
        expect(filterText(entry)).toBe("Do, Sa · Devihra, 999, Serie Kara");
        expect(filterText(entry, "en")).toBe("Thu, Sat · Devihra, 999, Series Kara");
        expect(filterText({ ...PUGS, filter: { leaderIds: [LEAD1] } })).toBe("Devihra");
    });

    it("has nothing to say about an entry without a filter", () => {
        expect(filterView(PUGS)).toEqual({ weekdays: [], leaders: [], series: [] });
        expect(filterText(PUGS)).toBe("");
    });
});
