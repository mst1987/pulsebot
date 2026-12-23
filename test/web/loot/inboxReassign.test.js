// Taking back an assignment of the Addon-Inbox, on the real stores.
jest.mock("../../../src/web/loot/inboxRaids", () => ({ decideUpload: jest.fn() }));

const { decideUpload } = require("../../../src/web/loot/inboxRaids");
const { reassignUpload } = require("../../../src/web/loot/inboxReassign");
const inbox = require("../../../src/stores/loot/lootInboxStore");
const lootStore = require("../../../src/stores/loot/lootStore");
const { tempStoreFile } = require("../../helpers/tempStore");

const item = (rawId, character) => ({
    source: "gargul", rawId, itemId: 30242, itemName: "Ring", character, characterKey: character.toLowerCase(), awardedAt: 1790000000000,
});
const SUGGESTED = { eventId: "ev2", eventLabel: "Barrow Deeps", guildId: "gA", matched: 2, total: 2, startTime: 1 };

/** Two uploads of one evening, both accepted into the raid "ev1". */
function accept(sessionId, items) {
    const { entry } = inbox.upsertPending({ sessionId, startedAt: 5, instance: "The Barrow Deeps", items }, {
        gameVersion: "forever", realm: "Everlook", reporter: "Gemli", waiting: true, servers: ["gA"], match: null,
    });
    lootStore.addImport("ev1", entry.items, { eventLabel: "Onyxias Hort", categoryId: "c1", guildId: "gA", sessionId });
    inbox.resolvePending(entry.id, "accepted", { eventId: "ev1", eventLabel: "Onyxias Hort", categoryId: "c1", guildId: "gA" });
}

beforeEach(() => {
    inbox.useFile(tempStoreFile("inbox.json"));
    lootStore.useFile(tempStoreFile("loot.json"));
    decideUpload.mockReset().mockResolvedValue({ waiting: false, servers: [], match: { ambiguous: false, suggested: SUGGESTED, candidates: [SUGGESTED], best: "ev2" } });
});
afterAll(() => { for (const s of [inbox, lootStore]) s.useFile(null); });

describe("web/loot/inboxReassign", () => {
    it("moves only this upload's loot back into the inbox", async () => {
        accept("s1", [item("r1", "Arthas"), item("r2", "Jaina")]);
        accept("s2", [item("r3", "Thrall")]);
        const result = await reassignUpload("s1", "gA");
        expect(result).toMatchObject({ eventId: "ev1", eventLabel: "Onyxias Hort", moved: 2, missing: 0 });

        const [card] = inbox.listPending();
        expect(card).toMatchObject({
            id: result.id, sessionId: "s1", waiting: true, servers: ["gA"], instance: "The Barrow Deeps",
            realm: "Everlook", reporter: "Gemli", gameVersion: "forever", itemCount: 2,
            reopenedFrom: { eventId: "ev1", eventLabel: "Onyxias Hort" },
        });
        // the orga decides now, whatever the match says
        expect(card.match.suggested).toBeNull();
        expect(card.items[0]).not.toHaveProperty("eventId");
        expect(lootStore.listByEvent("ev1").map((r) => r.rawId)).toEqual(["r3"]);
        expect(inbox.resolutionFor("s1")).toBeNull();
        expect(inbox.resolutionFor("s2").action).toBe("accepted");
    });

    it("lets the loot return to the same raid afterwards", async () => {
        accept("s1", [item("r1", "Arthas")]);
        await reassignUpload("s1", "gA");
        const [card] = inbox.listPending();
        expect(lootStore.addImport("ev1", card.items, { sessionId: "s1" }).added).toBe(1);
    });

    it("counts rows that were deleted from the raid meanwhile", async () => {
        accept("s1", [item("r1", "Arthas"), item("r2", "Jaina")]);
        lootStore.removeItems([lootStore.listByEvent("ev1")[0].id]);
        expect(await reassignUpload("s1", "gA")).toMatchObject({ moved: 1, missing: 1 });
    });

    it("only drops the link when none of the rows are left", async () => {
        accept("s1", [item("r1", "Arthas")]);
        lootStore.removeItems(lootStore.listByEvent("ev1").map((r) => r.id));
        expect(await reassignUpload("s1", "gA")).toMatchObject({ id: "", moved: 0, missing: 1 });
        expect(inbox.listPending()).toEqual([]);
        expect(inbox.resolutionFor("s1")).toBeNull();
    });

    it("answers null for an upload that is not assigned, also when that happens meanwhile", async () => {
        expect(await reassignUpload("nope", "gA")).toBeNull();
        accept("s1", [item("r1", "Arthas")]);
        decideUpload.mockImplementation(async () => {
            inbox.unlinkEvent("ev1");
            return { waiting: true, servers: [], match: { candidates: [] } };
        });
        expect(await reassignUpload("s1", "gA")).toBeNull();
        expect(lootStore.listByEvent("ev1")).toHaveLength(1);
    });
});
