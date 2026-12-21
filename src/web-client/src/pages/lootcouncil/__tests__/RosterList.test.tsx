// The raider list of the loot council: only columns somebody has a value for,
// the whole row opens the details, the normal case as an icon.
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { CouncilRaider, SimResult } from "../../../api";
import { renderPage } from "../../../test/render";
import { councilCandidate, councilRaider } from "../../../test/councilFixtures";
import type { TableSort } from "../../../lib/ui/tableSort";
import { CandidateTable } from "../CandidateTable";
import type { CandidateSortKey, RosterSortKey } from "../model/council";
import RosterList from "../tabs/RosterList";

const sort = <K extends string>() => ({ sort: "need", dir: "desc", onSort: () => undefined, apply: (rows: unknown[]) => rows }) as unknown as TableSort<K>;
const noList = councilRaider({ bis: { ...councilRaider().bis, total: 0, owned: 0, items: [] }, simSupported: false });
const heads = () => screen.getAllByRole("columnheader").map((h) => h.textContent);

function show(rows: CouncilRaider[], sim: SimResult | null = null, onOpen = vi.fn()) {
    renderPage(<RosterList rows={rows} sim={sim} sort={sort<RosterSortKey>()} openKey="" onOpen={onOpen} />);
    return onOpen;
}

describe("RosterList", () => {
    it("drops the BiS and DPS columns while nobody has a value there", () => {
        show([noList]);
        expect(heads()).toEqual(["#", "Raider", "Bedarf", "Letztes Item", "Items", "Hinweise", ""]);
        expect(screen.queryByText("keine Liste")).not.toBeInTheDocument();
    });

    it("shows BiS with a list and DPS once somebody was simulated", () => {
        show([councilRaider(), { ...noList, key: "berta", character: "Berta" }], { anna: { baseline: 1234.4 } } as unknown as SimResult);
        expect(heads()).toEqual(expect.arrayContaining(["BiS", "DPS"]));
        expect(screen.getByText("1 von 2")).toBeInTheDocument();
        expect(screen.getByText("keine Liste")).toBeInTheDocument();
        expect(screen.getByText("1234")).toBeInTheDocument();
    });

    it("opens the details from the row, but leaves the name its own link", async () => {
        const user = userEvent.setup();
        const onOpen = show([noList]);
        const row = screen.getByText("Anna").closest("[role=row]") as HTMLElement;
        await user.click(within(row).getByText("nie"));
        expect(onOpen).toHaveBeenCalledExactlyOnceWith("Anna");
        await user.click(screen.getByText("Anna"));
        expect(onOpen).toHaveBeenCalledTimes(1);
        await user.click(within(row).getByRole("button", { name: /Details.*Anna/ }));
        expect(onOpen).toHaveBeenCalledTimes(2);
    });

    it("keeps the spec in the name's tooltip", () => {
        show([noList]);
        expect(screen.queryByText("Arkan")).not.toBeInTheDocument();
        expect(document.querySelector("[data-tip='Arkan']")).not.toBeNull();
    });
});

describe("CandidateTable", () => {
    const table = (over: Parameters<typeof councilCandidate>[0]) => renderPage(
        <CandidateTable itemId={1} candidates={[councilCandidate(over)]} sim={null} sortState={sort<CandidateSortKey>()} />,
    );

    it("leaves out list and gain for a version without lists and simulation", () => {
        table({ isBis: false, bisTotal: 0, simSupported: false });
        expect(heads()).not.toEqual(expect.arrayContaining(["Zugewinn"]));
        expect(heads()).not.toEqual(expect.arrayContaining(["Liste"]));
    });

    it("keeps both where they say something", () => {
        table({});
        expect(heads()).toEqual(expect.arrayContaining(["Liste", "Zugewinn"]));
    });
});
