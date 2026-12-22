// "Angemeldet" stands still while the setup is built: the list is as long as its raiders
// and keeps that height while they are placed one by one.
import { useRef, useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { keptHeight, usePoolHeights } from "../usePoolHeights";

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
        const body = useRef<HTMLDivElement>(null);
        usePoolHeights(body, count);
        return (
            <div>
                <div ref={body} data-testid="list"><div data-count={count} /></div>
                <button type="button" onClick={() => setCount((c) => c - 1)}>one</button>
                <button type="button" onClick={() => setCount(3)}>many</button>
            </div>
        );
    }

    it("writes the height to the list: one placed keeps it, many at once start over", async () => {
        const user = userEvent.setup();
        // 30 px a raider
        vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) { return { top: 0, bottom: Number(this.dataset.count || 0) * 30 } as DOMRect; });
        render(<Panel />);
        const list = screen.getByTestId("list");
        expect(list.style.getPropertyValue("--se-pp-keep")).toBe("300px");
        await user.click(screen.getByRole("button", { name: "one" }));
        expect(list.style.getPropertyValue("--se-pp-keep")).toBe("300px");
        await user.click(screen.getByRole("button", { name: "many" }));
        expect(list.style.getPropertyValue("--se-pp-keep")).toBe("90px");
    });
});
