// The raider panel in the setup editor's drawer (RaiderPanel): the enchants at the
// items, the facts, the folded lines and the actions at its foot. The armory's other
// answers: ../../__tests__/SetupEditor.gear.test.tsx; words and order: raiderInfo.test.ts.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "../../../../../api/client";
import type { SetupEditorData, SetupGear, SetupHistory, SetupPlacementInput } from "../../../../../api";
import { t } from "../../../../../i18n";
import { formatDayMonth } from "../../../../../lib/format";
import { renderPage } from "../../../../../test/render";
import { EVENT_ID, MAGE, PRIEST, ROGUE, TANK, editorData, raiderAnswer, setupCtx } from "../../../../../test/fixtures/setupEditor";
import SetupEditor from "../../SetupEditor";
import { dateTime } from "../../setupText";

vi.mock("../../../../../api/client", async (orig) => ({ ...(await orig<typeof import("../../../../../api/client")>()), get: vi.fn(), send: vi.fn() }));

const worn = (slot: string, name: string) => ({ slot, itemId: 1, name, quality: "EPIC", level: 60, enchants: [], enchantIds: [], sockets: [], iconUrl: "https://x/i.jpg" });
const GEAR: Partial<SetupGear> = {
    state: "found", versionId: "forever", wowheadPath: "forever", armoryUrl: "https://armory.test/x",
    summary: { name: "Bruno", realm: "", level: 60, itemLevel: 62, lastLogin: null, guild: "", className: "warrior" },
    gear: [worn("FEET", "Stiefel"), worn("WRIST", "Armschienen"), worn("CHEST", "Brustplatte"), worn("WAIST", "Gurt")],
    enchants: {
        missing: 1, weak: 1, good: 1,
        items: [
            { slot: "FEET", status: "missing", extra: false, name: "", worn: null, better: [{ id: "1", label: "Beweglichkeit +7", labelEn: "Agility +7" }] },
            { slot: "WRIST", status: "weak", extra: false, name: "Enchanted: Strength +5", worn: { id: "2", label: "Stärke +5", labelEn: "Strength +5" }, better: [{ id: "3", label: "Stärke +9", labelEn: "Strength +9" }] },
            { slot: "CHEST", status: "best", extra: false, name: "x", worn: { id: "4", label: "Alle Werte +4", labelEn: "All Stats +4" }, better: [] },
        ],
    },
};
const HISTORY: Partial<SetupHistory> = {
    nights: [
        { eventId: "e2", title: "Hyjal Summit", startTime: 1796000000, status: "absence", attended: false },
        { eventId: "e1", title: "Barrow Deeps", startTime: 1795000000, status: "present", attended: true },
    ],
    loot: { count: 1, items: [{ itemId: 5, name: "Helm der Wut", iconUrl: "", quality: 4, link: "https://wowhead.test/5", awardedAt: 1795000000000, reasonLabel: "MS", offspec: false }] },
    signoffs: [{ title: "Hyjal Summit", startTime: 1796000000, afterSetup: true, hoursBefore: 3 }, { title: "Onyxia", startTime: 1794000000, afterSetup: false, hoursBefore: 9 }],
};

let page: SetupEditorData;
let history: Partial<SetupHistory>;
let nr = 0;

beforeEach(() => {
    page = editorData({ signupNotes: { [TANK.userId]: { at: Date.UTC(2026, 10, 28, 12), comment: "Komme später" } } });
    history = HISTORY;
    vi.mocked(client.get).mockImplementation((path: string) => {
        const answer = raiderAnswer(path);
        if (path.startsWith("/api/raids/setup/gear")) return Promise.resolve({ ...answer, ...GEAR });
        if (path.startsWith("/api/raids/setup/history")) return Promise.resolve({ ...answer, ...history });
        return Promise.resolve(page);
    });
    vi.mocked(client.send).mockReset();
    vi.mocked(client.send).mockImplementation(() => Promise.resolve(page));
});

const panel = () => screen.getByRole("complementary", { name: t("setup.person.tip.aria") });
const fact = (label: string) => within(panel()).getByText(label).parentElement!;
const fold = (title: string) => within(panel()).getByRole("button", { name: new RegExp(`^${title}`) });
const puts = () => vi.mocked(client.send).mock.calls.filter(([m, p]) => m === "PUT" && p === "/api/raids/setup").map((c) => c[2] as SetupPlacementInput);

