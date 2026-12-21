// The loot history's "Charaktere" tab per game version (#543): the characters
// of the version the menu's content switch shows (#563); no filter of its own.
import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import type { AnnotatedCharacter } from "../../../api";
import { renderPage } from "../../../test/render";
import { CharactersTab } from "../CharactersTab";

function char(character: string, versionIds: string[]): AnnotatedCharacter {
    return {
        key: character.toLowerCase(), character, realm: "", count: 1, categoryIds: [], items: [],
        className: "Mage", spec: "Frost", source: "export", reportId: "", classColor: "", iconUrl: "", versionIds,
    };
}

const CHARS = [char("Anna", ["tbc"]), char("Devi Res", ["forever"])];

beforeEach(() => localStorage.clear());

describe("CharactersTab per game version (#543, #563)", () => {
    it("shows only the characters of the version it is handed", () => {
        const view = renderPage(<CharactersTab chars={CHARS} categories={[]} onChanged={() => undefined} version="tbc" />);
        expect(screen.getByText("Anna")).toBeInTheDocument();
        expect(screen.queryByText("Devi Res")).not.toBeInTheDocument();
        expect(screen.queryByRole("radiogroup", { name: "Spielversion" })).not.toBeInTheDocument();
        view.unmount();

        renderPage(<CharactersTab chars={CHARS} categories={[]} onChanged={() => undefined} version="forever" />);
        expect(screen.getByText("Devi Res")).toBeInTheDocument();
        expect(screen.queryByText("Anna")).not.toBeInTheDocument();
    });

    it("shows class and loot as icons, spec, source and other categories in tooltips", () => {
        const loot = (n: number) => ({ id: `l${n}`, itemId: n, itemName: `Item ${n}`, itemIconUrl: `https://x/${n}.jpg`, itemQuality: 4 });
        const anna = {
            ...char("Anna", ["tbc"]), count: 8, categoryIds: ["c1", "c2"], iconUrl: "https://x/frost.jpg",
            items: [1, 2, 3, 4, 5, 6, 7, 8].map(loot) as unknown as AnnotatedCharacter["items"],
        };
        const categories = [{ id: "c1", name: "Montag" }, { id: "c2", name: "PuG" }] as unknown as Parameters<typeof CharactersTab>[0]["categories"];
        renderPage(<CharactersTab chars={[anna, char("Berta", ["tbc"])]} categories={categories} onChanged={() => undefined} />);
        const row = screen.getAllByText("Anna")[0].closest("tr") as HTMLElement;
        expect(row.querySelectorAll(".hl-looticons .item-ico")).toHaveLength(6);
        expect(row.querySelector(".hl-looticons")).toHaveTextContent("8");
        expect(row.querySelector(".hl-looticons small")).toHaveTextContent("+2");
        expect(row.querySelector(".hl-charname .badge")).toHaveTextContent("+1");
        expect(row.querySelector("td:first-child [data-tip]")?.getAttribute("data-tip")).toContain("Frost");
        expect(document.querySelectorAll("thead tr")[0].querySelectorAll("th")).toHaveLength(3);
    });

    it("shows everyone without a version (no session content)", () => {
        renderPage(<CharactersTab chars={CHARS} categories={[]} onChanged={() => undefined} />);
        expect(screen.getByText("Anna")).toBeInTheDocument();
        expect(screen.getByText("Devi Res")).toBeInTheDocument();
    });
});
