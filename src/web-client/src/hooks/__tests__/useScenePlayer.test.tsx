// The scene player (docs/raidplan/animation.md): it holds a moment at the start of every step so its heading shows first, then goes on
// without a jump; with less motion it does not hold; a jump to a step gets the same rest moment, scrubbing ends a hold.
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RaidplanScene } from "../../api";
import { STEP_HOLD_S, useScenePlayer } from "../useScenePlayer";

// a hand-driven requestAnimationFrame: `frame(ms)` moves the clock on and runs what waits for the next frame
let now = 0;
let queue: FrameRequestCallback[] = [];
function frame(ms: number) {
    now += ms;
    const run = queue;
    queue = [];
    act(() => { for (const cb of run) cb(now); });
}
/** Runs `n` frames of `ms` each. */
function frames(n: number, ms = 50) { for (let i = 0; i < n; i++) frame(ms); }

const scene = (over: Partial<RaidplanScene> = {}): RaidplanScene => ({
    id: "s", title: "S", loop: false, length: 4, stepId: "", loops: [],
    frames: [{ id: "a", at: 0, caption: "", changes: [] }, { id: "b", at: 1, caption: "", changes: [] }, { id: "c", at: 3, caption: "", changes: [] }],
    ...over,
});
const lessMotion = (on: boolean) => {
    window.matchMedia = vi.fn().mockImplementation((q: string) => ({ matches: on && q.includes("reduce"), media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
};

beforeEach(() => {
    now = 1000;
    queue = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => { queue.push(cb); return queue.length; });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => { queue = []; });
    lessMotion(false);
});
afterEach(() => vi.restoreAllMocks());

describe("useScenePlayer", () => {
    it("holds at a step's start, then goes on from there without a jump", () => {
        const sc = scene();
        const { result } = renderHook(() => useScenePlayer(sc));
        act(() => { result.current.seek(0.9); result.current.setSpeed(1); });
        act(() => result.current.play());
        frame(0); // first frame: no time yet
        frame(100); // 0.9 -> 1.0 crosses step b: stops exactly there
        expect(result.current.t).toBe(1);
        frames(Math.floor((STEP_HOLD_S * 1000) / 50) - 1);
        expect(result.current.t).toBe(1);
        frames(2); // the hold is over: on by one frame's time, not by the whole hold
        expect(result.current.t).toBeGreaterThan(1);
        expect(result.current.t).toBeLessThan(1.11);
    });

    it("does not hold when the visitor asked for less motion", () => {
        lessMotion(true);
        const sc = scene();
        const { result } = renderHook(() => useScenePlayer(sc));
        act(() => { result.current.seek(0.9); result.current.setSpeed(1); });
        act(() => result.current.play());
        frame(0);
        frames(4, 50);
        expect(result.current.t).toBeCloseTo(1.1);
    });

    it("starts again at 0 when the scene loops, without holding at the first frame", () => {
        const sc = scene({ loop: true });
        const { result } = renderHook(() => useScenePlayer(sc));
        act(() => { result.current.seek(3.95); result.current.setSpeed(1); });
        act(() => result.current.play());
        frame(0);
        frame(100);
        expect(result.current.playing).toBe(true);
        expect(result.current.t).toBeCloseTo(0.05);
        frame(50);
        expect(result.current.t).toBeCloseTo(0.1);
    });

    it("scrubbing during a hold ends it", () => {
        const sc = scene();
        const { result } = renderHook(() => useScenePlayer(sc));
        act(() => { result.current.seek(0.9); result.current.setSpeed(1); });
        act(() => result.current.play());
        frame(0);
        frame(100);
        expect(result.current.t).toBe(1);
        act(() => result.current.seek(2));
        frame(50);
        frame(50);
        expect(result.current.t).toBeCloseTo(2.1);
    });

    it("a jump to a step gives it its rest moment once it plays; to the first step it does not", () => {
        const sc = scene();
        const { result } = renderHook(() => useScenePlayer(sc));
        act(() => result.current.setSpeed(1));
        act(() => result.current.toFrame(2));
        act(() => result.current.play());
        frame(0);
        frames(Math.floor((STEP_HOLD_S * 1000) / 50) - 1);
        expect(result.current.t).toBe(3);
        frames(3);
        expect(result.current.t).toBeGreaterThan(3);

        act(() => result.current.pause());
        act(() => result.current.toFrame(0));
        act(() => result.current.play());
        frame(0);
        frame(50);
        expect(result.current.t).toBeCloseTo(0.05);
    });
});
