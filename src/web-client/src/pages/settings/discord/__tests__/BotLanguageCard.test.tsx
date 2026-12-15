// Server-Einstellungen → Bot-Auftritt, "Sprache" (#924/#1169): with a server picked
// an own value over the global default; the default itself is only shown here
// (it is edited under Bot & Verbund › Spielversionen).
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import BotLanguageCard from "../BotLanguageCard";

const base = { value: "de" as const, own: true, defaultValue: "en" as const, server: "Pulse" };

describe("BotLanguageCard", () => {
    it("shows the server's own language, the default beside it and explains the setting", () => {
        render(<BotLanguageCard {...base} onChange={vi.fn()} />);
        const group = screen.getByRole("radiogroup", { name: "Sprache der Bot-Nachrichten" });
        expect(group.querySelector("[aria-checked=true]")).toHaveTextContent("Deutsch");
        expect(screen.getByText("Standard aller Server: English")).toBeInTheDocument();
        expect(screen.getByRole("switch", { name: "Eigener Wert für Pulse: Sprache" })).toBeChecked();
        expect(screen.getByText(/Standard für alle Raider.*\/language/)).toBeInTheDocument();
    });

    it("hands the other language to the draft as the server's own value", async () => {
        const onChange = vi.fn();
        render(<BotLanguageCard {...base} onChange={onChange} />);
        await userEvent.click(screen.getByRole("radio", { name: "English" }));
        expect(onChange).toHaveBeenCalledWith({ botLanguage: "en", botLanguageOwn: true });
    });

    it("drops the own value with \"Auf Standard zurücksetzen\" and with the switch", async () => {
        const onChange = vi.fn();
        render(<BotLanguageCard {...base} onChange={onChange} />);
        await userEvent.click(screen.getByRole("button", { name: "Auf Standard zurücksetzen" }));
        expect(onChange).toHaveBeenLastCalledWith({ botLanguage: "en", botLanguageOwn: false });
        await userEvent.click(screen.getByRole("switch", { name: "Eigener Wert für Pulse: Sprache" }));
        expect(onChange).toHaveBeenLastCalledWith({ botLanguage: "en", botLanguageOwn: false });
    });

    it("follows the default without an own value and names where it is changed", async () => {
        const onChange = vi.fn();
        render(<BotLanguageCard {...base} own={false} value="en" onChange={onChange} />);
        expect(screen.queryByRole("radiogroup")).toBeNull();
        expect(screen.getByText(/Mit dem Standard synchronisiert/)).toHaveTextContent("Mit dem Standard synchronisiert: English.");
        expect(screen.getByText("Bot & Verbund › Spielversionen")).toBeInTheDocument();
        await userEvent.click(screen.getByRole("switch", { name: "Eigener Wert für Pulse: Sprache" }));
        expect(onChange).toHaveBeenCalledWith({ botLanguage: "en", botLanguageOwn: true });
    });

    it("never edits the default: without a server only the default is shown", () => {
        render(<BotLanguageCard {...base} own={false} server="" onChange={vi.fn()} />);
        expect(screen.queryByRole("radiogroup")).toBeNull();
        expect(screen.queryByRole("switch")).toBeNull();
        expect(screen.getByText("Standard aller Server")).toBeInTheDocument();
    });
});
