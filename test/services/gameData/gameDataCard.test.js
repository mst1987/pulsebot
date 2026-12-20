// The daily Discord card of the game-data watch: per area the first three lines and "... und N weitere", the
// sources with their state, "Keine neuen ..." on a quiet day, link buttons to the web page and the open data PRs,
// and no post without a channel.
jest.mock("../../../src/stores/settings/configStore", () => ({ getConfig: jest.fn(() => ({ gameDataChannelId: "" })) }));
jest.mock("../../../src/services/discord/discord", () => ({ postPayload: jest.fn(async () => ({ id: "m1" })) }));
const { getConfig } = require("../../../src/stores/settings/configStore");
const discord = require("../../../src/services/discord/discord");
const { buildCard, postReport } = require("../../../src/services/gameData/gameDataCard");
const { asEmbed, cardTexts, cardButtons } = require("../../helpers/card");

const BASE = "https://bot.example";
const sources = (status = "ok") => [
    { id: "forever-hotfixes", status, detail: status === "changed" ? "1 Abschnitt mit 5 neuen Zeilen" : "Keine Änderung", url: "u" },
    { id: "wowhead-bis", status: "unchecked", detail: "Guides nicht lesbar", url: "u" },
];
const report = (over = {}) => ({
    id: "gd-1", at: "2026-12-20T06:00:00.000Z", trigger: "schedule", quiet: true,
    sources: sources(), items: [], versions: [], openPrs: [], ...over,
});

describe("buildCard", () => {
    it("says 'Keine neuen ...' on a quiet day and still lists the sources", () => {
        const payload = buildCard(report(), { baseUrl: BASE });
        const e = asEmbed(payload);
        expect(e.title).toBe("Keine neuen Spieldaten-Änderungen");
        expect(e.text).toContain("Forever-Hotfixes: ok – Keine Änderung");
        expect(e.text).toContain("Wowhead-BiS: nicht prüfbar – Guides nicht lesbar");
        expect(e.footer.text).toBe("Stand 20.12.2026 07:00");
        expect(cardButtons(payload)).toEqual([expect.objectContaining({ label: "Im Web öffnen", url: `${BASE}/system/spieldaten` })]);
    });

    it("shows three lines per area and '... und N weitere', over every item", () => {
        const lines = ["Lunar Mark hits 3 targets.", "Ruination deals less damage.", "Trash respawns slower.", "Fix four.", "Fix five."];
        const payload = buildCard(report({
            quiet: false,
            trigger: "manual",
            sources: sources("changed"),
            items: [
                { source: "forever-hotfixes", date: "2026-12-18", title: "Hotfixes", url: "u", areas: [{ area: "raidplan", lines: lines.slice(0, 2) }, { area: "raidprep", lines: ["Elixirs last 1 hour."] }], otherCount: 4 },
                { source: "forever-hotfixes", date: "2026-12-17", title: "Hotfixes", url: "u", areas: [{ area: "raidplan", lines: lines.slice(2) }], otherCount: 2 },
            ],
            openPrs: [{ number: 12, title: "Spieldaten: Elixiere", url: "https://github.com/mst1987/pulsebot/pull/12" }],
        }), { baseUrl: BASE });
        const text = cardTexts(payload).join("\n");
        expect(asEmbed(payload).title).toBe("Neue Spieldaten-Änderungen");
        expect(text).toContain("**Raidplan** · 5 Treffer\n- Lunar Mark hits 3 targets.\n- Ruination deals less damage.\n- Trash respawns slower.\n… und 2 weitere");
        expect(text).not.toContain("Fix four.");
        expect(text).toContain("**Raidvorbereitung** · 1 Treffer\n- Elixirs last 1 hour.");
        expect(text.indexOf("Raidplan")).toBeLessThan(text.indexOf("Raidvorbereitung"));
        expect(asEmbed(payload).footer.text).toBe("Stand 20.12.2026 07:00 · von Hand gestartet · 6 neue Zeilen ohne Bezug");
        expect(cardButtons(payload).map((b) => b.label)).toEqual(["Im Web öffnen", "PR #12"]);
        expect(cardButtons(payload)[1].url).toBe("https://github.com/mst1987/pulsebot/pull/12");
    });

    it("shortens very long lines", () => {
        const long = "A".repeat(400);
        const text = cardTexts(buildCard(report({ quiet: false, items: [{ areas: [{ area: "gearfinder", lines: [long] }], otherCount: 0 }] }), { baseUrl: BASE })).join("\n");
        expect(text).toContain(`- ${"A".repeat(219)}…`);
        expect(text).not.toContain("A".repeat(221));
    });

    it("titles a day with errors and no news", () => {
        const payload = buildCard(report({ quiet: false, sources: [{ id: "classic-hotfixes", status: "error", detail: "timeout", url: "u" }] }), { baseUrl: BASE });
        expect(asEmbed(payload).title).toBe("Spieldaten-Prüfung mit Fehlern");
        expect(asEmbed(payload).text).toContain("Classic-Hotfixes (TBC): Fehler – timeout");
    });

    it("leaves out the web button without a public URL and PR buttons without an https link", () => {
        const payload = buildCard(report({ openPrs: [{ number: 3, title: "x", url: "" }] }), { baseUrl: "" });
        expect(cardButtons(payload)).toEqual([]);
    });
});

describe("postReport", () => {
    it("posts nothing without a channel", async () => {
        getConfig.mockReturnValue({ gameDataChannelId: "" });
        expect(await postReport(report())).toBeNull();
        expect(discord.postPayload).not.toHaveBeenCalled();
    });

    it("posts the card to the configured channel", async () => {
        getConfig.mockReturnValue({ gameDataChannelId: " 123456789012345678 " });
        await postReport(report());
        expect(discord.postPayload).toHaveBeenCalledWith("123456789012345678", expect.objectContaining({ components: expect.any(Array) }));
    });
});
