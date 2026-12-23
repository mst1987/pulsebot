// Setup-Editor (#263): the rules a render cannot see — its own stylesheet and
// class namespace, no drag-and-drop library, and the CSS decisions that were
// checked in a real browser (one fixed top row, the stacked panel, row heights,
// the lock mark, nothing clickable on a line). What the editor does is rendered in Vitest:
// src/web-client/src/pages/raid-detail/setup/__tests__/SetupEditor.test.tsx and
// SetupEditor.panel.test.tsx; the moves behind it in lib/signups/__tests__/setupEditor.test.ts.
const { read } = require("../../clientSource");

describe("setup editor conventions", () => {
    // the editor with its parts (pages/raid-detail/setup/, #438)
    const editor = read("pages", "raid-detail", "setup");
    const css = read("styles", "setup-editor.css");
    const panel = read("styles", "setup-raider.css");

    it("uses its own stylesheet and namespace, no gold", () => {
        expect(editor).toContain("import \"../../../styles/setup-editor.css\";");
        const classes = css.replace(/\/\*[\s\S]*?\*\//g, "").match(/\.[a-z][\w-]*/g) || [];
        for (const c of classes) expect(c).toMatch(/^\.(se-|wi$|btn$|is-on$)/);
        expect(css).not.toMatch(/gold|#d4af37|#ffd700/i);
    });

    it("moves raiders without a drag-and-drop library", () => {
        expect(editor).not.toMatch(/from "(react-dnd|@dnd-kit|react-beautiful-dnd)/);
    });

    it("draws the bench under a divider, across the full width", () => {
        expect(css).toMatch(/\.se-bench::before \{[^}]*border-top/);
    });

    it("keeps ONE bar over groups across the full width — no box stands open above them", () => {
        // five groups side by side: the cards are ~190 px wide, the compact ones narrower
        expect(css).toMatch(/\.se-groups \{[^}]*--se-col-min: 188px/);
        expect(css).toMatch(/\.se-compact \.se-groups \{[^}]*--se-col-min: 158px/);
        // the old top row (ping box, tiles, docked panel) and the old publish line under the bar are gone;
        // an overbooked raid says so in the bar's quiet line, no hint line any more (#811, head B)
        expect(css).not.toMatch(/\.se-topline|\.se-publish|\.se-tip-empty|\.se-bar-hint|\.se-postopts|\.se-overbooked/);
        // one number and text, no fields: colour only on what is missing or waits for the orga (December 2026)
        expect(css).not.toMatch(/\.se-count-chip|\.se-banline/);
        expect(css).toMatch(/\.se-placed b \{ font-size: 30px/);
        expect(css).toMatch(/\.se-gap-bad \{ color: var\(--high\); \}/);
        expect(css).not.toMatch(/\.se-(missing|bar-notes) \{[^}]*text-overflow/);
        // the offer to split is a cell of the tabs' row
        expect(css).toMatch(/\.se-raidtabs \{ display: contents; \}/);
        // quiet buttons keep a visible outline
        expect(css).toMatch(/\.se-bar-act \.btn\[class\*="ghost"\] \{[^}]*border: 1px solid color-mix/);
        // the bench and "Angemeldet" are rows, the summary one line
        expect(css).toMatch(/\.se-row \{ display: flex;/);
        expect(css).toMatch(/\.se-sumline \{ display: flex;/);
    });

    it("widens a small raid's groups and starts every group's places on one line (checked in Chrome at 390–1440 px)", () => {
        // the columns no group stands in drop out; the grid is never wider than --se-n cards of --se-group-max
        expect(css).toMatch(/\.se-groups \{[^}]*repeat\(auto-fit, minmax\(var\(--se-col-min\), 1fr\)\)/);
        // measured: as many columns as fit, spread evenly (five cards: 3 + 2, never 4 + 1)
        expect(css).toMatch(/\.se-groups\.se-fit \{ grid-template-columns: repeat\(var\(--se-cols\), minmax\(0, 1fr\)\)/);
        expect(css).toMatch(/\.se-groups \{[^}]*max-width: calc\(var\(--se-n\) \* var\(--se-group-max\)/);
        expect(editor).toContain("\"--se-n\": Math.max(1, count)");
        // each card takes two rows of the grid as its own: every head in a row as tall as the tallest (wrapped buffs)
        expect(css).toMatch(/\.se-groups > \.se-group \{[^}]*grid-row: span 2;[^}]*grid-template-rows: subgrid;[^}]*grid-template-columns: minmax\(0, 1fr\)/);
    });

    it("opens the raider panel as a drawer that scrolls itself, its actions always in view", () => {
        expect(css).toMatch(/\.se-drawer \{\s*position: fixed;[^}]*width: min\(480px, calc\(100vw - 32px\)\)/);
        expect(panel).toMatch(/\.rdr \{[^}]*display: flex; flex-direction: column/);
        expect(panel).toMatch(/\.rdr-scroll \{[^}]*overflow-y: auto/);
        expect(panel).toMatch(/\.rdr-foot \{ flex: none;/);
        // nothing moves when the armory answers: the first line and the character window have their height from the start
        expect(panel).toMatch(/\.rdr-first \{[^}]*height: 60px/);
        expect(panel).toMatch(/\.rdr-doll \{[^}]*height: 336px/);
    });

    it("keeps the short form beside the line compact, the name never cut off", () => {
        expect(css).toMatch(/\.se-tip \{ font-family: inherit; font-size: 13\.5px;[^}]*grid-template-columns: minmax\(0, 1fr\)/);
        expect(css).toMatch(/\.se-tip-top \{ grid-column: 1 \/ -1;/);
        expect(css).toMatch(/\.se-tip-buff \.wi \{ width: 22px/);
        expect(css).toMatch(/\.se-tip-att b \{[^}]*font-size: 28px/);
        // the name is never wrapped and never cut off; the Auto badge is not in capitals
        expect(css).toMatch(/\.se-tip-name \{[^}]*white-space: nowrap/);
        expect(css).not.toMatch(/\.se-tip-name \{[^}]*text-overflow/);
        expect(css).not.toMatch(/\.se-tip-auto \{[^}]*text-transform: uppercase/);
        expect(css).toMatch(/\.se-tip-spec\.is-on \{[^}]*border-color: var\(--accent\)/);
    });

    it("turns the drawer into a sheet from the bottom on a phone, buffs two by two", () => {
        expect(css).toMatch(/@media \(max-width: 600px\) \{\s*\.se-drawer \{ top: auto; left: 8px; right: 8px; bottom: 8px; width: auto; max-height: 85vh; \}/);
        expect(css).toMatch(/\.se-tip-buffs \{ display: grid; grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
    });

    it("marks a signup state as a square field in its colour, and peeks without getting in a drag's way", () => {
        // a field with a radius of a few pixels, never a round dot or pill; the colours are the theme's --sig-* tokens
        expect(css).toMatch(/\.se-sig \{[^}]*border-radius: 4px;/);
        for (const status of ["late", "tentative", "bench"]) expect(css).toContain(`.se-sigv-${status} { --se-sig: var(--sig-${status}); }`);
        expect(editor).not.toContain("rd-sig");
        // the peek beside the line takes no pointer events (a drop under it still lands) and sits above the drawer
        expect(css).toMatch(/\.se-peek \{ position: fixed; z-index: 70;[^}]*pointer-events: none/);
    });

    it("gives a raider and a free place one row height, so cards are equally tall", () => {
        expect(css).toMatch(/\.se-editor \{[^}]*--se-row: 46px/);
        expect(css).toMatch(/\.se-slot \{[^}]*height: var\(--se-row\)/);
        expect(css).toMatch(/\.se-ph \{[^}]*height: var\(--se-row\)/);
        expect(css).toMatch(/\.se-compact \{ --se-row: 32px; \}/);
    });

    it("draws the lock as a small corner mark that takes no width from the raider's name", () => {
        expect(css).toMatch(/\.se-slot \{ position: relative;/);
        expect(css).toMatch(/\.se-lock-mark \{ position: absolute;[^}]*width: 12px;[^}]*pointer-events: none/);
        expect(css).not.toMatch(/\.se-lock-mark \{[^}]*flex: 0 0 auto/);
    });

    it("stands still while a raider is picked or dragged: nothing folds, hints lie over what they replace", () => {
        // the folded list made the page shorter under the pointer, and the browser scrolled up (December 2026)
        for (const [rule] of css.matchAll(/[^{}]*\.se-pp-(?:dragging|picking)[^{}]*\{[^}]*\}/g)) expect(rule).not.toMatch(/height|display|margin/);
        expect(css).toMatch(/\.se-swapped > :first-child \{ visibility: hidden; \}/);
        expect(css).toMatch(/\.se-pp-take \{ position: absolute;/);
        // the list is as long as its raiders and keeps its height (usePoolHeights): no scrollbar of its own
        const body = css.match(/^\.se-pp-body \{[^}]*\}/m)[0];
        expect(body).toMatch(/min-height: var\(--se-pp-keep/);
        expect(body).not.toMatch(/overflow|max-height/);
    });

    it("keeps nothing clickable on a raider's line — the actions live in the panel", () => {
        // a button there once sat under the name and the confirm mark and could not be clicked
        expect(css).not.toMatch(/\.se-(lock|editbtn|confirmbtn) \{/);
        expect(editor).toContain("<RaiderActions a={actions} />");
        // the confirm mark is a small round badge on the spec icon's bottom right corner — the line's right stays free
        expect(css).toMatch(/\.se-slot-tile \{ position: relative;/);
        expect(css).toMatch(/\.se-confirm-mark \{ position: absolute; right: -\d+px; bottom: -\d+px;[^}]*width: 14px; height: 14px; border-radius: 50%/);
        // the picked raider wins over the green/red tint
        expect(css).toMatch(/\.se-slot\.se-picked\.se-confirmed[^{]*\{[^}]*border-color: var\(--accent\)/);
    });
});
