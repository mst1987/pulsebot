// "Softres" (SoftresModal) in a raid group (#811): a switch on top picks the
// raid the dialog works for, head and create button name it, and every call
// goes out with that raid's id. A single raid keeps the old dialog.
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../../../../api";
import type { RaidDetailData, RaidGroup } from "../../../../api";
import { t } from "../../../../i18n";
import { renderPage } from "../../../../test/render";
import type { RaidCtx } from "../../meta";
import SoftresModal from "../SoftresModal";

vi.mock("../../../../api", async (orig) => ({
    ...(await orig<typeof import("../../../../api")>()),
    createSoftres: vi.fn(),
    linkSoftres: vi.fn(),
    postRaidSoftres: vi.fn(),
}));

const raid = (over: Partial<RaidGroup["raids"][number]>) => ({
    id: "e1", title: "Mittwoch-Kara", index: 1, size: 10, placed: 0, status: "none" as const,
    approved: false, posted: false, cancelled: false, softres: null, softresSuggested: [], ...over,
});

function group(second: Partial<RaidGroup["raids"][number]> = {}): RaidGroup {
    return {
        id: "g1", primaryId: "e1", count: 2, places: 20,
        raids: [raid({ softresSuggested: ["kara"] }), raid({ id: "e2", title: "Mittwoch-Kara 2", index: 2, softresSuggested: ["gruul"], ...second })],
    };
}

function ctx(over: Partial<RaidDetailData> = {}): RaidCtx {
    const data = {
        event: { id: "e1", title: "Mittwoch-Kara", channelId: "c1", channelName: "kara-mittwoch" },
        guildId: "g",
        softresCatalogue: [{ edition: "tbc", instances: [{ code: "kara", name: "Karazhan" }, { code: "gruul", name: "Gruul's Lair" }] }],
        softresSuggested: ["kara"],
        softresEdition: "tbc",
        softresOff: false,
        eventSoftres: null,
        raidGroup: group(),
        ...over,
    } as unknown as RaidDetailData;
    return { data, eventId: "e1", onChanged: vi.fn(), openModal: vi.fn(), openPlayer: vi.fn() };
}

const raidSwitch = () => screen.getByRole("radiogroup", { name: t("raidModals.softres.raidPick") });

beforeEach(() => {
    localStorage.clear();
    vi.mocked(api.createSoftres).mockReset().mockResolvedValue({ message: "Liste angelegt." } as never);
    vi.mocked(api.linkSoftres).mockReset().mockResolvedValue({ message: "Link gespeichert." } as never);
    vi.mocked(api.postRaidSoftres).mockReset().mockResolvedValue({ message: "Gepostet." } as never);
});

describe("SoftresModal in a raid group (#811)", () => {
    it("starts on the opened raid and names it in head and button", () => {
        renderPage(<SoftresModal ctx={ctx()} open onClose={vi.fn()} />);
        expect(raidSwitch()).toBeInTheDocument();
        expect(screen.getByRole("radio", { name: "Raid 1 · Mittwoch-Kara" })).toHaveAttribute("aria-checked", "true");
        expect(screen.getByText(t("raidModals.softres.titleRaid", { index: 1 }))).toBeInTheDocument();
        expect(screen.getByRole("button", { name: t("raidModals.softres.createFor", { index: 1 }) })).toBeEnabled();
    });

    it("switches to raid 2: head, kicker and button name it, the list is created for its id", async () => {
        const user = userEvent.setup();
        const c = ctx();
        renderPage(<SoftresModal ctx={c} open onClose={vi.fn()} />);
        await user.click(screen.getByRole("radio", { name: "Raid 2 · Mittwoch-Kara 2" }));

        expect(screen.getByText(t("raidModals.softres.titleRaid", { index: 2 }))).toBeInTheDocument();
        expect(screen.queryByText(t("raidModals.softres.titleRaid", { index: 1 }))).not.toBeInTheDocument();
        expect(screen.getByText("Mittwoch-Kara 2")).toBeInTheDocument();
        // raid 2 starts from its own suggestion
        expect(screen.getByRole("checkbox", { name: "Gruul's Lair" })).toBeChecked();
        expect(screen.getByRole("checkbox", { name: "Karazhan" })).not.toBeChecked();

        await user.click(screen.getByRole("button", { name: t("raidModals.softres.createFor", { index: 2 }) }));
        await waitFor(() => expect(api.createSoftres).toHaveBeenCalledWith(expect.objectContaining({ event: "e2", instanceCodes: ["gruul"] })));
        await waitFor(() => expect(c.onChanged).toHaveBeenCalledWith("Liste angelegt."));
    });

    it("enters a link for the selected raid", async () => {
        const user = userEvent.setup();
        renderPage(<SoftresModal ctx={ctx()} open onClose={vi.fn()} />);
        await user.click(screen.getByRole("radio", { name: "Raid 2 · Mittwoch-Kara 2" }));
        await user.click(screen.getByRole("radio", { name: t("raidModals.softres.modeLink") }));
        await user.type(screen.getByLabelText(t("raidModals.softres.viewUrl")), "https://softres.it/raid/abc");
        await user.click(screen.getByRole("button", { name: t("raidModals.softres.saveLink") }));
        await waitFor(() => expect(api.linkSoftres).toHaveBeenCalledWith({ event: "e2", softresUrl: "https://softres.it/raid/abc", softresEditUrl: "" }));
    });

    it("shows a raid's own list on the post tab and posts with its id", async () => {
        const user = userEvent.setup();
        const second = {
            softres: {
                url: "https://softres.it/raid/r2", editUrl: "https://softres.it/raid/r2?adminToken=x", edition: "tbc",
                instances: ["gruul"], amount: 2, hardReserveCount: 0,
                posted: true, postedChannelId: "c1", postedMessageId: "m1", postedMessage: "",
            },
        };
        renderPage(<SoftresModal ctx={ctx({ raidGroup: group(second) })} open onClose={vi.fn()} />);
        // raid 1 has no list: no post tab
        expect(screen.queryByRole("radio", { name: t("raidModals.softres.modePost") })).not.toBeInTheDocument();

        await user.click(screen.getByRole("radio", { name: "Raid 2 · Mittwoch-Kara 2" }));
        expect(screen.getByRole("radio", { name: t("raidModals.softres.modePost") })).toHaveAttribute("aria-checked", "true");
        expect(screen.getByRole("link", { name: t("raidModals.softres.viewList") })).toHaveAttribute("href", "https://softres.it/raid/r2");
        expect(screen.getByText(t("raidModals.shared.posted"))).toBeInTheDocument();

        await user.click(screen.getByRole("button", { name: t("raidModals.shared.updateMessage") }));
        await waitFor(() => expect(api.postRaidSoftres).toHaveBeenCalledWith({ event: "e2", message: "" }));
    });

    it("a single raid has no raid switch and the plain head", () => {
        renderPage(<SoftresModal ctx={ctx({ raidGroup: null })} open onClose={vi.fn()} />);
        expect(screen.queryByRole("radiogroup", { name: t("raidModals.softres.raidPick") })).not.toBeInTheDocument();
        expect(screen.getByText(t("raidModals.softres.titleCreate"))).toBeInTheDocument();
        expect(screen.getByRole("button", { name: t("raidModals.softres.create") })).toBeInTheDocument();
    });
});
