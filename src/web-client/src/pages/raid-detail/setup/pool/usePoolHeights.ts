import { useLayoutEffect, useRef, type RefObject } from "react";

/** The list never gets lower than this: about seven raiders. */
const MIN_LIST = 280;
/** Air under the panel when groups, bench and list fill the window. */
const AIR = 20;

/** How high the list may be, so buff strip, groups, bench and list fit into one window below the top bar. */
export function listHeight(windowHeight: number, topbar: number, above: number, frame: number): number {
    return Math.max(MIN_LIST, Math.floor(windowHeight - topbar - above - frame - AIR));
}

/**
 * The height the list keeps: one raider taken out or put back changes nothing,
 * so the page under the pointer stays where it is. A proposal, another raid or
 * another width (`fresh`) starts over, and an empty list gives its place back.
 */
export function keptHeight(kept: number, natural: number, before: number, now: number, fresh: boolean): number {
    if (!now) return 0;
    return fresh || Math.abs(now - before) > 1 ? natural : Math.max(kept, natural);
}

/**
 * "Angemeldet" under the groups stands still while the setup is built: the list
 * scrolls in itself (`--se-pp-fit`) instead of making the page long, and it does
 * not shrink with every raider placed (`--se-pp-keep`). Written straight to the
 * body, setup-editor.css decides where they count (not in the sidebar, not on a phone).
 */
export function usePoolHeights(panel: RefObject<HTMLElement | null>, body: RefObject<HTMLElement | null>, count: number) {
    const last = useRef({ kept: 0, count: 0, width: 0 });

    useLayoutEffect(() => {
        const el = panel.current;
        const list = body.current;
        // everything above the panel in the layout: the buff strip, then groups and bench
        const above = Array.from(el?.parentElement?.children || []);
        above.splice(above.indexOf(el as Element));
        if (!el || !list || !above.length) return;
        const fit = () => {
            const frame = el.getBoundingClientRect();
            const inner = list.getBoundingClientRect();
            const topbar = document.querySelector(".topbar")?.getBoundingClientRect().height || 0;
            const height = frame.top - above[0].getBoundingClientRect().top;
            list.style.setProperty("--se-pp-fit", `${listHeight(window.innerHeight, topbar, height, frame.height - inner.height)}px`);
        };
        fit();
        window.addEventListener("resize", fit);
        const watch = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(fit);
        for (const part of above) watch?.observe(part);
        return () => {
            window.removeEventListener("resize", fit);
            watch?.disconnect();
        };
    }, [panel, body]);

    // after every draw: what the list needs now, against what it had
    useLayoutEffect(() => {
        const list = body.current;
        if (!list) return;
        const before = last.current;
        const width = list.clientWidth;
        const scrolled = list.scrollTop;
        list.style.setProperty("--se-pp-keep", "0px");
        const kept = keptHeight(before.kept, list.scrollHeight, before.count, count, width !== before.width);
        list.style.setProperty("--se-pp-keep", `${kept}px`);
        if (list.scrollTop !== scrolled) list.scrollTop = scrolled;
        last.current = { kept, count, width };
    });
}
