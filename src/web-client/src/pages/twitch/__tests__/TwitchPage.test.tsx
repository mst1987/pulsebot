// The Twitch page (Gilde › Twitch): live tiles, the table with raiders, the one dialog for
// adding, editing, assigning and approving, the history and the requests tab, and the 409
// after a server switch.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import TwitchPage from "../TwitchPage";
import { adminUser, renderPage } from "../../../test/render";
import type { Role, SettingsData, TextChannel, TwitchHistoryRow, TwitchStreamer, TwitchView } from "../../../api";

const api = vi.hoisted(() => ({
    getTwitchSettings: vi.fn(),
    getSettings: vi.fn(),
    getTwitchHistory: vi.fn(),
    searchTwitchMembers: vi.fn(),
    addTwitchStreamer: vi.fn(),
    updateTwitchStreamer: vi.fn(),
    removeTwitchStreamer: vi.fn(),
    checkTwitchStreamers: vi.fn(),
    approveTwitchRequest: vi.fn(),
    rejectTwitchRequest: vi.fn(),
}));
const toast = vi.hoisted(() => vi.fn());
const confirm = vi.hoisted(() => vi.fn());

vi.mock("../../../api", async (original) => ({ ...(await original<typeof import("../../../api")>()), ...api }));
vi.mock("../../../components/shell/Jobs", async (original) => ({
    ...(await original<typeof import("../../../components/shell/Jobs")>()),
    useToast: () => toast,
}));
vi.mock("../../../components/ui/overlay/Modal", async (original) => ({
    ...(await original<typeof import("../../../components/ui/overlay/Modal")>()),
    useConfirm: () => confirm,
}));

const GUILD = "111111111111111111";
const channels: TextChannel[] = [{ id: "c1", name: "streams", category: "" }, { id: "c2", name: "neu", category: "" }];
const roles: Role[] = [{ id: "r1", name: "Stream-Ping" }];
const OFFLINE = { state: "offline" as const, since: "", endedAt: 0, title: "", game: "", viewers: 0, messageGone: false, error: "", postedChannelId: "" };

const streamer = (over: Partial<TwitchStreamer> = {}): TwitchStreamer => ({
    login: "somebody", channelId: "c1", roleId: "", text: "", games: [], source: "orga", owner: null,
    status: { ...OFFLINE },
    ...over,
});
const view = (over: Partial<TwitchView> = {}): TwitchView => ({
    guildId: GUILD, hasCredentials: true, lastRun: { at: 0, error: "" },
    limits: { streamers: 25, textLength: 500, games: 5, gameNameLength: 60 },
    mention: { botCanMentionAll: true, unmentionableRoleIds: [] },
    streamers: [streamer()],
    requests: [],
    ...over,
});
const historyRow = (over: Partial<TwitchHistoryRow> = {}): TwitchHistoryRow => ({
    login: "somebody", streamId: "s1", userId: "", userName: "", startedAt: "2026-11-03T20:14:00", firstSeenAt: 0, lastSeenAt: 0,
    title: "Kara", game: "World of Warcraft", channelId: "c1", messageId: "m1", outcome: "announced", peakViewers: 12, running: false, durationMs: 90 * 60000,
    ...over,
});
const NO_PING = { botCanMentionAll: false, unmentionableRoleIds: ["r1"] };
const REQUEST = { userId: "u7", userName: "Anna", login: "annastream", requestedAt: new Date("2026-11-03T20:14:00").getTime() };
const apiError = (code: string) => Object.assign(new Error(code), { code });

function show({ activeGuildId = GUILD, route = "/twitch", user = adminUser() } = {}) {
    return renderPage(<TwitchPage />, { activeGuildId, route, user });
}
const loaded = () => screen.findByRole("tab", { name: /Übersicht/ });
const openAdd = async () => fireEvent.click(await screen.findByRole("button", { name: /Streamer hinzufügen/ }));
const dialog = async () => within(await screen.findByRole("dialog"));
const type = (id: string, value: string) => fireEvent.change(document.getElementById(id) as HTMLElement, { target: { value } });
const pickChannel = (value = "c1") => fireEvent.change(document.getElementById("tws-channel") as HTMLElement, { target: { value } });
const noRaider = (d: ReturnType<typeof within>) => fireEvent.click(d.getByRole("switch", { name: /Ohne Raider eintragen/ }));
const openTab = async (name: RegExp) => fireEvent.click(await screen.findByRole("tab", { name }));
const requestsBlock = () => document.querySelector(".tws-requests") as HTMLElement | null;

beforeEach(() => {
    localStorage.clear();
    Object.values(api).forEach((fn) => fn.mockReset());
    toast.mockReset();
    confirm.mockReset();
    api.getTwitchSettings.mockResolvedValue(view());
    api.getSettings.mockResolvedValue({ channels, roles, bot: { guildName: "Testgilde" } } as unknown as SettingsData);
    api.getTwitchHistory.mockResolvedValue({ guildId: GUILD, rows: [] });
    api.searchTwitchMembers.mockResolvedValue({ results: [] });
});

