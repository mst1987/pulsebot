// The Einstellungen page's section rail and save bar: every section opens a
// panel, a limited settings user never sees the full-admin sections or the
// credentials, an old section id lands where its setting lives now, and the
// save bar follows the draft — sending the access fields only when the server
// would accept them and never the connection blocks (each modal saves its own).
//
// The sections are the page's grouped text list (pages/settings/SettingsNav.tsx, #1169)
// left of the page, with a link to the other settings page under a rule; below 900 px
// the same markup is a wrapping row — that switch is CSS
// (test/web-client/conventions/ui/sectionNav.test.js).
//
// The big panels (permission matrix, category matrix, Discord servers) have
// their own tests; here they are stand-ins that show which panel is open.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Outlet, Route, Routes, useLocation, useNavigationType } from "react-router-dom";
import { JobsProvider } from "../../../components/shell/Jobs";
import { ConfirmProvider } from "../../../components/ui/overlay/Modal";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../../../api";
import type { AdminConfig, SettingsData } from "../../../api";
import { SETTINGS_SECTIONS, sectionLabel, sectionsFor } from "../../../lib/settings/settingsSections";
import { adminUser, renderPage } from "../../../test/render";
import { switchLang } from "../../../test/i18n";
import type { CategoryVersions } from "../categories/CategoryVersionPick";
import SettingsPage from "../SettingsPage";

vi.mock("../../../api", async (orig) => ({
    ...(await orig<typeof import("../../../api")>()),
    getSettings: vi.fn(),
    updateSettings: vi.fn(),
    getIngestTokens: vi.fn(),
    getAvailabilityPanels: vi.fn(),
    getCategorySwitch: vi.fn(),
    getCategoryDeactivate: vi.fn(),
    closeCategory: vi.fn(),
}));

vi.mock("../access/RolePermissions", () => ({ default: () => <div>Panel Berechtigungen</div> }));
vi.mock("../access/BotCommandAccess", () => ({ default: () => <div>Panel Bot-Befehle</div> }));
vi.mock("../discord/SettingsDiscordServers", () => ({ default: () => <div>Panel Discord-Server</div> }));
vi.mock("../connections/SettingsRaidhelperRetirement", () => ({ default: () => null }));
// The reminder rules moved into Kategorien (#1169); the stand-in shows which
// categories the page hands over.
vi.mock("../discord/SettingsReminders", () => ({
    default: ({ onlyIds }: { onlyIds?: string[] }) => <div>{`Panel Erinnerungen ${(onlyIds || []).join(",")}`}</div>,
}));
// The category matrix edits the per-category maps through its callbacks; the
// stand-in clears the first category's sheet url the way its field would, and
// holds the real version picker, whose switch dialog and save the page runs.
vi.mock("../categories/CategoryMatrix", async () => {
    const { default: CategoryVersionPick } = await import("../categories/CategoryVersionPick");
    return { default: ({ onSheet, onPlanning, availabilityPanels, onToggleCategory, missing = [], onCloseCategory, closeBlocked, versions, categories, categoryIds }: {
        versions: CategoryVersions;
        categories: { id: string; name: string }[];
        categoryIds: string[];
        onSheet: (id: string, sheet: { url: string; name: string }) => void;
        onPlanning?: (id: string, mode: "raidplan" | "sheet") => void;
        availabilityPanels?: { panels: { categoryId: string }[]; channels: { id: string }[]; onChange: (id: string, panel: unknown) => void };
        onToggleCategory: (id: string) => void;
        missing?: { categoryId: string; name: string }[];
        onCloseCategory?: (c: unknown) => void;
        closeBlocked?: boolean;
    }) => (
        <div>
            Panel Kategorien
            {categoryIds.map((id) => <CategoryVersionPick key={id} categoryId={id} name={categories.find((c) => c.id === id)?.name || id} versions={versions} />)}
            <button type="button" onClick={() => onToggleCategory("cat1")}>Montag umschalten</button>
            {missing.map((m) => (
                <button key={m.categoryId} type="button" disabled={closeBlocked} onClick={() => onCloseCategory && onCloseCategory(m)}>{`${m.name} abschließen …`}</button>
            ))}
            <button type="button" onClick={() => onSheet("cat1", { url: "", name: "Montag-Sheet" })}>Sheet-URL leeren</button>
            {onPlanning && <button type="button" onClick={() => onPlanning("cat2", "raidplan")}>Mittwoch mit Raidplan</button>}
            {availabilityPanels && (
                <>
                    <output data-testid="panels">{availabilityPanels.panels.map((p) => p.categoryId).join(",")}|{availabilityPanels.channels.map((c) => c.id).join(",")}</output>
                    <button type="button" onClick={() => availabilityPanels.onChange("cat2", { categoryId: "cat2", channelId: "n1", postedAt: 1, url: "" })}>Panel posten</button>
                </>
            )}
        </div>
    ) };
});

function config(over: Partial<AdminConfig> = {}): AdminConfig {
    return {
        adminRoleIds: ["r1"], rolePermissions: {}, baseAccess: {}, userPermissions: {},
        guildId: "g1", raidhelperServerId: "", officerRoleId: "", applicationChannelId: "",
        highestBidsChannelId: "", highestBidsMessageId: "",
        categoryIds: ["cat1"], categoryRoles: {}, raidDefaults: { channelId: "" },
        categoryRaidTemplate: {}, blizzard: { clientId: "", region: "eu", realmSlug: "thunderstrike", namespace: "" },
        categoryLootTool: {},
        categorySheets: { cat1: { url: "https://docs.google.com/a", name: "Montag-Sheet" }, cat2: { url: " https://docs.google.com/b ", name: "Mittwoch" } },
        ...over,
    };
}

function settings(over: Partial<SettingsData> = {}): SettingsData {
    return {
        config: config(), canManageAccess: true, areas: [], raidsheets: [],
        roles: [{ id: "r1", name: "Offizier" }],
        categories: [{ id: "cat1", name: "Montag" }, { id: "cat2", name: "Mittwoch" }],
        channels: [{ id: "ch1", name: "raids", category: "" }],
        bot: { online: true, readySince: 0, guildName: "Pulse" },
        servers: { events: [] },
        activeGuildId: "g1",
        ...over,
    };
}

/** The bot language card; the picture card has an own-value switch of its own (#961). */
const langCard = async () => {
    await waitFor(() => expect(document.querySelector(".bot-lang")).not.toBeNull());
    return within(document.querySelector(".bot-lang") as HTMLElement);
};
/** The card with the picture switches of the bot messages (#961). */
const visualsCard = async () => {
    await waitFor(() => expect(document.querySelector(".bot-visuals")).not.toBeNull());
    return within(document.querySelector(".bot-visuals") as HTMLElement);
};

const limited = () => settings({ canManageAccess: false, config: config({ adminRoleIds: undefined as unknown as string[], rolePermissions: undefined }) });

const nav = () => screen.getByRole("navigation", { name: "Einstellungs-Bereiche" });
const entry = (label: string) => within(nav()).getByRole("button", { name: new RegExp(`^${label}`) });

beforeEach(() => {
    window.localStorage.clear();
    vi.mocked(api.getSettings).mockReset().mockResolvedValue(settings());
    vi.mocked(api.updateSettings).mockReset().mockImplementation(async (partial) => ({ config: { ...config(), ...partial } as AdminConfig }));
    vi.mocked(api.getIngestTokens).mockReset().mockResolvedValue({ tokens: [] });
    vi.mocked(api.getAvailabilityPanels).mockReset().mockResolvedValue({ panels: [{ categoryId: "cat1", channelId: "n1", postedAt: 1, url: "" }], links: {}, maxLinks: 5 });
});

describe("the section list (#1169)", () => {
    it("sits left of the page head and the open section, which keeps its width rule", async () => {
        const { container } = renderPage(<SettingsPage scope="all" />, { route: "/settings/all?section=zugangsdaten" });
        const list = await screen.findByRole("navigation", { name: "Einstellungs-Bereiche" });
        expect(list).toHaveClass("snav");
        const layout = list.closest(".snav-layout")!;
        const main = layout.querySelector(":scope > .snav-main")!;
        expect(main.querySelector(".settings-head")).not.toBeNull();
        expect(container.querySelector(".snav-main > .settings-panel")).toHaveAttribute("data-section", "zugangsdaten");
        // the section's own head with its name stays in the content
        expect(main.querySelector(".settings-panel .part-head")).toHaveTextContent("Zugangsdaten");
    });

    it("counts the categories from the draft, so the badge follows an unsaved edit", async () => {
        vi.mocked(api.getSettings).mockResolvedValue(settings({ config: config({ categoryIds: ["cat1", "cat2"] }) }));
        renderPage(<SettingsPage />, { route: "/settings?section=raidchars" });
        await waitFor(() => expect(within(entry("Kategorien")).getByText("2")).toBeInTheDocument());
        expect(entry("Kategorien")).toHaveAccessibleName("Kategorien · 2 aktive Raid-Kategorien");
    });

    it("remembers a section opened through a link, so the plain menu entry lands there next time", async () => {
        const first = renderPage(<SettingsPage />, { route: "/settings?section=logs" });
        expect(await screen.findByText("Log-Auswertung je Version")).toBeInTheDocument();
        // the old id is rewritten to its new one (#1169), and that is what is remembered
        await waitFor(() => expect(window.localStorage.getItem("eh-settings-section")).toBe("\"kanaele\""));
        first.unmount();
        renderPage(<SettingsPage />, { route: "/settings" });
        await waitFor(() => expect(entry("Kanäle")).toHaveAttribute("aria-current", "true"));
    });

    it("keeps the page mounted on a pick, so an unsaved draft survives it", async () => {
        const user = userEvent.setup();
        renderPage(<SettingsPage />, { route: "/settings?section=raids" });
        await user.selectOptions(await screen.findByRole("combobox", { name: "Raid-Ankündigungen" }), "ch1");
        expect(screen.getByText("1 ungespeicherte Änderung")).toBeInTheDocument();
        await user.click(entry("Kategorien"));
        expect(await screen.findByText("Panel Kategorien")).toBeInTheDocument();
        expect(screen.getByText("1 ungespeicherte Änderung")).toBeInTheDocument();
    });
});

