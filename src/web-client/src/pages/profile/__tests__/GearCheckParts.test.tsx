// "Gearcheck" and "Raidvorbereitung" on a character's tab: one request for both
// parts on the first open, a new one per spec, the table of what could be better,
// "+n weitere" and the copy button. What the server answers is tested with its route.
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { GearCheckPart, RaidPrepPart } from "../GearCheckParts";
import { useGearCheck } from "../useGearCheck";
import type { Fold } from "../ProfileParts";
import { rogueCheck } from "../../../test/fixtures/gearCheck";

const api = vi.hoisted(() => ({ getGearCheck: vi.fn() }));
const toast = vi.hoisted(() => vi.fn());

vi.mock("../../../api", async (original) => ({ ...(await original<typeof import("../../../api")>()), ...api }));
vi.mock("../../../components/shell/Jobs", () => ({ useToast: () => toast }));

const CHAR = "kalto|thunderstrike";

/** Both parts as ProfilePage places them, with their own fold state. */
function Parts({ initial = [] as Fold[] }) {
    const [fold, setFold] = useState<Fold[]>(initial);
    const toggle = (id: Fold) => setFold((f) => (f.includes(id) ? f.filter((x) => x !== id) : [...f, id]));
    const state = useGearCheck(CHAR, fold.some((f) => f === "gearcheck" || f === "raidPrep"));
    return (
        <>
            <GearCheckPart state={state} fold={fold} onFold={toggle} />
            <RaidPrepPart state={state} fold={fold} onFold={toggle} />
        </>
    );
}

/** The fold's title button (the chevron beside it carries the same name). */
const title = (name: RegExp) => screen.getAllByRole("button", { name })[0] as HTMLButtonElement;

beforeEach(() => {
    localStorage.clear();
    api.getGearCheck.mockReset();
    toast.mockReset();
});

describe("loading", () => {
    it("asks nothing while both parts are closed, then once for both", async () => {
        api.getGearCheck.mockResolvedValue(rogueCheck());
        render(<Parts />);
        expect(screen.getByText("Verzauberungen prüfen")).toBeTruthy();
        expect(screen.getByText("Fläschchen, Essen, Tränke")).toBeTruthy();
        expect(api.getGearCheck).not.toHaveBeenCalled();

        fireEvent.click(title(/^Gearcheck/));
        await screen.findByText("Weste der Wildherzen");
        fireEvent.click(title(/^Raidvorbereitung/));
        await screen.findByText("Gegrillter Kalmar");
        fireEvent.click(title(/^Gearcheck/));
        expect(api.getGearCheck).toHaveBeenCalledTimes(1);
        expect(api.getGearCheck).toHaveBeenCalledWith(CHAR, "");
        expect(screen.getByText("Bei 3 Plätzen geht mehr")).toBeTruthy();
    });

    it("asks again for another spec", async () => {
        api.getGearCheck.mockResolvedValue(rogueCheck());
        render(<Parts initial={["raidPrep"]} />);
        await screen.findByText("Gegrillter Kalmar");
        api.getGearCheck.mockResolvedValue(rogueCheck({ spec: "Rogue-Assassination" }));
        fireEvent.click(screen.getByRole("radio", { name: "Meucheln" }));
        await waitFor(() => expect(api.getGearCheck).toHaveBeenLastCalledWith(CHAR, "Rogue-Assassination"));
        await waitFor(() => expect(screen.getByRole("radio", { name: "Meucheln" }).getAttribute("aria-checked")).toBe("true"));
    });

    it("offers to load again after a failure", async () => {
        api.getGearCheck.mockRejectedValueOnce(new Error("down")).mockResolvedValue(rogueCheck());
        render(<Parts initial={["gearcheck"]} />);
        fireEvent.click(await screen.findByRole("button", { name: "Noch einmal laden" }));
        await screen.findByText("Weste der Wildherzen");
        expect(api.getGearCheck).toHaveBeenCalledTimes(2);
    });
});

