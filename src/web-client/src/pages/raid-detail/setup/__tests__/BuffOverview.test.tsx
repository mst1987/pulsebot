// The buffs as icons in the strip and as a list with names in "Details".
import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { t } from "../../../../i18n";
import { renderPage } from "../../../../test/render";
import type { BuffCover, BuffSource } from "../../../../lib/signups/setupBuffs";
import { BuffIcons, BuffList } from "../BuffOverview";

const who = (character: string): BuffSource => ({ userId: character, character, classColor: "#ff7c0a", group: 1 });
const buff = (name: string, over: Partial<BuffCover> = {}): BuffCover => ({
    key: name, name, icon: "x", required: false, present: true, by: [who("Ignis")], waiting: [], from: ["Druide"], ...over,
});
const LIST = [buff("Arkane Brillanz"), buff("Gabe der Wildnis", { present: false, by: [], waiting: [who("Baumbart"), who("Fell")] })];

describe("BuffIcons", () => {
    it("shows every buff in its place, the missing one marked, with who brings it or could", () => {
        renderPage(<BuffIcons title="Raid-Buffs" tip="" list={LIST} />);
        const [there, gap] = within(screen.getByRole("list", { name: "Raid-Buffs" })).getAllByRole("listitem");
        expect(there).not.toHaveClass("se-miss");
        expect(there).toHaveAttribute("data-tip-sub", t("setup.buffs.by", { list: "Ignis" }));
        expect(gap).toHaveClass("se-miss");
        expect(gap).toHaveAttribute("data-tip", "Gabe der Wildnis fehlt");
        expect(gap.getAttribute("data-tip-sub")).toContain("Angemeldet: Baumbart, Fell");
        expect(screen.getByText("1/2")).toBeInTheDocument();
    });

    it("warns about raid buffs, not about debuffs — and always about a required one", () => {
        const { container, rerender } = renderPage(<BuffIcons title="a" tip="" list={LIST} />);
        expect(container.querySelector(".se-cover")).toHaveClass("se-cover-mid");
        rerender(<BuffIcons title="a" tip="" list={LIST} calm />);
        expect(container.querySelector(".se-cover")).toHaveClass("se-cover-calm");
        rerender(<BuffIcons title="a" tip="" list={[{ ...LIST[1], required: true }]} calm />);
        expect(container.querySelector(".se-cover")).toHaveClass("se-cover-bad");
    });
});

describe("BuffList", () => {
    it("starts with what is missing and who of the signed up could bring it", () => {
        renderPage(<BuffList title="Raid-Buffs" tip="" list={LIST} />);
        const rows = within(screen.getByRole("region", { name: "Raid-Buffs" })).getAllByRole("listitem");
        expect(rows[0]).toHaveTextContent("Gabe der Wildnis");
        expect(rows[0]).toHaveTextContent("fehlt · frei: Baumbart +1");
        expect(rows[1]).toHaveTextContent("Arkane BrillanzIgnis");
    });

    it("names the class when nobody signed up brings it, and asks for another one when the one in the groups cannot bring both", () => {
        renderPage(<BuffList title="x" tip="" list={[buff("A", { present: false, by: [] }), buff("B", { present: false, required: true })]} />);
        const [both, none] = screen.getAllByRole("listitem");
        expect(both).toHaveTextContent("fehlt · braucht noch: Druide");
        expect(both).toHaveTextContent(t("setup.buffs.required"));
        expect(none).toHaveTextContent("fehlt · Druide");
    });
});
