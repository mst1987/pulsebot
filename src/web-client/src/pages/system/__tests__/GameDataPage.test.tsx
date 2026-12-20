// System › Spieldaten (docs/game-data-watch.md): the newest report as the main
// element, "Jetzt prüfen" with its states, the report channel, older reports,
// and the page while the API is missing.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../../../api";
import type { DiscordServersData } from "../../../api";
import { renderPage } from "../../../test/render";
import { switchLang } from "../../../test/i18n";
import { gameDataReport, gameDataView, quietReport } from "../../../test/gameDataFixtures";
import GameDataPage from "../GameDataPage";

vi.mock("../../../api", async (orig) => ({
    ...(await orig<typeof import("../../../api")>()),
    getGameData: vi.fn(),
    runGameData: vi.fn(),
    saveGameDataChannel: vi.fn(),
    getDiscordServers: vi.fn(),
}));

function servers(guilds: DiscordServersData["guilds"]): DiscordServersData {
    return { discordServers: { servers: [], links: [] }, channels: {}, servers: [], guilds, versions: [] } as unknown as DiscordServersData;
}

const ONE_GUILD = servers([
    { id: "10001", name: "Pulse", lang: "de", channels: [
        { id: "700000000000000001", name: "admin-log", category: "Orga" },
        { id: "700000000000000002", name: "spieldaten", category: "Orga" },
    ] },
] as DiscordServersData["guilds"]);

const render = () => renderPage(<GameDataPage />, { route: "/system/spieldaten" });

beforeEach(() => {
    localStorage.clear();
    vi.mocked(api.getGameData).mockReset();
    vi.mocked(api.runGameData).mockReset();
    vi.mocked(api.saveGameDataChannel).mockReset();
    vi.mocked(api.getDiscordServers).mockResolvedValue(ONE_GUILD);
});

