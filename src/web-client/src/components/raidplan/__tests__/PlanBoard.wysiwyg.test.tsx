// WYSIWYG in the oblique view (docs/raidplan/stage3d.md): what the editor shows is what /p/<token> shows - a disc and a model keep the same
// share of the floor in both views at any board width (no size cap that only one view applies), and the oblique board is never wider than
// TILT_MAX_W in either view.
import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RaidplanIcon, RaidplanPlayer, RaidplanToken } from "../../../api";
import PlanBoard from "../PlanBoard";
import { TILT_MAX_W, boardMaxW, tiltAspect } from "../../../lib/raidplan/board/stage3d";

vi.mock("../useRaidplanModels", () => ({
    useRaidplanModels: (enabled = true) => (enabled ? { "boss-609": { key: "boss-609", size: { width: 200, height: 240 }, height: 6, dirs: 8 } } : {}),
}));

class NoResize { observe() {} unobserve() {} disconnect() {} }
vi.stubGlobal("ResizeObserver", NoResize);
const widths = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
const heights = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight");
function sized(w: number, h: number) {
    Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => w });
    Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => h });
}
afterEach(() => {
    if (widths) Object.defineProperty(HTMLElement.prototype, "clientWidth", widths);
    if (heights) Object.defineProperty(HTMLElement.prototype, "clientHeight", heights);
});

const icon: RaidplanIcon = { id: "boss", iconKey: "boss:609", label: "Boss", showLabel: false, x: 0.5, y: 0.5, size: 48, rotation: 0, mobId: "", autoFace: true, opacity: 1, lock: false, hidden: false } as RaidplanIcon;
const token = { userId: "u1", x: 0.4, y: 0.4, size: 38, opacity: 1, lock: false, hidden: false } as unknown as RaidplanToken;
const players = new Map([["u1", { userId: "u1", character: "Tank", classId: "Rogue", className: "Rogue", classColor: "", spec: "", specLabel: "", role: "tank", iconUrl: "", group: 1 } as unknown as RaidplanPlayer]]);

/** The share of the floor a disc and the boss model take: their size in canvas units over the canvas' own width. */
function shares(props: { maxHeight: number; frameAspect?: number }, w: number) {
    sized(w, Math.round(w / tiltAspect(1.6)));
    const { container, unmount } = render(
        <PlanBoard bossName="Boss" bossIcon="" mapUrl="" tokens={[token]} zones={[]} icons={[icon]} players={players} roster={[]} tilt objectScale={1.2} {...props} />,
    );
    const canvasW = parseFloat((container.querySelector(".rp-canvas") as HTMLElement).style.getPropertyValue("--rp-canvas-w"));
    const sizeOf = (sel: string) => parseFloat((container.querySelector(sel) as HTMLElement).style.getPropertyValue("--rp-s"));
    const maxW = (container.querySelector("[data-rp-board]") as HTMLElement).style.getPropertyValue("--rp-maxw");
    const out = { disc: sizeOf("[data-obj='token:u1']") / canvasW, model: sizeOf("[data-obj='icon:boss']") / canvasW, maxW };
    unmount();
    return out;
}

describe("editor and read view draw the oblique board alike", () => {
    it("a disc and a model keep the same share of the floor in both views, at 1500 and at 2000 px", () => {
        // the editor: the chosen map height; the read view: the cut picture's height - the board widths differ, the shares must not
        const editor = shares({ maxHeight: 640 }, 974);
        const read1500 = shares({ maxHeight: 800 }, 1474);
        const read2000 = shares({ maxHeight: 1100 }, 1740);
        expect(editor.disc).toBeGreaterThan(0);
        expect(editor.model).toBeGreaterThan(0);
        for (const r of [read1500, read2000]) {
            expect(r.disc).toBeCloseTo(editor.disc, 9);
            expect(r.model).toBeCloseTo(editor.model, 9);
        }
    });

    it("the oblique board is never wider than TILT_MAX_W, in the editor and the read view", () => {
        expect(shares({ maxHeight: 1100 }, 1740).maxW).toBe(`${TILT_MAX_W}px`);
        expect(shares({ maxHeight: 500 }, 1740).maxW).toBe(`${Math.round(500 * tiltAspect(1.6))}px`);
        expect(boardMaxW(1100, 2, false)).toBe("2200px");
        expect(boardMaxW(undefined, 2, true)).toBe(`min(calc((100vh - 420px) * 2), ${TILT_MAX_W}px)`);
    });

    it("a narrow place fills the frame in both views alike (frameAspect), and keeps the shares", () => {
        const filled = shares({ maxHeight: 600, frameAspect: 366 / 600 }, 366);
        const editor = shares({ maxHeight: 640 }, 974);
        expect(filled.disc).toBeCloseTo(editor.disc, 9);
    });
});
