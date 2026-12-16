// Boss abilities on the board (docs/raidplan/abilities.md): a catalog ability goes on the map in its true size in yards, round on every
// board, centred on the boss when clicked; its badge at the grips says the size in yards.
import { describe, expect, it } from "vitest";
import type { CatalogAbility, RaidplanBoard } from "../../../../api";
import { inLang } from "../../../../test/i18n";
import * as raidplan from "../..";

const ab = (over: Partial<CatalogAbility> = {}): CatalogAbility => ({
    id: "d:f-heavens-wrath", name: "Heaven's Wrath", spells: [1], shape: "circle-target", radius: 10, length: null, angle: null, duration: null,
    action: "spread", icon: "spell_holy_holybolt", bossKey: "forever-hyjal/the-wild-king", ...over,
});
const board = (): RaidplanBoard => raidplan.emptyBoard();
const A = 16 / 10;

describe("yards on the board", () => {
    it("is 100 yards wide; the height in yards follows from the aspect", () => {
        expect(raidplan.BOARD_YARDS).toBe(100);
        expect(raidplan.yardsToW(20)).toBeCloseTo(0.2);
        expect(raidplan.yardsToH(20, A)).toBeCloseTo(0.32);
        expect(raidplan.wToYards(0.2)).toBeCloseTo(20);
        expect(raidplan.hToYards(0.32, A)).toBeCloseTo(20);
    });
    it("caps the radius at half the shorter side", () => {
        expect(raidplan.maxRadius(A)).toBe(31);
        expect(raidplan.maxRadius(1)).toBe(50);
        expect(raidplan.maxRadius(0.5)).toBe(50);
        expect(raidplan.maxRadius(0)).toBe(31);
    });
});

describe("an ability inserted from the palette", () => {
    it("is a round danger zone of its radius, with its id, icon and name, at the drop point", () => {
        const r = raidplan.insertObject(board(), { type: "ability", ability: ab() }, { x: 0.5, y: 0.5 }, A);
        const z = r.board.zones[0];
        expect(r.sel).toEqual({ kind: "zone", id: z.id });
        expect(z).toMatchObject({ shape: "ellipse", type: "danger", label: "Heaven's Wrath", ability: "d:f-heavens-wrath", icon: "spell_holy_holybolt" });
        expect(z.w).toBeCloseTo(0.2);
        expect(z.h).toBeCloseTo(0.32);
        expect(z.x + z.w / 2).toBeCloseTo(0.5);
        expect(z.y + z.h / 2).toBeCloseTo(0.5);
        expect(raidplan.zoneRadius(z)).toBe(10);
    });
    it("draws a tool neutral and a stack area safe, and uses the area icon", () => {
        const trap = raidplan.abilityZone(ab({ id: "d:f-frost-trap", name: "Frost Trap", tool: true, icon: "spell_frost_freezingbreath", areaIcon: "spell_frost_frostnova" }), "z", { x: 0.5, y: 0.5 }, A)!;
        expect(trap).toMatchObject({ type: "neutral", icon: "spell_frost_frostnova" });
        expect(raidplan.abilityZoneType({ action: "stack" })).toBe("healthy");
    });
    it("centres an area round the boss on the boss on a click, a target circle where it was dropped", () => {
        const b = { ...board(), icons: [{ id: "i1", iconKey: "boss:1", label: "", x: 0.7, y: 0.4, size: 48, rotation: 0, showLabel: false, mobId: "b:x", autoFace: true, opacity: 1, hidden: false }] } as RaidplanBoard;
        const aura = raidplan.insertObject(b, { type: "ability", ability: ab({ shape: "circle-boss", radius: 8 }) }, null, A).board.zones[0];
        expect(aura.x + aura.w / 2).toBeCloseTo(0.7);
        expect(aura.y + aura.h / 2).toBeCloseTo(0.4);
        const dropped = raidplan.insertObject(b, { type: "ability", ability: ab({ shape: "circle-boss", radius: 8 }) }, { x: 0.3, y: 0.5 }, A).board.zones[0];
        expect(dropped.x + dropped.w / 2).toBeCloseTo(0.3);
        expect(raidplan.bossPoint(board())).toBeNull();
        expect(raidplan.bossPoint({ ...board(), autoAt: { "m:b:x": { x: 0.2, y: 0.6 } } } as RaidplanBoard)).toEqual({ x: 0.2, y: 0.6 });
    });
    it("makes a cone with its opening and a line as a 6 yard band; missing sizes take the defaults", () => {
        const cone = raidplan.abilityZone(ab({ shape: "cone", radius: null, length: 30, angle: 60 }), "c", { x: 0.5, y: 0.5 }, A)!;
        expect(cone).toMatchObject({ shape: "cone", rotation: 0, arcSpan: 60 });
        expect(raidplan.zoneRadius(cone)).toBe(30);
        const bare = raidplan.abilityZone(ab({ shape: "cone", radius: null }), "c", { x: 0.5, y: 0.5 }, A)!;
        expect(bare.arcSpan).toBe(90);
        expect(raidplan.zoneRadius(bare)).toBe(20);
        const line = raidplan.abilityZone(ab({ shape: "line", radius: null, length: null }), "l", { x: 0.5, y: 0.5 }, A)!;
        expect(line.shape).toBe("rect");
        expect(line.w).toBeCloseTo(0.4);
        expect(line.h).toBeCloseTo(0.096);
        expect(raidplan.abilityDefaults({ shape: "cone", radius: null, length: null, angle: null })).toEqual({ radius: true, angle: true });
        expect(raidplan.abilityDefaults({ shape: "circle-target", radius: 10, length: null, angle: null })).toEqual({ radius: false, angle: false });
    });
    it("keeps a big circle on the board", () => {
        const z = raidplan.abilityZone(ab({ radius: 100 }), "z", { x: 0.95, y: 0.95 }, A)!;
        expect(raidplan.zoneRadius(z)).toBe(31);
        expect(z.x + z.w).toBeLessThanOrEqual(1);
        expect(z.y + z.h).toBeLessThanOrEqual(1.0001);
    });
    it("goes on as its icon with its name when it has no area (Force of Nature)", () => {
        const r = raidplan.insertObject(board(), { type: "ability", ability: ab({ name: "Force of Nature", shape: "other", radius: null, icon: "ability_druid_forceofnature" }) }, { x: 0.4, y: 0.4 }, A);
        expect(r.board.zones).toHaveLength(0);
        expect(r.board.icons[0]).toMatchObject({ iconKey: "wow:ability_druid_forceofnature", label: "Force of Nature", showLabel: true, x: 0.4, y: 0.4 });
    });
});

