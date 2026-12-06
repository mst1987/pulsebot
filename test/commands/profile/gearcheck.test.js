// /gearcheck: the gear check of one's own character as one card (D1) — what is missing or weak on top, what to take
// along below, the source at the foot. The check itself is services/characters/raidPrep.js (own suite); here the card
// for every state, the slash command, the components and the autocomplete.
const { MessageFlags } = require("discord.js");

let mockConfig = { guildId: "g1", botLanguage: "de", serverSettings: { g1: { botLanguage: "de" } } };
jest.mock("../../../src/stores/settings/settingsStore", () => ({ ...jest.requireActual("../../../src/stores/settings/settingsStore"), getConfig: () => mockConfig }));
jest.mock("../../../src/services/characters/raidPrep", () => ({ ...jest.requireActual("../../../src/services/characters/raidPrep"), gearCheck: jest.fn() }));

const { gearCheck, prepList, specsOfCharacter } = require("../../../src/services/characters/raidPrep");
const profiles = require("../../../src/stores/roster/raiderProfileStore");
const command = require("../../../src/commands/profile/gearcheck");
const { mockInteraction } = require("../../helpers/mockInteraction");
const { tempStoreFile } = require("../../helpers/tempStore");
const { cardText, cardButtons, cardControls } = require("../../helpers/cardText");
const { memberMayRun } = require("../../helpers/botCommandAccess");

const USER = "300000000000000001";
const KEY = "forever~ilyana sturmwind";
const CHECKED = Date.UTC(2026, 11, 6, 13, 20);
const ROGUE = { key: KEY, name: "Ilyana Sturmwind", realm: "", className: "Rogue", versionId: "forever" };
ROGUE.specs = specsOfCharacter(ROGUE);
const ONY = { id: "eh-ony", title: "Onyxia", startTime: 2000000000, instanceId: "forever-ony", instanceName: "Onyxia" };

/** A found check of the combat rogue for Onyxia; `over` replaces fields. */
function result(over = {}) {
    const spec = over.spec === undefined ? "Rogue-Combat" : over.spec;
    const nextRaid = over.nextRaid === undefined ? ONY : over.nextRaid;
    return {
        character: ROGUE, versionId: "forever", spec, nextRaid, supported: true,
        sheet: { state: "found", armoryUrl: "https://example.invalid/armory", summary: { itemLevel: 61 } },
        gear: [],
        enchants: {
            items: [
                { slot: "HEAD", status: "missing", better: [{ label: "Arkanum der Konzentration", labelEn: "Arcanum of Focus" }] },
                { slot: "CHEST", status: "weak", better: [{ label: "Brust - Großartige Werte", labelEn: "Chest - Greater Stats" }] },
                { slot: "BACK", status: "good", better: [] },
            ],
        },
        prep: prepList("forever", spec, nextRaid ? nextRaid.instanceId : ""),
        source: { checkedAt: CHECKED, guides: "method.gg/Wowhead", asOf: "2026-12-06" },
        ...over,
    };
}

const all = (payload) => `${cardText(payload)}\n${JSON.stringify(cardControls(payload))}`;

beforeAll(() => profiles.useFile(tempStoreFile("eh-profiles-gearcheck-cmd.json")));
beforeEach(() => {
    jest.clearAllMocks();
    mockConfig = { guildId: "g1", botLanguage: "de", serverSettings: { g1: { botLanguage: "de" } } };
});
afterEach(() => profiles.reset());
afterAll(() => profiles.useFile(null));