describe("the page", () => {
    it("asks for a server first", async () => {
        show({ activeGuildId: "" });
        expect(await screen.findByText("Kein aktiver Server gewählt.")).toBeTruthy();
        expect(api.getTwitchSettings).not.toHaveBeenCalled();
    });

    it("stops with the switch message when the list belongs to another server than the tab", async () => {
        api.getTwitchSettings.mockResolvedValue(view({ guildId: "222222222222222222" }));
        show();
        const alert = await screen.findByRole("alert");
        expect(alert.textContent).toMatch(/Server/);
        expect(screen.queryByRole("button", { name: /Streamer hinzufügen/ })).toBeNull();
        expect(screen.queryByRole("button", { name: /Jetzt prüfen/ })).toBeNull();
    });

    it("words a failed load", async () => {
        api.getTwitchSettings.mockRejectedValue(apiError("no_active_server"));
        show();
        const alert = await screen.findByRole("alert");
        expect(alert.textContent).not.toContain("no_active_server");
    });

    it("names the server above the title", async () => {
        show();
        expect(await screen.findByText("Testgilde")).toBeTruthy();
    });

    it("points at the missing Twitch app and still lists the streamers", async () => {
        api.getTwitchSettings.mockResolvedValue(view({ hasCredentials: false }));
        const { container } = show();
        await waitFor(() => expect(container.querySelector(".tws-missing")).toBeTruthy());
        expect(screen.getByRole("link", { name: "somebody" })).toBeTruthy();
        expect((screen.getByRole("button", { name: /Jetzt prüfen/ }) as HTMLButtonElement).disabled).toBe(true);
    });

    it("names rejected credentials and links to them", async () => {
        api.getTwitchSettings.mockResolvedValue(view({ lastRun: { at: Date.now(), error: "bad_credentials" } }));
        show();
        const hint = await screen.findByText(/Twitch lehnt die Zugangsdaten ab/);
        expect(hint.getAttribute("role")).toBe("status");
        expect(within(hint).getByText("Zugangsdaten prüfen")).toBeTruthy();
    });

    it("offers no writes to a reader", async () => {
        show({ user: adminUser({ isAdmin: false, access: { settings: "read" } }) });
        await screen.findByRole("link", { name: "somebody" });
        expect(screen.queryByRole("button", { name: /Streamer hinzufügen/ })).toBeNull();
        expect(screen.queryByRole("button", { name: /Bearbeiten/ })).toBeNull();
    });

    it("stops offering Streamer hinzufügen at the limit and says why", async () => {
        const many = Array.from({ length: 25 }, (_, i) => streamer({ login: `streamer_${i}` }));
        api.getTwitchSettings.mockResolvedValue(view({ streamers: many }));
        const { container } = show();
        const add = await screen.findByRole("button", { name: /Streamer hinzufügen/ }) as HTMLButtonElement;
        expect(add.disabled).toBe(true);
        expect(container.querySelector(".tws-hint")?.textContent).toContain("25");
        expect(screen.getByText("Alle Streamer · 25 von 25")).toBeTruthy();
    });
});