describe("the channel table (#1169)", () => {
    const withBank = (over: Partial<SettingsData> = {}) => settings({
        config: config({ guildBankChannelId: "ch1" }),
        ...over,
    });

    it("lists every channel and role in one table with row heads", async () => {
        vi.mocked(api.getSettings).mockResolvedValue(withBank());
        renderPage(<SettingsPage />, { route: "/settings?section=kanaele" });
        const table = await screen.findByRole("table");
        const heads = within(table).getAllByRole("rowheader").map((th) => th.textContent);
        expect(heads).toEqual(expect.arrayContaining(["Raid-Ankündigungen", "Bewerbungen", "Wer Bewerbungen sieht", "Gildenbank"]));
        expect(screen.getByText("Kanäle einer Kategorie (Anmeldung, Setup, Zentrale) bleiben bei der Kategorie.")).toBeInTheDocument();
    });

    it("saves a changed guild bank channel with the server the page loaded", async () => {
        const user = userEvent.setup();
        vi.mocked(api.getSettings).mockResolvedValue(settings({ channels: [{ id: "ch1", name: "raids", category: "" }, { id: "ch2", name: "bank", category: "" }] }));
        renderPage(<SettingsPage />, { route: "/settings?section=kanaele" });
        await user.selectOptions(await screen.findByRole("combobox", { name: "Gildenbank" }), "ch2");
        await user.click(screen.getByRole("button", { name: "Speichern" }));
        await waitFor(() => expect(api.updateSettings).toHaveBeenCalledTimes(1));
        expect(vi.mocked(api.updateSettings).mock.calls[0][0]).toMatchObject({ guildBankChannelId: "ch2", serverSettingsGuildId: "g1" });
    });

    it("shows the guild bank channel read-only to a limited user", async () => {
        const base = limited();
        vi.mocked(api.getSettings).mockResolvedValue({ ...base, config: { ...base.config, guildBankChannelId: "ch1" } });
        renderPage(<SettingsPage />, { route: "/settings?section=kanaele" });
        await screen.findByRole("table");
        expect(screen.queryByRole("combobox", { name: "Gildenbank" })).not.toBeInTheDocument();
        expect(document.querySelector(".skt-read")).toHaveAttribute("data-tip", "Nur Voll-Admins ändern diesen Kanal.");
    });

    it("opens the Twitch page from the Twitch row", async () => {
        const user = userEvent.setup();
        renderPage(<SettingsPage />, { route: "/settings?section=kanaele", path: "/settings" });
        await user.click(await screen.findByRole("button", { name: "Zur Twitch-Seite" }));
        // the settings route is left: the streamers live on their own page (Gilde > Twitch)
        await waitFor(() => expect(screen.queryByRole("table")).not.toBeInTheDocument());
    });

    it("keeps only a line with the link to the Twitch page in the bot appearance", async () => {
        vi.mocked(api.getSettings).mockResolvedValue(settings({ twitchRequestsOpen: 2 }));
        renderPage(<SettingsPage />, { route: "/settings?section=auftritt" });
        const link = await screen.findByRole("link", { name: "Zur Twitch-Seite" });
        expect(link).toHaveAttribute("href", "/twitch");
        expect(screen.getByText(/2 offene Anfragen/)).toBeInTheDocument();
    });
});

describe("the log channels of the active server (#921)", () => {
    const versions = [{ id: "tbc", label: "TBC Anniversary", short: "TBC" }, { id: "forever", label: "WoW Forever", short: "Forever" }];
    const withLogs = (over: Partial<SettingsData> = {}) => settings({
        config: config({ serverSettings: { g1: { logChannels: [{ channelId: "ch1", versionId: "tbc" }] }, g2: { logChannels: [{ channelId: "x", versionId: "" }] } } }),
        gameVersions: versions,
        ...over,
    });

    it("shows the active server's channels with their version and sends a changed version", async () => {
        const user = userEvent.setup();
        vi.mocked(api.getSettings).mockResolvedValue(withLogs());
        renderPage(<SettingsPage />, { route: "/settings?section=logs" });

        const version = await screen.findByRole("combobox", { name: "Spielversion für #raids" });
        expect(version).toHaveValue("tbc");
        // the other server's channel stays out of this page
        expect(screen.queryByText("x")).not.toBeInTheDocument();

        await user.selectOptions(version, "forever");
        expect(screen.getByText("1 ungespeicherte Änderung")).toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: "Speichern" }));
        await waitFor(() => expect(api.updateSettings).toHaveBeenCalledTimes(1));
        expect(vi.mocked(api.updateSettings).mock.calls[0][0]).toMatchObject({
            logChannels: [{ channelId: "ch1", versionId: "forever" }],
            // the server the page loaded, so a switch in another tab is refused (409)
            serverSettingsGuildId: "g1",
        });
    });

    it("leaves the log channels out when another field is saved, so a switched session cannot overwrite them", async () => {
        const user = userEvent.setup();
        vi.mocked(api.getSettings).mockResolvedValue(withLogs());
        renderPage(<SettingsPage />, { route: "/settings?section=raids" });
        await user.selectOptions(await screen.findByRole("combobox", { name: "Raid-Ankündigungen" }), "ch1");
        await user.click(screen.getByRole("button", { name: "Speichern" }));
        await waitFor(() => expect(api.updateSettings).toHaveBeenCalledTimes(1));
        const body = vi.mocked(api.updateSettings).mock.calls[0][0];
        expect("logChannels" in body).toBe(false);
        // #924: the raid channel is the active server's own value; the active categories always go
        // along (#926) - both with the server the page loaded
        expect(body).toMatchObject({ raidDefaults: { channelId: "ch1" }, categoryIds: ["cat1"], serverSettingsGuildId: "g1" });
    });

    it("says the server was switched when the save is refused for it", async () => {
        const user = userEvent.setup();
        vi.mocked(api.getSettings).mockResolvedValue(withLogs());
        vi.mocked(api.updateSettings).mockRejectedValue({ code: "server_switched", message: "raw" });
        renderPage(<SettingsPage />, { route: "/settings?section=logs" });
        await user.selectOptions(await screen.findByRole("combobox", { name: "Spielversion für #raids" }), "forever");
        await user.click(screen.getByRole("button", { name: "Speichern" }));
        expect(await screen.findByText(/in einem anderen Tab gewechselt/)).toBeInTheDocument();
        // the draft stays, nothing was saved
        expect(screen.getByText("1 ungespeicherte Änderung")).toBeInTheDocument();
    });

    it("removes a channel", async () => {
        const user = userEvent.setup();
        vi.mocked(api.getSettings).mockResolvedValue(withLogs());
        renderPage(<SettingsPage />, { route: "/settings?section=logs" });
        await user.click(await screen.findByRole("button", { name: "Kanal entfernen" }));
        await user.click(screen.getByRole("button", { name: "Speichern" }));
        await waitFor(() => expect(api.updateSettings).toHaveBeenCalledTimes(1));
        expect(vi.mocked(api.updateSettings).mock.calls[0][0].logChannels).toEqual([]);
    });

    it("always sends intake as a boolean, so a row without the switch is no intake", async () => {
        const user = userEvent.setup();
        vi.mocked(api.getSettings).mockResolvedValue(withLogs());
        renderPage(<SettingsPage />, { route: "/settings?section=logs" });
        await user.selectOptions(await screen.findByRole("combobox", { name: "Spielversion für #raids" }), "forever");
        await user.click(screen.getByRole("button", { name: "Speichern" }));
        await waitFor(() => expect(api.updateSettings).toHaveBeenCalledTimes(1));
        expect(vi.mocked(api.updateSettings).mock.calls[0][0].logChannels).toEqual([{ channelId: "ch1", versionId: "forever", intake: false }]);
    });

    it("without an active server shows a hint and sends no log channels", async () => {
        const user = userEvent.setup();
        vi.mocked(api.getSettings).mockResolvedValue(withLogs({ activeGuildId: "" }));
        renderPage(<SettingsPage />, { route: "/settings?section=logs" });
        expect(await screen.findByText("Log-Kanäle gelten je Server. Wähle zuerst einen Server aus.")).toBeInTheDocument();
        expect(screen.queryByRole("combobox", { name: /Spielversion für/ })).not.toBeInTheDocument();

        // the raid channel stands in the same table (Kanäle, #1169)
        await user.selectOptions(await screen.findByRole("combobox", { name: "Raid-Ankündigungen" }), "ch1");
        await user.click(screen.getByRole("button", { name: "Speichern" }));
        await waitFor(() => expect(api.updateSettings).toHaveBeenCalledTimes(1));
        expect("logChannels" in vi.mocked(api.updateSettings).mock.calls[0][0]).toBe(false);
        // the categories go to the first server's part then: an empty id lets the server fall back
        expect(vi.mocked(api.updateSettings).mock.calls[0][0].serverSettingsGuildId).toBe("");
    });
});

