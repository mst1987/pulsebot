// The board draws every object in one stacking context (.rp-stack) by the one layer order (docs/raidplan/board.md "Ebenen"):
// a melee area brought to the front draws above the boss icon, sent back below it - the editor and /p/<token> alike.
import { fireEvent, render } from "@testing-library/react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { RaidplanIcon, RaidplanMark, RaidplanPlayer, RaidplanSlot, RaidplanText, RaidplanToken, RaidplanZone } from "../../../api";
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
        expect(d.up).toBeGreaterThan(d.area);
        expect(d.up).toBeLessThan(d.icon);
    });

    it("the upright content of two overlapping role areas lies above both areas (as before: all areas, then their content)", () => {
        const { container } = render(<PlanBoard bossName="Boss" bossIcon="" mapUrl="" tokens={[]} zones={[melee(), { ...melee(), id: "r", role: "ranged", x: 0.4 } as RaidplanZone]} icons={[boss()]} players={new Map()} roster={[]} />);
        const zis = (sel: string) => Array.from(container.querySelectorAll(sel)).map((el) => Number((el as HTMLElement).style.getPropertyValue("--rp-zi")));
        const areas = zis(".rp-zone");
        const ups = zis(".rp-rg-up");
        expect(areas).toHaveLength(2);
        expect(ups).toHaveLength(2);
        expect(Math.min(...ups)).toBeGreaterThan(Math.max(...areas));
        expect(Math.max(...ups)).toBeLessThan(zis("[data-obj='icon:b']")[0]);
    });

    it("the melee area in front draws above the boss icon, the boss in front above the area", () => {
        const front = draw([melee(301)], [boss()]);
        expect(front.area).toBeGreaterThan(front.icon);
        expect(front.up).toBeGreaterThan(front.icon);
        const back = draw([melee()], [boss(-301)]);
        expect(back.icon).toBeLessThan(back.area);
    });
});

describe("the grips of a selected area", () => {
    it("lie outside .rp-stack in a frame at the area's place and turn, so an icon on a corner never covers them", () => {
        const onObjectDown = vi.fn();
        const turned = { ...melee(), rotation: 30 } as RaidplanZone;
        const { container } = render(<PlanBoard bossName="Boss" bossIcon="" mapUrl="" tokens={[]} zones={[turned]} icons={[boss(301)]} players={new Map()} roster={[]} selected={{ kind: "zone", id: "m" }} onObjectDown={onObjectDown} />);
        expect(container.querySelector(".rp-zone .rp-handle")).toBeNull();
        const frame = container.querySelector(".rp-zone-grips") as HTMLElement;
        expect(frame).not.toBeNull();
        expect(frame.closest(".rp-stack")).toBeNull();
        expect(frame.getAttribute("data-obj")).toBe("zone:m");
        expect(frame.style.getPropertyValue("--rp-x")).toBe("30%");
        expect(frame.style.getPropertyValue("--rp-w")).toBe("40%");
        expect(frame.style.transform).toBe("rotate(30deg)");
        expect(frame.querySelectorAll(".rp-handle")).toHaveLength(9);
        fireEvent.pointerDown(frame.querySelector(".rp-h-se") as HTMLElement);
        expect(onObjectDown).toHaveBeenCalledWith(expect.anything(), "zone", "m", "se");
        fireEvent.pointerDown(frame.querySelector(".rp-h-zrot") as HTMLElement);
        expect(onObjectDown).toHaveBeenLastCalledWith(expect.anything(), "zone", "m", "rot");
    });

    it("are not drawn in the read view, for a locked area or one not selected", () => {
        const sel = { kind: "zone" as const, id: "m" };
        expect(render(<PlanBoard bossName="Boss" bossIcon="" mapUrl="" tokens={[]} zones={[melee()]} players={new Map()} roster={[]} selected={sel} />).container.querySelector(".rp-zone-grips")).toBeNull();
        expect(render(<PlanBoard bossName="Boss" bossIcon="" mapUrl="" tokens={[]} zones={[{ ...melee(), lock: true }]} players={new Map()} roster={[]} selected={sel} onObjectDown={vi.fn()} />).container.querySelector(".rp-zone-grips")).toBeNull();
        expect(render(<PlanBoard bossName="Boss" bossIcon="" mapUrl="" tokens={[]} zones={[melee()]} players={new Map()} roster={[]} onObjectDown={vi.fn()} />).container.querySelector(".rp-zone-grips")).toBeNull();
    });
});

