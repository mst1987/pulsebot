// "Modell-Figuren" on the Systemstatus page: the models on the server with preview, height and delete, and the
// folder upload - checked first, a broken folder skipped, the PNGs before meta.json.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../../../api";
import { t } from "../../../i18n";
import { renderPage } from "../../../test/render";
import RaidplanModelsSection from "../RaidplanModelsSection";

vi.mock("../../../api", async (orig) => ({
    ...(await orig<typeof import("../../../api")>()),
    getRaidplanModelList: vi.fn(),
    uploadRaidplanModelFile: vi.fn(),
    deleteRaidplanModel: vi.fn(),
}));

const META = { v: 1, height: 12.5, dirs: 2, size: { width: 64, height: 128 }, foot: { x: 32, y: 120 } };
const MODELS = {
    "boss-22917": { ...META, v: 111 },
    "mob-23421": { ...META, height: 2, dirs: 1, v: 222 },
};

function picked(path: string, content = ""): File {
    const file = new File([content || new Uint8Array(4)], path.split("/").pop() || path);
    Object.defineProperty(file, "webkitRelativePath", { value: path });
    Object.defineProperty(file, "text", { value: () => Promise.resolve(content) });
    return file;
}
const set = (key: string, meta: object = META) => [
    picked(`out/${key}/meta.json`, JSON.stringify(meta)),
    picked(`out/${key}/1.png`),
    picked(`out/${key}/0.png`),
];

const fileInput = () => document.querySelector("input[type=file]") as HTMLInputElement;
const choose = (files: File[]) => fireEvent.change(fileInput(), { target: { files } });
const row = (key: string) => screen.getByText(key).closest("tr") as HTMLElement;
const render = () => renderPage(<RaidplanModelsSection />, { route: "/system" });

beforeEach(() => {
    vi.mocked(api.getRaidplanModelList).mockResolvedValue({ models: MODELS });
    vi.mocked(api.uploadRaidplanModelFile).mockReset().mockImplementation((key, _blob, name) => Promise.resolve({ ok: true, key, file: name, v: 1 }));
    vi.mocked(api.deleteRaidplanModel).mockReset();
});

describe("RaidplanModelsSection", () => {
    it("lists the models with preview, kind, height and directions in words", async () => {
        render();
        expect(await screen.findByText("boss-22917")).toBeInTheDocument();
        expect(screen.getByText(t("system.models.count", { count: 2 }))).toBeInTheDocument();
        const boss = row("boss-22917");
        expect(within(boss).getByRole("img").getAttribute("src")).toBe("/rp-model/boss-22917/0.png?v=111");
        expect(within(boss).getByText(t("system.models.kind.boss"))).toBeInTheDocument();
        expect(within(boss).getByText(t("system.models.height", { n: (12.5).toLocaleString("de-DE") }))).toBeInTheDocument();
        expect(within(boss).getByText(t("system.models.dirs", { count: 2 }))).toBeInTheDocument();
        expect(within(row("mob-23421")).getByText(t("system.models.dirs", { count: 1 }))).toBeInTheDocument();
        // the picker takes folders
        expect(fileInput().hasAttribute("webkitdirectory")).toBe(true);
        expect(fileInput().multiple).toBe(true);
    });

    it("says so when there are no models yet", async () => {
        vi.mocked(api.getRaidplanModelList).mockResolvedValue({ models: {} });
        render();
        expect(await screen.findByText(t("system.models.empty"))).toBeInTheDocument();
    });

    it("uploads each good folder, PNGs first and meta.json last, and skips a broken one", async () => {
        render();
        await screen.findByText("boss-22917");
        choose([...set("mob-1"), ...set("boss-7", { ...META, dirs: 0 }), picked("out/notes.txt", "x")]);
        expect(await screen.findByText(t("system.models.summary", { ok: 1, total: 2 }))).toBeInTheDocument();
        expect(vi.mocked(api.uploadRaidplanModelFile).mock.calls.map((c) => [c[0], c[2]])).toEqual([
            ["mob-1", "0.png"], ["mob-1", "1.png"], ["mob-1", "meta.json"],
        ]);
        // only the skipped folder is listed; the uploaded one folds away behind a disclosure
        const problems = screen.getByRole("list", { name: t("system.models.problemsLabel") });
        expect(within(problems).getAllByRole("listitem")).toHaveLength(1);
        const skipped = within(problems).getByText(t("system.models.resultSkipped", { reason: t("system.models.problem.badMeta") })).closest("li") as HTMLElement;
        expect(skipped).toHaveTextContent("boss-7");
        expect(skipped).toHaveClass("sy-model-bad");
        expect(screen.queryByText(t("system.models.resultOk"))).not.toBeInTheDocument();
        const done = screen.getByText(t("system.models.uploadedList", { count: 1 })).closest("details") as HTMLElement;
        expect(done.open).toBe(false);
        expect(done).toHaveTextContent("mob-1");
        // the list is fetched again
        await waitFor(() => expect(api.getRaidplanModelList).toHaveBeenCalledTimes(2));
    });

    it("stops a folder at the first refused file and reports it", async () => {
        vi.mocked(api.uploadRaidplanModelFile).mockImplementation((key, _blob, name) =>
            (name === "1.png" ? Promise.reject(Object.assign(new Error("nope"), { code: "too_large" })) : Promise.resolve({ ok: true, key, file: name, v: 1 })));
        render();
        await screen.findByText("boss-22917");
        choose(set("boss-3"));
        expect(await screen.findByText(t("system.models.resultFailed", { reason: `1.png: ${t("system.models.problem.tooLarge")}` }))).toBeInTheDocument();
        expect(vi.mocked(api.uploadRaidplanModelFile).mock.calls.map((c) => c[2])).toEqual(["0.png", "1.png"]);
        expect(screen.getByText(t("system.models.summary", { ok: 0, total: 1 }))).toBeInTheDocument();
        expect(api.getRaidplanModelList).toHaveBeenCalledTimes(1);
    });

    it("tells when the picked folder holds no model folder", async () => {
        render();
        await screen.findByText("boss-22917");
        choose([picked("out/readme.txt", "x")]);
        expect(await screen.findByText(t("system.models.none"))).toBeInTheDocument();
        expect(api.uploadRaidplanModelFile).not.toHaveBeenCalled();
    });

    it("deletes a model only after the confirmation", async () => {
        vi.mocked(api.deleteRaidplanModel).mockResolvedValue({ ok: true, removed: true });
        render();
        await screen.findByText("mob-23421");
        fireEvent.click(within(row("mob-23421")).getByRole("button", { name: t("system.models.remove") }));
        const dialog = await screen.findByRole("dialog");
        expect(dialog).toHaveTextContent(t("system.models.removeTitle", { key: "mob-23421" }));
        fireEvent.click(within(dialog).getByRole("button", { name: t("system.models.remove") }));
        await waitFor(() => expect(api.deleteRaidplanModel).toHaveBeenCalledWith("mob-23421"));
        expect(await screen.findByText(t("system.models.removed", { key: "mob-23421" }))).toBeInTheDocument();
    });
});