describe("the sections", () => {
    it("lists the active server's sections under Server-Einstellungen and the shared ones under Bot & Verbund (#957, #1169)", async () => {
        const first = renderPage(<SettingsPage />, { route: "/settings" });
        await screen.findByRole("navigation", { name: "Einstellungs-Bereiche" });
        const labels = () => within(nav()).getAllByRole("button").map((b) => b.querySelector(".snav-text")?.textContent);
        const heads = () => [...nav().querySelectorAll(".snav-head")].map((h) => h.textContent);
        expect(labels()).toEqual(sectionsFor("server", true).map(sectionLabel));
        expect(labels()).toEqual(["Zugang", "Kategorien", "Kanäle", "Bot-Auftritt", "Spielversion", "Quellen"]);
        // the first group carries the server's name
        expect(heads()).toEqual(["Pulse", "Discord", "Spiel"]);
        expect(within(nav()).getByRole("link", { name: "Bot & Verbund →" })).toHaveAttribute("href", "/settings/all");
        first.unmount();

        renderPage(<SettingsPage scope="all" />, { route: "/settings/all" });
        await screen.findByRole("navigation", { name: "Einstellungs-Bereiche" });
        expect(labels()).toEqual(sectionsFor("all", true).map(sectionLabel));
        expect(labels()).toEqual(["Server & Verbund", "Voll-Admins", "Zugangsdaten", "Spielversionen", "Addons"]);
        expect(heads()).toEqual(["Verbund", "Technik"]);
        expect(within(nav()).getByRole("link", { name: "← Server-Einstellungen" })).toHaveAttribute("href", "/settings");
        // every section stands on exactly one of the two pages
        expect([...sectionsFor("server", true), ...sectionsFor("all", true)].map((s) => s.id).sort()).toEqual(SETTINGS_SECTIONS.map((s) => s.id).sort());
    });

    it.each([["server" as const, "/settings"], ["all" as const, "/settings/all"]])("opens a panel for every section of the %s page", async (scope, route) => {
        const user = userEvent.setup();
        const { container } = renderPage(<SettingsPage scope={scope} />, { route });
        await screen.findByRole("navigation", { name: "Einstellungs-Bereiche" });

        for (const s of sectionsFor(scope, true)) {
            await user.click(entry(sectionLabel(s)));
            await waitFor(() => expect(entry(sectionLabel(s))).toHaveAttribute("aria-current", "true"));
            const panel = container.querySelector(".settings-panel")!;
            expect({ section: s.id, hasPanel: panel.childElementCount > 0 && panel.textContent !== "" }).toEqual({ section: s.id, hasPanel: true });
        }
    });

    it("keeps the entries plain text and counts what is missing", async () => {
        const first = renderPage(<SettingsPage scope="all" />, { route: "/settings/all" });
        await screen.findByRole("navigation", { name: "Einstellungs-Bereiche" });
        // #1169: a text list - hierarchy by type and spacing, no icon per entry
        expect(nav().querySelector("img, [data-icon]")).toBeNull();
        // Bot online, but Battle.net, Warcraft Logs, the AI key, the GitHub token (#818) and a loot-sync token missing.
        // The Twitch app is missing as well, but counts only once a streamer is entered.
        await waitFor(() => expect(within(entry("Zugangsdaten")).getByText("5")).toBeInTheDocument());
        expect(entry("Zugangsdaten")).toHaveAttribute("data-tip", "5 Verbindungen nicht eingerichtet");
        expect(entry("Zugangsdaten")).toHaveAccessibleName("Zugangsdaten · 5 Verbindungen nicht eingerichtet");
        first.unmount();

        renderPage(<SettingsPage />, { route: "/settings" });
        await screen.findByRole("navigation", { name: "Einstellungs-Bereiche" });
        await waitFor(() => expect(within(entry("Kategorien")).getByText("1")).toBeInTheDocument());
        expect(entry("Kategorien")).toHaveAttribute("data-tip", "1 aktive Raid-Kategorien");
        expect(entry("Kanäle").querySelector(".badge")).toBeNull();
    });

    it("sends an id merged away in the redesign to the section that holds the setting now", async () => {
        renderPage(<SettingsPage />, { route: "/settings?section=raidchars" });
        expect(await screen.findByText("Panel Kategorien")).toBeInTheDocument();
        expect(entry("Kategorien")).toHaveAttribute("aria-current", "true");
    });
});

describe("a limited settings user", () => {
    it("never sees the full-admin sections, not even through a link", async () => {
        vi.mocked(api.getSettings).mockResolvedValue(limited());
        renderPage(<SettingsPage />, { route: "/settings?section=berechtigungen" });
        await screen.findByRole("navigation", { name: "Einstellungs-Bereiche" });

        expect(within(nav()).queryByRole("button", { name: /^Berechtigungen/ })).not.toBeInTheDocument();
        expect(within(nav()).queryByRole("button", { name: /^Discord-Server/ })).not.toBeInTheDocument();
        expect(screen.queryByText("Panel Berechtigungen")).not.toBeInTheDocument();
        expect(entry(sectionLabel(sectionsFor("server", false)[0]))).toHaveAttribute("aria-current", "true");
    });

    it("stays on System › Einstellungen with an old link to a shared section: no redirect to a page it may not open (#957)", async () => {
        vi.mocked(api.getSettings).mockResolvedValue(limited());
        renderPage(<SettingsPage />, { route: "/settings?section=discordserver" });
        await screen.findByRole("navigation", { name: "Einstellungs-Bereiche" });
        expect(screen.queryByText("Panel Discord-Server")).not.toBeInTheDocument();
        expect(entry(sectionLabel(sectionsFor("server", false)[0]))).toHaveAttribute("aria-current", "true");
    });

    it("sees only the Battle.net card among the connections", async () => {
        vi.mocked(api.getSettings).mockResolvedValue(limited());
        renderPage(<SettingsPage scope="all" />, { route: "/settings/all?section=zugangsdaten" });

        expect(await screen.findByText("Battle.net / Armory")).toBeInTheDocument();
        for (const hidden of ["Discord & Raid-Helper", "Warcraft Logs", "KI-Formulierung", "Loot-Sync"]) {
            expect({ hidden, shown: !!screen.queryByText(hidden) }).toEqual({ hidden, shown: false });
        }
        expect(api.getIngestTokens).not.toHaveBeenCalled();
        expect(within(entry("Zugangsdaten")).getByText("1")).toBeInTheDocument();
    });

    it("sees every connection card as a full admin", async () => {
        renderPage(<SettingsPage scope="all" />, { route: "/settings/all?section=verbindungen" });
        for (const shown of ["Battle.net / Armory", "Discord & Raid-Helper", "Warcraft Logs", "KI-Formulierung", "Loot-Sync"]) {
            expect(await screen.findByText(shown)).toBeInTheDocument();
        }
    });
});

