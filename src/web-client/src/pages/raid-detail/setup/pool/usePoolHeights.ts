import { useLayoutEffect, useRef, type RefObject } from "react";

/**
 * The height the list keeps: one raider taken out or put back changes nothing,
 * so the page under the pointer stays where it is. A proposal, another raid or
 * another width (`fresh`) starts over, and an empty list gives its place back.
 */
export function keptHeight(kept: number, natural: number, before: number, now: number, fresh: boolean): number {
    if (!now) return 0;
    return fresh || Math.abs(now - before) > 1 ? natural : Math.max(kept, natural);
}

/** How high the list's content is by itself, whatever height the list keeps: measured without touching it, so the page never moves. */
const contentHeight = (list: HTMLElement) => (list.lastElementChild
    ? Math.ceil(list.lastElementChild.getBoundingClientRect().bottom - list.getBoundingClientRect().top)
    : 0);

/**
 * "Angemeldet" grows with its raiders (the page scrolls, never the list), but it does not
 * shrink with every raider placed (`--se-pp-keep`), so the page stands still while the setup
 * is built. Written straight to the body, setup-editor.css decides where it counts (not in
 * the sidebar, not on a phone).
 */
export function usePoolHeights(body: RefObject<HTMLElement | null>, count: number) {
    const last = useRef({ kept: 0, count: 0, width: 0 });

    // after every draw: what the list needs now, against what it had
    useLayoutEffect(() => {
        const list = body.current;
        if (!list) return;
        const before = last.current;
        const width = list.clientWidth;
        const kept = keptHeight(before.kept, contentHeight(list), before.count, count, width !== before.width);
        list.style.setProperty("--se-pp-keep", `${kept}px`);
        last.current = { kept, count, width };
    });
}
