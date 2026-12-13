// Bot & Verbund › Spielversionen › "Standardwerte" (#1169): the standard values of
// all servers with the servers that keep their own value beside each row.
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import DefaultValuesTable, { type DefaultValuesDraft } from "../DefaultValuesTable";
import { blockOf, linkCount } from "../../../../lib/settings/versionLinks";

const versions = [
    { id: "tbc", label: "TBC Anniversary", short: "TBC" },
    { id: "forever", label: "WoW Forever", short: "Forever", realms: false },
];
const value: DefaultValuesDraft = {
    botLanguageDefault: "de",
    discordVisualsDefault: { overviewWeekStrip: true, setupImage: true, eventCover: true },
    versionSettings: {
        tbc: { ...blockOf(undefined), blizzardRealmSlug: "thunderstrike", armoryUrlTemplate: "https://a/{name}", wclUrlTemplate: "https://w/{name}" },
    },
};

function renderTable(extra: Partial<Parameters<typeof DefaultValuesTable>[0]> = {}) {
    const onChange = vi.fn();
    const onEditLinks = vi.fn();
    render(<DefaultValuesTable versions={versions} value={value} deviations={[]} onChange={onChange} onEditLinks={onEditLinks} {...extra} />);
    return { onChange, onEditLinks };
}

describe("DefaultValuesTable", () => {
    it("counts the filled-in links of a version", () => {
        expect(linkCount(undefined)).toBe(0);
        expect(linkCount(value.versionSettings.tbc)).toBe(2);
        expect(linkCount({ ...blockOf(undefined), wowheadPath: "  " })).toBe(0);
    });

    it("has one row per setting, a realm only for versions with realms, and says \"keine\" without deviations", () => {
        renderTable();
        expect(screen.getAllByRole("columnheader").map((th) => th.textContent)).toEqual(["Einstellung", "Standard", "Abweichende Server"]);
        expect(screen.getAllByRole("rowheader").map((th) => th.textContent))
            .toEqual(["Bot-Sprache", "Discord-Darstellung", "Realm TBC", "Links TBC", "Links Forever"]);
        expect(screen.getAllByText("keine")).toHaveLength(5);
        expect(screen.getByText("Ein Server mit eigenem Wert ändert sich nicht, wenn hier der Standard wechselt.")).toBeInTheDocument();
    });

    it("lists the servers with an own value in the matching row", () => {
        renderTable({
            deviations: [
                { guildId: "g2", name: "PuGs", botLanguage: "en", realm: ["tbc"], links: ["forever"] },
                { guildId: "g3", name: "Twink", discordVisuals: { overviewWeekStrip: false }, realm: [], links: [] },
            ],
        });
        const row = (name: string) => within(screen.getByRole("rowheader", { name }).closest("tr") as HTMLElement);
        expect(row("Bot-Sprache").getByText("PuGs: English")).toBeInTheDocument();
        expect(row("Discord-Darstellung").getByText("Twink: eigene Darstellung")).toBeInTheDocument();
        expect(row("Realm TBC").getByText("PuGs: eigener Wert")).toBeInTheDocument();
        expect(row("Links Forever").getByText("PuGs: eigener Wert")).toBeInTheDocument();
        expect(row("Links TBC").getByText("keine")).toBeInTheDocument();
    });

    it("changes the standard language, a picture switch and the realm", async () => {
        const { onChange } = renderTable();
        await userEvent.click(screen.getByRole("radio", { name: "English" }));
        expect(onChange).toHaveBeenLastCalledWith({ botLanguageDefault: "en" });
        await userEvent.click(screen.getByRole("switch", { name: "Setup als Grafik" }));
        expect(onChange).toHaveBeenLastCalledWith({ discordVisualsDefault: { overviewWeekStrip: true, setupImage: false, eventCover: true } });
        fireEvent.change(screen.getByRole("textbox", { name: "Realm-Slug für TBC Anniversary" }), { target: { value: "spineshatter" } });
        expect(onChange.mock.lastCall?.[0].versionSettings.tbc).toMatchObject({ blizzardRealmSlug: "spineshatter", armoryUrlTemplate: "https://a/{name}" });
    });

    it("opens the links of a version with the link count on the button", async () => {
        const { onEditLinks } = renderTable();
        await userEvent.click(screen.getByRole("button", { name: "2 Links bearbeiten" }));
        expect(onEditLinks).toHaveBeenCalledWith("tbc");
        await userEvent.click(screen.getByRole("button", { name: "0 Links bearbeiten" }));
        expect(onEditLinks).toHaveBeenLastCalledWith("forever");
    });
});
