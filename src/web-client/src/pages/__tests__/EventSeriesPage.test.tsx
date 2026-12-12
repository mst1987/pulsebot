// Wiederkehrende Events (#289): the series page as the orga sees it — per
// category its series with the next date each, and the modal with weekdays and the next
// four dates. German by default, English after a language switch.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../../api";
import type { EventSeriesData, SeriesDate, SeriesEntry } from "../../api";
import { renderPage } from "../../test/render";
import { switchLang } from "../../test/i18n";
import EventSeriesPage from "../EventSeriesPage";

vi.mock("../../api", async (orig) => ({
    ...(await orig<typeof import("../../api")>()),
    getEventSeries: vi.fn(),
    previewEventSeries: vi.fn(),
    saveEventSeries: vi.fn(),
    deleteEventSeries: vi.fn(),
    runEventSeries: vi.fn(),
}));

const ms = (iso: string) => Date.parse(iso);

function planned(date: string, createAt: string): SeriesDate {
    return {
        date, startTime: ms(`${date}T17:30:00Z`) / 1000, createAt: ms(createAt), skipped: false, state: "planned",
        eventId: "", channelName: "", previewName: "mi-23-09-ssc", error: "", at: 0, attempts: 0, willRetry: false,
    };
}

const UPCOMING = [planned("2026-09-23", "2026-09-17T17:30:00Z")];

const entry = (over: Partial<SeriesEntry> = {}): SeriesEntry => ({
    id: "c1", categoryId: "c1", leaderId: "l2", enabled: true, weekdays: [3], time: "19:30", raidTemplateId: "", daysBefore: 6, title: "", skipDates: [],
    guildId: "g1", updatedAt: 0, updatedBy: "", updatedByName: "",
    template: null, summary: "Mi 19:30 · SSC · 6 Tage vorher", upcoming: UPCOMING, lastCreated: null, ...over,
});

const DATA: EventSeriesData = {
    categories: [
        { id: "c1", name: "Mittwochsraid", source: "eventhelper", template: null, series: [entry()] },
        { id: "c2", name: "Pug", source: "eventhelper", template: null, series: [] },
    ],
    templates: [],
    leaders: [{ id: "l1", name: "Orga" }, { id: "l2", name: "Devihra" }],
    lastRun: null,
    canWrite: true,
    limits: { minDaysBefore: 1, maxDaysBefore: 14 },
};

beforeEach(() => {
    vi.mocked(api.getEventSeries).mockReset().mockResolvedValue(DATA);
    vi.mocked(api.previewEventSeries).mockReset().mockResolvedValue({ error: "", summary: "Mi 19:30", upcoming: UPCOMING, template: null });
});

afterEach(() => switchLang("de"));

