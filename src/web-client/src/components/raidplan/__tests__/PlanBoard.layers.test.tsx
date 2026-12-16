// The board draws every object in one stacking context (.rp-stack) by the one layer order (docs/raidplan/board.md "Ebenen"):
// a melee area brought to the front draws above the boss icon, sent back below it - the editor and /p/<token> alike.
import { render } from "@testing-library/react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { RaidplanIcon, RaidplanZone } from "../../../api";
import PlanBoard from "../PlanBoard";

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

const melee = (z?: number): RaidplanZone => ({
    id: "m", shape: "rect", type: "role", role: "melee", label: "", color: "#f97316", x: 0.3, y: 0.3, w: 0.4, h: 0.4, count: 0, showNames: false,
    rotation: 0, iconScale: 1, labelPos: "in", opacity: 0.35, lock: false, hidden: false, ...(z === undefined ? {} : { z }),
} as RaidplanZone);
const boss = (z?: number): RaidplanIcon => ({
    id: "b", iconKey: "boss:609", label: "Illidan", showLabel: false, x: 0.5, y: 0.5, size: 48, rotation: 0, mobId: "", autoFace: true,
    opacity: 1, lock: false, hidden: false, ...(z === undefined ? {} : { z }),
} as RaidplanIcon);

function draw(zones: RaidplanZone[], icons: RaidplanIcon[]) {
    const { container } = render(<PlanBoard bossName="Boss" bossIcon="" mapUrl="" tokens={[]} zones={zones} icons={icons} players={new Map()} roster={[]} />);
    const zi = (sel: string) => Number((container.querySelector(sel) as HTMLElement).style.getPropertyValue("--rp-zi"));
    return { container, area: zi(".rp-zone[data-zone='m']"), up: zi(".rp-rg-up"), icon: zi("[data-obj='icon:b']") };
}

describe("one stacking context for every object", () => {
    it("a board without z keeps its order: the area below the boss, its upright content one step above the area", () => {
        const d = draw([melee()], [boss()]);
        expect(d.container.querySelector(".rp-stack .rp-zone[data-zone='m']")).not.toBeNull();
        expect(d.container.querySelector(".rp-stack [data-obj='icon:b']")).not.toBeNull();
        expect(d.area).toBeLessThan(d.icon);
        expect(d.up).toBe(d.area + 1);
        expect(d.up).toBeLessThan(d.icon);
    });

    it("the melee area in front draws above the boss icon, the boss in front above the area", () => {
        const front = draw([melee(301)], [boss()]);
        expect(front.area).toBeGreaterThan(front.icon);
        expect(front.up).toBeGreaterThan(front.icon);
        const back = draw([melee()], [boss(-301)]);
        expect(back.icon).toBeLessThan(back.area);
    });
});
