// /meineraids: the member's coming raids of every server as one card (D3). The list itself is
// services/signups/myRaids.js (own suite); here the card for every state, the limits, the slash command and the
// "Antwort ändern" button.
const { MessageFlags } = require("discord.js");

jest.mock("../../../src/services/signups/myRaids", () => ({ loadMyRaids: jest.fn() }));
jest.mock("../../../src/stores/settings/settingsStore", () => ({ ...jest.requireActual("../../../src/stores/settings/settingsStore"), getConfig: () => ({ guildId: "g1" }) }));
jest.mock("../../../src/stores/events/eventStore", () => ({ ...jest.requireActual("../../../src/stores/events/eventStore"), getEvent: jest.fn() }));
jest.mock("../../../src/services/events/eventArchive", () => ({ archivedNotice: jest.fn(() => "") }));
jest.mock("../../../src/services/signups/signupService", () => ({ ...jest.requireActual("../../../src/services/signups/signupService"), checkRaiderRole: jest.fn(async () => ({})) }));
jest.mock("../../../src/utils/signup/signupDialog", () => ({ buildSignupDialog: jest.fn(() => ({ content: "dialog", components: [] })) }));

const { loadMyRaids } = require("../../../src/services/signups/myRaids");
const { getEvent } = require("../../../src/stores/events/eventStore");
const { archivedNotice } = require("../../../src/services/events/eventArchive");
const { checkRaiderRole } = require("../../../src/services/signups/signupService");
const { buildSignupDialog } = require("../../../src/utils/signup/signupDialog");
const command = require("../../../src/commands/profile/meineraids");
const { mockInteraction } = require("../../helpers/mockInteraction");
const { cardText, cardButtons } = require("../../helpers/cardText");
const { memberMayRun } = require("../../helpers/botCommandAccess");
const { countComponents, MAX_COMPONENTS, CARD_TEXT_LIMIT } = require("../../../src/utils/discord/card");

const USER = "300000000000000001";
const START = 2000000000;

function raid(over = {}) {
    return {
        id: "eh-kara", guildId: "100000000000000001", serverName: "Pulse", source: "eventhelper", title: "Karazhan",
        startTime: START, channelId: "200000000000000001", versionId: "tbc", status: "signed", softresUrl: "",
        kind: "raid", raids: 1, inSetup: true, raidplanUrl: "",
        characters: [{ name: "Kelthira", spec: "Mage-Frost", status: "signed", places: [{ raidIndex: 1, group: 2, bench: false }], setupState: "group" }],
        ...over,
    };
}

function result(raids, others = [], over = {}) {
    const all = [...raids, ...others];
    const mine = all.filter((e) => e.kind === "raid" || e.kind === "notPlaced");
    return {
        raids, others,
        counts: { mine: mine.length, inSetup: mine.filter((e) => e.inSetup).length, noAnswer: raids.filter((e) => e.kind === "open").length },
        versions: [...new Set(all.map((e) => e.versionId))],
        servers: [...new Set(all.map((e) => e.serverName))],
        ...over,
    };
}

const view = (r, lang = "de") => command.view(r, { lang, emojis: {} });

beforeEach(() => jest.clearAllMocks());

