// /meineraids: the member's coming raids of every server as one card (D3). The list itself is
// services/signups/myRaids.js (own suite); here the card for every state, the limits and the slash command. Its buttons
// are the event post's own (event-signup, event-btn): their handlers have their own suites.
const { MessageFlags } = require("discord.js");

jest.mock("../../../src/services/signups/myRaids", () => ({ ...jest.requireActual("../../../src/services/signups/myRaids"), loadMyRaids: jest.fn() }));
jest.mock("../../../src/stores/settings/settingsStore", () => ({ ...jest.requireActual("../../../src/stores/settings/settingsStore"), getConfig: () => ({ guildId: "g1" }) }));

const { loadMyRaids } = require("../../../src/services/signups/myRaids");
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
            expect(cardButtons(payload).map((b) => b.label)).toEqual(["Alle", "Angemeldet", "Im Setup", "Im Web öffnen"]);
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
            // the event post's own "Anmelden / ändern" button: its handler opens the signup dialog as a new ephemeral reply
            expect(btn.custom_id).toBe("event-signup:eh-kara");
            expect(btn.custom_id.split(":")[0]).toBe(require("../../../src/commands/signup/eventSignup").name);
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

        it("past 4000 characters with few components leaves whole raids out instead of cutting one off", () => {
            const long = Array.from({ length: 6 }, (_, i) => raid({ id: `eh-${i}`, title: `Raid ${"y".repeat(900)} ${i}`, startTime: START + i }));
            const payload = view(result(long));
            expect(countComponents(payload.components)).toBeLessThanOrEqual(MAX_COMPONENTS);
            const text = cardText(payload);
            expect(text.length).toBeLessThanOrEqual(CARD_TEXT_LIMIT);
            // card() would have cut the last raid to fit ("…"); the loop must not take that for a fit
            expect(text).not.toContain("…");
            const shown = (text.match(/\*\*Raid y+ \d+\*\*/g) || []).length;
            expect(shown).toBeGreaterThan(0);
            expect(shown).toBeLessThan(6);
            expect(text).toContain(`und ${6 - shown} weitere`);
            expect(text).toContain("-# TBC Anniversary · Server Pulse");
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
            expect(loadMyRaids).toHaveBeenCalledWith(USER, { config: { guildId: "g1" }, filter: "all" });
            expect(cardText(interaction.editReply.mock.calls[0][0])).toContain("**Karazhan**");
        });

        it.each([
            ["angemeldet", "signedUp", "## Deine Raids · nur angemeldet"],
            ["setup", "inSetup", "## Deine Raids · nur im Setup"],
            ["alle", "all", "## Deine Raids\n"],
            ["quatsch", "all", "## Deine Raids\n"],
        ])("the option filter=%s loads with %s and names it in the header", async (choice, filter, head) => {
            loadMyRaids.mockResolvedValue(result([raid()]));
            const interaction = mockInteraction({ userId: USER, commandName: "meineraids", options: { filter: choice } });
            await command.execute(interaction);
            expect(loadMyRaids).toHaveBeenCalledWith(USER, { config: { guildId: "g1" }, filter });
            expect(cardText(interaction.editReply.mock.calls[0][0])).toContain(head);
        });
    });

    describe("filter", () => {
        it("offers alle / angemeldet / setup, optional, named in German and English", () => {
            const option = command.data.toJSON().options.find((o) => o.name === "filter");
            expect(option.required).toBe(false);
            expect(option.description_localizations.de).toBeTruthy();
            expect(option.description.length).toBeLessThanOrEqual(100);
            expect(option.description_localizations.de.length).toBeLessThanOrEqual(100);
            expect(option.choices.map((c) => c.value)).toEqual(["alle", "angemeldet", "setup"]);
            expect(option.choices.map((c) => c.name_localizations.de)).toEqual(["Alle", "Angemeldet", "Im Setup"]);
        });

        it("an empty filtered list says what it filtered for, in German and English", () => {
            expect(cardText(command.view(result([]), { lang: "de", filter: "inSetup" }))).toContain("Keine kommenden Raids, in denen du im Setup stehst.");
            expect(cardText(command.view(result([]), { lang: "de", filter: "signedUp" }))).toContain("Keine kommenden Raids, für die du angemeldet bist.");
            const en = cardText(command.view(result([]), { lang: "en", filter: "inSetup" }));
            expect(en).toContain("## Your raids · only in the setup");
            expect(en).toContain("No coming raids in which you stand in the setup.");
        });

        it("only cancelled raids left: a neutral header instead of 'not signed up', in German and English", () => {
            const left = result([], [raid({ id: "eh-bt", title: "Black Temple", kind: "cancelled" })]);
            const de = cardText(command.view(left, { lang: "de", filter: "signedUp" }));
            expect(de).toContain("Keine stattfindenden Raids – siehe unten.");
            expect(de).not.toContain("Du bist für keinen kommenden Raid angemeldet.");
            expect(de).toContain("Außerdem: **Black Temple** abgesagt");
            expect(cardText(command.view(left, { lang: "en", filter: "inSetup" }))).toContain("No raids taking place - see below.");
            // with an open raid still listed the old sentence stays true
            const open = result([raid({ id: "eh-open", kind: "open", status: "", characters: [] })], [raid({ id: "eh-bt", kind: "cancelled" })]);
            expect(cardText(view(open))).toContain("Du bist für keinen kommenden Raid angemeldet.");
        });

        it.each([["all", 0], ["signedUp", 1], ["inSetup", 2]])("the buttons switch the filter, %s is highlighted", (filter, active) => {
            const row = cardButtons(command.view(result([]), { lang: "en", filter })).slice(0, 3);
            expect(row.map((b) => b.label)).toEqual(["All", "Signed up", "In the setup"]);
            expect(row.map((b) => b.custom_id)).toEqual(["meineraids:f:all", "meineraids:f:signedUp", "meineraids:f:inSetup"]);
            // blue = in use, grey = the others
            expect(row.map((b) => b.style)).toEqual([0, 1, 2].map((n) => (n === active ? 1 : 2)));
        });

        it.each([
            ["meineraids:f:signedUp", "signedUp", "## Deine Raids · nur angemeldet"],
            ["meineraids:f:inSetup", "inSetup", "## Deine Raids · nur im Setup"],
            ["meineraids:f:all", "all", "## Deine Raids\n"],
            ["meineraids:f:quatsch", "all", "## Deine Raids\n"],
        ])("the button %s redraws the same message", async (customId, filter, head) => {
            const order = [];
            loadMyRaids.mockImplementation(async () => { order.push("load"); return result([raid()]); });
            const interaction = mockInteraction({ userId: USER, customId });
            interaction.deferUpdate.mockImplementation(async () => { order.push("defer"); });
            await command.execute(interaction);
            expect(order).toEqual(["defer", "load"]);
            expect(interaction.deferReply).not.toHaveBeenCalled();
            expect(loadMyRaids).toHaveBeenCalledWith(USER, { config: { guildId: "g1" }, filter });
            expect(cardText(interaction.editReply.mock.calls[0][0])).toContain(head);
        });

        it("the web button opens the raids tab of the profile", () => {
            const btn = cardButtons(view(result([raid()]))).find((b) => b.label === "Im Web öffnen");
            expect(btn.url).toMatch(/\/profile\?view=raids$/);
        });
    });
});