const player = (userId: string, character: string, group: number): RaidplanPlayer => ({ userId, character, classId: "Rogue", className: "Rogue", classColor: "", spec: "", specLabel: "", role: "melee", iconUrl: "", group }) as RaidplanPlayer;
const group = { id: "g", kind: "group", n: 1, label: "", x: 0.5, y: 0.5, userId: "", size: 38, hideMembers: false, split: true, offsets: {}, placed: true, opacity: 1, lock: false, hidden: false } as unknown as RaidplanSlot;
const mark = { id: "k", mark: "skull", x: 0.2, y: 0.2, size: 34, opacity: 1, lock: false, hidden: false } as unknown as RaidplanMark;
const text = { id: "t", text: "Fear", x: 0.6, y: 0.6, color: "#fff", size: 18, opacity: 1, lock: false, hidden: false } as unknown as RaidplanText;
const token = (userId: string) => ({ userId, x: 0.7, y: 0.7, size: 38, opacity: 1, lock: false, hidden: false }) as unknown as RaidplanToken;

function drawGroup(extra: { me?: string; onObjectDown?: () => void } = {}) {
    const roster = [player("u1", "Kargoth", 1), player("u2", "Vexa", 1)];
    const players = new Map([...roster, player("u9", "Liora", 2)].map((p) => [p.userId, p]));
    const { container } = render(<PlanBoard bossName="Boss" bossIcon="" mapUrl="" tokens={[token("u9")]} slots={[group]} marks={[mark]} icons={[boss()]} texts={[text]} players={players} roster={roster} me={extra.me} onObjectDown={extra.onObjectDown} />);
    const zi = (el: Element | null) => Number((el as HTMLElement).style.getPropertyValue("--rp-zi"));
    return { container, zi };
}

describe("a group keeps the places it always had", () => {
    it("its chip draws above tokens and texts, its ring below marks and icons, its raiders below the tokens", () => {
        const { container, zi } = drawGroup({ onObjectDown: vi.fn() });
        const chip = zi(container.querySelector("[data-obj='slot:g']"));
        const tok = zi(container.querySelector("[data-obj='token:u9']"));
        const txt = zi(container.querySelector("[data-obj='text:t']"));
        expect(container.querySelector(".rp-groupchip")).not.toBeNull();
        expect(chip).toBeGreaterThan(tok);
        expect(chip).toBeGreaterThan(txt);
        const ring = zi(container.querySelector(".rp-groupring"));
        expect(ring).toBeLessThan(zi(container.querySelector("[data-obj='mark:k']")));
        expect(ring).toBeLessThan(zi(container.querySelector("[data-obj='icon:b']")));
        const members = Array.from(container.querySelectorAll(".rp-member")).map(zi);
        expect(members.length).toBeGreaterThan(0);
        for (const m of members) {
            expect(m).toBeGreaterThan(zi(container.querySelector("[data-obj='icon:b']")));
            expect(m).toBeLessThan(tok);
        }
    });

    it("the own token is marked is-me in both views; only the read view (not is-editable) lifts it by CSS", () => {
        const editor = drawGroup({ me: "u9", onObjectDown: vi.fn() }).container.querySelector("[data-obj='token:u9']") as HTMLElement;
        expect(editor.classList.contains("is-me")).toBe(true);
        expect(editor.classList.contains("is-editable")).toBe(true);
        const read = drawGroup({ me: "u9" }).container.querySelector("[data-obj='token:u9']") as HTMLElement;
        expect(read.classList.contains("is-me")).toBe(true);
        expect(read.classList.contains("is-editable")).toBe(false);
    });
});
