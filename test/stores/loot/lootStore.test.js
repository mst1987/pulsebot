// In-memory fs so the store never touches the repo disk.
jest.mock("fs", () => require("../../helpers/memoryFs").memoryFs());

// repairItemNames() runs the import-time Wowhead enrichment — mock the lookup
// so no test ever hits the network (id 100 resolves, everything else misses).
jest.mock("../../../src/utils/loot/wowhead", () => ({
    ...jest.requireActual("../../../src/utils/loot/wowhead"),
    lookupItem: jest.fn(async (id) => (Number(id) === 100
        ? { id: 100, name: "Thing", icon: "inv_thing", iconUrl: "https://wow.zamimg.com/images/wow/icons/large/inv_thing.jpg", quality: 4 }
        : null)),
}));

// The event "fe" is a WoW Forever raid (its stored version); every other row keeps the real lookup.
jest.mock("../../../src/services/versions/storedVersion", () => {
    const actual = jest.requireActual("../../../src/services/versions/storedVersion");
    return { ...actual, storedVersionOf: jest.fn((id) => (id === "fe" ? "forever" : actual.storedVersionOf(id))) };
});
// The live main version must never decide a row's table - a test switches it to Forever.
jest.mock("../../../src/services/versions/mainVersion", () => {
    const actual = jest.requireActual("../../../src/services/versions/mainVersion");
    return { ...actual, mainVersionFor: jest.fn(actual.mainVersionFor) };
});
const { mainVersionFor } = require("../../../src/services/versions/mainVersion");

const fs = require("fs");
const {
    addImport, listAll, itemsBetween, listByEvent, listByCharacter, eventsWithLoot, characters, setEventCategory, removeItems, clearEvent, repairItemNames,
    charLootPreview, rowsOfUpload, releaseItems,
} = require("../../../src/stores/loot/lootStore.js");

beforeEach(() => {
    fs.__store.clear();
});

const item = (over = {}) => ({
    source: "rclc", rawId: "r1", itemId: 100, itemName: "Thing",
    player: "Foo-Thunderstrike", character: "Foo", characterKey: "foo", realm: "Thunderstrike",
    response: "BIS", offspec: false, boss: "Boss", awardedAt: 1000, awardedBy: "ML",
    ...over,
});