describe("Gearcheck", () => {
    it("lists only the slots where more is possible, the fitting ones in one line", async () => {
        api.getGearCheck.mockResolvedValue(rogueCheck());
        render(<Parts initial={["gearcheck"]} />);
        const table = await screen.findByRole("table");
        const rows = within(table).getAllByRole("row").slice(1);
        expect(rows.map((r) => within(r).getAllByRole("cell")[0].textContent)).toEqual(["Brust", "Hände", "Beine"]);
        expect(within(rows[1]).getByText("kein Enchant").className).toContain("pf-gc-bad");
        expect(within(rows[2]).getByText("kein Enchant").className).toContain("pf-gc-warn");
        // the best enchant with its icon and name; another without an icon keeps its name, never a stand-in icon
        const better = within(rows[1]).getByText("Große Beweglichkeit").closest(".pf-gc-choice") as HTMLElement;
        expect(better.querySelectorAll("img")).toHaveLength(1);
        expect(better.querySelector("img")!.getAttribute("src")).toContain("inv_misc_gem_02");
        expect(within(better).getByText("Beweglichkeit").className).toBe("pf-gc-plain");
        // what is worn shows its icon before its name
        expect(within(rows[0]).getByText("+4 Werte").closest(".pf-gc-choice")!.querySelector("img")).toBeTruthy();
        expect(screen.getByText("2 Plätze passen schon: Kopf, Rücken")).toBeTruthy();
        expect(screen.getByText("Ø Itemlevel 61")).toBeTruthy();
        expect(screen.getByText("Maßstab: method.gg/Wowhead · Stand 2026-12-06")).toBeTruthy();
    });

    it("links the worn items to Wowhead, the enchants keep their own tooltip", async () => {
        api.getGearCheck.mockResolvedValue(rogueCheck({ wowheadPath: "forever" }));
        render(<Parts initial={["gearcheck"]} />);
        const gear = (await screen.findByText("Nachtschleicherhandschuhe")).closest("a") as HTMLAnchorElement;
        expect(gear.getAttribute("href")).toBe("https://www.wowhead.com/forever/item=16826");
        // an enchant id is no item id: no link, the name stays our tooltip
        const better = screen.getByText("Große Beweglichkeit").closest(".pf-gc-choice") as HTMLElement;
        expect(better.querySelector("a")).toBeNull();
    });

    it("says so when everything fits, and leaves the item level out when the armory has none", async () => {
        const check = rogueCheck();
        const items = check.enchants!.items.filter((i) => i.status === "best" || i.status === "ok");
        api.getGearCheck.mockResolvedValue({
            ...check, enchants: { items, missing: 0, weak: 0, good: 2 }, sheet: { ...check.sheet!, summary: null },
        });
        render(<Parts initial={["gearcheck"]} />);
        await screen.findByText("Alle Enchants passen. Nichts zu tun.");
        expect(screen.queryByRole("table")).toBeNull();
        expect(screen.queryByText(/Itemlevel/)).toBeNull();
    });
});