describe("the save bar", () => {
    it("appears as soon as the draft differs, counts the changes and can throw them away", async () => {
        const user = userEvent.setup();
        renderPage(<SettingsPage />, { route: "/settings?section=raids" });

        const channel = await screen.findByRole("combobox", { name: "Raid-Ankündigungen" });
        expect(screen.queryByRole("button", { name: "Speichern" })).not.toBeInTheDocument();
        expect(document.querySelector("form")).toBeNull();

        await user.selectOptions(channel, "ch1");
        expect(screen.getByText("1 ungespeicherte Änderung")).toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: "Verwerfen" }));
        expect(screen.queryByText(/ungespeicherte/)).not.toBeInTheDocument();
        expect(screen.getByRole("combobox", { name: "Raid-Ankündigungen" })).toHaveValue("");
        expect(api.updateSettings).not.toHaveBeenCalled();
    });

    it("sends no untouched access field as a full admin (#925), and never the connection blocks", async () => {
        const user = userEvent.setup();
        renderPage(<SettingsPage />, { route: "/settings?section=raids" });

        await user.selectOptions(await screen.findByRole("combobox", { name: "Raid-Ankündigungen" }), "ch1");
        await user.click(screen.getByRole("button", { name: "Speichern" }));

        await waitFor(() => expect(api.updateSettings).toHaveBeenCalledTimes(1));
        const body = vi.mocked(api.updateSettings).mock.calls[0][0];
        expect(body).toMatchObject({ raidDefaults: { channelId: "ch1" } });
        // the active server is per session: an old tab must not write its rights onto another server
        for (const field of ["adminRoleIds", "rolePermissions", "baseAccess", "userPermissions", "orgaRoleIds"]) {
            expect({ field, sent: field in body }).toEqual({ field, sent: false });
        }
        for (const block of ["anthropic", "warcraftlogsV2", "blizzard", "guildId", "raidhelperServerId"]) {
            expect({ block, sent: block in body }).toEqual({ block, sent: false });
        }
        expect(await screen.findByText("Gespeichert.")).toBeInTheDocument();
        await waitFor(() => expect(screen.queryByText(/ungespeicherte/)).not.toBeInTheDocument());
    });

    it("shows the server's own bot language, marks the draft dirty on a switch and sends it on save", async () => {
        const user = userEvent.setup();
        vi.mocked(api.getSettings).mockResolvedValue(settings({ config: config({ botLanguage: "en", botLanguageOwn: true, botLanguageDefault: "de" }) }));
        renderPage(<SettingsPage />, { route: "/settings?section=auftritt" });
        expect(await (await langCard()).findByRole("switch", { name: "Eigener Wert für Pulse: Sprache" })).toBeChecked();

        const group = await screen.findByRole("radiogroup", { name: "Sprache der Bot-Nachrichten" });
        expect(within(group).getByRole("radio", { name: "English" })).toHaveAttribute("aria-checked", "true");
        expect(screen.queryByText(/ungespeicherte/)).not.toBeInTheDocument();

        await user.click(within(group).getByRole("radio", { name: "Deutsch" }));
        expect(screen.getByText("1 ungespeicherte Änderung")).toBeInTheDocument();
        expect(screen.getByText("Bot-Sprache: Deutsch")).toBeInTheDocument();

        await user.click(screen.getByRole("button", { name: "Speichern" }));
        await waitFor(() => expect(api.updateSettings).toHaveBeenCalledTimes(1));
        expect(vi.mocked(api.updateSettings).mock.calls[0][0]).toMatchObject({ botLanguage: "de", serverSettingsGuildId: "g1" });
    });

    it("shows a server without an own bot language on the default (German when none is sent)", async () => {
        renderPage(<SettingsPage />, { route: "/settings?section=auftritt" });
        expect(await (await langCard()).findByRole("switch", { name: "Eigener Wert für Pulse: Sprache" })).not.toBeChecked();
        expect(screen.queryByRole("radiogroup", { name: "Sprache der Bot-Nachrichten" })).not.toBeInTheDocument();
        expect((await langCard()).getByText(/Mit dem Standard synchronisiert/)).toHaveTextContent("Mit dem Standard synchronisiert: Deutsch.");
    });

    it("gives the active server an own bot language through the switch", async () => {
        const user = userEvent.setup();
        vi.mocked(api.getSettings).mockResolvedValue(settings({ config: config({ botLanguage: "en", botLanguageDefault: "en", botLanguageOwn: false }) }));
        renderPage(<SettingsPage />, { route: "/settings?section=auftritt" });

        await user.click(await (await langCard()).findByRole("switch", { name: "Eigener Wert für Pulse: Sprache" }));
        const group = screen.getByRole("radiogroup", { name: "Sprache der Bot-Nachrichten" });
        expect(within(group).getByRole("radio", { name: "English" })).toHaveAttribute("aria-checked", "true");
        await user.click(within(group).getByRole("radio", { name: "Deutsch" }));
        expect(screen.getByText("Bot-Sprache: Deutsch")).toBeInTheDocument();

        await user.click(screen.getByRole("button", { name: "Speichern" }));
        await waitFor(() => expect(api.updateSettings).toHaveBeenCalledTimes(1));
        expect(vi.mocked(api.updateSettings).mock.calls[0][0]).toMatchObject({ botLanguage: "de", serverSettingsGuildId: "g1" });
    });

    it("drops the server's own bot language with \"Auf Standard zurücksetzen\" (sends null)", async () => {
        const user = userEvent.setup();
        vi.mocked(api.getSettings).mockResolvedValue(settings({ config: config({ botLanguage: "en", botLanguageDefault: "de", botLanguageOwn: true }) }));
        renderPage(<SettingsPage />, { route: "/settings?section=auftritt" });

        await user.click(await (await langCard()).findByRole("button", { name: "Auf Standard zurücksetzen" }));
        expect((await langCard()).getByRole("switch", { name: "Eigener Wert für Pulse: Sprache" })).not.toBeChecked();
        expect(screen.getByText("Bot-Sprache: Standard verwenden (Deutsch)")).toBeInTheDocument();

        await user.click(screen.getByRole("button", { name: "Speichern" }));
        await waitFor(() => expect(api.updateSettings).toHaveBeenCalledTimes(1));
        expect(vi.mocked(api.updateSettings).mock.calls[0][0]).toMatchObject({ botLanguage: null, serverSettingsGuildId: "g1" });
    });

    it("never edits the default on the server page, not even without an active server (#1169)", async () => {
        vi.mocked(api.getSettings).mockResolvedValue(settings({ activeGuildId: "", config: config({ botLanguage: "de", botLanguageDefault: "de" }) }));
        renderPage(<SettingsPage />, { route: "/settings?section=auftritt" });

        const card = await langCard();
        expect(card.getByText("Standard aller Server")).toBeInTheDocument();
        expect(card.getByText(/Mit dem Standard synchronisiert/)).toHaveTextContent("Deutsch");
        expect(card.queryByRole("switch")).not.toBeInTheDocument();
        expect(screen.queryByRole("radiogroup", { name: "Sprache der Bot-Nachrichten" })).not.toBeInTheDocument();
    });

    it("links a full admin to the defaults under Bot & Verbund › Spielversionen (#1169)", async () => {
        vi.mocked(api.getSettings).mockResolvedValue(settings({ config: config({ botLanguageOwn: false }) }));
        renderPage(<SettingsPage />, { route: "/settings?section=auftritt" });
        const link = (await langCard()).getByRole("link", { name: "Bot & Verbund › Spielversionen" });
        expect(link).toHaveAttribute("href", "/settings/all?section=spielversionen");
    });

    it("tells the user to pick a server first when the save answers no_active_server", async () => {
        const user = userEvent.setup();
        vi.mocked(api.getSettings).mockResolvedValue(settings({ activeGuildId: "" }));
        vi.mocked(api.updateSettings).mockRejectedValue(Object.assign(new Error("no_active_server"), { code: "no_active_server" }));
        renderPage(<SettingsPage />, { route: "/settings?section=raids" });

        await user.selectOptions(await screen.findByRole("combobox", { name: "Raid-Ankündigungen" }), "ch1");
        await user.click(screen.getByRole("button", { name: "Speichern" }));
        expect(await screen.findByText(/Bitte erst oben einen Server wählen/)).toBeInTheDocument();
    });

    it("shows the server's own picture switches (on unless saved off) and sends them on save (#961)", async () => {
        const user = userEvent.setup();
        vi.mocked(api.getSettings).mockResolvedValue(settings({ config: config({
            discordVisuals: { setupImage: false }, discordVisualsOwn: true, discordVisualsDefault: {},
        }) }));
        renderPage(<SettingsPage />, { route: "/settings?section=auftritt" });

        const card = await visualsCard();
        expect(card.getByRole("switch", { name: "Eigener Wert für Pulse: Darstellung" })).toBeChecked();
        const strip = card.getByRole("switch", { name: "Raid-Übersicht mit Wochenleiste" });
        expect(strip).toBeChecked();
        expect(card.getByRole("switch", { name: "Setup als Grafik" })).not.toBeChecked();
        expect(card.getByRole("switch", { name: "Titelbild des Discord-Events" })).toBeChecked();

        await user.click(strip);
        expect(screen.getByText("1 ungespeicherte Änderung")).toBeInTheDocument();
        expect(screen.getByText("Bilder in Bot-Nachrichten · Raid-Übersicht mit Wochenleiste aus")).toBeInTheDocument();

        await user.click(screen.getByRole("button", { name: "Speichern" }));
        await waitFor(() => expect(api.updateSettings).toHaveBeenCalledTimes(1));
        expect(vi.mocked(api.updateSettings).mock.calls[0][0]).toMatchObject({
            serverSettingsGuildId: "g1",
            discordVisuals: { overviewWeekStrip: false, setupImage: false, eventCover: true },
        });
        // #924: the per-server fields only go out when changed, so another server's values stay untouched
        // (serverSettingsGuildId always goes along with the categories, #926)
        const body = vi.mocked(api.updateSettings).mock.calls[0][0];
        for (const field of ["raidDefaults", "botLanguage", "officerRoleId", "applicationChannelId"]) {
            expect({ field, sent: field in body }).toEqual({ field, sent: false });
        }
    });

    it("shows a server without own picture switches on the default and sends nothing for it (#961)", async () => {
        const user = userEvent.setup();
        vi.mocked(api.getSettings).mockResolvedValue(settings({ config: config({
            discordVisuals: { setupImage: false }, discordVisualsOwn: false, discordVisualsDefault: { setupImage: false },
        }) }));
        renderPage(<SettingsPage />, { route: "/settings?section=auftritt" });

        const card = await visualsCard();
        expect(card.getByRole("switch", { name: "Eigener Wert für Pulse: Darstellung" })).not.toBeChecked();
        expect(card.queryByRole("switch", { name: "Setup als Grafik" })).not.toBeInTheDocument();
        expect(card.getByText(/Mit dem Standard synchronisiert/))
            .toHaveTextContent("Raid-Übersicht mit Wochenleiste, Titelbild des Discord-Events");

        // a change elsewhere does not send the pictures along
        await user.click(entry("Kanäle"));
        await user.selectOptions(await screen.findByRole("combobox", { name: "Raid-Ankündigungen" }), "ch1");
        await user.click(screen.getByRole("button", { name: "Speichern" }));
        await waitFor(() => expect(api.updateSettings).toHaveBeenCalledTimes(1));
        expect("discordVisuals" in vi.mocked(api.updateSettings).mock.calls[0][0]).toBe(false);
    });

    it("gives the active server own picture switches, starting from the default (#961)", async () => {
        const user = userEvent.setup();
        vi.mocked(api.getSettings).mockResolvedValue(settings({ config: config({
            discordVisuals: { eventCover: false }, discordVisualsOwn: false, discordVisualsDefault: { eventCover: false },
        }) }));
        renderPage(<SettingsPage />, { route: "/settings?section=auftritt" });

        const card = await visualsCard();
        await user.click(card.getByRole("switch", { name: "Eigener Wert für Pulse: Darstellung" }));
        expect(card.getByRole("switch", { name: "Titelbild des Discord-Events" })).not.toBeChecked();
        await user.click(card.getByRole("switch", { name: "Setup als Grafik" }));

        await user.click(screen.getByRole("button", { name: "Speichern" }));
        await waitFor(() => expect(api.updateSettings).toHaveBeenCalledTimes(1));
        expect(vi.mocked(api.updateSettings).mock.calls[0][0]).toMatchObject({
            serverSettingsGuildId: "g1",
            discordVisuals: { overviewWeekStrip: true, setupImage: false, eventCover: false },
        });
    });

    it("drops the server's own picture switches with the own-value switch (sends null, #961)", async () => {
        const user = userEvent.setup();
        vi.mocked(api.getSettings).mockResolvedValue(settings({ config: config({
            discordVisuals: { setupImage: false }, discordVisualsOwn: true, discordVisualsDefault: {},
        }) }));
        renderPage(<SettingsPage />, { route: "/settings?section=auftritt" });

        await user.click((await visualsCard()).getByRole("switch", { name: "Eigener Wert für Pulse: Darstellung" }));
        await user.click(screen.getByRole("button", { name: "Speichern" }));
        await waitFor(() => expect(api.updateSettings).toHaveBeenCalledTimes(1));
        expect(vi.mocked(api.updateSettings).mock.calls[0][0]).toMatchObject({ discordVisuals: null, serverSettingsGuildId: "g1" });
    });

    it("shows the picture default read-only without a server (#1169)", async () => {
        vi.mocked(api.getSettings).mockResolvedValue(settings({ activeGuildId: "", config: config({ discordVisuals: {}, discordVisualsDefault: { eventCover: false } }) }));
        renderPage(<SettingsPage />, { route: "/settings?section=auftritt" });

        const card = await visualsCard();
        expect(card.getByText(/Mit dem Standard synchronisiert/)).toHaveTextContent("Raid-Übersicht mit Wochenleiste, Setup als Grafik");
        expect(card.queryByRole("switch")).not.toBeInTheDocument();
    });

    it("names the picture switches in English", async () => {
        await switchLang("en");
        try {
            vi.mocked(api.getSettings).mockResolvedValue(settings({ config: config({ discordVisuals: {}, discordVisualsOwn: true }) }));
            renderPage(<SettingsPage />, { route: "/settings?section=auftritt" });
            expect((await visualsCard()).getByRole("switch", { name: "Setup as a graphic" })).toBeChecked();
            expect((await visualsCard()).getByRole("heading", { name: "Appearance" })).toBeInTheDocument();
            expect(screen.getByRole("switch", { name: "Own value for Pulse: Appearance" })).toBeChecked();
        } finally {
            await switchLang("de");
        }
    });

    it("edits the defaults of all servers under Bot & Verbund › Spielversionen and lists the deviating servers (#1169)", async () => {
        const user = userEvent.setup();
        vi.mocked(api.getSettings).mockResolvedValue(settings({
            config: config({ botLanguageDefault: "de", discordVisualsDefault: {} }),
            serverDeviations: [{ guildId: "g2", name: "Pulse PuGs", botLanguage: "en", realm: [], links: [] }],
        }));
        renderPage(<SettingsPage scope="all" />, { route: "/settings/all?section=spielversionen" });

        const box = within((await screen.findByRole("heading", { name: "Standardwerte" })).closest("section") as HTMLElement);
        expect(box.getByRole("rowheader", { name: "Bot-Sprache" })).toBeInTheDocument();
        expect(box.getByText("Pulse PuGs: English")).toBeInTheDocument();
        expect(screen.getByText("Ein Server mit eigenem Wert ändert sich nicht, wenn hier der Standard wechselt.")).toBeInTheDocument();

        await user.click(within(box.getByRole("radiogroup", { name: "Bot-Sprache" })).getByRole("radio", { name: "English" }));
        await user.click(box.getByRole("switch", { name: "Setup als Grafik" }));
        expect(screen.getByText("2 ungespeicherte Änderungen")).toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: "Speichern" }));
        await waitFor(() => expect(api.updateSettings).toHaveBeenCalledTimes(1));
        const body = vi.mocked(api.updateSettings).mock.calls[0][0];
        expect(body).toMatchObject({
            botLanguageDefault: "en",
            discordVisualsDefault: { overviewWeekStrip: true, setupImage: false, eventCover: true },
        });
        for (const field of ["botLanguage", "discordVisuals", "serverSettingsGuildId"]) {
            expect({ field, sent: field in body }).toEqual({ field, sent: false });
        }
    });

    it("edits the full admin roles under Alle Server and sends only that field (#925)", async () => {
        const user = userEvent.setup();
        vi.mocked(api.getSettings).mockResolvedValue(settings({
            adminRoles: [{ id: "r1", name: "Offizier", guildId: "g1", guildName: "Pulse" }, { id: "r9", name: "Leitung", guildId: "g2", guildName: "PuGs" }],
        }));
        renderPage(<SettingsPage scope="all" />, { route: "/settings/all?section=vollAdmins" });

        const table = await screen.findByRole("table");
        expect(within(table).getByText("@Offizier")).toBeInTheDocument();
        expect(within(table).getByText("Pulse")).toBeInTheDocument();
        await user.click(within(table).getByRole("button", { name: "@Offizier entfernen" }));
        expect(screen.getByText("Noch keine Admin-Rolle eingetragen.")).toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: "Speichern" }));

        await waitFor(() => expect(api.updateSettings).toHaveBeenCalledTimes(1));
        const body = vi.mocked(api.updateSettings).mock.calls[0][0];
        expect(body.adminRoleIds).toEqual([]);
        for (const field of ["rolePermissions", "baseAccess", "userPermissions", "orgaRoleIds"]) {
            expect({ field, sent: field in body }).toEqual({ field, sent: false });
        }
    });

    it("hides the full admin section from a limited settings user", async () => {
        vi.mocked(api.getSettings).mockResolvedValue(limited());
        renderPage(<SettingsPage />, { route: "/settings?section=raids" });
        await screen.findByRole("combobox", { name: "Raid-Ankündigungen" });
        expect(within(nav()).queryByRole("button", { name: /^Voll-Admins/ })).not.toBeInTheDocument();
    });

    it("leaves the access fields out for a limited settings user, whom the server would refuse", async () => {
        const user = userEvent.setup();
        vi.mocked(api.getSettings).mockResolvedValue(limited());
        renderPage(<SettingsPage />, { route: "/settings?section=raids" });

        await user.selectOptions(await screen.findByRole("combobox", { name: "Raid-Ankündigungen" }), "ch1");
        await user.click(screen.getByRole("button", { name: "Speichern" }));

        await waitFor(() => expect(api.updateSettings).toHaveBeenCalledTimes(1));
        const body = vi.mocked(api.updateSettings).mock.calls[0][0];
        // #957: neither what every server shares - the API wants a full admin for those
        for (const field of ["adminRoleIds", "rolePermissions", "baseAccess", "userPermissions", "blizzard", "mainVersion", "hideOtherVersions", "versionSettings"]) {
            expect({ field, sent: field in body }).toEqual({ field, sent: false });
        }
        expect(body.raidDefaults).toEqual({ channelId: "ch1" });
        // the server's own values still go along
        expect(body).toHaveProperty("categoryVersion");
        // #952: the top items save themselves, per item and version
        expect("topItems" in body).toBe(false);
    });

    it("sends what every server shares only from Bot & Verbund (#957, #1169)", async () => {
        const user = userEvent.setup();
        const gameVersions = [{ id: "tbc", label: "TBC Anniversary", short: "TBC" }, { id: "forever", label: "WoW Forever", short: "Forever" }];
        vi.mocked(api.getSettings).mockResolvedValue(settings({ gameVersions }));
        renderPage(<SettingsPage scope="all" />, { route: "/settings/all?section=spielversion" });
        await user.click(within(await screen.findByRole("radiogroup", { name: "Hauptversion" })).getByRole("radio", { name: "Forever" }));
        // the head names the page it is on, not Server-Einstellungen
        expect(screen.getAllByText(/^Bot & Verbund › /).length).toBeGreaterThan(0);
        expect(screen.queryByText(/^Server-Einstellungen › /)).toBeNull();
        await user.click(screen.getByRole("button", { name: "Speichern" }));
        await waitFor(() => expect(api.updateSettings).toHaveBeenCalledTimes(1));
        const body = vi.mocked(api.updateSettings).mock.calls[0][0];
        for (const field of ["mainVersion", "hideOtherVersions", "versionSettings"]) {
            expect({ field, sent: field in body }).toEqual({ field, sent: true });
        }
        // the retired dungeon record post is never sent again
        expect("dungeonRecords" in body).toBe(false);
    });

    it("sends the whole sheet map, so clearing a url removes the assignment", async () => {
        const user = userEvent.setup();
        renderPage(<SettingsPage />, { route: "/settings?section=kategorien" });

        await user.click(await screen.findByRole("button", { name: "Sheet-URL leeren" }));
        await user.click(screen.getByRole("button", { name: "Speichern" }));

        await waitFor(() => expect(api.updateSettings).toHaveBeenCalledTimes(1));
        expect(vi.mocked(api.updateSettings).mock.calls[0][0].categorySheets).toEqual({
            cat1: { url: "", name: "Montag-Sheet" },
            cat2: { url: "https://docs.google.com/b", name: "Mittwoch" },
        });
    });

    it("shows what deactivating a category pauses before the save goes out (#744)", async () => {
        const user = userEvent.setup();
        vi.mocked(api.getSettings).mockResolvedValue(settings({ config: config({ categoryIds: ["cat1", "cat2"] }) }));
        vi.mocked(api.getCategoryDeactivate).mockResolvedValue({
            categories: [{ categoryId: "cat1", series: [{ enabled: true, weekdays: [1], time: "19:30" }], reminders: false, upcoming: 0 }], emptyBlocked: false,
        });
        vi.mocked(api.updateSettings).mockImplementation(async (partial) => ({
            config: { ...config(), ...partial } as AdminConfig,
            deactivatedCategories: [{ categoryId: "cat1", series: [{ enabled: true, weekdays: [1], time: "19:30" }], reminders: false, upcoming: 0 }],
        }));
        renderPage(<SettingsPage />, { route: "/settings?section=kategorien" });

        await user.click(await screen.findByRole("button", { name: "Montag umschalten" }));
        await user.click(screen.getByRole("button", { name: "Speichern" }));
        expect(await screen.findByText("Serie (Mo 19:30) pausiert – legt keine Events an")).toBeInTheDocument();
        // the preview names the server the page loaded (#926)
        expect(api.getCategoryDeactivate).toHaveBeenCalledWith(["cat2"], "g1");
        expect(api.updateSettings).not.toHaveBeenCalled();

        await user.click(screen.getByRole("button", { name: "Deaktivieren und speichern" }));
        await waitFor(() => expect(api.updateSettings).toHaveBeenCalledTimes(1));
        expect(vi.mocked(api.updateSettings).mock.calls[0][0].categoryIds).toEqual(["cat2"]);
        expect(await screen.findByText("Montag: deaktiviert – Serie und Erinnerungen pausieren")).toBeInTheDocument();
    });

    it("saves a newly switched-on category without a dialog", async () => {
        const user = userEvent.setup();
        vi.mocked(api.getSettings).mockResolvedValue(settings({ config: config({ categoryIds: [] }) }));
        renderPage(<SettingsPage />, { route: "/settings?section=kategorien" });
        await user.click(await screen.findByRole("button", { name: "Montag umschalten" }));
        await user.click(screen.getByRole("button", { name: "Speichern" }));
        await waitFor(() => expect(api.updateSettings).toHaveBeenCalledTimes(1));
        expect(api.getCategoryDeactivate).not.toHaveBeenCalled();
    });

    it("closes a category deleted in Discord, only without unsaved changes (#744)", async () => {
        const user = userEvent.setup();
        const gone: api.MissingCategory = {
            categoryId: "gone", name: "TBC Montag", active: true, series: [], reminders: true, settings: ["categoryReminders"],
            councilProfile: false, kaders: [], rosters: [], upcoming: 0,
        };
        vi.mocked(api.getSettings).mockResolvedValue(settings({ missingCategories: [gone], config: config({ categoryIds: ["cat1", "gone"] }) }));
        vi.mocked(api.closeCategory).mockResolvedValue({
            ok: true, name: "TBC Montag", removed: { series: false, reminders: true, settings: [], active: true, councilProfile: false, kaders: 0 },
            rosters: [], config: config({ categoryIds: ["cat1"] }), missingCategories: [],
        });
        renderPage(<SettingsPage />, { route: "/settings?section=kategorien" });

        const close = await screen.findByRole("button", { name: "TBC Montag abschließen …" });
        // an unsaved change first has to be saved or thrown away
        await user.click(screen.getByRole("button", { name: "Sheet-URL leeren" }));
        expect(close).toBeDisabled();
        await user.click(screen.getByRole("button", { name: "Verwerfen" }));
        expect(close).toBeEnabled();

        await user.click(close);
        expect(screen.getByText("Die Erinnerungen werden entfernt.")).toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: "Abschließen" }));
        expect(api.closeCategory).toHaveBeenCalledWith("gone");
        expect(await screen.findByText("TBC Montag abgeschlossen")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "TBC Montag abschließen …" })).not.toBeInTheDocument();
        expect(api.updateSettings).not.toHaveBeenCalled();
    });

    it("sends the picked planning and names it in the save bar", async () => {
        const user = userEvent.setup();
        renderPage(<SettingsPage />, { route: "/settings?section=kategorien" });

        await user.click(await screen.findByRole("button", { name: "Mittwoch mit Raidplan" }));
        // cat2 had a fixed sheet, so it planned with the sheet until now
        expect(screen.getByText(/Mittwoch · Planung → Raidplan/)).toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: "Speichern" }));

        await waitFor(() => expect(api.updateSettings).toHaveBeenCalledTimes(1));
        expect(vi.mocked(api.updateSettings).mock.calls[0][0].categoryPlanning).toEqual({ cat2: "raidplan" });
    });

    it("hands the posted absence/attendance panels to the categories and keeps a new one out of the draft", async () => {
        const user = userEvent.setup();
        renderPage(<SettingsPage />, { route: "/settings?section=kategorien" });
        // the active server's channels, never the note list spanning every server
        expect(await screen.findByTestId("panels")).toHaveTextContent("cat1|ch1");
        expect(api.getAvailabilityPanels).toHaveBeenCalledTimes(1);

        await user.click(screen.getByRole("button", { name: "Panel posten" }));
        expect(screen.getByTestId("panels")).toHaveTextContent("cat1,cat2|ch1");
        // posted at once: nothing waits in the save bar
        expect(screen.queryByRole("button", { name: "Speichern" })).not.toBeInTheDocument();
    });
});

