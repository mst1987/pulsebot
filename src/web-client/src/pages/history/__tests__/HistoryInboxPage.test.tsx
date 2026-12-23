// The addon inbox page (/history/inbox): its head, the empty state and the
// link to the sync token settings — in German by default and in English.
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../../../api";
import type { HistoryData, InboxDismissedSession, InboxLinkedSession, InboxSession, InboxWaitingBank, InboxWaitingSession, LootItem } from "../../../api";
import { adminUser, renderPage } from "../../../test/render";
import { switchLang } from "../../../test/i18n";
import HistoryInboxPage from "../HistoryInboxPage";

vi.mock("../../../api", async (orig) => ({
    ...(await orig<typeof import("../../../api")>()),
    getHistoryData: vi.fn(),
    getLootInbox: vi.fn(),
    acceptLootInbox: vi.fn(),
    dismissLootInbox: vi.fn(),
    restoreLootInbox: vi.fn(),
    assignInboxBank: vi.fn(),
    reassignLootInbox: vi.fn(),
}));

beforeEach(() => {
    vi.mocked(api.getHistoryData).mockResolvedValue({
        events: [], upcomingRaids: { events: [], error: null }, pastRaids: { events: [], error: null },
        lootEvents: [], logs: [], categories: [], categoryLootTool: {}, chars: [], activeGuildId: "g1",
    } as HistoryData);
    vi.mocked(api.getLootInbox).mockResolvedValue({ sessions: [], linked: [] });
});

afterEach(() => switchLang("de"));

describe("HistoryInboxPage", () => {
    it("says that nothing is waiting and where the sync token lives", async () => {
        renderPage(<HistoryInboxPage />, { route: "/history/inbox" });
        expect(await screen.findByText(/Keine offenen Addon-Uploads./)).toBeInTheDocument();
        expect(screen.getByRole("heading", { name: "Addon-Inbox" })).toBeInTheDocument();
        expect(screen.getByRole("link", { name: /Sync-Token verwalten/ })).toHaveAttribute("href", "/settings/all?section=zugangsdaten");
        // #1002: the whole inbox speaks of uploads, never of sessions
        expect(screen.getByText(/Das Sync-Tool lädt Raid-Uploads hoch/)).toBeInTheDocument();
        expect(screen.queryByText(/Session/)).toBeNull();
    });

    // #957 review: the sync tokens live on "Alle Server", which only full admins open
    it("shows no token link to someone who is no full admin", async () => {
        renderPage(<HistoryInboxPage />, { route: "/history/inbox", user: adminUser({ isAdmin: false, access: { history: { read: true, write: true } } }) });
        expect(await screen.findByText(/Keine offenen Addon-Uploads./)).toBeInTheDocument();
        expect(screen.queryByRole("link", { name: /Sync-Token verwalten/ })).toBeNull();
        expect(screen.queryAllByRole("link")).toHaveLength(0);
    });

    it("reads in English", async () => {
        await switchLang("en");
        renderPage(<HistoryInboxPage />, { route: "/history/inbox" });
        expect(await screen.findByText(/No open addon uploads./)).toBeInTheDocument();
        expect(screen.getByRole("heading", { name: "Addon inbox" })).toBeInTheDocument();
        expect(screen.getByRole("link", { name: /Manage sync tokens/ })).toBeInTheDocument();
        expect(screen.getByRole("link", { name: "Settings → Loot sync" })).toBeInTheDocument();
        expect(screen.getByText(/The sync tool sends raid uploads here/)).toBeInTheDocument();
        expect(screen.queryByText(/session/i)).toBeNull();
    });
});

// #1002: uploads that found no raid by themselves wait for the orga of every
// candidate server; the first assignment wins, a dismissal stays for 14 days.
const DAY = 24 * 60 * 60 * 1000;

