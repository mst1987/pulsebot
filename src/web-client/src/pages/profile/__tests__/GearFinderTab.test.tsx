// "Mein Profil" > "Gear Finder" (WoW Forever only): the picker, the states before
// a comparison (no data, not Forever, sheet not found) and the answer sentence.
// The math is tested in lib/gearfinder/__tests__; here only what is on screen.
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../../../api";
import type { GameClass, GearFinderEquipped, GearFinderItem, ProfileCharacter } from "../../../api";
import { t } from "../../../i18n";
import { renderPage } from "../../../test/render";
import GearFinderTab from "../gearfinder/GearFinderTab";

vi.mock("../../../api", async (orig) => ({
    ...(await orig<typeof import("../../../api")>()),
    getGearFinderItems: vi.fn(),
    getGearFinderEquipped: vi.fn(),
}));

const WARRIOR: GameClass = { id: "Warrior", label: "Krieger", color: "#c79c6e", icon: "classicon_warrior", specs: [] };
const MAGE: GameClass = { id: "Mage", label: "Magier", color: "#69ccf0", icon: "classicon_mage", specs: [] };

function character(over: Partial<ProfileCharacter>): ProfileCharacter {
    return {
        key: "forever~tank one", name: "Tank One", versionId: "forever", realm: "", className: "Warrior", source: "manual",
        armory: null, armoryUrl: "", specs: [], canOfftank: false, canHeal: false,
        suggested: { canOfftank: true, canHeal: false }, possible: { canOfftank: true, canHeal: false }, claimedBy: [],
        ...over,
    };
}
const TANK = character({});
const MAGE_CHAR = character({ key: "forever~frost bite", name: "Frost Bite", className: "Mage" });
const classOf = (c: ProfileCharacter) => (c.className === "Mage" ? MAGE : WARRIOR);

function item(id: number, slot: string, stats: Record<string, number>): GearFinderItem {
    return { id, name: { en: `Item ${id}`, de: `Gegenstand ${id}` }, slot, cls: 4, sub: 4, ilvl: 60, q: 3, stats, armor: 0, weapon: null, effects: [] };
}
const WORN_HEAD = item(1, "head", { stamina: 10 });
const BETTER_HEAD = item(2, "head", { stamina: 30, defense_skill: 10 });

function equipped(over: Partial<GearFinderEquipped> = {}): GearFinderEquipped {
    return {
        character: { key: TANK.key, name: TANK.name, className: "warrior", versionId: "forever" },
        sheet: { state: "found", armoryUrl: null, checkedAt: null },
        equipped: [{ slot: "head", itemId: WORN_HEAD.id }],
        ...over,
    };
}

beforeEach(() => {
    localStorage.clear();
    vi.mocked(api.getGearFinderItems).mockResolvedValue({ build: 12345, uploadedAt: "2026-12-01T10:00:00Z", items: [WORN_HEAD, BETTER_HEAD] });
    vi.mocked(api.getGearFinderEquipped).mockResolvedValue(equipped());
});
afterEach(() => vi.clearAllMocks());

function open(characters: ProfileCharacter[] = [TANK, MAGE_CHAR], onPick = vi.fn()) {
    renderPage(<GearFinderTab characters={characters} classOf={classOf} charKey="" onPick={onPick} />, { route: "/profile?view=gearfinder" });
    return onPick;
}

describe("GearFinderTab", () => {
    it("answers with the upgrades and names the data source", async () => {
        open();
        expect(await screen.findByText(t("gearfinder.answer", { count: 1, where: t("gearfinder.at.head") }))).toBeInTheDocument();
        expect(screen.getByText(/12345/)).toBeInTheDocument();
        expect(api.getGearFinderItems).toHaveBeenCalledWith("warrior");
        expect(api.getGearFinderEquipped).toHaveBeenCalledWith(TANK.key);
    });

    it("links the item names to Forever's Wowhead section, for Wowhead's item tooltip", async () => {
        vi.mocked(api.getGearFinderEquipped).mockResolvedValue(equipped({ wowheadPath: "forever" }));
        open();
        const better = await screen.findByRole("link", { name: "Gegenstand 2" });
        expect(better).toHaveAttribute("href", "https://www.wowhead.com/forever/item=2");
        expect(screen.getByRole("link", { name: "Gegenstand 1" })).toHaveAttribute("href", "https://www.wowhead.com/forever/item=1");
        // the line still opens its detail through its own button
        await userEvent.click(screen.getByRole("button", { name: t("gearfinder.detail.rowLabel", { slot: t("gearfinder.slot.head") }) }));
        expect(screen.getByRole("button", { name: t("gearfinder.detail.rowLabel", { slot: t("gearfinder.slot.head") }) })).toHaveAttribute("aria-expanded", "true");
    });

    it("leaves the names plain text while the version has no Wowhead links", async () => {
        vi.mocked(api.getGearFinderEquipped).mockResolvedValue(equipped({ wowheadPath: "" }));
        open();
        expect(await screen.findByText("Gegenstand 2")).toBeInTheDocument();
        expect(screen.queryByRole("link", { name: "Gegenstand 2" })).toBeNull();
    });

    it("shows other classes as coming later and does not let them be picked", async () => {
        const onPick = open();
        const mage = screen.getByRole("button", { name: /Frost Bite/ });
        expect(mage).toBeDisabled();
        expect(mage).toHaveTextContent(t("gearfinder.picker.soon"));
        await userEvent.setup().click(screen.getByRole("button", { name: /Tank One/ }));
        expect(onPick).toHaveBeenCalledWith(TANK.key);
    });

    it("says so when no character of a supported class is there", () => {
        open([MAGE_CHAR]);
        expect(screen.getByText(t("gearfinder.picker.none"))).toBeInTheDocument();
        expect(api.getGearFinderEquipped).not.toHaveBeenCalled();
    });

    it("says where the item data comes from when there is none yet", async () => {
        vi.mocked(api.getGearFinderItems).mockResolvedValue({ build: null, items: [] });
        open();
        expect(await screen.findByText(t("gearfinder.noData"))).toBeInTheDocument();
    });

    it("explains a character the armory does not know", async () => {
        vi.mocked(api.getGearFinderEquipped).mockResolvedValue(equipped({ sheet: { state: "not_found" }, equipped: [] }));
        open();
        expect(await screen.findByText(t("gearfinder.sheet.not_found"))).toBeInTheDocument();
    });

    it("names a character that is not of WoW Forever", async () => {
        vi.mocked(api.getGearFinderEquipped).mockRejectedValue({ code: "not_forever", message: "kein Forever" });
        open();
        await waitFor(() => expect(screen.getByText(t("gearfinder.notForever"))).toBeInTheDocument());
    });
});
