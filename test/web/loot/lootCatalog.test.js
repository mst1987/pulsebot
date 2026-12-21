// The Gear Finder upload (Forever's icons): none unless a test hands one out.
jest.mock("../../../src/stores/loot/foreverItemsStore", () => ({ itemById: jest.fn(() => null) }));

const foreverItemsStore = require("../../../src/stores/loot/foreverItemsStore");
const { lootCatalog, itemsForContent, suggestedContents, foreverItemsForContent, foreverIconUrl } = require("../../../src/web/loot/lootCatalog");
const { CONTENTS, RAID_LOOT } = require("../../../src/config/data/tbcContent");

/** The bosses of one raid in the order the pick list offers them. */
function bossSequence(contentId) {
    const bosses = [];
    for (const it of itemsForContent(contentId)) if (!bosses.includes(it.boss)) bosses.push(it.boss);
    return bosses;
}

describe("web/loot/lootCatalog", () => {
    describe("itemsForContent", () => {
        it("lists every drop of a raid, named and with an icon", () => {
            const items = itemsForContent("ssc");
            const ids = new Set(Object.values(RAID_LOOT.ssc).flat());
            expect(items).toHaveLength(ids.size);
            for (const it of items) expect(ids.has(it.id)).toBe(true);
            // One of Leotheras' drops, as the picker renders it.
            const fang = items.find((it) => it.id === 30095);
            expect(fang).toMatchObject({ name: "Fang of the Leviathan", boss: "Leotheras the Blind", quality: 4 });
            expect(fang.iconUrl).toMatch(/^https:\/\/wow\.zamimg\.com\//);
            expect(fang.itemLink).toContain("item=30095");
        });

        it("puts the encounters first and Trash/nameless drops last", () => {
            const bosses = bossSequence("kara");
            expect(bosses[0]).not.toBe("Trash");
            expect(bosses[bosses.length - 1]).toBe("Trash");
        });

        // The whole point of the pick list: it is read by someone who walked the
        // instance an hour ago, so it has to run in the raid's own order.
        it("lists the bosses in the order the raid meets them, not alphabetically", () => {
            expect(bossSequence("bt")).toEqual([
                "High Warlord Naj'entus", "Supremus", "Shade of Akama", "Teron Gorefiend",
                "Reliquary of the Lost", "Gurtogg Bloodboil", "Mother Shahraz",
                "The Illidari Council", "Illidan Stormrage", "Trash",
            ]);
            expect(bossSequence("hyjal")).toEqual([
                "Rage Winterchill", "Anetheron", "Kaz'rogal", "Azgalor", "Archimonde", "Trash",
            ]);
            // Zul'Aman's timed-run chest is no encounter: it goes after the last
            // boss, ahead of the trash and the nameless bucket.
            expect(bossSequence("za")).toEqual([
                "Nalorakk", "Akil'zon", "Jan'alai", "Halazzi", "Hex Lord Malacrass", "Zul'jin",
                "Timed Chest", "Trash", "",
            ]);
        });

        it("keeps Karazhan's opera bosses under their event and the rares at the end", () => {
            const bosses = bossSequence("kara");
            const at = (name) => bosses.indexOf(name);
            expect(at("Opera Event")).toBeLessThan(at("The Wizard of Oz"));
            expect(at("Romulo and Julianne")).toBeLessThan(at("The Curator"));
            expect(at("Prince Malchezaar")).toBeLessThan(at("Nightbane"));
            // The three rare trash spawns come after every real encounter.
            expect(at("Nightbane")).toBeLessThan(at("Hyakiss the Lurker"));
            expect(at("Rokad the Ravager")).toBeLessThan(at("Trash"));
        });

        it("sorts one boss's own drops by name", () => {
            const names = itemsForContent("mag").map((it) => it.name);
            expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
        });

        it("is empty for a raid the table doesn't know", () => {
            expect(itemsForContent("naxx")).toEqual([]);
            expect(itemsForContent("")).toEqual([]);
        });
    });

    describe("lootCatalog", () => {
        it("covers every content, in CONTENTS order, with its tier label", () => {
            const cat = lootCatalog();
            expect(cat.map((c) => c.id)).toEqual(CONTENTS.map((c) => c.id));
            expect(cat.find((c) => c.id === "swp")).toMatchObject({ tier: "t65", tierLabel: "Sunwell" });
            for (const c of cat) expect(c.items.length).toBeGreaterThan(0);
        });

        it("names every item it offers", () => {
            // A picker entry with no name is unusable — it would read "Item
            // 30095" and be unfindable by search.
            const unnamed = lootCatalog().flatMap((c) => c.items).filter((it) => /^Item \d+$/.test(it.name));
            expect(unnamed).toEqual([]);
        });
    });

    describe("suggestedContents", () => {
        it("takes the raids from the loot already stored for the event", () => {
            const items = [{ contentId: "tk" }, { contentId: "ssc" }, { contentId: "" }];
            // In CONTENTS order, not in the order the rows happened to arrive.
            expect(suggestedContents({ title: "Hyjal", items })).toEqual(["ssc", "tk"]);
        });

        it("falls back to the event title when no loot is stored yet", () => {
            expect(suggestedContents({ title: "SSC/TK Donnerstag", items: [] })).toEqual(["ssc", "tk"]);
        });

        it("suggests nothing when neither says anything", () => {
            expect(suggestedContents({ title: "Raidabend", items: [] })).toEqual([]);
            expect(suggestedContents()).toEqual([]);
        });

        it("suggests Forever raids for a Forever event, in the catalog's order", () => {
            const items = [{ contentId: "forever-ony" }, { contentId: "forever-barrow" }, { contentId: "ssc" }];
            expect(suggestedContents({ items, versionId: "forever" })).toEqual(["forever-barrow", "forever-ony"]);
            expect(suggestedContents({ title: "Barrow Deeps Donnerstag", items: [], versionId: "forever" })).toEqual(["forever-barrow"]);
        });
    });

    describe("WoW Forever", () => {
        it("has its own catalog: only Forever raids, never a TBC item", () => {
            const catalog = lootCatalog("forever");
            expect(catalog.map((c) => c.id)).toEqual(["forever-barrow", "forever-hyjal", "forever-ony"]);
            const tbcIds = new Set(Object.values(RAID_LOOT).flatMap((bosses) => Object.values(bosses).flat()));
            for (const raid of catalog) for (const it of raid.items) expect(tbcIds.has(it.id)).toBe(false);
            // TBC keeps its own catalog
            expect(lootCatalog("tbc").map((c) => c.id)).toEqual(lootCatalog().map((c) => c.id));
            expect(lootCatalog("tbc").some((c) => c.id.startsWith("forever-"))).toBe(false);
        });

        it("lists the bosses in kill order with Trash and unknown drops last", () => {
            const bosses = [];
            for (const it of foreverItemsForContent("forever-barrow")) if (!bosses.includes(it.boss)) bosses.push(it.boss);
            expect(bosses[0]).toBe("Chillhowl");
            expect(bosses.slice(-2)).toEqual(["Trash", ""]);
        });

        it("links Forever's Wowhead and has no icon without a Gear Finder upload", () => {
            const it = foreverItemsForContent("forever-ony").find((x) => x.boss === "Onyxia");
            expect(it.itemLink).toBe(`https://www.wowhead.com/forever/item=${it.id}`);
            expect(it.iconUrl).toBe("");
            expect(foreverIconUrl(it.id)).toBe("");
        });

        it("takes the icon from the Gear Finder upload when the item is in it", () => {
            foreverItemsStore.itemById.mockImplementation((id) => (Number(id) === 278206 ? { id: 278206, icon: "inv_sword_01" } : null));
            const it = foreverItemsForContent("forever-hyjal").find((x) => x.id === 278206);
            expect(it.iconUrl).toBe("https://wow.zamimg.com/images/wow/icons/large/inv_sword_01.jpg");
            foreverItemsStore.itemById.mockImplementation(() => null);
        });
    });
});
