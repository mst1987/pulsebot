// The gear check of one's own character (services/characters/raidPrep.js): which character and spec, the next raid,
// the armory's answer and the list to take along — on Forever's real table (config/data/foreverRaidPrep.json).
jest.mock("../../../src/stores/settings/settingsStore", () => ({
    ...jest.requireActual("../../../src/stores/settings/settingsStore"),
    getConfig: () => ({ mainVersion: "forever" }),
}));
const mockEvents = [];
jest.mock("../../../src/stores/events/eventStore", () => ({
    ...jest.requireActual("../../../src/stores/events/eventStore"),
    // the start-time bounds as the store applies them
    listEvents: jest.fn((guildId, { sinceSeconds = 0, untilSeconds = 0 } = {}) => mockEvents
        .filter((e) => (!sinceSeconds || e.startTime >= sinceSeconds) && (!untilSeconds || e.startTime <= untilSeconds))
        .map((e) => ({ ...e }))),
}));
let mockSignups = {};
jest.mock("../../../src/stores/events/signupStore", () => ({
    ...jest.requireActual("../../../src/stores/events/signupStore"),
    signupsOfUser: jest.fn(() => mockSignups),
}));
jest.mock("../../../src/services/characters/characterArmory", () => ({
    ...jest.requireActual("../../../src/services/characters/characterArmory"),
    characterSheet: jest.fn(),
}));

const table = require("../../../src/config/data/foreverRaidPrep.json");
const profiles = require("../../../src/stores/roster/raiderProfileStore");
const { characterSheet } = require("../../../src/services/characters/characterArmory");
const { rulesFor } = require("../../../src/config/gameVersions");
const prep = require("../../../src/services/characters/raidPrep");
const { versionLinks } = require("../../../src/services/versions/versionSettings");
const { tempStoreFile } = require("../../helpers/tempStore");

const U = "400000000000000001";
const NOW = Date.UTC(2026, 11, 6, 12, 0, 0);
const DAY = 86400;
const CONFIG = { mainVersion: "forever" };
const raid = (id, inDays, over = {}) => ({
    id, title: `Raid ${id}`, startTime: Math.floor(NOW / 1000) + inDays * DAY, versionId: "forever", instanceIds: ["forever-ony"], status: "active", ...over,
});
const item = (slot, enchantId, over = {}) => ({ slot, itemId: 1, name: `Item ${slot}`, quality: "epic", iconUrl: "", kind: "", enchantId, enchants: enchantId ? [`Enchant ${enchantId}`] : [], ...over });
const GEAR = [item("CHEST", "1891"), item("BACK", "849"), item("WRIST", null), item("MAIN_HAND", "1900", { kind: "oneHand" })];

beforeAll(() => profiles.useFile(tempStoreFile("eh-profiles-raidprep.json")));
afterAll(() => profiles.useFile(null));
beforeEach(() => {
    jest.clearAllMocks();
    mockEvents.length = 0;
    mockSignups = {};
    characterSheet.mockResolvedValue({ state: "found", armoryUrl: "https://armory/x", summary: { itemLevel: 71 }, gear: GEAR });
});
afterEach(() => profiles.reset());

function rogueAndMage() {
    profiles.addCharacter(U, { name: "Ilyana Sturmwind", className: "Rogue", specs: ["Rogue-Combat"], versionId: "forever" });
    profiles.addCharacter(U, { name: "Devi Res", className: "Mage", specs: ["Mage-Frost"], versionId: "forever" });
    return profiles.getProfile(U).characters;
}