function waitingUpload(over: Partial<InboxWaitingSession> = {}): InboxWaitingSession {
    return {
        id: "w1", sessionId: "s1", receivedAt: Date.now() - 60_000, updatedAt: 0, startedAt: 0, endedAt: 0,
        instance: "Black Temple", contentLabel: "Black Temple", contentSource: "addon", contentMatched: 6,
        itemCount: 6, items: [], realm: "Thunderstrike", reporter: "Gemli", addonVersion: "1.16.0", tokenName: "Gemli",
        match: null, gameVersion: "tbc", waiting: true, servers: ["gA", "gB"],
        candidates: [
            { eventId: "evA", eventLabel: "BT Donnerstag", startTime: 1790000000, categoryId: "c1", categoryName: "Main", guildId: "gA", serverName: "Server A", ownServer: true, assignable: true, suggested: true, matched: 4, total: 7 },
            { eventId: "evB", eventLabel: "BT Twink", startTime: 1790003600, categoryId: "c2", categoryName: "PuG", guildId: "gB", serverName: "Server B", ownServer: false, assignable: false, suggested: false, matched: 3, total: 7 },
        ],
        ...over,
    };
}

const bank: InboxWaitingBank = {
    key: "tbc:thunderstrike:die gilde", gameVersion: "tbc", realm: "Thunderstrike", guild: "Die Gilde", faction: "Horde",
    receivedAt: Date.now(), uploadedBy: "Arthas", items: 120,
    servers: [{ guildId: "gA", name: "Server A", ownServer: true }, { guildId: "gB", name: "Server B", ownServer: false }],
};

/** The candidate line under a raid ("Server A · Main"), spread over spans. */
const candidateLine = (re: RegExp) => screen.getByText((_, el) => el?.tagName === "SMALL" && re.test(el.textContent || ""));

const nonAdmin = () => adminUser({ isAdmin: false, access: { history: { read: true, write: true } } });

