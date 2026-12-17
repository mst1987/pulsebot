// Export / import of one boss section (docs/raidplan/export.md): the "More" menu entries, the download, the
// confirmation before an import replaces the section and the size limit before anything is sent.
import { useState } from "react";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../../../../api";
import type { RaidplanBoard, RaidplanSectionImport } from "../../../../api";
import { t } from "../../../../i18n";
import { renderPage } from "../../../../test/render";
import { dataUrlToFile, exportFileName, MAX_IMPORT_BYTES, useSectionTransfer, type SectionTransferOptions } from "../SectionTransfer";

vi.mock("../../../../api", async (orig) => ({
    ...(await orig<typeof import("../../../../api")>()),
    exportRaidplanSection: vi.fn(),
    importRaidplanSection: vi.fn(),
    uploadRaidplanMap: vi.fn(),
}));

function Harness(props: SectionTransferOptions) {
    const { items, input } = useSectionTransfer(props);
    return (
        <div>
            {items.map((it) => (
                <button key={it.id} type="button" data-sub={it.sub} onClick={it.onSelect}>{it.label}</button>
            ))}
            {input}
        </div>
    );
}

const BOARD = { objects: [], zones: [], lines: [], texts: [] } as unknown as RaidplanBoard;

function opts(over: Partial<SectionTransferOptions> = {}): SectionTransferOptions {
    return {
        target: { event: "eh-1" }, bossKey: "bt/supremus", bossName: "Supremus", dirty: false, canWrite: true,
        mapKey: "e/eh-1/bt/supremus", apply: vi.fn(), ...over,
    };
}

function importAnswer(over: Partial<RaidplanSectionImport> = {}): RaidplanSectionImport {
    return {
        board: BOARD, warnings: [], droppedRefs: [], map: null,
        source: { gameVersion: "tbc", instanceId: "bt", bossKey: "bt/supremus", bossName: "Supremus", exportedAt: "2026-12-01T10:00:00.000Z" },
        ...over,
    } as RaidplanSectionImport;
}

const dialog = () => document.querySelector("dialog") as HTMLElement;

function pick(content: string, name = "plan.json") {
    const file = new File([content], name, { type: "application/json" });
    // jsdom's File has no text(); browsers do
    Object.defineProperty(file, "text", { value: () => Promise.resolve(content) });
    fireEvent.change(screen.getByTestId("section-import-input"), { target: { files: [file] } });
    return file;
}

beforeEach(() => {
    vi.mocked(api.exportRaidplanSection).mockReset();
    vi.mocked(api.importRaidplanSection).mockReset();
    vi.mocked(api.uploadRaidplanMap).mockReset();
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe("exportFileName / dataUrlToFile", () => {
    it("names the file after the boss and the day", () => {
        expect(exportFileName("bt/supremus", new Date("2026-12-16T12:00:00Z"))).toBe("raidplan-bt-supremus-2026-12-16.json");
        expect(exportFileName("///", new Date("2026-12-16T12:00:00Z"))).toBe("raidplan-section-2026-12-16.json");
    });

    it("turns a base64 data URL into a typed file and refuses anything else", () => {
        const file = dataUrlToFile("data:image/png;base64,AAEC", "map");
        expect(file).not.toBeNull();
        expect(file!.type).toBe("image/png");
        expect(file!.size).toBe(3);
        expect(dataUrlToFile("https://example.org/map.png", "map")).toBeNull();
    });
});

describe("useSectionTransfer: entries", () => {
    it("offers export and import to a writer", () => {
        renderPage(<Harness {...opts()} />);
        expect(screen.getByRole("button", { name: t("raidBoard.transfer.export") })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: t("raidBoard.transfer.import") })).toBeInTheDocument();
        expect(screen.getByTestId("section-import-input")).toBeInTheDocument();
    });

    it("offers a reader the export only", () => {
        renderPage(<Harness {...opts({ canWrite: false })} />);
        expect(screen.getByRole("button", { name: t("raidBoard.transfer.export") })).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: t("raidBoard.transfer.import") })).not.toBeInTheDocument();
        expect(screen.queryByTestId("section-import-input")).not.toBeInTheDocument();
    });

    it("says that unsaved changes are not in the export", () => {
        renderPage(<Harness {...opts({ dirty: true })} />);
        expect(screen.getByRole("button", { name: t("raidBoard.transfer.export") })).toHaveAttribute("data-sub", t("raidBoard.transfer.exportUnsaved"));
    });
});

describe("useSectionTransfer: export", () => {
    it("downloads the file and names the converted players", async () => {
        const createUrl = vi.fn(() => "blob:x");
        Object.assign(URL, { createObjectURL: createUrl, revokeObjectURL: vi.fn() });
        const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
        vi.mocked(api.exportRaidplanSection).mockResolvedValue({
            file: { format: "eventhelper-raidplan-section", v: 1 }, mapSkipped: false, players: { converted: 3, dropped: 1 },
        } as unknown as Awaited<ReturnType<typeof api.exportRaidplanSection>>);
        renderPage(<Harness {...opts()} />);
        fireEvent.click(screen.getByRole("button", { name: t("raidBoard.transfer.export") }));
        await waitFor(() => expect(click).toHaveBeenCalled());
        expect(api.exportRaidplanSection).toHaveBeenCalledWith({ event: "eh-1" }, "bt/supremus");
        expect(createUrl).toHaveBeenCalled();
        expect(await screen.findByText(new RegExp(t("raidBoard.transfer.players", { count: 3 })))).toBeInTheDocument();
    });
});