describe("the series page", () => {
    it("shows a category's series with its leader, the next date and what happens to it", async () => {
        renderPage(<EventSeriesPage />, { route: "/raids/series" });
        expect(await screen.findByRole("heading", { name: "Serien" })).toBeInTheDocument();
        expect(screen.getByText("Nächster Termin")).toBeInTheDocument();
        expect(screen.getByText("wird am Do 17.09. um 19:30 angelegt")).toBeInTheDocument();
        expect(screen.getByText("Leitung: Devihra")).toBeInTheDocument();
        expect(screen.getByText("keine Serie")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Serie einrichten" })).toBeInTheDocument();
    });

    it("lists the series of several raid leaders under their category and opens the one clicked", async () => {
        const second = entry({ id: "s2", leaderId: "l1", title: "Kara", time: "20:30", summary: "Mi 20:30 · Kara · 6 Tage vorher", enabled: false });
        vi.mocked(api.getEventSeries).mockResolvedValue({ ...DATA, categories: [{ ...DATA.categories[0], series: [entry(), second] }] });
        renderPage(<EventSeriesPage />, { route: "/raids/series" });
        const group = (await screen.findByRole("heading", { name: "Mittwochsraid" })).closest("li") as HTMLElement;
        expect(within(group).getAllByText("Nächster Termin")).toHaveLength(2);
        expect(within(group).getByText("Kara · Leitung: Orga")).toBeInTheDocument();
        await userEvent.click(within(group).getByRole("button", { name: "Serie Kara öffnen" }));
        const dialog = await screen.findByRole("dialog");
        expect(within(dialog).getByLabelText("Uhrzeit")).toHaveValue("20:30");
        expect(within(dialog).getByLabelText("Raidleitung")).toHaveValue("l1");

        // deleting names this one, not the category's first
        vi.mocked(api.deleteEventSeries).mockResolvedValue({ id: "s2", categoryId: "c1", message: "weg" });
        await userEvent.click(within(dialog).getByRole("button", { name: "Löschen" }));
        const confirm = (await screen.findByText("Serie löschen?")).closest("dialog") as HTMLElement;
        await userEvent.click(within(confirm).getByRole("button", { name: "Löschen" }));
        await waitFor(() => expect(api.deleteEventSeries).toHaveBeenCalledWith("c1", "s2"));
    });

    it("adds a further series to a category, led by whoever sets it up unless another one is picked", async () => {
        vi.mocked(api.saveEventSeries).mockResolvedValue({ series: entry({ id: "s2" }), message: "ok" });
        renderPage(<EventSeriesPage />, { route: "/raids/series" });
        await userEvent.click(await screen.findByRole("button", { name: "Weitere Serie" }));
        const dialog = await screen.findByRole("dialog");
        expect(within(dialog).getByText("Neue Serie")).toBeInTheDocument();
        expect(within(dialog).queryByRole("button", { name: "Löschen" })).toBeNull();
        const leader = within(dialog).getByLabelText("Raidleitung");
        expect(leader).toHaveValue("l1");
        await userEvent.selectOptions(leader, "Devihra");
        const save = within(dialog).getByRole("button", { name: "Speichern" });
        await waitFor(() => expect(save).toBeEnabled());
        await userEvent.click(save);
        await waitFor(() => expect(api.saveEventSeries).toHaveBeenCalledWith(expect.objectContaining({ id: "", categoryId: "c1", leaderId: "l2" })));
    });

    it("tries a failed date of the opened series again", async () => {
        const failed: SeriesDate = { ...UPCOMING[0], state: "failed", error: "kaputt" };
        vi.mocked(api.previewEventSeries).mockResolvedValue({ error: "", summary: "", upcoming: [failed], template: null });
        vi.mocked(api.runEventSeries).mockResolvedValue({ created: 1, failed: 0, message: "ok" });
        vi.mocked(api.getEventSeries).mockResolvedValue({ ...DATA, categories: [{ ...DATA.categories[0], series: [entry(), entry({ id: "s2" })] }] });
        renderPage(<EventSeriesPage />, { route: "/raids/series?edit=s2" });
        await userEvent.click(await screen.findByRole("button", { name: "Erneut versuchen" }));
        expect(api.runEventSeries).toHaveBeenCalledWith({ categoryId: "c1", id: "s2", retryDate: "2026-09-23" });
    });

    it("leads each row with the raid picture of its template, a grey one while paused", async () => {
        const hyjal = { id: "t1", name: "Hyjal 25er", instanceIds: ["hyjal"], size: 25, art: "/raid-art/hyjal?v=1" };
        vi.mocked(api.getEventSeries).mockResolvedValue({ ...DATA, categories: [{ ...DATA.categories[0], series: [entry({ template: hyjal }), entry({ id: "s2", enabled: false })] }] });
        const { container } = renderPage(<EventSeriesPage />, { route: "/raids/series" });
        await screen.findByRole("heading", { name: "Mittwochsraid" });
        const img = container.querySelector(".sr-art img") as HTMLImageElement;
        expect(img).toHaveAttribute("src", "/raid-art/hyjal?v=1");
        // without a template the row keeps its place with the plain raid icon
        expect(container.querySelector("[data-series='s2'] .sr-art-none")).not.toBeNull();
    });

    it("filters the series by search, state and leader, and resets", async () => {
        const kara = entry({ id: "s2", leaderId: "l1", title: "Kara", summary: "Sa 20:00 · Kara · 4 Tage vorher", weekdays: [6], enabled: false });
        vi.mocked(api.getEventSeries).mockResolvedValue({ ...DATA, categories: [{ ...DATA.categories[0], series: [entry(), kara] }, DATA.categories[1]] });
        const { container } = renderPage(<EventSeriesPage />, { route: "/raids/series" });
        const search = await screen.findByRole("searchbox", { name: "Serie, Raid, Leitung oder Kanal suchen" });
        const rows = () => [...container.querySelectorAll("[data-series]")].map((r) => r.getAttribute("data-series"));
        expect(rows()).toEqual(["c1", "s2"]);

        await userEvent.type(search, "kara");
        expect(rows()).toEqual(["s2"]);
        expect(screen.getByText("1 von 2 Serien")).toBeInTheDocument();
        // a category without a match drops out while filtering
        expect(screen.queryByText("Pug")).toBeNull();

        await userEvent.click(screen.getByRole("button", { name: "Zurücksetzen" }));
        expect(rows()).toEqual(["c1", "s2"]);
        expect(screen.getByText("Pug")).toBeInTheDocument();

        await userEvent.click(screen.getByRole("radio", { name: "Läuft" }));
        expect(rows()).toEqual(["c1"]);
        await userEvent.click(screen.getByRole("radio", { name: "Alle" }));
        // two leaders and two weekdays: their choices show up
        const search2 = screen.getByRole("search");
        await userEvent.selectOptions(within(search2).getByRole("combobox", { name: "Raidleitung" }), "Orga");
        expect(rows()).toEqual(["s2"]);
        await userEvent.selectOptions(within(search2).getByRole("combobox", { name: "Wochentag" }), "Mittwoch");
        expect(rows()).toEqual([]);
        expect(screen.getByText("Keine Serie passt zum Filter.")).toBeInTheDocument();
    });

    it("marks a deactivated category, whose series rest (#744)", async () => {
        vi.mocked(api.getEventSeries).mockResolvedValue({ ...DATA, categories: [{ ...DATA.categories[0], inactive: true }] });
        renderPage(<EventSeriesPage />, { route: "/raids/series" });
        const group = (await screen.findByText("Mittwochsraid")).closest("li") as HTMLElement;
        expect(within(group).getByText("Kategorie inaktiv")).toBeInTheDocument();
        expect(within(group).getByRole("listitem")).toHaveClass("sr-off");
    });

    it("names the weekdays and the next four dates in the modal", async () => {
        renderPage(<EventSeriesPage />, { route: "/raids/series?edit=c1" });
        const dialog = await screen.findByRole("dialog");
        const days = within(dialog).getByRole("group", { name: "Wochentage" });
        expect(within(days).getByRole("button", { name: "Mi" })).toHaveAttribute("aria-pressed", "true");
        expect(within(days).getByRole("button", { name: "Mi" })).toHaveAttribute("data-tip", "Mittwoch");
        expect(within(dialog).getByText("Nächste 4 Termine")).toBeInTheDocument();
        expect(await within(dialog).findByText("überspringen")).toBeInTheDocument();
    });

    it("offers \"Jetzt prüfen\" (every series at once) only where the server allows it (canRunAll, #728)", async () => {
        const first = renderPage(<EventSeriesPage />, { route: "/raids/series" });
        expect(await screen.findByRole("button", { name: "Jetzt prüfen" })).toBeInTheDocument();
        first.unmount();
        // the orga of a category writes their series but sweeps no others
        vi.mocked(api.getEventSeries).mockResolvedValue({ ...DATA, canRunAll: false });
        renderPage(<EventSeriesPage />, { route: "/raids/series" });
        expect(await screen.findByRole("heading", { name: "Serien" })).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Jetzt prüfen" })).toBeNull();
        expect(screen.getByRole("button", { name: "Serie einrichten" })).toBeInTheDocument();
    });

    it("offers the buttons per row: a global orga reading only writes only its own categories (writableCategoryIds, #728)", async () => {
        const c1 = { ...DATA.categories[1], id: "c1", name: "Eigene" };
        const c2 = { ...DATA.categories[1], id: "c2", name: "Fremde" };
        vi.mocked(api.getEventSeries).mockResolvedValue({ ...DATA, categories: [c1, c2], canRunAll: false, writableCategoryIds: ["c1"] });
        renderPage(<EventSeriesPage />, { route: "/raids/series" });
        const own = (await screen.findByText("Eigene")).closest("li") as HTMLElement;
        const foreign = screen.getByText("Fremde").closest("li") as HTMLElement;
        expect(within(own).getByRole("button", { name: "Serie einrichten" })).toBeInTheDocument();
        expect(within(foreign).queryByRole("button", { name: "Serie einrichten" })).toBeNull();
    });

    it("opens a foreign row's series read only (writableCategoryIds, #728)", async () => {
        vi.mocked(api.getEventSeries).mockResolvedValue({ ...DATA, writableCategoryIds: ["c2"] });
        renderPage(<EventSeriesPage />, { route: "/raids/series?edit=c1" });
        const dialog = await screen.findByRole("dialog");
        expect(within(dialog).queryByRole("button", { name: "Speichern" })).toBeNull();
        expect(within(dialog).getByLabelText("Uhrzeit")).toBeDisabled();
    });

    it("gives the fields the shared control look and skips a date with a switch, not a checkbox", async () => {
        renderPage(<EventSeriesPage />, { route: "/raids/series?edit=c1" });
        const dialog = await screen.findByRole("dialog");
        for (const name of ["Uhrzeit", "Tage vorher anlegen", "Titel"]) {
            expect(within(dialog).getByLabelText(name)).toHaveClass("inp-sm");
        }
        expect(await within(dialog).findByRole("switch", { name: "überspringen" })).not.toBeChecked();
        expect(within(dialog).queryByRole("checkbox")).toBeNull();
    });
});

describe("the series page in English", () => {
    it("reads in English, dates included", async () => {
        await switchLang("en");
        renderPage(<EventSeriesPage />, { route: "/raids/series" });
        expect(await screen.findByRole("heading", { name: "Series" })).toBeInTheDocument();
        expect(screen.getByText("Next date")).toBeInTheDocument();
        expect(screen.getByText("Wed 23/09")).toBeInTheDocument();
        expect(screen.getByText("will be created on Thu 17/09 at 19:30")).toBeInTheDocument();
        expect(screen.getByText("no series")).toBeInTheDocument();
    });

    it("names the weekdays in English in the modal", async () => {
        await switchLang("en");
        renderPage(<EventSeriesPage />, { route: "/raids/series?edit=c1" });
        const dialog = await screen.findByRole("dialog");
        const days = within(dialog).getByRole("group", { name: "Weekdays" });
        expect(within(days).getByRole("button", { name: "Wed" })).toHaveAttribute("data-tip", "Wednesday");
        expect(within(dialog).getByText("Next 4 dates")).toBeInTheDocument();
        expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeInTheDocument();
    });
});