describe("sizing a round ability", () => {
    it("follows the pointer's distance from the middle and stays round", () => {
        const start = raidplan.circleRect(0.5, 0.5, 10, A);
        const px = { w: 1000, h: 625 };
        const edge = raidplan.resizeRound(start, "e", { x: 0.7, y: 0.5 }, px);
        expect(raidplan.zoneRadius({ w: edge.w })).toBe(20);
        expect(edge.h / edge.w).toBeCloseTo(A);
        expect(edge.x + edge.w / 2).toBeCloseTo(0.5);
        const corner = raidplan.resizeRound(start, "se", { x: 0.6, y: 0.66 }, px);
        expect(raidplan.zoneRadius({ w: corner.w })).toBe(10);
    });
    it("sets a radius from the inspector about the same middle", () => {
        const r = raidplan.withRadius(raidplan.circleRect(0.5, 0.5, 10, A), 15, A);
        expect(raidplan.zoneRadius({ w: r.w })).toBe(15);
        expect(r.x + r.w / 2).toBeCloseTo(0.5);
        expect(raidplan.isRoundAbility({ ability: "d:x", shape: "ellipse" })).toBe(true);
        expect(raidplan.isRoundAbility({ ability: "d:x", shape: "rect" })).toBe(false);
        expect(raidplan.isRoundAbility({ shape: "ellipse" })).toBe(false);
    });
});

describe("the size in yards", () => {
    const circle = raidplan.circleRect(0.5, 0.5, 10, A);
    it("names the radius of a circle, a cone's reach and opening, else width x height", () => {
        expect(raidplan.zoneYardText({ shape: "ellipse", ...circle }, A)).toBe("Radius 10 yd");
        expect(raidplan.zoneYardText({ shape: "cone", ...circle, arcSpan: 60 }, A)).toBe("Kegel 10 yd, 60°");
        expect(raidplan.zoneYardText({ shape: "rect", w: 0.4, h: 0.096 }, A)).toBe("40 × 6 yd");
        expect(raidplan.abilitySizeText(ab())).toBe("Radius 10 yd");
        expect(raidplan.abilitySizeText(ab({ shape: "other", radius: null }))).toBe("");
    });
    it("in English too", async () => {
        expect(await inLang("en", () => raidplan.zoneYardText({ shape: "cone", ...circle, arcSpan: 90 }, A))).toBe("Cone 10 yd, 90°");
    });
});

describe("the cone's wedge", () => {
    it("starts at the tip, points up at 0 and is a full disc at 360", () => {
        expect(raidplan.conePath(90, 0)).toBe("M 50 50 L 14.64 14.64 A 50 50 0 0 1 85.36 14.64 Z");
        expect(raidplan.conePath(270, 0)).toContain(" 0 1 1 ");
        expect(raidplan.conePath(360, 45)).toBe("M 50 0 A 50 50 0 1 1 49.99 0 Z");
        expect(raidplan.conePath(1, 0)).toBe(raidplan.conePath(15, 0));
    });
});

describe("the palette's list", () => {
    it("takes this boss's abilities by name and the tools", () => {
        const list = [ab({ id: "d:b", name: "Zeal" }), ab({ id: "d:a", name: "Arcane" }), ab({ id: "d:o", bossKey: "other" }), ab({ id: "d:t", name: "Frost Trap", tool: true, bossKey: "" })];
        const r = raidplan.abilitiesFor(list, "forever-hyjal/the-wild-king");
        expect(r.boss.map((a) => a.id)).toEqual(["d:a", "d:b"]);
        expect(r.tools.map((a) => a.id)).toEqual(["d:t"]);
        expect(raidplan.abilitiesFor(undefined, "x")).toEqual({ boss: [], tools: [] });
    });
});
