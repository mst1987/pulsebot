// "Raidbilder" on the Systemstatus page: starts on the version of the global content switch,
// one row per raid with its picture and where it comes from, upload and remove per row.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../../../api";
import { ContentVersionContext, type ContentVersionState } from "../../../hooks/useContentVersion";
import { t } from "../../../i18n";
import { renderPage } from "../../../test/render";
import RaidArtSection from "../RaidArtSection";

vi.mock("../../../api", async (orig) => ({
    ...(await orig<typeof import("../../../api")>()),
    getRaidArt: vi.fn(),
    uploadRaidArt: vi.fn(),
    deleteRaidArt: vi.fn(),
}));

// as on the server: every Forever raid has an art slug, Barrow a stand-in zone picture
const OVERVIEW: api.RaidArtOverview = {
    maxBytes: 1048576,
    versions: [
        {
            id: "tbc", label: "TBC", instances: [
                { id: "bt", name: "Black Temple", present: true, url: "/raid-art/bt?v=1", uploadedAt: "2026-12-10T10:00:00Z", fallback: "https://render.worldofwarcraft.com/eu/zones/black-temple-small.jpg" },
                { id: "kara", name: "Karazhan", present: false, url: "", uploadedAt: null, fallback: "https://render.worldofwarcraft.com/eu/zones/karazhan-small.jpg" },
            ],
        },
        {
            id: "forever", label: "WoW Forever", instances: [
                { id: "forever-barrow", name: "Barrow Deeps", present: false, url: "", uploadedAt: null, fallback: "https://render.worldofwarcraft.com/eu/zones/auchenai-crypts-small.jpg" },
            ],
        },
    ],
};

function render(version: string, mainVersion = "tbc") {
    const state: ContentVersionState = {
        version, mainVersion, hidden: false,
        versions: [{ id: "tbc", label: "TBC", short: "TBC" }, { id: "forever", label: "WoW Forever", short: "Forever" }],
        setVersion: () => undefined,
        refresh: () => Promise.resolve(),
    };
    return renderPage(<ContentVersionContext.Provider value={state}><RaidArtSection /></ContentVersionContext.Provider>, { route: "/system" });
}

const fileInput = () => document.querySelector("input[type=file]") as HTMLInputElement;
const choose = (file: File) => fireEvent.change(fileInput(), { target: { files: [file] } });
const jpeg = (size = 10) => new File([new Uint8Array(size)], "art.jpg", { type: "image/jpeg" });
const row = (name: string) => screen.getByText(name).closest("tr") as HTMLElement;

beforeEach(() => {
    vi.mocked(api.getRaidArt).mockResolvedValue(OVERVIEW);
    vi.mocked(api.uploadRaidArt).mockReset();
    vi.mocked(api.deleteRaidArt).mockReset();
});

