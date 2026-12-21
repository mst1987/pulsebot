// A whole WoW Forever report, from the (hand-made) Warcraft-Logs answers to the
// pages: gear, consumables and potions with Forever's own tables, the timeline, boss
// uptimes, Sunder and the RPB parts Forever runs, nothing of TBC's and nothing of the
// checks that stay out (utils/logcheck/rules.js).
let mockClient;
jest.mock("../../../src/classes/warcraftlogs.js", () => function WarcraftLogsMock() { return mockClient; });
jest.mock("../../../src/stores/settings/configStore.js", () => ({
    getConfig: () => ({ versionSettings: { forever: { wclUrlTemplate: "https://forever.warcraftlogs.com/character/{char}" } } }),
}));
jest.mock("../../../src/stores/loot/reportStore.js", () => ({ saveReport: () => "forever1", getReport: () => null }));
jest.mock("../../../src/config/variables.js", () => ({ publicBaseUrl: "http://localhost:3005" }));

const { mockForeverWcl, keyNotOptedInError } = require("../../helpers/fakeForeverWcl");
const { buildReport, ReportError } = require("../../../src/utils/logcheck/report.js");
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
const TBC_WORDS = /beide Elixiere|beiden Elixieren|Sockel|Meta-?Gem|Metasockel|geölt|Destruction|Haste|Trommel|Drums|Schattenwiderstand|Windfury|Twist/;

beforeEach(() => {
    mockClient = mockForeverWcl();
    jest.spyOn(Date, "now").mockReturnValue(1760000000000);
});
afterEach(() => jest.restoreAllMocks());