describe("/meineraids", () => {
    it("may be run by every member", () => {
        expect(command.defaultAccess).toBe("everyone");
        expect(command.group).toBe("signup");
        expect(memberMayRun(command)).toBe(true);
        expect(command.data.toJSON().description.length).toBeLessThanOrEqual(100);
    });

    describe("view", () => {
        it("counts on top and shows a raid with date, channel, character, spec and group", () => {
            const payload = view(result([raid()]));
            const text = cardText(payload);
            expect(payload.flags & MessageFlags.IsComponentsV2).toBeTruthy();
            expect(payload.flags & MessageFlags.Ephemeral).toBeTruthy();
            expect(text).toContain("## Deine Raids");
            expect(text).toContain("In 1 von 1 Raids im Setup");
            expect(text).toContain("**Karazhan**");
            expect(text).toContain(`<t:${START}:F> · <#200000000000000001>`);
            expect(text).toMatch(/Kelthira · .*Frost.* · Gruppe 2/);
            // one server, one version: no server name or version note per raid, both in the foot
            expect(text).not.toContain("<#200000000000000001> · Pulse");
            expect(text).toContain("-# TBC Anniversary · Server Pulse");
            expect(cardButtons(payload).map((b) => b.label)).toEqual(["Im Web öffnen"]);
        });

        it("several characters each with their place, a further raid of the group as 'Raid 2'", () => {
            const text = cardText(view(result([raid({
                raids: 2,
                characters: [
                    { name: "Malgorn", spec: "Warrior-Protection", status: "signed", places: [{ raidIndex: 1, group: 1, bench: false }], setupState: "group" },
                    { name: "Kelthira", spec: "Mage-Frost", status: "signed", places: [{ raidIndex: 2, group: 0, bench: true }], setupState: "bench" },
                ],
            })])));
            expect(text).toContain("Malgorn · Raid 1 · Gruppe 1 · Kelthira · Raid 2 · Bank");
        });

        it("a tentative answer without setup offers to change the answer", () => {
            const payload = view(result([raid({
                status: "tentative", inSetup: false,
                characters: [{ name: "Kelthira", spec: "Mage-Frost", status: "tentative", places: [], setupState: "noSetup" }],
            })]));
            expect(cardText(payload)).toMatch(/Kelthira · .* · Vielleicht · Noch kein Setup/);
            const btn = cardButtons(payload).find((b) => b.label === "Antwort ändern");
            expect(btn.custom_id).toBe("meineraids:answer:eh-kara");
        });

        it("links a published raid plan", () => {
            const payload = view(result([raid({ raidplanUrl: "https://example.invalid/p/abc" })]));
            expect(cardButtons(payload).find((b) => b.label === "Raidplan").url).toBe("https://example.invalid/p/abc");
        });

        it("a raid without an answer: 'Noch nicht angemeldet' with the green one-click signup", () => {
            const payload = view(result([raid({ kind: "open", status: "", characters: undefined, inSetup: undefined })]));
            const text = cardText(payload);
            expect(text).toContain("Noch nicht angemeldet");
            expect(text).toContain("0 ohne Antwort".replace("0", "1"));
            const btn = cardButtons(payload).find((b) => b.label === "Anmelden");
            expect(btn.custom_id).toBe("event-btn:eh-kara:quick");
            expect(btn.style).toBe(3);
        });

        it("a Raid-Helper raid shows the answer only and links its post", () => {
            const payload = view(result([raid({
                id: "1400000000000000001", source: "raidhelper", raidplanUrl: undefined, raids: undefined, inSetup: undefined,
                characters: [{ name: "", spec: "", specName: "Frost", status: "signed", places: [], setupState: "" }],
                messageUrl: "https://discord.com/channels/1/2/3",
            })]));
            expect(cardText(payload)).toContain("Frost · Angemeldet");
            expect(cardButtons(payload).find((b) => b.label === "Zum Raid").url).toBe("https://discord.com/channels/1/2/3");
        });

        it("mixed versions and servers: each raid names its server and version", () => {
            const text = cardText(view(result([
                raid(),
                raid({ id: "eh-ony", title: "Onyxia", versionId: "forever", serverName: "PuGs", startTime: START + 3600 }),
            ])));
            expect(text).toContain("<#200000000000000001> · Pulse · TBC");
            expect(text).toContain("<#200000000000000001> · PuGs · Forever");
            expect(text).toContain("TBC Anniversary · WoW Forever · Server Pulse und PuGs");
        });

        it("cancelled, signed off and not placed raids go into one line below", () => {
            const text = cardText(view(result([raid()], [
                raid({ id: "eh-bt", title: "Black Temple", kind: "cancelled" }),
                raid({ id: "eh-mag", title: "Magtheridon's Lair", kind: "absent", status: "absence" }),
                raid({ id: "eh-hyjal", title: "Hyjal Summit", kind: "notPlaced", inSetup: false }),
            ])));
            expect(text).toContain("Außerdem: **Black Temple** abgesagt · **Magtheridon's Lair** abgemeldet · **Hyjal Summit** nicht aufgestellt");
            expect(text).toContain("In 1 von 2 Raids im Setup");
        });

        it("without raids says so", () => {
            const text = cardText(view(result([])));
            expect(text).toContain("Auf deinen Servern stehen keine Raids an.");
        });

        it("in English", () => {
            const text = cardText(view(result([raid()]), "en"));
            expect(text).toContain("## Your raids");
            expect(text).toContain("In the setup of 1 of 1 raids");
            expect(text).toContain("Group 2");
        });

        it("keeps inside 40 components and 4000 characters and names the rest", () => {
            const many = Array.from({ length: 30 }, (_, i) => raid({ id: `eh-${i}`, title: `Raid ${"x".repeat(80)} ${i}`, startTime: START + i, raidplanUrl: "https://example.invalid/p/a" }));
            const payload = view(result(many));
            expect(countComponents(payload.components)).toBeLessThanOrEqual(MAX_COMPONENTS);
            const text = cardText(payload);
            expect(text.length).toBeLessThan(CARD_TEXT_LIMIT);
            const shown = (text.match(/\*\*Raid x+ \d+\*\*/g) || []).length;
            expect(shown).toBeGreaterThan(0);
            expect(text).toContain(`und ${30 - shown} weitere`);
        });
    });

    describe("execute", () => {
        it("acknowledges before it loads, then answers only to the caller", async () => {
            const order = [];
            loadMyRaids.mockImplementation(async () => { order.push("load"); return result([raid()]); });
            const interaction = mockInteraction({ userId: USER, commandName: "meineraids" });
            interaction.deferReply.mockImplementation(async () => { order.push("defer"); });
            await command.execute(interaction);
            expect(order).toEqual(["defer", "load"]);
            expect(interaction.deferReply).toHaveBeenCalledWith({ flags: MessageFlags.Ephemeral });
            expect(loadMyRaids).toHaveBeenCalledWith(USER, { config: { guildId: "g1" } });
            expect(cardText(interaction.editReply.mock.calls[0][0])).toContain("**Karazhan**");
        });

        it("'Antwort ändern' opens the signup dialog right away", async () => {
            const event = { id: "eh-kara", title: "Karazhan" };
            getEvent.mockReturnValue(event);
            const interaction = mockInteraction({ userId: USER, customId: "meineraids:answer:eh-kara" });
            await command.execute(interaction);
            expect(interaction.deferReply).not.toHaveBeenCalled();
            expect(buildSignupDialog).toHaveBeenCalledWith(event, USER, expect.any(Object));
            expect(interaction.reply).toHaveBeenCalledTimes(1);
            expect(interaction.reply.mock.calls[0][0].flags & MessageFlags.Ephemeral).toBeTruthy();
        });

        it("'Antwort ändern' on a deleted, archived or closed raid answers why", async () => {
            getEvent.mockReturnValue(null);
            let interaction = mockInteraction({ userId: USER, customId: "meineraids:answer:eh-gone" });
            await command.execute(interaction);
            expect(cardText(interaction.reply.mock.calls[0][0])).toContain("Dieses Event gibt es nicht mehr.");

            getEvent.mockReturnValue({ id: "eh-old" });
            archivedNotice.mockReturnValueOnce("Archiviert.");
            interaction = mockInteraction({ userId: USER, customId: "meineraids:answer:eh-old" });
            await command.execute(interaction);
            expect(cardText(interaction.reply.mock.calls[0][0])).toContain("Archiviert.");

            checkRaiderRole.mockResolvedValueOnce({ error: "Nur mit Raider-Rolle." });
            interaction = mockInteraction({ userId: USER, customId: "meineraids:answer:eh-old" });
            await command.execute(interaction);
            expect(cardText(interaction.reply.mock.calls[0][0])).toContain("Nur mit Raider-Rolle.");
            expect(buildSignupDialog).not.toHaveBeenCalled();
        });
    });
});
