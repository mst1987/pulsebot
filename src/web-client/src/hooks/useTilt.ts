import { useState } from "react";
import { readTilt, writeTilt, type BoardTilt } from "../lib/raidplan/board/stage3d";

/** The chosen view of the raid plan's map ("Oben" | "Schräg", docs/raidplan/stage3d.md), remembered in this browser under `storageKey`. */
export function useTilt(storageKey: string, fallback: BoardTilt = "tilt"): [BoardTilt, (v: BoardTilt) => void] {
    const [tilt, setTilt] = useState<BoardTilt>(() => readTilt(storageKey, fallback));
    const choose = (v: BoardTilt) => { setTilt(v); writeTilt(storageKey, v); };
    return [tilt, choose];
}
