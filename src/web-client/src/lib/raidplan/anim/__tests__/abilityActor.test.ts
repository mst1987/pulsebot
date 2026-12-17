// A boss ability on the board is a zone, so a scene plays it like any zone (docs/raidplan/abilities.md): it appears, moves, grows round
// its middle and a cone turns, and it keeps its catalog id, icon and opening while doing so.
import { describe, expect, it } from "vitest";
import type { RaidplanChange, RaidplanScene } from "../../../../api";
import { boardAfter, boardAt, type SceneBoard } from "../scene";

const look = { opacity: 1, hidden: false };
const cone = { id: "z1", x: 0.4, y: 0.4, w: 0.2, h: 0.32, rotation: 0, shape: "cone", arcSpan: 60, ability: "d:f-deep-breath", icon: "spell_fire_fire", ...look, hidden: true };
const board = () => ({ tokens: [], slots: [], icons: [], marks: [], zones: [cone], lines: [], texts: [], autoPos: {}, autoStyle: {} }) as SceneBoard & { zones: (typeof cone)[] };
const ch = (obj: string, over: Partial<RaidplanChange> = {}): RaidplanChange => ({ obj, delay: 0, dur: 1, ease: "linear", ...over });
const breath: RaidplanScene = {
    id: "s", title: "Deep Breath", loop: false, length: 6, stepId: "", loops: [],
    frames: [
        { id: "f0", at: 0, caption: "", changes: [] },
        { id: "f1", at: 1, caption: "Sie atmet", changes: [ch("zone:z1", { hidden: false, dur: 0 })] },
        { id: "f2", at: 2, caption: "Sie dreht sich", changes: [ch("zone:z1", { x: 0.2, y: 0.3, scale: 2, rotation: 90, dur: 2 })] },
    ],
};

describe("an ability zone in a scene", () => {
    it("stays hidden until its frame, then appears", () => {
        expect(boardAt(board(), breath, 0.5).board.zones[0].hidden).toBe(true);
        expect(boardAt(board(), breath, 1.5).board.zones[0].hidden).toBe(false);
    });
    it("moves, grows round its middle and turns, keeping what it is", () => {
        const z = boardAfter(board(), breath, 2).board.zones[0] as typeof cone;
        expect(z.w).toBeCloseTo(0.4);
        expect(z.h).toBeCloseTo(0.64);
        expect(z.x).toBeCloseTo(0.2 - 0.1);
        expect(z.y).toBeCloseTo(0.3 - 0.16);
        expect(z.rotation).toBe(90);
        expect(z).toMatchObject({ hidden: false, shape: "cone", arcSpan: 60, ability: "d:f-deep-breath", icon: "spell_fire_fire" });
        const half = boardAt(board(), breath, 3).board.zones[0] as typeof cone;
        expect(half.w).toBeCloseTo(0.3);
        expect(half.rotation).toBe(45);
    });
});
