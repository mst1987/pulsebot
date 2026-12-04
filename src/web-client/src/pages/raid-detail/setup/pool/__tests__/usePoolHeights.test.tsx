// "Angemeldet" stands still while the setup is built: how high its list may be, and
// that it keeps that height while raiders are placed one by one.
import { useRef, useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { keptHeight, listHeight, usePoolHeights } from "../usePoolHeights";

describe("listHeight", () => {
    it("leaves groups, bench and list one window below the top bar", () => {
        // 950 px window, 66 px top bar, 453 px groups and bench, 68 px panel head and frame, 20 px air
        expect(listHeight(950, 66, 453, 68)).toBe(343);
    });

    it("never gets lower than about seven raiders", () => {
        expect(listHeight(700, 66, 800, 68)).toBe(280);
    });
});

describe("keptHeight", () => {
    it("keeps the height when one raider is placed, and grows when one comes back", () => {
        expect(keptHeight(320, 284, 24, 23, false)).toBe(320);
        expect(keptHeight(320, 356, 24, 25, false)).toBe(356);
    });

    it("starts over after a proposal and at another width, and gives the place back when empty", () => {
        expect(keptHeight(320, 140, 24, 8, false)).toBe(140);
        expect(keptHeight(320, 140, 24, 24, true)).toBe(140);
        expect(keptHeight(320, 40, 1, 0, false)).toBe(0);
    });
});

describe("usePoolHeights", () => {
    afterEach(() => vi.restoreAllMocks());

    function Panel() {
        const [count, setCount] = useState(10);
        const panel = useRef<HTMLElement>(null);
        const body = useRef<HTMLDivElement>(null);
        usePoolHeights(panel, body, count);
        return (
            <div>
                <div />
                <section ref={panel}><div ref={body} data-testid="list" data-count={count} /></section>
                <button type="button" onClick={() => setCount((c) => c - 1)}>one</button>
                <button type="button" onClick={() => setCount(3)}>many</button>
            </div>
        );
    }

    it("writes both heights to the list: one placed keeps it, many at once start over", async () => {
        const user = userEvent.setup();
        // 30 px a raider
        vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function (this: HTMLElement) { return Number(this.dataset.count || 0) * 30; });
        render(<Panel />);
        const list = screen.getByTestId("list");
        expect(list.style.getPropertyValue("--se-pp-fit")).toMatch(/^\d+px$/);
        expect(list.style.getPropertyValue("--se-pp-keep")).toBe("300px");
        await user.click(screen.getByRole("button", { name: "one" }));
        expect(list.style.getPropertyValue("--se-pp-keep")).toBe("300px");
        await user.click(screen.getByRole("button", { name: "many" }));
        expect(list.style.getPropertyValue("--se-pp-keep")).toBe("90px");
    });
});