describe("the overview", () => {
    const live = (over: Partial<TwitchStreamer> = {}) => streamer({
        login: "livestreamer", roleId: "r1",
        owner: { userId: "u1", userName: "Anna" },
        status: {
            ...OFFLINE, state: "live", since: new Date(Date.now() - 75 * 60000).toISOString(), title: "Kara Clear", game: "World of Warcraft",
            viewers: 12, thumbnail: "https://static-cdn.jtvnw.net/x.jpg", channelId: "c1", messageId: "m1",
        },
        ...over,
    });

    it("says nobody is live and lists the streamers", async () => {
        const { container } = show();
        expect(await screen.findByText("0 live")).toBeTruthy();
        expect(screen.getByText("Gerade ist niemand live.")).toBeTruthy();
        expect(container.querySelector(".tws-tile")).toBeNull();
        expect(screen.getByText("Alle Streamer · 1 von 25")).toBeTruthy();
    });

    it("shows a live stream as a tile with all it needs", async () => {
        api.getTwitchSettings.mockResolvedValue(view({ streamers: [live(), streamer()] }));
        const { container } = show();
        expect(await screen.findByText("1 live")).toBeTruthy();
        const tile = container.querySelector(".tws-tile") as HTMLElement;
        expect(tile.querySelector("img")?.getAttribute("src")).toContain("jtvnw");
        expect(tile.textContent).toContain("Live seit 1 Std. 15 Min.");
        expect(tile.textContent).toContain("12 Zuschauer");
        expect(tile.textContent).toContain("Kara Clear");
        expect(tile.textContent).toContain("Anna");
        expect(tile.textContent).toContain("World of Warcraft");
        expect(tile.textContent).toContain("Angekündigt in #streams");
        expect(tile.textContent).toContain("Ping @Stream-Ping");
        const message = within(tile).getByRole("link", { name: "Nachricht" });
        expect(message.getAttribute("href")).toContain(`${GUILD}/c1/m1`);
    });

    it("says when a live stream has no message yet and has no picture", async () => {
        api.getTwitchSettings.mockResolvedValue(view({ streamers: [live({ owner: null, status: { ...live().status, thumbnail: "", messageId: "" } })] }));
        const { container } = show();
        await screen.findByText("1 live");
        const tile = container.querySelector(".tws-tile") as HTMLElement;
        expect(tile.querySelector("img")).toBeNull();
        expect(tile.textContent).toContain("Noch nicht angekündigt");
        expect(tile.textContent).toContain("ohne Raider");
    });

    it("keeps a filtered stream as a grey line, not a tile", async () => {
        api.getTwitchSettings.mockResolvedValue(view({
            streamers: [streamer({ games: ["World of Warcraft"], status: { ...OFFLINE, state: "filtered", game: "Chess" } })],
        }));
        const { container } = show();
        await screen.findByText("0 live");
        expect(container.querySelector(".tws-tile")).toBeNull();
        expect(container.querySelector(".tws-filtered")?.textContent).toBe("Nicht angekündigt: somebody streamt Chess, der Filter erlaubt nur World of Warcraft.");
    });

    it("shows the band only with open requests and leads to them", async () => {
        api.getTwitchSettings.mockResolvedValue(view({ requests: [REQUEST] }));
        const { container } = show();
        const band = await screen.findByText("Anna möchte einen Kanal eintragen lassen.");
        expect(band).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "Zu den Anfragen" }));
        expect((await screen.findByRole("tab", { name: /Anfragen/ })).getAttribute("aria-selected")).toBe("true");
        expect(container.querySelector(".tws-band")).toBeNull();
        expect(requestsBlock()).not.toBeNull();
    });

    it("has no band without a request", async () => {
        const { container } = show();
        await loaded();
        expect(container.querySelector(".tws-band")).toBeNull();
    });

    it("names the raider in the table, or offers to assign one", async () => {
        api.getTwitchSettings.mockResolvedValue(view({ streamers: [streamer({ login: "aaa", owner: { userId: "u1", userName: "Anna" } }), streamer({ login: "bbb" })] }));
        const { container } = show();
        await screen.findByRole("link", { name: "aaa" });
        expect(container.querySelector(".tws-raider")?.textContent).toBe("Anna");
        expect(container.querySelectorAll(".tws-assign")).toHaveLength(1);
    });

    it("shows channel, role and filter of an entry in words", async () => {
        api.getTwitchSettings.mockResolvedValue(view({ streamers: [streamer({ roleId: "r1", games: ["World of Warcraft", "Chess"] })] }));
        show();
        const link = await screen.findByRole("link", { name: "somebody" });
        expect(link.getAttribute("href")).toBe("https://www.twitch.tv/somebody");
        expect(screen.getByText("#streams")).toBeTruthy();
        expect(screen.getByText("Ping @Stream-Ping")).toBeTruthy();
        expect(screen.getByText("World of Warcraft und 1 weiteres")).toBeTruthy();
    });

    it("warns about a role that will not ping as a tooltip", async () => {
        api.getTwitchSettings.mockResolvedValue(view({ mention: NO_PING, streamers: [streamer({ roleId: "r1" })] }));
        show();
        const role = await screen.findByText("Ping @Stream-Ping");
        expect(role.className).toContain("tws-noping");
        expect(role.getAttribute("data-tip-sub")).toContain("Wird nicht gepingt");
    });

    it("shows an error in plain words instead of the code", async () => {
        api.getTwitchSettings.mockResolvedValue(view({ streamers: [streamer({ status: { ...OFFLINE, error: "no_permission" } })] }));
        const { container } = show();
        await screen.findByRole("link", { name: "somebody" });
        const cell = container.querySelector(".tws-status") as HTMLElement;
        expect(cell.className).toContain("tws-tone-bad");
        expect(cell.textContent).not.toContain("no_permission");
    });

    it("says where a running message stays after the channel changed", async () => {
        api.getTwitchSettings.mockResolvedValue(view({
            streamers: [streamer({ channelId: "c2", status: { ...OFFLINE, state: "live", since: "2026-11-03T20:14:00", postedChannelId: "c1" } })],
        }));
        const { container } = show();
        await screen.findByRole("link", { name: "somebody" });
        expect(container.querySelector(".tws-note")?.textContent).toContain("#streams");
    });

    it("sorts by status with errors first, and by name on click", async () => {
        api.getTwitchSettings.mockResolvedValue(view({
            streamers: [streamer({ login: "aaa" }), streamer({ login: "zzz", status: { ...OFFLINE, error: "channel_gone" } })],
        }));
        const { container } = show();
        await screen.findByRole("link", { name: "aaa" });
        const names = () => [...container.querySelectorAll(".tws-table .tws-name")].map((n) => n.textContent);
        expect(names()).toEqual(["zzz", "aaa"]);
        const head = screen.getByRole("columnheader", { name: /Streamer/ });
        fireEvent.click(head.querySelector("button") || head);
        expect(names()).toEqual(["aaa", "zzz"]);
    });

    it("has one sentence when nothing is set up", async () => {
        api.getTwitchSettings.mockResolvedValue(view({ streamers: [] }));
        show();
        expect(await screen.findByText("Noch kein Streamer eingetragen.")).toBeTruthy();
        expect(screen.queryByRole("button", { name: /Jetzt prüfen/ })).toBeNull();
    });
});

describe("Jetzt prüfen", () => {
    it("takes over the new status and reports the count in words", async () => {
        api.checkTwitchStreamers.mockResolvedValue({ ...view({ lastRun: { at: new Date("2026-11-03T20:14:00").getTime(), error: "" } }), result: { checked: 1, live: 0 } });
        show();
        fireEvent.click(await screen.findByRole("button", { name: /Jetzt prüfen/ }));
        await waitFor(() => expect(toast).toHaveBeenCalled());
        expect(api.checkTwitchStreamers).toHaveBeenCalledWith(GUILD);
        expect(toast.mock.calls[0][1]).toBe("ok");
        expect(await screen.findByText(/20:14/)).toBeTruthy();
    });

    it("warns when the run was skipped", async () => {
        api.checkTwitchStreamers.mockResolvedValue({ ...view(), result: { skipped: "rate_limited" } });
        show();
        fireEvent.click(await screen.findByRole("button", { name: /Jetzt prüfen/ }));
        await waitFor(() => expect(toast).toHaveBeenCalled());
        expect(toast.mock.calls[0][1]).toBe("warn");
        expect(toast.mock.calls[0][0]).not.toContain("rate_limited");
    });
});

