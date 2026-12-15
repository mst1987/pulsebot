// "Event bearbeiten": the field "Fortsetzung von" — raid B continues raid A of
// the same lockout. The candidates load when the dialog opens, the field shows
// only with candidates or a value set, and PATCH /api/raids carries
// `continuationOf` only when it changed. Never when creating an event. The API is
// mocked at its transport (api/client).
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "../../../api/client";
import type { ContinuationCandidate, GameVersion, OwnEvent, RaidCreateContext } from "../../../api";
import { t } from "../../../i18n";
import { requireBackend } from "../../../test/backend";
import { renderPage } from "../../../test/render";
import { continuationLabel } from "../createHelpers";
import RaidCreateDialog from "../RaidCreateDialog";

vi.mock("../../../api/client", async (orig) => ({ ...(await orig<typeof import("../../../api/client")>()), get: vi.fn(), send: vi.fn() }));

const { publicVersions } = requireBackend("config/gameVersions");
const versions: GameVersion[] = publicVersions();

// Tuesday 16 December 2026, 19:45 in Berlin; A was the Monday before.
const TUESDAY = Math.floor(Date.UTC(2026, 11, 16, 18, 45) / 1000);
const MONDAY = TUESDAY - 86400;

const EDIT_EVENT: OwnEvent = {
    id: "b1", source: "eventhelper", guildId: "g1", categoryId: "c1", categoryName: "T6", channelId: "ch1", channelName: "bt-di-16-12",
    voiceChannelId: "", title: "BT Abend 2", description: "", leaderId: "u1", startTime: TUESDAY, durationMinutes: 180,
    versionId: "tbc", instanceIds: [], size: 25, composition: { tank: 3, healer: 6, melee: 0, ranged: 0 },
    compositionMax: { melee: null, ranged: null }, requiredBuffs: [], raidTemplateId: "", signupDeadline: 0,
    fairness: false, wishes: false, autoSuggest: false,
};

const A: ContinuationCandidate = { id: "a1", title: "BT", startTime: MONDAY, raidNo: 0 };
const A2: ContinuationCandidate = { id: "a2", title: "BT", startTime: MONDAY, raidNo: 2 };

function context(editEvent: OwnEvent | null): RaidCreateContext {
    return {
        defaults: { templateId: "", channelId: "ch1" },
        categoryTemplates: {},
        leaderId: "u1",
        leaderCandidates: [{ id: "u1", name: "Admin" }],
        channels: [{ id: "ch1", name: "bt-di-16-12", type: 0, typeLabel: "Text", category: "T6", parentId: "c1", isThread: false }],
        templates: [],
        reusableEvents: [],
        signupSources: { c1: "eventhelper" },
        categories: [{ id: "c1", name: "T6" }],
        raidTemplates: [],
        versions,
        defaultVersion: "tbc",
        editEvent,
    };
}

let candidates: ContinuationCandidate[];
let ctx: RaidCreateContext;

beforeEach(() => {
    candidates = [A, A2];
    ctx = context(EDIT_EVENT);
    vi.mocked(client.get).mockReset();
    vi.mocked(client.send).mockReset();
    vi.mocked(client.get).mockImplementation((path: string) => {
        if (path.startsWith("/api/raids/new")) return Promise.resolve(ctx);
        if (path === "/api/raids/continuation-candidates?id=b1") return Promise.resolve({ candidates });
        if (path.startsWith("/api/raids/channel-name?")) return Promise.resolve({ name: "bt-di-16-12", label: "", design: "" });
        return Promise.reject({ code: "not_mocked", message: path });
    });
    vi.mocked(client.send).mockResolvedValue({ id: "b1" });
});

