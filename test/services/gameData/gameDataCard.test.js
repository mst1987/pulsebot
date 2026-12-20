// The daily Discord card of the game-data watch: the sources first with their state (a failed one in the title,
// never cut off), per area the first three lines and "... und N weitere", the raid plan bundled per instance and
// boss, Blizzard's text escaped, "Keine neuen ..." on a quiet day, link buttons to the web page and the open data
// PRs, and no post without a channel.
jest.mock("../../../src/stores/settings/configStore", () => ({ getConfig: jest.fn(() => ({ gameDataChannelId: "" })) }));
jest.mock("../../../src/services/discord/discord", () => ({ postPayload: jest.fn(async () => ({ id: "m1" })) }));
const { getConfig } = require("../../../src/stores/settings/configStore");
const discord = require("../../../src/services/discord/discord");
const { buildCard, postReport, AREA_LABELS, LINE_MAX } = require("../../../src/services/gameData/gameDataCard");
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
    it("adds 'eingearbeitet bis' to the sources the routine has worked in", () => {
        const payload = buildCard(report({ processedThrough: { "forever-hotfixes": "2026-12-18", "wowhead-bis": "kaputt" } }), { baseUrl: BASE });
        const e = asEmbed(payload);
        expect(e.text).toContain("Forever-Hotfixes: ok – Keine Änderung, eingearbeitet bis 18.12.2026");
        expect(e.text).toContain("Wowhead-BiS: nicht prüfbar – Guides nicht lesbar\n");
    });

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
        expect(text).toContain(`- ${"A".repeat(LINE_MAX - 1)}…`);
        expect(text).not.toContain("A".repeat(LINE_MAX + 1));
    });

    it("names the failed source in the title of a day without news", () => {
        const payload = buildCard(report({ quiet: false, sources: [{ id: "classic-hotfixes", status: "error", detail: "timeout", url: "u" }] }), { baseUrl: BASE });
        expect(asEmbed(payload).title).toBe("Spieldaten-Prüfung: Quelle ausgefallen (TBC-Blue-Tracker)");
        expect(asEmbed(payload).text).toContain("TBC-Blue-Tracker: Fehler – timeout");
    });

    it("keeps a failed source in the card on a day with seven full areas", () => {
        const areas = Object.keys(AREA_LABELS).map((area) => ({ area, lines: Array.from({ length: 30 }, (_, i) => `${area} change ${i} ${"x".repeat(300)}`) }));
        const payload = buildCard(report({
            quiet: false,
            sources: [
                { id: "forever-hotfixes", status: "changed", detail: "3 Abschnitte mit 210 neuen Zeilen", url: "u" },
                { id: "classic-hotfixes", status: "error", detail: `HTTP 503 ${"y".repeat(500)}`, url: "u" },
            ],
            items: [{ source: "forever-hotfixes", date: "2026-12-18", areas, otherCount: 9 }],
        }), { baseUrl: BASE });
        const e = asEmbed(payload);
        const text = cardTexts(payload).join("\n");
        expect(e.title).toBe("Neue Spieldaten-Änderungen, Quelle ausgefallen (TBC-Blue-Tracker)");
        expect(text).toContain("TBC-Blue-Tracker: Fehler – HTTP 503");
        expect(text.indexOf("**Quellen**")).toBeLessThan(text.indexOf("**Raidplan**"));
        for (const label of Object.values(AREA_LABELS)) expect(text).toContain(`**${label}** · 30 Treffer`);
        expect(text.length).toBeLessThan(4000);
    });

    it("bundles the raid plan per instance and boss", () => {
        const groups = [
            { raid: "Hyjal Summit", count: 7, bosses: [{ boss: "Sylvestris", count: 3 }, { boss: "Anara Chillwind", count: 4 }] },
            { raid: "Karazhan", count: 1, bosses: [{ boss: "", count: 1 }] },
        ];
        const more = [{ raid: "Hyjal Summit", count: 2, bosses: [{ boss: "Anara Chillwind", count: 2 }] }];
        const lines = (n) => Array.from({ length: n }, (_, i) => `line ${i}`);
        const text = cardTexts(buildCard(report({
            quiet: false,
            items: [
                { areas: [{ area: "raidplan", lines: lines(8), groups }], otherCount: 0 },
                { areas: [{ area: "raidplan", lines: lines(2), groups: more }], otherCount: 0 },
            ],
        }), { baseUrl: BASE })).join("\n");
        expect(text).toContain("**Raidplan** · 10 Treffer\n- Hyjal Summit: Anara Chillwind 6, Sylvestris 3\n- Karazhan: allgemein 1");
        expect(text).not.toContain("line 0");
    });

    it("escapes Discord markdown in Blizzard's text", () => {
        const text = cardTexts(buildCard(report({
            quiet: false,
            sources: [{ id: "forever-hotfixes", status: "error", detail: "bad *html*", url: "u" }],
            items: [{ areas: [{ area: "raidprep", lines: ["Flask_of_Fortification now *stacks*", "# Heading", "[x](https://evil.example)"] }], otherCount: 0 }],
        }), { baseUrl: BASE })).join("\n");
        expect(text).toContain("- Flask\\_of\\_Fortification now \\*stacks\\*");
        expect(text).toContain("bad \\*html\\*");
        expect(text).toContain("- \\# Heading");
        expect(text).toContain("- \\[x](https://evil.example)");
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
