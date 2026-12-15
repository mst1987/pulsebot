// /availability und das Panel der Ab-/Anwesenheiten im Discord: Knöpfe → Modal →
// Raid-Auswahl → Speichern (mit DM), „Meine Einträge“ mit Löschen, abgelaufene
// Auswahl, Fehler auf Englisch.
const { MessageFlags } = require("discord.js");
const { DateTime } = require("luxon");
const { TIMEZONE } = require("../../../src/config/timezone");
const { answerOf } = require("../../helpers/signupMocks");
const { cardText } = require("../../helpers/cardText");
const { cardButtons, isCardPayload } = require("../../helpers/card");

jest.mock("../../../src/stores/events/eventStore", () => require("../../helpers/signupMocks").eventStore());
jest.mock("../../../src/stores/events/signupStore", () => require("../../helpers/signupMocks").signupStore());
jest.mock("../../../src/stores/settings/settingsStore", () => require("../../helpers/signupMocks").settingsStore());
jest.mock("../../../src/services/discord/discord", () => ({
    ...require("../../helpers/signupMocks").discord(),
    sendDirectMessage: jest.fn(async () => ({ ok: true, messageId: "dm" })),
    // the DM fallback of /availability asks which servers the raider is on
    guildMembership: jest.fn(async () => true),
    // server names for "My entries" (from the bot's cache, no request)
    getGuild: jest.fn((id) => (id === "g1" ? { name: "Pulse", iconURL: () => "" } : null)),
    // the guild bank's orga post
    postPayload: jest.fn(async () => ({ guildId: "g1", channelId: "900000", messageId: "m-bank", url: "" })),
}));
jest.mock("../../../src/config/variables", () => ({ publicBaseUrl: "https://eh.example", embedAccentColor: 1, logcheckAdminIds: [], adminRoleIds: [] }));

const mocks = require("../../helpers/signupMocks");
const discord = require("../../../src/services/discord/discord");
const profiles = require("../../../src/stores/roster/raiderProfileStore");
const store = require("../../../src/stores/events/availabilityStore");
const sessionStore = require("../../../src/stores/events/availabilitySessionStore");
const bankStore = require("../../../src/stores/loot/guildBankStore");
const availability = require("../../../src/services/signups/availability");
const organizer = require("../../../src/services/signups/organizer");
const command = require("../../../src/commands/signup/availability");
const { examplesOf } = require("../../../src/config/gameVersions");
const { mainVersionFor } = require("../../../src/services/versions/mainVersion");
const { mockInteraction } = require("../../helpers/mockInteraction");
const { tempStoreFile } = require("../../helpers/tempStore");
const linkCheck = require("../../../src/services/discord/linkCheck");

const ANNA = "200000000000000001";
const DAY = 86400;
const sec = () => Math.floor(Date.now() / 1000);
const dayPlus = (n) => availability.dayOf(sec() + n * DAY);

beforeAll(() => {
    profiles.useFile(tempStoreFile("eh-cmd-availability-profiles.json"));
    store.useFile(tempStoreFile("eh-cmd-availability.json"));
    sessionStore.useFile(tempStoreFile("eh-cmd-availability-sessions.json"));
    bankStore.useFile(tempStoreFile("eh-cmd-guild-bank.json"));
});
afterAll(() => {
    profiles.reset();
    profiles.useFile(null);
    store.useFile(null);
    bankStore.useFile(null);
});
beforeEach(() => {
    profiles.reset();
    mocks.reset();
    mocks.access.config = { guildId: "g1", botLanguage: "en", serverSettings: { g1: { botLanguage: "en" } } };
    for (const e of store.listEntries()) store.removeEntry(e.id);
    discord.sendDirectMessage.mockClear();
    for (const [id, days, cat] of [["eh-a", 2, "cat1"], ["eh-b", 3, "cat1"], ["eh-c", 3, "cat2"]]) {
        mocks.events.set(id, mocks.ownEvent({ id, title: `Raid ${id}`, categoryId: cat, startTime: sec() + days * DAY, signupDeadline: sec() + days * DAY - 3600 }));
    }
});

const withCharacters = () => {
    profiles.addCharacter(ANNA, { name: "Zibbo", className: "Priest", specs: [{ key: "Priest-Holy", gear: "ready" }] });
    profiles.addCharacter(ANNA, { name: "Zibbowar", className: "Warrior", specs: [{ key: "Warrior-Protection", gear: "usable" }] });
};
// a server of the server list (beforeEach: g1) - /availability without a category needs one
const HERE = { guild: { id: "g1" } };
const click = (customId, extra = {}) => mockInteraction({ customId, userId: ANNA, ...extra });
const submit = (customId, fields, extra = {}) => mockInteraction({ customId, userId: ANNA, modal: true, options: fields, ...extra });
const select = (customId, values) => mockInteraction({ customId, userId: ANNA, values });
const replyPayload = (i) => i.reply.mock.calls[0][0];
// the period modal is acknowledged first (the raids of other categories ask Discord) and answered by edit
const modalPayload = (i) => {
    expect(i.deferReply).toHaveBeenCalledWith({ flags: MessageFlags.Ephemeral });
    expect(i.reply).not.toHaveBeenCalled();
    return i.editReply.mock.calls[0][0];
};
// the picker is a card, the list still rows of an embed: cardButtons reads both
const componentIds = (payload) => cardButtons(payload).map((c) => c.custom_id).filter(Boolean);
const tokenOf = (payload) => componentIds(payload).find((id) => /^availability:[a-f0-9]{8}:save$/.test(id)).split(":")[1];
const raidSelect = (payload) => cardButtons(payload).find((c) => /:r$/.test(c.custom_id || ""));
const controlOf = (payload, action) => cardButtons(payload).find((c) => new RegExp(`^availability:[a-f0-9]{8}:${action}$`).test(c.custom_id || ""));

describe("/availability", () => {
    it("ist ein Befehl für alle mit gleichnamigen Knöpfen", () => {
        expect(command).toMatchObject({ name: "availability", group: "signup", defaultAccess: "everyone" });
        expect(command.data.name).toBe("availability");
    });

    it("zeigt die eigenen Einträge und die drei Knöpfe, nur für den Raider", async () => {
        const i = mockInteraction({ userId: ANNA, commandName: "availability", ...HERE });
        await command.execute(i);
        const payload = replyPayload(i);
        expect(payload.flags & MessageFlags.Ephemeral).toBe(MessageFlags.Ephemeral);
        expect(answerOf(payload).description).toContain("No absence or attendance entered.");
        expect(componentIds(payload)).toEqual(["availability:a:", "availability:p:", "availability:l:"]);
    });

    it("lehnt im DM und auf einem Server außerhalb der Serverliste ab - kein Eintrag für alle Server", async () => {
        const NOT_HERE = "Please run this on the Discord server the absence or attendance is for – or enter it on the web under Signups.";
        const dm = mockInteraction({ userId: ANNA, commandName: "availability" });
        dm.guild = null;
        // mockInteraction's guild-1 is not on the server list (g1)
        const foreign = mockInteraction({ userId: ANNA, commandName: "availability" });
        // the buttons and modals of an older list without a category, too
        const oldSteps = [click("availability:a:"), click("availability:p:"), submit("availability:ma:", { from: dayPlus(0), to: dayPlus(5) }), submit("availability:mp:", { from: dayPlus(0), to: dayPlus(5) })];
        for (const i of [dm, foreign, ...oldSteps]) {
            await command.execute(i);
            const payload = replyPayload(i);
            expect(payload.flags & MessageFlags.Ephemeral).toBe(MessageFlags.Ephemeral);
            expect(answerOf(payload).text).toContain(NOT_HERE);
            expect(i.showModal).not.toHaveBeenCalled();
        }
        expect(store.listEntries()).toEqual([]);
        expect(discord.guildMembership).not.toHaveBeenCalled();
    });

    it("lehnt auf Deutsch ab", async () => {
        mocks.access.config = { guildId: "g1", botLanguage: "de", serverSettings: { g1: { botLanguage: "de" } } };
        const dm = mockInteraction({ userId: ANNA, commandName: "availability" });
        dm.guild = null;
        await command.execute(dm);
        expect(answerOf(replyPayload(dm)).text).toContain("Bitte auf dem Discord-Server ausführen, für den die Ab-/Anwesenheit gelten soll – oder im Web unter Anmeldungen eintragen.");
    });
});

