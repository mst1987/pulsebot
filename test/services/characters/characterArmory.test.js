// What the armory says about a character, and the check behind "this is the right
// one" (services/characters/characterArmory.js). The Blizzard client is a fake.
const mockBlizzard = jest.fn();
jest.mock("../../../src/services/versions/versionSettings", () => ({
    ...jest.requireActual("../../../src/services/versions/versionSettings"),
    blizzardFor: (...a) => mockBlizzard(...a),
}));
// no settings stored: the standard links of the versions
jest.mock("../../../src/stores/settings/settingsStore", () => ({ getConfig: () => ({}) }));

const { _resetForTests } = require("../../../src/services/characters/charGear");
const { characterSheet, checkArmory, armoryEdit, realmSlug } = require("../../../src/services/characters/characterArmory");

const DEVI = { key: "forever~devi ra", name: "Devi Ra", versionId: "forever", realm: "", className: "Druid" };
const BROKK = { key: "brokk", name: "Brokk", versionId: "tbc", realm: "", className: "Shaman" };

/** A client that knows `known` (lower-case name → summary); everybody else is a 404 (or `error`). */
function armory(known, { error = { status: 404 }, statistics = null, gear = [{ slot: "HEAD", itemId: 1 }] } = {}) {
    const client = { lastError: null };
    const hit = (name) => known[String(name).toLowerCase()];
    client.getCharacterSummary = jest.fn(async (name) => hit(name) || null);
    client.getEquipment = jest.fn(async (name) => {
        client.lastError = hit(name) ? null : error;
        return hit(name) ? gear : null;
    });
    client.getStatistics = jest.fn(async () => statistics);
    mockBlizzard.mockReturnValue({ client, region: "eu", realmSlug: "thunderstrike", namespace: "n" });
    return client;
}

beforeEach(() => _resetForTests());

describe("characterSheet", () => {
    it("answers gear, numbers and the summary with our class id", async () => {
        armory({ "devi ra": { name: "Devi Ra", level: 60, itemLevel: 62, lastLogin: 5, guild: "Pulse", className: "Druid" } }, { statistics: { health: 4000 } });
        await expect(characterSheet("Devi Ra", "forever")).resolves.toMatchObject({
            state: "found", armoryUrl: "https://worldofwarcraft.blizzard.com/de-de/forever/eu/armory/character/Devi-Ra",
            summary: { name: "Devi Ra", level: 60, itemLevel: 62, lastLogin: 5, guild: "Pulse", className: "Druid" },
            gear: [{ slot: "HEAD" }], stats: { health: 4000 }, statsFrom: "sheet",
        });
    });

    it("says when the armory was asked, a kept answer its first time", async () => {
        armory({ "devi ra": { name: "Devi Ra", className: "Druid" } });
        expect((await characterSheet("Devi Ra", "forever", { now: 1_000 })).fetchedAt).toBe(1_000);
        expect((await characterSheet("Devi Ra", "forever", { now: 9_000 })).fetchedAt).toBe(1_000);
    });

    it("averages the worn items where the summary has no item level (Forever)", async () => {
        const gear = [{ slot: "HEAD", level: 60 }, { slot: "CHEST", level: 65 }, { slot: "SHIRT", level: 1 }];
        armory({ "devi ra": { name: "Devi Ra", className: "Druid" } }, { gear });
        expect((await characterSheet("Devi Ra", "forever")).summary.itemLevel).toBe(63);
        _resetForTests();
        armory({ "devi ra": { name: "Devi Ra", className: "Druid" } }, { gear: [...gear, { slot: "LEGS", level: null }] });
        expect((await characterSheet("Devi Ra", "forever")).summary.itemLevel).toBeNull();
    });

    it("tells a wrong name from an armory that does not answer and one that is not set up", async () => {
        armory({});
        await expect(characterSheet("Devi Ra", "forever")).resolves.toMatchObject({ state: "not_found", gear: [], summary: null });
        for (const error of [{ status: 403 }, { status: null, message: "ECONNABORTED" }, null]) {
            armory({}, { error });
            await expect(characterSheet("Devi Ra", "forever")).resolves.toMatchObject({ state: "unavailable" });
        }
        mockBlizzard.mockReturnValue({ client: null, reason: "not_configured" });
        await expect(characterSheet("Devi Ra", "forever")).resolves.toMatchObject({ state: "not_configured", armoryUrl: "https://worldofwarcraft.blizzard.com/de-de/forever/eu/armory/character/Devi-Ra" });
    });

    it("is found without gear too, and follows the character's own realm", async () => {
        const client = armory({ brokk: { name: "Brokk", level: 70, className: "Shaman" } }, { gear: [] });
        const sheet = await characterSheet("Brokk", "tbc", { realm: "Die Aldor" });
        expect(sheet).toMatchObject({ state: "found", gear: [] });
        expect(client.getCharacterSummary).toHaveBeenCalledWith("Brokk", { realmSlug: "die-aldor" });
        await characterSheet("Brokk", "tbc", { realm: "Thunderstrike" });
        expect(client.getCharacterSummary).toHaveBeenLastCalledWith("Brokk");
    });
});

