// One instance per raid ID: a raider placed in another raid of the same
// instance in this ID gets a quiet "ID" after the name - in the groups, on the
// bench and in "Angemeldet" -, the full hint in its tooltip and in the raider
// panel. A raid of this server is named with raid number and day, one of
// another server only as "another raid of this ID". A hint only.
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "../../../../api/client";
import type { SetupEditorData, SetupRaidIdHome, SetupRaidIdTaken } from "../../../../api";
import { t } from "../../../../i18n";
import { formatDayDate } from "../../../../lib/format";
import { switchLang } from "../../../../test/i18n";
import { renderPage } from "../../../../test/render";
import { raiderAnswer, MAGE, PRIEST, ROGUE, TANK, editorData, person, setupCtx } from "../../../../test/fixtures/setupEditor";
import RaidIdMark from "../RaidIdMark";
import { raidIdConflict, raidIdHomeText, raidIdText, raidIdWhere } from "../setupText";
import SetupEditor from "../SetupEditor";

vi.mock("../../../../api/client", async (orig) => ({ ...(await orig<typeof import("../../../../api/client")>()), get: vi.fn(), send: vi.fn() }));

const START = Date.UTC(2026, 11, 9, 19, 0) / 1000;
const LOCAL: SetupRaidIdTaken = { local: true, title: "Hyjal F", raidNo: 1, startTime: START };
const OTHER: SetupRaidIdTaken = { other: true };
const HOME: SetupRaidIdHome = { title: "BT", startTime: START, raidNo: 0 };

afterAll(() => switchLang("de"));

describe("raidIdText", () => {
    it("names a raid of this server with raid number and day", () => {
        expect(raidIdText(LOCAL)).toBe(`ID: schon in Hyjal F · Raid 1 (${formatDayDate(START * 1000)})`);
        expect(raidIdText({ local: true, title: "Hyjal F" })).toBe("ID: schon in Hyjal F");
    });

    it("shows the day in server time, like the raid ID itself (a raid at 00:30)", () => {
        // Thu 05.11. 00:30 in Berlin is still Wed 23:30 in UTC.
        const night = Date.UTC(2026, 10, 4, 23, 30) / 1000;
        expect(raidIdText({ local: true, title: "Hyjal F", startTime: night })).toBe("ID: schon in Hyjal F (Do 05.11.)");
    });

    it("names a log or loot of the instance as the source", () => {
        // Wed 04.11.2026 20:00 server time
        const at = Date.UTC(2026, 10, 4, 19, 0) / 1000;
        expect(raidIdText({ local: true, title: "Hyjal F", startTime: at, source: "log" })).toBe("ID: laut Log schon in Hyjal F (Mi 04.11.)");
        expect(raidIdText({ local: true, title: "Hyjal F", source: "loot" })).toBe("ID: laut Loot schon in Hyjal F");
    });

    it("says nothing more about a raid of another server", () => {
        expect(raidIdText(OTHER)).toBe("Schon in einem anderen Raid dieser ID");
    });

    it("is empty without a hint", () => {
        expect(raidIdText(undefined)).toBe("");
    });

    it("speaks English on an English page", async () => {
        await switchLang("en");
        expect(raidIdText(OTHER)).toBe("Already in another raid of this lockout");
        expect(raidIdText({ local: true, title: "Hyjal F", raidNo: 2 })).toBe("Lockout: already in Hyjal F · Raid 2");
        expect(raidIdText({ local: true, title: "Hyjal F", source: "log" })).toBe("Lockout: per log already in Hyjal F");
        expect(raidIdText({ local: true, title: "Hyjal F", source: "loot" })).toBe("Lockout: per loot already in Hyjal F");
        await switchLang("de");
    });
});

describe("raidIdWhere (the tile's second line in \"Angemeldet\")", () => {
    const day = formatDayDate(START * 1000);

    it("names raid, raid number and day - a log or loot as the source", () => {
        expect(raidIdWhere(LOCAL)).toBe(`Hyjal F (Raid 1) · ${day}`);
        expect(raidIdWhere({ local: true, title: "Hyjal F", startTime: START })).toBe(`Hyjal F · ${day}`);
        expect(raidIdWhere({ local: true, title: "Hyjal F", startTime: START, source: "log" })).toBe(`laut Log · ${day}`);
        expect(raidIdWhere({ local: true, title: "Hyjal F", startTime: START, source: "loot" })).toBe(`laut Loot · ${day}`);
    });

    it("says nothing more about a raid of another server", () => {
        expect(raidIdWhere(OTHER)).toBe("anderer Server");
    });
});

