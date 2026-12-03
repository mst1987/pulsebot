// "Anmeldung bearbeiten" from the signup list of the raid page: a click on a
// raider opens the player dialog, its button the same dialog the setup editor
// has — one character out of the signup, or the whole signup. Only for who may
// manage the raid.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "../../../api/client";
import type { EventSignupEntry, SessionUser, SetupSignupEdit } from "../../../api";
import { t } from "../../../i18n";
import { adminUser, renderPage } from "../../../test/render";
import { OWN_ID, raidDetail } from "../../../test/fixtures/raidDetail";
import RaidDetailPage from "../RaidDetailPage";

vi.mock("../../../api/client", async (orig) => ({ ...(await orig<typeof import("../../../api/client")>()), get: vi.fn(), send: vi.fn() }));

const ENTRY: EventSignupEntry = {
    userId: "u1", name: "zibbo_dc", at: 0, characters: [], status: "signed", character: "Zibbo", className: "Shaman", classColor: "#0070dd",
    spec: "Shaman-Enhancement", specLabel: "Verstärkung", specIcon: "", role: "melee", canAlso: [], comment: "",
};
const option = (character: string, classId: string, spec: string) => ({
    character, key: character.toLowerCase(), classId, classLabel: classId, classColor: "", classIcon: "", inProfile: true,
    specs: [{ key: spec, label: spec, icon: "", role: "melee" as const, inProfile: true, gear: "" }],
});
const BOTH: SetupSignupEdit = {
    userId: "u1", status: "signed",
    characters: [{ character: "Zibbo", spec: "Shaman-Enhancement", status: "signed" }, { character: "Zibbowar", spec: "Warrior-Arms", status: "signed" }],
    statuses: ["signed", "tentative", "late", "bench", "absence"],
    options: [option("Zibbo", "Shaman", "Shaman-Enhancement"), option("Zibbowar", "Warrior", "Warrior-Arms")],
    classes: [],
};
let edit: SetupSignupEdit;

beforeEach(() => {
    edit = BOTH;
    vi.mocked(client.get).mockImplementation((path: string) => {
        if (path.startsWith("/api/raids/detail?")) return Promise.resolve(raidDetail({ ownSignups: [ENTRY] }));
        if (path.startsWith("/api/raids/setup/signup?")) return Promise.resolve(edit);
        return Promise.reject({ code: "not_mocked", message: path });
    });
    vi.mocked(client.send).mockReset().mockResolvedValue({ message: "erledigt" });
});

async function openRaider(user: ReturnType<typeof userEvent.setup>, who: SessionUser = adminUser()) {
    renderPage(<RaidDetailPage />, { route: `/raids/detail?event=${OWN_ID}&tab=roster`, user: who });
    await user.click(await screen.findByRole("button", { name: /Zibbo/ }));
}
const editButton = () => screen.queryByRole("button", { name: t("raidModals.player.editSignup") });
const removed = () => vi.mocked(client.send).mock.calls.filter(([m, p]) => m === "DELETE" && p === "/api/raids/setup/signup").map(([, , b]) => b);

describe("Anmeldung bearbeiten from the signup list", () => {
    it("takes the shown character out; the dialog goes on with the one that is left", async () => {
        const user = userEvent.setup();
        await openRaider(user);
        await user.click(editButton()!);
        const dlg = (await screen.findByText(t("setup.signupEdit.signedWith"))).closest("dialog")!;
        await user.click(within(dlg).getByRole("button", { name: t("setup.signupEdit.removeChar", { character: "Zibbo" }) }));
        const ask = (await screen.findByText(t("setup.signupEdit.removeCharTitle", { character: "Zibbo" }))).closest("dialog")!;
        expect(within(ask).getByText(t("setup.signupEdit.removeCharText", { character: "Zibbo" }))).toBeInTheDocument();
        edit = { ...BOTH, characters: [BOTH.characters[1]] };
        await user.click(within(ask).getByRole("button", { name: t("common.remove") }));
        await waitFor(() => expect(removed()).toEqual([{ event: OWN_ID, userId: "u1", character: "Zibbo" }]));
        expect(await within(dlg).findByText("Zibbowar", { selector: ".dlg-title" })).toBeInTheDocument();
        expect(within(dlg).queryByText(t("setup.signupEdit.signedWith"))).toBeNull();
    });

    it("removes the whole signup and closes", async () => {
        const user = userEvent.setup();
        await openRaider(user);
        await user.click(editButton()!);
        await user.click(await screen.findByRole("button", { name: t("setup.signupEdit.remove") }));
        const ask = (await screen.findByText(t("setup.signupEdit.removeTitle", { character: "Zibbo" }))).closest("dialog")!;
        await user.click(within(ask).getByRole("button", { name: t("setup.signupEdit.remove") }));
        await waitFor(() => expect(removed()).toEqual([{ event: OWN_ID, userId: "u1" }]));
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    });

    it("is not offered to somebody who may only read", async () => {
        const user = userEvent.setup();
        await openRaider(user, adminUser({ isAdmin: false, isOrga: true, access: { raids: "read" } }));
        expect(screen.getByRole("dialog")).toBeInTheDocument();
        expect(editButton()).toBeNull();
    });
});