describe("foreverRaidPrep.json", () => {
    it("gives every item a zamimg icon name (lower case, digits, underscores: it ends up in a URL)", () => {
        for (const [id, row] of Object.entries(table.items)) expect([id, /^[a-z0-9_]+$/.test(row.icon || "")]).toEqual([id, true]);
    });

    it("names every item it lists, in German and English, with a known kind", () => {
        const kinds = new Set(["flask", "food", "elixir", "weapon", "potion", "other"]);
        for (const [id, row] of Object.entries(table.items)) {
            expect([id, kinds.has(row.kind)]).toEqual([id, true]);
            expect(row.de && row.en).toBeTruthy();
        }
        const ids = [
            ...Object.values(table.specs).flatMap((s) => Object.values(s).flatMap((g) => [...g.best, ...g.ok])),
            ...Object.values(table.raids).flatMap((r) => r.items.map((i) => i.itemId)),
        ];
        for (const id of ids) expect([id, !!table.items[String(id)]]).toEqual([id, true]);
    });

    it("keys specs by real Forever specs and raids by real Forever instances, each raid with a name", () => {
        const specs = new Set(rulesFor("forever").classes.flatMap((c) => c.specs.map((s) => s.key)));
        for (const key of Object.keys(table.specs)) expect([key, specs.has(key)]).toEqual([key, true]);
        const instances = new Set(rulesFor("forever").instances.map((i) => i.id));
        for (const [id, r] of Object.entries(table.raids)) {
            expect([id, instances.has(id)]).toEqual([id, true]);
            expect(r.name.de && r.name.en).toBeTruthy();
            for (const i of r.items) expect(i.why.de && i.why.en).toBeTruthy();
        }
    });

    it("names no amounts — a list of alternatives, the first choice first", () => {
        for (const spec of Object.values(table.specs)) {
            for (const group of Object.values(spec)) {
                expect(Object.keys(group).sort()).toEqual(["best", "ok"]);
                expect(group.best.filter((id) => group.ok.includes(id))).toEqual([]);
            }
        }
    });
});

describe("prepList", () => {
    it("reads the spec's list in order flask, food, elixirs, weapon, potions, other, and the raid's items on top", () => {
        const list = prep.prepList("forever", "Rogue-Combat", "forever-ony");
        expect(list.hasSpecList).toBe(true);
        expect(list.groups.map((g) => g.kind)).toEqual(["flask", "food", "elixirs", "weapon", "potions", "other"]);
        expect(list.groups[0].best[0]).toEqual({ id: 274273, kind: "flask", de: expect.any(String), en: expect.any(String), icon: expect.stringMatching(/^[a-z0-9_]+$/) });
        expect(list.groups[0].hint).toEqual(table.hints.flask);
        expect(list.raid).toMatchObject({ instanceId: "forever-ony", name: { de: "Onyxia", en: "Onyxia" } });
        expect(list.raid.items.map((i) => i.id)).toEqual([13457, 12455]);
        expect(list.raid.items[0].why.de).toContain("Feuerschaden");
    });

    it("keeps Thistle Tea and the demon slaying potion out of the potions, whose hint is the shared cooldown", () => {
        const groups = prep.prepList("forever", "Rogue-Combat").groups;
        const potions = groups.find((g) => g.kind === "potions");
        const other = groups.find((g) => g.kind === "other");
        expect([...potions.best, ...potions.ok].map((i) => i.id)).not.toEqual(expect.arrayContaining([7676]));
        expect([...potions.best, ...potions.ok].map((i) => i.id)).not.toEqual(expect.arrayContaining([9224]));
        expect(potions.hint).toEqual(table.hints.potions);
        expect(other.ok.map((i) => i.id)).toEqual([7676, 9224]);
        expect(other.hint).toBeNull();
    });

    it("gives tanks and healers the resistance flask for Onyxia, the others not", () => {
        expect(prep.prepList("forever", "Warrior-Protection", "forever-ony").raid.items.map((i) => i.id)).toContain(13513);
        expect(prep.prepList("forever", "Mage-Frost", "forever-ony").raid.items.map((i) => i.id)).not.toContain(13513);
    });

    it("has no spec list for a spec the guides leave out, but still the raid's", () => {
        const list = prep.prepList("forever", "Priest-Discipline", "forever-ony");
        expect(list.hasSpecList).toBe(false);
        expect(list.groups).toEqual([]);
        expect(list.raid.items.length).toBeGreaterThan(0);
    });

    it("has no raid part without a raid or for an unknown one, and nothing at all for other versions", () => {
        expect(prep.prepList("forever", "Mage-Frost").raid).toBeNull();
        expect(prep.prepList("forever", "Mage-Frost", "kara").raid).toBeNull();
        expect(prep.prepList("tbc", "Mage-Frost", "kara")).toBeNull();
        expect(prep.prepTable("toString")).toBeNull();
        expect(prep.prepItem("forever", 1)).toBeNull();
    });
});