describe("Spieldaten: der neueste Bericht", () => {
    it("shows the sources with their status in words and the hits by area", async () => {
        vi.mocked(api.getGameData).mockResolvedValue(gameDataView());
        render();
        expect(await screen.findByRole("heading", { name: /Bericht vom/ })).toBeInTheDocument();
        // summary next to the heading: every figure with its word
        const fig = document.querySelector(".sy-gd-main .sy-gd-fig") as HTMLElement;
        expect(fig.textContent).toContain("1 Fehler · 7 Treffer · 4 Punkte ohne Bezug · 1 neue Version · 1 offener PR");
        // only the error figure is red, the rest stays neutral; the post reached Discord
        expect(fig.querySelector(".sy-gd-bad")?.textContent).toBe("1 Fehler");
        expect(fig.textContent).not.toContain("nicht in Discord angekommen");

        const table = document.querySelector(".sy-gd-sources") as HTMLElement;
        const rows = within(table).getAllByRole("row").slice(1).map((r) => r.textContent);
        expect(rows[0]).toContain("Forever-Hotfixes");
        expect(rows[0]).toContain("neu");
        expect(rows[3]).toContain("Wowhead-BiS");
        expect(rows[3]).toContain("Fehler");
        expect(rows[3]).toContain("HTTP 503");
        expect(within(table).getByText("Fehler")).toHaveClass("sy-gd-bad");

        const areas = [...document.querySelectorAll(".sy-gd-area-head")].map((h) => h.textContent);
        expect(areas).toHaveLength(5);
        expect(areas[0]).toBe("Raidplan-Katalog4 Treffer");
        expect(areas[1]).toBe("Raidvorbereitung / Gearcheck1 Treffer");
        expect(screen.getByText("Lunar Mark trifft jetzt nur noch drei Spieler.")).toBeInTheDocument();
        expect(screen.getByText("Items: Elixiere halten jetzt 2 Stunden statt 1 Stunde.")).toBeInTheDocument();
        expect(screen.getByText("Items: Die Beute von Tier 6 wurde verbessert.")).toBeInTheDocument();
        // the "other" lines are only counted, never listed
        expect(screen.queryByText("Quests: Ein Questtext wurde korrigiert.")).not.toBeInTheDocument();
        expect(screen.getByText("Sonstiges: 4 Punkte ohne Bezug zu unseren Daten")).toBeInTheDocument();
        // each hit links its hotfix day
        const origin = screen.getAllByText(/Forever-Hotfixes/, { selector: ".sy-gd-origin" })[0];
        expect(origin.closest("a")).toHaveAttribute("href", "https://example.test/hotfix-18");
    });

    it("names the wowsims version behind and the open data PR", async () => {
        vi.mocked(api.getGameData).mockResolvedValue(gameDataView());
        render();
        const facts = await screen.findByText("Versionen");
        const dl = facts.closest("dl") as HTMLElement;
        expect(within(dl).getByText("v0.0.126")).toBeInTheDocument();
        expect(within(dl).getByText("v0.0.158")).toHaveClass("sy-gd-new");
        expect(within(dl).getByText("neuer")).toBeInTheDocument();
        expect(within(dl).getByText("1 offener Daten-PR")).toBeInTheDocument();
        expect(within(dl).getByText("#1210").closest("a")).toHaveAttribute("href", "https://example.test/pull/1210");
    });

    it("sorts the sources by status, errors first", async () => {
        vi.mocked(api.getGameData).mockResolvedValue(gameDataView());
        render();
        await screen.findByRole("heading", { name: /Bericht vom/ });
        await userEvent.click(screen.getByRole("button", { name: /Stand/ }));
        const table = document.querySelector(".sy-gd-sources") as HTMLElement;
        const first = within(table).getAllByRole("row")[1];
        expect(first).toHaveTextContent("Wowhead-BiS");
    });

    it("names the worked-in day of each source, the current one before the report's", async () => {
        vi.mocked(api.getGameData).mockResolvedValue(gameDataView());
        render();
        await screen.findByRole("heading", { name: /Bericht vom/ });
        const table = document.querySelector(".sy-gd-sources") as HTMLElement;
        expect(within(table).getByRole("button", { name: /Eingearbeitet bis/ })).toBeInTheDocument();
        const rows = within(table).getAllByRole("row").slice(1);
        expect(rows[0]).toHaveTextContent("18.12.2026");
        expect(rows[1]).toHaveTextContent("TBC-Blue-Tracker");
        expect(rows[1]).toHaveTextContent("16.12.2026");
        expect(rows[2].querySelector(".sy-gd-processed")).toHaveTextContent("–");
    });

    it("leaves the worked-in column out when no source has a day", async () => {
        vi.mocked(api.getGameData).mockResolvedValue(gameDataView({
            processedThrough: {}, reports: [gameDataReport({ processedThrough: undefined })],
        }));
        render();
        await screen.findByRole("heading", { name: /Bericht vom/ });
        expect(screen.queryByText("Eingearbeitet bis")).not.toBeInTheDocument();
    });

    it("says when the report did not reach Discord", async () => {
        vi.mocked(api.getGameData).mockResolvedValue(gameDataView({ reports: [gameDataReport({ posted: false })] }));
        render();
        await screen.findByRole("heading", { name: /Bericht vom/ });
        const hint = screen.getByText("nicht in Discord angekommen");
        expect(hint).toHaveClass("sy-gd-bad");
        expect(hint.getAttribute("data-tip")).toMatch(/fehlgeschlagen/);
    });

    it("shows the description of a blue post under its title", async () => {
        vi.mocked(api.getGameData).mockResolvedValue(gameDataView());
        render();
        expect(await screen.findByText("Sunwell Plateau Gates Open")).toBeInTheDocument();
        expect(screen.getByText("The first wing opens with the weekly reset.")).toHaveClass("sy-gd-desc");
    });

    it("lists the raid plan hits by instance and boss, all open when few", async () => {
        vi.mocked(api.getGameData).mockResolvedValue(gameDataView());
        render();
        expect(await screen.findByRole("heading", { name: /Black Temple/ })).toHaveTextContent("Black Temple4 Treffer");
        const bosses = [...document.querySelectorAll<HTMLButtonElement>(".sy-gd-boss")];
        expect(bosses.map((b) => b.textContent)).toEqual(["Illidan Stormrage2 Treffer", "allgemein1 Treffer", "Gurtogg Bloodboil1 Treffer"]);
        expect(bosses.every((b) => b.getAttribute("aria-expanded") === "true")).toBe(true);
        expect(screen.getByText("Trash vor dem Rat respawnt nicht mehr.")).toBeInTheDocument();
    });

    it("folds the bosses away when there are many hits, one click opens one", async () => {
        const lines = Array.from({ length: 12 }, (_, i) => `Black Temple – Illidan Stormrage: Zeile ${i + 1}.`);
        const report = gameDataReport({
            items: [{
                source: "forever-hotfixes", date: "2026-12-18", title: "Hotfixes", url: "", otherCount: 0,
                areas: [{ area: "raidplan", lines, groups: [{ raid: "Black Temple", count: 12, bosses: [{ boss: "Illidan Stormrage", count: 12 }] }] }],
            }],
        });
        vi.mocked(api.getGameData).mockResolvedValue(gameDataView({ reports: [report] }));
        render();
        const boss = await screen.findByRole("button", { name: /Illidan Stormrage/ });
        expect(boss).toHaveAttribute("aria-expanded", "false");
        expect(screen.queryByText("Zeile 1.")).not.toBeInTheDocument();
        await userEvent.click(boss);
        expect(boss).toHaveAttribute("aria-expanded", "true");
        expect(screen.getByText("Zeile 12.")).toBeInTheDocument();
    });

    it("shows the last and the next run, and the schedule in the head", async () => {
        vi.mocked(api.getGameData).mockResolvedValue(gameDataView());
        render();
        expect(await screen.findByText("Täglich 07:00 Europe/Berlin")).toBeInTheDocument();
        expect(screen.getByText("Letzter Lauf")).toBeInTheDocument();
        expect(screen.getByText("Nächster Lauf")).toBeInTheDocument();
    });

    it("says there is no schedule on an instance without one", async () => {
        vi.mocked(api.getGameData).mockResolvedValue(gameDataView({ nextRun: null, lastRun: null, reports: [] }));
        render();
        expect(await screen.findByText("kein Takt")).toBeInTheDocument();
        expect(screen.getByText("noch nie")).toBeInTheDocument();
        expect(screen.getByText("Noch kein Lauf. „Jetzt prüfen“ startet den ersten.")).toBeInTheDocument();
    });
});

