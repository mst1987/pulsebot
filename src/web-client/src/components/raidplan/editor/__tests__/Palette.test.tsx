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

describe("Palette abilities and tools", () => {
    const ability = (id: string, name: string, extra: Record<string, unknown> = {}) => ({ id, name, spells: [1], shape: "circle-target", radius: 10, length: null, angle: null, duration: null, action: "spread", icon: "spell_holy_holybolt", bossKey: "h/bandalar", ...extra });
    const withAbilities = (list: unknown[]) => ({ ...catalog, abilities: list }) as unknown as Catalog;
    const renderWith = (list: unknown[], onInsert = vi.fn()) => render(<Palette onStart={vi.fn()} onInsert={onInsert} bosses={BOSSES} currentBoss="h/bandalar" tally={[]} mobs={MOBS} catalog={withAbilities(list)} />);
    const trap = ability("d:f-frost-trap", "Frost Trap", { tool: true, bossKey: "", icon: "spell_frost_freezingbreath" });

    it("lists this boss's abilities by name with their size, then the tools", () => {
        renderWith([ability("d:f-wrath", "Wrath"), ability("d:f-cleave", "Cleave", { shape: "cone", radius: null, length: 8, angle: 120 }), ability("d:f-x", "Elsewhere", { bossKey: "h/nythus" }), ability("d:f-nature", "Force of Nature", { shape: "other", radius: null }), trap]);
        const heads = Array.from(document.querySelectorAll(".rp-pal-sub")).map((h) => h.textContent);
        expect(heads).toEqual(["Fähigkeiten", "Werkzeuge"]);
        const abs = Array.from(document.querySelectorAll(".rp-pal-sub + .rp-pal-grid")).map((g) => Array.from(g.querySelectorAll("button")).map((b) => b.getAttribute("aria-label")));
        expect(abs[0]).toEqual([
            "Cleave: Kegel 8 yd, 120°. Klicken oder aufs Board ziehen.",
            "Force of Nature: ohne Fläche, kommt als Icon. Klicken oder aufs Board ziehen.",
            "Wrath: Radius 10 yd. Klicken oder aufs Board ziehen.",
        ]);
        expect(abs[1]).toEqual(["Frost Trap: Radius 10 yd. Klicken oder aufs Board ziehen."]);
    });
    it("names an estimated or a capped size in the tooltip", () => {
        renderWith([ability("d:f-breath", "Deep Breath", { shape: "line", radius: null, length: 30 }), ability("d:f-scream", "Boiling Scream", { shape: "circle-boss", radius: 60 })]);
        expect(screen.getByRole("button", { name: /^Deep Breath/ }).getAttribute("aria-label")).toBe("Deep Breath: 30 × 6 yd (Größe geschätzt: Breite). Klicken oder aufs Board ziehen.");
        expect(screen.getByRole("button", { name: /^Boiling Scream/ }).getAttribute("aria-label")).toBe("Boiling Scream: Radius 31 yd (auf 31 yd gekappt, Katalog 60 yd). Klicken oder aufs Board ziehen.");
    });
    it("inserts an ability as itself", () => {
        const onInsert = vi.fn();
        renderWith([trap], onInsert);
        fireEvent.keyDown(screen.getByRole("button", { name: /^Frost Trap/ }), { key: "Enter" });
        expect(onInsert).toHaveBeenCalledWith({ type: "ability", ability: expect.objectContaining({ id: "d:f-frost-trap" }) });
    });
    it("says so when the boss has none yet", () => {
        renderWith([trap]);
        expect(screen.getByText("Für diesen Boss sind noch keine Fähigkeiten im Katalog.")).toBeInTheDocument();
    });
    it("shows no subgroup for a catalog without abilities", () => {
        renderPalette();
        expect(document.querySelector(".rp-pal-sub")).toBeNull();
    });
});
