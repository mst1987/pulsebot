// Einstellungen → <Server> → Log-Auswertung → Warcraft-Logs-Gilde (#922): the
// rows of the active server, saved with the server the page loaded, "Jetzt
// abrufen" only for a stored row, a switched tab gets the server_switched toast.
// A new row is a pasted guild link with an instant preview; a stored row shows
// its rebuilt link.
import { readFileSync } from "node:fs";
import path from "node:path";
import { useState } from "react";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../../../../api";
import type { WclGuild } from "../../../../api";
import { t } from "../../../../i18n";
import { renderPage } from "../../../../test/render";
import { BACKEND_SRC } from "../../../../test/backend";
import WclGuildsSection from "../SettingsWclGuilds";

vi.mock("../../../../api", async (orig) => ({
    ...(await orig<typeof import("../../../../api")>()),
    updateSettings: vi.fn(),
    fetchWclGuild: vi.fn(),
}));

const VERSIONS = [
    { id: "tbc", label: "TBC Anniversary", wclHost: "fresh.warcraftlogs.com" },
    { id: "classic", label: "Classic Era", wclHost: "vanilla.warcraftlogs.com" },
];
const SAVED: WclGuild = {
    versionId: "tbc", guildName: "Pulse", realm: "Thunderstrike", region: "EU", interval: 60, fallbackChannelId: "",
    lastRunAt: Date.now() - 5 * 60000, lastSuccessAt: Date.now() - 5 * 60000, lastResult: { found: 2, error: "", at: Date.now() - 5 * 60000 },
};
const KEY = "tbc|pulse|thunderstrike|EU";
const CHANNELS = [{ id: "111111111111", name: "logs-10er", category: "10er Raids" }, { id: "222222222222", name: "logs-pug", category: "PuG" }];

function show(value: WclGuild[] = [SAVED], channels = CHANNELS) {
    const onSaved = vi.fn();
    renderPage(<WclGuildsSection value={value} activeGuildId="g1" versions={VERSIONS} channels={channels} onSaved={onSaved} />);
    return { onSaved };
}
const fallbackPicker = () => screen.getByRole("combobox", { name: t("settings.wclGuilds.fallbackFor", { n: 1 }) });

const linkField = (n = 1) => screen.getByRole("textbox", { name: t("settings.wclGuilds.linkFor", { n }) });
async function pasteLink(user: ReturnType<typeof userEvent.setup>, link: string, n = 1) {
    await user.click(linkField(n));
    await user.paste(link);
}
const readOf = (n = 1) => document.querySelector(`[data-read="${n}"]`);

const fetchButton = () => screen.getByRole("button", { name: t("settings.wclGuilds.fetch") });
const saveButton = () => screen.getByRole("button", { name: t("settings.wclGuilds.save") });

beforeEach(() => {
    vi.mocked(api.updateSettings).mockReset();
    vi.mocked(api.fetchWclGuild).mockReset();
});

