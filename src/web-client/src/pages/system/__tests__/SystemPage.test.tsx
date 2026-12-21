// The "Systemstatus" page (docs/system-status.md) as an admin sees it, one
// subject per tab: the verdict with the five tiles, the sortable table of the
// slowest requests, the processes (only when measured) and the disk, the
// backup, the uploads one kind at a time.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../../../api";
import type { BackupStatus } from "../../../api";
import SystemPage from "../SystemPage";
import { renderPage } from "../../../test/render";
import { switchLang } from "../../../test/i18n";
import { systemStatus } from "../SystemPage.fixture";
import { t } from "../../../i18n";

vi.mock("../../../api", async (orig) => ({
    ...(await orig<typeof import("../../../api")>()),
    getSystemStatus: vi.fn(),
    getBackupStatus: vi.fn(() => new Promise(() => undefined)),
    getForeverItems: vi.fn(() => new Promise(() => undefined)),
    getRaidArt: vi.fn(() => new Promise(() => undefined)),
}));

beforeEach(() => {
    vi.mocked(api.getSystemStatus).mockResolvedValue(systemStatus());
    vi.mocked(api.getBackupStatus).mockReturnValue(new Promise(() => undefined));
});

async function open() {
    renderPage(<SystemPage />, { route: "/system" });
    await screen.findByRole("heading", { level: 2 });
}

const tab = (name: string | RegExp) => screen.getByRole("tab", { name });
/** Opens the page on one tab, as a link to it does. */
async function openTab(id: string, text: string) {
    const view = renderPage(<SystemPage />, { route: `/system?tab=${id}` });
    await screen.findByText(text);
    return view;
}

const backup = (light: BackupStatus["light"]): BackupStatus => ({ now: 1, enabled: true, exists: true, light, count: 0, parts: [], snapshots: [] });

const table = () => screen.getByRole("table");
const routeOrder = () => within(table()).getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell")[0].textContent);