it("gear that did not come is no empty gear: asked again in the panel, but the character is known", async () => {
    const client = armory({ "devi re": { name: "Devi Re", level: 60, className: "Druid" } });
    client.getEquipment.mockImplementation(async () => { client.lastError = { status: 502 }; return null; });
    await expect(characterSheet("Devi Re", "forever")).resolves.toMatchObject({ state: "unavailable", gear: [] });
    await expect(checkArmory("Devi Re", DEVI)).resolves.toMatchObject({ state: "found", name: "Devi Re" });
});

describe("checkArmory", () => {
    it("refuses the link of another region: the same name is somebody else there", async () => {
        const client = armory({ "devi re": { name: "Devi Re", className: "Druid" } });
        expect((await checkArmory("https://worldofwarcraft.blizzard.com/en-us/forever/us/armory/character/devi-re", DEVI)).error).toContain("Region US");
        expect(client.getCharacterSummary).not.toHaveBeenCalled();
    });

    it("takes a link and answers the name as the game writes it", async () => {
        armory({ "devi re": { name: "Devi Rê", level: 60, className: "Druid", guild: "Pulse" } });
        await expect(checkArmory("https://worldofwarcraft.blizzard.com/de-de/forever/eu/armory/character/devi-re", DEVI)).resolves.toMatchObject({
            state: "found", name: "Devi Rê", realm: "", level: 60, className: "Druid", guild: "Pulse",
        });
    });

    it("names the realm only when it is another than the version's own", async () => {
        armory({ brokk: { name: "Brokk", realm: "Spineshatter", className: "Shaman" } });
        await expect(checkArmory("https://a.test/character/eu/x/spineshatter/brokk", BROKK)).resolves.toMatchObject({ realm: "Spineshatter" });
        await expect(checkArmory("https://a.test/character/eu/x/thunderstrike/brokk", { ...BROKK, realm: "Falsch" })).resolves.toMatchObject({ realm: "" });
        // a bare name stays on the character's realm
        await expect(checkArmory("brokk", { ...BROKK, realm: "Spineshatter" })).resolves.toMatchObject({ realm: "Spineshatter" });
    });

    it("refuses what names nobody, without asking", async () => {
        const client = armory({});
        expect((await checkArmory("https://a.test/foo", DEVI)).error).toContain("kein Charakter");
        expect(client.getCharacterSummary).not.toHaveBeenCalled();
    });
});

describe("armoryEdit", () => {
    it("is the edit of a found character of the same class, with its proof", async () => {
        armory({ "devi re": { name: "Devi Re", level: 60, guild: "Pulse", className: "Druid" } });
        await expect(armoryEdit("Devi Re", DEVI)).resolves.toEqual({ input: { name: "Devi Re", realm: "", source: "armory" }, armory: { level: 60, guild: "Pulse" } });
    });

    it("refuses another class, an unknown name, a silent armory and a broken link", async () => {
        armory({ "devi re": { name: "Devi Re", level: 60, className: "Mage" } });
        await expect(armoryEdit("Devi Re", DEVI)).resolves.toMatchObject({ status: 409, code: "other_class" });
        await expect(armoryEdit("Niemand Da", DEVI)).resolves.toMatchObject({ status: 404, code: "not_in_armory" });
        await expect(armoryEdit("https://a.test/foo", DEVI)).resolves.toMatchObject({ status: 400, code: "bad_name" });
        armory({}, { error: { status: 500 } });
        await expect(armoryEdit("Devi Ro", DEVI)).resolves.toMatchObject({ status: 503, code: "armory_unavailable" });
    });
});

it("realmSlug writes a realm the way the API wants it", () => {
    expect(realmSlug(" Die Aldor ")).toBe("die-aldor");
    expect(realmSlug("Blade's Edge")).toBe("blades-edge");
});
