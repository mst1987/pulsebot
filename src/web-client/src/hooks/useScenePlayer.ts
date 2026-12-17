import { useCallback, useEffect, useRef, useState } from "react";
import type { RaidplanScene } from "../api";
import { frameAt, stepCrossed } from "../lib/raidplan/anim/scene";

/** The speeds the player offers; it starts at the calm one, so every step can be followed. */
export const SPEEDS = [0.5, 0.75, 1, 2] as const;
export const DEFAULT_SPEED = 0.75;
/** How long (real seconds) the player holds at the start of every step, so its heading shows before anything of it moves. */
export const STEP_HOLD_S = 1;

/** Whether the visitor asked the system for less motion: the player then shows frame by frame, without blending. */
export function prefersLessMotion(): boolean {
    return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export type ScenePlayer = {
    /** seconds into the scene */
    t: number;
    playing: boolean;
    speed: number;
    loop: boolean;
    /** frame by frame without blending (prefers-reduced-motion) */
    still: boolean;
    play: () => void;
    pause: () => void;
    toggle: () => void;
    seek: (t: number) => void;
    /** to the start of frame k (clamped) */
    toFrame: (k: number) => void;
    setSpeed: (v: number) => void;
    setLoop: (v: boolean) => void;
};

/**
 * Plays a scene (lib/raidplan/anim/scene.ts): the time runs with requestAnimationFrame at the chosen speed, stops at the end or starts
 * again when the scene loops. A new scene starts from 0 (and plays when `autoplay`). Pure state: what is drawn at `t` is boardAt's job.
 */
export function useScenePlayer(scene: RaidplanScene | null, { autoplay = false }: { autoplay?: boolean } = {}): ScenePlayer {
    const [t, setT] = useState(0);
    const [playing, setPlaying] = useState(false);
    const [speed, setSpeed] = useState<number>(DEFAULT_SPEED);
    const [loop, setLoop] = useState(false);
    const [still] = useState(prefersLessMotion);
    const length = scene ? scene.length : 0;
    const tRef = useRef(0);
    tRef.current = t;
    // real time until which the player holds at a step's start (0: not holding); shared with seek / toFrame, which end a hold
    const holdUntil = useRef(0);
    // a jump to a step's start (toFrame): the next tick holds there too, as if the time had run into it
    const holdNext = useRef(false);

    useEffect(() => {
        setT(0);
        setLoop(!!scene && scene.loop);
        setPlaying(!!scene && autoplay);
        holdUntil.current = 0;
        holdNext.current = false;
    }, [scene ? scene.id : "", autoplay]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        if (!playing || !scene || length <= 0) return undefined;
        let last = 0;
        let raf = 0;
        const tick = (now: number) => {
            const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
            last = now;
            if (holdNext.current) {
                holdNext.current = false;
                if (!still) holdUntil.current = now + STEP_HOLD_S * 1000;
            }
            if (holdUntil.current) {
                if (now < holdUntil.current) { raf = window.requestAnimationFrame(tick); return; }
                holdUntil.current = 0;
            }
            let next = tRef.current + dt * speed;
            const step = still ? null : stepCrossed(scene, tRef.current, next);
            if (step !== null) { next = step; holdUntil.current = now + STEP_HOLD_S * 1000; }
            if (next >= length) {
                if (loop) next %= length;
                else { setT(length); setPlaying(false); return; }
            }
            setT(next);
            raf = window.requestAnimationFrame(tick);
        };
        raf = window.requestAnimationFrame(tick);
        return () => window.cancelAnimationFrame(raf);
    }, [playing, scene, length, speed, loop, still]);

    const play = useCallback(() => {
        // at the end, play starts again from the beginning
        if (tRef.current >= length) setT(0);
        setPlaying(true);
    }, [length]);
    const pause = useCallback(() => setPlaying(false), []);
    const toggle = useCallback(() => (playing ? pause() : play()), [playing, play, pause]);
    // scrubbing ends a hold: the time goes on from where it was put
    const seek = useCallback((v: number) => {
        holdUntil.current = 0;
        holdNext.current = false;
        setT(Math.max(0, Math.min(length, v)));
    }, [length]);
    // a jump to a step (not the first): it gets its rest moment once it plays, like a step the time runs into
    const toFrame = useCallback((k: number) => {
        if (!scene || scene.frames.length === 0) return;
        const i = Math.max(0, Math.min(scene.frames.length - 1, k));
        holdUntil.current = 0;
        holdNext.current = i > 0;
        tRef.current = scene.frames[i].at;
        setT(scene.frames[i].at);
    }, [scene]);
    return { t, playing, speed, loop, still, play, pause, toggle, seek, toFrame, setSpeed, setLoop };
}

/** The frame on at the player's time (0 without a scene). */
export function currentFrame(scene: RaidplanScene | null, t: number): number {
    return scene ? frameAt(scene, t) : 0;
}