describe("nextRaidOf", () => {
    it("takes the earliest raid the raider is signed up for, not an absence or a cancelled one", () => {
        rogueAndMage();
        mockEvents.push(raid("eh-a", 1, { status: "cancelled" }), raid("eh-b", 2), raid("eh-c", 3), raid("eh-d", 4));
        mockSignups = {
            "eh-a": { character: "Ilyana Sturmwind", spec: "Rogue-Combat", status: "signed" },
            "eh-b": { character: "Devi Res", spec: "Mage-Frost", status: "absence" },
            "eh-c": { characters: [{ character: "Devi Res", spec: "Mage-Frost" }], status: "signed" },
            "eh-d": { character: "Ilyana Sturmwind", spec: "Rogue-Combat", status: "signed" },
        };
        expect(prep.nextRaidOf(U, { now: NOW, config: CONFIG })).toMatchObject({ event: { id: "eh-c" }, character: "Devi Res", spec: "Mage-Frost", instanceId: "forever-ony" });
        const rogue = profiles.getProfile(U).characters[0];
        expect(prep.nextRaidOf(U, { now: NOW, character: rogue, config: CONFIG })).toMatchObject({ event: { id: "eh-d" } });
    });

    it("still counts a raid that started up to 4 hours ago, so its extras stay after the pull", () => {
        rogueAndMage();
        const hoursAgo = (h) => -h * 3600 / DAY;
        mockEvents.push(raid("eh-old", hoursAgo(5)), raid("eh-now", hoursAgo(1)), raid("eh-next", 2));
        mockSignups = {
            "eh-old": { character: "Devi Res", spec: "Mage-Frost", status: "signed" },
            "eh-now": { character: "Devi Res", spec: "Mage-Frost", status: "signed" },
            "eh-next": { character: "Devi Res", spec: "Mage-Frost", status: "signed" },
        };
        expect(prep.nextRaidOf(U, { now: NOW, config: CONFIG })).toMatchObject({ event: { id: "eh-now" } });
        mockEvents.splice(1, 1);
        expect(prep.nextRaidOf(U, { now: NOW, config: CONFIG })).toMatchObject({ event: { id: "eh-next" } });
    });

    it("finds a signup kept under the raid group, for the group's raid", () => {
        rogueAndMage();
        mockEvents.push(raid("eh-g1", 1, { raidGroupId: "rg-1" }));
        mockSignups = { "rg-1": { character: "Ilyana Sturmwind", spec: "Rogue-Combat", status: "signed" } };
        expect(prep.nextRaidOf(U, { now: NOW, config: CONFIG })).toMatchObject({ event: { id: "eh-g1" }, character: "Ilyana Sturmwind", spec: "Rogue-Combat" });
    });

    it("is null without signups", () => {
        mockEvents.push(raid("eh-a", 1));
        expect(prep.nextRaidOf(U, { now: NOW, config: CONFIG })).toBeNull();
    });
});

describe("pickCharacter", () => {
    it("takes the asked character, refuses a foreign key and needs a character at all", () => {
        const [rogue] = rogueAndMage();
        const profile = profiles.getProfile(U);
        expect(prep.pickCharacter(profile, { characterKey: rogue.key, spec: "Rogue-Assassination" })).toMatchObject({ character: { key: rogue.key }, spec: "Rogue-Assassination" });
        expect(prep.pickCharacter(profile, { characterKey: "forever~somebody else" })).toEqual({ error: "unknown_character" });
        expect(prep.pickCharacter({ characters: [] })).toEqual({ error: "no_character" });
    });

    it("falls back to the next raid's character and spec, else the first character with its first spec", () => {
        const [rogue, mage] = rogueAndMage();
        const profile = profiles.getProfile(U);
        const next = { character: "Devi Res", spec: "Mage-Fire", versionId: "forever" };
        expect(prep.pickCharacter(profile, { next })).toMatchObject({ character: { key: mage.key }, spec: "Mage-Fire" });
        expect(prep.pickCharacter(profile)).toMatchObject({ character: { key: rogue.key }, spec: "Rogue-Combat" });
        // a spec the class does not have is no spec
        expect(prep.pickCharacter(profile, { characterKey: rogue.key, spec: "Mage-Frost" }).spec).toBe("Rogue-Combat");
    });
});