describe("two pages: Server-Einstellungen and Bot & Verbund (#957, #1169)", () => {
    function Where() {
        const loc = useLocation();
        const how = useNavigationType();
        return <><output data-testid="where">{loc.pathname + loc.search}</output><output data-testid="history">{how}</output></>;
    }

    /** Both routes like App.tsx, so a redirect lands on the other page. */
    function renderBoth(route: string) {
        return render(
            <JobsProvider>
                <ConfirmProvider>
                    <MemoryRouter initialEntries={[route]}>
                        <Where />
                        <Routes>
                            <Route element={<Outlet context={{ user: adminUser() }} />}>
                                <Route path="settings" element={<SettingsPage />} />
                                <Route path="settings/all" element={<SettingsPage scope="all" />} />
                            </Route>
                        </Routes>
                    </MemoryRouter>
                </ConfirmProvider>
            </JobsProvider>,
        );
    }

    it("names the active server in the head of Server-Einstellungen", async () => {
        renderPage(<SettingsPage />, { route: "/settings" });
        expect(await screen.findByText("Gilt für Pulse")).toBeInTheDocument();
        expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Server-Einstellungen");
    });

    it("says when no server is chosen", async () => {
        vi.mocked(api.getSettings).mockResolvedValue(settings({ bot: { online: true, readySince: 0, guildName: "" }, activeGuildId: "" }));
        renderPage(<SettingsPage />, { route: "/settings" });
        expect(await screen.findByText("Kein Server gewählt")).toBeInTheDocument();
    });

    it("heads the shared page with the number of servers instead of a server", async () => {
        vi.mocked(api.getSettings).mockResolvedValue(settings({ servers: { events: [{ id: "g1" }, { id: "g2" }] as never } }));
        renderPage(<SettingsPage scope="all" />, { route: "/settings/all" });
        await screen.findByRole("navigation", { name: "Einstellungs-Bereiche" });
        expect(document.querySelector(".settings-head .kicker")).toHaveTextContent("Gilt für alle 2 Server");
        expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Bot & Verbund");
        expect(screen.queryByText("Gilt für Pulse")).not.toBeInTheDocument();
    });

    it.each([
        // the old id goes to the other page, which then writes its new id into the address (#1169)
        ["/settings?section=discordserver", "/settings/all?section=verbund", "Panel Discord-Server"],
        // an old id of a connection card lands in Zugangsdaten on the shared page
        ["/settings?section=battlenet", "/settings/all?section=zugangsdaten", "Battle.net / Armory"],
        // and a server section opened on the shared page goes back to the server page
        ["/settings/all?section=kategorien", "/settings?section=kategorien", "Panel Kategorien"],
        // an old id of this page: the address carries the new one, other params stay
        ["/settings?section=raids&perm=bot", "/settings?section=kanaele&perm=bot", "Kanäle"],
        ["/settings?section=versionlinks", "/settings?section=version", "Spielversion"],
    ])("sends the old link %s to %s", async (from, to, shown) => {
        renderBoth(from);
        expect((await screen.findAllByText(shown)).length).toBeGreaterThan(0);
        await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent(to));
    });

    it("replaces the old id in the history instead of adding an entry", async () => {
        renderBoth("/settings?section=raids");
        await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/settings?section=kanaele"));
        expect(screen.getByTestId("history")).toHaveTextContent("REPLACE");
    });

    it.each([
        "/settings/all?section=discordserver&tab=reminders",
        "/settings/all?section=verbund&tab=reminders",
        // the old server-page link first goes to the shared page, then here
        "/settings?section=discordserver&tab=reminders",
    ])("sends the old reminders tab %s to Kategorien", async (from) => {
        renderBoth(from);
        expect(await screen.findByText("Panel Kategorien")).toBeInTheDocument();
        expect(screen.getByTestId("where")).toHaveTextContent("/settings?section=kategorien");
    });

    it("shows the reminder rules of this server's categories under Kategorien", async () => {
        vi.mocked(api.getSettings).mockResolvedValue(settings({
            missingCategories: [{ categoryId: "gone", name: "Alt" }] as never,
            otherServerCategoryIds: ["cat2"],
        }));
        renderPage(<SettingsPage />, { route: "/settings?section=kategorien" });
        expect(await screen.findByText("Panel Erinnerungen cat1,gone")).toBeInTheDocument();
    });
});

