// Einstellungen → Discord-Server (#891): the links table with create/remove,
// the hint for a source without a raid category, and the guild bank channel.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../../../../api";
import type { AdminConfig, DiscordServersData, ServerLink, ServerRow } from "../../../../api";
import { renderPage } from "../../../../test/render";
import DiscordServersSection from "../SettingsDiscordServers";
import PugOnboardingPart from "../PugOnboardingPart";
import { useLocation } from "react-router-dom";

vi.mock("../../../../api", async (orig) => ({
    ...(await orig<typeof import("../../../../api")>()),
    getDiscordServers: vi.fn(),
    getPugInvites: vi.fn(),
    postPugInvite: vi.fn(),
    getTalkOverview: vi.fn(),
    repostTalkOverview: vi.fn(),
    getRoleSync: vi.fn(),
    getPugOnboarding: vi.fn(),
    updateSettings: vi.fn(),
    getServerPlans: vi.fn(),
    saveServerPlan: vi.fn(),
}));

/** The plans view of the one listed server; the plan column and the dialog read it (#1169). */
function plansView(over: Partial<api.ServerPlanRow> = {}): api.ServerPlansView {
    return {
        plans: ["free", "plus"], maxNote: 200,
        servers: [{ guildId: "10001", plan: "free", until: "", note: "", name: "Pulse", expired: false, state: "known", ...over }],
    };
}

function row(id: string, name: string, raidCategories: number): ServerRow {
    return {
        role: "event", id, name, connected: true, memberCount: 12, iconUrl: "",
        permissions: null, missing: [], label: "", raidCategories, lang: "",
    } as ServerRow;
}

function serversData({ links = [], raidCategories = 2, guildBankChannelId = "", signupNoteChannelId = "", pug = false, trusted = false, listTarget = false }: {
    links?: ServerLink[]; raidCategories?: number; guildBankChannelId?: string; signupNoteChannelId?: string; pug?: boolean; trusted?: boolean;
    /** Lists the link target too: Vermerke are shared between two listed servers only (#1078). */
    listTarget?: boolean;
} = {}): DiscordServersData {
    return {
        discordServers: {
            servers: [{ guildId: "10001", label: "", ...(pug ? { pug: true } : {}), ...(trusted ? { trusted: true } : {}) }, ...(listTarget ? [{ guildId: "20002", label: "" }] : [])],
            links,
        },
        // #924: the two signup channels belong to each server
        channels: { "10001": { signupNoteChannelId, guildBankChannelId } },
        servers: [row("10001", "Pulse", raidCategories), ...(listTarget ? [row("20002", "Eventserver", 0)] : [])],
        guilds: [
            { id: "10001", name: "Pulse", lang: "de", channels: [{ id: "c1", name: "orga-gildenbank", category: "Orga" }] },
            { id: "20002", name: "Eventserver", lang: "en", channels: [{ id: "c2", name: "raids", category: "Events" }] },
            { id: "30003", name: "Nur die Liste", lang: "en", channels: [{ id: "c3", name: "raidliste", category: "Events" }] },
        ],
        versions: [{ id: "tbc", label: "TBC Anniversary", short: "TBC" }, { id: "forever", label: "WoW Forever", short: "Forever" }],
    };
}

const LINK: ServerLink = { from: "10001", to: "20002", channelId: "c2", lang: "en", versions: ["tbc"] };

// design B: every part sits on a tab; the tab comes from ?tab= like a deep link
const render = (tab = "") => renderPage(<DiscordServersSection onConfig={() => undefined} />, { route: tab ? `/?tab=${tab}` : "/" });

beforeEach(() => {
    vi.mocked(api.getTalkOverview).mockResolvedValue({ statuses: [] });
    // #896: the role sync part mounts with a single server as well
    vi.mocked(api.getRoleSync).mockResolvedValue({ roleSync: [], servers: [], overlaps: [], drift: [], driftTotal: 0, driftError: null, lastRun: null });
    vi.mocked(api.updateSettings).mockReset();
    vi.mocked(api.updateSettings).mockResolvedValue({ config: {} as AdminConfig });
    vi.mocked(api.getPugInvites).mockResolvedValue({ links: [], servers: [] });
    vi.mocked(api.postPugInvite).mockReset();
    vi.mocked(api.getPugOnboarding).mockReset();
    vi.mocked(api.getPugOnboarding).mockReturnValue(new Promise(() => undefined));
    vi.mocked(api.getServerPlans).mockResolvedValue(plansView());
    vi.mocked(api.saveServerPlan).mockReset();
});