describe("Abwesenheit", () => {
    it("Knopf → Modal der Kategorie → Auswahl der Raids → Speichern meldet ab und schickt die DM", async () => {
        const btn = click("availability:a:cat1");
        await command.execute(btn);
        expect(btn.showModal.mock.calls[0][0].data.custom_id).toBe("availability:ma:cat1");

        const modal = submit("availability:ma:cat1", { from: dayPlus(0), to: dayPlus(5), reason: "Urlaub" });
        await command.execute(modal);
        const picker = modalPayload(modal);
        expect(answerOf(picker).description).toContain("Reason: Urlaub");
        expect(answerOf(picker).description).toContain("Pick the raids to sign off from (2 of 2).");
        // only the panel's category, every raid picked at first
        expect(raidSelect(picker).options.map((o) => [o.value, o.default])).toEqual([["eh-a", true], ["eh-b", true]]);

        const token = tokenOf(picker);
        const pick = select(`availability:${token}:r`, ["eh-b"]);
        await command.execute(pick);
        expect(answerOf(pick.update.mock.calls[0][0]).description).toContain("(1 of 2)");

        const save = click(`availability:${token}:save`);
        await command.execute(save);
        expect(save.deferUpdate).toHaveBeenCalled();
        const done = answerOf(save.editReply.mock.calls[0][0]);
        expect(done.title).toBe("Absence saved");
        expect(done.description).toContain("**Signed off from:**");
        expect(mocks.signups.get(`eh-b/${ANNA}`)).toMatchObject({ status: "absence", comment: "Urlaub" });
        expect(mocks.signups.get(`eh-a/${ANNA}`)).toBeUndefined();
        expect(mocks.signups.get(`eh-c/${ANNA}`)).toBeUndefined();
        expect(store.listEntries({ userId: ANNA })[0]).toMatchObject({ scope: [{ guildId: "g1", categoryIds: ["cat1"] }], skip: ["eh-a"], via: "panel" });
        expect(discord.sendDirectMessage).toHaveBeenCalledTimes(1);

        // the session is over
        const again = click(`availability:${token}:save`);
        await command.execute(again);
        expect(answerOf(again.update.mock.calls[0][0]).description).toMatch(/expired/);
    });

    it("Raidtage und Raidleiter schränken die Raids ein, gespeichert gilt der Filter auch für spätere", async () => {
        const LEAD = "200000000000000011";
        mocks.events.set("eh-a", { ...mocks.events.get("eh-a"), leaderId: LEAD });
        mocks.events.set("eh-b", { ...mocks.events.get("eh-b"), leaderId: "200000000000000012" });
        const modal = submit("availability:ma:cat1", { from: dayPlus(0), to: dayPlus(5) });
        await command.execute(modal);
        const picker = modalPayload(modal);
        const token = tokenOf(picker);
        expect(componentIds(picker)).toEqual(["d", "w", "r", "save", "x"].map((a) => `availability:${token}:${a}`));

        // deselected raids are offered anew with another filter
        await command.execute(select(`availability:${token}:r`, []));
        const who = select(`availability:${token}:w`, [`l:${LEAD}`]);
        await command.execute(who);
        const led = who.update.mock.calls[0][0];
        expect(raidSelect(led).options.map((o) => [o.value, o.default])).toEqual([["eh-a", true]]);
        expect(answerOf(led).description).toContain(`when they fit: **${LEAD}**`);

        // a day nobody raids on: nothing fits, the leader stays chosen
        const { weekday } = DateTime.fromSeconds(mocks.events.get("eh-a").startTime, { zone: TIMEZONE });
        const noDay = select(`availability:${token}:d`, [String((weekday % 7) + 1)]);
        await command.execute(noDay);
        expect(raidSelect(noDay.update.mock.calls[0][0])).toBeUndefined();
        expect(answerOf(noDay.update.mock.calls[0][0]).description).toContain("No raid in this period fits yet.");
        await command.execute(select(`availability:${token}:d`, [String(weekday)]));

        await command.execute(click(`availability:${token}:save`));
        expect(store.listEntries({ userId: ANNA })[0]).toMatchObject({ filter: { weekdays: [weekday], leaderIds: [LEAD], seriesIds: [] }, skip: [] });
        expect(mocks.signups.get(`eh-a/${ANNA}`)).toMatchObject({ status: "absence" });
        expect(mocks.signups.get(`eh-b/${ANNA}`)).toBeUndefined();

        const list = click("availability:l:cat1");
        await command.execute(list);
        expect(answerOf(replyPayload(list)).description).toContain(LEAD);
    });

    it("lehnt ein unlesbares Datum auf Englisch ab", async () => {
        const modal = submit("availability:ma:", { from: "irgendwann", to: "" }, HERE);
        await command.execute(modal);
        // what was typed, how to write it, and one click back into the modal
        expect(answerOf(modalPayload(modal)).description).toBe("⚠️ I could not read **irgendwann** as a date. Write it like **24.10.**, **24.10.2026**, **24 Oct** or a whole period like **24.10.-31.10.**");
        expect(answerOf(modalPayload(modal)).components.map((c) => c.custom_id || (c.data && c.data.custom_id))).toEqual(["availability:a:"]);
        expect(store.listEntries()).toEqual([]);
    });

    it("„Cancel“ speichert nichts", async () => {
        const modal = submit("availability:ma:", { from: dayPlus(1), to: "" }, HERE);
        await command.execute(modal);
        const cancel = click(`availability:${tokenOf(modalPayload(modal))}:x`);
        await command.execute(cancel);
        expect(answerOf(cancel.update.mock.calls[0][0]).description).toContain("nothing was saved");
        expect(store.listEntries()).toEqual([]);
    });
});

