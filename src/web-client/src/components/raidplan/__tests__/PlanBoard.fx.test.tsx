// An animation's effects on the board (docs/raidplan/animation.md): the auras sit as a small row on the object they are cast on (its anchor,
// so they move with it), the object's name makes room for them, and "show the direction first" draws three arrows along the way.
import { render } from "@testing-library/react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { RaidplanIcon } from "../../../api";
import type { SceneFx } from "../../../lib/raidplan/anim/scene";
import PlanBoard from "../PlanBoard";

vi.mock("../useRaidplanModels", () => ({ useRaidplanModels: () => ({}) }));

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

const icon = (id: string, x: number, y: number): RaidplanIcon => ({
    id, iconKey: "boss:610", label: id, showLabel: false, x, y, size: 48, rotation: 0, mobId: "", autoFace: true,
    opacity: 1, lock: false, hidden: false,
} as RaidplanIcon);

function draw(fx: Record<string, SceneFx>, tilt = false, more: { focus?: string[]; lit?: string[] } = {}) {
    const { container } = render(
        <PlanBoard bossName="Boss" bossIcon="" mapUrl="" tokens={[]} zones={[]} icons={[icon("a", 0.25, 0.4), icon("b", 0.7, 0.6)]} players={new Map()}
            roster={[]} tilt={tilt} fx={fx} {...more} />,
    );
    return {
        fxOf: (key: string) => container.querySelector(`[data-fx='${key}']`) as HTMLElement | null,
        obj: (id: string) => container.querySelector(`[data-obj='icon:${id}']`) as HTMLElement,
        rings: () => [...container.querySelectorAll(".rp-focusring")] as HTMLElement[],
    };
}

describe("animation effects on the board", () => {
    it("binds the aura row to the object it is cast on, small and in order", () => {
        const { fxOf, obj } = draw({ "icon:b": { auras: ["spell_frost_frostnova", "spell_holy_holybolt"] } });
        const fx = fxOf("icon:b");
        expect(fx).not.toBeNull();
        expect(fx!.style.getPropertyValue("--rp-x")).toBe("70%");
        expect(fx!.style.getPropertyValue("--rp-y")).toBe("60%");
        const auras = [...fx!.querySelectorAll(".rp-fx-aura img")].map((i) => i.getAttribute("src") || "");
        expect(auras).toHaveLength(2);
        expect(auras[0]).toContain("spell_frost_frostnova");
        expect(auras[1]).toContain("spell_holy_holybolt");
        // a quarter of the object
        const px = parseFloat(fx!.style.getPropertyValue("--rp-s"));
        expect(parseFloat(fx!.style.getPropertyValue("--rp-as"))).toBe(Math.max(10, Math.round(px / 4)));
        expect(obj("b").classList.contains("is-auras")).toBe(true);
        expect(obj("a").classList.contains("is-auras")).toBe(false);
        expect(fxOf("icon:a")).toBeNull();
    });

    it("draws three warn arrows along the way of the movement, no auras without any", () => {
        const { fxOf } = draw({ "icon:a": { warn: [0.2, 0] }, "icon:b": { warn: [0, 0.1] } });
        const right = fxOf("icon:a")!.querySelector(".rp-fx-warn") as HTMLElement;
        expect(right.querySelectorAll("svg")).toHaveLength(3);
        expect(right.style.getPropertyValue("--rp-wa")).toBe("0deg");
        expect((fxOf("icon:b")!.querySelector(".rp-fx-warn") as HTMLElement).style.getPropertyValue("--rp-wa")).toBe("90deg");
        expect(fxOf("icon:a")!.querySelector(".rp-fx-auras")).toBeNull();
    });

    it("puts the actors of a step in focus: a floor circle under each, the rest steps back", () => {
        const { rings, obj } = draw({}, true, { focus: ["icon:b", "zone:none"] });
        expect(rings()).toHaveLength(1);
        expect(rings()[0].dataset.focus).toBe("icon:b");
        expect(rings()[0].classList.contains("is-foe")).toBe(true);
        expect(rings()[0].style.getPropertyValue("--rp-x")).toBe("70%");
        expect(obj("b").classList.contains("rp-unfocus")).toBe(false);
        expect(obj("a").classList.contains("rp-unfocus")).toBe(true);
    });

    it("shows no focus while the editor lights its pick", () => {
        const { rings, obj } = draw({}, false, { focus: ["icon:b"], lit: ["icon:a"] });
        expect(rings()).toHaveLength(0);
        expect(obj("a").classList.contains("rp-unfocus")).toBe(false);
    });
});
