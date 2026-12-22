import type { RefObject } from "react";
import { useDismiss } from "../../../hooks/useDismiss";

/** What a click means something on: it never counts as a click on an empty spot. */
const USED = "button, a, input, select, textarea, label, summary, [role=button], [role=tab], [role=switch], [role=menuitem], dialog, .se-drawer";

/** Whether `el` is no empty spot of the page `root` stands in: something to click on, or drawn over the page (menus and tooltips are portalled into <body>). */
function used(el: Element, root: Element | null): boolean {
    // a button that vanished with its own click is no empty spot either
    if (!el.isConnected || el.closest(USED)) return true;
    if (el === document.body || el === document.documentElement) return false;
    const page = Array.from(document.body.children).find((c) => c.contains(root));
    return !page?.contains(el);
}

/** A click on an empty spot of the page lets go of the raider picked (Esc is the editor's own key). */
export function useBlankClick(root: RefObject<HTMLElement | null>, active: boolean, onBlank: () => void) {
    useDismiss([], active, onBlank, { event: "click", escape: false, ignore: (el) => used(el, root.current) });
}
