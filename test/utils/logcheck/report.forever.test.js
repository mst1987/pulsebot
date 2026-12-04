// A whole WoW Forever report, from the (hand-made) Warcraft-Logs answers to the
// pages: gear, consumables and potions with Forever's own tables, nothing of TBC's
// and nothing of the checks that stay out (utils/logcheck/rules.js).
let mockClient;
jest.mock("../../../src/classes/warcraftlogs.js", () => function WarcraftLogsMock() { return mockClient; });
jest.mock("../../../src/stores/settings/configStore.js", () => ({
    getConfig: () => ({ versionSettings: { forever: { wclUrlTemplate: "https://forever.warcraftlogs.com/character/{char}" } } }),
}));
jest.mock("../../../src/stores/loot/reportStore.js", () => ({ saveReport: () => "forever1", getReport: () => null }));
jest.mock("../../../src/config/variables.js", () => ({ publicBaseUrl: "http://localhost:3005" }));

const { mockForeverWcl, apiClosedError } = require("../../helpers/fakeForeverWcl");
const { buildReport, ApiClosedError, ReportError } = require("../../../src/utils/logcheck/report.js");
const { buildRecommendations } = require("../../../src/utils/logcheck/recommendations/recommendations");
const { renderReportPage, renderPlayerPage } = require("../../../src/web/report/render");

const LINK = "https://forever.warcraftlogs.com/reports/ForeverTest1";
const LEAD = { id: "u1", name: "Lead", isAdmin: true };
const build = async () => {
    const { report } = await buildReport(LINK, { versionId: "forever" });
    return { id: "forever1", ...JSON.parse(JSON.stringify(report)) };
};
const named = (list, name) => list.find((p) => p.name === name);
/** The page without its style and script blocks, which are the same for every report. */
const shown = (html) => html.replace(/<(style|script)[\s\S]*?<\/\1>/g, "");

// words only TBC's log check has a use for
const TBC_WORDS = /beide Elixiere|beiden Elixieren|Sockel|Meta-?Gem|Metasockel|geölt|Destruction|Haste|Trommel|Drums|Schattenwiderstand|Sunder/;

beforeEach(() => {
    mockClient = mockForeverWcl();
    jest.spyOn(Date, "now").mockReturnValue(1760000000000);
});
afterEach(() => jest.restoreAllMocks());

describe("logcheck/report — a WoW Forever report", () => {
    it("runs gear, consumables and potions without an error, and nothing else", async () => {
        const errors = jest.spyOn(console, "error").mockImplementation(() => {});
        const report = await build();

        expect(errors).not.toHaveBeenCalled();
        expect(report).toMatchObject({ versionId: "forever", title: "Forever Testraid", zone: "Testgewölbe" });
        for (const key of ["drums", "shadowResi", "sunder", "bossUptimes", "timeline", "raidDebuffs", "cooldowns", "totems", "mechanics", "activity", "healers", "raidBuffs", "rpb"]) {
            expect([key, report[key] || null]).toEqual([key, null]);
        }
        for (const name of ["getEvents", "getAllEvents", "getDebuffs", "getDamageTaken", "getHealing", "getDeaths"]) expect(mockClient[name]).not.toHaveBeenCalled();
    });

    it("judges the gear by class and spec: enchants and empty slots, no gems", async () => {
        const { players, roster } = await build();
        const issues = (name) => (named(players, name) || { issues: [] }).issues.map((i) => `${i.slot}: ${i.label}`);

        expect(issues("Brokk")).toEqual([]);
        const ayla = issues("Ayla");
        expect(ayla).toHaveLength(3);
        expect(ayla.join("\n")).toMatch(/keine Verzauberung/);
        expect(ayla.join("\n")).toMatch(/besser: /);
        expect(ayla.join("\n")).toContain("11: kein Item");
        // the worn set is on the raider's page, with its enchant line
        expect(named(roster, "Brokk").armory.length).toBeGreaterThan(10);
    });

    it("counts flask or any elixir as buffed and says only what is settled", async () => {
        const { consumables } = await build();
        expect(consumables.stacking).toBe(true);
        expect(named(consumables.players, "Brokk")).toMatchObject({ flask: 100, elixir: 100, buffed: 100, food: 100, elixirAvg: 2, weaponOiled: true, wrong: [] });
        expect(named(consumables.players, "Ayla")).toMatchObject({ flask: 100, weaponOiled: false });
        expect(named(consumables.players, "Ayla").wrong.map((w) => w.kind)).toEqual(["flask", "food"]);
        expect(named(consumables.players, "Elun")).toMatchObject({ flask: 0, elixir: 50, buffed: 50, food: 0, wrong: [] });
        expect(named(consumables.players, "Shiv")).toMatchObject({ buffed: 0, food: 0, wrong: [] });
    });

    it("counts Forever's potions by what they are for; who drank none stands at 0 in the same groups", async () => {
        const { potions, roster } = await build();
        expect(named(potions.players, "Brokk")).toMatchObject({ combat: 2, mana: 0, total: 2 });
        expect(named(potions.players, "Elun")).toMatchObject({ combat: 0, mana: 4, total: 4 });
        expect(named(roster, "Shiv").potions).toEqual({ combat: 0, mana: 0, healing: 0, protection: 0 });
    });

    it("recommends with Forever's words", async () => {
        const text = JSON.stringify(buildRecommendations(await build()));
        expect(text).toContain("Flask oder Elixiere");
        expect(text).toContain("Öl, Stein oder Gift");
        expect(text).not.toMatch(TBC_WORDS);
    });

    it.each([["reader", null], ["lead", LEAD]])("renders the raid page without empty parts or TBC's words (%s)", async (who, user) => {
        const html = shown(renderReportPage(await build(), user));
        for (const id of ["consumables", "potions", "gear"]) expect(html).toContain(`id="rs-${id}"`);
        for (const id of ["raidbuffs", "raiddebuffs", "drums", "shadowresi", "sunder", "bosses", "totems", "healers", "mechanics", "rpbspells"]) expect(html).not.toContain(`id="rs-${id}"`);
        expect(html).toContain("Raid › Consumables · Tränke · Gear");
        expect(html).not.toContain("id=\"rg-perf\"");
        expect(html).not.toContain("id=\"rg-err\"");
        expect(html).not.toMatch(/Consumables · Buffs|vermeidbare Tode/);
        expect(html).not.toContain("href=\"#bosse\"");
        expect(html).not.toMatch(TBC_WORDS);
        expect(html).not.toMatch(/Keine Daten|undefined|NaN/);
    });

    it("renders every raider's page without empty parts or TBC's words", async () => {
        const report = await build();
        for (let i = 0; i < report.roster.length; i++) {
            const html = shown(renderPlayerPage(report, i, LEAD));
            expect(html).toContain(report.roster[i].name);
            expect(html).not.toContain("Consumables · Buffs");
            expect(html).not.toMatch(TBC_WORDS);
            expect(html).not.toMatch(/Keine Daten|undefined|NaN/);
        }
    });

    it("says that Warcraft Logs does not give Forever logs out yet instead of a 404", async () => {
        mockClient.getFights.mockRejectedValue(apiClosedError());
        const error = await buildReport(LINK, { versionId: "forever" }).catch((e) => e);
        expect(error).toBeInstanceOf(ApiClosedError);
        expect(error).toBeInstanceOf(ReportError);
        expect(error).toMatchObject({ unsupported: true, apiClosed: true, versionId: "forever", message: "Warcraft Logs gibt Forever-Logs noch nicht über die Schnittstelle heraus." });
    });
});