describe("stores/loot/lootStore", () => {
    it("itemsBetween hands out the stored rows awarded in the window, undecorated", () => {
        addImport("e1", [item({ awardedAt: 1000 }), item({ rawId: "r2", awardedAt: 2000 }), item({ rawId: "r3", awardedAt: 0 })]);
        const rows = itemsBetween(1000, 2000);
        expect(rows.map((r) => r.rawId)).toEqual(["r1"]);
        expect(rows[0]).not.toHaveProperty("reason");
        expect(itemsBetween(1, 3000)).toHaveLength(2);
    });

    // A row imported before the alias table keeps the Anniversary re-issue's
    // id in its stored link — Wowhead does not know it, so it is served rewritten.
    it("serves a stored Anniversary re-issue link as the original Wowhead knows", () => {
        const row = item({ itemId: 281895, itemLink: "https://www.wowhead.com/tbc/item=281895" });
        expect(charLootPreview(row).itemLink).toBe("https://www.wowhead.com/tbc/item=37127");
        expect(charLootPreview(item({ itemLink: "" })).itemLink).toBe("");
    });

    // Reason, raid and tier are derived on every read rather than stored, so
    // rows imported before those tables existed profit from them too.
    describe("read-time enrichment", () => {
        it("adds the award reason to every row without touching the raw response", () => {
            addImport("e1", [item({ response: "Off Spec", offspec: true })]);
            expect(listByEvent("e1")[0]).toMatchObject({
                response: "Off Spec", reason: "offspec", reasonLabel: "Offspec", reasonTone: "offspec",
            });
        });

        it("resolves the raid and boss from the item id (30105 = SSC / Lady Vashj)", () => {
            addImport("e1", [item({ itemId: 30105, boss: "" })]);
            expect(listByEvent("e1")[0]).toMatchObject({ contentId: "ssc", boss: "Lady Vashj" });
        });

        it("leaves an unknown item without a raid rather than guessing", () => {
            addImport("e1", [item({ itemId: 100, boss: "" })]);
            expect(listByEvent("e1")[0]).toMatchObject({ contentId: "", boss: "" });
        });

        it("applies to listAll and listByCharacter the same way", () => {
            addImport("e1", [item({ itemId: 30105 })]);
            expect(listAll()[0].contentId).toBe("ssc");
            expect(listByCharacter("Foo")[0].reason).toBe("bis");
        });

        // RCLC files every Hyjal (Forever) drop under its last boss, "The Wild King";
        // Forever's table knows 278206 drops from Bandalar alone, so the read fixes it.
        it("reads a Forever event's rows with Forever's table and fixes a wrong exporter boss", () => {
            addImport("fe", [item({ itemId: 278206, boss: "The Wild King" })]);
            expect(listByEvent("fe")[0]).toMatchObject({ contentId: "forever-hyjal", boss: "Bandalar, Summit Guardian" });
            expect(listAll()[0]).toMatchObject({ contentId: "forever-hyjal", boss: "Bandalar, Summit Guardian" });
            expect(listByCharacter("Foo")[0].boss).toBe("Bandalar, Summit Guardian");
        });

        it("keeps a TBC event's rows on the TBC table", () => {
            addImport("e1", [item({ itemId: 30105, boss: "" }), item({ rawId: "r2", itemId: 278206, boss: "The Wild King" })]);
            const rows = listByEvent("e1");
            expect(rows[0]).toMatchObject({ contentId: "ssc", boss: "Lady Vashj" });
            expect(rows[1].contentId).not.toBe("forever-hyjal");
            expect(rows[1].boss).toBe("The Wild King");
        });

        // Every loot view files a row without a stored version under TBC
        // (characterVersions.eventVersion); the table must follow, even on a
        // server whose main version is now Forever.
        it("keeps a row without a stored version on TBC's table when the main version is Forever", () => {
            mainVersionFor.mockReturnValue("forever");
            try {
                addImport("old", [item({ itemId: 30105, boss: "" }), item({ rawId: "r2", itemId: 999999, instance: "Hyjal Summit", boss: "Rage Winterchill" })], { categoryId: "c-forever" });
                const rows = listByEvent("old");
                expect(rows.find((r) => r.itemId === 30105)).toMatchObject({ contentId: "ssc", boss: "Lady Vashj" });
                expect(rows.find((r) => r.itemId === 999999)).toMatchObject({ contentId: "hyjal", boss: "Rage Winterchill" });
                expect(listAll().every((r) => !r.contentId.startsWith("forever-"))).toBe(true);
            } finally {
                mainVersionFor.mockImplementation(jest.requireActual("../../../src/services/versions/mainVersion").mainVersionFor);
            }
        });

        it("carries the reason into the per-character preview items", () => {
            addImport("e1", [item({ response: "PvP" })]);
            expect(characters()[0].items[0]).toMatchObject({ reason: "pvp", reasonTone: "pvp" });
        });
    });

    describe("addImport", () => {
        it("stores items against an event and reports the added count", () => {
            const res = addImport("e1", [item(), item({ rawId: "r2", character: "Bar", characterKey: "bar" })], { categoryId: "cat1" });
            expect(res).toEqual({ added: 2, skipped: 0 });
            const stored = listByEvent("e1");
            expect(stored).toHaveLength(2);
            expect(stored[0]).toMatchObject({ eventId: "e1", categoryId: "cat1" });
            expect(stored[0].id).toMatch(/^[0-9a-f]{12}$/);
        });

        it("dedupes on (event, source, rawId) across re-imports", () => {
            addImport("e1", [item()]);
            const res = addImport("e1", [item(), item({ rawId: "r2" })]);
            expect(res).toEqual({ added: 1, skipped: 1 });
            expect(listByEvent("e1")).toHaveLength(2);
        });

        it("keeps the same rawId separate per event", () => {
            addImport("e1", [item()]);
            addImport("e2", [item()]);
            expect(listByEvent("e1")).toHaveLength(1);
            expect(listByEvent("e2")).toHaveLength(1);
        });

        it("ignores empty input and a blank event id", () => {
            expect(addImport("", [item()])).toEqual({ added: 0, skipped: 0 });
            expect(addImport("e1", [])).toEqual({ added: 0, skipped: 0 });
        });
    });

    describe("listByEvent", () => {
        it("returns loot newest-award first", () => {
            addImport("e1", [item({ rawId: "a", awardedAt: 100 }), item({ rawId: "b", awardedAt: 500 })]);
            expect(listByEvent("e1").map((i) => i.rawId)).toEqual(["b", "a"]);
        });
    });

    describe("listByCharacter", () => {
        it("matches case-insensitively across events", () => {
            addImport("e1", [item({ rawId: "a", character: "Foo", characterKey: "foo" })]);
            addImport("e2", [item({ rawId: "b", character: "Foo", characterKey: "foo" })]);
            expect(listByCharacter("FOO")).toHaveLength(2);
            expect(listByCharacter("nobody")).toHaveLength(0);
        });
    });

    describe("eventsWithLoot", () => {
        it("summarizes distinct events with counts and sources", () => {
            addImport("e1", [item({ rawId: "a", source: "rclc" }), item({ rawId: "b", source: "gargul" })]);
            addImport("e2", [item({ rawId: "c" })]);
            const events = eventsWithLoot();
            const e1 = events.find((e) => e.eventId === "e1");
            expect(e1.count).toBe(2);
            expect(e1.sources.sort()).toEqual(["gargul", "rclc"]);
        });

        it("reports the bucket's category, empty for a manual import without one", () => {
            addImport("e1", [item({ rawId: "a" })], { categoryId: "cat-pug" });
            addImport("manual-raid", [item({ rawId: "b" })]);
            const events = eventsWithLoot();
            expect(events.find((e) => e.eventId === "e1").categoryId).toBe("cat-pug");
            expect(events.find((e) => e.eventId === "manual-raid").categoryId).toBe("");
        });
    });

    describe("setEventCategory", () => {
        it("files every row of one bucket under a category and reports the count", () => {
            addImport("manual-raid", [item({ rawId: "a" }), item({ rawId: "b" })]);
            addImport("e2", [item({ rawId: "c" })], { categoryId: "cat-montag" });

            expect(setEventCategory("manual-raid", "cat-pug")).toBe(2);
            expect(listByEvent("manual-raid").map((i) => i.categoryId)).toEqual(["cat-pug", "cat-pug"]);
            // untouched — the assignment is per bucket, not global
            expect(listByEvent("e2")[0].categoryId).toBe("cat-montag");
            // and it is what the overviews group by from now on
            expect(characters().find((c) => c.key === "foo").categoryIds.sort()).toEqual(["cat-montag", "cat-pug"]);
        });

        it("clears the category again for an empty id", () => {
            addImport("e1", [item()], { categoryId: "cat-pug" });
            expect(setEventCategory("e1", "")).toBe(1);
            expect(listByEvent("e1")[0].categoryId).toBe("");
        });

        it("changes nothing when the category already matches or the event is unknown", () => {
            addImport("e1", [item()], { categoryId: "cat-pug" });
            expect(setEventCategory("e1", "cat-pug")).toBe(0);
            expect(setEventCategory("nope", "cat-pug")).toBe(0);
            expect(setEventCategory("", "cat-pug")).toBe(0);
        });

        it("persists the assignment", () => {
            addImport("manual-raid", [item()]);
            setEventCategory("manual-raid", "cat-pug");
            const written = JSON.parse(fs.__store.get([...fs.__store.keys()].find((k) => k.endsWith("loot.json"))));
            expect(written.items[0].categoryId).toBe("cat-pug");
        });
    });

    describe("characters", () => {
        it("aggregates loot per character, most first", () => {
            addImport("e1", [
                item({ rawId: "a", character: "Foo", characterKey: "foo" }),
                item({ rawId: "b", character: "Foo", characterKey: "foo" }),
                item({ rawId: "c", character: "Bar", characterKey: "bar" }),
            ], { eventLabel: "Raid A" });
            const chars = characters();
            expect(chars[0]).toMatchObject({ character: "Foo", count: 2 });
            expect(chars[1]).toMatchObject({ character: "Bar", count: 1 });
        });

        it("collects the distinct raid categories each character got loot in", () => {
            addImport("e1", [item({ rawId: "a", character: "Foo", characterKey: "foo" })], { categoryId: "cat-pug" });
            addImport("e2", [item({ rawId: "b", character: "Foo", characterKey: "foo" })], { categoryId: "cat-montag" });
            addImport("e1", [item({ rawId: "c", character: "Foo", characterKey: "foo" })], { categoryId: "cat-pug" }); // same category again — no duplicate
            const foo = characters().find((c) => c.key === "foo");
            expect(foo.count).toBe(3);
            expect(foo.categoryIds.sort()).toEqual(["cat-montag", "cat-pug"]);
        });

        it("leaves categoryIds empty for loot without a category (pure manual import)", () => {
            addImport("e1", [item({ rawId: "a", character: "Foo", characterKey: "foo" })]);
            expect(characters().find((c) => c.key === "foo").categoryIds).toEqual([]);
        });

        it("carries each character's items for the hover preview, newest award first", () => {
            addImport("e1", [
                item({ rawId: "a", character: "Foo", characterKey: "foo", itemId: 100, itemName: "Thing", response: "BiS", awardedAt: 100 }),
                item({ rawId: "b", character: "Foo", characterKey: "foo", itemId: 200, itemName: "Other", response: "Offspec", offspec: true, awardedAt: 500 }),
                item({ rawId: "c", character: "Bar", characterKey: "bar" }),
            ], { categoryId: "cat-pug", eventLabel: "Raid A" });
            const foo = characters().find((c) => c.key === "foo");
            expect(foo.items).toHaveLength(2);
            expect(foo.items[0]).toMatchObject({
                itemId: 200, itemName: "Other", response: "Offspec", offspec: true,
                categoryId: "cat-pug", eventLabel: "Raid A", awardedAt: 500,
            });
            expect(foo.items[1]).toMatchObject({ itemId: 100, response: "BiS", offspec: false });
            // the preview stays trimmed — no raw importer bookkeeping rides along
            expect(foo.items[0]).not.toHaveProperty("rawId");
            expect(foo.items[0]).not.toHaveProperty("player");
        });

        it("spans events in a character's item list and defaults the fields an export left out", () => {
            addImport("e1", [item({ rawId: "a", character: "Foo", characterKey: "foo", response: "", itemName: "" })], { categoryId: "cat-pug" });
            addImport("e2", [item({ rawId: "b", character: "Foo", characterKey: "foo" })], { categoryId: "cat-montag" });
            const foo = characters().find((c) => c.key === "foo");
            expect(foo.items).toHaveLength(2);
            expect(foo.items.map((i) => i.categoryId).sort()).toEqual(["cat-montag", "cat-pug"]);
            const bare = foo.items.find((i) => !i.itemName);
            expect(bare).toMatchObject({ itemName: "", itemIconUrl: "", itemLink: "", response: "", offspec: false });
        });
    });

    const idOf = (eventId, rawId) => listByEvent(eventId).find((r) => r.rawId === rawId).id;

    describe("removeItems", () => {
        it("removes exactly the rows whose id was given", () => {
            addImport("e1", [item({ rawId: "a" }), item({ rawId: "b" }), item({ rawId: "c" })]);
            expect(removeItems([idOf("e1", "a"), idOf("e1", "c")])).toBe(2);
            expect(listByEvent("e1").map((i) => i.rawId)).toEqual(["b"]);
        });

        it("takes a single id as well as a list", () => {
            addImport("e1", [item({ rawId: "a" })]);
            expect(removeItems(idOf("e1", "a"))).toBe(1);
            expect(listByEvent("e1")).toHaveLength(0);
        });

        it("leaves the other events' loot alone", () => {
            addImport("e1", [item({ rawId: "a" })]);
            addImport("e2", [item({ rawId: "b" })]);
            removeItems(idOf("e1", "a"));
            expect(listByEvent("e2")).toHaveLength(1);
        });

        it("reports 0 for unknown, empty or missing ids without writing", () => {
            addImport("e1", [item()]);
            fs.writeFileSync.mockClear();
            expect(removeItems(["nope"])).toBe(0);
            expect(removeItems([])).toBe(0);
            expect(removeItems([""])).toBe(0);
            expect(removeItems(undefined)).toBe(0);
            expect(fs.writeFileSync).not.toHaveBeenCalled();
            expect(listByEvent("e1")).toHaveLength(1);
        });

        it("persists the removal", () => {
            addImport("e1", [item({ rawId: "a" }), item({ rawId: "b" })]);
            removeItems(idOf("e1", "a"));
            const written = JSON.parse(fs.__store.get([...fs.__store.keys()].find((k) => k.endsWith("loot.json"))));
            expect(written.items.map((i) => i.rawId)).toEqual(["b"]);
        });

        // The sync tool re-sends the whole raid on every flush and an accepted
        // session appends by itself — a deletion has to outlive that.
        it("keeps a deleted row from coming back with the next import of the same raid", () => {
            addImport("e1", [item({ rawId: "a" }), item({ rawId: "b" })]);
            removeItems(idOf("e1", "a"));
            expect(addImport("e1", [item({ rawId: "a" }), item({ rawId: "b" }), item({ rawId: "c" })]))
                .toEqual({ added: 1, skipped: 2 });
            expect(listByEvent("e1").map((i) => i.rawId).sort()).toEqual(["b", "c"]);
        });

        it("blocks the deleted row in its own event only", () => {
            addImport("e1", [item({ rawId: "a" })]);
            removeItems(idOf("e1", "a"));
            expect(addImport("e2", [item({ rawId: "a" })])).toEqual({ added: 1, skipped: 0 });
        });

        it("remembers the deleted key once, also when it is deleted again", () => {
            addImport("e1", [item({ rawId: "a" })]);
            removeItems(idOf("e1", "a"));
            fs.__store.set([...fs.__store.keys()].find((k) => k.endsWith("loot.json")), JSON.stringify({
                items: [{ ...item({ rawId: "a" }), id: "x1", eventId: "e1" }], deleted: ["e1::rclc::a"],
            }));
            removeItems("x1");
            const written = JSON.parse(fs.__store.get([...fs.__store.keys()].find((k) => k.endsWith("loot.json"))));
            expect(written.deleted).toEqual(["e1::rclc::a"]);
        });

        it("reads a file from before the deleted list", () => {
            addImport("e1", [item({ rawId: "a" })]);
            const file = [...fs.__store.keys()].find((k) => k.endsWith("loot.json"));
            fs.__store.set(file, JSON.stringify({ items: JSON.parse(fs.__store.get(file)).items }));
            expect(listByEvent("e1")).toHaveLength(1);
            expect(removeItems(idOf("e1", "a"))).toBe(1);
            expect(JSON.parse(fs.__store.get(file)).deleted).toEqual(["e1::rclc::a"]);
        });
    });

    describe("clearEvent", () => {
        it("removes all loot for one event only", () => {
            addImport("e1", [item({ rawId: "a" })]);
            addImport("e2", [item({ rawId: "b" })]);
            expect(clearEvent("e1")).toBe(1);
            expect(listByEvent("e1")).toHaveLength(0);
            expect(listByEvent("e2")).toHaveLength(1);
        });

        // Clearing is a clean slate: importing the raid again brings back all
        // of it, also what was deleted row by row before.
        it("forgets the rows deleted one by one from the event, and only those", () => {
            addImport("e1", [item({ rawId: "a" }), item({ rawId: "b" })]);
            addImport("e2", [item({ rawId: "a" })]);
            removeItems(idOf("e1", "a"));
            removeItems(idOf("e2", "a"));
            expect(clearEvent("e1")).toBe(1);
            expect(addImport("e1", [item({ rawId: "a" }), item({ rawId: "b" })])).toEqual({ added: 2, skipped: 0 });
            expect(addImport("e2", [item({ rawId: "a" })])).toEqual({ added: 0, skipped: 1 });
        });
    });

    describe("repairItemNames", () => {
        it("backfills missing names/icons/qualities via Wowhead and persists them", async () => {
            addImport("e1", [item({ itemName: "" })]); // pre-enrichment row: id only
            expect(await repairItemNames()).toBe(1);
            const [row] = listByEvent("e1");
            expect(row.itemName).toBe("Thing");
            expect(row.itemIconUrl).toBe("https://wow.zamimg.com/images/wow/icons/large/inv_thing.jpg");
            expect(row.itemQuality).toBe(4);
            // persisted — a second run finds nothing left to repair
            expect(await repairItemNames()).toBe(0);
        });

        // Rows imported before the quality was stored have name and icon but no
        // colour to render the item name in — the backfill has to pick them up.
        it("backfills the quality alone on rows that already have name and icon", async () => {
            addImport("e1", [item()]); // name + icon-less legacy row, no quality
            expect(await repairItemNames()).toBe(1);
            expect(listByEvent("e1")[0].itemQuality).toBe(4);
        });

        it("leaves rows untouched when Wowhead does not know the id", async () => {
            addImport("e1", [item({ itemName: "", itemId: 999 })]);
            expect(await repairItemNames()).toBe(0);
            expect(listByEvent("e1")[0].itemName).toBe("");
        });
    });
});