describe("Discord-Server: Schalter PuG-Server (#906)", () => {
    const HINT = /Kein PuG-Server – Rollen & Onboarding gibt es nur auf Servern mit dem Schalter/;

    it("shows only the hint in Rollen & Onboarding while no server is a PuG server", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData());
        render("roles");
        expect(await screen.findByText(HINT)).toBeInTheDocument();
        expect(api.getPugOnboarding).not.toHaveBeenCalled();
        // nothing to apply without a PuG server
        expect(screen.queryByRole("button", { name: "In Discord übernehmen" })).toBeNull();
    });

    it("loads Rollen & Onboarding for a PuG server and names it in the server row", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData({ pug: true }));
        render("roles");
        await waitFor(() => expect(api.getPugOnboarding).toHaveBeenCalled());
        // the server row sits on the tab Server
        fireEvent.click(screen.getByRole("tab", { name: /^Server/ }));
        await waitFor(() => expect(document.querySelector(".srv-sub")).not.toBeNull());
        expect(document.querySelector(".srv-sub")?.textContent).toContain("PuG-Server");
        expect(screen.queryByText(HINT)).toBeNull();
    });

    it("shows the hint when the API says the server is no PuG server", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData({ pug: true }));
        vi.mocked(api.getPugOnboarding).mockResolvedValue({
            guildId: "10001", guildName: "Pulse", online: true, applied: null, notPugServer: true,
        } as unknown as api.PugOnboardingOverview);
        render("roles");
        expect(await screen.findByText(HINT)).toBeInTheDocument();
    });

    it("drops a slow answer that arrives after the answer for a server chosen later", async () => {
        const overview = (guildId: string, other: string) => ({
            guildId, guildName: other, online: true, applied: null, pugCategories: [], otherCategories: [{ id: `c${guildId}`, name: other }],
        } as unknown as api.PugOnboardingOverview);
        let first: (v: api.PugOnboardingOverview) => void = () => undefined;
        let second: (v: api.PugOnboardingOverview) => void = () => undefined;
        vi.mocked(api.getPugOnboarding)
            .mockReturnValueOnce(new Promise((r) => { first = r; }))
            .mockReturnValueOnce(new Promise((r) => { second = r; }));
        renderPage(<PugOnboardingPart servers={[
            { id: "10001", name: "Pulse", label: "" },
            { id: "20002", name: "Eventserver", label: "" },
        ]} />);
        // the default load (no guildId) is still open when the admin picks the second server
        fireEvent.change(await screen.findByRole("combobox", { name: "Server" }), { target: { value: "20002" } });
        await waitFor(() => expect(api.getPugOnboarding).toHaveBeenCalledTimes(2));
        await act(async () => { second(overview("20002", "Neue Kategorie")); });
        expect(await screen.findByText(/Neue Kategorie/)).toBeInTheDocument();
        // now the old answer for the default server comes in late: it must change nothing
        await act(async () => { first(overview("10001", "Alte Kategorie")); });
        expect(screen.getByText(/Neue Kategorie/)).toBeInTheDocument();
        expect(screen.queryByText(/Alte Kategorie/)).toBeNull();
        expect((screen.getByRole("combobox", { name: "Server" }) as HTMLSelectElement).value).toBe("20002");
        expect(api.getPugOnboarding).toHaveBeenCalledTimes(2);
    });

    it("switches a server to PuG-Server in its dialog and saves the switch", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData());
        render();
        fireEvent.click(await screen.findByRole("button", { name: "Server bearbeiten" }));
        const dialog = await screen.findByRole("dialog");
        const toggle = within(dialog).getByRole("switch", { name: "PuG-Server" });
        expect(toggle).not.toBeChecked();
        fireEvent.click(toggle);
        expect(toggle).toBeChecked();
        fireEvent.click(within(dialog).getByRole("button", { name: "Speichern" }));
        await waitFor(() => expect(api.updateSettings).toHaveBeenCalled());
        expect(vi.mocked(api.updateSettings).mock.calls[0][0]).toEqual({
            discordServers: { servers: [{ guildId: "10001", label: "", pug: true }] },
        });
    });

    // #1073: the mark travels under its own key and only when it really changes
    it("sends the mark of a trusted server under its own key when it is switched on", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData());
        render();
        fireEvent.click(await screen.findByRole("button", { name: "Server bearbeiten" }));
        const dialog = await screen.findByRole("dialog");
        fireEvent.click(within(dialog).getByRole("switch", { name: "Vertrauenswürdiger Server" }));
        fireEvent.click(within(dialog).getByRole("button", { name: "Speichern" }));
        await waitFor(() => expect(api.updateSettings).toHaveBeenCalled());
        expect(vi.mocked(api.updateSettings).mock.calls[0][0]).toEqual({
            discordServers: { servers: [{ guildId: "10001", label: "" }] },
            trustedServers: { 10001: true },
        });
    });

    it("takes the mark away again and names it in the server row", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData({ trusted: true }));
        render();
        const mark = await screen.findByText("Vertrauenswürdiger Server");
        // not in the line wide screens hide: jsdom would find it there, a full admin at a desk would not
        expect(mark.closest(".srv-sub")).toBeNull();
        fireEvent.click(await screen.findByRole("button", { name: "Server bearbeiten" }));
        const dialog = await screen.findByRole("dialog");
        const toggle = within(dialog).getByRole("switch", { name: "Vertrauenswürdiger Server" });
        expect(toggle).toBeChecked();
        fireEvent.click(toggle);
        fireEvent.click(within(dialog).getByRole("button", { name: "Speichern" }));
        await waitFor(() => expect(api.updateSettings).toHaveBeenCalled());
        expect(vi.mocked(api.updateSettings).mock.calls[0][0]).toEqual({
            discordServers: { servers: [{ guildId: "10001", label: "" }] },
            trustedServers: { 10001: false },
        });
    });

    it("sends no mark when it stays as it was", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData({ trusted: true }));
        render();
        fireEvent.click(await screen.findByRole("button", { name: "Server bearbeiten" }));
        const dialog = await screen.findByRole("dialog");
        fireEvent.click(within(dialog).getByRole("button", { name: "Speichern" }));
        await waitFor(() => expect(api.updateSettings).toHaveBeenCalled());
        expect(vi.mocked(api.updateSettings).mock.calls[0][0]).toEqual({
            discordServers: { servers: [{ guildId: "10001", label: "" }] },
        });
    });

    it("offers no mark for a server that is being added", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData());
        render();
        fireEvent.click(await screen.findByRole("button", { name: /Server hinzufügen/ }));
        const dialog = await screen.findByRole("dialog");
        expect(within(dialog).queryByRole("switch", { name: "Vertrauenswürdiger Server" })).toBeNull();
    });

    it("switches a PuG server off again and leaves the field out", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData({ pug: true }));
        render();
        fireEvent.click(await screen.findByRole("button", { name: "Server bearbeiten" }));
        const dialog = await screen.findByRole("dialog");
        const toggle = within(dialog).getByRole("switch", { name: "PuG-Server" });
        expect(toggle).toBeChecked();
        fireEvent.click(toggle);
        fireEvent.click(within(dialog).getByRole("button", { name: "Speichern" }));
        await waitFor(() => expect(api.updateSettings).toHaveBeenCalled());
        expect(vi.mocked(api.updateSettings).mock.calls[0][0]).toEqual({
            discordServers: { servers: [{ guildId: "10001", label: "" }] },
        });
    });
});