describe("the dialog", () => {
    it("asks for a raider decision before saving a new entry", async () => {
        show();
        await openAdd();
        const d = await dialog();
        type("tws-login", "neu");
        pickChannel();
        const save = d.getByRole("button", { name: /Speichern/ }) as HTMLButtonElement;
        expect(save.disabled).toBe(true);
        expect(d.getByText(/Raider wählen oder/)).toBeTruthy();
        noRaider(d);
        expect(save.disabled).toBe(false);
    });

    it("adds a streamer without a raider with everything the form holds", async () => {
        api.addTwitchStreamer.mockResolvedValue(view());
        show();
        await openAdd();
        const d = await dialog();
        type("tws-login", "https://twitch.tv/somebody ");
        pickChannel();
        noRaider(d);
        fireEvent.click(d.getByRole("button", { name: /Eigenen Text schreiben/ }));
        type("tws-text", "{streamer} ist live");
        // the game still in the input counts: it must not get lost on save
        type("tws-game", "World of Warcraft");
        fireEvent.click(d.getByRole("button", { name: /Speichern/ }));
        await waitFor(() => expect(api.addTwitchStreamer).toHaveBeenCalledWith(GUILD, {
            login: "https://twitch.tv/somebody", channelId: "c1", roleId: "", text: "{streamer} ist live", games: ["World of Warcraft"], userId: "", userName: "",
        }));
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    });

    it("starts a new entry with the values used last", async () => {
        api.getTwitchSettings.mockResolvedValue(view({ lastUsed: { channelId: "c2", roleId: "r1", games: ["World of Warcraft"] } }));
        show();
        await openAdd();
        await dialog();
        expect((document.getElementById("tws-channel") as HTMLSelectElement).value).toBe("c2");
        expect((document.getElementById("tws-role") as HTMLSelectElement).value).toBe("r1");
        expect(document.querySelector(".tws-games")?.textContent).toContain("World of Warcraft");
    });

    it("drops a used channel or role the server does not have any more", async () => {
        api.getTwitchSettings.mockResolvedValue(view({ lastUsed: { channelId: "gone", roleId: "gone", games: [] } }));
        show();
        await openAdd();
        await dialog();
        expect((document.getElementById("tws-channel") as HTMLSelectElement).value).toBe("");
        expect((document.getElementById("tws-role") as HTMLSelectElement).value).toBe("");
    });

    it("finds a raider, says it counts as approval, and sends the id", async () => {
        api.searchTwitchMembers.mockResolvedValue({ results: [{ userId: "u1", displayName: "Anna", login: "" }, { userId: "u2", displayName: "Annabelle", login: "otherchannel" }] });
        api.addTwitchStreamer.mockResolvedValue(view());
        show();
        await openAdd();
        const d = await dialog();
        type("tws-login", "annastream");
        pickChannel();
        type("tws-raider", "an");
        const anna = await d.findByRole("option", { name: "Anna" });
        const taken = d.getByRole("option", { name: /Annabelle/ }) as HTMLButtonElement;
        expect(taken.disabled).toBe(true);
        expect(taken.textContent).toContain("trägt schon otherchannel");
        expect(api.searchTwitchMembers).toHaveBeenCalledWith("an");
        fireEvent.click(anna);
        expect(d.getByText(/Gilt als Freigabe: Anna/)).toBeTruthy();
        fireEvent.click(d.getByRole("button", { name: /Speichern/ }));
        await waitFor(() => expect(api.addTwitchStreamer).toHaveBeenCalledWith(GUILD, expect.objectContaining({ userId: "u1", userName: "Anna" })));
    });

    it("walks the hits with the arrow keys, skips a taken one, picks with Enter and keeps the focus in the dialog", async () => {
        api.searchTwitchMembers.mockResolvedValue({ results: [
            { userId: "u1", displayName: "Anna", login: "" },
            { userId: "u2", displayName: "Annabelle", login: "otherchannel" },
            { userId: "u3", displayName: "Annika", login: "" },
        ] });
        show();
        await openAdd();
        const d = await dialog();
        type("tws-raider", "an");
        await d.findByRole("option", { name: "Anna" });
        const input = document.getElementById("tws-raider") as HTMLInputElement;
        expect(input.getAttribute("role")).toBe("combobox");
        expect(input.getAttribute("aria-expanded")).toBe("true");
        expect(input.getAttribute("aria-activedescendant")).toBeNull();
        expect(within(d.getByRole("listbox")).getAllByRole("option").every((o) => o.getAttribute("aria-selected") === "false")).toBe(true);

        fireEvent.keyDown(input, { key: "ArrowDown" });
        expect(input.getAttribute("aria-activedescendant")).toBe("tws-hit-u1");
        expect(d.getByRole("option", { name: "Anna" }).getAttribute("aria-selected")).toBe("true");
        fireEvent.keyDown(input, { key: "ArrowDown" });
        expect(input.getAttribute("aria-activedescendant")).toBe("tws-hit-u3");
        expect(d.getByRole("option", { name: "Anna" }).getAttribute("aria-selected")).toBe("false");
        fireEvent.keyDown(input, { key: "ArrowDown" });
        expect(input.getAttribute("aria-activedescendant")).toBe("tws-hit-u3");
        fireEvent.keyDown(input, { key: "ArrowUp" });
        expect(input.getAttribute("aria-activedescendant")).toBe("tws-hit-u1");
        fireEvent.keyDown(input, { key: "ArrowDown" });

        fireEvent.keyDown(input, { key: "Enter" });
        expect(d.getByText(/Gilt als Freigabe: Annika/)).toBeTruthy();
        await waitFor(() => expect(document.activeElement?.textContent).toBe("Ändern"));
        expect(document.activeElement).not.toBe(document.body);
    });

    it("folds only the hit list away on Escape, the dialog stays", async () => {
        api.searchTwitchMembers.mockResolvedValue({ results: [{ userId: "u1", displayName: "Anna", login: "" }] });
        show();
        await openAdd();
        const d = await dialog();
        type("tws-raider", "an");
        await d.findByRole("option", { name: "Anna" });
        const input = document.getElementById("tws-raider") as HTMLInputElement;
        const notPrevented = fireEvent.keyDown(input, { key: "Escape" });
        expect(notPrevented).toBe(false);
        expect(d.queryByRole("listbox")).toBeNull();
        expect(input.getAttribute("aria-expanded")).toBe("false");
        expect(d.getByText("Streamer hinzufügen")).toBeTruthy();
        fireEvent.keyDown(input, { key: "ArrowDown" });
        expect(d.getByRole("listbox")).toBeTruthy();
    });

    it("searches only from two letters and words a failed search", async () => {
        api.searchTwitchMembers.mockRejectedValue(apiError("member_unknown"));
        show();
        await openAdd();
        const d = await dialog();
        type("tws-raider", "a");
        expect(d.queryByRole("listbox")).toBeNull();
        type("tws-raider", "an");
        expect(await d.findByText("Die Mitgliederliste ist gerade nicht erreichbar.")).toBeTruthy();
    });

    it("assigns a raider to an entry without one from the table", async () => {
        api.searchTwitchMembers.mockResolvedValue({ results: [{ userId: "u1", displayName: "Anna", login: "" }] });
        api.updateTwitchStreamer.mockResolvedValue(view({ streamers: [streamer({ owner: { userId: "u1", userName: "Anna" } })] }));
        const { container } = show();
        fireEvent.click(await screen.findByRole("button", { name: "Ohne Raider · zuordnen" }));
        const d = await dialog();
        expect(d.getByText("Raider zuordnen")).toBeTruthy();
        await waitFor(() => expect(document.activeElement).toBe(document.getElementById("tws-raider")));
        type("tws-raider", "anna");
        fireEvent.click(await d.findByRole("option", { name: "Anna" }));
        fireEvent.click(d.getByRole("button", { name: /Speichern/ }));
        await waitFor(() => expect(api.updateTwitchStreamer).toHaveBeenCalledWith(GUILD, {
            login: "somebody", channelId: "c1", roleId: "", text: "", games: [], userId: "u1", userName: "Anna",
        }));
        await waitFor(() => expect(container.querySelector(".tws-raider")?.textContent).toBe("Anna"));
    });

    it("releases the raider and says what that means", async () => {
        api.getTwitchSettings.mockResolvedValue(view({ streamers: [streamer({ owner: { userId: "u1", userName: "Anna" } })] }));
        api.updateTwitchStreamer.mockResolvedValue(view());
        show();
        await screen.findByRole("link", { name: "somebody" });
        fireEvent.click(screen.getByRole("button", { name: /Bearbeiten/ }));
        const d = await dialog();
        expect(d.getByText("Anna")).toBeTruthy();
        fireEvent.click(d.getByRole("button", { name: /Lösen/ }));
        expect(d.getByText(/Anna verliert die Freigabe/)).toBeTruthy();
        expect((d.getByRole("switch", { name: /Ohne Raider eintragen/ }) as HTMLInputElement).checked).toBe(true);
        fireEvent.click(d.getByRole("button", { name: /Speichern/ }));
        await waitFor(() => expect(api.updateTwitchStreamer).toHaveBeenCalledWith(GUILD, expect.objectContaining({ login: "somebody", userId: "" })));
    });

    it("changes the raider to another one", async () => {
        api.getTwitchSettings.mockResolvedValue(view({ streamers: [streamer({ owner: { userId: "u1", userName: "Anna" } })] }));
        api.searchTwitchMembers.mockResolvedValue({ results: [{ userId: "u2", displayName: "Ben", login: "" }] });
        api.updateTwitchStreamer.mockResolvedValue(view());
        show();
        await screen.findByRole("link", { name: "somebody" });
        fireEvent.click(screen.getByRole("button", { name: /Bearbeiten/ }));
        const d = await dialog();
        fireEvent.click(d.getByRole("button", { name: "Ändern" }));
        type("tws-raider", "be");
        fireEvent.click(await d.findByRole("option", { name: "Ben" }));
        fireEvent.click(d.getByRole("button", { name: /Speichern/ }));
        await waitFor(() => expect(api.updateTwitchStreamer).toHaveBeenCalledWith(GUILD, expect.objectContaining({ userId: "u2", userName: "Ben" })));
    });

    it("keeps the name and the raider when only the role changes", async () => {
        api.getTwitchSettings.mockResolvedValue(view({ streamers: [streamer({ roleId: "r1", games: ["Chess"], owner: { userId: "u1", userName: "Anna" } })] }));
        api.updateTwitchStreamer.mockResolvedValue(view());
        show();
        await screen.findByRole("link", { name: "somebody" });
        fireEvent.click(screen.getByRole("button", { name: /Bearbeiten/ }));
        const d = await dialog();
        expect((document.getElementById("tws-login") as HTMLInputElement).readOnly).toBe(true);
        fireEvent.change(document.getElementById("tws-role") as HTMLElement, { target: { value: "" } });
        fireEvent.click(d.getByRole("button", { name: /Speichern/ }));
        await waitFor(() => expect(api.updateTwitchStreamer).toHaveBeenCalledWith(GUILD, { login: "somebody", channelId: "c1", roleId: "", text: "", games: ["Chess"] }));
    });

    it("warns in the dialog about a role that will not ping and still lets it save", async () => {
        api.getTwitchSettings.mockResolvedValue(view({ mention: NO_PING, streamers: [streamer({ roleId: "r1" })] }));
        api.updateTwitchStreamer.mockResolvedValue(view({ mention: NO_PING }));
        show();
        await screen.findByRole("link", { name: "somebody" });
        fireEvent.click(screen.getByRole("button", { name: /Bearbeiten/ }));
        const d = await dialog();
        expect(document.querySelector(".tws-noping-hint")?.textContent).toContain("@everyone, @here und alle Rollen erwähnen");
        fireEvent.click(d.getByRole("button", { name: /Speichern/ }));
        await waitFor(() => expect(api.updateTwitchStreamer).toHaveBeenCalled());
    });

    it("counts the own text and blocks saving past the limit; removing it clears it", async () => {
        show();
        await openAdd();
        const d = await dialog();
        type("tws-login", "somebody");
        pickChannel();
        noRaider(d);
        fireEvent.click(d.getByRole("button", { name: /Eigenen Text schreiben/ }));
        type("tws-text", "x".repeat(501));
        expect(document.querySelector(".tws-counter-over")?.textContent).toContain("501");
        expect((d.getByRole("button", { name: /Speichern/ }) as HTMLButtonElement).disabled).toBe(true);
        fireEvent.click(d.getByRole("button", { name: /Eigenen Text entfernen/ }));
        expect(document.getElementById("tws-text")).toBeNull();
        expect((d.getByRole("button", { name: /Speichern/ }) as HTMLButtonElement).disabled).toBe(false);
    });

    it("refuses a too long game name visibly and does not save it away", async () => {
        show();
        await openAdd();
        const d = await dialog();
        type("tws-login", "somebody");
        pickChannel();
        noRaider(d);
        type("tws-game", "x".repeat(61));
        fireEvent.click(d.getByRole("button", { name: /Speichern/ }));
        expect(await d.findByText(/60/)).toBeTruthy();
        expect(api.addTwitchStreamer).not.toHaveBeenCalled();
    });

    it("adds game names by Enter and removes them again", async () => {
        show();
        await openAdd();
        await dialog();
        type("tws-game", "Chess");
        fireEvent.keyDown(document.getElementById("tws-game") as HTMLElement, { key: "Enter" });
        const chips = document.querySelector(".tws-games") as HTMLElement;
        expect(chips.textContent).toContain("Chess");
        expect((document.getElementById("tws-game") as HTMLInputElement).value).toBe("");
        fireEvent.click(within(chips).getByRole("button"));
        expect(document.querySelector(".tws-games")).toBeNull();
    });

    it("names the saved streamer, not the pasted link", async () => {
        api.getTwitchSettings.mockResolvedValue(view({ streamers: [] }));
        api.addTwitchStreamer.mockResolvedValue(view({ streamers: [streamer({ login: "somebody" })] }));
        show();
        await openAdd();
        const d = await dialog();
        type("tws-login", "https://twitch.tv/SomeBody");
        pickChannel();
        noRaider(d);
        fireEvent.click(d.getByRole("button", { name: /Speichern/ }));
        await waitFor(() => expect(toast).toHaveBeenCalled());
        expect(toast.mock.calls[0][0]).toContain("somebody");
        expect(toast.mock.calls[0][0]).not.toContain("https");
    });

    it("words a refusal of the server as a toast and keeps the dialog open", async () => {
        api.addTwitchStreamer.mockRejectedValue(apiError("member_has_channel"));
        show();
        await openAdd();
        const d = await dialog();
        type("tws-login", "somebody");
        pickChannel();
        noRaider(d);
        fireEvent.click(d.getByRole("button", { name: /Speichern/ }));
        await waitFor(() => expect(toast).toHaveBeenCalled());
        expect(toast.mock.calls[0]).toEqual(["Diese Person ist schon mit einem anderen Kanal eingetragen.", "err"]);
        expect(screen.getByRole("dialog")).toBeTruthy();
    });

    it("closes on 409 and stops offering writes", async () => {
        api.addTwitchStreamer.mockRejectedValue(apiError("server_switched"));
        show();
        await openAdd();
        const d = await dialog();
        type("tws-login", "somebody");
        pickChannel();
        noRaider(d);
        fireEvent.click(d.getByRole("button", { name: /Speichern/ }));
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
        expect(screen.getByRole("alert")).toBeTruthy();
        expect(screen.queryByRole("button", { name: /Streamer hinzufügen/ })).toBeNull();
        expect(document.querySelector(".tws-actions")).toBeNull();
        expect(document.querySelector(".tws-assign")).toBeNull();
    });
});

