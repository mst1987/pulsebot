// The bar's sentence (BarFigures.tsx): only what is missing or too many, in words.
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { StoredSetup } from "../../../../api";
import { inLang } from "../../../../test/i18n";
import { BarFigures } from "../BarFigures";
import { editorData } from "../../../../test/fixtures/setupEditor";

type Counts = { tank: number; healer: number; dps: number; size?: number };

/** A 25-man: 2 tanks, 5-6 healers, the rest damage dealers. */
function setupOf({ tank, healer, dps, size = 25 }: Counts): StoredSetup {
    const setup = editorData().setup!;
    const count = tank + healer + dps;
    return {
        ...setup,
        checks: {
            ...setup.checks, leader: undefined, size: { count, size, ok: count === size },
            roles: {
                tank: { count: tank, min: 2, max: 2, ok: tank === 2 }, healer: { count: healer, min: 5, max: 6, ok: healer >= 5 && healer <= 6 },
                melee: { count: 0, min: 0, max: null, ok: true }, ranged: { count: dps, min: 0, max: null, ok: true },
            },
        },
    };
}

function sentence(counts: Counts) {
    const { container, unmount } = render(<BarFigures setup={setupOf(counts)} publish={undefined} notes={[]} />);
    const text = container.querySelector(".se-missing")!.textContent;
    unmount();
    return text;
}

describe("BarFigures", () => {
    it.each<[Counts, string]>([
        [{ tank: 2, healer: 3, dps: 11 }, "Es fehlen 2 Heiler und 6 DD"],
        [{ tank: 0, healer: 0, dps: 0 }, "Es fehlen 2 Tanks, 5 Heiler und 17 DD"],
        [{ tank: 1, healer: 6, dps: 17 }, "Es fehlt 1 Tank"],
        [{ tank: 2, healer: 5, dps: 17 }, "Keine Rolle fehlt, noch 1 Platz frei"],
        [{ tank: 2, healer: 6, dps: 17 }, "Alle Rollen sind besetzt"],
        [{ tank: 3, healer: 6, dps: 16 }, "Es fehlt 1 DD, 1 Tank zu viel"],
        [{ tank: 3, healer: 7, dps: 17 }, "1 Tank und 1 Heiler zu viel"],
    ])("says %o as \"%s\"", (counts, text) => {
        expect(sentence(counts)).toBe(text);
    });

    it("speaks English", async () => {
        await inLang("en", () => {
            expect(sentence({ tank: 2, healer: 3, dps: 11 })).toBe("Missing 2 healers and 6 DPS");
            expect(sentence({ tank: 2, healer: 6, dps: 17 })).toBe("Every role is filled");
        });
    });

    it("counts without a size too, and adds the notes after the state", () => {
        const setup = setupOf({ tank: 2, healer: 5, dps: 1, size: 0 });
        const { container } = render(<BarFigures setup={setup} publish={undefined} notes={[{ key: "a", text: "2 fixiert", tip: "x" }]} />);
        expect(container.querySelector(".se-placed")).toHaveTextContent("8 eingeteilt");
        expect(container.querySelector(".se-bar-notes")).toHaveTextContent("Entwurf. 2 fixiert");
        expect(container.querySelector(".se-state")).toHaveClass("se-state", { exact: true });
    });
});