describe("HistoryInboxPage: Wartet auf Zuordnung", () => {
    beforeEach(() => {
        vi.mocked(api.getLootInbox).mockResolvedValue({ sessions: [], linked: [], waiting: [waitingUpload()], dismissed: [], waitingBanks: [] });
    });

    it("opens on the waiting tab and names each candidate with its server, participants and the suggestion", async () => {
        renderPage(<HistoryInboxPage />, { route: "/history/inbox" });
        expect(await screen.findByRole("radio", { name: "Wartet auf Zuordnung (1)" })).toHaveAttribute("aria-checked", "true");
        expect(screen.getByText("TBC · Thunderstrike · 6 Items · von Gemli")).toBeInTheDocument();
        expect(candidateLine(/^Server A · Main$/)).toBeInTheDocument();
        expect(screen.getByText("4 von 7 Loot-Empfängern angemeldet")).toBeInTheDocument();
        expect(screen.getByText("Vorschlag")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: /BT Donnerstag zuordnen/ })).toBeInTheDocument();
        // A raid of the other server: only its orga may assign it.
        expect(screen.queryByRole("button", { name: /BT Twink zuordnen/ })).toBeNull();
        expect(screen.getByText("nur Orga von Server B")).toBeInTheDocument();
        expect(screen.getByText(/Sichtbar für die Orga beider Server/)).toBeInTheDocument();
    });

    it("assigns the raid through the API", async () => {
        vi.mocked(api.acceptLootInbox).mockResolvedValue({ added: 6, eventLabel: "BT Donnerstag" } as Awaited<ReturnType<typeof api.acceptLootInbox>>);
        renderPage(<HistoryInboxPage />, { route: "/history/inbox" });
        fireEvent.click(await screen.findByRole("button", { name: /BT Donnerstag zuordnen/ }));
        expect(api.acceptLootInbox).toHaveBeenCalledWith({ id: "w1", event: "evA" });
        expect(await screen.findByRole("status")).toHaveTextContent(/BT Donnerstag/);
    });

    it("says plainly when another server was faster (409) and reloads", async () => {
        vi.mocked(api.acceptLootInbox).mockRejectedValue({ code: "already_assigned", message: "already" });
        renderPage(<HistoryInboxPage />, { route: "/history/inbox" });
        fireEvent.click(await screen.findByRole("button", { name: /BT Donnerstag zuordnen/ }));
        expect(await screen.findByRole("status")).toHaveTextContent(/Schon zugeordnet/);
        expect(vi.mocked(api.getLootInbox).mock.calls.length).toBeGreaterThan(1);
    });

    it("says plainly when the upload was dismissed meanwhile (409)", async () => {
        vi.mocked(api.acceptLootInbox).mockRejectedValue({ code: "already_dismissed", message: "dismissed" });
        renderPage(<HistoryInboxPage />, { route: "/history/inbox" });
        fireEvent.click(await screen.findByRole("button", { name: /BT Donnerstag zuordnen/ }));
        expect(await screen.findByRole("status")).toHaveTextContent(/Inzwischen verworfen/);
    });

    it("says plainly when the raid of the other server is gone or has no category", async () => {
        vi.mocked(api.acceptLootInbox).mockRejectedValueOnce({ code: "event_gone", message: "gone" });
        renderPage(<HistoryInboxPage />, { route: "/history/inbox" });
        fireEvent.click(await screen.findByRole("button", { name: /BT Donnerstag zuordnen/ }));
        expect(await screen.findByRole("status")).toHaveTextContent(/gibt es auf dem anderen Server nicht mehr/);

        vi.mocked(api.acceptLootInbox).mockRejectedValueOnce({ code: "no_category", message: "none" });
        fireEvent.click(await screen.findByRole("button", { name: /BT Donnerstag zuordnen/ }));
        expect(await screen.findByText(/in keiner Kategorie/)).toBeInTheDocument();
    });

    it("lets a full admin assign a raid of another server when the API allows it", async () => {
        const both = waitingUpload();
        both.candidates[1] = { ...both.candidates[1], assignable: true };
        vi.mocked(api.getLootInbox).mockResolvedValue({ sessions: [], linked: [], waiting: [both], dismissed: [], waitingBanks: [] });
        vi.mocked(api.acceptLootInbox).mockResolvedValue({ added: 1, eventLabel: "BT Twink" } as Awaited<ReturnType<typeof api.acceptLootInbox>>);
        renderPage(<HistoryInboxPage />, { route: "/history/inbox" });
        fireEvent.click(await screen.findByRole("button", { name: /BT Twink zuordnen/ }));
        expect(api.acceptLootInbox).toHaveBeenCalledWith({ id: "w1", event: "evB" });
        expect(await screen.findByRole("status")).toHaveTextContent("1 Item zu „BT Twink“ übernommen.");
    });

    it("names the version as the sync app does", async () => {
        vi.mocked(api.getLootInbox).mockResolvedValue({ sessions: [], linked: [], waiting: [waitingUpload({ versionShort: "TBC-A" })], dismissed: [], waitingBanks: [] });
        renderPage(<HistoryInboxPage />, { route: "/history/inbox" });
        expect(await screen.findByText("TBC-A · Thunderstrike · 6 Items · von Gemli")).toBeInTheDocument();
    });

    it("points from the empty Ready tab to the waiting uploads", async () => {
        renderPage(<HistoryInboxPage />, { route: "/history/inbox" });
        fireEvent.click(await screen.findByRole("radio", { name: "Bereit (0)" }));
        expect(screen.getByText("1 Upload wartet auf seinen Raid.")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: /Wartet auf Zuordnung“ öffnen/ }));
        expect(screen.getByRole("radio", { name: "Wartet auf Zuordnung (1)" })).toHaveAttribute("aria-checked", "true");
    });

    it("dismisses after asking", async () => {
        vi.mocked(api.dismissLootInbox).mockResolvedValue(undefined as never);
        renderPage(<HistoryInboxPage />, { route: "/history/inbox" });
        fireEvent.click(await screen.findByRole("button", { name: "Verwerfen" }));
        const dialog = await screen.findByRole("dialog");
        expect(dialog).toHaveTextContent(/Upload verwerfen\?/);
        expect(dialog).toHaveTextContent(/14 Tage/);
        fireEvent.click(within(dialog).getByRole("button", { name: /Verwerfen/ }));
        expect(await screen.findByRole("status")).toHaveTextContent("Upload verworfen.");
        expect(api.dismissLootInbox).toHaveBeenCalledWith("w1");
    });

    it("restores a dismissed upload and shows the days left", async () => {
        const dismissed: InboxDismissedSession = { ...waitingUpload({ id: "d1" }), dismissedAt: Date.now() - 4 * DAY, dismissedBy: "Admin" };
        vi.mocked(api.getLootInbox).mockResolvedValue({ sessions: [], linked: [], waiting: [], dismissed: [dismissed], waitingBanks: [] });
        vi.mocked(api.restoreLootInbox).mockResolvedValue({ id: "d1", sessionId: "s1", waiting: true });
        renderPage(<HistoryInboxPage />, { route: "/history/inbox" });
        fireEvent.click(await screen.findByRole("radio", { name: "Verworfen (1)" }));
        expect(screen.getByText("noch 10 Tage")).toBeInTheDocument();
        expect(screen.getByText(/verworfen von Admin/)).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Wiederherstellen" }));
        expect(api.restoreLootInbox).toHaveBeenCalledWith("d1");
        expect(await screen.findByRole("status")).toHaveTextContent("Upload wiederhergestellt.");
    });

    it("gives a waiting guild bank to the own server; a full admin may pick any listed server", async () => {
        vi.mocked(api.getLootInbox).mockResolvedValue({ sessions: [], linked: [], waiting: [], dismissed: [], waitingBanks: [bank] });
        vi.mocked(api.assignInboxBank).mockResolvedValue({ key: bank.key, guildId: "gA" });
        const { unmount } = renderPage(<HistoryInboxPage />, { route: "/history/inbox", user: nonAdmin() });
        expect(await screen.findByText("Gildenbank Die Gilde")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Zu Server B" })).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "Zu Server A" }));
        expect(api.assignInboxBank).toHaveBeenCalledWith(bank.key, "gA");
        await screen.findByRole("status");
        unmount();

        renderPage(<HistoryInboxPage />, { route: "/history/inbox" });
        expect(await screen.findByRole("button", { name: "Zu Server B" })).toBeInTheDocument();
    });

    it("reads in English", async () => {
        await switchLang("en");
        renderPage(<HistoryInboxPage />, { route: "/history/inbox" });
        expect(await screen.findByRole("radio", { name: "Awaiting assignment (1)" })).toBeInTheDocument();
        expect(candidateLine(/^Server A · Main$/)).toBeInTheDocument();
        expect(screen.getByText("4 of 7 loot winners signed up")).toBeInTheDocument();
        expect(screen.getByText("Only Server B's orga")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: /Assign BT Donnerstag/ })).toBeInTheDocument();
        expect(screen.getByText("Suggestion")).toBeInTheDocument();
        expect(screen.getByText(/Visible to the orga of both servers/)).toBeInTheDocument();
    });
});

