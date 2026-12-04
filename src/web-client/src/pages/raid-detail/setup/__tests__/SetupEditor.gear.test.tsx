// The character window in the raider panel (raider/Paperdoll) and "Namen korrigieren" from there
// (RenameCharacter): what each answer of the armory shows, who may rename, and
// that a rename fetches the setup again. The API is mocked at its transport.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "../../../../api/client";
import type { SetupEditorData, SetupGear } from "../../../../api";
import type { RaidCtx } from "../../meta";
import { t } from "../../../../i18n";
import { renderPage } from "../../../../test/render";
import { raiderAnswer, EVENT_ID, editorData, setupCtx } from "../../../../test/fixtures/setupEditor";
import SetupEditor from "../SetupEditor";

vi.mock("../../../../api/client", async (orig) => ({ ...(await orig<typeof import("../../../../api/client")>()), get: vi.fn(), send: vi.fn() }));

const ORGA = { id: "o", name: "Orga", isAdmin: false, isOrga: true, access: { raids: { read: true, write: true }, roster: { read: true, write: true } } } as unknown as RaidCtx["user"];

const item = (slot: string, name: string, over = {}) => ({ slot, itemId: 1, name, quality: "EPIC", level: 70, enchants: [], enchantIds: [], sockets: [], iconUrl: "https://x/i.jpg", ...over });
function gearOf(character: string, over: Partial<SetupGear> = {}): SetupGear {
    return {
        userId: "u", character, versionId: "tbc", profileKey: character.toLowerCase(), state: "found", armoryUrl: "https://armory.test/x", wowheadPath: "tbc",
        summary: { name: character, realm: "", level: 70, itemLevel: 115, lastLogin: null, guild: "", className: "warrior" },
        gear: [item("HEAD", "Kriegshelm"), item("NECK", "Unbekannte Kette", { iconUrl: "" })], stats: { health: 9000, dodge: 12.5 }, statsFrom: "sheet", ...over,
    };
}

let gear: (character: string) => SetupGear | Promise<never>;
let page: SetupEditorData;
let nr = 0;

beforeEach(() => {
    page = editorData();
    vi.mocked(client.send).mockReset();
    vi.mocked(client.get).mockReset();
    vi.mocked(client.get).mockImplementation((path: string) => {
        const url = new URL(path, "http://x");
        if (url.pathname === "/api/raids/setup") return Promise.resolve(page);
        if (url.pathname === "/api/raids/setup/gear") return Promise.resolve(gear(url.searchParams.get("character") || ""));
        if (url.pathname === "/api/raids/setup/history") return Promise.resolve(raiderAnswer(path));
        if (url.pathname === "/api/characters/one") {
            return Promise.resolve({
                owner: "Bru", lastName: false, classes: [{ id: "warrior", label: "Krieger", color: "#c69b6d", icon: "x", specs: [] }],
                character: { key: "bruno", name: "Bruno", versionId: "tbc", realm: "", className: "warrior", source: "manual", armory: null, armoryUrl: "", specs: [], claimedBy: [] },
            });
        }
        if (url.pathname === "/api/characters/armory") return Promise.resolve({ state: "found", name: "Brûno", realm: "", level: 70, itemLevel: 115, guild: "Pulse", className: "warrior", armoryUrl: "" });
        return Promise.reject({ code: "not_mocked", message: path });
    });
    vi.mocked(client.send).mockResolvedValue({ editors: [], version: 3, confirmations: {}, activity: [] });
});

/** The panel of a raider, opened by a click; each test has its own event, so nothing remembered from another shows. */
async function open(character: string, user: RaidCtx["user"] = ORGA, over: Partial<RaidCtx> = {}) {
    const id = `${EVENT_ID}-${++nr}`;
    const ctx = setupCtx({ user, ...over });
    renderPage(<SetupEditor ctx={ctx} raidId={id} />);
    const u = userEvent.setup();
    const line = (await screen.findAllByText(character)).map((e) => e.closest<HTMLElement>("[data-user]")).find(Boolean) as HTMLElement;
    await u.click(line);
    const block = screen.getByRole("region", { name: t("setup.gear.title") });
    await waitFor(() => expect(block).toHaveAttribute("aria-busy", "false"));
    return { u, block, id };
}