describe("the history", () => {
    it("lists the streams of 90 days with words for every number", async () => {
        api.getTwitchHistory.mockResolvedValue({
            guildId: GUILD,
            rows: [historyRow(), historyRow({ streamId: "s2", userName: "Anna", running: true, durationMs: 20 * 60000, outcome: "filtered", messageId: "" })],
        });
        const { container } = show();
        await openTab(/Verlauf/);
        expect(await screen.findByText("2 Streams in 90 Tagen")).toBeTruthy();
        expect(api.getTwitchHistory).toHaveBeenCalledTimes(1);
        expect(screen.getByText("1 Std. 30 Min.")).toBeTruthy();
        expect(screen.getByText("läuft · 20 Min.")).toBeTruthy();
        expect(screen.getAllByText("12 Zuschauer")).toHaveLength(2);
        expect(screen.getByRole("link", { name: "Öffnen" }).getAttribute("href")).toContain(`${GUILD}/c1/m1`);
        expect(screen.getByText("Filter")).toBeTruthy();
        expect(container.querySelector(".tws-hist-table")?.textContent).toContain("#streams");
    });

    it("has one sentence without a stream", async () => {
        show();
        await openTab(/Verlauf/);
        expect(await screen.findByText("In den letzten 90 Tagen ist niemand live gegangen.")).toBeTruthy();
    });

    it("words a failed load and a foreign server", async () => {
        api.getTwitchHistory.mockRejectedValue(apiError("no_active_server"));
        show();
        await openTab(/Verlauf/);
        const alert = await screen.findByRole("alert");
        expect(alert.textContent).not.toContain("no_active_server");
    });

    it("stops on a history of another server", async () => {
        api.getTwitchHistory.mockResolvedValue({ guildId: "222222222222222222", rows: [historyRow()] });
        show();
        await openTab(/Verlauf/);
        expect((await screen.findByRole("alert")).textContent).toMatch(/Server/);
        expect(screen.queryByRole("link", { name: "Öffnen" })).toBeNull();
    });
});

