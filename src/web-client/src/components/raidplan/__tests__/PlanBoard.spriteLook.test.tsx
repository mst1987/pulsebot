// A mob drawn as a model sprite looks the same on the map, in the animation editor and in the read view (#1188): the same sprite
// at the same size, the editor's pick only adds a class the stylesheet turns into the map's subtle contour (no ring round the
// invisible icon box, stage3d.css). Its size follows the icon's size like every other object, oblique and from above.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render } from "@testing-library/react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { RaidplanIcon } from "../../../api";
import PlanBoard from "../PlanBoard";

vi.mock("../useRaidplanModels", () => ({
    useRaidplanModels: (enabled = true) => (enabled ? { "mob-249823": { key: "mob-249823", size: { width: 204, height: 256 }, height: 3, dirs: 8 } } : {}),
}));

class NoResize { observe() {} unobserve() {} disconnect() {} }
vi.stubGlobal("ResizeObserver", NoResize);
const widths = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
const heights = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight");
beforeAll(() => {
    Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 1000 });
    Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 625 });
});
afterAll(() => {
    if (widths) Object.defineProperty(HTMLElement.prototype, "clientWidth", widths);
    if (heights) Object.defineProperty(HTMLElement.prototype, "clientHeight", heights);
});

const treant = (size = 48): RaidplanIcon => ({
    id: "tr1", iconKey: "mob:249823", label: "Treant", showLabel: false, x: 0.5, y: 0.5, size, rotation: 0, mobId: "", autoFace: false,
    opacity: 1, lock: false, hidden: false,
} as RaidplanIcon);

type Where = "map" | "anim" | "read";
function draw(where: Where, tilt = true, size = 48) {
    const editing = where !== "read";
    const { container } = render(
        <PlanBoard bossName="Boss" bossIcon="" mapUrl="" tokens={[]} zones={[]} icons={[treant(size)]} players={new Map()} roster={[]} tilt={tilt}
            selected={where === "map" ? { kind: "icon", id: "tr1" } : null} showSelection={where !== "anim"}
            lit={where === "anim" ? ["icon:tr1"] : undefined} onObjectDown={editing ? vi.fn() : undefined} />,
    );
    const obj = container.querySelector("[data-obj='icon:tr1']") as HTMLElement;
    const sprite = obj.querySelector(".rp-sprite") as HTMLElement | null;
    const look = (el: HTMLElement | null, name: string) => (el ? el.style.getPropertyValue(name) : "");
    return {
        obj, sprite,
        look: { s: look(obj, "--rp-s"), w: look(sprite, "--rp-spw"), h: look(sprite, "--rp-sph"), fy: look(sprite, "--rp-spy") },
    };
}

describe("a model mob on the map, in the animation editor and in the read view", () => {
    it("is the same sprite at the same size in all three", () => {
        const map = draw("map");
        const anim = draw("anim");
        const read = draw("read");
        for (const d of [map, anim, read]) {
            expect(d.obj.classList.contains("is-sprite")).toBe(true);
            expect(d.sprite).not.toBeNull();
        }
        expect(anim.look).toEqual(map.look);
        expect(read.look).toEqual(map.look);
        expect(map.obj.classList.contains("is-selected")).toBe(true);
        expect(anim.obj.classList.contains("rp-lit")).toBe(true);
    });

    it("the stylesheet draws a picked model like a selected one: contour on the sprite, no ring round its box, no jump over the frame", () => {
        const css = readFileSync(join(__dirname, "../../../styles/raidplan/stage3d.css"), "utf8");
        expect(css).toMatch(/\.rp-token\.is-sprite:is\(\.is-selected, \.rp-lit\) \.rp-sprite \{ filter:/);
        expect(css).toMatch(/\.rp-token\.is-sprite\.rp-lit > \.rp-token-btn \{ border-radius: 0; box-shadow: none; \}/);
        expect(css).toMatch(/\.rp-board\.is-tilt \.rp-token\.rp-lit \{ z-index: var\(--rp-zi, 1\); \}/);
    });

    it("the editor's label over the picked actors keeps its screen size at any zoom, like the map's grips", () => {
        const anim = readFileSync(join(__dirname, "../../../styles/raidplan/anim.css"), "utf8");
        const tilt = readFileSync(join(__dirname, "../../../styles/raidplan/stage3d.css"), "utf8");
        expect(anim).toMatch(/\.rp-canvas \.rp-anim-sellabel \{ scale: calc\(1 \/ var\(--rp-k, 1\)\);/);
        expect(tilt).toMatch(/\.rp-canvas \.rp-anim-sellabel \{ scale: calc\(1 \/ var\(--rp-k, 1\)\) calc\(var\(--rp-tk, 1\) \/ var\(--rp-k, 1\)\);/);
    });

    it("an area's upright label keeps its screen size too and stays capped to the area's width on screen", () => {
        const tilt = readFileSync(join(__dirname, "../../../styles/raidplan/stage3d.css"), "utf8");
        expect(tilt).toMatch(/\.rp-zoneplate \{[^}]*scale: calc\(1 \/ var\(--rp-k, 1\)\) calc\(var\(--rp-tk, 1\) \/ var\(--rp-k, 1\)\);/);
        expect(tilt).toMatch(/\.rp-zoneplate > \.rp-zone-label \{ max-width: max\(60px, calc\(var\(--rp-mw, 120px\) \* var\(--rp-k, 1\) \* var\(--rp-k, 1\)\)\); \}/);
    });
});

describe("the size of a mob", () => {
    const px = (v: string) => Number(v.replace("px", ""));

    it("oblique: a bigger icon size draws a bigger model (sprite times the damped height)", () => {
        const small = draw("map", true, 48);
        const big = draw("map", true, 72);
        expect(px(big.look.w)).toBeGreaterThan(px(small.look.w) * 1.4);
        expect(px(big.look.h)).toBeGreaterThan(px(small.look.h) * 1.4);
    });

    it("from above: a bigger icon size draws a bigger portrait", () => {
        const small = draw("map", false, 48);
        const big = draw("map", false, 72);
        expect(small.sprite).toBeNull();
        expect(px(big.look.s)).toBe(Math.round(px(small.look.s) * 1.5));
    });

    it("the selected mob carries the size grip, oblique and from above; the read view has none", () => {
        expect(draw("map", true).obj.querySelector("[data-handle='size']")).not.toBeNull();
        expect(draw("map", false).obj.querySelector("[data-handle='size']")).not.toBeNull();
        expect(draw("read", true).obj.querySelector("[data-handle='size']")).toBeNull();
    });

    it("a selected model turns by the round grip at its frame's corner, not by the floor dot; from above the dot stays", () => {
        const tilted = draw("map", true).obj;
        expect(tilted.querySelector(".rp-h-turn[data-handle='rot']")).not.toBeNull();
        expect(tilted.querySelector(".rp-h-rot")).toBeNull();
        const top = draw("map", false).obj;
        expect(top.querySelector(".rp-h-turn")).toBeNull();
        expect(top.querySelector(".rp-h-rot[data-handle='rot']")).not.toBeNull();
        expect(draw("read", true).obj.querySelector("[data-handle='rot']")).toBeNull();
    });
});