describe("Geltungsbereich je Server", () => {
    const TWO = { guildId: "g1", botLanguage: "en", serverSettings: { g1: { botLanguage: "en" }, g2: { botLanguage: "en" } }, discordServers: { servers: [{ guildId: "g1", label: "Pulse" }, { guildId: "g2", label: "PuGs" }] } };
    const saveFrom = async (modal) => {
        await command.execute(modal);
        const save = click(`availability:${tokenOf(modalPayload(modal))}:save`);
        await command.execute(save);
        return store.listEntries({ userId: ANNA })[0];
    };

    it("/availability ohne Kategorie gilt auf dem Server, auf dem der Befehl lief", async () => {
        mocks.access.config = TWO;
        const modal = submit("availability:ma:", { from: dayPlus(0), to: dayPlus(5) }, { guild: { id: "g2" } });
        const entry = await saveFrom(modal);
        expect(entry.scope).toEqual([{ guildId: "g2", categoryIds: [] }]);
        expect(discord.guildMembership).not.toHaveBeenCalled();
    });

    it("eine Auswahl von vor dem Deploy ohne scope nimmt die Kategorie bzw. den Server der Interaktion", async () => {
        const dialog = require("../../../src/utils/signup/availabilityDialog");
        const stripScope = async (modal) => {
            await command.execute(modal);
            const token = tokenOf(modalPayload(modal));
            const old = dialog.getSession(token, ANNA);
            delete old.scope;
            dialog.saveSession(token, old);
            return token;
        };
        mocks.access.config = TWO;
        const fromCommand = await stripScope(submit("availability:ma:", { from: dayPlus(0), to: dayPlus(5) }, { guild: { id: "g2" } }));
        await command.execute(click(`availability:${fromCommand}:save`, { guild: { id: "g2" } }));
        expect(store.listEntries({ userId: ANNA })[0].scope).toEqual([{ guildId: "g2", categoryIds: [] }]);

        store.removeEntry(store.listEntries({ userId: ANNA })[0].id);
        mocks.access.config = { guildId: "g1", botLanguage: "en" };
        const fromPanel = await stripScope(submit("availability:ma:cat1", { from: dayPlus(0), to: dayPlus(5) }));
        await command.execute(click(`availability:${fromPanel}:save`));
        expect(store.listEntries({ userId: ANNA })[0].scope).toEqual([{ guildId: "g1", categoryIds: ["cat1"] }]);
    });

    it("eine Kategorie, deren Server sich nicht auflösen lässt, wird in der Altform gespeichert", async () => {
        // no server list, no category cache: the category alone decides the server (scopeOf)
        mocks.access.config = { botLanguage: "en" };
        const entry = await saveFrom(submit("availability:ma:cat1", { from: dayPlus(0), to: dayPlus(5) }));
        expect(entry.scope).toEqual([{ guildId: "", categoryIds: ["cat1"] }]);
    });
});

describe("Anwesenheit", () => {
    it("ohne Charakter verweist der Knopf aufs Profil", async () => {
        const btn = click("availability:p:", HERE);
        await command.execute(btn);
        expect(btn.showModal).not.toHaveBeenCalled();
        expect(answerOf(replyPayload(btn)).description).toMatch(/no character/);
    });

    it("schlägt den ersten Charakter vor, lässt ihn wechseln und meldet als Dabei an", async () => {
        withCharacters();
        const btn = click("availability:p:", HERE);
        await command.execute(btn);
        expect(btn.showModal.mock.calls[0][0].data.custom_id).toBe("availability:mp:");

        const modal = submit("availability:mp:", { from: dayPlus(0), to: dayPlus(5) }, HERE);
        await command.execute(modal);
        const picker = modalPayload(modal);
        expect(answerOf(picker).description).toContain("Character: **Zibbo** · Holy");
        expect(raidSelect(picker).options.map((o) => o.value)).toEqual(["eh-a", "eh-b", "eh-c"]);
        const token = tokenOf(picker);

        const swap = select(`availability:${token}:c`, ["zibbowar|Warrior-Protection"]);
        await command.execute(swap);
        expect(answerOf(swap.update.mock.calls[0][0]).description).toContain("Character: **Zibbowar** · Protection");

        const save = click(`availability:${token}:save`);
        await command.execute(save);
        expect(answerOf(save.editReply.mock.calls[0][0]).title).toBe("Attendance saved");
        expect(mocks.signups.get(`eh-a/${ANNA}`)).toMatchObject({ status: "signed", character: "Zibbowar", spec: "Warrior-Protection" });
    });
});

describe("Deutsch als Standard", () => {
    it("antwortet ohne eigene Wahl in der Server-Sprache Deutsch", async () => {
        mocks.access.config = {};
        const modal = submit("availability:ma:cat1", { from: "irgendwann", to: "" });
        await command.execute(modal);
        expect(answerOf(modalPayload(modal)).description).toBe("⚠️ **irgendwann** kann ich nicht als Datum lesen. Schreib es z. B. als **24.10.**, **24.10.2026**, **24. Okt** oder gleich als Zeitraum **24.10.-31.10.**");
        const btn = click("availability:a:cat1");
        await command.execute(btn);
        expect(btn.showModal.mock.calls[0][0].data.title).toBe("Abwesenheit eintragen");
    });
});

describe("Meine Einträge", () => {
    it("listet die Einträge und löscht einen über die Auswahl", async () => {
        const { entry } = await availability.createEntry(ANNA, { kind: "absence", from: dayPlus(10), to: dayPlus(12), comment: "Kur", scope: [{ guildId: "g1", categoryIds: [] }] }, { dm: false });
        const list = click("availability:l:cat1");
        await command.execute(list);
        const payload = replyPayload(list);
        expect(payload.flags & MessageFlags.Ephemeral).toBe(MessageFlags.Ephemeral);
        expect(answerOf(payload).description).toMatch(/Away.*Kur/);

        const del = select("availability:del:cat1", [entry.id]);
        await command.execute(del);
        expect(answerOf(del.update.mock.calls[0][0]).description).toContain("Entry deleted.");
        expect(store.listEntries()).toEqual([]);
    });

    it("nennt Server und Kategorien des Eintrags und alle Charaktere einer Anwesenheit", async () => {
        withCharacters();
        mocks.access.config = { ...mocks.access.config, discordServers: { servers: [{ guildId: "g1", label: "Pulse" }] } };
        await availability.createEntry(ANNA, {
            kind: "presence", from: dayPlus(10), to: dayPlus(12), scope: [{ guildId: "g1", categoryIds: [] }],
            characters: [{ character: "zibbo", spec: "Priest-Holy" }, { character: "zibbowar", spec: "Warrior-Protection" }],
        }, { dm: false });
        const list = click("availability:l:");
        await command.execute(list);
        const text = answerOf(replyPayload(list)).description;
        expect(text).toContain("Pulse");
        expect(text).toMatch(/Zibbo · Holy.*Zibbowar · Protection/);
    });

    it("aus der eigenen (ephemeren) Liste heraus wird die Nachricht ersetzt", async () => {
        const list = click("availability:l:", { message: { flags: { has: (f) => f === MessageFlags.Ephemeral } } });
        await command.execute(list);
        expect(list.update).toHaveBeenCalled();
        expect(list.reply).not.toHaveBeenCalled();
    });
});