describe("Discord-Server: Verknüpfungen", () => {
    it("lists a link with source → target, channel, status and language/versions in words", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData({ links: [LINK] }));
        render("links");
        expect(await screen.findByText("Eventserver")).toBeInTheDocument();
        expect(screen.getByText("#raids")).toBeInTheDocument();
        expect(screen.getByText("Englisch · nur TBC")).toBeInTheDocument();
        expect(screen.getByText("noch nicht gepostet")).toBeInTheDocument();
        // no talk section on the page any more
        expect(document.querySelector("[data-server='talk']")).toBeNull();
    });

    it("creates a link in the modal and saves only the links", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData());
        render("links");
        fireEvent.click(await screen.findByRole("button", { name: "Verknüpfung anlegen" }));
        const dialog = await screen.findByRole("dialog");
        // the only server is preselected as the source
        expect((dialog.querySelector("#srv-link-from") as HTMLSelectElement).value).toBe("10001");
        const save = within(dialog).getByRole("button", { name: "Anlegen" });
        expect(save).toBeDisabled();
        fireEvent.change(dialog.querySelector("#srv-link-to") as HTMLSelectElement, { target: { value: "20002" } });
        // the target's Discord language is the suggestion
        expect((dialog.querySelector("#srv-link-lang") as HTMLSelectElement).value).toBe("en");
        fireEvent.change(dialog.querySelector("#srv-link-channel") as HTMLSelectElement, { target: { value: "c2" } });
        fireEvent.click(within(dialog).getByRole("button", { name: "TBC" }));
        expect(save).toBeEnabled();
        fireEvent.click(save);
        await waitFor(() => expect(api.updateSettings).toHaveBeenCalled());
        const sent = vi.mocked(api.updateSettings).mock.calls[0][0] as { discordServers: Record<string, unknown> };
        expect(sent.discordServers).toEqual({ links: [LINK] });
        // the old talk fields are gone (#897) and never sent
        expect(sent.discordServers).not.toHaveProperty("talkGuildId");
        expect(sent.discordServers).not.toHaveProperty("talkPingChannelId");
    });

    it("shows each link of the same source with its own status and reposts it by its key (#892)", async () => {
        const second: ServerLink = { from: "10001", to: "10001", channelId: "c1", lang: "", versions: [] };
        const status = (key: string, to: string, channelId: string, extra: Partial<api.TalkOverviewStatus>): api.TalkOverviewStatus => ({
            key, from: "10001", to, guildId: "10001", label: "", configured: true, channelId,
            messageId: "m", messageUrl: "", postedAt: Date.now(), editedAt: 0, checkedAt: 0, error: "", ...extra,
        });
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData({ links: [LINK, second] }));
        vi.mocked(api.getTalkOverview).mockResolvedValue({
            statuses: [status("10001:20002", "20002", "c2", {}), status("10001:10001", "10001", "c1", { error: "Bot darf nicht schreiben" })],
        });
        vi.mocked(api.repostTalkOverview).mockResolvedValue({
            result: { key: "10001:10001", from: "10001", to: "10001", guildId: "10001", label: "", status: "posted" },
            status: status("10001:10001", "10001", "c1", {}),
        });
        render("links");
        expect(await screen.findByText("Fehler")).toBeInTheDocument();
        expect(screen.getAllByText("Aktuell")).toHaveLength(1);
        const rows = screen.getAllByRole("button", { name: "Neu posten" });
        expect(rows).toHaveLength(2);
        // the second row is the link onto the source itself (#orga-gildenbank)
        const secondRow = screen.getByText("#orga-gildenbank").closest("tr") as HTMLElement;
        fireEvent.click(within(secondRow).getByRole("button", { name: "Neu posten" }));
        await waitFor(() => expect(api.repostTalkOverview).toHaveBeenCalledWith("10001:10001"));
        // only that link's status is replaced; the other keeps its own
        await waitFor(() => expect(screen.getAllByText("Aktuell")).toHaveLength(2));
        expect(screen.queryByText("Fehler")).toBeNull();
    });

    it("removes a link after the confirm", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData({ links: [LINK] }));
        render("links");
        fireEvent.click(await screen.findByRole("button", { name: "Verknüpfung entfernen" }));
        const dialog = await screen.findByRole("dialog");
        expect(within(dialog).getByText("Die Raid-Liste von Pulse wird nicht mehr in #raids auf Eventserver gepostet.")).toBeInTheDocument();
        fireEvent.click(within(dialog).getByRole("button", { name: "Verknüpfung entfernen" }));
        await waitFor(() => expect(api.updateSettings).toHaveBeenCalled());
        expect(vi.mocked(api.updateSettings).mock.calls[0][0]).toEqual({ discordServers: { links: [] } });
    });

    describe("Schalter Vermerke teilen (#1078)", () => {
        const SHARED: ServerLink = { ...LINK, shareNotes: true };

        /** The dialog with the source picked: two listed servers, so none is preselected. */
        async function openDialog() {
            vi.mocked(api.getDiscordServers).mockResolvedValue(serversData({ listTarget: true }));
            render("links");
            fireEvent.click(await screen.findByRole("button", { name: "Verknüpfung anlegen" }));
            const dialog = await screen.findByRole("dialog");
            fireEvent.change(dialog.querySelector("#srv-link-from") as HTMLSelectElement, { target: { value: "10001" } });
            return dialog;
        }
        async function openFilledDialog() {
            const dialog = await openDialog();
            fireEvent.change(dialog.querySelector("#srv-link-to") as HTMLSelectElement, { target: { value: "20002" } });
            fireEvent.change(dialog.querySelector("#srv-link-channel") as HTMLSelectElement, { target: { value: "c2" } });
            return dialog;
        }
        const shareNotesCell = () => document.querySelector("td[data-label='Vermerke']") as HTMLElement;
        const sentLinks = () => (vi.mocked(api.updateSettings).mock.calls[0][0] as { discordServers: { links: ServerLink[] } }).discordServers.links;

        it("starts off and leaves the field out of a new link", async () => {
            const dialog = await openFilledDialog();
            expect(within(dialog).getByRole("switch", { name: "Vermerke teilen" })).not.toBeChecked();
            expect(within(dialog).queryByRole("note")).toBeNull();
            fireEvent.click(within(dialog).getByRole("button", { name: "Anlegen" }));
            await waitFor(() => expect(api.updateSettings).toHaveBeenCalled());
            expect(sentLinks()[0]).not.toHaveProperty("shareNotes");
        });

        it("says what sharing means once it is on and saves the field", async () => {
            const dialog = await openFilledDialog();
            fireEvent.click(within(dialog).getByRole("switch", { name: "Vermerke teilen" }));
            expect(within(dialog).getByRole("note")).toHaveTextContent(/beide Richtungen.*schon geteilte Einträge.*Setup-Vorschlag/);
            fireEvent.click(within(dialog).getByRole("button", { name: "Anlegen" }));
            await waitFor(() => expect(api.updateSettings).toHaveBeenCalled());
            expect(sentLinks()[0].shareNotes).toBe(true);
        });

        it("offers no switch for a link onto the source itself and never sends the field", async () => {
            const dialog = await openDialog();
            fireEvent.change(dialog.querySelector("#srv-link-to") as HTMLSelectElement, { target: { value: "20002" } });
            fireEvent.click(within(dialog).getByRole("switch", { name: "Vermerke teilen" }));
            fireEvent.change(dialog.querySelector("#srv-link-to") as HTMLSelectElement, { target: { value: "10001" } });
            expect(within(dialog).queryByRole("switch", { name: "Vermerke teilen" })).toBeNull();
            fireEvent.change(dialog.querySelector("#srv-link-channel") as HTMLSelectElement, { target: { value: "c1" } });
            fireEvent.click(within(dialog).getByRole("button", { name: "Anlegen" }));
            await waitFor(() => expect(api.updateSettings).toHaveBeenCalled());
            expect(sentLinks()[0]).not.toHaveProperty("shareNotes");
        });

        // The switch only means something between two listed servers: anything else would promise sharing that does not happen.
        it("offers no switch for a target off the list and never sends the field, even if it was on before", async () => {
            const dialog = await openDialog();
            expect(within(dialog).queryByRole("switch", { name: "Vermerke teilen" })).toBeNull();
            fireEvent.change(dialog.querySelector("#srv-link-to") as HTMLSelectElement, { target: { value: "20002" } });
            fireEvent.click(within(dialog).getByRole("switch", { name: "Vermerke teilen" }));
            fireEvent.change(dialog.querySelector("#srv-link-to") as HTMLSelectElement, { target: { value: "30003" } });
            expect(within(dialog).queryByRole("switch", { name: "Vermerke teilen" })).toBeNull();
            expect(within(dialog).queryByRole("note")).toBeNull();
            fireEvent.change(dialog.querySelector("#srv-link-channel") as HTMLSelectElement, { target: { value: "c3" } });
            fireEvent.click(within(dialog).getByRole("button", { name: "Anlegen" }));
            await waitFor(() => expect(api.updateSettings).toHaveBeenCalled());
            expect(sentLinks()[0]).not.toHaveProperty("shareNotes");
        });

        it("shows a dash instead of a switch for a link onto a server off the list", async () => {
            vi.mocked(api.getDiscordServers).mockResolvedValue(serversData({ links: [SHARED] }));
            render("links");
            await screen.findByText("#raids");
            expect(screen.queryByRole("switch", { name: /Teilt/ })).toBeNull();
            expect(shareNotesCell()).toHaveTextContent("—");
        });

        it("takes the switch off a link onto a server that is removed, and keeps the link", async () => {
            vi.mocked(api.getDiscordServers).mockResolvedValue(serversData({ links: [SHARED], listTarget: true }));
            render();
            const removes = await screen.findAllByRole("button", { name: "Server entfernen" });
            fireEvent.click(removes.find((b) => b.closest("tr")?.textContent?.includes("Eventserver")) as HTMLElement);
            fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Server entfernen" }));
            await waitFor(() => expect(api.updateSettings).toHaveBeenCalled());
            expect(vi.mocked(api.updateSettings).mock.calls[0][0]).toEqual({
                discordServers: { servers: [{ guildId: "10001", label: "" }], links: [LINK] },
            });
        });

        it("turns an existing link off at once and leaves the field out", async () => {
            vi.mocked(api.getDiscordServers).mockResolvedValue(serversData({ links: [SHARED], listTarget: true }));
            render("links");
            fireEvent.click(await screen.findByRole("switch", { name: "Teilt Vermerke" }));
            await waitFor(() => expect(api.updateSettings).toHaveBeenCalled());
            expect(vi.mocked(api.updateSettings).mock.calls[0][0]).toEqual({ discordServers: { links: [LINK] } });
        });

        it("asks before an existing link starts sharing, and saves nothing when declined", async () => {
            vi.mocked(api.getDiscordServers).mockResolvedValue(serversData({ links: [LINK], listTarget: true }));
            render("links");
            fireEvent.click(await screen.findByRole("switch", { name: "Teilt nicht" }));
            let dialog = await screen.findByRole("dialog");
            expect(within(dialog).getByText(/beide Richtungen/)).toBeInTheDocument();
            fireEvent.click(within(dialog).getByRole("button", { name: "Abbrechen" }));
            await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
            expect(api.updateSettings).not.toHaveBeenCalled();

            fireEvent.click(screen.getByRole("switch", { name: "Teilt nicht" }));
            dialog = await screen.findByRole("dialog");
            fireEvent.click(within(dialog).getByRole("button", { name: "Vermerke teilen" }));
            await waitFor(() => expect(api.updateSettings).toHaveBeenCalled());
            expect(vi.mocked(api.updateSettings).mock.calls[0][0]).toEqual({ discordServers: { links: [SHARED] } });
        });

        it("shows a dash instead of a switch for a link onto its own server", async () => {
            vi.mocked(api.getDiscordServers).mockResolvedValue(serversData({ links: [{ from: "10001", to: "10001", channelId: "c1", lang: "", versions: [] }] }));
            render("links");
            await screen.findByText("#orga-gildenbank");
            expect(screen.queryByRole("switch", { name: /Teilt/ })).toBeNull();
            expect(shareNotesCell()).toHaveTextContent("—");
        });

        it("says in the remove dialog that sharing ends, only when the link shares", async () => {
            vi.mocked(api.getDiscordServers).mockResolvedValue(serversData({ links: [SHARED] }));
            render("links");
            fireEvent.click(await screen.findByRole("button", { name: "Verknüpfung entfernen" }));
            expect(within(await screen.findByRole("dialog")).getByText(/geteilten Vermerke des anderen nicht mehr/)).toBeInTheDocument();
        });
    });

    it("hints that a source without a raid category gives an empty list", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData({ raidCategories: 0 }));
        render();
        // "keine" is a normal state in the servers table (tab Server)
        expect(await screen.findByText("keine")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("tab", { name: /^Verknüpfungen/ }));
        fireEvent.click(await screen.findByRole("button", { name: "Verknüpfung anlegen" }));
        const dialog = await screen.findByRole("dialog");
        expect(within(dialog).getByRole("note")).toHaveTextContent("Pulse hat noch keine Raid-Kategorie.");
    });

    it("shows no hint for a source with raid categories", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData({ raidCategories: 2 }));
        render("links");
        fireEvent.click(await screen.findByRole("button", { name: "Verknüpfung anlegen" }));
        const dialog = await screen.findByRole("dialog");
        expect(within(dialog).queryByRole("note")).toBeNull();
    });
});