describe("Spieldaten: ältere Berichte", () => {
    it("lists them in one line each and opens one at a time", async () => {
        vi.mocked(api.getGameData).mockResolvedValue(gameDataView({
            reports: [gameDataReport(), quietReport("gd-20261218060000", "2026-12-18T06:00:00Z"), gameDataReport({ id: "gd-20261217060000", at: "2026-12-17T06:00:00Z", trigger: "manual" })],
        }));
        render();
        expect(await screen.findByRole("heading", { name: "2 ältere Berichte" })).toBeInTheDocument();
        const rows = document.querySelectorAll<HTMLButtonElement>(".sy-gd-older-row");
        expect(rows).toHaveLength(2);
        expect(rows[0]).toHaveTextContent("nichts Neues");
        expect(rows[1]).toHaveTextContent("von Hand");
        expect(rows[1]).toHaveAttribute("aria-expanded", "false");

        await userEvent.click(rows[1]);
        expect(rows[1]).toHaveAttribute("aria-expanded", "true");
        expect(document.querySelectorAll(".sy-gd-sources")).toHaveLength(2);
        await userEvent.click(rows[0]);
        expect(rows[1]).toHaveAttribute("aria-expanded", "false");
        expect(rows[0]).toHaveAttribute("aria-expanded", "true");
    });
});

describe("Spieldaten: Jetzt prüfen", () => {
    it("shows the run going and then done, with the new report", async () => {
        vi.mocked(api.getGameData).mockResolvedValue(gameDataView({ reports: [] }));
        let finish: (v: api.GameDataRunResult) => void = () => undefined;
        vi.mocked(api.runGameData).mockReturnValue(new Promise((res) => { finish = res; }));
        render();
        await userEvent.click(await screen.findByRole("button", { name: /Jetzt prüfen/ }));
        expect(screen.getByText("läuft …")).toBeInTheDocument();

        finish({ busy: false, view: gameDataView({ reports: [gameDataReport({ trigger: "manual" })] }) });
        expect(await screen.findByText("fertig")).toBeInTheDocument();
        expect(screen.getByRole("heading", { name: /Bericht vom/ })).toHaveTextContent("von Hand");
        expect(screen.queryByText(/Noch kein Lauf/)).not.toBeInTheDocument();
    });

    it("says a run is already going on 409", async () => {
        vi.mocked(api.getGameData).mockResolvedValue(gameDataView());
        vi.mocked(api.runGameData).mockResolvedValue({ busy: true });
        render();
        await userEvent.click(await screen.findByRole("button", { name: /Jetzt prüfen/ }));
        expect(await screen.findByText("läuft schon")).toBeInTheDocument();
        expect(screen.queryByText("fertig")).not.toBeInTheDocument();
    });

    it("shows a failed run in words", async () => {
        vi.mocked(api.getGameData).mockResolvedValue(gameDataView());
        vi.mocked(api.runGameData).mockRejectedValue({ code: "http_500", message: "HTTP 500" });
        render();
        await userEvent.click(await screen.findByRole("button", { name: /Jetzt prüfen/ }));
        expect(await screen.findByText("Fehlgeschlagen: HTTP 500")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: /Jetzt prüfen/ })).toBeEnabled();
    });
});

