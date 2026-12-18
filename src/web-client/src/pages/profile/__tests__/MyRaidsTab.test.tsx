// "Mein Profil" > "Meine Raids" (design canvas "Meine Raids", variant C "Agenda"):
// the next raid as the stage, the raids after it one line each with the setup
// place as one coloured word, "Braucht deine Antwort" beside it, and the past
// raids behind a switch that is off by default.
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../../../api";
import type { MyRaid, MyRaidsData } from "../../../api";
import { t } from "../../../i18n";
import { renderPage } from "../../../test/render";
import MyRaidsTab from "../MyRaidsTab";
import { stateOf } from "../myRaidsState";

vi.mock("../../../api", async (orig) => ({
    ...(await orig<typeof import("../../../api")>()),
    getMyRaids: vi.fn(),
    getRaidplanPublic: vi.fn(),
}));

const DAY = 86400;
const now = Math.floor(Date.now() / 1000);

function raid(over: Partial<MyRaid> = {}): MyRaid {
    return {
        id: "eh-1", source: "eventhelper", title: "Hyjal+BT", startTime: now + 2 * DAY, categoryName: "Pulse Fresh",
        icon: "", status: "signed", character: "Heilbert", spec: "Holy", specIcon: "", classColor: "#ffffff",
        placement: { group: 2 }, setupApproved: true, deadline: 0, deadlinePassed: false, signupsClosed: false,
        cancelled: false, rosterOnly: false, softresUrl: "", planToken: "",
        guildId: "g1", serverName: "Pulse", characters: [],
        ...over,
    };
}

function data(over: Partial<MyRaidsData> = {}): MyRaidsData {
    return { raids: [raid()], past: [], servers: 1, ...over };
}

async function show(d: MyRaidsData, version = "") {
    vi.mocked(api.getMyRaids).mockResolvedValue(d);
    const user = userEvent.setup();
    renderPage(<MyRaidsTab version={version} />);
    await screen.findByText(new RegExp(`^${t("profile.myRaids.count", { count: d.raids.length })}`));
    return { user };
}

const agenda = () => document.querySelector(".pf-mr-agenda") as HTMLElement;
const rowOf = (title: string) => within(agenda()).getByText(title).closest("li") as HTMLElement;

beforeEach(() => {
    vi.mocked(api.getMyRaids).mockReset();
    vi.mocked(api.getRaidplanPublic).mockReset();
});