describe("Discord-Server: Server", () => {
    it("removes a server together with the links it is the source of", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData({ links: [LINK] }));
        render();
        fireEvent.click(await screen.findByRole("button", { name: "Server entfernen" }));
        const dialog = await screen.findByRole("dialog");
        expect(within(dialog).getByText(/1 Verknüpfung mit diesem Server als Quelle wird mit entfernt/)).toBeInTheDocument();
        fireEvent.click(within(dialog).getByRole("button", { name: "Server entfernen" }));
        await waitFor(() => expect(api.updateSettings).toHaveBeenCalled());
        expect(vi.mocked(api.updateSettings).mock.calls[0][0]).toEqual({ discordServers: { servers: [], links: [] } });
    });

    // #897: there is no locked ping server any more, every server opens the remove dialog
    it("lets every server be removed", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData({ links: [LINK] }));
        vi.mocked(api.getRoleSync).mockReturnValue(new Promise(() => undefined));
        render();
        const remove = await screen.findByRole("button", { name: "Server entfernen" });
        expect(remove).not.toHaveAttribute("aria-disabled");
        fireEvent.click(remove);
        expect(await screen.findByRole("dialog")).toBeInTheDocument();
    });

    it("words members and raid categories with their noun", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData({ raidCategories: 1 }));
        render();
        // once in its column, once in the line under the name that narrow screens show instead
        expect(await screen.findAllByText("12 Mitglieder")).toHaveLength(2);
        expect(screen.getAllByText("1 Raid-Kategorie")).toHaveLength(2);
    });

    it("words no raid category with its noun in the line under the name", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData({ raidCategories: 0 }));
        render();
        await screen.findAllByText("12 Mitglieder");
        expect(document.querySelector(".srv-sub")?.textContent).toContain("0 Raid-Kategorien");
    });
});

