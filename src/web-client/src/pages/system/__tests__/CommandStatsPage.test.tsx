// "Befehle" (docs/system-status.md "Befehlsstatistik"): one table of the used
// Discord commands, a click shows who used one and its subcommands; the range
// segment and the server choice ask the API again.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../../../api";
import type { CommandUsage, CommandUsageRow } from "../../../api";
import CommandStatsPage from "../CommandStatsPage";
import { renderPage } from "../../../test/render";
import { switchLang } from "../../../test/i18n";

vi.mock("../../../api", async (orig) => ({
    ...(await orig<typeof import("../../../api")>()),
    getCommandUsage: vi.fn(),
}));

const NOW = Date.UTC(2026, 11, 7, 12, 0, 0);
const H = 3600 * 1000;
const DAY = 24 * H;

function row(over: Partial<CommandUsageRow> & Pick<CommandUsageRow, "command">): CommandUsageRow {
    return { kind: "slash", calls: 1, people: 1, last: NOW - H, denied: 0, errors: 0, subcommands: [], users: [], ...over };
}

function usage(over: Partial<CommandUsage> = {}): CommandUsage {
    return {
        now: NOW, days: 30, guildId: "", since: NOW - 40 * DAY, keepDays: 180,
        guilds: [{ id: "900000000000000001", name: "Pulse" }],
        total: 14,
        commands: [
            row({
                command: "gearcheck", calls: 9, people: 2, last: NOW - 3 * H, denied: 2,
                users: [
                    { userId: "100000000000000001", name: "Ostrava", calls: 7, last: NOW - 3 * H },
                    { userId: "100000000000000002", name: "", calls: 2, last: NOW - 2 * DAY },
                ],
            }),
            row({
                command: "event", calls: 4, people: 1, errors: 1,
                subcommands: [{ name: "create", calls: 3 }, { name: "series list", calls: 1 }],
                users: [{ userId: "100000000000000003", name: "Kira", calls: 4, last: NOW - H }],
            }),
            row({ command: "Event verwalten", kind: "context", users: [{ userId: "100000000000000003", name: "Kira", calls: 1, last: NOW - H }] }),
        ],
        ...over,
    };
}

beforeEach(() => {
    localStorage.clear();
    vi.mocked(api.getCommandUsage).mockReset().mockResolvedValue(usage());
});

async function open() {
    renderPage(<CommandStatsPage />, { route: "/system/commands" });
    await screen.findByRole("button", { name: "/gearcheck" });
}

const table = () => document.querySelector("table.sy-cmd-table") as HTMLElement;
const rowOf = (name: string) => within(table()).getByRole("button", { name }).closest("tr") as HTMLElement;
const detail = () => document.querySelector(".sy-cmd-detail") as HTMLElement;

