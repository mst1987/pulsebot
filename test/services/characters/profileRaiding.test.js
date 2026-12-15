// The character tabs of "Mein Profil" (services/characters/profileRaiding.js):
// the own roster memberships and loot of one game version,
// read from the stores - versions strictly apart, only the caller's own.
jest.mock("../../../src/services/versions/storedVersion", () => ({
    storedVersionOf: (id) => ({ ev_tbc: "tbc", ev_forever: "forever" })[id] || "",
}));

const profiles = require("../../../src/stores/roster/raiderProfileStore");
const rosterStore = require("../../../src/stores/roster/rosterStore");
const lootStore = require("../../../src/stores/loot/lootStore");
const { tempStoreFile } = require("../../helpers/tempStore");
const { profileRaiding, LOOT_SHOWN } = require("../../../src/services/characters/profileRaiding");

const ME = "100000000000000001";
const OTHER = "100000000000000002";

const loot = (name, n, eventId) => Array.from({ length: n }, (_, i) => ({
    source: "manual", rawId: `${name}-${eventId}-${i}`, character: name, characterKey: name.toLowerCase(), realm: "",
    itemId: 1000 + i, itemName: `Item ${i}`, awardedAt: 1790000000000 + i * 1000,
}));

beforeAll(() => {
    profiles.useFile(tempStoreFile("pr-profiles.json"));
    rosterStore.useFile(tempStoreFile("pr-rosters.json"));
    lootStore.useFile(tempStoreFile("pr-loot.json"));
});
afterAll(() => {
    for (const s of [profiles, rosterStore, lootStore]) s.useFile(null);
});

beforeEach(() => {
    profiles.reset();
    rosterStore.useFile(tempStoreFile(`pr-rosters-${Math.random().toString(36).slice(2)}.json`));
    lootStore.useFile(tempStoreFile(`pr-loot-${Math.random().toString(36).slice(2)}.json`));
    profiles.addCharacter(ME, { name: "Borka", className: "Druid", source: "log", versionId: "tbc" });
    profiles.addCharacter(ME, { name: "Devi Res", className: "Mage", source: "log", versionId: "forever", realm: "Forever" });
    profiles.addCharacter(ME, { name: "Devi Rew", className: "Druid", source: "log", versionId: "forever" });
});

describe("profileRaiding", () => {
    it("answers only the characters of the version asked for, by key", () => {
        expect(Object.keys(profileRaiding(ME, "forever").characters)).toEqual(["forever~devi res", "forever~devi rew"]);
        expect(Object.keys(profileRaiding(ME, "tbc").characters)).toEqual(["borka"]);
        expect(profileRaiding(ME, "classic")).toEqual({ versionId: "classic", gearCheck: false, rosters: [], characters: {} });
    });

    it("gives each character its loot and loot council block, nothing else", () => {
        expect(Object.keys(profileRaiding(ME, "tbc").characters.borka).sort()).toEqual(["loot", "lootCouncil"]);
    });

    it("says whether the version has a gear check: only Forever", () => {
        expect(profileRaiding(ME, "forever").gearCheck).toBe(true);
        expect(profileRaiding(ME, "tbc").gearCheck).toBe(false);
    });

    it("lists the own memberships of the version's open rosters, never another raider's or a closed one", () => {
        const fr = rosterStore.createRoster({ name: "Forever Donnerstag", categoryId: "cat1", versionId: "forever" });
        rosterStore.upsertMember(fr.id, ME, { status: "trial", chars: ["Devi Res"], trialUntil: "2026-10-30T00:00:00.000Z" });
        rosterStore.upsertMember(fr.id, OTHER, { status: "core", chars: ["Somebody"] });
        const tbc = rosterStore.createRoster({ name: "SSC Mittwoch", categoryId: "cat2", versionId: "tbc" });
        rosterStore.upsertMember(tbc.id, ME, { status: "core", chars: ["Borka"] });
        const old = rosterStore.createRoster({ name: "Alt", categoryId: "cat3", versionId: "forever" });
        rosterStore.upsertMember(old.id, ME, { status: "core", chars: ["Devi Rew"] });
        rosterStore.closeRoster(old.id, { reason: "version_switch" });

        const { rosters } = profileRaiding(ME, "forever");
        expect(rosters).toEqual([expect.objectContaining({
            id: fr.id, name: "Forever Donnerstag", categoryId: "cat1", status: "trial",
            chars: ["forever~devi res"], trialUntil: "2026-10-30T00:00:00.000Z",
        })]);
        expect(JSON.stringify(rosters)).not.toContain(OTHER);
        expect(profileRaiding(ME, "tbc").rosters.map((r) => r.name)).toEqual(["SSC Mittwoch"]);
    });

    it("counts a character's loot of its version only and lists the newest few", () => {
        lootStore.addImport("ev_forever", loot("Devi Res", LOOT_SHOWN + 2, "f"), { eventLabel: "Forever Do" });
        // the same name in a TBC raid is another character
        lootStore.addImport("ev_tbc", loot("Devi Res", 3, "t"), { eventLabel: "SSC" });
        const { loot: got } = profileRaiding(ME, "forever").characters["forever~devi res"];
        expect(got.count).toBe(LOOT_SHOWN + 2);
        expect(got.items).toHaveLength(LOOT_SHOWN);
        expect(got.items[0]).toMatchObject({ itemName: `Item ${LOOT_SHOWN + 1}`, eventLabel: "Forever Do" });
        expect(got.lastAt).toBe(got.items[0].awardedAt);
        expect(profileRaiding(ME, "forever").characters["forever~devi rew"].loot).toEqual({ count: 0, lastAt: 0, items: [] });
    });
});

// Only the loot of the active Discord server (#919).
describe("profileRaiding per server", () => {
    it("counts only the loot of the active server's raids", () => {
        lootStore.addImport("manual-b", [{
            source: "manual", rawId: "x1", character: "Borka", characterKey: "borka", itemId: 1,
            itemName: "Fremd", awardedAt: 1000,
        }], { eventLabel: "Raid B", guildId: "gB" });
        expect(profileRaiding(ME, "tbc", { guildId: "gA" }).characters.borka.loot.count).toBe(0);
        expect(profileRaiding(ME, "tbc", { guildId: "gB" }).characters.borka.loot.count).toBe(1);
    });
});