describe("Meine Raids", () => {
    it("shows the next raid as the stage: where, title as a link, the character and the setup place", async () => {
        await show(data({ raids: [raid({ softresUrl: "https://softres.it/raid/abc" })] }));
        const stage = screen.getByRole("region", { name: t("profile.myRaids.stage.label") });
        expect(within(stage).getByText(/Pulse \u203a Pulse Fresh/)).toBeInTheDocument();
        expect(within(stage).getByRole("link", { name: "Hyjal+BT" })).toHaveAttribute("href", "/signups?event=eh-1");
        expect(within(stage).getByText(t("profile.myRaids.stage.playing"))).toBeInTheDocument();
        expect(within(stage).getByText("Heilbert")).toBeInTheDocument();
        expect(within(stage).getByText(t("dashboard.personal.setup.group", { group: 2 }))).toHaveClass("pf-mr-good");
        expect(within(stage).getByRole("link", { name: t("dashboard.personal.softres.ready") })).toHaveAttribute("href", "https://softres.it/raid/abc");
        // no plan published: no plan field
        expect(within(stage).queryByText(t("profile.myRaids.stage.plan"))).not.toBeInTheDocument();
        expect(api.getMyRaids).toHaveBeenCalledWith("", false);
    });

    it("asks for the version the menu shows", async () => {
        await show(data(), "forever");
        expect(api.getMyRaids).toHaveBeenCalledWith("forever", false);
    });

    it("words the setup place of each further raid by its meaning", async () => {
        const raids = [
            raid({ id: "next", title: "Erster" }),
            raid({ id: "a", title: "Gruppe", placement: { group: 3 } }),
            raid({ id: "b", title: "Banktag", placement: { bench: true } }),
            raid({ id: "c", title: "Draussen", placement: null, setupApproved: true }),
            raid({ id: "d", title: "Offen", placement: null, setupApproved: false }),
            raid({ id: "e", title: "Ausfall", cancelled: true }),
            raid({ id: "f", title: "Weg", status: "absence", placement: null }),
            raid({ id: "g", title: "Neu", status: "" as MyRaid["status"], placement: null, setupApproved: false }),
        ];
        await show(data({ raids }));
        expect(within(rowOf("Gruppe")).getByText(t("dashboard.personal.setup.group", { group: 3 }))).toHaveClass("pf-mr-good");
        expect(within(rowOf("Banktag")).getByText(t("dashboard.personal.setup.bench"))).toHaveClass("pf-mr-bench");
        expect(within(rowOf("Draussen")).getByText(t("dashboard.personal.setup.notPlaced"))).toHaveClass("pf-mr-medium");
        expect(within(rowOf("Offen")).getByText(t("dashboard.personal.setup.none"))).toHaveClass("pf-mr-muted");
        expect(within(rowOf("Ausfall")).getByText(t("dashboard.personal.status.cancelled"))).toHaveClass("pf-mr-bad");
        expect(rowOf("Ausfall")).toHaveClass("pf-mr-cancelled");
        expect(within(rowOf("Weg")).getByText(t("dashboard.personal.status.absence"))).toHaveClass("pf-mr-bad");
        const fresh = rowOf("Neu");
        expect(within(fresh).getByText(t("profile.myRaids.noAnswer"))).toHaveClass("pf-mr-muted");
        expect(within(fresh).getByText(t("profile.myRaids.notSignedUp"))).toBeInTheDocument();
        // the title opens the raid's signup
        expect(within(rowOf("Gruppe")).getByRole("link", { name: "Gruppe" })).toHaveAttribute("href", "/signups?event=a");
    });

    it("names the raid of a raid group the person is in under the setup place", async () => {
        await show(data({ raids: [raid(), raid({ id: "x", title: "Karazhan", placement: { group: 1, raidTitle: "Kara 2" } })] }));
        expect(within(rowOf("Karazhan")).getByText("Kara 2")).toBeInTheDocument();
    });

    it("gives every signed-up character its line, the placed one with its setup place", async () => {
        const several = raid({
            id: "two", title: "Zwei", placement: { group: 4, character: "Borka" },
            characters: [
                { character: "Heilbert", classColor: "#ffffff", specKey: "", spec: "Holy", specIcon: "", status: "tentative" },
                { character: "Borka", classColor: "#ff7c0a", specKey: "", spec: "Feral", specIcon: "", status: "signed" },
            ],
        });
        await show(data({ raids: [raid(), several] }));
        const row = rowOf("Zwei");
        const borka = within(row).getByText("Borka").closest(".pf-mr-char") as HTMLElement;
        expect(within(borka).getByText(t("dashboard.personal.setup.group", { group: 4 }))).toHaveClass("pf-mr-good");
        const heilbert = within(row).getByText("Heilbert").closest(".pf-mr-char") as HTMLElement;
        expect(within(heilbert).getByText(t("dashboard.personal.status.tentative"))).toHaveClass("pf-mr-tentative");
        expect(within(row).getByText("Borka")).toHaveClass("class-colored");
    });

    it("lists what needs an answer: open raids with the green button, Vielleicht with a change link", async () => {
        const raids = [
            raid(),
            raid({ id: "open", title: "Offen", status: "" as MyRaid["status"], placement: null, deadline: now + DAY }),
            raid({ id: "maybe", title: "Vielleicht", status: "tentative", placement: null }),
            raid({ id: "late", title: "Zu", status: "" as MyRaid["status"], placement: null, deadlinePassed: true }),
        ];
        await show(data({ raids }));
        const side = screen.getByRole("complementary", { name: t("profile.myRaids.side.title") });
        const signUp = within(side).getByRole("link", { name: t("dashboard.personal.signUp") });
        expect(signUp).toHaveAttribute("href", "/signups?event=open");
        expect(signUp).toHaveClass("btn-go");
        expect(within(side).getByText(t("profile.myRaids.side.tentative"))).toBeInTheDocument();
        expect(within(side).getByRole("link", { name: t("profile.myRaids.side.change") })).toHaveAttribute("href", "/signups?event=maybe");
        // past the deadline it takes no answer any more
        expect(within(side).queryByText(/^Zu,/)).not.toBeInTheDocument();
        expect(within(rowOf("Zu")).getByText(t("dashboard.personal.closed"))).toBeInTheDocument();
        expect(within(side).getByRole("link", { name: t("profile.myRaids.side.all") })).toHaveAttribute("href", "/signups");
    });

    it("says when nothing needs an answer", async () => {
        await show(data());
        const side = screen.getByRole("complementary", { name: t("profile.myRaids.side.title") });
        expect(within(side).getByText(t("profile.myRaids.side.none"))).toBeInTheDocument();
    });

    it("counts the servers when there are several", async () => {
        await show(data({ servers: 3 }));
        expect(screen.getByText(new RegExp(t("profile.myRaids.servers", { count: 3 })))).toBeInTheDocument();
    });

    it("keeps the past raids behind a switch that is off and reads them when it is turned on", async () => {
        const { user } = await show(data());
        const toggle = screen.getByRole("switch", { name: t("profile.myRaids.pastSwitch") });
        expect(toggle).not.toBeChecked();
        expect(screen.queryByRole("region", { name: t("profile.myRaids.pastTitle") })).not.toBeInTheDocument();
        vi.mocked(api.getMyRaids).mockResolvedValue(data({ past: [raid({ id: "old", title: "Gruul alt", startTime: now - 3 * DAY, placement: { bench: true } })] }));
        await user.click(toggle);
        const past = await screen.findByRole("region", { name: t("profile.myRaids.pastTitle") });
        expect(api.getMyRaids).toHaveBeenLastCalledWith("", true);
        expect(await within(past).findByText("Gruul alt")).toBeInTheDocument();
        // a past raid is no link to its signup any more
        expect(within(past).queryByRole("link", { name: "Gruul alt" })).not.toBeInTheDocument();
        expect(within(past).getByText(t("dashboard.personal.setup.bench"))).toBeInTheDocument();
    });

    it("says so when there are no past raids", async () => {
        const { user } = await show(data());
        await user.click(screen.getByRole("switch", { name: t("profile.myRaids.pastSwitch") }));
        expect(await screen.findByText(t("profile.myRaids.pastEmpty"))).toBeInTheDocument();
    });

    it("has an empty state that leads to all raids", async () => {
        await show(data({ raids: [] }));
        expect(screen.getByText(t("profile.myRaids.empty"))).toBeInTheDocument();
        expect(screen.getByRole("link", { name: t("profile.myRaids.side.all") })).toHaveAttribute("href", "/signups");
        expect(screen.queryByRole("region", { name: t("profile.myRaids.stage.label") })).not.toBeInTheDocument();
    });

    it("says so when the raids cannot be read", async () => {
        vi.mocked(api.getMyRaids).mockRejectedValue(new Error("boom"));
        renderPage(<MyRaidsTab version="" />);
        expect(await screen.findByText(t("profile.myRaids.failed"))).toBeInTheDocument();
    });

    it("shows the own bosses of the published plan on the stage", async () => {
        vi.mocked(api.getRaidplanPublic).mockResolvedValue({
            data: {
                event: { title: "Hyjal+BT", startTime: now + 2 * DAY },
                bosses: [{ key: "bt/najentus", name: "High Warlord Naj'entus", instanceName: "Black Temple", slots: [], assignments: [{ id: "a1", type: "heal", title: "", assignees: ["user:u1"], targets: [], note: "" }], steps: [], roles: {} }],
                roster: [{ userId: "u1", name: "Heilbert", character: "Heilbert", className: "Priest", role: "healer", group: 2 }],
                me: "u1",
                meIds: ["u1"],
            } as unknown as api.RaidplanPublic,
            etag: "",
        });
        await show(data({ raids: [raid({ planToken: "tok" })] }));
        const stage = screen.getByRole("region", { name: t("profile.myRaids.stage.label") });
        const boss = await within(stage).findByRole("link", { name: "High Warlord Naj'entus" }, { timeout: 4000 });
        expect(boss).toHaveAttribute("href", "/p/tok?section=bt%2Fnajentus");
    });
});

describe("stateOf", () => {
    it("takes the roster-only label for a raid only the roster may join", () => {
        expect(stateOf(raid({ status: "" as MyRaid["status"], rosterOnly: true }), t).word).toBe(t("dashboard.personal.rosterOnly"));
    });
});
