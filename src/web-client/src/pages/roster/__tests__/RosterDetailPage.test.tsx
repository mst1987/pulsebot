// One roster (#654): head, the members tab grouped by status, the square status
// fields, role and search filter, sorting by the column heads, the Discord role
// as a word for a reader (no action), attendance per person, and English. The
// manager's actions: RosterDetailPage.manage.test.tsx.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../../../api";
import RosterDetailPage from "../RosterDetailPage";
import { renderPage } from "../../../test/render";
import { switchLang } from "../../../test/i18n";
import { composition, detail, member, memberChar, sync } from "../rosters.fixture";

vi.mock("../../../api", async (orig) => ({
    ...(await orig<typeof import("../../../api")>()),
    getRosterDetail: vi.fn(),
    getRosterSync: vi.fn(),
    getRosterComposition: vi.fn(),
    deleteRoster: vi.fn(),
    getRosterImageInfo: vi.fn(),
}));

const MEMBERS = [
    member("Thorgrim", { chars: [memberChar("Thorgrim"), memberChar("Grimbrew", { className: "Druid", classColor: "#FF7D0A", specId: "Feral", specLabel: "Wildheit", specIcon: "ability_racial_bearform", role: "tank" })] }),
    member("Lunaria", { role: "healer", hasRole: false, chars: [memberChar("Lunaria", { className: "Paladin", specId: "Holy", specLabel: "Heilig", role: "healer" })], attendance: { attended: 5, total: 10, pct: 50, missed: [], present: [] } }),
    member("Brakk", { status: "trial", role: "dps", trialUntil: "2026-10-23T00:00:00.000Z", chars: [memberChar("Brakk", { className: "Hunter", specId: "Marksmanship", role: "dps" })] }),
    member("Syl", { status: "trial", role: "", chars: [], attendance: null, onServer: false, hasRole: false }),
    member("Varok", { status: "bench", role: "dps" }),
    member("Nimue", { status: "pause", role: "dps" }),
];

async function openPage(data = detail(MEMBERS)) {
    vi.mocked(api.getRosterDetail).mockResolvedValue(data);
    vi.mocked(api.getRosterSync).mockResolvedValue(sync({ canManage: false }));
    renderPage(<RosterDetailPage />, { route: "/roster/r/raid-mo-do-abc", path: "/roster/r/:rosterId/:tab?" });
    await screen.findByRole("heading", { name: "Raid Mo / Do" });
}

/** The person names of the table, top to bottom. */
const names = () => [...document.querySelectorAll(".rn-person b")].map((b) => b.textContent);
/** The group heads of the table, top to bottom. */
const groups = () => [...document.querySelectorAll(".rn-grp .rn-st")].map((s) => s.textContent);

beforeEach(() => {
    window.localStorage.clear();
    vi.mocked(api.getRosterDetail).mockReset();
});
afterEach(() => switchLang("de"));

describe("RosterDetailPage — head", () => {
    it("asks for the roster of the url and shows its head, the back button and the members tab", async () => {
        await openPage();
        expect(api.getRosterDetail).toHaveBeenCalledWith("raid-mo-do-abc");
        expect(screen.getByRole("link", { name: "Alle Roster" })).toHaveAttribute("href", "/roster");
        expect(screen.getByText("TBC · BT · Hyjal")).toBeInTheDocument();
        expect(screen.getByText("@Raider Mo/Do")).toBeInTheDocument();
        expect(screen.getByText("21 von 25 Plätzen · 84 % Anwesenheit")).toBeInTheDocument();
        const tabs = screen.getByRole("navigation", { name: "Bereiche des Rosters" });
        expect(within(tabs).getByRole("link", { name: /Mitglieder/ })).toHaveAttribute("aria-current", "page");
        // read only: no main button, no action in a row
        expect(screen.queryByRole("button", { name: /Rolle geben|Bearbeiten|hinzufügen/ })).not.toBeInTheDocument();
    });

    it("says when the roster does not exist", async () => {
        vi.mocked(api.getRosterDetail).mockRejectedValue({ code: "not_found", message: "Roster nicht gefunden." });
        renderPage(<RosterDetailPage />, { route: "/roster/r/nope", path: "/roster/r/:rosterId/:tab?" });
        expect(await screen.findByText("Dieses Roster gibt es nicht (mehr).")).toBeInTheDocument();
        expect(screen.getByRole("link", { name: "Alle Roster" })).toBeInTheDocument();
    });
});