// #1169: the plan is a column of the server list and is set in the server dialog
describe("Discord-Server: Tarif", () => {
    it("shows the plan with its end date and expired mark in its own column", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData());
        vi.mocked(api.getServerPlans).mockResolvedValue(plansView({ plan: "plus", until: "2026-01-31", note: "Spende", expired: true }));
        render();
        expect(await screen.findByRole("columnheader", { name: "Tarif" })).toBeInTheDocument();
        const cell = await waitFor(() => {
            const el = document.querySelector("td .srv-plan");
            expect(el).not.toBeNull();
            return el as HTMLElement;
        });
        expect(cell).toHaveAttribute("data-tip", "Spende");
        expect(within(cell).getByText(/^bis /)).toBeInTheDocument();
        expect(within(cell).getByText("abgelaufen")).toBeInTheDocument();
    });

    it("saves the server first and the changed plan after it, then closes", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData());
        vi.mocked(api.saveServerPlan).mockResolvedValue(plansView({ plan: "plus" }));
        render();
        await waitFor(() => expect(document.querySelector("td .srv-plan")).not.toBeNull());
        fireEvent.click(await screen.findByRole("button", { name: "Server bearbeiten" }));
        const dialog = await screen.findByRole("dialog");
        fireEvent.change(within(dialog).getByLabelText("Tarif", { selector: "select" }), { target: { value: "plus" } });
        fireEvent.change(within(dialog).getByLabelText("Notiz"), { target: { value: "  bis Juni  " } });
        fireEvent.click(within(dialog).getByRole("button", { name: "Speichern" }));
        await waitFor(() => expect(api.saveServerPlan).toHaveBeenCalledWith({ guildId: "10001", plan: "plus", until: "", note: "bis Juni" }));
        const serverOrder = vi.mocked(api.updateSettings).mock.invocationCallOrder[0];
        const planOrder = vi.mocked(api.saveServerPlan).mock.invocationCallOrder[0];
        expect(serverOrder).toBeLessThan(planOrder);
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    });

    it("says the server was saved but the plan was not, and keeps the dialog open", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData());
        vi.mocked(api.saveServerPlan).mockRejectedValue(new Error("kaputt"));
        render();
        await waitFor(() => expect(document.querySelector("td .srv-plan")).not.toBeNull());
        fireEvent.click(await screen.findByRole("button", { name: "Server bearbeiten" }));
        const dialog = await screen.findByRole("dialog");
        fireEvent.change(within(dialog).getByLabelText("Tarif", { selector: "select" }), { target: { value: "plus" } });
        fireEvent.click(within(dialog).getByRole("button", { name: "Speichern" }));
        expect(await screen.findByText("Server gespeichert, Tarif nicht: kaputt")).toBeInTheDocument();
        expect(api.updateSettings).toHaveBeenCalled();
        expect(screen.getByRole("dialog")).toBeInTheDocument();
    });

    it("sends no plan when the server cannot be saved", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData());
        vi.mocked(api.updateSettings).mockRejectedValue(new Error("Server kaputt"));
        render();
        await waitFor(() => expect(document.querySelector("td .srv-plan")).not.toBeNull());
        fireEvent.click(await screen.findByRole("button", { name: "Server bearbeiten" }));
        const dialog = await screen.findByRole("dialog");
        fireEvent.change(within(dialog).getByLabelText("Tarif", { selector: "select" }), { target: { value: "plus" } });
        fireEvent.click(within(dialog).getByRole("button", { name: "Speichern" }));
        await waitFor(() => expect(api.updateSettings).toHaveBeenCalled());
        expect(api.saveServerPlan).not.toHaveBeenCalled();
        expect(screen.getByRole("dialog")).toBeInTheDocument();
    });

    it("fills the plan fields when the plans arrive after the dialog opened", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData());
        let resolvePlans: (v: api.ServerPlansView) => void = () => undefined;
        vi.mocked(api.getServerPlans).mockReturnValue(new Promise((res) => { resolvePlans = res; }));
        render();
        fireEvent.click(await screen.findByRole("button", { name: "Server bearbeiten" }));
        const dialog = await screen.findByRole("dialog");
        expect(within(dialog).queryByLabelText("Tarif", { selector: "select" })).toBeNull();
        resolvePlans(plansView({ plan: "plus" }));
        expect(await within(dialog).findByLabelText("Tarif", { selector: "select" })).toHaveValue("plus");
    });

    it("sends no plan when it stays as it was", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData());
        render();
        await waitFor(() => expect(document.querySelector("td .srv-plan")).not.toBeNull());
        fireEvent.click(await screen.findByRole("button", { name: "Server bearbeiten" }));
        const dialog = await screen.findByRole("dialog");
        fireEvent.click(within(dialog).getByRole("button", { name: "Speichern" }));
        await waitFor(() => expect(api.updateSettings).toHaveBeenCalled());
        expect(api.saveServerPlan).not.toHaveBeenCalled();
    });

    it("shows why the plans are missing, and no plan fields", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData());
        vi.mocked(api.getServerPlans).mockRejectedValue(new Error("nope"));
        render();
        const alert = await screen.findByRole("alert");
        expect(within(alert).getByText("Tarife nicht geladen")).toBeInTheDocument();
        expect(within(alert).getByText("nope")).toBeInTheDocument();
        fireEvent.click(await screen.findByRole("button", { name: "Server bearbeiten" }));
        const dialog = await screen.findByRole("dialog");
        expect(within(dialog).queryByLabelText("Tarif", { selector: "select" })).toBeNull();
    });
});