describe("WclGuildsSection (#922)", () => {
    it("shows the saved rows with their last fetch, and an empty hint without one", () => {
        show();
        expect(readOf()).toHaveTextContent("Pulse · TBC Anniversary · Thunderstrike · EU");
        // a stored row has no link field, it shows its link rebuilt
        expect(screen.queryByRole("textbox", { name: t("settings.wclGuilds.linkFor", { n: 1 }) })).toBeNull();
        expect(screen.getByRole("link", { name: "https://fresh.warcraftlogs.com/guild/eu/thunderstrike/Pulse" }))
            .toHaveAttribute("href", "https://fresh.warcraftlogs.com/guild/eu/thunderstrike/Pulse");
        expect(document.querySelector(`[data-last="${KEY}"]`)).toHaveTextContent(t("settings.wclGuilds.found", { count: 2 }));
        expect(saveButton()).toBeDisabled();
    });

    it("an empty list shows the hint", () => {
        show([]);
        expect(screen.getByText(t("settings.wclGuilds.empty"))).toBeInTheDocument();
    });

    it("offers Aus and the intervals, an error of the last fetch is shown as such", () => {
        show([{ ...SAVED, lastResult: { found: 0, error: "Warcraft Logs nicht erreichbar.", at: Date.now() } }]);
        const interval = screen.getByRole("combobox", { name: t("settings.wclGuilds.intervalFor", { n: 1 }) });
        const labels = Array.from((interval as HTMLSelectElement).options).map((o) => o.textContent);
        expect(labels[0]).toBe(t("settings.wclGuilds.intervalOff"));
        expect(labels).toHaveLength(7);
        const last = document.querySelector(`[data-last="${KEY}"]`);
        expect(last).toHaveTextContent("Warcraft Logs nicht erreichbar.");
        expect(last).toHaveClass("is-bad");
    });

    it("saves only the list, with the server the page loaded", async () => {
        const user = userEvent.setup();
        vi.mocked(api.updateSettings).mockResolvedValue({ wclGuilds: [{ ...SAVED, interval: 0 }] } as never);
        const { onSaved } = show();
        await user.selectOptions(screen.getByRole("combobox", { name: t("settings.wclGuilds.intervalFor", { n: 1 }) }), "0");
        await user.click(saveButton());
        expect(api.updateSettings).toHaveBeenCalledWith({
            wclGuilds: [{ versionId: "tbc", guildName: "Pulse", realm: "Thunderstrike", region: "EU", interval: 0, fallbackChannelId: "" }],
            serverSettingsGuildId: "g1",
        });
        expect(onSaved).toHaveBeenCalledWith([{ ...SAVED, interval: 0 }]);
        expect(await screen.findByText(t("settings.wclGuilds.saved"))).toBeInTheDocument();
    });

    it("a typed, unsaved row survives a re-render of the page with a fresh empty list", async () => {
        const user = userEvent.setup();
        // like SettingsPage before the fix: a new [] on every render, and another field changing
        function Parent() {
            const [other, setOther] = useState(0);
            return (
                <>
                    <button type="button" onClick={() => setOther(other + 1)}>other {other}</button>
                    <WclGuildsSection value={[]} activeGuildId="g1" versions={VERSIONS} channels={CHANNELS} onSaved={() => {}} />
                </>
            );
        }
        renderPage(<Parent />);
        await user.click(screen.getByRole("button", { name: t("settings.wclGuilds.add") }));
        await pasteLink(user, "https://fresh.warcraftlogs.com/guild/eu/thunderstrike/Pulse");
        await user.click(screen.getByRole("button", { name: "other 0" }));
        expect(screen.getByRole("button", { name: "other 1" })).toBeInTheDocument();
        expect(linkField()).toHaveValue("https://fresh.warcraftlogs.com/guild/eu/thunderstrike/Pulse");
    });

    it("a pasted link shows what it read and is saved with the link", async () => {
        const user = userEvent.setup();
        vi.mocked(api.updateSettings).mockResolvedValue({ wclGuilds: [] } as never);
        show([]);
        await user.click(screen.getByRole("button", { name: t("settings.wclGuilds.add") }));
        const link = "https://vanilla.warcraftlogs.com/guild/us/living-flame/Late%20Night";
        await pasteLink(user, link);
        expect(readOf()).toHaveTextContent(t("settings.wclGuilds.detected", {
            version: "Classic Era", guild: "Late Night", realm: "living-flame", region: "US",
        }));
        expect(readOf()).not.toHaveClass("is-bad");
        await user.click(saveButton());
        expect(api.updateSettings).toHaveBeenCalledWith({
            wclGuilds: [{ versionId: "classic", guildName: "Late Night", realm: "living-flame", region: "US", interval: 60, fallbackChannelId: "", link }],
            serverSettingsGuildId: "g1",
        });
    });

    it("an unknown site is an error at the row and blocks the save", async () => {
        const user = userEvent.setup();
        show([]);
        await user.click(screen.getByRole("button", { name: t("settings.wclGuilds.add") }));
        await pasteLink(user, "https://www.warcraftlogs.com/guild/eu/thunderstrike/Pulse");
        expect(screen.getByRole("alert")).toHaveTextContent(t("settings.wclGuilds.linkError.unknownHost"));
        await user.click(saveButton());
        expect(api.updateSettings).not.toHaveBeenCalled();
        expect(await screen.findByText(t("settings.wclGuilds.incomplete"))).toBeInTheDocument();
    });

    it("a guild id link (all Forever WCL shows) is accepted: the server fetches name and realm on save", async () => {
        const user = userEvent.setup();
        vi.mocked(api.updateSettings).mockResolvedValue({ wclGuilds: [] } as never);
        show([]);
        await user.click(screen.getByRole("button", { name: t("settings.wclGuilds.add") }));
        const link = "https://fresh.warcraftlogs.com/guild/id/123456";
        await pasteLink(user, link);
        expect(screen.queryByRole("alert")).toBeNull();
        expect(readOf()).toHaveTextContent(t("settings.wclGuilds.detectedId", { version: "TBC Anniversary", id: 123456 }));
        expect(saveButton()).toBeEnabled();
        await user.click(saveButton());
        expect(api.updateSettings).toHaveBeenCalledWith({
            wclGuilds: [{ versionId: "tbc", guildName: "", realm: "", region: "EU", interval: 60, fallbackChannelId: "", link }],
            serverSettingsGuildId: "g1",
        });
    });

    it("a guild id link the server cannot resolve shows the server's text", async () => {
        const user = userEvent.setup();
        const message = "Die Gilden-ID 123456 ließ sich nicht auflösen: Warcraft Logs kennt diese Gilde nicht oder hat nicht geantwortet.";
        vi.mocked(api.updateSettings).mockRejectedValue({ code: "bad_wcl_guild_link", message });
        const { onSaved } = show([]);
        await user.click(screen.getByRole("button", { name: t("settings.wclGuilds.add") }));
        await pasteLink(user, "https://fresh.warcraftlogs.com/guild/id/123456");
        await user.click(saveButton());
        expect(await screen.findByText(message)).toBeInTheDocument();
        expect(onSaved).not.toHaveBeenCalled();
        expect(linkField()).toHaveValue("https://fresh.warcraftlogs.com/guild/id/123456");
    });

    it("a link that is no guild page says so", async () => {
        const user = userEvent.setup();
        show([]);
        await user.click(screen.getByRole("button", { name: t("settings.wclGuilds.add") }));
        await pasteLink(user, "https://fresh.warcraftlogs.com/reports/abc123");
        expect(screen.getByRole("alert")).toHaveTextContent(t("settings.wclGuilds.linkError.badPath"));
    });

    it("a new row needs a link before it saves", async () => {
        const user = userEvent.setup();
        show([]);
        await user.click(screen.getByRole("button", { name: t("settings.wclGuilds.add") }));
        await user.click(saveButton());
        expect(api.updateSettings).not.toHaveBeenCalled();
        expect(await screen.findByText(t("settings.wclGuilds.incomplete"))).toBeInTheDocument();
    });

    it("fetches a stored row now and reports the count", async () => {
        const user = userEvent.setup();
        const after = { ...SAVED, lastResult: { found: 3, error: "", at: Date.now() } };
        vi.mocked(api.fetchWclGuild).mockResolvedValue({ key: KEY, result: { found: 3, error: "", at: Date.now() }, wclGuilds: [after] });
        const { onSaved } = show();
        await user.click(fetchButton());
        expect(api.fetchWclGuild).toHaveBeenCalledWith(KEY, "g1");
        expect(onSaved).toHaveBeenCalledWith([after]);
        expect(await screen.findByText(t("settings.wclGuilds.fetched", { count: 3 }))).toBeInTheDocument();
    });

    it("a row changed but not saved cannot be fetched yet", async () => {
        const user = userEvent.setup();
        show();
        expect(fetchButton()).toBeEnabled();
        await user.selectOptions(screen.getByRole("combobox", { name: t("settings.wclGuilds.intervalFor", { n: 1 }) }), "15");
        expect(fetchButton()).toBeDisabled();
    });

    it("the fallback channel is picked by name (no channel = not posted) and saved with the row", async () => {
        const user = userEvent.setup();
        vi.mocked(api.updateSettings).mockResolvedValue({ wclGuilds: [{ ...SAVED, fallbackChannelId: "222222222222" }] } as never);
        const { onSaved } = show();
        expect(fallbackPicker()).toHaveValue("");
        expect((fallbackPicker() as HTMLSelectElement).options[0]).toHaveTextContent(t("settings.wclGuilds.fallbackNone"));
        await user.selectOptions(fallbackPicker(), "222222222222");
        // the fetch would still post with the stored (old) fallback: save first
        expect(fetchButton()).toBeDisabled();
        await user.click(saveButton());
        expect(api.updateSettings).toHaveBeenCalledWith({
            wclGuilds: [{ versionId: "tbc", guildName: "Pulse", realm: "Thunderstrike", region: "EU", interval: 60, fallbackChannelId: "222222222222" }],
            serverSettingsGuildId: "g1",
        });
        await waitFor(() => expect(onSaved).toHaveBeenCalledWith([{ ...SAVED, fallbackChannelId: "222222222222" }]));
    });

    it("a stored fallback channel that matches the row can be fetched", () => {
        show([{ ...SAVED, fallbackChannelId: "222222222222" }]);
        expect(fallbackPicker()).toHaveValue("222222222222");
        expect(fetchButton()).toBeEnabled();
    });

    it("an older stored row without the field counts as no fallback channel", () => {
        const old: Partial<WclGuild> = { ...SAVED };
        delete old.fallbackChannelId;
        show([old as WclGuild]);
        expect(fallbackPicker()).toHaveValue("");
        expect(saveButton()).toBeDisabled();
    });

    it("the last fetch names the posted logs, a failed post is shown as an error", () => {
        show([{ ...SAVED, lastResult: { found: 2, error: "", at: Date.now(), posted: 2, postError: "" } }]);
        const last = document.querySelector(`[data-last="${KEY}"]`);
        expect(last).toHaveTextContent(t("settings.wclGuilds.posted", { count: 2 }));
        expect(last).not.toHaveClass("is-bad");
    });

    it("a failed post of the last fetch marks the row", () => {
        show([{ ...SAVED, lastResult: { found: 1, error: "", at: Date.now(), posted: 0, postError: "1 Log(s) nicht gepostet: Missing Access" } }]);
        const last = document.querySelector(`[data-last="${KEY}"]`);
        expect(last).toHaveTextContent("Missing Access");
        expect(last).toHaveClass("is-bad");
    });

    it("a fetch whose post failed toasts the post error", async () => {
        const user = userEvent.setup();
        vi.mocked(api.fetchWclGuild).mockResolvedValue({ key: KEY, result: { found: 1, error: "", at: Date.now(), posted: 0, postError: "Logs nicht gepostet." }, wclGuilds: [SAVED] });
        show();
        await user.click(fetchButton());
        expect(await screen.findByText("Logs nicht gepostet.")).toBeInTheDocument();
    });

    it("without a channel list the fallback is a channel id field", () => {
        show([SAVED], []);
        expect(screen.getByRole("textbox", { name: t("settings.wclGuilds.fallbackFor", { n: 1 }) })).toHaveValue("");
    });

    it("the link mirror reads special characters and rebuilds the same guild", () => {
        const read = api.parseWclGuildLink("fresh.warcraftlogs.com/guild/EU/thunderstrike/K%C3%B6nige%20%26%20Co?page=2", VERSIONS);
        expect(read).toEqual({ ok: true, versionId: "tbc", guildName: "Könige & Co", realm: "thunderstrike", region: "EU" });
        if (!read.ok || "wclGuildId" in read) return;
        const back = api.parseWclGuildLink(api.wclGuildLink(read, VERSIONS), VERSIONS);
        expect(back).toEqual(read);
        expect(api.wclGuildLink({ ...read, versionId: "forever" }, VERSIONS)).toBe("");
        expect(api.parseWclGuildLink("https://fresh.warcraftlogs.com/guild/xx/thunderstrike/Pulse", VERSIONS)).toEqual({ ok: false, error: "badRegion" });
        expect(api.parseWclGuildLink("ftp://fresh.warcraftlogs.com/guild/eu/thunderstrike/Pulse", VERSIONS)).toEqual({ ok: false, error: "badUrl" });
        expect(api.parseWclGuildLink("   ", VERSIONS)).toEqual({ ok: false, error: "empty" });
    });

    // the same links the server's parser reads (test/services/logcheck/wclGuildSettings.test.js)
    describe("shared link fixture", () => {
        const fixture = JSON.parse(readFileSync(path.join(BACKEND_SRC, "..", "test", "fixtures", "wcl", "guildLinks.json"), "utf8")) as {
            sites: Record<string, string>;
            cases: { link: string; result?: Record<string, string | number>; error?: string }[];
        };
        const sites = Object.entries(fixture.sites).map(([id, wclHost]) => ({ id, label: id, wclHost }));
        const camel = (code: string) => code.replace(/_([a-z])/g, (_m, c: string) => c.toUpperCase());
        it.each(fixture.cases)("$link", ({ link, result, error }) => {
            const read = api.parseWclGuildLink(link, sites);
            if (result) expect(read).toEqual({ ok: true, ...result });
            else expect(read).toEqual({ ok: false, error: camel(error || "") });
        });
    });

    it("a tab of another server gets the server-switched toast", async () => {
        const user = userEvent.setup();
        vi.mocked(api.fetchWclGuild).mockRejectedValue({ code: "server_switched", message: "x" });
        show();
        await user.click(fetchButton());
        expect(await screen.findByText(t("settings.serverSwitched"))).toBeInTheDocument();
    });
});
