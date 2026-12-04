// WarcraftLogs: real static parseReportId behaviour, mocked instance API calls.
jest.mock("../../../src/classes/warcraftlogs.js", () => {
    const getFights = jest.fn();
    const getCasts = jest.fn();
    const WarcraftLogs = jest.fn().mockImplementation(() => ({ getFights, getCasts }));
    WarcraftLogs.parseReportId = jest.fn((input) => (input ? "REPORTID" : ""));
    WarcraftLogs.__getFights = getFights;
    WarcraftLogs.__getCasts = getCasts;
    return WarcraftLogs;
});
jest.mock("../../../src/stores/loot/reportStore.js");
jest.mock("../../../src/utils/discord/reply.js");
jest.mock("../../../src/utils/logcheck/gear/gearIssues.js");
jest.mock("../../../src/utils/logcheck/consumables/consumables.js");
jest.mock("../../../src/utils/logcheck/consumables/shadowResi.js");
jest.mock("../../../src/utils/logcheck/consumables/drums.js");
jest.mock("../../../src/utils/logcheck/consumables/potions.js");
jest.mock("../../../src/utils/logcheck/buffs/sunder.js");
jest.mock("../../../src/utils/logcheck/buffs/bossUptimes.js");
jest.mock("../../../src/utils/logcheck/common.js");

const command = require("../../../src/commands/logcheck/logcheck.js");
const WarcraftLogs = require("../../../src/classes/warcraftlogs.js");
const { saveReport } = require("../../../src/stores/loot/reportStore.js");
const { botEditReply } = require("../../../src/utils/discord/reply.js");
const { buildGearIssues } = require("../../../src/utils/logcheck/gear/gearIssues.js");
const { analyzeConsumables } = require("../../../src/utils/logcheck/consumables/consumables.js");
const { analyzeShadowResi } = require("../../../src/utils/logcheck/consumables/shadowResi.js");
const { analyzeDrums } = require("../../../src/utils/logcheck/consumables/drums.js");
const { analyzePotions, potionsByName } = require("../../../src/utils/logcheck/consumables/potions.js");
const { analyzeSunder } = require("../../../src/utils/logcheck/buffs/sunder.js");
const { analyzeBossUptimes } = require("../../../src/utils/logcheck/buffs/bossUptimes.js");
const { selectPlayers } = require("../../../src/utils/logcheck/common.js");
const { mockInteraction } = require("../../helpers/mockInteraction.js");
const { cardText, cardControls } = require("../../helpers/cardText.js");
const { saveConfig } = require("../../../src/stores/settings/configStore.js");

function primeAnalyzers() {
    // buildGearIssues / selectPlayers / potionsByName results are used unguarded,
    // so they must return sensible shapes; the async analyzers may return null.
    buildGearIssues.mockReturnValue([]);
    selectPlayers.mockReturnValue([]);
    potionsByName.mockReturnValue({});
    analyzeConsumables.mockResolvedValue(null);
    analyzeShadowResi.mockReturnValue(null);
    analyzeDrums.mockResolvedValue(null);
    analyzePotions.mockResolvedValue(null);
    analyzeSunder.mockResolvedValue(null);
    analyzeBossUptimes.mockResolvedValue(null);
    saveReport.mockReturnValue("abc123");
    WarcraftLogs.__getFights.mockResolvedValue({
        title: "My Raid",
        zoneName: "AQ40",
        start: Date.now(),
        end: 1000,
        // a raid that got to the end: a log without a kill is refused as still running
        fights: [{ id: 1, boss: 709, name: "C'Thun", kill: true }],
    });
    WarcraftLogs.__getCasts.mockResolvedValue({});
}