async function open(character: string) {
    const user = userEvent.setup();
    // an event of its own per test: what the panel keeps from a visit must not reach the next one
    renderPage(<SetupEditor ctx={setupCtx()} raidId={`${EVENT_ID}-rp${++nr}`} />);
    const line = (await screen.findAllByText(character)).map((e) => e.closest<HTMLElement>("[data-user]")).find(Boolean)!;
    await user.click(line);
    await waitFor(() => expect(within(panel()).getByRole("region", { name: t("setup.gear.title") })).toHaveAttribute("aria-busy", "false"));
    return user;
}

describe("a raider who cancelled", () => {
    it("still reads as cancelled on the bench, on the line and in the panel", async () => {
        const at = Date.UTC(2026, 11, 25, 17, 40);
        const setup = page.setup!;
        const slot = setup.groups.flatMap((g) => g.slots).find((s) => s.userId === TANK.userId)!;
        page = {
            ...page,
            setup: { ...setup, groups: setup.groups.map((g) => ({ ...g, slots: g.slots.filter((s) => s !== slot) })), bench: [{ ...slot, declinedAt: at }] },
        };
        await open("Bruno");
        const signup = within(panel()).getByText(t("setup.panel.signup"), { selector: "dt" }).parentElement!;
        expect(signup).toHaveTextContent(t("setup.slot.declined"));
        expect(signup).toHaveAttribute("data-tip", t("setup.slot.declinedOn", { date: dateTime(at) }));
        expect(document.querySelector(`.se-slot[data-user="${TANK.userId}"]`)).toHaveClass("se-declined");
    });
});

describe("the enchant check at the items", () => {
    it("says what is missing and what is weak, with the better one in the tooltip", async () => {
        const user = await open("Bruno");
        const tip = () => screen.getAllByRole("tooltip").find((e) => e.classList.contains("rdr-tip"))!;
        const missing = within(panel()).getByText(t("setup.panel.noEnchant"));
        expect(missing).toHaveClass("rdr-bad");
        await user.hover(missing);
        expect(tip()).toHaveTextContent("StiefelFüße · Gegenstandsstufe 60Kein EnchantPassendBeweglichkeit +7");
        expect(within(tip()).getByText("Stiefel")).toHaveClass("item-quality");
        expect(within(tip()).getByText("Kein Enchant")).toHaveClass("rdr-bad");
        expect(within(tip()).getByText("Beweglichkeit +7")).toHaveClass("rdr-good");
        const weak = within(panel()).getByText("Stärke +5");
        expect(weak).toHaveClass("rdr-warn");
        await user.hover(weak);
        expect(tip()).toHaveTextContent("ArmschienenHandgelenk · Gegenstandsstufe 60Stärke +5BesserStärke +9");
        expect(within(tip()).getByText("Stärke +5")).toHaveClass("rdr-warn");
        expect(within(panel()).getByText("Alle Werte +4")).toHaveClass("rdr-good");
        expect(within(panel()).getByText("Brustplatte")).toHaveClass("item-quality");
        // the link says it too, for who does not see the colour
        expect(within(panel()).getByRole("link", { name: "Füße: Stiefel, kein Enchant" })).toBeInTheDocument();
        // nothing else to settle: the enchants are the first line, the quality under it
        expect(panel().querySelector(".rdr-first")).toHaveTextContent("1 Enchant fehlt · 1 ist schwach4 episch");
    });

    it("asks for the spec the raider plays here", async () => {
        await open("Bruno");
        expect(vi.mocked(client.get).mock.calls.some(([p]) => p.startsWith("/api/raids/setup/gear") && p.endsWith("&spec=warrior-protection"))).toBe(true);
    });

    it("copies the message for the raider", async () => {
        const user = await open("Bruno");
        const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
        await user.click(fold(t("setup.panel.preparation")));
        await user.click(within(panel()).getByRole("button", { name: t("setup.panel.copy") }));
        expect(write).toHaveBeenCalledWith(expect.stringContaining("Füße: Beweglichkeit +7\nHandgelenk: Stärke +9 statt Stärke +5"));
        expect(write.mock.calls[0][0]).toContain("Bruno");
    });
});