describe("Raider-Organizer: Mein Raid und Auswertung", () => {
    const embedOf = (payload) => payload.embeds[0].data || payload.embeds[0];
    const buttonsOf = (payload) => payload.components.flatMap((r) => r.toJSON().components);

    it("Mein Raid nennt den nächsten Raid der Kategorie und die eigene Anmeldung, nur für den Raider", async () => {
        mocks.signups.set(`eh-a/${ANNA}`, { userId: ANNA, status: "tentative", character: "Zibbo", spec: "Priest-Holy" });
        const i = click("availability:r:cat1");
        await command.execute(i);
        const payload = replyPayload(i);
        expect(payload.flags & MessageFlags.Ephemeral).toBe(MessageFlags.Ephemeral);
        expect(embedOf(payload).title).toBe("Raid eh-a");
        expect(embedOf(payload).description).toContain("You are tentatively signed up as **Zibbo** · Holy.");
        expect(i.showModal).not.toHaveBeenCalled();
    });

    it("Mein Raid sagt, wenn der Raider nicht angemeldet ist, und wählt den früheren Raid der Kategorie", async () => {
        const i = click("availability:r:cat1");
        await command.execute(i);
        expect(embedOf(replyPayload(i)).title).toBe("Raid eh-a");
        expect(embedOf(replyPayload(i)).description).toContain("You are not signed up yet.");
        const other = click("availability:r:cat2");
        await command.execute(other);
        expect(embedOf(replyPayload(other)).title).toBe("Raid eh-c");
    });

    it("Mein Raid ohne Raid in der Kategorie sagt es und trägt keine Knöpfe", async () => {
        const i = click("availability:r:cat9");
        await command.execute(i);
        const payload = replyPayload(i);
        expect(payload.flags & MessageFlags.Ephemeral).toBe(MessageFlags.Ephemeral);
        expect(embedOf(payload)).toMatchObject({ title: "Next raid", description: "No raid planned yet." });
        expect(payload.components).toEqual([]);
    });

    it("Mein Raid spricht Deutsch, wenn der Server Deutsch spricht", async () => {
        mocks.access.config = {};
        const i = click("availability:r:cat1");
        await command.execute(i);
        expect(embedOf(replyPayload(i)).description).toContain("Du bist noch nicht angemeldet.");
    });

    it("Auswertung zeigt die neueste Auswertung mit eigenem Charakter und die Knöpfe", async () => {
        const spy = jest.spyOn(organizer, "latestReportFor").mockReturnValue({ id: "abc123", title: "Kara Clear", generatedAt: 1900000000000, character: "Zibbo", idx: 4 });
        try {
            const i = click("availability:o:cat1");
            await command.execute(i);
            // acknowledged at once (the walk can outlast Discord's three seconds), answered after
            expect(i.deferReply).toHaveBeenCalledWith({ flags: MessageFlags.Ephemeral });
            expect(i.reply).not.toHaveBeenCalled();
            expect(i.deferReply.mock.invocationCallOrder[0]).toBeLessThan(spy.mock.invocationCallOrder[0]);
            const payload = i.editReply.mock.calls[0][0];
            expect(spy).toHaveBeenCalledWith(ANNA);
            expect(embedOf(payload).title).toBe("Your evaluation");
            expect(embedOf(payload).description).toBe("**Kara Clear** · <t:1900000000:D>\nYour character: **Zibbo**");
            expect(buttonsOf(payload).map((b) => [b.label, b.url])).toEqual([
                ["Open evaluation", "https://eh.example/r/abc123/p/4"],
                ["My profile", "https://eh.example/profile"],
            ]);
        } finally {
            spy.mockRestore();
        }
    });

    it("Auswertung ohne Treffer verweist aufs Profil", async () => {
        const spy = jest.spyOn(organizer, "latestReportFor").mockReturnValue(null);
        try {
            const i = click("availability:o:cat1");
            await command.execute(i);
            const payload = i.editReply.mock.calls[0][0];
            expect(embedOf(payload).description).toContain("No evaluation with one of your characters yet.");
            expect(buttonsOf(payload).map((b) => b.label)).toEqual(["My profile"]);
        } finally {
            spy.mockRestore();
        }
    });
});

describe("Gildenbank", () => {
    // #924: the guild bank channel of the server clicked on (mockInteraction's guild-1)
    const BANK = { guildId: "guild-1", botLanguage: "en", serverSettings: { "guild-1": { botLanguage: "en", guildBankChannelId: "900000" } } };
    beforeEach(() => {
        for (const r of bankStore.listRequests()) bankStore.removeRequest(r.id);
        discord.postPayload.mockClear();
    });

    it("Knopf ohne eingerichteten Kanal sagt es, statt das Modal zu öffnen", async () => {
        const i = click("availability:b:cat1");
        await command.execute(i);
        expect(i.showModal).not.toHaveBeenCalled();
        expect(replyPayload(i).flags & MessageFlags.Ephemeral).toBe(MessageFlags.Ephemeral);
        expect(answerOf(replyPayload(i)).description).toBe("The guild bank is not set up right now.");
    });

    it("Knopf → Modal in der Sprache des Raiders → Absenden postet an die Orga und bestätigt", async () => {
        mocks.access.config = BANK;
        const btn = click("availability:b:cat1");
        await command.execute(btn);
        const modal = btn.showModal.mock.calls[0][0].toJSON();
        expect(modal.custom_id).toBe("availability:mb:cat1");
        expect(modal.title).toBe("Guild bank request");
        // the examples follow the category's game version
        const purposeHint = (m) => m.components.flatMap((row) => row.components).find((c) => c.custom_id === "purpose").placeholder;
        expect(purposeHint(modal)).toBe(`e.g. ${examplesOf(mainVersionFor({ categoryId: "cat1", config: BANK }), "en").raid} on Thursday`);
        mocks.access.config = { ...BANK, categoryVersion: { cat1: "classic" } };
        const classic = click("availability:b:cat1");
        await command.execute(classic);
        expect(purposeHint(classic.showModal.mock.calls[0][0].toJSON())).toBe("e.g. Molten Core on Thursday");
        mocks.access.config = BANK;

        const sent = submit("availability:mb:cat1", { item: "Super Mana Potion", amount: "12", purpose: "BT" });
        await command.execute(sent);
        expect(sent.deferReply).toHaveBeenCalledWith({ flags: MessageFlags.Ephemeral });
        const answer = answerOf(sent.editReply.mock.calls[0][0]);
        expect(answer.title).toBe("✅ Request sent – the orga will get back to you by DM.");
        expect(answer.description).toBe("**12× Super Mana Potion**\nFor: BT");
        expect(discord.postPayload.mock.calls[0][0]).toBe("900000");
        expect(cardText(discord.postPayload.mock.calls[0][1])).toContain("## 12× Super Mana Potion\n**tester** · <@200000000000000001>");
        expect(bankStore.listRequests()).toEqual([expect.objectContaining({ userId: ANNA, categoryId: "cat1", amount: 12, messageId: "m-bank" })]);
    });

    it("Fehler kommen auf Englisch zurück: Menge, Grenze von fünf offenen Anfragen", async () => {
        mocks.access.config = BANK;
        const bad = submit("availability:mb:cat1", { item: "Flask", amount: "viele" });
        await command.execute(bad);
        expect(answerOf(bad.editReply.mock.calls[0][0]).description).toBe("⚠️ The amount must be a whole number from 1 to 9999.");

        for (let n = 0; n < 5; n++) await command.execute(submit("availability:mb:cat1", { item: "Flask", amount: "1" }));
        const sixth = submit("availability:mb:cat1", { item: "Flask", amount: "1" });
        await command.execute(sixth);
        expect(answerOf(sixth.editReply.mock.calls[0][0]).description).toBe("⚠️ At most 5 open requests – wait until the orga has handled one.");
        expect(discord.postPayload).toHaveBeenCalledTimes(5);
    });

    it("auf Deutsch für einen deutschen Raider", async () => {
        mocks.access.config = { ...BANK, botLanguage: "de", serverSettings: { "guild-1": { ...BANK.serverSettings["guild-1"], botLanguage: "de" } } };
        const sent = submit("availability:mb:cat1", { item: "Flask", amount: "2" });
        await command.execute(sent);
        expect(answerOf(sent.editReply.mock.calls[0][0]).title).toBe("✅ Anfrage gesendet – die Orga meldet sich per DM.");
        mocks.access.config = { guildId: "g1", botLanguage: "de", serverSettings: { g1: { botLanguage: "de" } } };
        const stale = submit("availability:mb:cat1", { item: "Flask", amount: "2" });
        await command.execute(stale);
        expect(answerOf(stale.editReply.mock.calls[0][0]).description).toBe("⚠️ Die Gildenbank ist gerade nicht eingerichtet.");
    });
});