describe("the raider panel's gear", () => {
    it("shows item level, the items with their Wowhead links and the numbers of the role", async () => {
        gear = (c) => gearOf(c);
        const { block, id } = await open("Bruno");
        expect(vi.mocked(client.get)).toHaveBeenCalledWith(`/api/raids/setup/gear?event=${id}&user=u-tank&character=Bruno&spec=warrior-protection`);
        expect(within(block).getByText("115")).toBeInTheDocument();
        expect(within(block).getByRole("link", { name: /Kriegshelm/ })).toHaveAttribute("href", expect.stringContaining("wowhead.com/tbc/item=1"));
        // an item Wowhead does not know has no link, only our own tooltip
        expect(within(block).getByRole("img", { name: /Unbekannte Kette/ })).toBeInTheDocument();
        expect(within(block).getByText(t("setup.gear.stat.dodge")).nextSibling).toHaveTextContent("12,5 %");
        expect(within(block).getByRole("link", { name: t("setup.gear.armory") })).toHaveAttribute("href", "https://armory.test/x");
    });

    it("says when the character is not in the armory, with the way out for the orga only", async () => {
        gear = (c) => gearOf(c, { state: "not_found", gear: [], stats: {}, summary: null });
        const { block } = await open("Bruno");
        expect(within(block).getByText(t("setup.gear.notFound", { character: "Bruno" }))).toBeInTheDocument();
        expect(within(block).getByRole("button", { name: t("setup.gear.rename") })).toBeInTheDocument();
        expect(within(block).queryByRole("link")).not.toBeInTheDocument();
    });

    it("offers no rename without write access to the roster, nor for a character outside the profile", async () => {
        gear = (c) => gearOf(c, { state: "not_found", gear: [], summary: null, profileKey: c === "Ignis" ? "" : "bruno" });
        const reader = { ...ORGA, access: { raids: { read: true, write: true } } } as unknown as RaidCtx["user"];
        await open("Bruno", reader);
        expect(screen.queryByRole("button", { name: t("setup.gear.rename") })).not.toBeInTheDocument();
    });

    it("points to the signup for a character that is not in the profile", async () => {
        gear = (c) => gearOf(c, { state: "not_found", gear: [], summary: null, profileKey: "" });
        const { block } = await open("Ignis");
        expect(block).toHaveTextContent(t("setup.gear.notInProfile"));
        expect(within(block).queryByRole("button", { name: t("setup.gear.rename") })).not.toBeInTheDocument();
        // the pencil beside the name keeps its place, but there is no profile to change
        expect(screen.getByRole("button", { name: t("setup.gear.rename") })).toBeDisabled();
    });

    it("warns when the armory's character has another class", async () => {
        gear = (c) => gearOf(c, { summary: { ...gearOf(c).summary!, className: "Mage" } });
        await open("Bruno");
        expect(screen.getByText(/In der Armory:/)).toBeInTheDocument();
    });

    it("asks again after a silent armory", async () => {
        gear = (c) => gearOf(c, { state: "unavailable", gear: [], summary: null });
        const { u, block } = await open("Bruno");
        expect(within(block).getByText(t("setup.gear.unavailable"))).toBeInTheDocument();
        gear = (c) => gearOf(c);
        await u.click(within(block).getByRole("button", { name: t("setup.gear.retry") }));
        expect(await within(block).findByText("115")).toBeInTheDocument();
    });

    it("keeps quiet where no armory is set up", async () => {
        gear = (c) => gearOf(c, { state: "not_configured", gear: [], stats: {}, summary: null });
        const { block } = await open("Bruno");
        expect(within(block).getByText(t("setup.gear.notConfigured"))).toBeInTheDocument();
    });
});

describe("correcting the name", () => {
    it("has its pencil beside the name, for a character the armory knows too", async () => {
        gear = (c) => gearOf(c);
        const { u, block } = await open("Bruno");
        const pencil = screen.getByRole("button", { name: t("setup.gear.rename") });
        expect(block).not.toContainElement(pencil);
        expect(pencil.parentElement).toHaveTextContent(/^Bruno/);
        await u.click(pencil);
        expect(await screen.findByLabelText(t("profile.edit.armoryField"))).toBeInTheDocument();
    });

    it("takes the character behind a pasted link over and fetches the setup again", async () => {
        gear = (c) => gearOf(c, { state: "not_found", gear: [], summary: null });
        const onChanged = vi.fn();
        const { u, block } = await open("Bruno", ORGA, { onChanged });
        vi.mocked(client.send).mockImplementation((_m: string, path: string) => (path === "/api/characters/edit"
            ? Promise.resolve({ key: "brûno", renamed: { fromName: "Bruno", toName: "Brûno" }, moved: { rosters: 0, assignments: 0, signups: 1, guildBank: 0, availability: 0, setups: 1 }, raider: {} })
            : Promise.resolve({ editors: [], version: 3, confirmations: {}, activity: [] })));
        await u.click(within(block).getByRole("button", { name: t("setup.gear.rename") }));
        const field = await screen.findByLabelText(t("profile.edit.armoryField"));
        await u.type(field, "https://armory.test/character/eu/thunderstrike/bruno{Enter}");
        const before = vi.mocked(client.get).mock.calls.filter(([p]) => p.startsWith("/api/raids/setup?")).length;
        await u.click(await screen.findByRole("button", { name: t("profile.edit.pick") }));
        await waitFor(() => expect(onChanged).toHaveBeenCalledWith(expect.stringContaining("Brûno")));
        expect(vi.mocked(client.send)).toHaveBeenCalledWith("POST", "/api/characters/edit", { userId: "u-tank", key: "bruno", fromArmory: "https://armory.test/character/eu/thunderstrike/bruno" });
        expect(onChanged.mock.calls[0][0]).toContain("1 Setup");
        expect(vi.mocked(client.get).mock.calls.filter(([p]) => p.startsWith("/api/raids/setup?")).length).toBe(before + 1);
        expect(screen.queryByLabelText(t("profile.edit.armoryField"))).not.toBeInTheDocument();
    });

    it("asks for the gear again when only the realm was wrong", async () => {
        gear = (c) => gearOf(c, { state: "not_found", gear: [], summary: null });
        const { u, block } = await open("Bruno");
        vi.mocked(client.send).mockImplementation((_m: string, path: string) => (path === "/api/characters/edit"
            ? Promise.resolve({ key: "bruno", renamed: null, moved: null, raider: {} })
            : Promise.resolve({ editors: [], version: 3, confirmations: {}, activity: [] })));
        await u.click(within(block).getByRole("button", { name: t("setup.gear.rename") }));
        await u.type(await screen.findByLabelText(t("profile.edit.armoryField")), "https://armory.test/character/eu/spineshatter/bruno{Enter}");
        const pick = await screen.findByRole("button", { name: t("profile.edit.pick") });
        gear = (c) => gearOf(c);
        await u.click(pick);
        expect(await screen.findByText("115")).toBeInTheDocument();
    });
});