describe("logcheck/report — a WoW Forever report", () => {
    it("runs only Forever's checks without an error, and none of TBC's", async () => {
        const errors = jest.spyOn(console, "error").mockImplementation(() => {});
        const report = await build();

        expect(errors).not.toHaveBeenCalled();
        expect(report).toMatchObject({ versionId: "forever", title: "Forever Testraid", zone: "Testgewölbe" });
        for (const key of ["drums", "shadowResi", "raidDebuffs", "cooldowns", "totems", "mechanics", "activity", "healers", "raidBuffs", "fightSeries"]) {
            expect([key, report[key] || null]).toEqual([key, null]);
        }
        for (const name of ["getEvents", "getDamageTaken", "getHealing"]) expect(mockClient[name]).not.toHaveBeenCalled();
        // the only events asked for: the gear per pull, the natural flasks' buffs, the Sunder debuffs and casts
        expect(mockClient.getAllEvents.mock.calls.map((c) => c[1])).toEqual(["summary", "buffs", "debuffs", "casts"]);
    });

    it("runs the timeline, boss uptimes and Sunder over all fights, without any totem band", async () => {
        const { timeline, bossUptimes, sunder } = await build();
        expect(timeline.fights.map((f) => [f.boss, f.deaths.map((d) => d.name)])).toEqual([["Wächter Eins", []], ["Wächter Zwei", ["Ayla"]]]);
        expect(timeline.fights[1].deaths[0]).toMatchObject({ at: 60000, ability: "Doomfire", abilityId: 31944 });
        for (const f of timeline.fights) expect(f.totems).toBeNull();
        expect(bossUptimes.rows).toEqual([
            { fightId: 2, boss: "Wächter Eins", kill: true, faerie: 80, expose: 0, jWisdom: 50, jLight: 0 },
            { fightId: 3, boss: "Wächter Zwei", kill: true, faerie: 40, expose: 0, jWisdom: 25, jLight: 0 },
        ]);
        expect(sunder).toEqual([{ name: "Brokk", type: "Warrior", total: 6, below5: 4 }]);
    });

    it("runs only deaths, interrupts, friendly fire and the validation of the RPB", async () => {
        const { rpb } = await build();
        expect(rpb).toMatchObject({ byRole: null, usage: null, activity: null });
        expect(rpb.damage.abilities).toBeNull();
        expect(named(rpb.damage.players, "Ayla")).toEqual({ name: "Ayla", type: "Mage", hostile: 1200, deaths: 1, deathsTrash: 0 });
        expect(named(rpb.damage.players, "Shiv")).toEqual({ name: "Shiv", type: "Rogue", hostile: 0, deaths: 1, deathsTrash: 1 });
        expect(named(rpb.interrupts.players, "Shiv")).toMatchObject({ count: 3 });
        // no requirements for Forever's trash: no verdict either way
        expect(rpb.validation).toMatchObject({ requirements: [], valid: null, bossesKilled: 2, bossesTotal: 2 });
        expect(rpb.validation.note).toMatch(/keine Trash-Anforderungen/);
        // nothing the switched-off roles part would have asked for
        expect(mockClient.getSummary).not.toHaveBeenCalled();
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
        // the necklace of most fights, not the one swapped in for a single boss
        expect(named(roster, "Brokk").armory.filter((a) => a.slot === 1).map((a) => [a.itemId, a.enchant.status])).toEqual([["3001", "ok"]]);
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
        const html = shown(renderReportPage(await build(), user, { ansicht: "klassisch" }));
        for (const id of ["consumables", "potions", "gear", "rpbinterrupts", "sunder", "bosses", "rpbdamage", "rpbvalidate"]) expect(html).toContain(`id="rs-${id}"`);
        for (const id of ["raidbuffs", "raiddebuffs", "drums", "shadowresi", "totems", "healers", "mechanics", "rpbspells", "activity", "cooldowns"]) expect(html).not.toContain(`id="rs-${id}"`);
        expect(html).toContain("Raid › Consumables · Tränke · Gear");
        // the group heads name only the areas Forever shows
        expect(html).toContain("Raid › Interrupts · Sunder Armor · Boss-Uptimes");
        expect(html).toContain("Raid › Tode · Log-Prüfung");
        expect(html).toContain("data-show=\"view-bosse\"");
        // no avoidable damage measured: the card counts deaths, the validation gives no verdict
        expect(html).toContain("keine Anforderungen hinterlegt");
        expect(html).not.toMatch(/Anforderungen? offen|Nahkampf/);
        expect(html).not.toMatch(/Consumables · Buffs|vermeidbar|Totem/i);
        expect(html).not.toMatch(TBC_WORDS);
        expect(html).not.toMatch(/Keine Daten|undefined|NaN/);
    });

    it("leaves the boss table's columns out whose analyzers Forever does not run", async () => {
        const html = renderReportPage(await build(), LEAD, { ansicht: "klassisch" });
        const head = html.match(/<table class="idx boss-table"><thead><tr>(.*?)<\/tr><\/thead>/)[1];
        expect(head).toBe("<th>Boss</th><th>Kampf</th><th>Tode</th><th></th>");
        const row = html.match(/<tbody><tr data-boss-open="[^"]+">(.*?)<\/tr>/)[1];
        expect(row.match(/<td/g)).toHaveLength(4);
    });

    it("counts a raider's deaths on the player page like the raider card does: boss and trash", async () => {
        const report = await build();
        const rows = report.rpb.damage.players.filter((r) => r.deaths > 0);
        expect(rows.length).toBeGreaterThan(0);
        for (const r of rows) {
            const html = renderPlayerPage(report, report.roster.findIndex((p) => p.name === r.name), LEAD, { ansicht: "klassisch" });
            expect(html).toContain("Tode in allen Kämpfen, Boss und Trash");
            expect(html).not.toContain("Tode in allen Boss-Kämpfen");
        }
    });

    it("renders every raider's page without empty parts or TBC's words", async () => {
        const report = await build();
        for (let i = 0; i < report.roster.length; i++) {
            const html = shown(renderPlayerPage(report, i, LEAD));
            expect(html).toContain(report.roster[i].name);
            expect(html).not.toContain("Consumables · Buffs");
            expect(html).not.toMatch(/vermeidbar|Totem/i);
            expect(html).not.toMatch(TBC_WORDS);
            expect(html).not.toMatch(/Keine Daten|undefined|NaN/);
        }
    });

    it("says where to opt the key in when the Forever API refuses it, instead of a broken link", async () => {
        mockClient.getFights.mockRejectedValue(keyNotOptedInError());
        const error = await buildReport(LINK, { versionId: "forever" }).catch((e) => e);
        expect(error).toBeInstanceOf(ReportError);
        expect(error.apiClosed).toBeUndefined();
        expect(error.message).toBe("Warcraft Logs nimmt den API-Schlüssel hier noch nicht an: Schlüssel auf forever.warcraftlogs.com/profile freischalten (neue API-Ratenlimits).");
    });
});