describe("CommandStatsPage", () => {
    it("lists the commands with calls, people and last use, most calls first", async () => {
        await open();
        expect(api.getCommandUsage).toHaveBeenCalledWith({ days: "30", guild: "" });
        expect(screen.getByRole("heading", { name: "Befehle" })).toBeInTheDocument();
        expect(screen.getByText(/14 Aufrufe/)).toBeInTheDocument();
        const names = within(table()).getAllByRole("button").filter((b) => b.classList.contains("sy-cmd-pick")).map((b) => b.textContent);
        expect(names).toEqual(["/gearcheck", "/event", "Event verwalten"]);
        const gear = rowOf("/gearcheck");
        expect(within(gear).getByText("9")).toBeInTheDocument();
        expect(within(gear).getByText("vor 3 Std.")).toBeInTheDocument();
    });

    it("keeps denied and failed calls quiet, coloured only when there are any, errors red", async () => {
        await open();
        expect(within(rowOf("/gearcheck")).getByText("2", { selector: ".sy-cmd-warn" })).toBeInTheDocument();
        expect(within(rowOf("/event")).getByText("1", { selector: ".sy-cmd-bad" })).toBeInTheDocument();
        expect(within(rowOf("Event verwalten")).getAllByText("0").every((e) => e.classList.contains("sy-cmd-zero"))).toBe(true);
    });

    it("shows the first command's people and switches on a click, with its subcommands", async () => {
        await open();
        expect(within(detail()).getByText("Ostrava")).toBeInTheDocument();
        expect(within(detail()).getByText(/^9 Aufrufe von 2 Personen/)).toBeInTheDocument();
        // a person without a known name shows the Discord id
        expect(within(detail()).getByText("100000000000000002")).toHaveClass("sy-cmd-id");
        expect(rowOf("/gearcheck")).toHaveClass("sy-cmd-selected");

        await userEvent.click(within(table()).getByRole("button", { name: "/event" }));
        expect(rowOf("/event")).toHaveClass("sy-cmd-selected");
        expect(within(detail()).getByText("Kira")).toBeInTheDocument();
        expect(within(detail()).getByText("series list")).toBeInTheDocument();
        expect(within(detail()).getByText("1 Fehler")).toHaveClass("sy-cmd-bad");

        // a click anywhere on the row picks it too
        await userEvent.click(within(rowOf("Event verwalten")).getAllByText("1")[0]);
        expect(rowOf("Event verwalten")).toHaveClass("sy-cmd-selected");
        expect(within(detail()).getByText(/^1 Aufruf von 1 Person$/)).toBeInTheDocument();
        expect(document.querySelector(".sy-cmd-subs")).toBeNull();
    });

    it("asks again for another range", async () => {
        await open();
        await userEvent.click(screen.getByRole("radio", { name: "7 Tage" }));
        await waitFor(() => expect(api.getCommandUsage).toHaveBeenLastCalledWith({ days: "7", guild: "" }));
        await userEvent.click(screen.getByRole("radio", { name: "Alles" }));
        await waitFor(() => expect(api.getCommandUsage).toHaveBeenLastCalledWith({ days: "all", guild: "" }));
    });

    it("offers the server choice only with more than one server", async () => {
        await open();
        expect(screen.queryByRole("combobox", { name: "Server" })).toBeNull();
    });

    it("filters by server when there are several", async () => {
        vi.mocked(api.getCommandUsage).mockResolvedValue(usage({
            guilds: [{ id: "900000000000000001", name: "Pulse" }, { id: "900000000000000002", name: "" }],
        }));
        await open();
        const select = screen.getByRole("combobox", { name: "Server" });
        expect(within(select).getAllByRole("option").map((o) => o.textContent)).toEqual(["Alle Server", "Pulse", "900000000000000002"]);
        await userEvent.selectOptions(select, "900000000000000001");
        await waitFor(() => expect(api.getCommandUsage).toHaveBeenLastCalledWith({ days: "30", guild: "900000000000000001" }));
    });

    it("says since when nothing was used, or that nothing was counted yet", async () => {
        vi.mocked(api.getCommandUsage).mockResolvedValue(usage({ total: 0, commands: [], days: 7, since: NOW - 40 * DAY }));
        const { unmount } = renderPage(<CommandStatsPage />, { route: "/system/commands" });
        expect(await screen.findByText("Noch keine Aufrufe seit 30.11.2026.")).toBeInTheDocument();
        expect(document.querySelector(".sy-cmd-table")).toBeNull();
        unmount();

        vi.mocked(api.getCommandUsage).mockResolvedValue(usage({ total: 0, commands: [], since: 0 }));
        renderPage(<CommandStatsPage />, { route: "/system/commands" });
        expect(await screen.findByText("Noch keine Aufrufe erfasst.")).toBeInTheDocument();
    });

    describe("in English", () => {
        beforeEach(() => switchLang("en"));
        afterEach(() => switchLang("de"));

        it("translates the page", async () => {
            renderPage(<CommandStatsPage />, { route: "/system/commands" });
            await screen.findByRole("button", { name: "/gearcheck" });
            expect(screen.getByRole("heading", { name: "Commands" })).toBeInTheDocument();
            expect(screen.getByRole("radio", { name: "30 days" })).toBeInTheDocument();
            expect(within(detail()).getByText(/9 calls by 2 people/)).toBeInTheDocument();
            await userEvent.click(within(table()).getByRole("button", { name: "Event verwalten" }));
            expect(within(detail()).getByText(/^1 call by 1 person$/)).toBeInTheDocument();
        });
    });
});
