// The tiles of "Angemeldet": no spec on them, a second line only for what sets a
// raider apart, and who cannot simply come stands at the end of the column -
// first the used ID, then the shadowban.
import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { SetupPerson } from "../../../../../api";
import type { VermerkShortMap } from "../../../../../api/roster/vermerke";
import { t } from "../../../../../i18n";
import { formatDayDate } from "../../../../../lib/format";
import { renderPage } from "../../../../../test/render";
import { person } from "../../../../../test/fixtures/setupEditor";
import type { Interaction } from "../../Board";
import { PoolPanel } from "../PoolPanel";
import { dateTime } from "../../setupText";
import { poolBlock, poolParts, poolSection } from "../poolTile";

const START = Date.UTC(2026, 11, 11, 18, 0) / 1000;
const DAY = formatDayDate(START * 1000);
const TAKEN = { local: true as const, title: "Barrow Deeps", startTime: START };
const NOTES: VermerkShortMap = {
    ban: { level: "shadowban", reasons: { behavior: 1 } },
    warn: { level: "warning", reasons: { late_signoff: 2 } },
    hint: { level: "hint", reasons: {} },
};
const ui = (over: Partial<Interaction> = {}): Interaction => ({
    editable: true, selected: null, dragging: null, attendance: {}, suggest: null, extraRoles: {},
    onInspect: vi.fn(), onPick: vi.fn(), onDrop: vi.fn(), onDrag: vi.fn(), vermerke: NOTES, ...over,
});
const texts = (p: SetupPerson, note?: { text: string }) => poolParts(p, NOTES, note).map((x) => x.text);

describe("poolTile", () => {
    it("says nothing about a raider who can simply be placed", () => {
        expect(poolSection(person("a", "Aal"), NOTES)).toBe("");
        expect(texts(person("a", "Aal"))).toEqual([]);
        // the section says the state
        expect(texts(person("a", "Aal", { status: "tentative" }))).toEqual([]);
    });

    it("names the raid the ID went to, then the state the section no longer says", () => {
        const p = person("a", "Aal", { raidIdTaken: TAKEN, status: "tentative" });
        expect(poolSection(p, NOTES)).toBe("raidId");
        expect(texts(p)).toEqual([`Barrow Deeps · ${DAY}`, "Vielleicht"]);
        expect(texts(p, { text: "2. Char von Zibbo" })).toEqual([`Barrow Deeps · ${DAY}`, "Vielleicht", "2. Char von Zibbo"]);
    });

    it("gives the reasons of a shadowban, which wins over a used ID", () => {
        expect(texts(person("ban", "Dunkel"))).toEqual(["Verhalten"]);
        const both = person("ban", "Dunkel", { raidIdTaken: TAKEN });
        expect(poolBlock(both, NOTES)).toBe("shadowban");
        expect(texts(both)).toEqual(["Verhalten", "ID vergeben"]);
        // a shadowban without a reason still says what it is
        expect(poolParts(both, { ban: { level: "shadowban", reasons: {} } }).map((x) => x.text)[0]).toBe("Shadowban");
    });

    it("names a warning or hint in words, without a section or colour of its own", () => {
        expect(poolBlock(person("warn", "Wim"), NOTES)).toBe("");
        expect(texts(person("warn", "Wim"))).toEqual(["Warnung · Späte Abmeldung ×2"]);
        expect(texts(person("hint", "Hilde"))).toEqual(["Hinweis"]);
        // without the short forms (no right to see them) nothing of it
        expect(poolParts(person("ban", "Dunkel"))).toEqual([]);
    });

    it("says when somebody cancelled, before a used ID and behind a shadowban", () => {
        const at = Date.UTC(2026, 11, 25, 17, 40);
        const p = person("a", "Aal", { declinedAt: at });
        expect(poolSection(p, NOTES)).toBe("declined");
        expect(texts(p)).toEqual([dateTime(at)]);
        expect(texts({ ...p, raidIdTaken: TAKEN })).toEqual([dateTime(at), "ID vergeben"]);
        const banned = person("ban", "Dunkel", { declinedAt: at });
        expect(poolSection(banned, NOTES)).toBe("shadowban");
        expect(texts(banned)).toContain("Abgesagt");
    });

    it("adds what is written in the weightiest note that says something, on a line of its own", () => {
        const note = { id: "1", level: "warning" as const, reason: "late_signoff" as const, text: "", at: 1, byName: "Orga", expiresAt: null };
        const parts = poolParts(person("warn", "Wim"), NOTES, undefined, [], { warn: [note, { ...note, id: "2", text: "Kam zu spät." }] });
        expect(parts.at(-1)).toMatchObject({ text: "Kam zu spät.", line: true });
        expect(poolParts(person("warn", "Wim"), NOTES, undefined, [], { warn: [note] })).toHaveLength(1);
    });
});

describe("the tiles in \"Angemeldet\"", () => {
    const pool = [
        person("ban", "Dunkel"), person("id", "Cosma Rog", { raidIdTaken: TAKEN }), person("warn", "Wim"),
        person("may", "Bork", { status: "tentative" }), person("free", "Aal"),
    ];

    it("sorts free, warning, maybe, used ID, shadowban - the last three each under their word", () => {
        const { container } = renderPage(<PoolPanel pool={pool} ui={ui()} />);
        expect([...container.querySelectorAll(".se-slot .se-name")].map((n) => n.textContent)).toEqual(["Aal", "Wim", "Bork", "Cosma Rog", "Dunkel"]);
        expect(screen.getAllByRole("separator").map((d) => d.getAttribute("aria-label"))).toEqual(["Vielleicht · 1", "ID vergeben · 1", "Shadowban · 1"]);
    });

    it("puts who cancelled under their word, between the used ID and the shadowban", () => {
        const { container } = renderPage(<PoolPanel pool={[person("no", "Xpin", { declinedAt: START * 1000 }), ...pool]} ui={ui()} />);
        expect(screen.getAllByRole("separator").map((d) => d.getAttribute("aria-label"))).toEqual(["Vielleicht · 1", "ID vergeben · 1", "Abgesagt · 1", "Shadowban · 1"]);
        expect(container.querySelector(".se-block-declined .se-name")?.textContent).toBe("Xpin");
    });

    it("shows no spec, but says it to a screen reader with the second line", () => {
        renderPage(<PoolPanel pool={pool} ui={ui()} />);
        const tile = screen.getByRole("button", { name: new RegExp(`^Cosma Rog · .+ · Barrow Deeps · ${DAY}$`) });
        expect(tile).toHaveClass("se-block-raidId");
        expect(tile.textContent).toBe(`Cosma RogBarrow Deeps · ${DAY}`);
        const free = screen.getByRole("button", { name: /^Aal · / });
        expect(free.textContent).toBe("Aal");
        expect(free.querySelector(".se-pp-why")).toBeNull();
    });

    it("keeps a coloured tile placeable", () => {
        const onPick = vi.fn();
        renderPage(<PoolPanel pool={pool} ui={ui({ onPick })} />);
        const tile = screen.getByRole("button", { name: /^Dunkel · / });
        expect(tile).toHaveAttribute("draggable", "true");
        tile.click();
        expect(onPick).toHaveBeenCalledWith("ban", undefined);
        expect(within(tile).getByText(t("vermerke.reason.behavior"))).toBeInTheDocument();
    });
});