describe("RaidArtSection", () => {
    it("starts on the version of the content switch and switches with its chips", async () => {
        render("forever");
        expect(await screen.findByText("Barrow Deeps")).toBeInTheDocument();
        expect(within(row("Barrow Deeps")).getByText(t("system.raidArt.sourceBlizzard"))).toBeInTheDocument();
        expect(within(row("Barrow Deeps")).getByRole("img").getAttribute("src")).toContain("auchenai-crypts-small.jpg");
        expect(screen.getByText(t("system.raidArt.count", { version: "WoW Forever", own: 0, total: 1 }))).toBeInTheDocument();
        expect(screen.queryByText("Black Temple")).toBeNull();
        expect(screen.getByRole("button", { name: "WoW Forever" })).toHaveAttribute("aria-pressed", "true");
        // the content switch is hidden on the neutral Systemstatus page, the chips switch here
        fireEvent.click(screen.getByRole("button", { name: "TBC" }));
        expect(await screen.findByText("Black Temple")).toBeInTheDocument();
        expect(screen.queryByText("Barrow Deeps")).toBeNull();
    });

    it("shows no chips with only one version", async () => {
        vi.mocked(api.getRaidArt).mockResolvedValue({ ...OVERVIEW, versions: [OVERVIEW.versions[0]] });
        render("forever");
        expect(await screen.findByText("Black Temple")).toBeInTheDocument();
        expect(screen.queryByRole("group", { name: t("system.raidArt.versions") })).toBeNull();
    });

    it("falls back to the main version without a pick", async () => {
        render("");
        expect(await screen.findByText("Black Temple")).toBeInTheDocument();
        expect(within(row("Black Temple")).getByText(t("system.raidArt.sourceOwn"))).toBeInTheDocument();
        expect(within(row("Black Temple")).getByRole("img")).toHaveAttribute("src", "/raid-art/bt?v=1");
        expect(within(row("Karazhan")).getByText(t("system.raidArt.sourceBlizzard"))).toBeInTheDocument();
        expect(within(row("Karazhan")).getByRole("img").getAttribute("src")).toContain("karazhan-small.jpg");
        expect(screen.getByText(t("system.raidArt.count", { version: "TBC", own: 1, total: 2 }))).toBeInTheDocument();
        // only a row with an own picture can be emptied
        expect(within(row("Black Temple")).getByRole("button", { name: t("system.raidArt.remove") })).toBeInTheDocument();
        expect(within(row("Karazhan")).queryByRole("button", { name: t("system.raidArt.remove") })).toBeNull();
        expect(within(row("Black Temple")).getByRole("button", { name: t("system.raidArt.replace") })).toBeInTheDocument();
    });

    it("shows a raid without any picture as a gap", async () => {
        vi.mocked(api.getRaidArt).mockResolvedValue({
            ...OVERVIEW,
            versions: [{ id: "forever", label: "WoW Forever", instances: [{ ...OVERVIEW.versions[1].instances[0], fallback: "" }] }],
        });
        render("forever");
        expect(await screen.findByText("Barrow Deeps")).toBeInTheDocument();
        expect(within(row("Barrow Deeps")).getByText(t("system.raidArt.sourceNone"))).toBeInTheDocument();
    });

    it("uploads the chosen picture for its row and reloads", async () => {
        vi.mocked(api.uploadRaidArt).mockResolvedValue({ ok: true, instance: "forever-barrow", url: "/raid-art/forever-barrow?v=2", uploadedAt: "2026-12-11T10:00:00Z" });
        render("forever");
        await screen.findByText("Barrow Deeps");
        fireEvent.click(within(row("Barrow Deeps")).getByRole("button", { name: t("system.raidArt.upload") }));
        const file = jpeg();
        choose(file);
        expect(await screen.findByText(t("system.raidArt.done", { name: "Barrow Deeps" }))).toBeInTheDocument();
        expect(api.uploadRaidArt).toHaveBeenCalledWith("forever-barrow", file);
        await waitFor(() => expect(api.getRaidArt).toHaveBeenCalledTimes(2));
    });

    it("refuses other types and too large files before sending, and lets the same file be picked again", async () => {
        render("forever");
        await screen.findByText("Barrow Deeps");
        fireEvent.click(within(row("Barrow Deeps")).getByRole("button", { name: t("system.raidArt.upload") }));
        const input = fileInput();
        const clear = vi.fn();
        Object.defineProperty(input, "value", { configurable: true, get: () => "", set: clear });
        choose(new File(["x"], "art.gif", { type: "image/gif" }));
        expect(await screen.findByText(t("system.raidArt.badFile"))).toBeInTheDocument();
        expect(clear).toHaveBeenCalledWith("");
        choose(jpeg(1048577));
        expect(await screen.findByText(t("system.raidArt.tooLarge", { mb: 1 }))).toBeInTheDocument();
        expect(clear).toHaveBeenCalledTimes(2);
        expect(api.uploadRaidArt).not.toHaveBeenCalled();
    });

    it("explains the server's refusal", async () => {
        vi.mocked(api.uploadRaidArt).mockRejectedValue({ code: "invalid", message: "kein Bild" });
        render("forever");
        await screen.findByText("Barrow Deeps");
        fireEvent.click(within(row("Barrow Deeps")).getByRole("button", { name: t("system.raidArt.upload") }));
        choose(jpeg());
        expect(await screen.findByText(t("system.raidArt.badFile"))).toBeInTheDocument();
    });

    it("removes an own picture after asking", async () => {
        vi.mocked(api.deleteRaidArt).mockResolvedValue({ ok: true, removed: true });
        render("tbc");
        await screen.findByText("Black Temple");
        fireEvent.click(within(row("Black Temple")).getByRole("button", { name: t("system.raidArt.remove") }));
        const dialog = await screen.findByRole("dialog");
        expect(dialog).toHaveTextContent(t("system.raidArt.removeTextFallback"));
        fireEvent.click(within(dialog).getByRole("button", { name: t("system.raidArt.remove") }));
        expect(await screen.findByText(t("system.raidArt.removed", { name: "Black Temple" }))).toBeInTheDocument();
        expect(api.deleteRaidArt).toHaveBeenCalledWith("bt");
    });
});