describe("Discord-Server: Einladungen (#905)", () => {
    const invite = (extra: Partial<api.PugLinkInvite> = {}): api.PugLinkInvite => ({
        key: "10001:20002", from: "10001", to: "20002", code: "abc123", url: "https://discord.gg/abc123",
        channelId: "c2", createdAt: 1, error: "", deleted: false, joined: 3, signedUp: 1, ...extra,
    });

    it("shows the link's invite code with copy and its numbers in the same compact cell", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData({ links: [LINK] }));
        vi.mocked(api.getPugInvites).mockResolvedValue({ links: [invite()], servers: [] });
        render("links");
        expect(await screen.findByText("abc123")).toBeInTheDocument();
        const td = screen.getByText("abc123").closest("td") as HTMLElement;
        expect(within(td).getByRole("button", { name: "Einladung kopieren" })).toBeInTheDocument();
        expect(within(td).getByText("3 beigetreten")).toBeInTheDocument();
        expect(within(td).getByText("1 angemeldet")).toBeInTheDocument();
        // seven columns, every value cell labelled for the stacked narrow layout
        const table = td.closest("table") as HTMLElement;
        expect(table.querySelectorAll("thead th")).toHaveLength(7);
        expect(td).toHaveAttribute("data-label", "Einladung");
    });

    it("offers a green Erzeugen without counting numbers while there is no invite", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData({ links: [LINK] }));
        vi.mocked(api.getPugInvites).mockResolvedValue({ links: [invite({ code: "", url: "", joined: 0, signedUp: 0 })], servers: [] });
        render("links");
        const create = await screen.findByRole("button", { name: "Erzeugen" });
        expect(create).toHaveClass("btn-go");
        expect(screen.getByRole("button", { name: /Neu posten/ })).not.toHaveClass("btn-go");
        expect(screen.queryByText("0 beigetreten")).toBeNull();
    });

    it("says when the invite was deleted on Discord and creates a new one without asking", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData({ links: [LINK] }));
        vi.mocked(api.getPugInvites).mockResolvedValue({ links: [invite({ code: "", url: "", deleted: true })], servers: [] });
        vi.mocked(api.postPugInvite).mockResolvedValue({ links: [invite()], servers: [] });
        render("links");
        expect(await screen.findByText("Einladung gelöscht – neu erzeugen?")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Erzeugen" }));
        await waitFor(() => expect(api.postPugInvite).toHaveBeenCalledWith({ key: "10001:20002" }, false));
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(await screen.findByText("abc123")).toBeInTheDocument();
    });

    it("labels a problem with an existing invite differently from a missing invite", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData({ links: [LINK] }));
        vi.mocked(api.getPugInvites).mockResolvedValue({ links: [invite({ error: "Bot fehlt das Recht Server verwalten" })], servers: [] });
        render("links");
        expect(await screen.findByText("Einladung prüfen")).toBeInTheDocument();
        expect(screen.queryByText("Keine Einladung")).toBeNull();
        expect(screen.getByText("abc123")).toBeInTheDocument();
    });

    it("says in the remove dialog that the link's invite is deleted on Discord", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData({ links: [LINK] }));
        vi.mocked(api.getPugInvites).mockResolvedValue({ links: [invite()], servers: [] });
        render("links");
        await screen.findByText("abc123");
        fireEvent.click(screen.getByRole("button", { name: "Verknüpfung entfernen" }));
        const dialog = await screen.findByRole("dialog");
        expect(within(dialog).getByText(/Ihre Einladung wird auf Discord gelöscht\./)).toBeInTheDocument();
    });

    it("leaves the invite sentence out of the remove dialog when there is none", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData({ links: [LINK] }));
        vi.mocked(api.getPugInvites).mockResolvedValue({ links: [invite({ code: "", url: "" })], servers: [] });
        render("links");
        fireEvent.click(await screen.findByRole("button", { name: "Verknüpfung entfernen" }));
        const dialog = await screen.findByRole("dialog");
        expect(within(dialog).queryByText(/Einladung wird auf Discord/)).toBeNull();
    });

    it("creates a missing invite by the link's key and names a missing right", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData({ links: [LINK] }));
        vi.mocked(api.getPugInvites).mockResolvedValue({ links: [invite({ code: "", url: "", error: "Bot fehlt das Recht „Einladung erstellen“" })], servers: [] });
        vi.mocked(api.postPugInvite).mockResolvedValue({ links: [invite()], servers: [] });
        render("links");
        expect(await screen.findByText("Keine Einladung")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Erzeugen" }));
        await waitFor(() => expect(api.postPugInvite).toHaveBeenCalledWith({ key: "10001:20002" }, false));
        expect(await screen.findByText("abc123")).toBeInTheDocument();
        expect(screen.queryByText("Keine Einladung")).toBeNull();
    });

    it("asks before regenerating an invite", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData({ links: [LINK] }));
        vi.mocked(api.getPugInvites).mockResolvedValue({ links: [invite()], servers: [] });
        vi.mocked(api.postPugInvite).mockResolvedValue({ links: [invite({ code: "new999", url: "https://discord.gg/new999" })], servers: [] });
        render("links");
        await screen.findByText("abc123");
        fireEvent.click(screen.getByRole("button", { name: "Neu erzeugen" }));
        const dialog = await screen.findByRole("dialog");
        expect(api.postPugInvite).not.toHaveBeenCalled();
        fireEvent.click(within(dialog).getByRole("button", { name: "Neu erzeugen" }));
        await waitFor(() => expect(api.postPugInvite).toHaveBeenCalledWith({ key: "10001:20002" }, true));
        expect(await screen.findByText("new999")).toBeInTheDocument();
    });

    const SERVER_INVITE_SENTENCE = "Die Einladungen des Bots auf diesem Server werden auf Discord gelöscht.";

    it("says in the remove-server dialog that the invite of a link it is the source of is deleted", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData({ links: [LINK] }));
        vi.mocked(api.getPugInvites).mockResolvedValue({ links: [invite()], servers: [] });
        render("links");
        await screen.findByText("abc123");
        fireEvent.click(screen.getByRole("tab", { name: /^Server/ }));
        fireEvent.click(await screen.findByRole("button", { name: "Server entfernen" }));
        const dialog = await screen.findByRole("dialog");
        expect(within(dialog).getByText(new RegExp(SERVER_INVITE_SENTENCE))).toBeInTheDocument();
    });

    it("says in the remove-server dialog that the server's general invite is deleted", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData());
        vi.mocked(api.getPugInvites).mockResolvedValue({ links: [], servers: [{
            guildId: "10001", source: false, code: "gen777", url: "https://discord.gg/gen777",
            channelId: "c1", inviteChannelId: "c1", error: "", deleted: false,
        }] });
        render();
        // the general invite shows nowhere on the page, so let the loaded invites settle before opening the dialog
        const remove = await screen.findByRole("button", { name: "Server entfernen" });
        await waitFor(() => expect(api.getPugInvites).toHaveBeenCalled());
        await act(async () => undefined);
        fireEvent.click(remove);
        const dialog = await screen.findByRole("dialog");
        expect(within(dialog).getByText(new RegExp(SERVER_INVITE_SENTENCE))).toBeInTheDocument();
        expect(within(dialog).queryByText(/Verknüpfung mit diesem Server als Quelle/)).toBeNull();
    });

    it("leaves the invite sentence out of the remove-server dialog without any invite", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData());
        render();
        fireEvent.click(await screen.findByRole("button", { name: "Server entfernen" }));
        const dialog = await screen.findByRole("dialog");
        expect(within(dialog).queryByText(/Einladungen des Bots/)).toBeNull();
    });
});

