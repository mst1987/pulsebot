// The sample of the game data check (docs/game-data-watch.md) the client is held
// to: the API form of the spec, filled like a real week in December 2026 -
// hotfixes from the 14th to the 18th, wowsims behind, one open data PR.
import type { GameDataReport, GameDataView } from "../api";

export const GD_NOW = Date.parse("2026-12-19T09:00:00Z");

export function gameDataReport(over: Partial<GameDataReport> = {}): GameDataReport {
    return {
        id: "r-2026-12-19",
        at: "2026-12-19T06:00:00Z",
        trigger: "schedule",
        quiet: false,
        sources: [
            { id: "forever-hotfixes", status: "changed", detail: "2 neue Abschnitte", url: "https://example.test/forever-hotfixes" },
            { id: "classic-hotfixes", status: "ok", detail: "", url: "https://example.test/classic-hotfixes" },
            { id: "wowsims", status: "changed", detail: "v0.0.158", url: "https://example.test/wowsims" },
            { id: "wowhead-bis", status: "error", detail: "HTTP 503", url: "https://example.test/wowhead-bis" },
            { id: "data-prs", status: "ok", detail: "1 offen", url: "https://example.test/data-prs" },
        ],
        items: [
            {
                source: "forever-hotfixes", date: "2026-12-18", title: "Hotfixes: 18. Dezember", url: "https://example.test/hotfix-18",
                areas: [
                    { area: "raidplan", lines: ["Lunar Mark trifft jetzt nur noch drei Spieler.", "Ruination verursacht 20 % weniger Schaden."] },
                    { area: "logcheck", lines: ["Ruination verursacht 20 % weniger Schaden."] },
                ],
                otherCount: 3,
            },
            {
                source: "forever-hotfixes", date: "2026-12-14", title: "Hotfixes: 14. Dezember", url: "https://example.test/hotfix-14",
                areas: [
                    { area: "raidprep", lines: ["Elixiere halten jetzt 2 Stunden statt 1 Stunde."] },
                    { area: "gearfinder", lines: ["Die Beute von Tier 6 wurde verbessert."] },
                    { area: "other", lines: ["Ein Questtext wurde korrigiert."] },
                ],
                otherCount: 1,
            },
        ],
        versions: [{ source: "wowsims", ours: "v0.0.126", latest: "v0.0.158", url: "https://example.test/wowsims/releases" }],
        openPrs: [{ number: 1210, title: "Daten: Forever-Items neu erzeugt", url: "https://example.test/pull/1210" }],
        ...over,
    };
}

export function quietReport(id: string, at: string): GameDataReport {
    return {
        id, at, trigger: "schedule", quiet: true,
        sources: [{ id: "forever-hotfixes", status: "ok", detail: "", url: "" }],
        items: [], versions: [], openPrs: [],
    };
}

export function gameDataView(over: Partial<GameDataView> = {}): GameDataView {
    return {
        lastRun: "2026-12-19T06:00:00Z",
        nextRun: "2026-12-20T06:00:00Z",
        channelId: "700000000000000001",
        schedule: "07:00 Europe/Berlin",
        reports: [gameDataReport(), quietReport("r-2026-12-18", "2026-12-18T06:00:00Z")],
        ...over,
    };
}