async function open(editEventId = "b1") {
    const onCreated = vi.fn();
    renderPage(<RaidCreateDialog open sourceId="" editEventId={editEventId} userId="u1" onClose={() => {}} onCreated={onCreated} />);
    await screen.findByRole("list", { name: t("raidCreate.progress") });
    await waitFor(() => expect(screen.queryByText(t(editEventId ? "raidCreate.load.event" : "raidCreate.load.templates"))).not.toBeInTheDocument());
    return { onCreated };
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const select = () => screen.getByLabelText(new RegExp(`^${esc(t("raidCreate.termin.continuation"))}`)) as HTMLSelectElement;
const next = () => screen.getByRole("button", { name: new RegExp(`^${esc(t("raidCreate.footer.next", { step: "" }).trim())}`) });

async function save(user: ReturnType<typeof userEvent.setup>, onCreated: () => void) {
    while (!screen.queryByRole("button", { name: t("common.save") })) await user.click(next());
    await user.click(screen.getByRole("button", { name: t("common.save") }));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    const call = vi.mocked(client.send).mock.calls.find(([m, p]) => m === "PATCH" && p === "/api/raids");
    return call?.[2] as Record<string, unknown>;
}

describe("Event bearbeiten: Fortsetzung von", () => {
    it("loads the candidates on open and offers Keine plus each raid, with its raid number", async () => {
        await open();
        expect(client.get).toHaveBeenCalledWith("/api/raids/continuation-candidates?id=b1");
        const s = await waitFor(select);
        expect(s).toHaveValue("");
        const labels = [...s.options].map((o) => o.textContent);
        expect(labels[0]).toBe(t("raidCreate.termin.continuationNone"));
        expect(labels).toContain(continuationLabel(A, (n) => t("raidCreate.termin.continuationRaid", { n })));
        expect(labels.some((l) => l?.endsWith(t("raidCreate.termin.continuationRaid", { n: 2 })))).toBe(true);
    });

    it("sends the picked raid as continuationOf", async () => {
        const user = userEvent.setup();
        const { onCreated } = await open();
        await user.selectOptions(await waitFor(select), "a1");
        const body = await save(user, onCreated);
        expect(body).toMatchObject({ id: "b1", continuationOf: "a1" });
    });

    it("leaves continuationOf out when it did not change", async () => {
        const user = userEvent.setup();
        ctx = context({ ...EDIT_EVENT, continuationOf: "a1" });
        const { onCreated } = await open();
        expect(await waitFor(select)).toHaveValue("a1");
        const body = await save(user, onCreated);
        expect(body).not.toHaveProperty("continuationOf");
    });

    it("sends an empty string to remove it", async () => {
        const user = userEvent.setup();
        ctx = context({ ...EDIT_EVENT, continuationOf: "a1" });
        const { onCreated } = await open();
        await user.selectOptions(await waitFor(select), "");
        const body = await save(user, onCreated);
        expect(body).toMatchObject({ continuationOf: "" });
    });

    it("keeps a set value that is no longer a candidate, so it can be removed", async () => {
        candidates = [];
        ctx = context({ ...EDIT_EVENT, continuationOf: "gone1" });
        await open();
        const s = await waitFor(select);
        expect(s).toHaveValue("gone1");
        expect([...s.options].map((o) => o.textContent)).toContain(t("raidCreate.termin.continuationGone"));
    });

    it("hides the field without candidates and without a value", async () => {
        candidates = [];
        await open();
        await waitFor(() => expect(client.get).toHaveBeenCalledWith("/api/raids/continuation-candidates?id=b1"));
        expect(screen.queryByLabelText(new RegExp(`^${esc(t("raidCreate.termin.continuation"))}`))).not.toBeInTheDocument();
    });

    it("hides the field when the candidates fail to load", async () => {
        vi.mocked(client.get).mockImplementation((path: string) => (path.startsWith("/api/raids/new")
            ? Promise.resolve(ctx)
            : Promise.reject({ code: "invalid_continuation", message: "kaputt" })));
        await open();
        expect(screen.queryByLabelText(new RegExp(`^${esc(t("raidCreate.termin.continuation"))}`))).not.toBeInTheDocument();
    });

    it("shows the server's notice after saving as a hint, not as an error", async () => {
        const notice = "Fortsetzung von BT passt nicht mehr und wirkt nicht: andere Raid-ID";
        vi.mocked(client.send).mockResolvedValue({ id: "b1", notice });
        const user = userEvent.setup();
        ctx = context({ ...EDIT_EVENT, continuationOf: "a1" });
        const { onCreated } = await open();
        await save(user, onCreated);
        const hint = await screen.findByText(notice);
        expect(hint.closest(".toast")).toHaveClass("toast-warn");
        expect(screen.getByText(t("raidCreate.toast.saved")).closest(".toast")).toHaveClass("toast-ok");
    });

    it("shows no hint when the notice is null", async () => {
        vi.mocked(client.send).mockResolvedValue({ id: "b1", notice: null });
        const user = userEvent.setup();
        const { onCreated } = await open();
        await save(user, onCreated);
        await screen.findByText(t("raidCreate.toast.saved"));
        expect(document.querySelector(".toast-warn")).toBeNull();
        expect(document.querySelectorAll(".toast")).toHaveLength(1);
    });

    it("never asks for candidates when creating an event", async () => {
        ctx = context(null);
        await open("");
        expect(vi.mocked(client.get).mock.calls.some(([p]) => String(p).includes("continuation-candidates"))).toBe(false);
    });
});
