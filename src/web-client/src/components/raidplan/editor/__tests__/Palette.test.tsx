// The palette's encounter group (Dec 2026): this boss, the section's mobs with their model or portrait, enemy and boss position;
// the other bosses fold away below. A mob inserts the same object as MobsBar's crosshair.
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Catalog, RaidplanBoss } from "../../../../api";
import Palette from "../Palette";

vi.mock("../../useRaidplanModels", () => ({
    useRaidplanModels: () => ({ "mob-249823": { key: "mob-249823", size: { width: 200, height: 240 }, height: 3, dirs: 8 } }),
}));

const boss = (key: string, name: string, extra: Partial<RaidplanBoss> = {}) => ({ key, name, iconUrl: `/bosses/${name}.jpg`, instanceId: "forever-hyjal", instanceName: "Hyjal", ...extra }) as unknown as RaidplanBoss;
const BOSSES = [boss("__general", "Allgemein", { general: true }), boss("h/bandalar", "Bandalar"), boss("h/arrax", "Arrax"), boss("h/nythus", "Nythus"), boss("h/trash", "Trash", { trash: true })];
const catalog = { mobs: [{ id: "d:treant", name: "Treant", kind: "add", instanceId: "forever-hyjal", bossKey: "h/bandalar", icon: "ability_druid_forceofnature", note: "", source: "default", npc: 249823 }], spells: [] } as unknown as Catalog;
const MOBS = [{ id: "b:h/bandalar", name: "Bandalar", icon: "boss:1" }, { id: "d:treant", name: "Treant", icon: "ability_druid_forceofnature" }, { id: "d:wisp", name: "Wisp", icon: "" }];

const renderPalette = (onInsert = vi.fn()) => render(<Palette onStart={vi.fn()} onInsert={onInsert} bosses={BOSSES} currentBoss="h/bandalar" tally={[]} mobs={MOBS} catalog={catalog} />);

describe("Palette encounter group", () => {
    it("orders this boss, its mobs (the boss entry of the list once), enemy, boss position", () => {
        renderPalette();
        const group = screen.getByRole("heading", { name: "Encounter" }).parentElement as HTMLElement;
        const grid = group.querySelector(".rp-pal-grid") as HTMLElement;
        const labels = Array.from(grid.querySelectorAll(":scope > button")).map((b) => b.getAttribute("aria-label"));
        expect(labels.slice(0, 3)).toEqual(["Bandalar", "Treant", "Wisp"]);
        expect(labels).toHaveLength(5);
    });
    it("folds the other bosses away, counted with a word", () => {
        renderPalette();
        const more = document.querySelector(".rp-pal-more") as HTMLDetailsElement;
        expect(more.open).toBe(false);
        expect(more.querySelector("summary")).toHaveTextContent("2 andere Bosse");
        expect(Array.from(more.querySelectorAll("button")).map((b) => b.getAttribute("aria-label"))).toEqual(["Arrax", "Nythus"]);
    });
    it("inserts a mob with a model as its model, the same object as the crosshair", () => {
        const onInsert = vi.fn();
        renderPalette(onInsert);
        fireEvent.keyDown(screen.getByRole("button", { name: "Treant" }), { key: "Enter" });
        expect(onInsert).toHaveBeenCalledWith({ type: "icon", iconKey: "mob:249823", label: "Treant", mobId: "d:treant" });
        fireEvent.keyDown(screen.getByRole("button", { name: "Wisp" }), { key: "Enter" });
        expect(onInsert).toHaveBeenLastCalledWith({ type: "icon", iconKey: "enemy", label: "Wisp", mobId: "d:wisp" });
    });
});