describe("Raidvorbereitung", () => {
    it("shows three alternatives and the rest behind +n weitere, then what the raid wants", async () => {
        api.getGearCheck.mockResolvedValue(rogueCheck());
        render(<Parts initial={["raidPrep"]} />);
        const more = await screen.findByText("+2 weitere");
        expect(more.getAttribute("data-tip")).toBe("Macht des Juju · Feuerwasser der Winterfelle");
        // the best by icon and name, the next three under "Auch gut" only as icons that name themselves in the tooltip
        const row = screen.getByText("Elixier des Mungos").closest("tr") as HTMLElement;
        expect(screen.getByText("Elixier des Mungos").closest(".pf-gc-choice")!.querySelector("img")).toBeTruthy();
        const tips = [...row.querySelectorAll(".pf-gc-alts .pf-gc-icon")].map((e) => e.getAttribute("data-tip"));
        expect(tips).toEqual(["Elixier der großen Beweglichkeit", "Elixier der großen Stärke", "Kraft des Juju"]);
        expect(screen.queryByText("Elixier der großen Stärke")).toBeNull();
        expect(screen.getByLabelText("Fläschchen der natürlichen Aggression").getAttribute("data-tip")).toBe("Fläschchen der natürlichen Aggression");
        expect(screen.getByText("Für Onyxia")).toBeTruthy();
        expect(screen.getByText("Großer Feuerschutztrank")).toBeTruthy();
        expect(screen.getByText("Fängt Feuerschaden ab, wirkt 2 Minuten.")).toBeTruthy();
    });

    it("names only the first best choice, the other best ones lead \"Auch gut\"", async () => {
        const check = rogueCheck();
        const groups = check.prep!.groups.map((g) => (g.kind === "flask" ? { ...g, best: [...g.best, ...g.ok], ok: [] } : g));
        api.getGearCheck.mockResolvedValue({ ...check, prep: { ...check.prep!, groups } });
        render(<Parts initial={["raidPrep"]} />);
        const row = (await screen.findByText("Fläschchen der natürlichen Genauigkeit")).closest("tr") as HTMLElement;
        expect(row.querySelectorAll(".pf-gc-best img")).toHaveLength(1);
        const tips = [...row.querySelectorAll(".pf-gc-alts .pf-gc-icon")].map((e) => e.getAttribute("data-tip"));
        expect(tips).toEqual(["Fläschchen der natürlichen Aggression"]);
    });

    it("copies the Discord text and says so", async () => {
        const writeText = vi.fn().mockResolvedValue(undefined);
        Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
        api.getGearCheck.mockResolvedValue(rogueCheck());
        render(<Parts initial={["raidPrep"]} />);
        fireEvent.click(await screen.findByRole("button", { name: "Als Discord-Text kopieren" }));
        await waitFor(() => expect(toast).toHaveBeenCalledWith("Kopiert – in Discord einfügen.", "ok"));
        expect(writeText.mock.calls[0][0]).toMatch(/^\*\*Mitnehmen\*\*\n\*\*Fläschchen\*\*/);
    });

    it("links every consumable to Forever's Wowhead section, so its tooltip shows on hover", async () => {
        api.getGearCheck.mockResolvedValue(rogueCheck({ wowheadPath: "forever" }));
        render(<Parts initial={["raidPrep"]} />);
        const link = (await screen.findByText("Elixier des Mungos")).closest("a") as HTMLAnchorElement;
        expect(link.getAttribute("href")).toBe("https://www.wowhead.com/forever/item=13452");
        expect(link.getAttribute("target")).toBe("_blank");
        // the best one's icon, the alternatives' icons and the raid's item link as well
        const row = link.closest("tr") as HTMLElement;
        expect(row.querySelector(".pf-gc-best a.pf-gc-icon")!.getAttribute("href")).toBe("https://www.wowhead.com/forever/item=13452");
        const alts = [...row.querySelectorAll(".pf-gc-alts a.pf-gc-icon")].map((a) => a.getAttribute("href"));
        expect(alts).toEqual([9187, 9206, 12451].map((id) => `https://www.wowhead.com/forever/item=${id}`));
        // Wowhead's tooltip replaces ours: no second one on top
        expect(row.querySelector(".pf-gc-alts [data-tip]:not(.pf-gc-more)")).toBeNull();
        expect(screen.getByLabelText("Kraft des Juju").getAttribute("href")).toBe("https://www.wowhead.com/forever/item=12451");
        expect(screen.getByText("Großer Feuerschutztrank").closest("a")!.getAttribute("href")).toBe("https://www.wowhead.com/forever/item=13457");
    });

    it("links nothing when the answer names no Wowhead section", async () => {
        api.getGearCheck.mockResolvedValue(rogueCheck({ wowheadPath: "" }));
        render(<Parts initial={["raidPrep"]} />);
        await screen.findByText("Elixier des Mungos");
        expect(document.querySelector(".pf-gc a")).toBeNull();
    });

    it("hints at signing up when there is no raid", async () => {
        const check = rogueCheck({ nextRaid: null });
        api.getGearCheck.mockResolvedValue({ ...check, prep: { ...check.prep!, raid: null } });
        render(<Parts initial={["raidPrep"]} />);
        await screen.findByText("Für keinen Raid angemeldet – das brauchst du als Kampf allgemein.");
        expect(screen.queryByText("Für Onyxia")).toBeNull();
    });
});
