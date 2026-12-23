// Which instance an upload and a raid stand for, and whether they fit.
jest.mock("../../../src/stores/events/eventStore", () => ({
    isOwnEventId: (id) => String(id).startsWith("eh-"),
    getEvent: jest.fn(() => null),
}));

const eventStore = require("../../../src/stores/events/eventStore");
const { sessionContents, eventContents, instanceFit } = require("../../../src/web/loot/inboxInstances");

describe("web/loot/inboxInstances", () => {
    beforeEach(() => eventStore.getEvent.mockReturnValue(null));

    it("reads the instance an upload reports, in the upload's game version", () => {
        expect(sessionContents({ instance: "The Barrow Deeps" }, "forever")).toEqual(["forever-barrow"]);
        expect(sessionContents({ instance: "Onyxia's Lair", gameVersion: "forever" })).toEqual(["forever-ony"]);
    });

    it("takes the raid from the items when only a continent or nothing is reported", () => {
        // 30242: a drop of Serpentshrine Cavern
        expect(sessionContents({ instance: "Outland", items: [{ itemId: 30242 }] }, "tbc")).toEqual(["ssc"]);
        expect(sessionContents({ items: [{ itemId: 30242 }] }, "tbc")).toEqual(["ssc"]);
        expect(sessionContents({ items: [{ itemId: 1 }] }, "tbc")).toEqual([]);
        expect(sessionContents(null)).toEqual([]);
    });

    it("prefers the instances an own event names over its title", () => {
        eventStore.getEvent.mockReturnValue({ instanceIds: ["forever-barrow"] });
        expect(eventContents("eh-1", "Onyxias Hort", "forever")).toEqual(["forever-barrow"]);
        eventStore.getEvent.mockReturnValue({ instanceIds: [] });
        expect(eventContents("eh-1", "Onyxias Hort 2", "forever")).toEqual(["forever-ony"]);
        expect(eventContents("123", "Barrow Deeps 3", "forever")).toEqual(["forever-barrow"]);
        expect(eventContents("123", "Raidabend", "forever")).toEqual([]);
    });

    it("fits on one shared instance and stays open when a side is unknown", () => {
        expect(instanceFit(["ssc"], ["tk", "ssc"])).toBe("yes");
        expect(instanceFit(["ssc"], ["kara"])).toBe("no");
        expect(instanceFit([], ["kara"])).toBe("unknown");
        expect(instanceFit(["ssc"], [])).toBe("unknown");
    });
});