describe("RosterDetailPage — members", () => {
    it("groups by status; pause is hidden at first and the status fields toggle it", async () => {
        await openPage();
        expect(groups()).toEqual(["Stamm", "Probe", "Ersatz"]);
        const fields = screen.getByRole("group", { name: "Status filtern" });
        const pause = within(fields).getByRole("button", { name: /Pause/ });
        expect(pause).toHaveAttribute("aria-pressed", "false");
        expect(pause).toHaveTextContent("1");
        await userEvent.click(pause);
        expect(groups()).toEqual(["Stamm", "Probe", "Ersatz", "Pause"]);
        await userEvent.click(within(fields).getByRole("button", { name: /Stamm/ }));
        expect(groups()).toEqual(["Probe", "Ersatz", "Pause"]);
        expect(JSON.parse(window.localStorage.getItem("eh-roster-members-view") || "{}").statuses).toEqual(["trial", "bench", "pause"]);
    });

    it("shows characters (first emphasised), role and Discord role as icons, attendance", async () => {
        await openPage();
        const row = screen.getByText("Thorgrim", { selector: ".rn-person b" }).closest("tr") as HTMLElement;
        const chips = row.querySelectorAll(".rn-char");
        expect(chips).toHaveLength(2);
        expect(chips[0]).toHaveClass("is-first");
        expect(chips[1]).toHaveClass("is-alt");
        expect(chips[0]).toHaveAttribute("data-tip", "Krieger · Schutz");
        // the normal case is an icon; the word stays for screen readers and in the tooltip
        expect(within(row).getByText("hat die Rolle")).toHaveClass("sr-only");
        expect(within(row).getByText("Tank")).toHaveClass("sr-only");
        expect(within(row).getByText("Tank").closest("[data-tip]")).toHaveAttribute("data-tip", "Tank");
        expect(within(row).getByText(/82 %/)).toBeInTheDocument();

        const lunaria = screen.getByText("Lunaria", { selector: ".rn-person b" }).closest("tr") as HTMLElement;
        expect(within(lunaria).getByText("Rolle fehlt")).toBeInTheDocument();
        // a reader: the name opens the member, nothing else is a button
        expect(within(lunaria).getAllByRole("button").map((b) => b.textContent)).toEqual(["LLunaria"]);

        const syl = screen.getByText("Syl", { selector: ".rn-person b" }).closest("tr") as HTMLElement;
        expect(within(syl).getByText("Kein Charakter zugewiesen")).toBeInTheDocument();
        expect(within(syl).getByText("nicht auf dem Server")).toBeInTheDocument();

        const brakk = screen.getByText("Brakk", { selector: ".rn-person b" }).closest("tr") as HTMLElement;
        expect(within(brakk).getByText(/^Probezeit bis/)).toBeInTheDocument();
        // the column is headed "Seit", the cell is the bare date
        expect(within(brakk).getByText(/^\d{1,2}\.\d{1,2}\.\d{4}$/)).toBeInTheDocument();
    });

    it("shows the class the linked Kader plans instead of the warning, for a member without a character", async () => {
        const planned = { className: "Mage", classColor: "#69CCF0", spec: "Mage-Frost", specId: "Frost", specLabel: "Frost", specIcon: "spell_frost_frostbolt02" };
        await openPage(detail([member("Mira", { chars: [], role: "dps", planned }), member("Syl", { chars: [], role: "" })]));
        const row = screen.getByText("Mira", { selector: ".rn-person b" }).closest("tr") as HTMLElement;
        const chip = row.querySelector(".rn-char.is-planned") as HTMLElement;
        expect(chip).toHaveTextContent("Magier · Frost");
        expect(chip).toHaveAttribute("data-tip", "Aus dem Kaderplaner");
        expect(chip).toHaveAttribute("data-tip-sub", "Kein Charakter zugewiesen");
        expect(within(row).queryByText("Kein Charakter zugewiesen")).not.toBeInTheDocument();
        const syl = screen.getByText("Syl", { selector: ".rn-person b" }).closest("tr") as HTMLElement;
        expect(within(syl).getByText("Kein Charakter zugewiesen")).toBeInTheDocument();
        expect(syl.querySelector(".is-planned")).toBeNull();
    });

    it("filters by role and by a search over names and characters", async () => {
        await openPage();
        await userEvent.click(within(screen.getByRole("radiogroup", { name: "Rolle" })).getByRole("radio", { name: /Heiler/ }));
        expect(names()).toEqual(["Lunaria"]);
        await userEvent.click(within(screen.getByRole("radiogroup", { name: "Rolle" })).getByRole("radio", { name: "Alle" }));
        await userEvent.type(screen.getByRole("searchbox", { name: "Mitglied suchen" }), "grimbrew");
        expect(names()).toEqual(["Thorgrim"]);
        await userEvent.clear(screen.getByRole("searchbox", { name: "Mitglied suchen" }));
        await userEvent.type(screen.getByRole("searchbox", { name: "Mitglied suchen" }), "zzz");
        expect(screen.getByText("Kein Mitglied passt zu den Filtern.")).toBeInTheDocument();
    });

    it("sorts by the column heads within each group", async () => {
        await openPage();
        expect(names()).toEqual(["Lunaria", "Thorgrim", "Brakk", "Syl", "Varok"]);
        await userEvent.click(screen.getByRole("button", { name: "Anwesenheit" }));
        // attendance starts high to low: Thorgrim 82 before Lunaria 50; Brakk 82 before Syl without
        expect(names()).toEqual(["Thorgrim", "Lunaria", "Brakk", "Syl", "Varok"]);
        expect(screen.getByRole("button", { name: "Anwesenheit" }).closest("th")).toHaveAttribute("aria-sort", "descending");
        await userEvent.click(screen.getByRole("button", { name: "Discord-Rolle" }));
        expect(names()).toEqual(["Lunaria", "Thorgrim", "Syl", "Brakk", "Varok"]);
    });

    it("says so when the roster has no members", async () => {
        await openPage(detail([]));
        expect(screen.getByText("Dieses Roster hat noch keine Mitglieder.")).toBeInTheDocument();
        expect(document.querySelector(".rn-tbl")).toBeNull();
    });

    it("works without checkboxes or selects", async () => {
        await openPage();
        expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
        expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    });
});