describe("the facts", () => {
    it("names signup, place and the raider's own words", async () => {
        await open("Bruno");
        expect(fact(t("setup.panel.signedAt"))).toHaveTextContent("28.11.");
        expect(fact(t("setup.panel.place"))).toHaveTextContent(t("setup.group.title", { index: 1 }));
        expect(fact(t("setup.panel.raidId"))).toHaveTextContent(t("setup.panel.raidIdFree"));
        expect(within(panel()).getByText("„Komme später“")).toBeInTheDocument();
        expect(within(panel()).queryByText(t("setup.panel.signoffs"))).not.toBeInTheDocument();
    });

    it("counts the sign-offs only for who may see the notes", async () => {
        page = { ...page, vermerke: {} };
        await open("Bruno");
        await waitFor(() => expect(fact(t("setup.panel.signoffs"))).toHaveTextContent("2 kurzfristig"));
        expect(fact(t("setup.panel.signoffs"))).toHaveAttribute("data-tip-sub", expect.stringContaining("Hyjal Summit (nach dem Setup)"));
    });

    it("says whether anybody else brings a buff", async () => {
        const buff = { key: "shout", label: "Schlachtruf", icon: "x", scope: "raid" as const, count: 5 };
        page = { ...page, setup: { ...page.setup!, groups: [{ index: 1, slots: [{ ...TANK, pos: 1, brings: [buff, { ...buff, key: "int", label: "Intelligenz" }] }, { ...MAGE, pos: 2, brings: [{ ...buff, key: "int" }] }] }] } };
        await open("Bruno");
        expect(within(panel()).getByText("Schlachtruf").closest("li")).toHaveTextContent(t("setup.panel.nobodyElse"));
        expect(within(panel()).getByText("Intelligenz").closest("li")).toHaveTextContent("auch 1 anderer");
    });
});

describe("Verlauf", () => {
    it("has the last raid and item folded, the nights and the loot open - and stays open for the next raider", async () => {
        const user = await open("Bruno");
        await waitFor(() => expect(fold(t("setup.panel.history"))).toHaveTextContent(/letzter Raid .*, letztes Item /));
        expect(within(panel()).queryByText("Barrow Deeps")).not.toBeInTheDocument();
        await user.click(fold(t("setup.panel.history")));
        expect(within(panel()).getByText("Barrow Deeps")).toBeInTheDocument();
        expect(within(panel()).getByRole("link", { name: "Helm der Wut" })).toHaveAttribute("href", "https://wowhead.test/5");
        await user.keyboard("{Escape}");
        await user.click(screen.getAllByText("Ignis").map((e) => e.closest<HTMLElement>("[data-user]")).find(Boolean)!);
        expect(within(panel()).getByText("Ignis")).toBeInTheDocument();
    });

    it("says so without any raid, and is silent about loot nobody may show", async () => {
        history = { nights: [], loot: null, signoffs: null };
        await open("Bruno");
        await waitFor(() => expect(fold(t("setup.panel.history"))).toHaveTextContent(t("setup.panel.noRaid")));
        expect(fold(t("setup.panel.history"))).not.toHaveTextContent(t("setup.panel.noLoot"));
    });

    it("lets whoever may correct attendance decide a night signed up but not in the log, then reloads", async () => {
        const OPEN = { eventId: "e3", title: "Black Temple", startTime: 1797000000, status: "bench" as const, detail: "benchNotInLog", attended: true, pending: "notInLog" as const };
        history = { ...HISTORY, canEdit: true, nights: [OPEN, ...HISTORY.nights!] };
        const user = await open("Bruno");
        await waitFor(() => expect(fold(t("setup.panel.history"))).toHaveTextContent(/^Verlauf.*1 offen, letzter Raid/));
        // the open night counts as bench, but nobody saw them there: the last raid stays Barrow Deeps
        expect(fold(t("setup.panel.history"))).toHaveTextContent(t("setup.panel.lastRaid", { date: formatDayMonth(1795000000 * 1000) }));
        // the head band names it as something to settle instead of "Nichts zu klären"
        expect(within(panel()).getByText("1 Abend nicht im Log")).toHaveClass("rdr-warn");
        expect(within(panel()).queryByText(t("setup.panel.nothing"))).toBeNull();
        await user.click(fold(t("setup.panel.history")));
        const night = within(panel()).getByRole("button", { name: /Nicht im Log$/ });
        expect(night).toHaveClass("is-open");
        const historyCalls = () => vi.mocked(client.get).mock.calls.filter(([p]) => String(p).startsWith("/api/raids/setup/history")).length;
        const before = historyCalls();
        // the editor's own attendance figures (tile, tooltip) come again too - only them
        const pageCalls = () => vi.mocked(client.get).mock.calls.filter(([p]) => String(p).startsWith("/api/raids/setup?")).length;
        const pagesBefore = pageCalls();
        history = { ...history, nights: [{ ...OPEN, status: "noShow", attended: false, pending: undefined, override: { status: "noShow", reason: "", by: "1", byName: "Marc", at: 0 } }, ...HISTORY.nights!] };
        await user.click(night);
        const menu = screen.getByRole("dialog");
        expect(within(menu).getByText(t("attendance.open.question"))).toBeInTheDocument();
        await user.click(within(menu).getByRole("button", { name: t("attendance.status.noShow") }));
        await waitFor(() => expect(client.send).toHaveBeenCalledWith("POST", "/api/attendance/override", { eventId: "e3", userId: TANK.userId, status: "noShow" }));
        await waitFor(() => expect(historyCalls()).toBeGreaterThan(before));
        await waitFor(() => expect(pageCalls()).toBe(pagesBefore + 1));
        expect(within(panel()).queryByText("1 Abend nicht im Log")).toBeNull();
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
        await waitFor(() => expect(fold(t("setup.panel.history"))).not.toHaveTextContent("offen"));
    });

    it("words an open night neutral for a reader: no warning, no count, no call to decide", async () => {
        const OPEN = { eventId: "e3", title: "Black Temple", startTime: 1797000000, status: "bench" as const, detail: "benchNotInLog", attended: true, pending: "notInLog" as const };
        history = { ...HISTORY, canEdit: false, nights: [OPEN, ...HISTORY.nights!] };
        const user = await open("Bruno");
        await waitFor(() => expect(fold(t("setup.panel.history"))).toHaveTextContent(/letzter Raid/));
        expect(fold(t("setup.panel.history"))).not.toHaveTextContent("offen");
        expect(within(panel()).queryByText("1 Abend nicht im Log")).toBeNull();
        await user.click(fold(t("setup.panel.history")));
        const label = within(panel()).getByText(t("attendance.open.label"));
        expect(label).not.toHaveClass("rdr-warn");
        expect(label.closest("li")!.getAttribute("data-tip-sub")).toBe(t("attendance.open.tipRead"));
    });

    it("shows a reader the nights without a menu", async () => {
        history = { ...HISTORY, canEdit: false };
        const user = await open("Bruno");
        await user.click(fold(t("setup.panel.history")));
        expect(within(panel()).getByText("Barrow Deeps")).toBeInTheDocument();
        expect(within(panel()).queryByRole("button", { name: /Barrow|Dabei$/ })).not.toBeInTheDocument();
    });
});

