// "Mein Profil" > "Meine Raids" (design canvas "Meine Raids", variant C "Agenda"):
// the next raid as the stage, the raids after it one line each with the setup
// place as one coloured word, "Braucht deine Antwort" beside it, and the past
// raids behind a switch that is off by default. The list is the one of the
// bot's /meineraids (services/signups/myRaids.js).
import { fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../../../api";
import type { MyRaid, MyRaidCharacter, MyRaidsData } from "../../../api";
import { t } from "../../../i18n";
import { renderPage } from "../../../test/render";
import MyRaidsTab from "../MyRaidsTab";
import { asFilter, canAnswer, filterRaids, stateOf } from "../myRaidsState";

vi.mock("../../../api", async (orig) => ({
    ...(await orig<typeof import("../../../api")>()),
    getMyRaids: vi.fn(),
    getRaidplanPublic: vi.fn(),
}));

const DAY = 86400;
const now = Math.floor(Date.now() / 1000);

function char(over: Partial<MyRaidCharacter> = {}): MyRaidCharacter {
    return {
        character: "Heilbert", classColor: "#ffffff", specKey: "", spec: "Holy", specIcon: "", status: "signed",
        places: [{ raidIndex: 1, group: 2, bench: false }], setupState: "group",
        ...over,
    };
}

function raid(over: Partial<MyRaid> = {}): MyRaid {
    return {
        id: "eh-1", source: "eventhelper", guildId: "g1", serverName: "Pulse", title: "Hyjal+BT", startTime: now + 2 * DAY,
        categoryName: "Pulse Fresh", versionId: "forever", icon: "", kind: "raid", status: "signed", cancelled: false,
        openToAll: false, deadline: 0, deadlinePassed: false, raids: 1, characters: [char()], softresUrl: "",
        planToken: "", planBosses: [], signedUp: true, inSetup: true,
        ...over,
    };
}

/** An answer of "signed" whose character has no place yet. */
const unplaced = (setupState: string) => [char({ places: [], setupState })];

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
    localStorage.clear();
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
        expect(api.getMyRaids).toHaveBeenCalledWith("");
    });

    it("asks for the version the menu shows", async () => {
        await show(data(), "forever");
        expect(api.getMyRaids).toHaveBeenCalledWith("forever");
    });

    it("words the setup place of each further raid by its meaning", async () => {
        const raids = [
            raid({ id: "next", title: "Erster" }),
            raid({ id: "a", title: "Gruppe", characters: [char({ places: [{ raidIndex: 1, group: 3, bench: false }] })] }),
            raid({ id: "b", title: "Banktag", characters: [char({ places: [{ raidIndex: 1, group: 0, bench: true }], setupState: "bench" })] }),
            raid({ id: "c", title: "Draussen", kind: "notPlaced", characters: unplaced("notPlaced") }),
            raid({ id: "d", title: "Offen", characters: unplaced("noSetup") }),
            raid({ id: "e", title: "Ausfall", kind: "cancelled", cancelled: true }),
            raid({ id: "f", title: "Weg", kind: "absent", status: "absence", characters: [] }),
            raid({ id: "g", title: "Neu", kind: "open", status: "", characters: [] }),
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

    it("names the raid of a raid group with several raids beside the setup place", async () => {
        const kara = raid({ id: "x", title: "Karazhan", raids: 2, characters: [char({ places: [{ raidIndex: 2, group: 1, bench: false }] })] });
        await show(data({ raids: [raid(), kara] }));
        expect(within(rowOf("Karazhan")).getByText(t("profile.myRaids.raidOf", { n: 2 }))).toBeInTheDocument();
    });

    it("gives every signed-up character its own place, two characters in one raid included", async () => {
        const several = raid({
            id: "two", title: "Zwei", raids: 2,
            characters: [
                char({ character: "Heilbert", places: [{ raidIndex: 1, group: 0, bench: true }], setupState: "bench" }),
                char({ character: "Borka", classColor: "#ff7c0a", spec: "Feral", places: [{ raidIndex: 2, group: 4, bench: false }] }),
            ],
        });
        await show(data({ raids: [raid(), several] }));
        const row = rowOf("Zwei");
        const borka = within(row).getByText("Borka").closest(".pf-mr-char") as HTMLElement;
        // a no-break space before the dot keeps it on the line of the word before it
        expect(within(borka).getByText(`${t("dashboard.personal.setup.group", { group: 4 })}\u00a0\u00b7 ${t("profile.myRaids.raidOf", { n: 2 })}`, { normalizer: (s) => s })).toHaveClass("pf-mr-good");
        const heilbert = within(row).getByText("Heilbert").closest(".pf-mr-char") as HTMLElement;
        expect(within(heilbert).getByText(`${t("dashboard.personal.setup.bench")}\u00a0\u00b7 ${t("profile.myRaids.raidOf", { n: 1 })}`, { normalizer: (s) => s })).toHaveClass("pf-mr-bench");
        expect(within(row).getByText("Borka")).toHaveClass("class-colored");
        // the big word takes the best place: a group before the bench
        expect(row.querySelector(".pf-mr-state")).toHaveClass("pf-mr-good");
    });

    it("shows each character's own answer when it is not placed", async () => {
        const several = raid({
            id: "maybe2", title: "Mischung",
            characters: [
                char({ character: "Heilbert", status: "tentative", places: [], setupState: "noSetup" }),
                char({ character: "Borka", places: [], setupState: "notPlaced" }),
            ],
        });
        await show(data({ raids: [raid(), several] }));
        const row = rowOf("Mischung");
        const heilbert = within(row).getByText("Heilbert").closest(".pf-mr-char") as HTMLElement;
        expect(within(heilbert).getByText(t("dashboard.personal.status.tentative"))).toHaveClass("pf-mr-tentative");
        const borka = within(row).getByText("Borka").closest(".pf-mr-char") as HTMLElement;
        expect(within(borka).getByText(t("dashboard.personal.setup.notPlaced"))).toHaveClass("pf-mr-medium");
    });

    it("counts the bosses of the published plan in the agenda and names them in the tooltip", async () => {
        const planned = raid({ id: "p", title: "Geplant", planToken: "tok", planBosses: ["Naj'entus", "Supremus", "Akama"] });
        const fresh = raid({ id: "q", title: "Ohne Bosse", planToken: "tok2", planBosses: [] });
        await show(data({ raids: [raid(), planned, fresh] }));
        const link = within(rowOf("Geplant")).getByRole("link", { name: t("profile.myRaids.planBosses", { count: 3 }) });
        expect(link).toHaveAttribute("href", "/p/tok");
        expect(link).toHaveAttribute("data-tip-sub", "Naj'entus\nSupremus\nAkama");
        expect(link).not.toHaveAttribute("title");
        expect(within(rowOf("Ohne Bosse")).getByRole("link", { name: t("dashboard.personal.plan.title") })).toHaveAttribute("href", "/p/tok2");
        // the plan does not load per raid
        expect(api.getRaidplanPublic).not.toHaveBeenCalled();
    });

    it("lists what needs an answer: open raids with the green button, Vielleicht with a change link", async () => {
        const raids = [
            raid(),
            raid({ id: "open", title: "Offen", kind: "open", status: "", characters: [], deadline: now + DAY }),
            raid({ id: "maybe", title: "Vielleicht", status: "tentative", characters: unplaced("noSetup") }),
            raid({ id: "late", title: "Zu", kind: "open", status: "", characters: [], deadlinePassed: true }),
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
        expect(within(side).getByRole("link", { name: t("profile.myRaids.side.all") })).toHaveAttribute("href", "/signups");
    });

    it("says when nothing needs an answer", async () => {
        await show(data());
        const side = screen.getByRole("complementary", { name: t("profile.myRaids.side.title") });
        expect(within(side).getByText(t("profile.myRaids.side.none"))).toBeInTheDocument();
    });

    it("counts the servers when there are several", async () => {
        const raids = ["g1", "g2", "g3"].map((guildId, i) => raid({ id: `eh-${i}`, guildId, serverName: guildId }));
        await show(data({ raids, servers: 3 }));
        expect(screen.getByText(new RegExp(t("profile.myRaids.servers", { count: 3 })))).toBeInTheDocument();
    });

    it("keeps the past raids behind a switch that is off and reads them when it is turned on", async () => {
        const { user } = await show(data());
        const toggle = screen.getByRole("switch", { name: t("profile.myRaids.pastSwitch") });
        expect(toggle).not.toBeChecked();
        expect(screen.queryByRole("region", { name: t("profile.myRaids.pastTitle") })).not.toBeInTheDocument();
        const old = raid({ id: "old", title: "Gruul alt", startTime: now - 3 * DAY, characters: [char({ places: [{ raidIndex: 1, group: 0, bench: true }], setupState: "bench" })] });
        vi.mocked(api.getMyRaids).mockResolvedValue(data({ raids: [], past: [old] }));
        await user.click(toggle);
        const past = await screen.findByRole("region", { name: t("profile.myRaids.pastTitle") });
        // the switch asks the past raids alone; the coming ones are not loaded again and stay on screen
        expect(api.getMyRaids).toHaveBeenLastCalledWith("", true, false);
        expect(api.getMyRaids).toHaveBeenCalledTimes(2);
        expect(await within(past).findByText("Gruul alt")).toBeInTheDocument();
        // a past raid is no link to its signup any more
        expect(within(past).queryByRole("link", { name: "Gruul alt" })).not.toBeInTheDocument();
        expect(within(past).getByText(t("dashboard.personal.setup.bench"))).toBeInTheDocument();
        expect(screen.getByRole("region", { name: t("profile.myRaids.stage.label") })).toBeInTheDocument();
        // off again: nothing reloads, the coming raids never blink
        await user.click(toggle);
        expect(screen.queryByRole("region", { name: t("profile.myRaids.pastTitle") })).not.toBeInTheDocument();
        expect(api.getMyRaids).toHaveBeenCalledTimes(2);
        expect(screen.getByRole("region", { name: t("profile.myRaids.stage.label") })).toBeInTheDocument();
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
        await show(data({ raids: [raid({ planToken: "tok", planBosses: ["High Warlord Naj'entus"] })] }));
        const stage = screen.getByRole("region", { name: t("profile.myRaids.stage.label") });
        const boss = await within(stage).findByRole("link", { name: "High Warlord Naj'entus" }, { timeout: 4000 });
        expect(boss).toHaveAttribute("href", "/p/tok?section=bt%2Fnajentus");
    });
});

describe("Meine Raids: filter", () => {
    const FILTER_KEY = "eh-profile-myraids-filter";
    const chip = (key: string) => screen.getByRole("radio", { name: t(`profile.myRaids.filter.${key}`) });
    const stage = () => screen.queryByRole("region", { name: t("profile.myRaids.stage.label") });

    function mixed() {
        return [
            raid({ id: "set", title: "Gesetzt" }),
            raid({ id: "bank", title: "Banktag", characters: [char({ places: [{ raidIndex: 1, group: 0, bench: true }], setupState: "bench" })] }),
            raid({ id: "out", title: "Draussen", kind: "notPlaced", characters: unplaced("notPlaced"), inSetup: false }),
            raid({ id: "open", title: "Offen", kind: "open", status: "", characters: [], signedUp: false, inSetup: false, deadline: now + DAY }),
        ];
    }

    it("starts on Alle and shows every raid", async () => {
        await show(data({ raids: mixed() }));
        expect(chip("all")).toHaveAttribute("aria-checked", "true");
        expect(within(agenda()).getByText("Offen")).toBeInTheDocument();
    });

    it("keeps only the signed-up raids on Angemeldet, the sidebar unfiltered, and remembers the choice", async () => {
        const { user } = await show(data({ raids: mixed() }));
        await user.click(chip("signedUp"));
        expect(chip("signedUp")).toHaveAttribute("aria-checked", "true");
        expect(within(stage() as HTMLElement).getByText("Gesetzt")).toBeInTheDocument();
        expect(within(agenda()).getByText("Draussen")).toBeInTheDocument();
        expect(within(agenda()).queryByText("Offen")).not.toBeInTheDocument();
        // what takes an answer is never filtered away
        const side = screen.getByRole("complementary", { name: t("profile.myRaids.side.title") });
        expect(within(side).getByRole("link", { name: t("dashboard.personal.signUp") })).toHaveAttribute("href", "/signups?event=open");
        expect(screen.getByText(new RegExp(`^${t("profile.myRaids.count", { count: 3 })}`))).toBeInTheDocument();
        expect(JSON.parse(localStorage.getItem(FILTER_KEY) as string)).toBe("signedUp");
    });

    it("keeps only the raids with a setup place on Im Setup", async () => {
        localStorage.setItem(FILTER_KEY, JSON.stringify("inSetup"));
        vi.mocked(api.getMyRaids).mockResolvedValue(data({ raids: [raid({ id: "out", title: "Draussen", inSetup: false }), ...mixed().slice(0, 2)] }));
        renderPage(<MyRaidsTab version="" />);
        // the count is the one of the filtered list
        await screen.findByText(new RegExp(`^${t("profile.myRaids.count", { count: 2 })}`));
        expect(chip("inSetup")).toHaveAttribute("aria-checked", "true");
        expect(within(stage() as HTMLElement).getByText("Gesetzt")).toBeInTheDocument();
        expect(within(agenda()).getByText("Banktag")).toBeInTheDocument();
        expect(screen.queryByText("Draussen")).not.toBeInTheDocument();
    });

    it("says so when the filter leaves nothing and leads back to Alle", async () => {
        localStorage.setItem(FILTER_KEY, JSON.stringify("inSetup"));
        const raids = [raid({ id: "out", title: "Draussen", kind: "notPlaced", characters: unplaced("notPlaced"), inSetup: false })];
        vi.mocked(api.getMyRaids).mockResolvedValue(data({ raids }));
        const user = userEvent.setup();
        renderPage(<MyRaidsTab version="" />);
        expect(await screen.findByText(t("profile.myRaids.filter.emptyInSetup"))).toBeInTheDocument();
        expect(stage()).not.toBeInTheDocument();
        // the sidebar stays
        expect(screen.getByRole("complementary", { name: t("profile.myRaids.side.title") })).toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: t("profile.myRaids.filter.showAll") }));
        expect(within(stage() as HTMLElement).getByText("Draussen")).toBeInTheDocument();
        expect(JSON.parse(localStorage.getItem(FILTER_KEY) as string)).toBe("all");
    });

    it("names the servers of the filtered raids only", async () => {
        localStorage.setItem(FILTER_KEY, JSON.stringify("inSetup"));
        const raids = [
            raid({ id: "a", title: "Gesetzt", guildId: "g1" }),
            raid({ id: "b", title: "Draussen", guildId: "g2", kind: "notPlaced", characters: unplaced("notPlaced"), inSetup: false }),
        ];
        vi.mocked(api.getMyRaids).mockResolvedValue(data({ raids, servers: 2 }));
        const user = userEvent.setup();
        renderPage(<MyRaidsTab version="" />);
        const count = await screen.findByText(new RegExp(`^${t("profile.myRaids.count", { count: 1 })}`));
        expect(count.textContent).not.toContain(t("profile.myRaids.servers", { count: 2 }));
        await user.click(chip("all"));
        expect(screen.getByText(new RegExp(t("profile.myRaids.servers", { count: 2 })))).toBeInTheDocument();
    });

    it("filters the past raids too and says so when none is left", async () => {
        localStorage.setItem(FILTER_KEY, JSON.stringify("signedUp"));
        const { user } = await show(data());
        const old = raid({ id: "old", title: "Gruul abgemeldet", startTime: now - 3 * DAY, status: "declined", characters: [], signedUp: false, inSetup: false });
        vi.mocked(api.getMyRaids).mockResolvedValue(data({ raids: [], past: [old] }));
        await user.click(screen.getByRole("switch", { name: t("profile.myRaids.pastSwitch") }));
        const past = await screen.findByRole("region", { name: t("profile.myRaids.pastTitle") });
        expect(await within(past).findByText(t("profile.myRaids.filter.emptySignedUp"))).toBeInTheDocument();
        expect(within(past).queryByText("Gruul abgemeldet")).not.toBeInTheDocument();
    });

    it("shows the raid picture: a banner on the stage, a fixed box in each row, the icon where there is none", async () => {
        await show(data({ raids: [
            raid({ id: "next", title: "Hyjal", image: "/raid-art/hyjal?v=1", imageName: "Hyjalgipfel" }),
            raid({ id: "bt", title: "Tempel", image: "https://render.worldofwarcraft.com/eu/zones/black-temple-small.jpg", imageName: "Der Schwarze Tempel" }),
            raid({ id: "none", title: "Ohne Bild", icon: "/zone/x.png", image: "", imageName: "" }),
            raid({ id: "off", title: "Gruul faellt aus", kind: "cancelled", cancelled: true, image: "/raid-art/bt?v=2", imageName: "Der Schwarze Tempel" }),
        ] }));
        const stage = screen.getByRole("region", { name: t("profile.myRaids.stage.label") });
        const banner = within(stage).getByRole("img", { name: "Hyjalgipfel" });
        expect(banner).toHaveAttribute("src", "/raid-art/hyjal?v=1");
        expect(banner).toHaveAttribute("loading", "lazy");
        expect(banner.closest(".pf-mr-banner")).not.toBeNull();
        // the title and when/where sit on the picture
        expect(within(banner.closest(".pf-mr-banner") as HTMLElement).getByRole("link", { name: "Hyjal" })).toBeInTheDocument();
        const thumb = within(rowOf("Tempel")).getByRole("img", { name: "Der Schwarze Tempel" });
        expect(thumb.closest(".pf-mr-thumb")).not.toBeNull();
        expect(thumb).toHaveAttribute("loading", "lazy");
        // no picture: the icon in the same box, so the columns stay
        const box = rowOf("Ohne Bild").querySelector(".pf-mr-thumb") as HTMLElement;
        expect(box.querySelector("img")).toHaveAttribute("src", "/zone/x.png");
        expect(rowOf("Gruul faellt aus")).toHaveClass("pf-mr-cancelled");
        expect(within(rowOf("Gruul faellt aus")).getByRole("img", { name: "Der Schwarze Tempel" }).closest(".pf-mr-thumb")).not.toBeNull();
    });

    it("falls back to the icon when the picture does not load", async () => {
        await show(data({ raids: [raid({ title: "Kaputt", icon: "/zone/k.png", image: "/raid-art/gone?v=1", imageName: "Karazhan" })] }));
        const stage = screen.getByRole("region", { name: t("profile.myRaids.stage.label") });
        fireEvent.error(within(stage).getByRole("img", { name: "Karazhan" }));
        expect(within(stage).queryByRole("img", { name: "Karazhan" })).not.toBeInTheDocument();
        expect(stage.querySelector(".pf-mr-banner")).toBeNull();
        expect(stage.querySelector(".pf-mr-stage-top img")).toHaveAttribute("src", "/zone/k.png");
    });
});

describe("myRaidsState", () => {
    it("filters by the flags of the server and takes only known filters", () => {
        const list = [raid({ id: "a" }), raid({ id: "b", inSetup: false }), raid({ id: "c", signedUp: false, inSetup: false })];
        expect(filterRaids(list, "all")).toBe(list);
        expect(filterRaids(list, "signedUp").map((r) => r.id)).toEqual(["a", "b"]);
        expect(filterRaids(list, "inSetup").map((r) => r.id)).toEqual(["a"]);
        expect(asFilter("inSetup")).toBe("inSetup");
        expect(asFilter("quatsch")).toBe("all");
        expect(asFilter(undefined)).toBe("all");
    });

    it("takes an answer only for an open raid before its deadline", () => {
        expect(canAnswer(raid({ kind: "open", status: "" }))).toBe(true);
        expect(canAnswer(raid({ kind: "open", status: "", deadlinePassed: true }))).toBe(false);
        expect(canAnswer(raid())).toBe(false);
    });

    it("words a signed raid without a setup as no setup yet", () => {
        expect(stateOf(raid({ characters: unplaced("noSetup") }), t).word).toBe(t("dashboard.personal.setup.none"));
    });
});