describe("switched-off sections (#969)", () => {
    afterEach(() => store.setFeatures("cat1", Object.fromEntries(store.FEATURE_KEYS.map((k) => [k, true]))));
    const OFF = "This feature is switched off in this raid hub.";

    it("answers every button of a switched-off section ephemerally and opens nothing", async () => {
        store.setFeatures("cat1", { attendance: false, nextRaid: false, evaluation: false, guildBank: false });
        for (const id of ["availability:a:cat1", "availability:p:cat1", "availability:l:cat1", "availability:r:cat1", "availability:o:cat1", "availability:b:cat1"]) {
            const i = click(id);
            await command.execute(i);
            expect(i.showModal).not.toHaveBeenCalled();
            const payload = replyPayload(i);
            expect(payload.flags & MessageFlags.Ephemeral).toBe(MessageFlags.Ephemeral);
            expect(answerOf(payload).text).toContain(OFF);
        }
    });

    it("leaves the other sections working", async () => {
        store.setFeatures("cat1", { evaluation: false });
        const i = click("availability:a:cat1");
        await command.execute(i);
        expect(i.showModal).toHaveBeenCalled();
        const other = click("availability:a:cat2");
        await command.execute(other);
        expect(other.showModal).toHaveBeenCalled();
    });

    it("refuses the follow-up steps of an open modal or pick card once their section is off", async () => {
        withCharacters();
        store.setFeatures("cat1", { attendance: false, guildBank: false });
        const steps = [
            submit("availability:ma:cat1", { from: dayPlus(0), to: dayPlus(5), reason: "Urlaub" }),
            submit("availability:mp:cat1", { from: dayPlus(0), to: dayPlus(5) }),
            select("availability:bp:cat1:0", ["22829"]),
            submit("availability:mb:cat1", { item: "Flask", amount: "2" }),
            submit("availability:mbi:cat1:22829", { amount: "2" }),
        ];
        for (const i of steps) {
            await command.execute(i);
            expect(i.showModal).not.toHaveBeenCalled();
            expect(i.deferReply).not.toHaveBeenCalled();
            const payload = replyPayload(i);
            expect(payload.flags & MessageFlags.Ephemeral).toBe(MessageFlags.Ephemeral);
            expect(answerOf(payload).text).toContain(OFF);
        }
        expect(store.listEntries({ userId: ANNA })).toEqual([]);
        expect(discord.postPayload).not.toHaveBeenCalled();
    });

    it("stops an open raid picker once attendance is off, but lets it be cancelled", async () => {
        withCharacters();
        for (const step of [(token) => select(`availability:${token}:r`, ["eh-b"]), (token) => click(`availability:${token}:save`)]) {
            store.setFeatures("cat1", { attendance: true });
            const modal = submit("availability:ma:cat1", { from: dayPlus(0), to: dayPlus(5), reason: "Urlaub" });
            await command.execute(modal);
            const token = tokenOf(modalPayload(modal));
            store.setFeatures("cat1", { attendance: false });
            const i = step(token);
            await command.execute(i);
            expect(answerOf(i.update.mock.calls[0][0]).text).toContain(OFF);
            expect(i.deferUpdate).not.toHaveBeenCalled();
            // the session is over: a second click finds nothing to save
            const again = click(`availability:${token}:save`);
            await command.execute(again);
            expect(answerOf(again.update.mock.calls[0][0]).text).toContain("expired");
        }
        expect(store.listEntries({ userId: ANNA })).toEqual([]);
        expect(mocks.signups.get(`eh-a/${ANNA}`)).toBeUndefined();

        const second = submit("availability:ma:", { from: dayPlus(0), to: dayPlus(5) }, HERE);
        await command.execute(second);
        const cancel = click(`availability:${tokenOf(modalPayload(second))}:x`);
        await command.execute(cancel);
        expect(answerOf(cancel.update.mock.calls[0][0]).text).toContain("Cancelled");
    });

    it("keeps \"My entries\" working inside an ephemeral answer", async () => {
        store.setFeatures("cat1", { attendance: false });
        const i = click("availability:l:cat1", { message: { flags: { has: (f) => f === MessageFlags.Ephemeral } } });
        await command.execute(i);
        const calls = [...i.reply.mock.calls, ...i.update.mock.calls].map((c) => answerOf(c[0]).text).join("\n");
        expect(calls).not.toContain(OFF);
    });
});