describe("the requests", () => {
    const approveButton = () => within(requestsBlock() as HTMLElement).getByRole("button", { name: /Freigeben/ }) as HTMLButtonElement;
    const rejectButton = () => within(requestsBlock() as HTMLElement).getByRole("button", { name: /Ablehnen/ }) as HTMLButtonElement;
    const openRequests = async () => {
        await openTab(/Anfragen/);
        await screen.findByText("1 offene Anfrage");
    };

    it("counts them at the tab and says so without one", async () => {
        api.getTwitchSettings.mockResolvedValueOnce(view({ requests: [REQUEST] }));
        const { unmount } = show();
        expect((await screen.findByRole("tab", { name: /Anfragen/ })).textContent).toContain("1");
        unmount();
        localStorage.clear();
        show();
        await openTab(/Anfragen/);
        expect(await screen.findByText("Keine offenen Anfragen.")).toBeTruthy();
    });

    it("names raider and login", async () => {
        api.getTwitchSettings.mockResolvedValue(view({ requests: [REQUEST] }));
        show();
        await openRequests();
        const block = requestsBlock() as HTMLElement;
        expect(block.textContent).toContain("Anna");
        expect(block.textContent).toContain("annastream");
    });

    it("approves through the dialog with name and raider fixed", async () => {
        api.getTwitchSettings.mockResolvedValue(view({ requests: [REQUEST] }));
        api.approveTwitchRequest.mockResolvedValue(view({ streamers: [streamer({ login: "annastream", source: "raider", owner: { userId: "u7", userName: "Anna" } })] }));
        show();
        await openRequests();
        fireEvent.click(approveButton());
        const d = await dialog();
        const login = document.getElementById("tws-login") as HTMLInputElement;
        expect(login.value).toBe("annastream");
        expect(login.readOnly).toBe(true);
        expect(d.getByLabelText("Twitch-Name")).toBe(login);
        expect(document.querySelector(".tws-owner")?.textContent).toBe("Anna");
        expect(d.queryByRole("button", { name: /Lösen/ })).toBeNull();
        await waitFor(() => expect(document.activeElement).toBe(document.getElementById("tws-channel")));
        expect((d.getByRole("button", { name: /Freigeben/ }) as HTMLButtonElement).disabled).toBe(true);
        expect(d.getByText("Erst einen Kanal wählen.")).toBeTruthy();
        pickChannel();
        fireEvent.click(d.getByRole("button", { name: /Freigeben/ }));
        await waitFor(() => expect(api.approveTwitchRequest).toHaveBeenCalledWith(GUILD, {
            userId: "u7", login: "annastream", channelId: "c1", roleId: "", text: "", games: [],
        }));
        await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringContaining("annastream")));
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(requestsBlock()).toBeNull();
        expect(screen.getByRole("tab", { name: /Anfragen/ }).querySelector(".subnav-count")).toBeNull();
    });

    it("rejects only after asking", async () => {
        api.getTwitchSettings.mockResolvedValue(view({ requests: [REQUEST] }));
        confirm.mockResolvedValue(false);
        show();
        await openRequests();
        fireEvent.click(rejectButton());
        await waitFor(() => expect(confirm).toHaveBeenCalled());
        expect(api.rejectTwitchRequest).not.toHaveBeenCalled();

        confirm.mockResolvedValue(true);
        api.rejectTwitchRequest.mockResolvedValue(view());
        fireEvent.click(rejectButton());
        await waitFor(() => expect(api.rejectTwitchRequest).toHaveBeenCalledWith(GUILD, "u7", "annastream"));
        await waitFor(() => expect(requestsBlock()).toBeNull());
    });

    it("stops approving at the limit and says why, but rejecting still works", async () => {
        const many = Array.from({ length: 25 }, (_, i) => streamer({ login: `streamer_${i}` }));
        api.getTwitchSettings.mockResolvedValue(view({ streamers: many, requests: [REQUEST] }));
        show();
        await openRequests();
        expect(approveButton().disabled).toBe(true);
        expect(rejectButton().disabled).toBe(false);
        expect((requestsBlock() as HTMLElement).textContent).toContain("Die Liste ist voll");
    });

    it.each(["too_many", "duplicate_streamer"])("words %s in a toast, keeps the dialog and reloads the list", async (code) => {
        api.getTwitchSettings.mockResolvedValue(view({ requests: [REQUEST] }));
        api.approveTwitchRequest.mockRejectedValue(apiError(code));
        show();
        await openRequests();
        fireEvent.click(approveButton());
        const d = await dialog();
        pickChannel();
        fireEvent.click(d.getByRole("button", { name: /Freigeben/ }));
        await waitFor(() => expect(toast).toHaveBeenCalled());
        expect(toast.mock.calls[0][1]).toBe("err");
        expect(toast.mock.calls[0][0]).not.toContain(code);
        await waitFor(() => expect(api.getTwitchSettings).toHaveBeenCalledTimes(2));
        expect(screen.getByRole("dialog")).toBeTruthy();
    });

    it("does not reload on a refusal about the dialog's own input", async () => {
        api.getTwitchSettings.mockResolvedValue(view({ requests: [REQUEST] }));
        api.approveTwitchRequest.mockRejectedValue(apiError("invalid_channel"));
        show();
        await openRequests();
        fireEvent.click(approveButton());
        const d = await dialog();
        pickChannel();
        fireEvent.click(d.getByRole("button", { name: /Freigeben/ }));
        await waitFor(() => expect(toast).toHaveBeenCalled());
        expect(api.getTwitchSettings).toHaveBeenCalledTimes(1);
        expect(screen.getByRole("dialog")).toBeTruthy();
    });

    it("closes the dialog, reloads and says so when the name was changed in the meantime", async () => {
        api.getTwitchSettings.mockResolvedValue(view({ requests: [REQUEST] }));
        api.approveTwitchRequest.mockRejectedValue(apiError("request_changed"));
        show();
        await openRequests();
        fireEvent.click(approveButton());
        const d = await dialog();
        pickChannel();
        api.getTwitchSettings.mockResolvedValue(view({ requests: [{ ...REQUEST, login: "othername" }] }));
        fireEvent.click(d.getByRole("button", { name: /Freigeben/ }));
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
        await waitFor(() => expect((requestsBlock() as HTMLElement).textContent).toContain("othername"));
        expect(toast).toHaveBeenCalledWith(expect.stringContaining("geändert"), "err");
    });

    it("reloads and says so when rejecting a name that was changed in the meantime", async () => {
        api.getTwitchSettings.mockResolvedValue(view({ requests: [REQUEST] }));
        confirm.mockResolvedValue(true);
        api.rejectTwitchRequest.mockRejectedValue(apiError("request_changed"));
        show();
        await openRequests();
        api.getTwitchSettings.mockResolvedValue(view({ requests: [{ ...REQUEST, login: "othername" }] }));
        fireEvent.click(rejectButton());
        await waitFor(() => expect((requestsBlock() as HTMLElement).textContent).toContain("othername"));
        expect(toast).toHaveBeenCalledWith(expect.stringContaining("geändert"), "err");
        expect(api.getTwitchSettings).toHaveBeenCalledTimes(2);
    });

    it("reloads when the request is gone", async () => {
        api.getTwitchSettings.mockResolvedValue(view({ requests: [REQUEST] }));
        api.approveTwitchRequest.mockRejectedValue(apiError("not_found"));
        show();
        await openRequests();
        fireEvent.click(approveButton());
        const d = await dialog();
        pickChannel();
        api.getTwitchSettings.mockResolvedValue(view());
        fireEvent.click(d.getByRole("button", { name: /Freigeben/ }));
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
        await waitFor(() => expect(requestsBlock()).toBeNull());
        expect(api.getTwitchSettings).toHaveBeenCalledTimes(2);
    });

    it("stops writes on 409 after a server switch", async () => {
        api.getTwitchSettings.mockResolvedValue(view({ requests: [REQUEST] }));
        confirm.mockResolvedValue(true);
        api.rejectTwitchRequest.mockRejectedValue(apiError("server_switched"));
        show();
        await openRequests();
        fireEvent.click(rejectButton());
        expect(await screen.findByRole("alert")).toBeTruthy();
        // the block stays readable, its buttons are gone
        expect(requestsBlock()).not.toBeNull();
        expect(screen.queryByRole("button", { name: /Freigeben/ })).toBeNull();
        expect(screen.queryByRole("button", { name: /Ablehnen/ })).toBeNull();
    });
});

