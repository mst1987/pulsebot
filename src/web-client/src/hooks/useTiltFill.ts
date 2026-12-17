import { useCallback, useEffect, useState } from "react";
import { tiltFill } from "../lib/raidplan/board/stage3d";

/**
 * Whether the oblique editor board fills its place zoomed in - the same rule as the read view (stage3d.ts tiltFill), so what the editor
 * shows at 100 % is what /p/<token> shows on the same screen (WYSIWYG, docs/raidplan/stage3d.md). `wrapRef` goes on the element the board
 * sits in (its width is the room), `height` is the board's height (the chosen map size); `onAspect` takes the map's aspect from PlanBoard.
 * Off (top view, or a wide enough place): no fill, ky 1.
 */
export function useTiltFill(tilted: boolean, height: number): {
    wrapRef: (el: HTMLElement | null) => void;
    onAspect: (aspect: number) => void;
    aspect: number;
    fill: { aspect: number; ky: number } | null;
    ky: number;
} {
    const [el, setEl] = useState<HTMLElement | null>(null);
    const [w, setW] = useState(0);
    const [aspect, setAspect] = useState(16 / 10);
    useEffect(() => {
        if (!el) return undefined;
        const read = () => setW(el.clientWidth);
        read();
        const ro = new ResizeObserver(read);
        ro.observe(el);
        return () => ro.disconnect();
    }, [el]);
    const onAspect = useCallback((a: number) => setAspect(a), []);
    const fill = tilted ? tiltFill(w, height, aspect) : null;
    return { wrapRef: setEl, onAspect, aspect, fill, ky: fill ? fill.ky : 1 };
}