describe("Gemeinsame Raid-Zentrale (availability:<x>:h<12 hex>)", () => {
    const hubStore = require("../../../src/stores/events/raidHubStore");
    const RAID_A = "300000000000000001";
    const RAID_B = "300000000000000002";
    const NOT_HERE = "This raid hub is not available on this server.";
    const embedTitles = (payload) => payload.embeds.map((e) => (e.data || e).title);
    let hub;
    beforeAll(() => hubStore.useFile(tempStoreFile("eh-cmd-availability-hubs.json")));
    afterAll(() => hubStore.useFile(null));
    beforeEach(() => {
        for (const h of hubStore.listHubs()) hubStore.deleteHub(h.id);
        mocks.access.config = { guildId: "g1", botLanguage: "en", categoryIds: [RAID_A, RAID_B], serverSettings: { g1: { botLanguage: "en" } } };
        for (const [id, days, cat] of [["eh-h1", 2, RAID_A], ["eh-h2", 4, RAID_B]]) {
            mocks.events.set(id, mocks.ownEvent({ id, title: `Raid ${id}`, categoryId: cat, startTime: sec() + days * DAY, signupDeadline: sec() + days * DAY - 3600 }));
        }
        hub = hubStore.createHub({ guildId: "g1", name: "PuGs", categoryIds: [RAID_A, RAID_B] }).hub;
    });

    it("trägt eine Abwesenheit für alle Kategorien der Zentrale ein: ein Scope mit beiden, keine Kategorie", async () => {
        const btn = click(`availability:a:${hub.id}`, HERE);
        await command.execute(btn);
        expect(btn.showModal.mock.calls[0][0].data.custom_id).toBe(`availability:ma:${hub.id}`);
        const modal = submit(`availability:ma:${hub.id}`, { from: dayPlus(0), to: dayPlus(5), reason: "Urlaub" }, HERE);
        await command.execute(modal);
        const picker = modalPayload(modal);
        const offered = raidSelect(picker).options.map((o) => o.value);
        expect(offered).toEqual(["eh-h1", "eh-h2"]);
        const save = click(`availability:${tokenOf(picker)}:save`, HERE);
        await command.execute(save);
        const [entry] = store.listEntries({ userId: ANNA });
        expect(entry).toMatchObject({ kind: "absence", scope: [{ guildId: "g1", categoryIds: [RAID_A, RAID_B] }] });
        expect(mocks.signups.get(`eh-h1/${ANNA}`)).toMatchObject({ status: "absence" });
        expect(mocks.signups.get(`eh-h2/${ANNA}`)).toMatchObject({ status: "absence" });
        expect(mocks.signups.get(`eh-a/${ANNA}`)).toBeUndefined();
    });

    it("lehnt eine gelöschte Zentrale, eine eines anderen Servers und eine ohne Raid-Kategorie ab", async () => {
        const gone = click("availability:a:h0123456789ab", HERE);
        const foreign = click(`availability:a:${hub.id}`); // mockInteraction's guild-1
        for (const i of [gone, foreign]) {
            await command.execute(i);
            expect(i.showModal).not.toHaveBeenCalled();
            expect(replyPayload(i).flags & MessageFlags.Ephemeral).toBe(MessageFlags.Ephemeral);
            expect(answerOf(replyPayload(i)).text).toContain(NOT_HERE);
        }
        mocks.access.config = { ...mocks.access.config, categoryIds: ["300000000000000009"] };
        const empty = submit(`availability:ma:${hub.id}`, { from: dayPlus(0), to: dayPlus(5) }, HERE);
        await command.execute(empty);
        expect(empty.deferReply).not.toHaveBeenCalled();
        expect(answerOf(replyPayload(empty)).text).toContain(NOT_HERE);
        expect(store.listEntries({ userId: ANNA })).toEqual([]);
    });

    it("lehnt auf Deutsch ab", async () => {
        mocks.access.config = { ...mocks.access.config, botLanguage: "de", serverSettings: { g1: { botLanguage: "de" } } };
        const i = click("availability:r:h0123456789ab", HERE);
        await command.execute(i);
        expect(answerOf(replyPayload(i)).text).toContain("Diese Raid-Zentrale gibt es auf diesem Server nicht.");
    });

    it("Mein Raid zeigt den nächsten Raid jeder Kategorie, der früheste zuerst", async () => {
        mocks.signups.set(`eh-h2/${ANNA}`, { userId: ANNA, status: "tentative", character: "Zibbo", spec: "Priest-Holy" });
        const i = click(`availability:r:${hub.id}`, HERE);
        await command.execute(i);
        const payload = replyPayload(i);
        expect(payload.flags & MessageFlags.Ephemeral).toBe(MessageFlags.Ephemeral);
        expect(embedTitles(payload)).toEqual(["Raid eh-h1", "Raid eh-h2"]);
        expect((payload.embeds[0].data || payload.embeds[0]).description).toContain("You are not signed up yet.");
        expect((payload.embeds[1].data || payload.embeds[1]).description).toContain("**Zibbo**");
    });

    it("Mein Raid ohne Raid sagt es", async () => {
        mocks.events.delete("eh-h1");
        mocks.events.delete("eh-h2");
        const i = click(`availability:r:${hub.id}`, HERE);
        await command.execute(i);
        expect(embedTitles(replyPayload(i))).toEqual(["Next raid"]);
        expect(replyPayload(i).components).toEqual([]);
    });

    it("folgt den Schaltern der Zentrale, nicht denen einer Kategorie", async () => {
        hubStore.setHubFeatures(hub.id, { nextRaid: false, guildBank: false });
        store.setFeatures(RAID_A, { attendance: false });
        try {
            for (const id of [`availability:r:${hub.id}`, `availability:b:${hub.id}`]) {
                const i = click(id, HERE);
                await command.execute(i);
                expect(answerOf(replyPayload(i)).text).toContain("This feature is switched off in this raid hub.");
            }
            const attend = click(`availability:a:${hub.id}`, HERE);
            await command.execute(attend);
            expect(attend.showModal).toHaveBeenCalled();
        } finally {
            store.setFeatures(RAID_A, { attendance: true });
        }
    });

    it("schickt eine Gildenbank-Anfrage der Zentrale ohne Kategorie, die Zentrale steckt in der Modal-ID", async () => {
        mocks.access.config = { ...mocks.access.config, serverSettings: { g1: { botLanguage: "en", guildBankChannelId: "900000" } } };
        for (const r of bankStore.listRequests()) bankStore.removeRequest(r.id);
        const btn = click(`availability:b:${hub.id}`, HERE);
        await command.execute(btn);
        expect(btn.showModal.mock.calls[0][0].toJSON().custom_id).toBe(`availability:mb:${hub.id}`);
        const sent = submit(`availability:mb:${hub.id}`, { item: "Flask", amount: "2" }, HERE);
        await command.execute(sent);
        expect(answerOf(sent.editReply.mock.calls[0][0]).title).toContain("Request sent");
        expect(bankStore.listRequests()).toEqual([expect.objectContaining({ userId: ANNA, categoryId: "", amount: 2 })]);
    });

    it("Mein Raid macht den Anmelde-Knopf je Raid eindeutig", async () => {
        const link = jest.spyOn(linkCheck, "eventLink").mockImplementation((e) => `https://discord.com/channels/g1/${e.id}`);
        try {
            const i = click(`availability:r:${hub.id}`, HERE);
            await command.execute(i);
            const labels = replyPayload(i).components.flatMap((row) => row.components.map((c) => c.data.label)).filter(Boolean);
            const signUps = labels.filter((l) => l.startsWith("Sign up"));
            expect(signUps).toEqual(["Sign up · Raid eh-h1", "Sign up · Raid eh-h2"]);
        } finally {
            link.mockRestore();
        }
    });

    it("hat bei gemischten Spielversionen keine Gildenbank: ein alter Knopf bekommt eine Absage", async () => {
        mocks.access.config = {
            ...mocks.access.config,
            categoryVersion: { [RAID_A]: "tbc", [RAID_B]: "forever" },
            serverSettings: { g1: { botLanguage: "en", guildBankChannelId: "900000" } },
        };
        for (const id of [`availability:b:${hub.id}`, `availability:mb:${hub.id}`]) {
            const i = id.includes(":mb:") ? submit(id, { item: "Flask", amount: "2" }, HERE) : click(id, HERE);
            await command.execute(i);
            expect(i.showModal).not.toHaveBeenCalled();
            expect(replyPayload(i).flags & MessageFlags.Ephemeral).toBe(MessageFlags.Ephemeral);
            expect(answerOf(replyPayload(i)).text).toContain("This raid hub has no guild bank because its raids belong to different game versions.");
        }
    });

    it("Meine Einträge und Löschen aus der eigenen Antwort gehen auch ohne Zentrale weiter", async () => {
        const ref = hub.id;
        hubStore.deleteHub(ref);
        const own = { message: { flags: { has: (f) => f === MessageFlags.Ephemeral } } };
        const list = click(`availability:l:${ref}`, { ...HERE, ...own });
        await command.execute(list);
        expect(list.update).toHaveBeenCalled();
        expect(list.reply).not.toHaveBeenCalled();
        const fresh = click(`availability:l:${ref}`, HERE); // from the posted hub: refused
        await command.execute(fresh);
        expect(answerOf(replyPayload(fresh)).text).toContain(NOT_HERE);
    });

    it("speichert nicht, wenn die Zentrale während der Auswahl verschwindet", async () => {
        const modal = submit(`availability:ma:${hub.id}`, { from: dayPlus(0), to: dayPlus(5) }, HERE);
        await command.execute(modal);
        const token = tokenOf(modalPayload(modal));
        hubStore.deleteHub(hub.id);
        const save = click(`availability:${token}:save`, HERE);
        await command.execute(save);
        expect(answerOf(save.update.mock.calls[0][0]).text).toContain(NOT_HERE);
        expect(store.listEntries({ userId: ANNA })).toEqual([]);
    });

    it("ordnet eine Kategorie ohne Snapshot nach ihrem Live-Server zu: auf g1 fehlt sie, auf g2 geht die Abwesenheit", async () => {
        const RAID_C = "300000000000000003";
        const HERE2 = { guild: { id: "g2" } };
        mocks.access.config = {
            ...mocks.access.config,
            categoryIds: [RAID_A, RAID_B, RAID_C],
            discordServers: { servers: [{ guildId: "g1" }, { guildId: "g2" }] },
            serverSettings: { g1: { botLanguage: "en" }, g2: { botLanguage: "en" } },
        };
        mocks.events.set("eh-h3", mocks.ownEvent({ id: "eh-h3", title: "Raid eh-h3", guildId: "g2", categoryId: RAID_C, startTime: sec() + 3 * DAY, signupDeadline: sec() + 3 * DAY - 3600 }));
        const live = { g1: [{ id: RAID_A, name: "A" }, { id: RAID_B, name: "B" }], g2: [{ id: RAID_C, name: "C" }] };
        discord.listGuilds = jest.fn(() => [{ id: "g1" }, { id: "g2" }]);
        discord.listCategories = jest.fn((g) => live[g] || []);
        discord.isGuildAvailable = jest.fn(() => true);
        try {
            // a hub of g1 that names RAID_C (stored before the category moved) only counts A
            const mixed = hubStore.createHub({ guildId: "g1", name: "Alt", categoryIds: [RAID_C] }).hub;
            const refused = click(`availability:a:${mixed.id}`, HERE);
            await command.execute(refused);
            expect(answerOf(replyPayload(refused)).text).toContain(NOT_HERE);
            const own = hubStore.createHub({ guildId: "g2", name: "B-Hub", categoryIds: [RAID_C] }).hub;
            const modal = submit(`availability:ma:${own.id}`, { from: dayPlus(0), to: dayPlus(5) }, HERE2);
            await command.execute(modal);
            const picker = modalPayload(modal);
            expect(raidSelect(picker).options.map((o) => o.value)).toEqual(["eh-h3"]);
            await command.execute(click(`availability:${tokenOf(picker)}:save`, HERE2));
            const [entry] = store.listEntries({ userId: ANNA });
            expect(entry).toMatchObject({ kind: "absence", scope: [{ guildId: "g2", categoryIds: [RAID_C] }] });
        } finally {
            delete discord.listGuilds;
            delete discord.listCategories;
            delete discord.isGuildAvailable;
        }
    });

    it("eine an der Zentrale geänderte Kategorienauswahl wird als via pick gespeichert", async () => {
        const foreign = jest.spyOn(availability, "foreignRaids").mockResolvedValue([]);
        try {
            const modal = submit(`availability:ma:${hub.id}`, { from: dayPlus(0), to: dayPlus(5) }, HERE);
            await command.execute(modal);
            const token = tokenOf(modalPayload(modal));
            const k = mockInteraction({ customId: `availability:${token}:k`, userId: ANNA, values: [RAID_A], ...HERE });
            await command.execute(k);
            expect(k.deferUpdate).toHaveBeenCalled();
            await command.execute(click(`availability:${token}:save`, HERE));
            expect(store.listEntries({ userId: ANNA })[0]).toMatchObject({ scope: [{ guildId: "g1", categoryIds: [RAID_A] }], via: "pick" });
        } finally {
            foreign.mockRestore();
        }
    });

    it("Meine Einträge behält die Zentrale in den Knöpfen", async () => {
        const i = click(`availability:l:${hub.id}`, HERE);
        await command.execute(i);
        const ids = componentIds(replyPayload(i));
        expect(ids).toEqual(expect.arrayContaining([`availability:a:${hub.id}`, `availability:p:${hub.id}`]));
    });
});