describe("Spieldaten: Kanal für den Bericht", () => {
    it("picks a channel from the list and saves it at once", async () => {
        vi.mocked(api.getGameData).mockResolvedValue(gameDataView());
        vi.mocked(api.saveGameDataChannel).mockResolvedValue(gameDataView({ channelId: "700000000000000002" }));
        render();
        const select = await screen.findByLabelText("Bericht in") as HTMLSelectElement;
        expect(select.value).toBe("700000000000000001");
        await userEvent.selectOptions(select, "700000000000000002");
        expect(api.saveGameDataChannel).toHaveBeenCalledWith("700000000000000002");
        expect(await screen.findByText("gespeichert")).toBeInTheDocument();
        expect(select.value).toBe("700000000000000002");
    });

    it("saves null for web only", async () => {
        vi.mocked(api.getGameData).mockResolvedValue(gameDataView());
        vi.mocked(api.saveGameDataChannel).mockResolvedValue(gameDataView({ channelId: null }));
        render();
        const select = await screen.findByLabelText("Bericht in");
        await userEvent.selectOptions(select, "");
        expect(api.saveGameDataChannel).toHaveBeenCalledWith(null);
        expect(screen.getByRole("option", { name: "nur hier im Web" })).toBeInTheDocument();
    });

    it("names the server in the category when the bot is on several", async () => {
        vi.mocked(api.getGameData).mockResolvedValue(gameDataView());
        vi.mocked(api.getDiscordServers).mockResolvedValue(servers([
            { id: "1", name: "Pulse", lang: "de", channels: [{ id: "700000000000000001", name: "admin-log", category: "Orga" }] },
            { id: "2", name: "PuGs", lang: "en", channels: [{ id: "9", name: "logs", category: "" }] },
        ] as DiscordServersData["guilds"]));
        render();
        await screen.findByLabelText("Bericht in");
        const groups = [...document.querySelectorAll("#sy-gd-channel optgroup")].map((g) => g.getAttribute("label"));
        expect(groups.join("|")).toContain("Pulse · Orga");
        expect(groups.join("|")).toContain("PuGs");
    });

    it("saves a typed ID only when the field is left, without a channel list", async () => {
        vi.mocked(api.getGameData).mockResolvedValue(gameDataView({ channelId: null }));
        vi.mocked(api.getDiscordServers).mockResolvedValue(servers([]));
        vi.mocked(api.saveGameDataChannel).mockResolvedValue(gameDataView({ channelId: "123" }));
        render();
        const input = await screen.findByLabelText("Bericht in");
        await userEvent.type(input, "123");
        expect(api.saveGameDataChannel).not.toHaveBeenCalled();
        fireEvent.blur(input);
        await waitFor(() => expect(api.saveGameDataChannel).toHaveBeenCalledTimes(1));
        expect(api.saveGameDataChannel).toHaveBeenCalledWith("123");
    });

    it("shows a failed save in words", async () => {
        vi.mocked(api.getGameData).mockResolvedValue(gameDataView());
        vi.mocked(api.saveGameDataChannel).mockRejectedValue({ code: "invalid", message: "Kanal unbekannt" });
        render();
        await userEvent.selectOptions(await screen.findByLabelText("Bericht in"), "700000000000000002");
        expect(await screen.findByText("Nicht gespeichert: Kanal unbekannt")).toBeInTheDocument();
    });
});

describe("Spieldaten: ohne API", () => {
    it("says the check is not set up when the route is missing", async () => {
        vi.mocked(api.getGameData).mockRejectedValue({ code: "not_found", message: "Not found" });
        render();
        expect(await screen.findByText("Die Spieldaten-Prüfung ist auf diesem Server noch nicht eingerichtet.")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: /Jetzt prüfen/ })).not.toBeInTheDocument();
    });

    it("treats a bare 404 the same", async () => {
        vi.mocked(api.getGameData).mockRejectedValue({ code: "http_404", message: "HTTP 404" });
        render();
        expect(await screen.findByText(/noch nicht eingerichtet/)).toBeInTheDocument();
    });

    it("shows any other error with its message", async () => {
        vi.mocked(api.getGameData).mockRejectedValue({ code: "forbidden", message: "Nur für Voll-Admins" });
        render();
        expect(await screen.findByText("Spieldaten nicht abrufbar: Nur für Voll-Admins")).toBeInTheDocument();
    });
});

describe("Spieldaten: English", () => {
    beforeEach(() => switchLang("en"));
    afterEach(() => switchLang("de"));

    it("shows the report in English", async () => {
        vi.mocked(api.getGameData).mockResolvedValue(gameDataView());
        vi.mocked(api.runGameData).mockResolvedValue({ busy: true });
        render();
        expect(await screen.findByRole("heading", { name: /Report of/ })).toBeInTheDocument();
        expect(screen.getByLabelText("Report to")).toBeInTheDocument();
        await userEvent.click(screen.getByRole("button", { name: /Check now/ }));
        expect(await screen.findByText("already running")).toBeInTheDocument();
        expect(screen.getByRole("heading", { name: "1 older report" })).toBeInTheDocument();
    });
});