// Loot of the active Discord server only (#919): a bucket without a raid keeps
// the server it was imported on, and the character list can be narrowed to rows.
describe("stores/loot/lootStore per server", () => {
    it("stores the import server only when one is given", () => {
        addImport("manual-a", [item()], { guildId: "gB" });
        addImport("manual-b", [item()]);
        expect(listByEvent("manual-a")[0].guildId).toBe("gB");
        expect(listByEvent("manual-b")[0]).not.toHaveProperty("guildId");
    });

    it("builds the character list from the rows handed in", () => {
        addImport("e1", [item(), item({ rawId: "r2", character: "Bar", characterKey: "bar" })]);
        const onlyBar = listAll().filter((it) => it.characterKey === "bar");
        expect(characters(onlyBar).map((c) => c.key)).toEqual(["bar"]);
        expect(characters().map((c) => c.key).sort()).toEqual(["bar", "foo"]);
    });

    describe("rowsOfUpload / releaseItems", () => {
        afterEach(() => jest.restoreAllMocks());

        it("finds the rows of one upload by its session id", () => {
            addImport("e1", [item()], { sessionId: "s1" });
            addImport("e1", [item({ rawId: "r2" })], { sessionId: "s2" });
            addImport("e1", [item({ rawId: "r3" })]);
            expect(rowsOfUpload({ sessionId: "s1", eventId: "e1" }).map((r) => r.rawId)).toEqual(["r1"]);
            expect(rowsOfUpload({ sessionId: "s1", eventId: "e2" })).toEqual([]);
            expect(rowsOfUpload(null)).toEqual([]);
        });

        it("finds older rows without a session id by the moment they were accepted or appended", () => {
            const clock = jest.spyOn(Date, "now");
            const at = (ms, rawId) => { clock.mockReturnValue(ms); addImport("e1", [item({ rawId })]); };
            at(100000, "first");
            at(147000, "second");
            at(200000, "appended");
            at(300000, "manual");
            const link = { sessionId: "s1", eventId: "e1", at: 100045, lastAppendedAt: 200010 };
            expect(rowsOfUpload(link).map((r) => r.rawId).sort()).toEqual(["appended", "first"]);
            expect(rowsOfUpload({ sessionId: "s2", eventId: "e1", at: 147037 }).map((r) => r.rawId)).toEqual(["second"]);
        });

        it("releases rows without remembering them as deleted", () => {
            addImport("e1", [item(), item({ rawId: "r2" })]);
            const [row] = listByEvent("e1").filter((r) => r.rawId === "r1");
            expect(releaseItems([row.id])).toBe(1);
            expect(releaseItems([row.id])).toBe(0);
            expect(listByEvent("e1").map((r) => r.rawId)).toEqual(["r2"]);
            expect(addImport("e1", [item()]).added).toBe(1);
        });
    });
});
