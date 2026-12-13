// Shared Raid-Zentralen (Einstellungen → Kategorien): a table of the active server's hubs,
// a form for a new one with category toggle chips, and the editor of one hub — every part
// saves at once through its own API, outside the page's draft.
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../../../../api";
import type { RaidHub, RaidHubList } from "../../../../api";
import { t } from "../../../../i18n";
import { renderPage } from "../../../../test/render";
import SharedRaidHubs from "../SharedRaidHubs";

vi.mock("../../../../api", async (orig) => ({
    ...(await orig<typeof import("../../../../api")>()),
    getRaidHubs: vi.fn(),
    createRaidHub: vi.fn(),
    updateRaidHub: vi.fn(),
    deleteRaidHub: vi.fn(),
    postRaidHub: vi.fn(),
    removeRaidHubPanel: vi.fn(),
    saveRaidHubLinks: vi.fn(),
    saveRaidHubFeatures: vi.fn(),
}));

const CHANNELS = [{ id: "ch1", name: "raid-zentrale", category: "Raids" }, { id: "ch2", name: "allgemein" }];
const CATEGORIES = [{ id: "c1", name: "Karazhan" }, { id: "c2", name: "Gruul" }, { id: "c3", name: "Magtheridon" }];
const HUB: RaidHub = {
    id: "h0123456789ab", name: "PuGs", categoryIds: ["c1", "c2", "gone"], links: [], features: {},
    channelId: "", postedAt: 0, url: "",
};
const POSTED: RaidHub = { ...HUB, channelId: "ch1", postedAt: Date.UTC(2026, 11, 10, 18), url: "https://discord.com/channels/1/ch1/9" };

function list(over: Partial<RaidHubList> = {}): RaidHubList {
    return {
        guildId: "g1", hubs: [HUB], categories: CATEGORIES, maxHubs: 10, maxCategories: 25, maxLinks: 5,
        featureKeys: ["nextRaid", "attendance", "evaluation", "guildBank", "links"], ...over,
    };
}

function show(data: RaidHubList = list()) {
    vi.mocked(api.getRaidHubs).mockResolvedValue(data);
    renderPage(<SharedRaidHubs channels={CHANNELS} />);
}

const editor = () => within(document.querySelector(".raid-hub-edit") as HTMLElement);

const openHub = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(await screen.findByRole("button", { name: t("common.edit") }));
};

beforeEach(() => {
    vi.mocked(api.getRaidHubs).mockReset();
    vi.mocked(api.createRaidHub).mockReset().mockResolvedValue({ hub: { ...HUB, id: "h999999999999", name: "Server", categoryIds: ["c3"] } });
    vi.mocked(api.updateRaidHub).mockReset().mockResolvedValue({ hub: { ...HUB, name: "Alle Raids", categoryIds: ["c1"] } });
    vi.mocked(api.deleteRaidHub).mockReset().mockResolvedValue({ id: HUB.id });
    vi.mocked(api.postRaidHub).mockReset().mockResolvedValue({ hub: POSTED });
    vi.mocked(api.removeRaidHubPanel).mockReset().mockResolvedValue({ hub: HUB });
    vi.mocked(api.saveRaidHubLinks).mockReset().mockResolvedValue({ hub: { ...HUB, links: [{ label: "WCL", url: "https://example.org", emoji: "" }] } });
    vi.mocked(api.saveRaidHubFeatures).mockReset().mockResolvedValue({ hub: { ...HUB, features: { guildBank: false } } });
});