describe("removing", () => {
    const trash = () => screen.getByRole("button", { name: /Entfernen/ });

    it("asks first and does nothing on no", async () => {
        confirm.mockResolvedValue(false);
        show();
        await screen.findByRole("link", { name: "somebody" });
        fireEvent.click(trash());
        await waitFor(() => expect(confirm).toHaveBeenCalled());
        expect(api.removeTwitchStreamer).not.toHaveBeenCalled();
    });

    it("removes on yes and takes the answer over", async () => {
        confirm.mockResolvedValue(true);
        api.removeTwitchStreamer.mockResolvedValue(view({ streamers: [] }));
        show();
        await screen.findByRole("link", { name: "somebody" });
        fireEvent.click(trash());
        await waitFor(() => expect(api.removeTwitchStreamer).toHaveBeenCalledWith(GUILD, "somebody"));
        expect(await screen.findByText("Noch kein Streamer eingetragen.")).toBeTruthy();
    });

    it("reports a failure in words", async () => {
        confirm.mockResolvedValue(true);
        api.removeTwitchStreamer.mockRejectedValue(apiError("not_found"));
        show();
        await screen.findByRole("link", { name: "somebody" });
        fireEvent.click(trash());
        await waitFor(() => expect(toast).toHaveBeenCalled());
        expect(toast.mock.calls[0][1]).toBe("err");
        expect(toast.mock.calls[0][0]).not.toContain("not_found");
    });
});