describe("commands/logcheck/logcheck", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        WarcraftLogs.parseReportId.mockImplementation((input) => (input ? "REPORTID" : ""));
        primeAnalyzers();
    });

    it("exports the command contract with the correct name", () => {
        expect(command.name).toBe("logcheck");
        expect(typeof command.description).toBe("string");
        expect(typeof command.execute).toBe("function");
    });

    it("replies with an error when the report id cannot be parsed", async () => {
        const interaction = mockInteraction({ options: { link: "https://fresh.warcraftlogs.com/reports/" } });

        await command.execute(interaction);

        // buildReport validates the link and throws a ReportError, which the
        // command surfaces via botEditReply after deferring.
        expect(interaction.deferReply).toHaveBeenCalled();
        expect(botEditReply).toHaveBeenCalledWith(
            interaction,
            "Fehler",
            expect.stringContaining("Report-ID")
        );
    });

    it("builds the report, saves it, and replies with the result url", async () => {
        const interaction = mockInteraction({
            options: { link: "https://classic.warcraftlogs.com/reports/xyz" },
        });

        await command.execute(interaction);

        expect(interaction.deferReply).toHaveBeenCalledTimes(1);
        expect(saveReport).toHaveBeenCalledTimes(1);
        expect(saveReport.mock.calls[0][0]).toMatchObject({
            title: "My Raid",
            reportId: "xyz",
            // the host the link was posted with stays the report's link (#746)
            reportUrl: "https://classic.warcraftlogs.com/reports/xyz",
            versionId: "tbc",
        });

        expect(botEditReply).toHaveBeenCalledTimes(1);
        const [, title, message] = botEditReply.mock.calls[0];
        expect(title).toBe("Log-Check: My Raid");
        expect(message).toContain("/r/abc123");
        expect(message).toContain("Auswertung");
    });

    it("reports an error when the report cannot be loaded", async () => {
        WarcraftLogs.__getFights.mockRejectedValueOnce(new Error("boom"));
        const interaction = mockInteraction({
            options: { link: "https://classic.warcraftlogs.com/reports/xyz" },
        });

        await command.execute(interaction);

        expect(interaction.deferReply).toHaveBeenCalledTimes(1);
        expect(saveReport).not.toHaveBeenCalled();
        expect(botEditReply).toHaveBeenCalledWith(
            interaction,
            "Fehler",
            expect.stringContaining("Report konnte nicht geladen werden")
        );
    });

    describe("a log whose version Warcraft Logs does not give out over its API", () => {
        const closed = () => Object.assign(new Error("Request failed with status code 404"), { response: { status: 404, data: { message: "" } } });
        beforeEach(() => {
            saveConfig({ versionSettings: { forever: { wclUrlTemplate: "https://forever.warcraftlogs.com/character/{char}" } } });
            WarcraftLogs.__getFights.mockRejectedValueOnce(closed());
        });

        it.each([
            ["de", "Warcraft Logs gibt Logs von WoW Forever noch nicht über die Schnittstelle heraus."],
            ["en-US", "Warcraft Logs does not give out logs from WoW Forever over its interface yet."],
        ])("says so instead of a 404 (%s)", async (locale, expected) => {
            const interaction = mockInteraction({ options: { link: "https://forever.warcraftlogs.com/reports/xyz" } });
            interaction.locale = locale;

            await command.execute(interaction);

            expect(saveReport).not.toHaveBeenCalled();
            expect(botEditReply).not.toHaveBeenCalled();
            const text = cardText(interaction.editReply.mock.calls[0][0]);
            expect(text).toContain(expected);
            expect(text).not.toContain("404");
        });
    });

    describe("a log of a version the log check does not read (#746)", () => {
        beforeEach(() => {
            saveConfig({ versionSettings: { forever: { wclUrlTemplate: "https://forever.warcraftlogs.com/character/{region}/{realm}/{char}", disabled: ["logcheck"] } } });
        });

        it("refuses it clearly, in German by default, without asking Warcraft Logs", async () => {
            const interaction = mockInteraction({ options: { link: "https://forever.warcraftlogs.com/reports/xyz" } });

            await command.execute(interaction);

            expect(WarcraftLogs).not.toHaveBeenCalled();
            expect(saveReport).not.toHaveBeenCalled();
            expect(botEditReply).not.toHaveBeenCalled();
            const text = cardText(interaction.editReply.mock.calls[0][0]);
            expect(text).toContain("Noch keine Auswertung");
            expect(text).toContain("Logs von WoW Forever werden noch nicht ausgewertet.");
            expect(text).not.toContain("404");
        });

        it("in the language of the reader", async () => {
            const interaction = mockInteraction({ options: { link: "https://forever.warcraftlogs.com/reports/xyz" } });
            interaction.locale = "en-US";

            await command.execute(interaction);

            expect(cardText(interaction.editReply.mock.calls[0][0])).toContain("Logs from WoW Forever are not evaluated yet.");
        });

        it("puts the host of the link on the button of a raid still running", async () => {
            WarcraftLogs.__getFights.mockResolvedValue({
                title: "BT", start: 0, end: 10, fights: [{ id: 1, boss: 601, name: "High Warlord Naj'entus", kill: true }],
            });
            const interaction = mockInteraction({ options: { link: "https://fresh.warcraftlogs.com/reports/xyz" } });

            await command.execute(interaction);

            const ids = cardControls(interaction.editReply.mock.calls[0][0]).map((c) => c.custom_id);
            expect(ids).toEqual(["logcheck-force:id:xyz:all:fresh.warcraftlogs.com"]);
        });
    });
});