describe("SharedRaidHubs", () => {
    it("lists the hubs with their known categories and where they are posted", async () => {
        show(list({ hubs: [HUB, { ...POSTED, id: "h111111111111", name: "Zweite" }] }));
        expect(await screen.findByText(t("settings.raidHubs.title"))).toBeInTheDocument();
        expect(screen.getAllByText("Karazhan, Gruul")).toHaveLength(2);
        expect(screen.getByText(t("settings.raidHubs.notPosted"))).toBeInTheDocument();
        expect(screen.getByText("#raid-zentrale")).toBeInTheDocument();
    });

    it("says why nothing can be made without a server or raid categories", async () => {
        show(list({ guildId: "", hubs: [] }));
        expect(await screen.findByText(t("settings.raidHubs.noServer"))).toBeInTheDocument();
    });

    it("needs a raid category of the server", async () => {
        show(list({ categories: [], hubs: [] }));
        expect(await screen.findByText(t("settings.raidHubs.noCategories"))).toBeInTheDocument();
    });

    it("creates a hub from a name and toggle chips", async () => {
        const user = userEvent.setup();
        show(list({ hubs: [] }));
        const create = await screen.findByRole("button", { name: t("settings.raidHubs.create") });
        expect(create).toBeDisabled();
        const chips = within(screen.getByRole("group", { name: t("settings.raidHubs.categories") }));
        await user.click(chips.getByRole("button", { name: "Magtheridon" }));
        expect(chips.getByRole("button", { name: "Magtheridon" })).toHaveAttribute("aria-pressed", "true");
        await user.click(create);
        expect(api.createRaidHub).toHaveBeenCalledWith("", ["c3"]);
        expect(await screen.findByText(t("settings.raidHubs.created"))).toBeInTheDocument();
        // the new hub opens right away, ready to be posted
        expect(editor().getByRole("textbox", { name: t("settings.raidHubs.name") })).toBeInTheDocument();
    });

    it("hides the form once the limit is reached", async () => {
        show(list({ maxHubs: 1 }));
        expect(await screen.findByText(t("settings.raidHubs.full", { count: 1 }))).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: t("settings.raidHubs.create") })).not.toBeInTheDocument();
    });

    it("saves name and categories, dropping a category that has gone", async () => {
        const user = userEvent.setup();
        show();
        await openHub(user);
        const name = editor().getByRole("textbox", { name: t("settings.raidHubs.name") });
        await user.clear(name);
        await user.type(name, "Alle Raids");
        await user.click(editor().getByRole("button", { name: "Gruul" }));
        await user.click(screen.getByRole("button", { name: t("common.save") }));
        expect(api.updateRaidHub).toHaveBeenCalledWith(HUB.id, "Alle Raids", ["c1"]);
        // not posted yet: nothing to redraw
        expect(await screen.findByText(t("settings.raidHubs.savedQuiet"))).toBeInTheDocument();
        expect(screen.getByRole("cell", { name: "Karazhan" })).toBeInTheDocument();
    });

    it("posts into the picked channel and takes the message down after asking", async () => {
        const user = userEvent.setup();
        show();
        await openHub(user);
        const post = screen.getByRole("button", { name: t("settings.categories.panelPost") });
        expect(post).toBeDisabled();
        await user.selectOptions(screen.getByLabelText(t("settings.raidHubs.channel"), { selector: "select" }), "ch1");
        await user.click(post);
        expect(api.postRaidHub).toHaveBeenCalledWith(HUB.id, "ch1");
        expect(await screen.findByRole("link", { name: t("settings.categories.panelView") })).toHaveAttribute("href", POSTED.url);

        await user.click(screen.getByRole("button", { name: t("settings.raidHubs.takeDown") }));
        expect(await screen.findByText(t("settings.raidHubs.takeDownTitle"))).toBeInTheDocument();
        await user.click(screen.getAllByRole("button", { name: t("settings.raidHubs.takeDown") }).at(-1)!);
        expect(api.removeRaidHubPanel).toHaveBeenCalledWith(HUB.id);
        expect(await screen.findByText(t("settings.raidHubs.notPosted"))).toBeInTheDocument();
    });

    it("switches a section off and saves links through the hub's API", async () => {
        const user = userEvent.setup();
        show();
        await openHub(user);
        await user.click(screen.getByRole("switch", { name: t("settings.categories.hubFeature.raid.guildBank") }));
        expect(api.saveRaidHubFeatures).toHaveBeenCalledWith(HUB.id, { guildBank: false });

        await user.click(screen.getByRole("button", { name: t("settings.categories.linkAdd") }));
        const group = within(screen.getAllByRole("group", { name: t("settings.raidHubs.links") })[0]);
        const boxes = group.getAllByRole("textbox");
        // the emoji box comes first
        await user.type(boxes[1], "WCL");
        await user.type(boxes[2], "https://example.org");
        await user.click(screen.getByRole("button", { name: t("settings.categories.linksSave") }));
        expect(api.saveRaidHubLinks).toHaveBeenCalledWith(HUB.id, [{ label: "WCL", url: "https://example.org" }]);
    });

    it("deletes a hub after asking", async () => {
        const user = userEvent.setup();
        show();
        await openHub(user);
        await user.click(screen.getByRole("button", { name: t("common.delete") }));
        expect(await screen.findByText(t("settings.raidHubs.deleteTitle"))).toBeInTheDocument();
        await user.click(screen.getAllByRole("button", { name: t("common.delete") }).at(-1)!);
        expect(api.deleteRaidHub).toHaveBeenCalledWith(HUB.id);
        expect(await screen.findByText(t("settings.raidHubs.deleted"))).toBeInTheDocument();
        expect(screen.queryByText("Karazhan, Gruul")).not.toBeInTheDocument();
    });
    it("falls back to the id of a category without a name", async () => {
        show(list({ categories: [...CATEGORIES, { id: "c4", name: "" }], hubs: [{ ...HUB, categoryIds: ["c1", "c4"] }] }));
        expect(await screen.findByText("Karazhan, c4")).toBeInTheDocument();
        const chips = within(screen.getByRole("group", { name: t("settings.raidHubs.categories") }));
        expect(chips.getByRole("button", { name: "c4" })).toBeInTheDocument();
    });

    it("says at the guild bank switch why mixed versions have none", async () => {
        const user = userEvent.setup();
        show(list({ hubs: [{ ...POSTED, mixedVersions: true }] }));
        await openHub(user);
        expect(screen.getByText(t("settings.raidHubs.mixedVersions"))).toBeInTheDocument();
    });

    it("announces a redraw only for a posted hub", async () => {
        const user = userEvent.setup();
        vi.mocked(api.updateRaidHub).mockResolvedValue({ hub: { ...POSTED, name: "Alle Raids" } });
        show(list({ hubs: [POSTED] }));
        await openHub(user);
        await user.click(screen.getByRole("button", { name: t("common.save") }));
        expect(await screen.findByText(t("settings.raidHubs.saved"))).toBeInTheDocument();
        expect(screen.queryByText(t("settings.raidHubs.savedQuiet"))).not.toBeInTheDocument();
    });
});
