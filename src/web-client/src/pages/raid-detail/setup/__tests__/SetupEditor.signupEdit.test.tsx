// "Anmeldung bearbeiten" in the setup editor (#521): the pencil on a raider (and
// a right click) opens the dialog, the orga changes status and spec, the answer
// redraws the editor — the raider stays on their place with the new spec. The
// API is mocked at its transport (api/client), so the tests also pin the requests.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "../../../../api/client";
import type { SetupEditorData, SetupSignupEdit } from "../../../../api";
import { t } from "../../../../i18n";
import { SIGNUP_STATUS } from "../../../../lib/signups/status";
import { specLabel } from "../../../../lib/wow/wowNames";
import { inLang } from "../../../../test/i18n";
import { renderPage } from "../../../../test/render";
import { raiderAnswer, EVENT_ID, MAGE, PRIEST, ROGUE, TANK, editorData, person, setupCtx } from "../../../../test/fixtures/setupEditor";
import SetupEditor from "../SetupEditor";

vi.mock("../../../../api/client", async (orig) => ({ ...(await orig<typeof import("../../../../api/client")>()), get: vi.fn(), send: vi.fn() }));

/** Signed up as "Bank", waiting in "Angemeldet". */
const WAITER = person("u-wait", "Wartebank", { status: "bench" });

const spec = (key: string, label: string, role: "healer" | "ranged" | "melee" | "tank", inProfile: boolean) => ({ key, label, icon: "", role, inProfile, gear: "" });

/** What GET /api/raids/setup/signup answers for Ignis: fire in the profile, arcane and frost not. */
const IGNIS_EDIT: SetupSignupEdit = {
    userId: MAGE.userId,
    status: "signed",
    characters: [{ character: "Ignis", spec: "Mage-Fire", status: "signed" }],
    statuses: ["signed", "tentative", "late", "bench", "absence"],
    options: [{
        character: "Ignis", key: "ignis", classId: "Mage", classLabel: "Magier", classColor: "#3fc7eb", classIcon: "", inProfile: true,
        specs: [spec("Mage-Fire", "Feuer", "ranged", true), spec("Mage-Arcane", "Arkan", "ranged", false), spec("Mage-Frost", "Frost", "ranged", false)],
    }],
    classes: [
        { id: "Mage", label: "Magier", color: "#3fc7eb", icon: "", specs: [{ key: "Mage-Arcane", label: "Arkan", icon: "", role: "ranged" }, { key: "Mage-Fire", label: "Feuer", icon: "", role: "ranged" }, { key: "Mage-Frost", label: "Frost", icon: "", role: "ranged" }] },
        { id: "Priest", label: "Priester", color: "#ffffff", icon: "", specs: [{ key: "Priest-Discipline", label: "Disziplin", icon: "", role: "healer" }, { key: "Priest-Holy", label: "Heilig", icon: "", role: "healer" }, { key: "Priest-Shadow", label: "Schatten", icon: "", role: "ranged" }] },
    ],
};

let page: SetupEditorData;
let edit: SetupSignupEdit;

function withPool(people: Partial<Record<string, Partial<typeof MAGE>>> = {}): SetupEditorData {
    const p = (x: typeof MAGE) => ({ ...x, ...(people[x.userId] || {}) });
    return editorData({}, {
        groups: [
            { index: 1, slots: [{ ...p(TANK), pos: 1 }, { ...p(MAGE), pos: 2 }] },
            { index: 2, slots: [{ ...p(PRIEST), pos: 1 }] },
        ],
        bench: [p(ROGUE)],
        pool: [p(WAITER)],
    });
}

beforeEach(() => {
    page = withPool();
    edit = IGNIS_EDIT;
    vi.mocked(client.get).mockImplementation((path: string) => Promise.resolve(path.startsWith("/api/raids/setup/signup") ? edit : raiderAnswer(path) ?? page));
    vi.mocked(client.send).mockImplementation(() => Promise.resolve(page));
});