describe("useSectionTransfer: import", () => {
    it("refuses a file over the limit without sending it", async () => {
        renderPage(<Harness {...opts()} />);
        const big = new File(["x"], "big.json", { type: "application/json" });
        Object.defineProperty(big, "size", { value: MAX_IMPORT_BYTES + 1 });
        fireEvent.change(screen.getByTestId("section-import-input"), { target: { files: [big] } });
        expect(await screen.findByText(t("raidBoard.transfer.tooLarge"))).toBeInTheDocument();
        expect(api.importRaidplanSection).not.toHaveBeenCalled();
    });

    it("shows the warnings and lost references, then applies the board on confirm", async () => {
        vi.mocked(api.importRaidplanSection).mockResolvedValue(importAnswer({
            warnings: [{ code: "version", from: "forever", to: "tbc" }] as RaidplanSectionImport["warnings"],
            droppedRefs: [{ ref: "forever:abc", name: "Fremde Taktik" }],
        }));
        const apply = vi.fn();
        renderPage(<Harness {...opts({ apply })} />);
        pick("{}");
        expect(await screen.findByRole("alert")).toHaveTextContent("Forever");
        expect(screen.getByText("Fremde Taktik")).toBeInTheDocument();
        fireEvent.click(within(dialog()).getByRole("button", { name: t("raidBoard.transfer.confirmAction") }));
        await waitFor(() => expect(apply).toHaveBeenCalledWith("bt/supremus", BOARD));
        expect(api.uploadRaidplanMap).not.toHaveBeenCalled();
    });

    it("changes nothing when the confirmation is cancelled", async () => {
        vi.mocked(api.importRaidplanSection).mockResolvedValue(importAnswer());
        const apply = vi.fn();
        renderPage(<Harness {...opts({ apply })} />);
        pick("{}");
        fireEvent.click(await screen.findByRole("button", { name: t("common.cancel") }));
        await waitFor(() => expect(within(dialog()).queryByRole("button", { name: t("raidBoard.transfer.confirmAction") })).not.toBeInTheDocument());
        expect(apply).not.toHaveBeenCalled();
    });

    it("reports a file the server refuses", async () => {
        vi.mocked(api.importRaidplanSection).mockRejectedValue(new Error("invalid_file"));
        renderPage(<Harness {...opts()} />);
        pick("not json");
        expect(await screen.findByText(t("raidBoard.transfer.readFailed", { error: "invalid_file" }))).toBeInTheDocument();
    });
});

describe("useSectionTransfer: the import's toast", () => {
    /** The editor's draft as state: apply puts the board in, "undo" takes it out again. */
    function DraftHarness(props: Partial<SectionTransferOptions>) {
        const [draft, setDraft] = useState<Record<string, unknown>>({});
        const { items, input } = useSectionTransfer(opts({ ...props, draft, apply: (key, b) => setDraft((d) => ({ ...d, [key]: b })) }));
        return (
            <div>
                {items.map((it) => <button key={it.id} type="button" onClick={it.onSelect}>{it.label}</button>)}
                <button type="button" onClick={() => setDraft({})}>undo</button>
                {input}
            </div>
        );
    }

    async function importOnce() {
        pick("{}");
        fireEvent.click(await within(dialog()).findByRole("button", { name: t("raidBoard.transfer.confirmAction") }));
        await waitFor(() => expect(within(dialog()).queryByRole("button", { name: t("raidBoard.transfer.confirmAction") })).not.toBeInTheDocument());
    }

    it("keeps one toast for repeated imports and closes it on undo", async () => {
        vi.mocked(api.importRaidplanSection).mockImplementation(async () => importAnswer({ board: { ...BOARD } }));
        renderPage(<DraftHarness />);
        const done = t("raidBoard.transfer.imported", { name: "Supremus" });
        await importOnce();
        expect(await screen.findByText(done)).toBeInTheDocument();
        await importOnce();
        await waitFor(() => expect(api.importRaidplanSection).toHaveBeenCalledTimes(2));
        expect(screen.getAllByText(done)).toHaveLength(1);
        await act(async () => { fireEvent.click(screen.getByRole("button", { name: "undo" })); });
        await waitFor(() => expect(screen.queryByText(done)).not.toBeInTheDocument());
    });

    it("counts what is beyond the listed references and names a dropped profile", async () => {
        vi.mocked(api.importRaidplanSection).mockResolvedValue(importAnswer({
            droppedRefs: [{ ref: "d:a", name: "Fremd" }, { ref: "profile:p9", name: "p9" }], droppedMore: 7,
        }));
        renderPage(<Harness {...opts()} />);
        pick("{}");
        expect(await screen.findByText(t("raidBoard.transfer.dropped", { count: 9 }))).toBeInTheDocument();
        expect(screen.getByText(t("raidBoard.transfer.droppedMore", { count: 7 }))).toBeInTheDocument();
        expect(screen.getByText(t("raidBoard.transfer.droppedProfile"))).toBeInTheDocument();
        expect(screen.queryByText("p9")).not.toBeInTheDocument();
    });
});
