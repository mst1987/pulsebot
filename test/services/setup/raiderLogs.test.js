// The boss row of the setup editor: whose characters it shows, how Warcraft Logs' rows become a
// best value per boss, and what a character without values says.
const mockLinks = { forever: "https://forever.warcraftlogs.com/character/eu/normal/", tbc: "https://fresh.warcraftlogs.com/character/eu/thunderstrike/" };
jest.mock("../../../src/services/versions/versionSettings", () => ({
    ...jest.requireActual("../../../src/services/versions/versionSettings"),
    versionLinks: (versionId) => ({
        wcl: (name) => (mockLinks[versionId] ? `${mockLinks[versionId]}${name}` : ""),
        wclReport: (id) => `https://wcl.test/reports/${id}`,
    }),
}));
let mockSignups = [];
jest.mock("../../../src/stores/events/signupStore", () => ({ listSignups: jest.fn(() => mockSignups) }));

const { raiderLogs, lookupsFor, killsOf } = require("../../../src/services/setup/raiderLogs");
const profiles = require("../../../src/stores/roster/raiderProfileStore");
const store = require("../../../src/stores/roster/raiderLogsStore");
const { tempStoreFile } = require("../../helpers/tempStore");
const { ownEvent, signup } = require("../../factories/events");

const NOW = Date.UTC(2026, 11, 24, 12);
const DAY = 24 * 60 * 60 * 1000;
const U = "100000000000000001";
const SITE = "https://forever.warcraftlogs.com";
const barrow = (over = {}) => ownEvent({ id: "eh-1", versionId: "forever", guildId: "g1", instanceIds: ["forever-barrow"], ...over });

const names = () => raiderLogs(barrow(), { now: NOW }).bosses.map((b) => b.name);
const row = (boss, over = {}) => ({ encounterName: boss, class: "Druid", spec: "Feral", startTime: NOW - 3 * DAY, reportID: "rep1", percentile: 61.9, ...over });
const keyOf = (character) => lookupsFor(barrow()).lookups.find((l) => l.name === character).key;
const keep = (character, rows, state = "ok") => store.saveEntry(keyOf(character), { fetchedAt: NOW - 1000, state, kills: killsOf(rows, NOW) }, NOW);
const person = () => raiderLogs(barrow(), { now: NOW }).people[U];

beforeEach(() => {
    profiles.useFile(tempStoreFile("raider-logs-profiles.json"));
    profiles.reset();
    store.useFile(tempStoreFile("raider-logs.json"));
    mockSignups = [signup({ userId: U, character: "Mira Tal", spec: "Druid-Feral" })];
    const bosses = require("../../../src/config/gameVersions").instance("forever", "forever-barrow").bosses;
    const { encounterKey } = require("../../../src/config/data/tbcContent");
    store.saveZones(SITE, [{ id: 3002, bosses: ["somebody"] }, { id: 3003, bosses: bosses.map(encounterKey) }], NOW);
});
afterAll(() => { profiles.useFile(null); store.useFile(null); });