async function show() {
    renderPage(<SetupEditor ctx={setupCtx()} />);
    await screen.findByRole("region", { name: t("setup.group.title", { index: 1 }) });
}

function slot(character: string): HTMLElement {
    const el = screen.getAllByText(character).map((e) => e.closest<HTMLElement>("[data-user]")).find(Boolean);
    if (!el) throw new Error(`no slot for ${character}`);
    return el;
}

const dialog = () => screen.getByRole("dialog");
const calls = (method: string, path: string) => vi.mocked(client.send).mock.calls.filter(([m, p]) => m === method && p === path);

describe("Anmeldung bearbeiten", () => {
    const TWO: SetupSignupEdit = {
        ...IGNIS_EDIT,
        characters: [{ character: "Ignis", spec: "Mage-Fire", status: "signed" }, { character: "Lichtblick", spec: "Priest-Holy", status: "signed" }],
        options: [...IGNIS_EDIT.options, { character: "Lichtblick", key: "lichtblick", classId: "Priest", classLabel: "Priester", classColor: "#ffffff", classIcon: "", inProfile: true, specs: [spec("Priest-Holy", "Heilig", "healer", true)] }],
    };
    const openIgnis = async (user: ReturnType<typeof userEvent.setup>) => {
        await show();
        await user.pointer({ keys: "[MouseRight]", target: slot("Ignis") });
        await user.click(await screen.findByRole("menuitem", { name: t("setup.slotMenu.edit") }));
        await within(dialog()).findByRole("radiogroup", { name: t("setup.signupEdit.status") });
    };
    /** The question on top of the dialog. */
    const question = async (title: string) => (await screen.findByText(title)).closest("dialog") as HTMLElement;

    it("takes one of two characters out after asking, the dialog stays on what is left", async () => {
        const user = userEvent.setup();
        edit = TWO;
        await openIgnis(user);
        const edited = dialog();
        await user.click(within(edited).getByRole("button", { name: t("setup.signupEdit.removeChar", { character: "Lichtblick" }) }));
        const ask = await question(t("setup.signupEdit.removeCharTitle", { character: "Lichtblick" }));
        expect(calls("DELETE", "/api/raids/setup/signup")).toHaveLength(0);
        edit = IGNIS_EDIT;
        await user.click(within(ask).getByRole("button", { name: t("common.remove") }));
        await waitFor(() => expect(calls("DELETE", "/api/raids/setup/signup")).toHaveLength(1));
        expect(calls("DELETE", "/api/raids/setup/signup")[0][2]).toEqual({ event: EVENT_ID, userId: MAGE.userId, character: "Lichtblick" });
        // one character left: no list any more, the last one goes only with the signup
        await waitFor(() => expect(within(edited).queryByText(t("setup.signupEdit.signedWith"))).not.toBeInTheDocument());
        expect(edited).toBeInTheDocument();
    });

    it("removes the whole signup after asking and closes", async () => {
        const user = userEvent.setup();
        await openIgnis(user);
        expect(within(dialog()).queryByText(t("setup.signupEdit.signedWith"))).not.toBeInTheDocument();
        await user.click(within(dialog()).getByRole("button", { name: t("setup.signupEdit.remove") }));
        const ask = await question(t("setup.signupEdit.removeTitle", { character: "Ignis" }));
        await user.click(within(ask).getByRole("button", { name: t("setup.signupEdit.remove") }));
        await waitFor(() => expect(calls("DELETE", "/api/raids/setup/signup")).toHaveLength(1));
        expect(calls("DELETE", "/api/raids/setup/signup")[0][2]).toEqual({ event: EVENT_ID, userId: MAGE.userId });
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    });

    it("removes nothing when the question is cancelled, and says why a removal failed", async () => {
        const user = userEvent.setup();
        await openIgnis(user);
        const edited = dialog();
        await user.click(within(edited).getByRole("button", { name: t("setup.signupEdit.remove") }));
        await user.click(within(await question(t("setup.signupEdit.removeTitle", { character: "Ignis" }))).getByRole("button", { name: t("common.cancel") }));
        expect(calls("DELETE", "/api/raids/setup/signup")).toHaveLength(0);
        vi.mocked(client.send).mockImplementation((method: string) => (method === "DELETE" ? Promise.reject(new Error("Geht gerade nicht.")) : Promise.resolve(page)));
        await user.click(within(edited).getByRole("button", { name: t("setup.signupEdit.remove") }));
        await user.click(within(await question(t("setup.signupEdit.removeTitle", { character: "Ignis" }))).getByRole("button", { name: t("setup.signupEdit.remove") }));
        expect(await within(edited).findByRole("alert")).toHaveTextContent("Geht gerade nicht.");
    });

    it("changes status and spec of a placed raider — the answer keeps Ignis on the place, now as frost", async () => {
        const user = userEvent.setup();
        await show();
        await user.click(slot("Ignis"));
        await user.click(within(screen.getByRole("complementary", { name: t("setup.person.tip.aria") })).getByRole("button", { name: new RegExp(t("setup.signupEdit.short")) }));
        await within(dialog()).findByRole("radio", { name: SIGNUP_STATUS.late.label });
        expect(client.get).toHaveBeenCalledWith(`/api/raids/setup/signup?event=${EVENT_ID}&user=${MAGE.userId}`);
        const save = within(dialog()).getByRole("button", { name: t("common.save") });
        expect(save).toBeDisabled();

        // a spec the profile does not list is offered too — dashed, and named in one line once picked
        const frost = within(dialog()).getByRole("radio", { name: specLabel("Mage-Frost", "Frost") });
        expect(frost).toHaveClass("se-edit-off");
        await user.click(within(dialog()).getByRole("radio", { name: SIGNUP_STATUS.late.label }));
        await user.click(frost);
        expect(within(dialog()).getByText(t("setup.signupEdit.notInProfileHint", { spec: specLabel("Mage-Frost", "Frost"), character: "Ignis" }))).toBeInTheDocument();

        page = withPool({ [MAGE.userId]: { spec: "Mage-Frost", specLabel: "Frost", status: "late" } });
        await user.click(save);
        await waitFor(() => expect(calls("PUT", "/api/raids/setup/signup")).toHaveLength(1));
        expect(calls("PUT", "/api/raids/setup/signup")[0][2]).toEqual({ event: EVENT_ID, userId: MAGE.userId, status: "late", from: "Ignis", character: "Ignis", spec: "Mage-Frost" });
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
        const group1 = screen.getByRole("region", { name: t("setup.group.title", { index: 1 }) });
        expect(within(group1).getByText("Ignis").closest("[data-user]")).toHaveTextContent(specLabel("Mage-Frost", "Frost"));
    });

    it("opens from the right-click menu in 'Angemeldet' too; signing off hides character and spec", async () => {
        const user = userEvent.setup();
        edit = { ...IGNIS_EDIT, userId: WAITER.userId, status: "bench", characters: [{ character: "Wartebank", spec: "Mage-Fire", status: "bench" }], options: [{ ...IGNIS_EDIT.options[0], character: "Wartebank", key: "wartebank" }] };
        await show();
        await user.pointer({ keys: "[MouseRight]", target: slot("Wartebank") });
        await user.click(await screen.findByRole("menuitem", { name: t("setup.slotMenu.edit") }));
        const signed = await within(dialog()).findByRole("radio", { name: SIGNUP_STATUS.bench.label });
        expect(signed).toHaveAttribute("aria-checked", "true");
        expect(within(dialog()).getByRole("radiogroup", { name: t("setup.signupEdit.spec") })).toBeInTheDocument();
        await user.click(within(dialog()).getByRole("radio", { name: SIGNUP_STATUS.absence.label }));
        expect(within(dialog()).queryByRole("radiogroup", { name: t("setup.signupEdit.spec") })).not.toBeInTheDocument();
        expect(within(dialog()).getByText(t("setup.signupEdit.absenceHint"))).toBeInTheDocument();
        await user.click(within(dialog()).getByRole("button", { name: t("common.save") }));
        await waitFor(() => expect(calls("PUT", "/api/raids/setup/signup")).toHaveLength(1));
        expect(calls("PUT", "/api/raids/setup/signup")[0][2]).toEqual({ event: EVENT_ID, userId: WAITER.userId, status: "absence", from: "Wartebank" });
    });

    it("keeps the dialog open with the server's reason when the save is refused", async () => {
        const user = userEvent.setup();
        await show();
        vi.mocked(client.send).mockImplementation((method: string, path: string) => (method === "PUT" && path === "/api/raids/setup/signup"
            ? Promise.reject(Object.assign(new Error("Diese Spezialisierung passt nicht."), { status: 400, code: "spec" }))
            : Promise.resolve(page)));
        await user.click(slot("Ignis"));
        await user.click(within(screen.getByRole("complementary", { name: t("setup.person.tip.aria") })).getByRole("button", { name: new RegExp(t("setup.signupEdit.short")) }));
        await user.click(await within(dialog()).findByRole("radio", { name: SIGNUP_STATUS.tentative.label }));
        await user.click(within(dialog()).getByRole("button", { name: t("common.save") }));
        expect(await within(dialog()).findByRole("alert")).toHaveTextContent("Diese Spezialisierung passt nicht.");
    });

    it("puts another character of another class on the place (Anderer Charakter)", async () => {
        const user = userEvent.setup();
        await show();
        await user.click(slot("Ignis"));
        await user.click(within(screen.getByRole("complementary", { name: t("setup.person.tip.aria") })).getByRole("button", { name: new RegExp(t("setup.signupEdit.short")) }));
        await user.click(await within(dialog()).findByRole("radio", { name: t("setup.signupEdit.other") }));
        const save = within(dialog()).getByRole("button", { name: t("common.save") });
        // the class of the current character is preset, the name is missing
        expect(within(dialog()).getByRole("radio", { name: "Magier" })).toHaveAttribute("aria-checked", "true");
        expect(save).toBeDisabled();
        const name = within(dialog()).getByLabelText(t("setup.signupEdit.otherName"));
        // a character the dialog already offers is picked above, not typed
        await user.type(name, "ignis");
        expect(within(dialog()).getByText(t("setup.signupEdit.otherTaken"))).toBeInTheDocument();
        expect(save).toBeDisabled();
        await user.clear(name);
        await user.type(name, "Lichtblick");
        await user.click(within(dialog()).getByRole("radio", { name: "Priester" }));
        expect(within(dialog()).getByText(t("setup.signupEdit.otherHint"))).toBeInTheDocument();
        await user.click(within(dialog()).getByRole("radio", { name: specLabel("Priest-Holy", "Heilig") }));
        expect(save).toBeEnabled();

        page = withPool({ [MAGE.userId]: { character: "Lichtblick", spec: "Priest-Holy", specLabel: "Heilig", role: "healer" } });
        await user.click(save);
        await waitFor(() => expect(calls("PUT", "/api/raids/setup/signup")).toHaveLength(1));
        expect(calls("PUT", "/api/raids/setup/signup")[0][2]).toEqual({ event: EVENT_ID, userId: MAGE.userId, status: "signed", from: "Ignis", character: "Lichtblick", spec: "Priest-Holy", className: "Priest" });
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
        const group1 = screen.getByRole("region", { name: t("setup.group.title", { index: 1 }) });
        expect(within(group1).getByText("Lichtblick").closest("[data-user]")).toHaveTextContent(specLabel("Priest-Holy", "Heilig"));
    });

    it("has English words", async () => {
        expect(await inLang("en", () => t("setup.signupEdit.open"))).toBe("Edit signup …");
        expect(await inLang("en", () => t("setup.signupEdit.notInProfile"))).toBe("not in profile");
        expect(await inLang("en", () => t("setup.signupEdit.other"))).toBe("Other character …");
    });
});