describe("in English", () => {
    afterEach(() => switchLang("de"));

    it("names the page, the sections, the connection cards and the save bar in English", async () => {
        await switchLang("en");
        const user = userEvent.setup();
        const shared = renderPage(<SettingsPage scope="all" />, { route: "/settings/all?section=zugangsdaten" });
        const allNav = await screen.findByRole("navigation", { name: "Settings sections" });
        expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Bot & network");
        expect(within(allNav).getByText("Network")).toBeInTheDocument();
        expect(within(allNav).getByRole("link", { name: "← Server settings" })).toBeInTheDocument();
        expect(await screen.findByText("AI wording")).toBeInTheDocument();
        expect(screen.getAllByText("Full admins only").length).toBeGreaterThan(0);
        shared.unmount();

        renderPage(<SettingsPage />, { route: "/settings?section=raids" });
        const nav = await screen.findByRole("navigation", { name: "Settings sections" });
        expect(within(nav).getByRole("button", { name: /^Access/ })).toBeInTheDocument();
        expect(screen.getByText("Applies to Pulse")).toBeInTheDocument();
        expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Server settings");

        await user.click(within(nav).getByRole("button", { name: /^Channels/ }));
        await user.selectOptions(await screen.findByRole("combobox", { name: "Raid announcements" }), "ch1");
        expect(screen.getByText("1 unsaved change")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Discard" })).toBeInTheDocument();
    });
});

describe("Spielversion (#541)", () => {
    afterEach(() => switchLang("de"));

    const gameVersions = [
        { id: "tbc", label: "TBC Anniversary", short: "TBC" },
        { id: "classic", label: "Classic Era", short: "Classic" },
        { id: "forever", label: "WoW Forever", short: "Forever" },
    ];

    const preview = (over: Partial<api.CategorySwitchPreview> = {}): api.CategorySwitchPreview => ({
        categoryId: "cat1", name: "Montag",
        from: { id: "tbc", label: "TBC Anniversary", short: "TBC" }, to: { id: "forever", label: "WoW Forever", short: "Forever" },
        switching: true, eras: [{ versionId: "tbc", from: 0, name: "" }],
        upcoming: [{ id: "eh-1", title: "Karazhan", startTime: 1_800_000_000, versionId: "tbc", source: "eventhelper" }],
        series: { count: 1, misfits: 1, enabled: true, usesDefault: false, template: { id: "t-tbc", name: "SSC + TK", versionId: "tbc" }, fits: false },
        defaultTemplate: { id: "t-tbc", name: "SSC + TK", versionId: "tbc", fits: false },
        templates: [{ id: "t-fe", name: "Onyxia 40" }],
        ...over,
    });

    it("switches the main version without moving a category, which keeps its fixed version (#738)", async () => {
        const user = userEvent.setup();
        // stored before the migration: the active category has no entry, it plays the saved main version
        vi.mocked(api.getSettings).mockResolvedValue(settings({ gameVersions }));
        const first = renderPage(<SettingsPage />, { route: "/settings?section=kategorien" });
        // only the active category gets a row, with its own version and no "Hauptversion" choice
        const montag = await screen.findByRole("combobox", { name: "Spielversion von Montag" });
        expect(montag).toHaveValue("tbc");
        expect(within(montag).queryByRole("option", { name: /Hauptversion/ })).not.toBeInTheDocument();
        expect(screen.queryByRole("combobox", { name: "Spielversion von Mittwoch" })).not.toBeInTheDocument();
        first.unmount();

        // the main version is shared: Alle Server, and that save leaves the categories alone
        renderPage(<SettingsPage scope="all" />, { route: "/settings/all?section=spielversion" });
        const main = await screen.findByRole("radiogroup", { name: "Hauptversion" });
        expect(within(main).getByRole("radio", { name: "TBC" })).toHaveAttribute("aria-checked", "true");
        expect(screen.queryByRole("combobox", { name: "Spielversion von Montag" })).not.toBeInTheDocument();
        expect(screen.getByRole("link", { name: "Kategorien" })).toHaveAttribute("href", "/settings?section=kategorien");
        await user.click(within(main).getByRole("radio", { name: "Forever" }));
        expect(screen.getByText("1 ungespeicherte Änderung")).toBeInTheDocument();

        await user.click(screen.getByRole("button", { name: "Speichern" }));
        await waitFor(() => expect(api.updateSettings).toHaveBeenCalledTimes(1));
        const body = vi.mocked(api.updateSettings).mock.calls[0][0];
        expect(body).toMatchObject({ mainVersion: "forever" });
        expect("categoryVersion" in body).toBe(false);
        expect(api.getCategorySwitch).not.toHaveBeenCalled();
    });

    it("shows every version with its launcher icon beside its label (#951)", async () => {
        const icons: Record<string, string> = { tbc: "/versions/classic.png", classic: "/versions/classic.png", forever: "/versions/forever.png" };
        const withIcons = gameVersions.map((v) => ({ ...v, icon: icons[v.id] }));
        vi.mocked(api.getSettings).mockResolvedValue(settings({ gameVersions: withIcons }));
        const first = renderPage(<SettingsPage />, { route: "/settings?section=kategorien" });
        const montag = await screen.findByRole("combobox", { name: "Spielversion von Montag" });
        // the category's version: its launcher icon as a plain image in front of the select
        const img = montag.parentElement!.querySelector("img.ver-img");
        expect(img).toHaveAttribute("src", "/versions/classic.png");
        expect(img).toHaveAttribute("alt", "TBC Anniversary");
        first.unmount();

        renderPage(<SettingsPage scope="all" />, { route: "/settings/all?section=spielversion" });
        const main = await screen.findByRole("radiogroup", { name: "Hauptversion" });
        // Classic and TBC share the icon - the label beside it tells them apart
        for (const [name, src] of [["TBC", icons.tbc], ["Classic", icons.classic], ["Forever", icons.forever]]) {
            const radio = within(main).getByRole("radio", { name });
            expect(radio.querySelector("img.ver-img")).toHaveAttribute("src", src);
            expect(radio).toHaveTextContent(name);
        }
        // never above 48 px, whatever a caller asks for
        for (const i of main.querySelectorAll("img.ver-img")) expect(Number(i.getAttribute("width"))).toBeLessThanOrEqual(48);
    });

    it("asks before switching a category: the dialog lists what happens and the fixes go with the save (#738)", async () => {
        const user = userEvent.setup();
        vi.mocked(api.getSettings).mockResolvedValue(settings({ gameVersions, config: config({ categoryVersion: { cat1: "tbc" }, categoryRaidTemplate: { cat1: "t-tbc" } }) }));
        vi.mocked(api.getCategorySwitch).mockResolvedValue(preview());
        vi.mocked(api.updateSettings).mockImplementation(async (partial) => ({
            config: { ...config(), ...partial } as AdminConfig,
            switchedCategories: [{ categoryId: "cat1", fromVersion: "tbc", toVersion: "forever", at: 1, name: "Montag", series: "template" }],
        }));
        renderPage(<SettingsPage />, { route: "/settings?section=kategorien" });

        const montag = await screen.findByRole("combobox", { name: "Spielversion von Montag" });
        await user.selectOptions(montag, "forever");
        expect(api.getCategorySwitch).toHaveBeenCalledWith("cat1", "forever");
        expect(await screen.findByText("Montag: TBC Anniversary → WoW Forever")).toBeInTheDocument();
        expect(screen.getByText(/Bisherige Raids, Roster und Quote bleiben als TBC lesbar/)).toBeInTheDocument();
        expect(screen.getByText(/neue Raids als Forever angelegt/)).toBeInTheDocument();
        expect(screen.getByText("1 kommender Raid behält seine Version. Die Orga kann ihn absagen.")).toBeInTheDocument();
        expect(screen.getByRole("link", { name: "Karazhan" })).toHaveAttribute("href", "/raids/detail?event=eh-1");
        // nothing changes before the confirmation
        expect(montag).toHaveValue("tbc");

        await user.selectOptions(screen.getByRole("combobox", { name: "Serie" }), "t-fe");
        await user.selectOptions(screen.getByRole("combobox", { name: "Standard-Vorlage" }), "t-fe");
        await user.click(screen.getByRole("button", { name: "Auf Forever umstellen" }));
        expect(montag).toHaveValue("forever");

        await user.click(screen.getByRole("button", { name: "Speichern" }));
        await waitFor(() => expect(api.updateSettings).toHaveBeenCalledTimes(1));
        expect(vi.mocked(api.updateSettings).mock.calls[0][0]).toMatchObject({
            categoryVersion: { cat1: "forever" },
            categorySwitchFixes: { cat1: { series: "t-fe" } },
            categoryRaidTemplate: { cat1: "t-fe" },
        });
        expect(await screen.findByText("Montag: neuer Abschnitt mit Forever")).toBeInTheDocument();
    });

    it("pauses the series by default, and cancelling or going back leaves nothing behind (#738)", async () => {
        const user = userEvent.setup();
        vi.mocked(api.getSettings).mockResolvedValue(settings({ gameVersions, config: config({ categoryVersion: { cat1: "tbc" }, categoryRaidTemplate: { cat1: "t-tbc" } }) }));
        vi.mocked(api.getCategorySwitch).mockResolvedValue(preview({ upcoming: [] }));
        renderPage(<SettingsPage />, { route: "/settings?section=kategorien" });

        const montag = await screen.findByRole("combobox", { name: "Spielversion von Montag" });
        await user.selectOptions(montag, "forever");
        expect(await screen.findByText("Keine kommenden Raids in einer anderen Version.")).toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: "Abbrechen" }));
        expect(montag).toHaveValue("tbc");
        expect(screen.queryByText(/ungespeicherte/)).not.toBeInTheDocument();

        await user.selectOptions(montag, "forever");
        await user.click(await screen.findByRole("button", { name: "Auf Forever umstellen" }));
        expect(montag).toHaveValue("forever");
        // back to the saved version: no dialog, the choices are gone
        await user.selectOptions(montag, "tbc");
        expect(api.getCategorySwitch).toHaveBeenCalledTimes(2);
        expect(screen.queryByText(/ungespeicherte/)).not.toBeInTheDocument();

        await user.selectOptions(montag, "forever");
        await user.click(await screen.findByRole("button", { name: "Auf Forever umstellen" }));
        await user.click(screen.getByRole("button", { name: "Speichern" }));
        await waitFor(() => expect(api.updateSettings).toHaveBeenCalledTimes(1));
        expect(vi.mocked(api.updateSettings).mock.calls[0][0]).toMatchObject({
            categoryVersion: { cat1: "forever" }, categorySwitchFixes: { cat1: { series: "pause" } }, categoryRaidTemplate: {},
        });
    });

    it("leads an old link to the version section to the Kategorien list, which has no menu entry for it any more", async () => {
        vi.mocked(api.getSettings).mockResolvedValue(settings({ gameVersions }));
        renderPage(<SettingsPage />, { route: "/settings?section=kategorieversion" });
        expect(await screen.findByRole("combobox", { name: "Spielversion von Montag" })).toBeInTheDocument();
        expect(entry("Kategorien")).toHaveAttribute("aria-current", "true");
        expect(within(nav()).queryByRole("button", { name: /^Spielversion je Kategorie/ })).not.toBeInTheDocument();
    });

    it("names the section in English", async () => {
        await switchLang("en");
        vi.mocked(api.getSettings).mockResolvedValue(settings({ gameVersions }));
        const first = renderPage(<SettingsPage scope="all" />, { route: "/settings/all?section=spielversion" });
        expect(await screen.findByRole("radiogroup", { name: "Main version" })).toBeInTheDocument();
        first.unmount();
        renderPage(<SettingsPage />, { route: "/settings?section=kategorien" });
        expect(await screen.findByRole("combobox", { name: /Montag/ })).toBeInTheDocument();
        expect(screen.getByRole("option", { name: "Forever" })).toBeInTheDocument();
        const rail = screen.getByRole("navigation", { name: "Settings sections" });
        expect(within(rail).getByRole("button", { name: /^Categories/ })).toHaveAttribute("aria-current", "true");
    });

    // #957 review: the category versions are the server's - a settings writer who is no
    // full admin switches them on System › Einstellungen, the main version stays shared
    it("lets a settings writer who is no full admin switch a category's version on the server page", async () => {
        const user = userEvent.setup();
        vi.mocked(api.getSettings).mockResolvedValue({ ...limited(), gameVersions } as Awaited<ReturnType<typeof api.getSettings>>);
        vi.mocked(api.getCategorySwitch).mockResolvedValue(preview({ upcoming: [] }));
        renderPage(<SettingsPage />, { route: "/settings?section=kategorien", user: adminUser({ isAdmin: false, access: { settings: { read: true, write: true } } }) });

        const montag = await screen.findByRole("combobox", { name: "Spielversion von Montag" });
        expect(screen.queryByRole("radiogroup", { name: "Hauptversion" })).not.toBeInTheDocument();
        await user.selectOptions(montag, "forever");
        await user.click(await screen.findByRole("button", { name: "Auf Forever umstellen" }));
        await user.click(screen.getByRole("button", { name: "Speichern" }));
        await waitFor(() => expect(api.updateSettings).toHaveBeenCalledTimes(1));
        const body = vi.mocked(api.updateSettings).mock.calls[0][0];
        expect(body).toMatchObject({ categoryVersion: { cat1: "forever" }, serverSettingsGuildId: expect.any(String) });
        for (const field of ["mainVersion", "hideOtherVersions", "versionSettings", "adminRoleIds"]) {
            expect({ field, sent: field in body }).toEqual({ field, sent: false });
        }
    });

    it("sends only the shared keys from Alle Server: no server keys, no server id (#957 review)", async () => {
        const user = userEvent.setup();
        vi.mocked(api.getSettings).mockResolvedValue(settings({ gameVersions }));
        renderPage(<SettingsPage scope="all" />, { route: "/settings/all?section=spielversion" });
        await user.click(within(await screen.findByRole("radiogroup", { name: "Hauptversion" })).getByRole("radio", { name: "Forever" }));
        await user.click(screen.getByRole("button", { name: "Speichern" }));
        await waitFor(() => expect(api.updateSettings).toHaveBeenCalledTimes(1));
        const body = vi.mocked(api.updateSettings).mock.calls[0][0];
        expect(body.mainVersion).toBe("forever");
        for (const field of ["serverSettingsGuildId", "categoryIds", "categoryVersion", "categorySwitchFixes", "raidDefaults", "logChannels", "topItems", "rolePermissions", "botLanguage"]) {
            expect({ field, sent: field in body }).toEqual({ field, sent: false });
        }
    });
});