describe("RaidIdMark", () => {
    it("draws nothing without a hint", () => {
        const { container } = renderPage(<RaidIdMark taken={undefined} />);
        expect(container.querySelector(".se-raidid")).toBeNull();
    });

    it("is the short word with the hint as tooltip", () => {
        const { container } = renderPage(<RaidIdMark taken={LOCAL} />);
        const mark = container.querySelector(".se-raidid")!;
        expect(mark).toHaveTextContent("ID");
        expect(mark).toHaveAttribute("data-tip", raidIdText(LOCAL));
        expect(mark).toHaveAttribute("data-tip-sub", t("setup.raidId.sub"));
        expect(screen.getByRole("img", { name: raidIdText(LOCAL) })).toBeInTheDocument();
    });

    it("marks the raid this event continues in the good tone - never as a conflict", () => {
        const { container } = renderPage(<RaidIdMark taken={LOCAL} home={HOME} />);
        const mark = container.querySelector(".se-raidid")!;
        expect(mark).toHaveClass("se-raidid-home");
        expect(mark).toHaveAttribute("data-tip", raidIdHomeText(HOME));
        expect(mark).toHaveAttribute("data-tip-sub", t("setup.raidId.homeSub"));
        expect(container.querySelectorAll(".se-raidid")).toHaveLength(1);
    });
});

describe("ID continuation (raidIdHome)", () => {
    it("names the first raid with raid number and day", () => {
        const day = formatDayDate(START * 1000);
        expect(raidIdHomeText(HOME)).toBe(`ID aus BT (${day})`);
        expect(raidIdHomeText({ ...HOME, raidNo: 2 })).toBe(`ID aus BT · Raid 2 (${day})`);
        expect(raidIdHomeText({ title: "BT", startTime: 0, raidNo: 0 })).toBe("ID aus BT");
        expect(raidIdHomeText(undefined)).toBe("");
    });

    it("drops the taken hint as a conflict once the ID is home", () => {
        expect(raidIdConflict({ raidIdTaken: LOCAL })).toBe(LOCAL);
        expect(raidIdConflict({ raidIdTaken: LOCAL, raidIdHome: HOME })).toBeUndefined();
    });

    it("speaks English on an English page", async () => {
        await switchLang("en");
        expect(raidIdHomeText({ title: "BT", startTime: 0, raidNo: 1 })).toBe("Lockout from BT · Raid 1");
        await switchLang("de");
    });
});

describe("in the setup editor", () => {
    let page: SetupEditorData;
    beforeEach(() => {
        vi.mocked(client.get).mockImplementation((path: string) => Promise.resolve(raiderAnswer(path) ?? page));
        vi.mocked(client.send).mockImplementation(() => Promise.resolve(page));
    });

    const POOLED = person("u-pool", "Wandler", { raidIdTaken: OTHER, reasons: ["Schon in einem anderen Raid dieser ID"] });

    async function show() {
        page = editorData({}, {
            groups: [
                { index: 1, slots: [{ ...TANK, raidIdTaken: LOCAL, pos: 1 }, { ...MAGE, pos: 2 }] },
                { index: 2, slots: [{ ...PRIEST, pos: 1 }] },
            ],
            bench: [{ ...ROGUE, raidIdTaken: LOCAL }],
            pool: [POOLED],
        });
        const view = renderPage(<SetupEditor ctx={setupCtx()} />);
        await screen.findByRole("region", { name: t("setup.group.title", { index: 1 }) });
        return view;
    }
    const slot = (character: string) => {
        const el = screen.getAllByText(character).map((e) => e.closest<HTMLElement>("[data-user]")).find(Boolean);
        if (!el) throw new Error(`no slot for ${character}`);
        return el;
    };

    it("marks the line in the groups and on the bench, the tile in \"Angemeldet\" - and only there", async () => {
        await show();
        expect(slot("Bruno").querySelector(".se-raidid")).toHaveAttribute("data-tip", raidIdText(LOCAL));
        expect(slot("Schatten").querySelector(".se-raidid")).not.toBeNull();
        // in "Angemeldet" a coloured tile that says it under the name, no mark beside it
        expect(slot("Wandler")).toHaveClass("se-block-raidId");
        expect(slot("Wandler").querySelector(".se-pp-why")).toHaveTextContent("anderer Server");
        expect(slot("Wandler").querySelector(".se-raidid")).toBeNull();
        expect(slot("Bruno")).not.toHaveClass("se-block-raidId");
        expect(slot("Ignis").querySelector(".se-raidid")).toBeNull();
        expect(slot("Lumen").querySelector(".se-raidid")).toBeNull();
    });

    it("names the hint in the raider panel once, in place of the server's German reason", async () => {
        const user = userEvent.setup();
        await show();
        await user.click(slot("Wandler"));
        const panel = screen.getByRole("complementary", { name: t("setup.person.tip.aria") });
        // the first thing the panel says, and the fact in the table
        expect(within(panel).getAllByText(t("setup.raidId.other"))).toHaveLength(1);
        expect(within(panel).getByText(t("setup.panel.raidIdTaken")).closest("[data-tip]")).toHaveAttribute("data-tip", t("setup.raidId.other"));
    });
});
