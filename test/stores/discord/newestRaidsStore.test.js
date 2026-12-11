// The "Newest raids" record per channel: one entry per channel id, patches
// merge, broken files and fields normalised.
const fs = require("fs");
const { tempStoreFile } = require("../../helpers/tempStore");
const store = require("../../../src/stores/discord/newestRaidsStore");

const FILE = tempStoreFile("newest-raids.json");
const CHANNEL = "333333333333333333";
const GUILD = "444444444444444444";

describe("stores/discord/newestRaidsStore", () => {
    beforeAll(() => store.useFile(FILE));
    afterAll(() => store.useFile(null));
    beforeEach(() => {
        try {
            fs.unlinkSync(FILE);
        } catch { /* not there yet */ }
    });

    it("starts empty", () => {
        expect(store.listChannels()).toEqual([]);
        expect(store.getChannel(CHANNEL)).toBeNull();
    });

    it("creates a record with every field and merges later patches", () => {
        const created = store.setChannel(CHANNEL, { guildId: GUILD, since: 1000 });
        expect(created).toEqual({
            guildId: GUILD, channelId: CHANNEL, messageId: "", postedAt: 0, since: 1000,
            eventIds: [], shownIds: [], announced: {}, hash: "", error: "",
        });
        store.setChannel(CHANNEL, { messageId: "m1", postedAt: 2000, eventIds: ["e1"], shownIds: ["e1"], announced: { e1: 1500 } });
        expect(store.getChannel(CHANNEL)).toMatchObject({
            guildId: GUILD, since: 1000, messageId: "m1", postedAt: 2000, eventIds: ["e1"], shownIds: ["e1"], announced: { e1: 1500 },
        });
        expect(store.listChannels()).toHaveLength(1);
        expect(JSON.parse(fs.readFileSync(FILE, "utf8")).channels[CHANNEL].messageId).toBe("m1");
    });

    it("hands out copies, not the stored value", () => {
        store.setChannel(CHANNEL, { announced: { e1: 1 } });
        store.getChannel(CHANNEL).announced.e2 = 2;
        store.listChannels()[0].eventIds.push("x");
        expect(store.getChannel(CHANNEL)).toMatchObject({ announced: { e1: 1 }, eventIds: [] });
    });

    it("ignores a record without channel id", () => {
        expect(store.setChannel("  ", { guildId: GUILD })).toBeNull();
        expect(store.listChannels()).toEqual([]);
    });

    it("removes a record, and says whether there was one", () => {
        store.setChannel(CHANNEL, { guildId: GUILD });
        expect(store.removeChannel(CHANNEL)).toBe(true);
        expect(store.removeChannel(CHANNEL)).toBe(false);
        expect(store.getChannel(CHANNEL)).toBeNull();
    });

    it("cleans a hand-edited file", () => {
        fs.writeFileSync(FILE, JSON.stringify({ channels: {
            [CHANNEL]: { guildId: 4, postedAt: "abc", since: -5, eventIds: "e1", shownIds: "e1", announced: ["x"], error: null },
            "": { guildId: GUILD },
        } }));
        expect(store.listChannels()).toEqual([{
            guildId: "4", channelId: CHANNEL, messageId: "", postedAt: 0, since: 0,
            eventIds: [], shownIds: [], announced: {}, hash: "", error: "",
        }]);
        fs.writeFileSync(FILE, JSON.stringify({ channels: [] }));
        expect(store.listChannels()).toEqual([]);
    });
});