describe("RosterDetailPage — in English", () => {
    it("translates statuses, columns and words", async () => {
        await switchLang("en");
        await openPage();
        expect(groups()).toEqual(["Core", "Trial", "Bench"]);
        expect(within(screen.getByRole("group", { name: "Filter by status" })).getByRole("button", { name: /Paused/ })).toBeInTheDocument();
        expect(screen.getByRole("link", { name: "All rosters" })).toBeInTheDocument();
        expect(screen.getByText("21 of 25 places · 84 % attendance")).toBeInTheDocument();
        for (const col of ["Person", "Characters", "Role", "Discord role", "Attendance", "Since"]) expect(screen.getByRole("button", { name: col })).toBeInTheDocument();
        expect(screen.getAllByText("has the role").length).toBeGreaterThan(0);
        expect(screen.getByText("Role missing")).toBeInTheDocument();
        expect(screen.getByText("No character assigned")).toBeInTheDocument();
    });
});

describe("RosterDetailPage - who sees which tab (epic #723)", () => {
    it("gives a raider the Komposition only: no tabs, no members, no sync request, no drawer", async () => {
        vi.mocked(api.getRosterComposition).mockResolvedValue(composition());
        await openPage(detail(MEMBERS.map((m) => ({ ...m, attendance: null })), { isOrga: false }));
        // even the address of the members tab lands on the Komposition
        expect(screen.queryByRole("navigation", { name: "Bereiche des Rosters" })).not.toBeInTheDocument();
        expect(screen.queryByText("Mitglieder")).not.toBeInTheDocument();
        expect(screen.queryByRole("region", { name: "Orga-Bereich" })).not.toBeInTheDocument();
        expect(screen.queryByText(/Anwesenheit/)).not.toBeInTheDocument();
        expect(api.getRosterSync).not.toHaveBeenCalled();
        expect(api.getRosterComposition).toHaveBeenCalledWith("raid-mo-do-abc");
        expect(document.querySelector(".rn-person")).toBeNull();
    });

    it("gives a raider 'Als Bild' too: the dialog with preview and download, without posting", async () => {
        vi.mocked(api.getRosterComposition).mockResolvedValue(composition());
        vi.mocked(api.getRosterImageInfo).mockResolvedValue({ canPost: false, channelId: null, channels: [], live: null });
        await openPage(detail(MEMBERS, { isOrga: false, canManage: false }));
        expect(screen.queryByRole("button", { name: "Einstellungen" })).not.toBeInTheDocument();
        await userEvent.click(screen.getByRole("button", { name: "Als Bild" }));
        expect(await screen.findByText("Roster als Bild")).toBeInTheDocument();
        expect(screen.getByRole("link", { name: "Bild herunterladen" })).toBeInTheDocument();
        await waitFor(() => expect(api.getRosterImageInfo).toHaveBeenCalledWith("raid-mo-do-abc"));
        expect(screen.queryByRole("button", { name: "In Kanal posten" })).not.toBeInTheDocument();
    });

    it("shows the orga all tabs, the people ones inside the orga frame", async () => {
        await openPage(detail(MEMBERS, { isOrga: true }));
        const tabs = screen.getByRole("navigation", { name: "Bereiche des Rosters" });
        expect(within(tabs).getAllByRole("link")).toHaveLength(5);
        const zone = screen.getByRole("region", { name: "Orga-Bereich" });
        expect(within(zone).getByText("Thorgrim", { selector: ".rn-person b" })).toBeInTheDocument();
        expect(api.getRosterSync).toHaveBeenCalled();
    });
});