describe("Discord-Server: Kanaele je Server (#924 -> #1169)", () => {
    it("shows no channel table any more: the two signup channels live on Server-Einstellungen > Kanaele", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData({ guildBankChannelId: "c1", signupNoteChannelId: "c1" }));
        render();
        await screen.findByText("1 Server");
        expect(screen.queryByText("#orga-gildenbank")).toBeNull();
        expect(document.querySelectorAll(".srv-secs table")).toHaveLength(1);
    });
});

describe("Discord-Server: Reiter (design B)", () => {
    const Probe = () => <output data-testid="search">{useLocation().search}</output>;
    const renderWithUrl = (route = "/") => renderPage(
        <><DiscordServersSection onConfig={() => undefined} /><Probe /></>, { route },
    );
    const tab = (name: RegExp) => screen.getByRole("tab", { name });

    it("opens on the tab Server with the servers, the counts beside the words", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData({ links: [LINK] }));
        renderWithUrl();
        await screen.findByRole("tablist", { name: "Bereiche der Discord-Server" });
        expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Server1", "Verknüpfungen1", "Rollen"]);
        expect(tab(/^Server/)).toHaveAttribute("aria-selected", "true");
        expect(tab(/^Server/).tabIndex).toBe(0);
        expect(tab(/^Rollen/).tabIndex).toBe(-1);
        // one part: the servers; their channels moved to Server-Einstellungen (#1169), nothing of the other tabs
        expect(document.querySelectorAll(".srv-secs > .sync-part")).toHaveLength(1);
        expect(document.querySelectorAll(".srv-secs .part-head.is-plain")).toHaveLength(1);
        expect(screen.getByText("1 Server")).toBeInTheDocument();
        expect(screen.queryByText("#raids")).toBeNull();
        expect(api.getRoleSync).not.toHaveBeenCalled();
        expect(screen.getByTestId("search").textContent).toBe("");
    });

    it("switches tabs by click, writes the tab into the URL and remembers it", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData({ links: [LINK] }));
        renderWithUrl();
        fireEvent.click(await screen.findByRole("tab", { name: /^Verknüpfungen/ }));
        expect(await screen.findByText("#raids")).toBeInTheDocument();
        expect(screen.getByText("1 Verknüpfung")).toBeInTheDocument();
        expect(screen.getByTestId("search").textContent).toBe("?tab=links");
        expect(window.localStorage.getItem("eh-settings-discordserver-tab")).toContain("links");

        fireEvent.click(tab(/^Rollen/));
        await waitFor(() => expect(api.getRoleSync).toHaveBeenCalled());
        expect(screen.getByTestId("search").textContent).toBe("?tab=roles");
        expect(screen.queryByText("#raids")).toBeNull();

        // #1169: the reminders moved to Server-Einstellungen → Kategorien
        expect(screen.queryByRole("tab", { name: /^Erinnerungen/ })).toBeNull();

        // back to the default: the URL is the clean one again
        fireEvent.click(tab(/^Server/));
        expect(screen.getByTestId("search").textContent).toBe("");
        expect(window.localStorage.getItem("eh-settings-discordserver-tab")).toContain("servers");
    });

    it("opens the tab of a deep link and keeps it for the next visit", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData({ links: [LINK] }));
        const first = renderWithUrl("/?tab=links");
        expect(await screen.findByText("#raids")).toBeInTheDocument();
        expect(tab(/^Verknüpfungen/)).toHaveAttribute("aria-selected", "true");
        first.unmount();
        // a later visit without the param opens the remembered tab
        renderWithUrl("/");
        expect(await screen.findByText("#raids")).toBeInTheDocument();
        expect(tab(/^Verknüpfungen/)).toHaveAttribute("aria-selected", "true");
    });

    it("ignores an unknown tab in the URL", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData());
        renderWithUrl("/?tab=nope");
        expect(await screen.findByRole("tab", { name: /^Server/ })).toHaveAttribute("aria-selected", "true");
    });

    it("moves between the tabs with the arrow keys, Home and End", async () => {
        vi.mocked(api.getDiscordServers).mockResolvedValue(serversData());
        renderWithUrl();
        fireEvent.keyDown(await screen.findByRole("tab", { name: /^Server/ }), { key: "ArrowRight" });
        expect(tab(/^Verknüpfungen/)).toHaveAttribute("aria-selected", "true");
        expect(document.activeElement).toBe(tab(/^Verknüpfungen/));
        fireEvent.keyDown(tab(/^Verknüpfungen/), { key: "End" });
        expect(tab(/^Rollen/)).toHaveAttribute("aria-selected", "true");
        fireEvent.keyDown(tab(/^Rollen/), { key: "ArrowRight" });
        expect(tab(/^Server/)).toHaveAttribute("aria-selected", "true");
        fireEvent.keyDown(tab(/^Server/), { key: "ArrowLeft" });
        expect(tab(/^Rollen/)).toHaveAttribute("aria-selected", "true");
        fireEvent.keyDown(tab(/^Rollen/), { key: "Home" });
        expect(tab(/^Server/)).toHaveAttribute("aria-selected", "true");
        // other keys change nothing
        fireEvent.keyDown(tab(/^Server/), { key: "a" });
        expect(tab(/^Server/)).toHaveAttribute("aria-selected", "true");
    });
});