describe("Kategorien, Raidleiter und Wochentage im Picker (availability:<token>:k)", () => {
    const RAID_A = "300000000000000001";
    const RAID_B = "300000000000000002";
    let foreign;
    beforeEach(() => {
        mocks.access.config = {
            guildId: "g1", botLanguage: "en", categoryIds: [RAID_A, RAID_B],
            categoryVersion: { [RAID_A]: "tbc", [RAID_B]: "forever" }, serverSettings: { g1: { botLanguage: "en" } },
        };
        for (const [id, days, cat] of [["eh-k1", 2, RAID_A], ["eh-k2", 4, RAID_B]]) {
            mocks.events.set(id, mocks.ownEvent({ id, title: `Raid ${id}`, categoryId: cat, startTime: sec() + days * DAY, signupDeadline: sec() + days * DAY - 3600 }));
        }
        foreign = jest.spyOn(availability, "foreignRaids").mockResolvedValue([]);
    });
    afterEach(() => foreign.mockRestore());

    const openPicker = async (customId, fields = { from: dayPlus(0), to: dayPlus(5) }) => {
        const modal = submit(customId, fields, HERE);
        await command.execute(modal);
        return modalPayload(modal);
    };
    const picked = (payload) => controlOf(payload, "k").options.filter((o) => o.default).map((o) => o.value);
    const pickCategories = async (token, values) => {
        const i = mockInteraction({ customId: `availability:${token}:k`, userId: ANNA, values, ...HERE });
        await command.execute(i);
        expect(i.deferUpdate).toHaveBeenCalled();
        expect(i.update).not.toHaveBeenCalled();
        return i.editReply.mock.calls[0][0];
    };
    const save = async (token) => command.execute(click(`availability:${token}:save`, HERE));

    it("der Picker ist eine Karte mit den Kategorien des Servers, die eigene vorgehakt", async () => {
        const picker = await openPicker(`availability:ma:${RAID_A}`);
        // ephemeral through the deferReply of modalPayload
        expect(isCardPayload(picker)).toBe(true);
        expect(controlOf(picker, "k").options.map((o) => o.value)).toEqual([RAID_A, RAID_B]);
        expect(picked(picker)).toEqual([RAID_A]);
        // Raid days are always there, even without a leader or series to pick
        expect(controlOf(picker, "d")).toBeTruthy();
        // the own panel shows only its raiders: nothing is asked or hidden
        expect(foreign).not.toHaveBeenCalled();
        expect(raidSelect(picker).options.map((o) => o.value)).toEqual(["eh-k1"]);
    });

    it("am eigenen Panel unverändert gespeichert: via panel", async () => {
        const picker = await openPicker(`availability:ma:${RAID_A}`);
        await save(tokenOf(picker));
        expect(store.listEntries({ userId: ANNA })[0]).toMatchObject({ scope: [{ guildId: "g1", categoryIds: [RAID_A] }], via: "panel" });
    });

    it("eine andere Kategorie: neuer Bereich, alle Raids neu gewählt, verborgene neu gefragt, gespeichert als via pick", async () => {
        const picker = await openPicker(`availability:ma:${RAID_A}`);
        const token = tokenOf(picker);
        const next = await pickCategories(token, [RAID_A, RAID_B]);
        expect(picked(next)).toEqual([RAID_A, RAID_B]);
        expect(foreign).toHaveBeenCalledWith(ANNA, expect.objectContaining({ scope: [{ guildId: "g1", categoryIds: [RAID_A, RAID_B] }] }), expect.anything());
        expect(raidSelect(next).options.map((o) => [o.value, o.default])).toEqual([["eh-k1", true], ["eh-k2", true]]);
        await save(token);
        expect(store.listEntries({ userId: ANNA })[0]).toMatchObject({ scope: [{ guildId: "g1", categoryIds: [RAID_A, RAID_B] }], via: "pick" });
    });

    it("verwirft die Kategorie eines fremden Servers und unbekannte IDs", async () => {
        const RAID_C = "300000000000000003";
        mocks.access.config = {
            ...mocks.access.config,
            categoryIds: [RAID_A, RAID_B, RAID_C],
            discordServers: { servers: [{ guildId: "g1" }, { guildId: "g2" }] },
            serverSettings: { g1: { botLanguage: "en" }, g2: { botLanguage: "en" } },
        };
        const live = { g1: [{ id: RAID_A, name: "A" }, { id: RAID_B, name: "B" }], g2: [{ id: RAID_C, name: "C" }] };
        discord.listGuilds = jest.fn(() => [{ id: "g1" }, { id: "g2" }]);
        discord.listCategories = jest.fn((g) => live[g] || []);
        discord.isGuildAvailable = jest.fn(() => true);
        try {
            const picker = await openPicker(`availability:ma:${RAID_A}`);
            // the other server's category is not even offered
            expect(controlOf(picker, "k").options.map((o) => o.value)).toEqual([RAID_A, RAID_B]);
            const token = tokenOf(picker);
            const next = await pickCategories(token, [RAID_B, RAID_C, "399999999999999999"]);
            expect(picked(next)).toEqual([RAID_B]);
            await save(token);
            expect(store.listEntries({ userId: ANNA })[0]).toMatchObject({ scope: [{ guildId: "g1", categoryIds: [RAID_B] }], via: "pick" });
        } finally {
            delete discord.listGuilds;
            delete discord.listCategories;
            delete discord.isGuildAvailable;
        }
    });

    it("blendet Raids aus, deren Raider man nicht ist, sobald die Kategorie frei gewählt ist", async () => {
        foreign.mockResolvedValue(["eh-k2"]);
        const picker = await openPicker(`availability:ma:${RAID_A}`);
        const next = await pickCategories(tokenOf(picker), [RAID_B]);
        expect(raidSelect(next)).toBeUndefined();
        expect(picked(next)).toEqual([RAID_B]);
    });

    it("/availability hakt nichts vor (= alle), speichert als via pick", async () => {
        const picker = await openPicker("availability:ma:");
        expect(picked(picker)).toEqual([]);
        expect(controlOf(picker, "k").placeholder).toBe("Categories: all");
        const token = tokenOf(picker);
        const none = await pickCategories(token, []);
        expect(picked(none)).toEqual([]);
        await save(token);
        expect(store.listEntries({ userId: ANNA })[0]).toMatchObject({ scope: [{ guildId: "g1", categoryIds: [] }], via: "pick" });
    });

    it("lässt die Auswahl weg, wenn der Server nur eine Raid-Kategorie hat", async () => {
        mocks.access.config = { ...mocks.access.config, categoryIds: [RAID_A] };
        const picker = await openPicker(`availability:ma:${RAID_A}`);
        expect(controlOf(picker, "k")).toBeUndefined();
    });

    it("Anwesenheit: der Charakter folgt der Version der gewählten Kategorien", async () => {
        profiles.addCharacter(ANNA, { name: "Zibbo", className: "Priest", specs: [{ key: "Priest-Holy", gear: "ready" }] });
        profiles.addCharacter(ANNA, { name: "Devi Res", className: "Mage", versionId: "forever", specs: [{ key: "Mage-Arcane", gear: "usable" }] });
        const picker = await openPicker(`availability:mp:${RAID_A}`);
        expect(controlOf(picker, "c").options.map((o) => o.label)).toEqual(["Zibbo \u00b7 Holy"]);
        const token = tokenOf(picker);
        const next = await pickCategories(token, [RAID_B]);
        expect(controlOf(next, "c").options.map((o) => [o.label, o.default])).toEqual([["Devi Res \u00b7 Arcane", true]]);
        // nothing picked = every category of the server: both versions
        const all = await pickCategories(token, []);
        expect(controlOf(all, "c").options.map((o) => o.label)).toEqual(["Zibbo \u00b7 Holy", "Devi Res \u00b7 Arcane"]);
    });

    it("Anwesenheit ohne passenden Charakter sagt es, statt einen fremden zu behalten", async () => {
        profiles.addCharacter(ANNA, { name: "Zibbo", className: "Priest", specs: [{ key: "Priest-Holy", gear: "ready" }] });
        const picker = await openPicker(`availability:mp:${RAID_A}`);
        const next = await pickCategories(tokenOf(picker), [RAID_B]);
        expect(answerOf(next).text).toContain("no character with a usable spec");
    });

    it("wirft Raidleiter und Serien weg, die der neue Bereich nicht mehr anbietet", async () => {
        const picker = await openPicker(`availability:ma:${RAID_A}`);
        const token = tokenOf(picker);
        const dialog = require("../../../src/utils/signup/availabilityDialog");
        const open = dialog.getSession(token, ANNA);
        open.filter = { weekdays: [4], leaderIds: ["gone"], seriesIds: ["gone"] };
        dialog.saveSession(token, open);
        await pickCategories(token, [RAID_B]);
        expect(dialog.getSession(token, ANNA).filter).toMatchObject({ weekdays: [4], leaderIds: [], seriesIds: [] });
    });

    it("Abbrechen und eine abgelaufene Auswahl antworten als Karte", async () => {
        const picker = await openPicker(`availability:ma:${RAID_A}`);
        const cancel = click(`availability:${tokenOf(picker)}:x`, HERE);
        await command.execute(cancel);
        expect(isCardPayload(cancel.update.mock.calls[0][0])).toBe(true);
        expect(answerOf(cancel.update.mock.calls[0][0]).text).toContain("Cancelled");
        const late = mockInteraction({ customId: `availability:${tokenOf(picker)}:k`, userId: ANNA, values: [RAID_B], ...HERE });
        await command.execute(late);
        expect(isCardPayload(late.update.mock.calls[0][0])).toBe(true);
        expect(answerOf(late.update.mock.calls[0][0]).text).toContain("expired");
    });
});