describe("services/setup/raiderLogs", () => {
    it("shows the raid's bosses in order, each with its picture", () => {
        const logs = raiderLogs(barrow(), { now: NOW });
        expect(logs).toMatchObject({ title: "Barrow Deeps", days: 28 });
        expect(logs.bosses).toHaveLength(8);
        expect(logs.bosses.every((b) => b.icon)).toBe(true);
    });

    it("leaves out a boss Warcraft Logs has no picture of (Karazhan's chess event)", () => {
        const logs = raiderLogs(ownEvent({ instanceIds: ["kara"] }), { now: NOW });
        expect(logs.bosses.length).toBeGreaterThan(5);
        expect(logs.bosses.some((b) => /chess|schach/i.test(b.name))).toBe(false);
    });

    it("is null without an instance or without a log site", () => {
        expect(raiderLogs(barrow({ instanceIds: [] }))).toBeNull();
        const link = mockLinks.forever;
        mockLinks.forever = "";
        expect(raiderLogs(barrow())).toBeNull();
        expect(lookupsFor(barrow())).toBeNull();
        mockLinks.forever = link;
    });

    it("takes the best value per boss, rounded down, and the raids behind it, newest first", () => {
        const [a, b] = names();
        keep("Mira Tal", [
            row(a), row(a, { percentile: 88.2, startTime: NOW - 10 * DAY, reportID: "rep0" }),
            row(b, { percentile: 20 }),
        ]);
        const [mira] = person();
        expect(mira).toMatchObject({ character: "Mira Tal", signed: true, state: "ok", metric: "dps", killed: 2, lastAt: NOW - 3 * DAY, fetchedAt: NOW - 1000, specLabel: expect.any(String) });
        expect(mira.best.slice(0, 3)).toEqual([88, 20, null]);
        expect(mira.kills.slice(0, 3)).toEqual([2, 1, 0]);
        expect(mira.raids).toEqual([
            { at: NOW - 3 * DAY, url: "https://wcl.test/reports/rep1", killed: 2, average: 41 },
            { at: NOW - 10 * DAY, url: "https://wcl.test/reports/rep0", killed: 1, average: 88 },
        ]);
        expect(mira.url).toBe(`${SITE}/character/eu/normal/Mira%20Tal`);
        expect(mira.classColor).toMatch(/^#/);
    });

    it("counts only the last four weeks and only the spec signed up with", () => {
        const [a] = names();
        keep("Mira Tal", [row(a, { startTime: NOW - 29 * DAY }), row(a, { spec: "Guardian" })]);
        expect(person()[0]).toMatchObject({ state: "none", killed: 0, lastAt: null });
        // a value grows old in the store as well
        keep("Mira Tal", [row(a, { startTime: NOW - 27 * DAY })]);
        expect(raiderLogs(barrow(), { now: NOW + 2 * DAY }).people[U][0].killed).toBe(0);
    });

    it("reads Warcraft Logs' two-word specs", () => {
        mockSignups = [signup({ userId: U, character: "Kira Stein", spec: "Hunter-BeastMastery" })];
        keep("Kira Stein", [row(names()[0], { class: "Hunter", spec: "Beast Mastery" })]);
        expect(person()[0].killed).toBe(1);
    });

    it("tells a character not asked yet from one Warcraft Logs does not know", () => {
        expect(person()[0]).toMatchObject({ state: "waiting", fetchedAt: null });
        keep("Mira Tal", [], "not_found");
        expect(person()[0].state).toBe("not_found");
    });

    it("lists the person's other characters of this version after the signed-up one", () => {
        profiles.addCharacter(U, { name: "Mira Tal", className: "Druid", specs: ["Druid-Feral"], source: "manual" }, { versionId: "forever" });
        profiles.addCharacter(U, { name: "Kira Stein", className: "Priest", specs: ["Priest-Holy"], source: "manual" }, { versionId: "forever" });
        profiles.addCharacter(U, { name: "Oldie", className: "Mage", specs: ["Mage-Frost"], source: "manual" }, { versionId: "tbc" });
        expect(person().map((c) => [c.character, c.signed, c.metric])).toEqual([["Mira Tal", true, "dps"], ["Kira Stein", false, "hps"]]);
        expect(lookupsFor(barrow()).lookups.map((l) => [l.name, l.zone, l.signed])).toEqual([["Mira Tal", 3003, true], ["Kira Stein", 3003, false]]);
    });

    it("goes by the spec the person has in the setup, and leaves out who signed off", () => {
        mockSignups.push(signup({ userId: "2", character: "Weg", spec: "Mage-Frost", status: "absence" }));
        const event = barrow({ setup: { groups: [{ index: 1, slots: [{ userId: U, character: "Mira Tal", spec: "Druid-Restoration" }] }] } });
        const { people } = raiderLogs(event, { now: NOW });
        expect(Object.keys(people)).toEqual([U]);
        expect(people[U][0]).toMatchObject({ spec: "Druid-Restoration", metric: "hps" });
    });

    it("asks a TBC character on its own realm, others on the version's", () => {
        store.saveZones("https://fresh.warcraftlogs.com", [{ id: 1047, bosses: raiderLogs(ownEvent({ instanceIds: ["kara"] })).bosses.map((b) => require("../../../src/config/data/tbcContent").encounterKey(b.name)) }], NOW);
        mockSignups = [signup({ userId: U, character: "Brokk" }), signup({ userId: "2", character: "Zed", spec: "Mage-Frost" })];
        profiles.addCharacter(U, { name: "Brokk", realm: "Spineshatter", className: "Warrior", source: "manual" }, { versionId: "tbc" });
        const { lookups } = lookupsFor(ownEvent({ instanceIds: ["kara"] }));
        expect(lookups.map((l) => [l.name, l.server, l.zone])).toEqual([["Brokk", "spineshatter", 1047], ["Zed", "thunderstrike", 1047]]);
    });

    it("leaves out a raid Warcraft Logs does not rank, alone and beside another one", () => {
        expect(raiderLogs(barrow({ instanceIds: ["forever-ony"] }), { now: NOW })).toBeNull();
        expect(lookupsFor(barrow({ instanceIds: ["forever-ony"] }))).toMatchObject({ zones: [], lookups: [] });
        expect(raiderLogs(barrow({ instanceIds: ["forever-barrow", "forever-ony"] }), { now: NOW }).bosses).toHaveLength(8);
    });

    it("needs the site's zones first", () => {
        store.useFile(tempStoreFile("raider-logs-empty.json"));
        expect(lookupsFor(barrow())).toMatchObject({ zones: null, lookups: [] });
        expect(person()[0].state).toBe("waiting");
    });
});
