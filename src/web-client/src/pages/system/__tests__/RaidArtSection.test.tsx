// "Raidbilder" on the Systemstatus page: one game version at a time, one row per
// raid with its picture and where it comes from, upload and remove per row.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../../../api";
import { t } from "../../../i18n";
import { renderPage } from "../../../test/render";
import RaidArtSection from "../RaidArtSection";

vi.mock("../../../api", async (orig) => ({
    ...(await orig<typeof import("../../../api")>()),
    getRaidArt: vi.fn(),
    uploadRaidArt: vi.fn(),
    deleteRaidArt: vi.fn(),
}));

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
                { id: "forever-barrow", name: "Barrow Deeps", present: false, url: "", uploadedAt: null, fallback: "" },
            ],
        },
    ],
};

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
    it("opens on the version that still has a raid without any picture", async () => {
        renderPage(<RaidArtSection />, { route: "/system" });
        expect(await screen.findByText("Barrow Deeps")).toBeInTheDocument();
        expect(within(row("Barrow Deeps")).getByText(t("system.raidArt.sourceNone"))).toBeInTheDocument();
        expect(screen.getByText(t("system.raidArt.count", { own: 0, total: 1 }))).toBeInTheDocument();
        expect(screen.queryByText("Black Temple")).toBeNull();
    });

    it("shows own picture, Blizzard's art and the count with words for another version", async () => {
        renderPage(<RaidArtSection />, { route: "/system" });
        await screen.findByText("Barrow Deeps");
        fireEvent.click(screen.getByRole("button", { name: "TBC" }));
        expect(within(row("Black Temple")).getByText(t("system.raidArt.sourceOwn"))).toBeInTheDocument();
        expect(within(row("Black Temple")).getByRole("img")).toHaveAttribute("src", "/raid-art/bt?v=1");
        expect(within(row("Karazhan")).getByText(t("system.raidArt.sourceBlizzard"))).toBeInTheDocument();
        expect(within(row("Karazhan")).getByRole("img").getAttribute("src")).toContain("karazhan-small.jpg");
        expect(screen.getByText(t("system.raidArt.count", { own: 1, total: 2 }))).toBeInTheDocument();
        // only a row with an own picture can be emptied
        expect(within(row("Black Temple")).getByRole("button", { name: t("system.raidArt.remove") })).toBeInTheDocument();
        expect(within(row("Karazhan")).queryByRole("button", { name: t("system.raidArt.remove") })).toBeNull();
    });

    it("uploads the chosen picture for its row and reloads", async () => {
        vi.mocked(api.uploadRaidArt).mockResolvedValue({ ok: true, instance: "forever-barrow", url: "/raid-art/forever-barrow?v=2", uploadedAt: "2026-12-11T10:00:00Z" });
        renderPage(<RaidArtSection />, { route: "/system" });
        await screen.findByText("Barrow Deeps");
        fireEvent.click(within(row("Barrow Deeps")).getByRole("button", { name: t("system.raidArt.upload") }));
        const file = jpeg();
        choose(file);
        expect(await screen.findByText(t("system.raidArt.done", { name: "Barrow Deeps" }))).toBeInTheDocument();
        expect(api.uploadRaidArt).toHaveBeenCalledWith("forever-barrow", file);
        await waitFor(() => expect(api.getRaidArt).toHaveBeenCalledTimes(2));
    });

    it("refuses other types and too large files before sending", async () => {
        renderPage(<RaidArtSection />, { route: "/system" });
        await screen.findByText("Barrow Deeps");
        fireEvent.click(within(row("Barrow Deeps")).getByRole("button", { name: t("system.raidArt.upload") }));
        choose(new File(["x"], "art.gif", { type: "image/gif" }));
        expect(await screen.findByText(t("system.raidArt.badFile"))).toBeInTheDocument();
        choose(jpeg(1048577));
        expect(await screen.findByText(t("system.raidArt.tooLarge", { mb: 1 }))).toBeInTheDocument();
        expect(api.uploadRaidArt).not.toHaveBeenCalled();
    });

    it("explains the server's refusal", async () => {
        vi.mocked(api.uploadRaidArt).mockRejectedValue({ code: "invalid", message: "kein Bild" });
        renderPage(<RaidArtSection />, { route: "/system" });
        await screen.findByText("Barrow Deeps");
        fireEvent.click(within(row("Barrow Deeps")).getByRole("button", { name: t("system.raidArt.upload") }));
        choose(jpeg());
        expect(await screen.findByText(t("system.raidArt.badFile"))).toBeInTheDocument();
    });

    it("removes an own picture after asking", async () => {
        vi.mocked(api.deleteRaidArt).mockResolvedValue({ ok: true, removed: true });
        renderPage(<RaidArtSection />, { route: "/system" });
        await screen.findByText("Barrow Deeps");
        fireEvent.click(screen.getByRole("button", { name: "TBC" }));
        fireEvent.click(within(row("Black Temple")).getByRole("button", { name: t("system.raidArt.remove") }));
        const dialog = await screen.findByRole("dialog");
        expect(dialog).toHaveTextContent(t("system.raidArt.removeTextFallback"));
        fireEvent.click(within(dialog).getByRole("button", { name: t("system.raidArt.remove") }));
        expect(await screen.findByText(t("system.raidArt.removed", { name: "Black Temple" }))).toBeInTheDocument();
        expect(api.deleteRaidArt).toHaveBeenCalledWith("bt");
    });
});
