// The oblique view (#1188, docs/raidplan/stage3d.md): a boss or add drawn as a model sprite shows no facing arrow (the model itself
// looks that way), the rotation grip stays on the selected one; a portrait without a model and the top view keep the arrow.
import { render } from "@testing-library/react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { RaidplanIcon } from "../../../api";
import PlanBoard from "../PlanBoard";

vi.mock("../useRaidplanModels", () => ({
    useRaidplanModels: (enabled = true) => (enabled ? { "boss-609": { key: "boss-609", size: { width: 200, height: 240 }, height: 6, dirs: 8 } } : {}),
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

const icon = (id: string, iconKey: string): RaidplanIcon => ({
    id, iconKey, label: id, showLabel: false, x: 0.5, y: 0.5, size: 48, rotation: 0, mobId: "", autoFace: true,
    opacity: 1, lock: false, hidden: false,
} as RaidplanIcon);

function draw(tilt: boolean, selected: string | null = null) {
    const icons = [icon("model", "boss:609"), icon("plain", "boss:610")];
    const { container } = render(
        <PlanBoard bossName="Boss" bossIcon="" mapUrl="" tokens={[]} zones={[]} icons={icons} players={new Map()} roster={[]} tilt={tilt}
            selected={selected ? { kind: "icon", id: selected } : null} onObjectDown={selected ? vi.fn() : undefined} />,
    );
    const obj = (id: string) => container.querySelector(`[data-obj='icon:${id}']`) as HTMLElement;
    return { obj };
}

describe("facing arrow in the oblique view", () => {
    it("a model sprite draws no arrow, a portrait without a model keeps it", () => {
        const { obj } = draw(true);
        expect(obj("model").classList.contains("is-sprite")).toBe(true);
        expect(obj("model").querySelector(".rp-wedge")).toBeNull();
        expect(obj("plain").classList.contains("is-sprite")).toBe(false);
        expect(obj("plain").querySelector(".rp-wedge")).not.toBeNull();
    });

    it("the top view keeps the arrow on every figure", () => {
        const { obj } = draw(false);
        expect(obj("model").querySelector(".rp-wedge")).not.toBeNull();
        expect(obj("plain").querySelector(".rp-wedge")).not.toBeNull();
    });

    it("the selected model keeps its rotation grip without the arrow, an unselected one has neither", () => {
        const { obj } = draw(true, "model");
        expect(obj("model").querySelector(".rp-wedge")).toBeNull();
        expect(obj("model").querySelector("[data-handle='rot']")).not.toBeNull();
        expect(obj("plain").querySelector("[data-handle='rot']")).toBeNull();
    });
});
