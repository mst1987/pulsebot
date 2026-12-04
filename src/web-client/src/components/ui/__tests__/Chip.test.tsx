import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import Chip from "../Chip";

describe("Chip", () => {
    it("shows that it is switched on without the caller asking for a tone", () => {
        const { rerender } = render(<Chip pressed={false} onClick={vi.fn()}>Loot</Chip>);
        const chip = () => screen.getByRole("button", { name: "Loot" });
        expect(chip()).not.toHaveClass("accent");
        rerender(<Chip pressed onClick={vi.fn()}>Loot</Chip>);
        expect(chip()).toHaveClass("accent");
        expect(chip()).toHaveAttribute("aria-pressed", "true");
    });

    it("keeps a tone of the caller's own", () => {
        render(<Chip pressed tone="ok" onClick={vi.fn()}>Loot</Chip>);
        expect(screen.getByRole("button", { name: "Loot" })).toHaveClass("ok");
        expect(screen.getByRole("button", { name: "Loot" })).not.toHaveClass("accent");
    });
});
