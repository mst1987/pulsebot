// "Forever-Item-Daten" on the Systemstatus page: what is there in one line, one
// button to upload a new JSON file, the server's answer as a note.
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../../../api";
import { t } from "../../../i18n";
import { renderPage } from "../../../test/render";
import ForeverItemsSection from "../ForeverItemsSection";

vi.mock("../../../api", async (orig) => ({
    ...(await orig<typeof import("../../../api")>()),
    getForeverItems: vi.fn(),
    uploadForeverItems: vi.fn(),
}));

const fileInput = () => document.querySelector("input[type=file]") as HTMLInputElement;
const choose = (text: string) => {
    const file = new File([text], "items.json", { type: "application/json" });
    fireEvent.change(fileInput(), { target: { files: [file] } });
};

beforeEach(() => {
    vi.mocked(api.getForeverItems).mockResolvedValue({ present: false, count: 0, build: null, uploadedAt: null, uploadedBy: null });
    vi.mocked(api.uploadForeverItems).mockReset();
});

describe("ForeverItemsSection", () => {
    it("says when no data is there yet", async () => {
        renderPage(<ForeverItemsSection />, { route: "/system" });
        expect(await screen.findByText(t("system.foreverItems.none"))).toBeInTheDocument();
    });

    it("names count, build and who uploaded", async () => {
        vi.mocked(api.getForeverItems).mockResolvedValue({ present: true, count: 4321, build: 66192, uploadedAt: "2026-12-01T10:00:00Z", uploadedBy: "admin" });
        renderPage(<ForeverItemsSection />, { route: "/system" });
        expect(await screen.findByText(/4\.?321/)).toHaveTextContent(/66192/);
        expect(screen.getByText(/admin/)).toBeInTheDocument();
    });

    it("uploads a JSON file and loads the status again", async () => {
        vi.mocked(api.uploadForeverItems).mockResolvedValue({ ok: true, count: 12, build: 66192, uploadedAt: "2026-12-08T10:00:00Z" });
        renderPage(<ForeverItemsSection />, { route: "/system" });
        await screen.findByText(t("system.foreverItems.none"));
        choose("{\"items\":[]}");
        expect(await screen.findByText(t("system.foreverItems.done", { count: 12, build: "66192" }))).toBeInTheDocument();
        expect(api.uploadForeverItems).toHaveBeenCalledWith("{\"items\":[]}");
        await waitFor(() => expect(api.getForeverItems).toHaveBeenCalledTimes(2));
    });

    it("refuses a file that is no JSON before it is sent", async () => {
        renderPage(<ForeverItemsSection />, { route: "/system" });
        await screen.findByText(t("system.foreverItems.none"));
        choose("not json");
        expect(await screen.findByText(t("system.foreverItems.badFile"))).toBeInTheDocument();
        expect(api.uploadForeverItems).not.toHaveBeenCalled();
    });

    it.each(["too_large", "http_413"])("explains a file too large for the server (%s)", async (code) => {
        vi.mocked(api.uploadForeverItems).mockRejectedValue({ code, message: "HTTP 413" });
        renderPage(<ForeverItemsSection />, { route: "/system" });
        await screen.findByText(t("system.foreverItems.none"));
        choose("{}");
        expect(await screen.findByText(t("system.foreverItems.tooLarge"))).toBeInTheDocument();
    });

    it("asks for a current browser where the file cannot be packed", async () => {
        vi.mocked(api.uploadForeverItems).mockRejectedValue({ code: "no_compression", message: "CompressionStream is not available" });
        renderPage(<ForeverItemsSection />, { route: "/system" });
        await screen.findByText(t("system.foreverItems.none"));
        choose("{}");
        expect(await screen.findByText(t("system.foreverItems.noCompression"))).toBeInTheDocument();
    });

    it("shows the server's complaint", async () => {
        vi.mocked(api.uploadForeverItems).mockRejectedValue({ code: "bad_format", message: "kein Item-Export" });
        renderPage(<ForeverItemsSection />, { route: "/system" });
        await screen.findByText(t("system.foreverItems.none"));
        choose("{}");
        expect(await screen.findByText(t("system.foreverItems.failed", { error: "kein Item-Export" }))).toBeInTheDocument();
    });
});