describe("RosterDetailPage - a closed roster (#739)", () => {
    const closedRoster = (isAdmin: boolean) => {
        const base = detail(MEMBERS, { isOrga: true, canManage: false, isAdmin, settings: null });
        return { ...base, roster: { ...base.roster, closed: true, closedAt: "2026-10-11T12:00:00.000Z", closedReason: "version_switch" } };
    };

    it("says it is closed and read only; nobody gets settings or 'Mitglied hinzufügen', the admin gets 'Roster löschen'", async () => {
        vi.mocked(api.deleteRoster).mockResolvedValue({ rosterId: "raid-mo-do-abc", deleted: true });
        await openPage(closedRoster(true));
        expect(screen.getByText("Abgeschlossen", { selector: ".badge" })).toBeInTheDocument();
        expect(screen.getByText("Abgeschlossen am 11.10.2026")).toBeInTheDocument();
        expect(screen.getByText(/Nur noch lesbar: keine neuen Mitglieder/)).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Einstellungen" })).not.toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Mitglied hinzufügen" })).not.toBeInTheDocument();
        await userEvent.click(screen.getByRole("button", { name: "Roster löschen" }));
        const ask = await screen.findByRole("dialog");
        await userEvent.click(within(ask).getByRole("button", { name: "Roster löschen" }));
        expect(api.deleteRoster).toHaveBeenCalledWith("raid-mo-do-abc");
    });

    it("gives a manager no delete button", async () => {
        await openPage(closedRoster(false));
        expect(screen.getByText("Abgeschlossen", { selector: ".badge" })).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Roster löschen" })).not.toBeInTheDocument();
    });
});