describe("commands/profile/gearcheck", () => {
    it("is /gearcheck for every member, with character and spec as autocomplete options", () => {
        expect(command.name).toBe("gearcheck");
        expect(memberMayRun(command)).toBe(true);
        const json = command.data.toJSON();
        expect(json.options.map((o) => [o.name, o.autocomplete])).toEqual([["character", true], ["spec", true]]);
        expect(json.options[0].name_localizations).toEqual({ de: "charakter" });
    });

    describe("view", () => {
        it("puts what is missing or weak on top, the rest in one sentence, no counter", () => {
            const text = cardText(command.view(result(), "de"));
            expect(text).toContain("**Kopf**: kein Enchant · Besser: Arkanum der Konzentration");
            expect(text).toContain("**Brust**: Besser: Brust - Großartige Werte");
            expect(text).toContain("Die übrigen Plätze passen.");
            expect(text).not.toMatch(/\d+ ?\/ ?\d+|\d+ von \d+/);
            expect(text).toContain("Ilyana Sturmwind · Kampf-Schurke");
            expect(text).toContain("Ø Itemlevel");
            expect(text).toContain("61");
        });

        it("lists what to take along in the order flask, food, elixirs, weapon, potions, other, then the raid", () => {
            const text = cardText(command.view(result(), "de"));
            expect(text).toContain("**Mitnehmen**");
            const order = ["**Fläschchen**", "**Essen**", "**Elixiere**", "**Waffe**", "**Tränke**", "**Sonstiges**: Disteltee", "**Für Onyxia:**"].map((l) => text.indexOf(l));
            expect(order.every((i) => i >= 0)).toBe(true);
            expect([...order].sort((a, b) => a - b)).toEqual(order);
            expect(text).toContain("Fläschchen der natürlichen Genauigkeit · oder Fläschchen der natürlichen Aggression");
            expect(text).toContain("Feuerschutz");
        });

        it("shows at most three alternatives after the first choice and counts the rest", () => {
            const r = result();
            const elixirs = r.prep.groups.find((g) => g.kind === "elixirs");
            const flask = r.prep.groups.find((g) => g.kind === "flask");
            expect(elixirs.ok.length).toBeGreaterThan(3);
            expect(flask.ok.length).toBeLessThanOrEqual(3);
            const line = (lang, label) => cardText(command.view(r, lang)).split("\n").find((l) => l.startsWith(`**${label}**`));
            const de = line("de", "Elixiere");
            expect(de.split(" · oder ")).toHaveLength(elixirs.best.length + 3);
            expect(de.endsWith(` · +${elixirs.ok.length - 3} weitere`)).toBe(true);
            expect(line("en", "Elixirs").endsWith(` · +${elixirs.ok.length - 3} more`)).toBe(true);
            expect(line("de", "Fläschchen")).not.toContain("weitere");
        });

        it("names the source and the time at the foot and links the profile", () => {
            const payload = command.view(result(), "de");
            expect(cardText(payload)).toContain(`-# Armory, heute <t:${Math.floor(CHECKED / 1000)}:t> · Maßstab: method.gg/Wowhead`);
            const buttons = cardButtons(payload);
            expect(buttons.map((b) => b.label)).toEqual(["Im Profil öffnen"]);
            expect(buttons[0].url).toMatch(/\/profile$/);
        });

        it("says that nothing is to do when every enchant fits", () => {
            const r = result({ enchants: { items: [{ slot: "HEAD", status: "good", better: [] }] } });
            const text = cardText(command.view(r, "de"));
            expect(text).toContain("Alle Enchants passen. Nichts zu tun.");
            expect(text).not.toContain("Die übrigen Plätze passen.");
        });

        it("leaves the item level out when the armory names none", () => {
            const r = result({ sheet: { state: "found", armoryUrl: "", summary: { itemLevel: null } } });
            expect(cardText(command.view(r, "de"))).not.toContain("Itemlevel");
        });

        it("answers in English for an English reader", () => {
            const text = cardText(command.view(result(), "en"));
            expect(text).toContain("Ilyana Sturmwind · Combat Rogue");
            expect(text).toContain("**Head**: no enchant · Better: Arcanum of Focus");
            expect(text).toContain("**Take along**");
            expect(text).toContain("**For Onyxia:**");
            expect(text).toContain("Guides: method.gg/Wowhead");
        });

        it("without a raid shows the general list and the protection potion hint", () => {
            const text = cardText(command.view(result({ nextRaid: null }), "de"));
            expect(text).toContain("Du bist für keinen Raid angemeldet. Das brauchst du als Kampf-Schurke allgemein:");
            expect(text).not.toContain("Für Onyxia");
            expect(text).toContain("Schutztränke für einen Raid kommen dazu, sobald du angemeldet bist.");
        });

        it("for a spec without a list says so and still names the raid's items", () => {
            const priest = { key: "forever~devi res", name: "Devi Res", className: "Priest", versionId: "forever" };
            priest.specs = specsOfCharacter(priest);
            const r = result({ character: priest, spec: "Priest-Discipline", prep: prepList("forever", "Priest-Discipline", "forever-ony"), enchants: null, sheet: null });
            const payload = command.view(r, "de", { prepOnly: true });
            const text = cardText(payload);
            expect(text).toContain("Für die Spezialisierung Disziplin-Priester gibt es noch keine Liste.");
            expect(text).toContain("Für Onyxia brauchst du trotzdem:");
            expect(text).not.toContain("**Für Onyxia:**");
            expect(cardButtons(payload).map((b) => b.label)).toEqual(["Ausrüstung", "Im Profil öffnen"]);
            expect(cardButtons(payload)[0].custom_id).toBe("gearcheck:gear:forever~devi res|Priest-Discipline");
        });

        it("when the armory does not know the name, offers the raid preparation", () => {
            const payload = command.view(result({ sheet: { state: "not_found", armoryUrl: "", summary: null }, enchants: null }), "de");
            const text = cardText(payload);
            expect(text).toContain("Ilyana Sturmwind nicht gefunden");
            expect(text).toContain("Prüf die Schreibweise in deinem Profil, Vor- und Nachname.");
            expect(text).toContain("-# Die Raidvorbereitung geht trotzdem, sie braucht keine Armory.");
            const buttons = cardButtons(payload);
            expect(buttons.map((b) => b.label)).toEqual(["Raidvorbereitung", "Im Profil öffnen"]);
            expect(buttons[0].custom_id).toBe(`gearcheck:prep:${KEY}|Rogue-Combat`);
        });

        it("when the armory does not answer, offers to try again", () => {
            const payload = command.view(result({ sheet: { state: "unavailable", armoryUrl: "", summary: null }, enchants: null }), "de");
            expect(cardText(payload)).toContain("Die Armory antwortet gerade nicht");
            expect(cardButtons(payload).map((b) => [b.label, b.custom_id])).toEqual([
                ["Nochmal versuchen", `gearcheck:retry:${KEY}|Rogue-Combat`],
                ["Raidvorbereitung", `gearcheck:prep:${KEY}|Rogue-Combat`],
            ]);
        });

        it("shows the raid preparation alone with a way back to the gear", () => {
            const payload = command.view(result({ sheet: null, enchants: null }), "de", { prepOnly: true });
            const text = cardText(payload);
            expect(text).toContain("Raidvorbereitung");
            expect(text).not.toContain("Kopf");
            expect(text).toContain("-# Maßstab: method.gg/Wowhead");
            expect(text).not.toContain("Armory, heute");
            expect(cardButtons(payload).map((b) => b.label)).toEqual(["Ausrüstung", "Im Profil öffnen"]);
        });

        it("says when the armory is not set up here and still lists what to take", () => {
            const text = cardText(command.view(result({ sheet: { state: "not_configured", armoryUrl: "", summary: null }, enchants: null }), "de"));
            expect(text).toContain("Die Armory ist hier nicht eingerichtet.");
            expect(text).toContain("**Mitnehmen**");
        });

        it("asks for the spec when the character has none", () => {
            const payload = command.view(result({ spec: "", prep: null, enchants: null }), "de");
            expect(cardText(payload)).toContain("Welche Spezialisierung spielst du?");
            const select = cardControls(payload).find((c) => c.type === 3);
            expect(select.custom_id).toBe(`gearcheck:spec:${KEY}`);
            expect(select.options.map((o) => o.value)).toEqual(["Rogue-Assassination", "Rogue-Combat", "Rogue-Subtlety"]);
        });

        it("has no data for another version", () => {
            const tbc = { ...ROGUE, key: "tbc~ilyana", name: "Ilyana", versionId: "tbc" };
            const payload = command.view({ ...result(), character: tbc, versionId: "tbc", supported: false, sheet: null, enchants: null, prep: null }, "de");
            expect(cardText(payload)).toContain("Keine Daten für diese Version.");
        });

        it("explains a missing or foreign character", () => {
            expect(cardText(command.view({ error: "no_character" }, "de"))).toContain("Du hast noch keinen Charakter in deinem Profil.");
            expect(cardText(command.view({ error: "unknown_character" }, "de"))).toContain("Diesen Charakter gibt es in deinem Profil nicht.");
        });

        it("offers every spec of the character and the profile's other characters in one select", () => {
            profiles.addCharacter(USER, { name: "Ilyana Sturmwind", className: "Rogue", specs: ["Rogue-Combat"], versionId: "forever" });
            profiles.addCharacter(USER, { name: "Devi Res", className: "Priest", specs: ["Priest-Shadow"], versionId: "forever" });
            const profile = profiles.getProfile(USER);
            const own = profile.characters.find((c) => c.name === "Ilyana Sturmwind");
            const payload = command.view(result({ character: { ...ROGUE, key: own.key } }), "de", { profile });
            const select = cardControls(payload).find((c) => c.type === 3);
            expect(select.custom_id).toBe("gearcheck:pick");
            const values = select.options.map((o) => o.value);
            expect(values).toEqual([`${own.key}|Rogue-Assassination`, `${own.key}|Rogue-Combat`, `${own.key}|Rogue-Subtlety`, expect.stringMatching(/\|Priest-Shadow$/)]);
            expect(select.options.find((o) => o.default).value).toBe(`${own.key}|Rogue-Combat`);
        });
    });

    describe("execute", () => {
        it("answers the slash command only to the caller with the asked character and spec", async () => {
            gearCheck.mockResolvedValue(result());
            const interaction = mockInteraction({ userId: USER, commandName: "gearcheck", options: { character: KEY, spec: "Rogue-Combat" } });
            await command.execute(interaction);
            expect(interaction.deferReply).toHaveBeenCalledWith({ flags: MessageFlags.Ephemeral });
            expect(gearCheck).toHaveBeenCalledWith(USER, { characterKey: KEY, spec: "Rogue-Combat", guildId: "guild-1", armory: true });
            expect(cardText(interaction.editReply.mock.calls[0][0])).toContain("**Mitnehmen**");
        });

        it("without options leaves character and spec to the check", async () => {
            gearCheck.mockResolvedValue(result());
            const interaction = mockInteraction({ userId: USER, commandName: "gearcheck" });
            await command.execute(interaction);
            expect(gearCheck).toHaveBeenCalledWith(USER, expect.objectContaining({ characterKey: "", spec: "" }));
        });

        it.each([
            ["the select", { customId: "gearcheck:pick", values: [`${KEY}|Rogue-Subtlety`] }, { characterKey: KEY, spec: "Rogue-Subtlety", armory: true }],
            ["the spec select", { customId: `gearcheck:spec:${KEY}`, values: ["Rogue-Combat"] }, { characterKey: KEY, spec: "Rogue-Combat", armory: true }],
            ["Raid preparation", { customId: `gearcheck:prep:${KEY}|Rogue-Combat` }, { characterKey: KEY, spec: "Rogue-Combat", armory: false }],
            ["Check again", { customId: `gearcheck:retry:${KEY}|Rogue-Combat` }, { characterKey: KEY, spec: "Rogue-Combat", armory: true }],
            ["Gear", { customId: `gearcheck:gear:${KEY}|Rogue-Combat` }, { characterKey: KEY, spec: "Rogue-Combat", armory: true }],
        ])("updates the card in place for %s", async (_name, opts, asked) => {
            gearCheck.mockResolvedValue(result());
            const interaction = mockInteraction({ userId: USER, ...opts });
            await command.execute(interaction);
            expect(interaction.deferUpdate).toHaveBeenCalled();
            expect(interaction.deferReply).not.toHaveBeenCalled();
            expect(gearCheck).toHaveBeenCalledWith(USER, expect.objectContaining(asked));
            expect(interaction.editReply).toHaveBeenCalled();
        });

        it("the raid preparation alone shows no armory even if the check had one", async () => {
            gearCheck.mockResolvedValue(result());
            const interaction = mockInteraction({ userId: USER, customId: `gearcheck:prep:${KEY}|Rogue-Combat` });
            await command.execute(interaction);
            const text = all(interaction.editReply.mock.calls[0][0]);
            expect(text).not.toContain("Kopf");
            expect(text).toContain("gearcheck:gear:");
        });
    });

    describe("autocomplete", () => {
        beforeEach(() => {
            profiles.addCharacter(USER, { name: "Ilyana Sturmwind", className: "Rogue", specs: ["Rogue-Combat"], versionId: "forever" });
            profiles.addCharacter(USER, { name: "Nerathil", className: "Mage", specs: ["Mage-Arcane"], versionId: "tbc" });
        });

        it("offers only the caller's own characters, the key as value", async () => {
            const interaction = mockInteraction({ userId: USER, focused: { name: "character", value: "" } });
            await command.autocomplete(interaction);
            const choices = interaction.respond.mock.calls[0][0];
            const keys = profiles.getProfile(USER).characters.map((c) => c.key);
            expect(choices.map((c) => c.value).sort()).toEqual([...keys].sort());
            expect(choices.map((c) => c.name)).toEqual(expect.arrayContaining([expect.stringMatching(/^Ilyana Sturmwind \(/)]));
            const stranger = mockInteraction({ userId: "300000000000000009", focused: { name: "character", value: "" } });
            await command.autocomplete(stranger);
            expect(stranger.respond.mock.calls[0][0]).toEqual([]);
        });

        it("offers the specs of the chosen character", async () => {
            const mage = profiles.getProfile(USER).characters.find((c) => c.name === "Nerathil");
            const interaction = mockInteraction({ userId: USER, options: { character: mage.key }, focused: { name: "spec", value: "" } });
            await command.autocomplete(interaction);
            expect(interaction.respond.mock.calls[0][0].map((c) => c.value)).toEqual(expect.arrayContaining(["Mage-Arcane", "Mage-Fire", "Mage-Frost"]));
        });
    });
});
