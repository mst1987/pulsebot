// The log channel rows of Einstellungen → Log-Auswertung (#921): one row per
// channel with its game version. A channel added here has no version yet (the
// server takes the category's on save), "Nach Log-Seite" is the empty version.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { useState } from "react";
import type { LogChannelInput, TextChannel } from "../../../api";
import { LogChannelsField } from "../SettingsFields";

const versions = [{ id: "tbc", label: "TBC Anniversary" }, { id: "forever", label: "WoW Forever" }];
const channels: TextChannel[] = [{ id: "c1", name: "logs", category: "╭ ・ Raids TBC" }, { id: "c2", name: "forever-logs", category: "" }];

function Harness({ start, chans = channels, spy }: { start: LogChannelInput[]; chans?: TextChannel[]; spy: (e: LogChannelInput[]) => void }) {
    const [entries, setEntries] = useState(start);
    return <LogChannelsField entries={entries} channels={chans} versions={versions} onChange={(e) => { setEntries(e); spy(e); }} />;
}

describe("LogChannelsField", () => {
    it("shows each channel with its category and version", () => {
        render(<Harness start={[{ channelId: "c1", versionId: "tbc" }, { channelId: "c2", versionId: "" }]} spy={vi.fn()} />);
        expect(screen.getByText("#logs")).toBeInTheDocument();
        expect(screen.getByText("Raids TBC")).toBeInTheDocument();
        expect(screen.getByRole("combobox", { name: "Spielversion für #logs (Raids TBC)" })).toHaveValue("tbc");
        expect(screen.getByRole("combobox", { name: "Spielversion für #forever-logs" })).toHaveValue("");
        // a saved channel always has a version, so "Aus der Kategorie" is not offered
        expect(screen.queryByRole("option", { name: "Aus der Kategorie" })).not.toBeInTheDocument();
    });

    it("tells two channels of the same name apart by their category", () => {
        const twins: TextChannel[] = [{ id: "a", name: "logs", category: "╭ ・ PUG Raids" }, { id: "b", name: "logs", category: "╭ ・ Forever Donnerstag" }];
        render(<Harness start={[{ channelId: "a", versionId: "tbc" }, { channelId: "b", versionId: "forever" }]} chans={twins} spy={vi.fn()} />);
        expect(screen.getByText("PUG Raids")).toBeInTheDocument();
        expect(screen.getByText("Forever Donnerstag")).toBeInTheDocument();
        expect(screen.getByRole("combobox", { name: "Spielversion für #logs (PUG Raids)" })).toHaveValue("tbc");
        expect(screen.getByRole("combobox", { name: "Spielversion für #logs (Forever Donnerstag)" })).toHaveValue("forever");
    });

    it("adds a picked channel without a version, which can then get one", async () => {
        const user = userEvent.setup();
        const spy = vi.fn();
        render(<Harness start={[]} spy={spy} />);
        await user.selectOptions(screen.getByRole("combobox"), "c2");
        expect(spy).toHaveBeenLastCalledWith([{ channelId: "c2" }]);
        const version = screen.getByRole("combobox", { name: "Spielversion für #forever-logs" });
        expect(version).toHaveValue("__auto");
        await user.selectOptions(version, "forever");
        expect(spy).toHaveBeenLastCalledWith([{ channelId: "c2", versionId: "forever" }]);
        // once picked, the channel keeps a version of its own
        expect(screen.queryByRole("option", { name: "Aus der Kategorie" })).not.toBeInTheDocument();
    });

    it("keeps an unknown channel and an unknown version visible", () => {
        render(<Harness start={[{ channelId: "999", versionId: "classic" }]} spy={vi.fn()} />);
        expect(screen.getByText("999")).toBeInTheDocument();
        expect(screen.getByRole("combobox", { name: "Spielversion für 999" })).toHaveValue("classic");
    });

    it("takes typed ids while the bot is offline, each once", async () => {
        const user = userEvent.setup();
        const spy = vi.fn();
        render(<Harness start={[{ channelId: "1", versionId: "tbc" }]} chans={[]} spy={spy} />);
        await user.type(screen.getByRole("textbox"), "1, 2, 2{Enter}");
        expect(spy).toHaveBeenLastCalledWith([{ channelId: "1", versionId: "tbc" }, { channelId: "2" }]);
    });

    it("marks a channel as log intake with a switch and keeps its version", async () => {
        const user = userEvent.setup();
        const spy = vi.fn();
        render(<Harness start={[{ channelId: "c1", versionId: "tbc" }, { channelId: "c2", versionId: "", intake: true }]} spy={spy} />);
        const switches = screen.getAllByRole("switch", { name: "Log-Eingang" });
        expect(switches[0]).not.toBeChecked();
        expect(switches[1]).toBeChecked();
        await user.click(switches[0]);
        expect(spy).toHaveBeenLastCalledWith([{ channelId: "c1", versionId: "tbc", intake: true }, { channelId: "c2", versionId: "", intake: true }]);
        await user.selectOptions(screen.getByRole("combobox", { name: "Spielversion für #logs (Raids TBC)" }), "forever");
        expect(spy).toHaveBeenLastCalledWith([{ channelId: "c1", versionId: "forever", intake: true }, { channelId: "c2", versionId: "", intake: true }]);
        await user.click(screen.getAllByRole("switch", { name: "Log-Eingang" })[1]);
        expect(spy).toHaveBeenLastCalledWith([{ channelId: "c1", versionId: "forever", intake: true }, { channelId: "c2", versionId: "", intake: false }]);
    });

    it("removes a channel", async () => {
        const user = userEvent.setup();
        const spy = vi.fn();
        render(<Harness start={[{ channelId: "c1", versionId: "tbc" }]} spy={spy} />);
        await user.click(screen.getByRole("button", { name: "Kanal entfernen" }));
        expect(spy).toHaveBeenLastCalledWith([]);
    });
});