describe("gearCheck", () => {
    it("checks the character of the next raid: armory, enchants, list and raid, the source at the foot", async () => {
        const [rogue] = rogueAndMage();
        mockEvents.push(raid("eh-ony", 2));
        mockSignups = { "eh-ony": { character: "Ilyana Sturmwind", spec: "Rogue-Combat", status: "signed" } };
        const r = await prep.gearCheck(U, { now: NOW, guildId: "g1", config: CONFIG });
        expect(characterSheet).toHaveBeenCalledWith("Ilyana Sturmwind", "forever", expect.objectContaining({ guildId: "g1", now: NOW }));
        expect(r).toMatchObject({
            character: { key: rogue.key, name: "Ilyana Sturmwind", className: "Rogue", versionId: "forever" },
            versionId: "forever", spec: "Rogue-Combat", supported: true,
            nextRaid: { id: "eh-ony", instanceId: "forever-ony", instanceName: expect.any(String) },
            sheet: { state: "found", armoryUrl: "https://armory/x", summary: { itemLevel: 71 } },
            source: { checkedAt: NOW, guides: "method.gg/Wowhead", asOf: prep.AS_OF },
        });
        expect(r.character.specs.map((s) => s.key)).toContain("Rogue-Subtlety");
        expect(r.gear[0]).toEqual({ slot: "CHEST", item: { id: 1, name: "Item CHEST", quality: "epic", icon: "" }, enchant: "Enchant 1891" });
        expect(r.enchants.items.map((i) => i.status)).toEqual(["best", "weak", "missing", "best"]);
        expect(r.prep.raid.instanceId).toBe("forever-ony");
        // the page links the consumables into the version's Wowhead section, for the item tooltips
        expect(r.wowheadPath).toBe(versionLinks("forever", { guildId: "g1" }).wowheadPath || "");
        expect(r.wowheadPath).toBe("forever");
    });

    it("names at the foot when the armory was asked, for a cached answer the earlier time", async () => {
        rogueAndMage();
        characterSheet.mockResolvedValue({ state: "found", summary: { itemLevel: 71 }, gear: GEAR, fetchedAt: NOW - 5 * 60000 });
        expect((await prep.gearCheck(U, { now: NOW, config: CONFIG })).source.checkedAt).toBe(NOW - 5 * 60000);
        characterSheet.mockResolvedValue({ state: "unavailable", summary: null, gear: [] });
        expect((await prep.gearCheck(U, { now: NOW, config: CONFIG })).source.checkedAt).toBe(NOW);
    });

    it("says null for an item level the armory does not name", async () => {
        rogueAndMage();
        characterSheet.mockResolvedValue({ state: "found", summary: { itemLevel: 0 }, gear: [] });
        const r = await prep.gearCheck(U, { now: NOW, config: CONFIG });
        expect(r.sheet.summary.itemLevel).toBeNull();
        expect(r.enchants).toBeNull();
        expect(r.nextRaid).toBeNull();
        expect(r.prep.raid).toBeNull();
    });

    it("passes on what the armory answers when it does not know the name, without enchants", async () => {
        rogueAndMage();
        characterSheet.mockResolvedValue({ state: "not_found", armoryUrl: "https://armory/x", summary: null, gear: [] });
        const r = await prep.gearCheck(U, { now: NOW, config: CONFIG });
        expect(r.sheet).toEqual({ state: "not_found", armoryUrl: "https://armory/x", summary: null });
        expect(r.enchants).toBeNull();
        expect(r.prep.hasSpecList).toBe(true);
    });

    it("leaves the armory out for the raid preparation alone", async () => {
        rogueAndMage();
        const r = await prep.gearCheck(U, { now: NOW, config: CONFIG, armory: false });
        expect(characterSheet).not.toHaveBeenCalled();
        expect(r).toMatchObject({ sheet: null, gear: [], enchants: null, prep: { spec: "Rogue-Combat" } });
    });

    it("has no data for other versions and refuses characters that are not the raider's", async () => {
        profiles.addCharacter(U, { name: "Nerathil", className: "Mage", specs: ["Mage-Arcane"], versionId: "tbc" });
        const tbc = await prep.gearCheck(U, { now: NOW, config: CONFIG, characterKey: profiles.getProfile(U).characters[0].key });
        expect(tbc).toMatchObject({ supported: false, sheet: null, prep: null, enchants: null, gear: [] });
        expect(characterSheet).not.toHaveBeenCalled();
        expect(await prep.gearCheck(U, { characterKey: "forever~fremder name" })).toEqual({ error: "unknown_character" });
        expect(await prep.gearCheck("400000000000000002")).toEqual({ error: "no_character" });
    });
});
