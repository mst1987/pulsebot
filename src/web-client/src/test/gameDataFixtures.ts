// The sample of the game data check (docs/game-data-watch.md) the client is held
// to: the API form of the backend, filled like a real week in December 2026 -
// hotfixes from the 14th to the 18th (lines "<Instance> – <Boss>: <text>" with
// their raid-plan groups), one TBC blue tracker entry with a description,
// wowsims behind, one open data PR.
import type { GameDataReport, GameDataView } from "../api";

export const GD_NOW = Date.parse("2026-12-19T09:00:00Z");

export function gameDataReport(over: Partial<GameDataReport> = {}): GameDataReport {
    return {
        id: "gd-20261219060000",
        at: "2026-12-19T06:00:00Z",
        trigger: "schedule",
        quiet: false,
        posted: true,
        sources: [
            { id: "forever-hotfixes", status: "changed", detail: "2 neue Abschnitte", url: "https://example.test/forever-hotfixes" },
            { id: "classic-hotfixes", status: "changed", detail: "1 neuer Eintrag", url: "https://example.test/classic-hotfixes" },
            { id: "wowsims", status: "changed", detail: "v0.0.158", url: "https://example.test/wowsims" },
            { id: "wowhead-bis", status: "error", detail: "HTTP 503", url: "https://example.test/wowhead-bis" },
            { id: "data-prs", status: "ok", detail: "1 offen", url: "https://example.test/data-prs" },
        ],
        items: [
            {
                source: "forever-hotfixes", date: "2026-12-18", title: "Hotfixes: 18. Dezember", url: "https://example.test/hotfix-18",
                areas: [
                    {
                        area: "raidplan",
                        lines: [
                            "Black Temple – Illidan Stormrage: Lunar Mark trifft jetzt nur noch drei Spieler.",
                            "Black Temple – Illidan Stormrage: Flammen von Azzinoth halten kürzer.",
                            "Black Temple – Gurtogg Bloodboil: Ruination verursacht 20 % weniger Schaden.",
                            "Black Temple: Trash vor dem Rat respawnt nicht mehr.",
                        ],
                        groups: [{
                            raid: "Black Temple", count: 4,
                            bosses: [{ boss: "Illidan Stormrage", count: 2 }, { boss: "Gurtogg Bloodboil", count: 1 }, { boss: "", count: 1 }],
                        }],
                    },
                    { area: "logcheck", lines: ["Black Temple – Gurtogg Bloodboil: Ruination verursacht 20 % weniger Schaden."] },
                ],
                otherCount: 3,
            },
            {
                source: "forever-hotfixes", date: "2026-12-14", title: "Hotfixes: 14. Dezember", url: "https://example.test/hotfix-14",
                areas: [
                    { area: "raidprep", lines: ["Items: Elixiere halten jetzt 2 Stunden statt 1 Stunde."] },
                    { area: "gearfinder", lines: ["Items: Die Beute von Tier 6 wurde verbessert."] },
                    { area: "other", lines: ["Quests: Ein Questtext wurde korrigiert."] },
                ],
                otherCount: 1,
            },
            {
                source: "classic-hotfixes", date: "2026-12-17", title: "Sunwell Plateau Gates Open",
                description: "The first wing opens with the weekly reset.",
                url: "https://example.test/blue-17",
                areas: [{ area: "phase", lines: ["Sunwell Plateau Gates Open – The first wing opens with the weekly reset."] }],
                otherCount: 0,
            },
        ],
        versions: [{ source: "wowsims", ours: "v0.0.126", latest: "v0.0.158", url: "https://example.test/wowsims/releases" }],
        openPrs: [{ number: 1210, title: "Daten: Forever-Items neu erzeugt", url: "https://example.test/pull/1210" }],
        processedThrough: { "forever-hotfixes": "2026-12-14" },
        ...over,
    };
}

export function quietReport(id: string, at: string): GameDataReport {
    return {
        id, at, trigger: "schedule", quiet: true, posted: null,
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
        processedThrough: { "forever-hotfixes": "2026-12-18", "classic-hotfixes": "2026-12-16" },
        reports: [gameDataReport(), quietReport("gd-20261218060000", "2026-12-18T06:00:00Z")],
        ...over,
    };
}
