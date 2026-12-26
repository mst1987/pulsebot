// The logs of the raid's bosses: the boss row in the tooltip and in the panel (there with links),
// the person's other characters, and that the page asks again while values come in.
import { act, renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "../../../../../api/client";
import type { CharacterLogs, RaidLogs } from "../../../../../api";
import { t } from "../../../../../i18n";
import { formatDayMonth } from "../../../../../lib/format";
import { renderPage } from "../../../../../test/render";
import { EVENT_ID, MAGE, editorData, raiderAnswer, setupCtx } from "../../../../../test/fixtures/setupEditor";
import SetupEditor from "../../SetupEditor";
import { LogsPeek } from "../RaiderLogs";
import { LOGS_POLL_MS, useRaidLogs } from "../useRaidLogs";

vi.mock("../../../../../api/client", async (orig) => ({ ...(await orig<typeof import("../../../../../api/client")>()), get: vi.fn(), send: vi.fn() }));

const AT = Date.UTC(2026, 11, 17, 19);
const char = (over: Partial<CharacterLogs> = {}): CharacterLogs => ({
    character: MAGE.character, spec: "Mage-Fire", specLabel: "Feuer", specIcon: "spell_fire_flamebolt", classColor: "#3fc7eb", signed: true, metric: "dps",
    url: "https://wcl.test/character/ignis", state: "ok", fetchedAt: AT, best: [100, 62, null], kills: [2, 1, 0], killed: 2, lastAt: AT,
    raids: [{ at: AT, url: "https://wcl.test/reports/rep1", killed: 2, average: 81 }], ...over,
});
const other = (character: string, killed: number, over: Partial<CharacterLogs> = {}) =>
    char({ character, killed, signed: false, spec: "Priest-Holy", specLabel: "Heilig", metric: "hps", url: `https://wcl.test/character/${character}`, ...over });
const logsWith = (...characters: CharacterLogs[]): RaidLogs => ({
    title: "Barrow Deeps", days: 28, bosses: [{ name: "Erster", icon: "https://x/1.jpg" }, { name: "Zweiter", icon: "https://x/2.jpg" }, { name: "Dritter", icon: "https://x/3.jpg" }],
    people: { [MAGE.userId]: characters },
});
const block = () => screen.getByRole("region", { name: t("setup.logs.title", { raid: "Barrow Deeps" }) });
const peek = (logs: RaidLogs | null) => renderPage(<LogsPeek logs={logs} p={MAGE} />);

describe("the boss row in the tooltip", () => {
    it("shows the best value under each boss in Warcraft Logs' colour, a boss not killed as open", () => {
        peek(logsWith(char()));
        expect(within(block()).getAllByRole("img").map((i) => i.getAttribute("alt"))).toEqual(["Erster", "Zweiter", "Dritter"]);
        expect(screen.getByText("100")).toHaveClass("parse-gold");
        expect(screen.getByText("62")).toHaveClass("parse-blue");
        expect(screen.getByText("–").closest("li")).toHaveClass("se-logs-open");
        expect(block()).toHaveTextContent(t("setup.logs.killed", { killed: 2, total: 3 }));
        expect(block()).toHaveTextContent(t("setup.logs.number", { metric: "DPS" }));
        expect(block()).toHaveTextContent(t("setup.logs.last", { date: formatDayMonth(AT) }));
    });

    it.each([[0, "grey"], [25, "green"], [50, "blue"], [75, "purple"], [95, "orange"], [99, "pink"], [100, "gold"]])("colours %i %s", (value, name) => {
        peek(logsWith(char({ best: [value, null, null] })));
        expect(screen.getByText(String(value))).toHaveClass(`parse-${name}`);
    });

    it("says why there is nothing", () => {
        const none = { best: [null, null, null], killed: 0, lastAt: null, raids: [] };
        const { unmount } = peek(logsWith(char({ ...none, state: "waiting", fetchedAt: null })));
        expect(block()).toHaveTextContent(t("setup.logs.waiting"));
        unmount();
        const second = peek(logsWith(char({ ...none, state: "not_found" })));
        expect(block()).toHaveTextContent(t("setup.logs.notFound"));
        second.unmount();
        peek(logsWith(char({ ...none, state: "none" })));
        expect(block()).toHaveTextContent(t("setup.logs.none", { spec: "Feuer" }));
    });

    it("lists the other characters, the most bosses first, three at most", () => {
        peek(logsWith(char(), other("Erna", 0, { state: "none" }), other("Zoe", 3), other("Uwe", 0, { state: "waiting" }), other("Kim", 1)));
        const lines = within(block().querySelector<HTMLElement>(".se-logs-others")!).getAllByRole("listitem").map((l) => l.textContent);
        expect(lines).toEqual([`Zoe${t("setup.logs.killedShort", { killed: 3, total: 3 })}`, `Kim${t("setup.logs.killedShort", { killed: 1, total: 3 })}`, `Erna${t("setup.logs.noneShort")}`]);
        expect(block()).toHaveTextContent(t("setup.logs.moreOthers", { count: 1 }));
        // a tooltip cannot be clicked
        expect(within(block()).queryByRole("link")).not.toBeInTheDocument();
    });

    it("draws nothing without logs, for somebody without any, and says nothing about other characters where there are none", () => {
        const { container, unmount } = peek(null);
        expect(container.querySelector(".se-logs")).toBeNull();
        unmount();
        const second = peek({ ...logsWith(), people: {} });
        expect(second.container.querySelector(".se-logs")).toBeNull();
        second.unmount();
        peek(logsWith(char()));
        expect(block()).not.toHaveTextContent(t("setup.logs.others"));
    });
});

describe("in the setup editor", () => {
    let answers: { logs: RaidLogs | null; busy: boolean }[];
    let nr = 0;
    const asked = () => vi.mocked(client.get).mock.calls.filter(([path]) => path.startsWith("/api/raids/setup/logs")).length;
    beforeEach(() => {
        vi.mocked(client.get).mockReset();
        vi.mocked(client.send).mockImplementation(() => Promise.resolve(editorData()));
        vi.mocked(client.get).mockImplementation((path: string) => {
            if (path.startsWith("/api/raids/setup/logs")) {
                const next = answers.length > 1 ? answers.shift()! : answers[0];
                return next ? Promise.resolve(next) : Promise.reject(new Error("weg"));
            }
            return Promise.resolve(raiderAnswer(path) ?? editorData());
        });
    });
    afterEach(() => vi.useRealTimers());

    const line = async () => (await screen.findAllByText(MAGE.character)).map((e) => e.closest<HTMLElement>("[data-user]")).find(Boolean)!;
    const show = () => renderPage(<SetupEditor ctx={setupCtx()} raidId={`${EVENT_ID}-logs${++nr}`} />);
    const panel = () => screen.getByRole("complementary", { name: t("setup.person.tip.aria") });
    const fold = () => within(panel()).getByRole("button", { name: new RegExp(`^${t("setup.logs.fold")}`) });

    it("opens the panel with the boss row, the last raids and the links to Warcraft Logs", async () => {
        answers = [{ logs: logsWith(char(), other("Zoe", 3)), busy: false }];
        const user = userEvent.setup();
        show();
        await user.click(await line());
        expect(fold()).toHaveAttribute("aria-expanded", "true");
        const row = [...panel().querySelectorAll<HTMLElement>(".se-logs-row li")];
        expect(row.map((li) => li.textContent)).toEqual(["100", "62", "–"]);
        // the name and the kills are one hover away
        expect(row.map((li) => li.dataset.tip)).toEqual([
            t("setup.logs.bossTip", { boss: "Erster", count: 2, best: 100, metric: "DPS" }),
            t("setup.logs.bossTip", { boss: "Zweiter", count: 1, best: 62, metric: "DPS" }),
            t("setup.logs.bossOpen", { boss: "Dritter" }),
        ]);
        // the count is in the section's head, not a second time under the row
        expect(panel().querySelector(".se-logs-note")).toHaveTextContent(new RegExp(`^${t("setup.logs.number", { metric: "DPS" })}$`));
        const link = (name: string) => within(panel()).getByRole("link", { name });
        expect(link(t("setup.logs.log"))).toHaveAttribute("href", "https://wcl.test/reports/rep1");
        expect(link(t("setup.logs.open"))).toHaveAttribute("href", "https://wcl.test/character/ignis");
        expect(link("Zoe")).toHaveAttribute("href", "https://wcl.test/character/Zoe");
        await user.click(fold());
        expect(panel().querySelector(".se-logs-row")).toBeNull();
        expect(asked()).toBe(1);
    });

    it("leaves the panel without the section when the logs cannot be read", async () => {
        answers = [];
        const user = userEvent.setup();
        show();
        await user.click(await line());
        expect(within(panel()).queryByText(t("setup.logs.fold"))).not.toBeInTheDocument();
    });

    it("asks again while values are coming in, and stops then", async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        answers = [{ logs: logsWith(char({ state: "waiting", killed: 0 })), busy: true }, { logs: logsWith(char()), busy: false }];
        show();
        await line();
        await waitFor(() => expect(asked()).toBe(1));
        await act(() => vi.advanceTimersByTimeAsync(LOGS_POLL_MS + 100));
        expect(asked()).toBe(2);
        await act(() => vi.advanceTimersByTimeAsync(LOGS_POLL_MS * 3));
        expect(asked()).toBe(2);
    });

    it("stops asking when a request fails, and keeps what it has", async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        answers = [{ logs: logsWith(char()), busy: true }];
        show();
        await line();
        await waitFor(() => expect(asked()).toBe(1));
        answers = [];
        await act(() => vi.advanceTimersByTimeAsync(LOGS_POLL_MS + 100));
        expect(asked()).toBe(2);
        await act(() => vi.advanceTimersByTimeAsync(LOGS_POLL_MS * 3));
        expect(asked()).toBe(2);
    });

    it("asks again once a change was saved", async () => {
        vi.mocked(client.get).mockResolvedValue({ logs: null, busy: false });
        const { rerender } = renderHook(({ version }) => useRaidLogs("eh-hook", [MAGE], version), { initialProps: { version: 1 } });
        await waitFor(() => expect(asked()).toBe(1));
        rerender({ version: 1 });
        expect(asked()).toBe(1);
        rerender({ version: 2 });
        await waitFor(() => expect(asked()).toBe(2));
    });
});