describe("SystemPage", () => {
    it("asks for the processes on opening and shows the calm verdict", async () => {
        await open();
        expect(api.getSystemStatus).toHaveBeenCalledWith({ processes: true });
        expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Alles im grünen Bereich");
        expect(screen.getByText(t("system.verdict.okText"))).toBeInTheDocument();
    });

    it("says each finding with its numbers and the recommendation, worst level in the head", async () => {
        vi.mocked(api.getSystemStatus).mockResolvedValue(systemStatus({
            assessment: {
                level: "bad", warmingUp: false,
                findings: [
                    { id: "otherProcess", level: "bad", values: { hostCpu: 94, botCpu: 5, process: "mysqld", processCpu: 340 } },
                    { id: "diskLow", level: "warn", values: { freePct: 7.5, free: 3 * 1024 ** 3, total: 40 * 1024 ** 3 } },
                ],
            },
        }));
        await open();
        const verdict = screen.getByRole("region", { name: "Einschätzung" });
        expect(within(verdict).getByRole("heading")).toHaveTextContent("Engpass gefunden");
        expect(verdict).toHaveTextContent("„mysqld“ braucht 340 % CPU, insgesamt sind es 94 %, der Bot selbst nur 5 %.");
        expect(verdict).toHaveTextContent("nur 7,5 % frei (3 GB von 40 GB)");
        expect(within(verdict).getAllByText("Empfehlung")).toHaveLength(2);
    });

    it("shows the five tiles with value, unit and label", async () => {
        await open();
        const tiles = screen.getByRole("region", { name: "Kennzahlen" });
        expect(within(tiles).getByText("Server-CPU").parentElement).toHaveTextContent("27 %");
        expect(within(tiles).getByText("Server-CPU").parentElement).toHaveTextContent("4 Kerne · Load 0,42");
        expect(within(tiles).getByText("Bot-CPU").parentElement).toHaveTextContent("12 %");
        expect(within(tiles).getByText("RAM verfügbar").parentElement).toHaveTextContent("4,5 GB");
        expect(within(tiles).getByText("Verzögerung p99").parentElement).toHaveTextContent("14 ms");
        expect(within(tiles).getByText("Datenträger frei").parentElement).toHaveTextContent("60 %");
        // a sparkline per tile with a history
        expect(tiles.querySelectorAll("svg.sy-spark")).toHaveLength(5);
    });

    it("colours a tile only when its figure needs a look", async () => {
        vi.mocked(api.getSystemStatus).mockResolvedValue(systemStatus({ current: { ...systemStatus().current!, hostCpu: 91 } }));
        await open();
        expect(screen.getByText("Server-CPU").parentElement).toHaveClass("sy-tone-bad");
        expect(screen.getByText("Bot-CPU").parentElement).not.toHaveClass("sy-tone-bad");
        expect(screen.getByText("Bot-CPU").parentElement).not.toHaveClass("sy-tone-mid");
    });

    it("shows one subject at a time: the verdict first, the others behind their tabs", async () => {
        await open();
        expect(screen.getAllByRole("tab").map((x) => x.textContent)).toEqual(["Überblick", "Anfragen", "Server", "Datensicherung", "Uploads"]);
        expect(tab("Überblick")).toHaveAttribute("aria-selected", "true");
        expect(screen.queryByRole("table")).not.toBeInTheDocument();
        expect(screen.queryByText("Speicherplatz")).not.toBeInTheDocument();

        await userEvent.click(tab("Anfragen"));
        expect(table()).toBeInTheDocument();
        expect(screen.queryByRole("region", { name: "Einschätzung" })).not.toBeInTheDocument();
        expect(screen.getByRole("tabpanel", { name: "Anfragen" })).toBeInTheDocument();
    });

    it("moves between the tabs with the arrow keys", async () => {
        await open();
        tab("Überblick").focus();
        await userEvent.keyboard("{ArrowRight}");
        expect(tab("Anfragen")).toHaveFocus();
        expect(tab("Anfragen")).toHaveAttribute("aria-selected", "true");
        await userEvent.keyboard("{End}");
        expect(tab("Uploads")).toHaveAttribute("aria-selected", "true");
        await userEvent.keyboard("{ArrowRight}");
        expect(tab("Überblick")).toHaveFocus();
    });

    it("opens the first tab on an unknown name in the url", async () => {
        await openTab("nope", "Alles im grünen Bereich");
        expect(tab("Überblick")).toHaveAttribute("aria-selected", "true");
    });

    it("marks the backup's tab only when the backup needs a look", async () => {
        vi.mocked(api.getBackupStatus).mockResolvedValue(backup("bad"));
        const view = renderPage(<SystemPage />, { route: "/system" });
        expect(await screen.findByRole("img", { name: "Sicherung braucht einen Blick" })).toBeInTheDocument();
        view.unmount();

        vi.mocked(api.getBackupStatus).mockResolvedValue(backup("ok"));
        await openTab("backup", "Alles gesichert");
        expect(within(tab("Datensicherung")).queryByRole("img")).not.toBeInTheDocument();
    });

    it("shows the uploads one kind at a time, without the button to measure again", async () => {
        await openTab("uploads", "Uploads");
        expect(screen.getByRole("region", { name: "Raidbilder" })).toBeInTheDocument();
        expect(screen.queryByRole("region", { name: "Forever-Item-Daten" })).not.toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Neu messen" })).not.toBeInTheDocument();
        await userEvent.click(screen.getByRole("radio", { name: "Forever-Item-Daten" }));
        expect(screen.getByRole("region", { name: "Forever-Item-Daten" })).toBeInTheDocument();
        expect(screen.queryByRole("region", { name: "Raidbilder" })).not.toBeInTheDocument();
    });

    it("keeps a visited tab mounted, so a running upload goes on", async () => {
        await openTab("uploads", "Uploads");
        const art = screen.getByRole("region", { name: "Raidbilder" });
        await userEvent.click(tab("Server"));
        expect(art).toBeInTheDocument();
        expect(art).not.toBeVisible();
        await userEvent.click(tab("Uploads"));
        expect(art).toBeVisible();
    });

    it("lists the routes of the last hour slowest first, and sorts on a header click", async () => {
        await openTab("requests", "Langsamste Anfragen");
        // /api/cla did not run in the last hour
        expect(routeOrder()).toEqual(["/r/:id", "/api/raids"]);
        await userEvent.click(within(table()).getByRole("button", { name: /Anfragen/ }));
        expect(routeOrder()).toEqual(["/api/raids", "/r/:id"]);
        await userEvent.click(screen.getByRole("radio", { name: "Seit Start" }));
        expect(routeOrder()).toContain("/api/cla");
    });

    it("folds the last slow requests open", async () => {
        await openTab("requests", "Langsamste Anfragen");
        await userEvent.click(screen.getByRole("button", { name: /Letzte langsame Anfrage/ }));
        expect(screen.getByText("GET /r/:id")).toBeInTheDocument();
        expect(screen.getAllByText("5,2 s").length).toBeGreaterThan(0);
    });

    it("shows the processes with the bot marked, and leaves the part out without a list", async () => {
        const view = await openTab("server", "Prozesse auf dem Server");
        expect(screen.getByText("mysqld")).toBeInTheDocument();
        expect(screen.getByText("Bot")).toBeInTheDocument();
        view.unmount();

        vi.mocked(api.getSystemStatus).mockResolvedValue(systemStatus({ processes: { at: 1, source: "", list: [] } }));
        await openTab("server", "Speicherplatz");
        expect(screen.queryByText("Prozesse auf dem Server")).not.toBeInTheDocument();
        vi.mocked(api.getSystemStatus).mockResolvedValue(systemStatus({ processes: null }));
    });

    it("shows what takes the space under data/, and the details without a fold", async () => {
        await openTab("server", "Speicherplatz");
        expect(screen.getByText("Server und Bot im Detail")).toBeInTheDocument();
        expect(screen.getByText("Fake CPU · 4 Kerne")).toBeInTheDocument();
        expect(screen.getByText("reports/")).toBeInTheDocument();
        expect(screen.getByText("340 Dateien")).toBeInTheDocument();
    });

    it("measures again on the refresh button", async () => {
        await open();
        await userEvent.click(screen.getByRole("button", { name: "Neu messen" }));
        await waitFor(() => expect(api.getSystemStatus).toHaveBeenLastCalledWith({ processes: true, disk: true }));
    });

    it("says it is still warming up instead of judging", async () => {
        vi.mocked(api.getSystemStatus).mockResolvedValue(systemStatus({ current: null, assessment: { level: "ok", warmingUp: true, findings: [] } }));
        await open();
        expect(screen.getByText(t("system.verdict.warmingUp"))).toBeInTheDocument();
        expect(screen.getByText(t("system.tiles.noSample"))).toBeInTheDocument();
    });

    describe("in English", () => {
        beforeEach(() => switchLang("en"));
        afterEach(() => switchLang("de"));

        it("speaks English", async () => {
            await open();
            expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("All good");
            expect(screen.getByText("Server CPU")).toBeInTheDocument();
            await userEvent.click(tab("Requests"));
            expect(screen.getByText("Slowest requests")).toBeInTheDocument();
        });
    });
});