const loot = (n: number): LootItem[] => Array.from({ length: n }, (_, i) => ({
    id: "", itemId: 100 + i, itemName: `Ring ${i + 1}`, itemQuality: 4, itemLink: "", character: i ? "Jaina" : "Arthas", response: "", offspec: false,
    reason: "", reasonLabel: "", reasonTone: "", contentId: "", tokenTier: "", boss: "", awardedAt: 0, source: "gargul",
}));

describe("HistoryInboxPage: which export, which raid", () => {
    const at = Date.UTC(2026, 11, 22, 22, 25);
    const upload = (over: Partial<InboxWaitingSession> = {}) => {
        const base = waitingUpload();
        const [a, b] = base.candidates;
        return waitingUpload({
            contentLabel: "The Barrow Deeps", startedAt: at, endedAt: at + 3 * 60_000, items: loot(10), itemCount: 10,
            candidates: [
                { ...a, eventId: "b1", eventLabel: "Barrow Deeps", fits: "yes", leaderName: "Muradin", matchedNames: ["Arthas", "Jaina"] },
                { ...b, eventId: "ony", eventLabel: "Onyxias Hort", fits: "no", assignable: true },
            ],
            ...over,
        });
    };
    const show = (over: Partial<InboxWaitingSession> = {}, linked: InboxLinkedSession[] = []) => {
        vi.mocked(api.getLootInbox).mockResolvedValue({ sessions: [], linked, waiting: [upload(over)], dismissed: [], waitingBanks: [] });
        renderPage(<HistoryInboxPage />, { route: "/history/inbox" });
    };

    it("shows when the raid was and who got what, the rest in the dialog", async () => {
        show();
        expect(await screen.findByText(/22\.12\. · 23:25–23:28/)).toBeInTheDocument();
        expect(screen.getByText("Ring 1")).toBeInTheDocument();
        expect(screen.getByText("Arthas")).toBeInTheDocument();
        expect(screen.queryByText("Ring 9")).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "Alle 10 Items ansehen" }));
        expect(within(await screen.findByRole("dialog")).getByText("Ring 9")).toBeInTheDocument();
    });

    it("names the raid leader and folds raids of another instance away", async () => {
        show();
        expect(await screen.findByText(/Leitung Muradin/)).toBeInTheDocument();
        expect(screen.queryByText("Onyxias Hort")).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: /1 Raid mit anderer Instanz/ }));
        expect(screen.getByText("Onyxias Hort")).toBeInTheDocument();
    });

    it("says so when no raid of the day fits", async () => {
        const only = upload().candidates[1];
        show({ candidates: [only] });
        expect(await screen.findByText("Kein Raid an diesem Tag passt zu The Barrow Deeps.")).toBeInTheDocument();
    });

    it("files an upload without candidates under any raid or title", async () => {
        vi.mocked(api.acceptLootInbox).mockResolvedValue({ added: 1, eventLabel: "Kara" } as Awaited<ReturnType<typeof api.acceptLootInbox>>);
        show({ candidates: [] });
        fireEvent.change(await screen.findByRole("combobox", { name: "Anderes Event" }), { target: { value: "__manual__" } });
        fireEvent.change(screen.getByRole("textbox"), { target: { value: "Kara" } });
        fireEvent.click(screen.getByRole("button", { name: "Zuordnen" }));
        expect(api.acceptLootInbox).toHaveBeenCalledWith({ id: "w1", event: "__manual__", manualLabel: "Kara", categoryId: "" });
        await screen.findByRole("status");
    });

    it("claims no second server when only one sees the upload", async () => {
        show({ servers: ["gA"], reopenedFrom: { eventId: "ony", eventLabel: "Onyxias Hort" } });
        expect(await screen.findByText("War bisher „Onyxias Hort“ zugeordnet.")).toBeInTheDocument();
        expect(screen.queryByText(/Sichtbar für die Orga/)).toBeNull();
    });

    it("offers no raid of another instance on a ready upload", async () => {
        const session: InboxSession = upload();
        const ev = { startTime: 1790000000, categoryId: "c1", categoryName: "Main" };
        vi.mocked(api.getLootInbox).mockResolvedValue({
            sessions: [{ ...session, match: { ambiguous: false, suggested: null, candidates: [
                { ...ev, eventId: "ony", eventLabel: "Onyxias Hort", fits: "no" },
            ] } }],
            linked: [],
        });
        renderPage(<HistoryInboxPage />, { route: "/history/inbox" });
        expect(await screen.findByRole("combobox", { name: "Anderes Event" })).toBeInTheDocument();
        expect(screen.queryByRole("radio", { name: /Onyxias Hort/ })).toBeNull();
        expect(screen.getByRole("button", { name: "Übernehmen" })).toBeDisabled();
    });

    it("says on a ready upload how many loot winners each raid had signed up", async () => {
        const ev = { startTime: 1790000000, categoryId: "c1", categoryName: "Main", total: 6, fits: "yes" as const };
        const best = { ...ev, eventId: "b2", eventLabel: "Barrow Deeps 2", matched: 5 };
        vi.mocked(api.getLootInbox).mockResolvedValue({
            sessions: [{ ...upload(), match: { ambiguous: false, suggested: best, candidates: [best, { ...ev, eventId: "b3", eventLabel: "Barrow Deeps 3", matched: 1 }] } }],
            linked: [],
        });
        renderPage(<HistoryInboxPage />, { route: "/history/inbox" });
        expect(await screen.findByRole("radio", { name: /Barrow Deeps 2/ })).toBeChecked();
        expect(screen.getByRole("radio", { name: /Barrow Deeps 3/ })).not.toBeChecked();
        expect(screen.getByText("5 von 6 Loot-Empfängern angemeldet")).toBeInTheDocument();
        expect(screen.getByText("1 von 6 Loot-Empfängern angemeldet")).toBeInTheDocument();
    });

    describe("Teilnehmer eines Raids", () => {
        const who = (name: string, over = {}) => ({ name, classColor: "#fff", specIconUrl: "", loot: false, reserve: false, ...over });
        const attendees = {
            source: "log" as const, unnamed: 0, missing: [who("Uther")],
            people: [who("Arthas", { loot: true }), who("Jaina", { loot: true }), who("Thrall"), who("Rexxar", { reserve: true })],
        };
        const open = async (over = {}) => {
            const [a] = waitingUpload().candidates;
            show({ candidates: [{ ...a, fits: "yes", attendees: { ...attendees, ...over } }] });
            const count = await screen.findByLabelText(/3 Teilnehmer|4 Teilnehmer/);
            fireEvent.mouseEnter(count);
            return { count, tip: screen.getByRole("tooltip") };
        };

        it("counts them beside the raid and lists the names, winners who were not there first", async () => {
            const { count, tip } = await open();
            expect(count).toHaveAccessibleName("2 von 3 Loot-Empfängern dabei, 3 Teilnehmer");
            expect(tip).toHaveTextContent("Laut Log dabei: 3");
            expect(tip).toHaveTextContent(/nicht auf der Liste \(1\)Uther.*Loot bekommen \(2\)ArthasJaina.*Weitere Teilnehmer \(1\)Thrall.*Ohne festen Platz \(1\)Rexxar/);
            expect(tip).not.toHaveTextContent("kein ausgewertetes Log");
            fireEvent.mouseLeave(count);
            expect(screen.queryByRole("tooltip")).toBeNull();
        });

        it("says when only signups are known and how many have no character", async () => {
            const { count, tip } = await open({ source: "signup", unnamed: 1 });
            expect(count).toHaveAccessibleName("2 von 3 Loot-Empfängern angemeldet, 4 Teilnehmer");
            expect(tip).toHaveTextContent("Angemeldet: 4");
            expect(tip).toHaveTextContent("noch kein ausgewertetes Log");
            expect(tip).toHaveTextContent("1 Anmeldung ohne hinterlegten Charakter");
        });
    });

    describe("Zugeordnet", () => {
        const link: InboxLinkedSession = {
            sessionId: "s9", eventId: "ony", eventLabel: "Onyxias Hort", contentLabel: "The Barrow Deeps", reporter: "Gemli",
            startedAt: at, itemCount: 7, appended: 1, at,
        };
        const change = async () => {
            fireEvent.click(await screen.findByRole("radio", { name: "Zugeordnet (1)" }));
            expect(screen.getByRole("link", { name: "Onyxias Hort" })).toHaveAttribute("href", "/history/event?event=ony");
            fireEvent.click(screen.getByRole("button", { name: /Zuordnung ändern: The Barrow Deeps, bisher Onyxias Hort/ }));
            const dialog = await screen.findByRole("dialog");
            expect(dialog).toHaveTextContent("8 Items verlassen „Onyxias Hort“");
            fireEvent.click(within(dialog).getByRole("button", { name: "Zuordnung ändern" }));
        };

        it("takes an assignment back after asking and leads to the waiting uploads", async () => {
            vi.mocked(api.reassignLootInbox).mockResolvedValue({ id: "w1", eventId: "ony", eventLabel: "Onyxias Hort", moved: 7, missing: 1 });
            show({}, [link]);
            await change();
            expect(await screen.findByRole("status")).toHaveTextContent("7 Items warten wieder auf Zuordnung. 1 Item war in „Onyxias Hort“ nicht mehr zu finden.");
            expect(api.reassignLootInbox).toHaveBeenCalledWith("s9");
            expect(screen.getByRole("radio", { name: "Wartet auf Zuordnung (1)" })).toHaveAttribute("aria-checked", "true");
        });

        it("explains an assignment whose loot is gone, and shows an error", async () => {
            vi.mocked(api.reassignLootInbox).mockResolvedValueOnce({ id: "", eventId: "ony", eventLabel: "Onyxias Hort", moved: 0, missing: 8 });
            show({}, [link]);
            await change();
            expect(await screen.findByRole("status")).toHaveTextContent(/Zuordnung gelöst/);
            vi.mocked(api.reassignLootInbox).mockRejectedValueOnce({ message: "Nicht erlaubt." });
            await change();
            expect(await screen.findByText("Nicht erlaubt.")).toBeInTheDocument();
        });
    });
});