describe("the actions", () => {
    it("puts a raider from \"Angemeldet\" into the group they help most", async () => {
        page = { ...page, setup: { ...page.setup!, bench: [], pool: [{ ...ROGUE, fit: { 2: 3 } }] } };
        const user = await open("Schatten");
        expect(fact(t("setup.panel.place"))).toHaveTextContent("–");
        await user.click(within(panel()).getByRole("button", { name: t("setup.panel.placeIn") }));
        await waitFor(() => expect(puts()).toHaveLength(1));
        expect(puts()[0].groups.find((g) => g.index === 2)?.slots.map((s) => s.userId)).toEqual([PRIEST.userId, ROGUE.userId]);
    });

    it("puts a placed raider onto the bench, and offers no second place", async () => {
        const user = await open("Bruno");
        expect(within(panel()).queryByRole("button", { name: t("setup.panel.placeIn") })).not.toBeInTheDocument();
        await user.click(within(panel()).getByRole("button", { name: t("setup.panel.toBench") }));
        await waitFor(() => expect(puts()).toHaveLength(1));
        expect(puts()[0].bench.map((b) => b.userId)).toContain(TANK.userId);
    });

    it("cannot place anybody into a full raid", async () => {
        const five = [1, 2, 3, 4, 5].map((pos) => ({ ...MAGE, userId: `m${pos}`, character: `Magier${pos}`, pos }));
        page = { ...page, groupCount: 1, setup: { ...page.setup!, groups: [{ index: 1, slots: five }], bench: [ROGUE] } };
        await open("Schatten");
        const button = within(panel()).getByRole("button", { name: t("setup.panel.placeIn") });
        expect(button).toBeDisabled();
        expect(button).toHaveAttribute("data-tip-sub", t("setup.panel.placeFull"));
    });
});
