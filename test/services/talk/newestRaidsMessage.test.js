// The "Newest raids" message: heading, the three raids added last ordered by start
// (as text lines or as the drawn card with their channel links), no word about the
// older ones, channel links only through linkCheck, German and English.
const { MessageFlags } = require("discord.js");
const {
    buildNewestRaidsMessage, payloadHash, pickRaids, MAX_RAIDS, IMAGE_NAME,
} = require("../../../src/services/talk/newestRaidsMessage");

const GUILD = "111111111111111111";
// Thu 17.12.2026 20:00 Berlin
const START = Math.floor(Date.UTC(2026, 11, 17, 19, 0) / 1000);
const DAY = 86400;
const raid = (over = {}) => ({
    id: "e1", guildId: GUILD, channelId: "c1", channelName: "kara-do", title: "Karazhan", startTime: START, ...over,
});
const ok = (gid, cid) => ({ state: "ok", url: `https://discord.com/channels/${gid}/${cid}` });
const build = (raids, opts = {}) => buildNewestRaidsMessage(raids, { channelInfo: ok, ...opts });
const texts = (payload) => payload.components[0].components.map((c) => c.content);
const linesOf = (payload) => (texts(payload)[1] || "").split("\n");
const card = { covers: {}, leaders: {} };
// raid i starts on day i and was added at i: the higher, the later it starts and the newer it is
const many = (n) => Array.from({ length: n }, (_, i) => raid({
    id: `e${i}`, channelId: `c${i}`, channelName: `raid-${i}`, title: `Raid ${i}`, startTime: START + i * DAY, createdAt: 1000 + i,
}));

describe("services/talk/newestRaidsMessage", () => {
    it("builds a Components V2 message without pings", () => {
        const payload = build([raid()]);
        expect(payload.flags).toBe(MessageFlags.IsComponentsV2);
        expect(payload).toMatchObject({ content: "", embeds: [], allowedMentions: { parse: [] } });
        expect(payload.components).toHaveLength(1);
        expect(payload.components[0].components).toHaveLength(2);
        expect(payload.images).toBeUndefined();
    });

    it("writes heading and line in German", () => {
        const payload = build([raid()], { lang: "de" });
        expect(texts(payload)[0]).toBe("### Neueste Raids");
        expect(linesOf(payload)).toEqual([
            `**Do 17.12.** · <t:${START}:t> · Karazhan · [#kara-do](https://discord.com/channels/${GUILD}/c1)`,
        ]);
    });

    it("writes heading and day in English", () => {
        const payload = build([raid()], { lang: "en" });
        expect(texts(payload)[0]).toBe("### Newest raids");
        expect(linesOf(payload)[0]).toMatch(/^\*\*Thu 17\.12\.\*\* · /);
    });

    it("lists the soonest raid first and strips markdown from titles", () => {
        const payload = build([
            raid({ id: "late", title: "Spät", startTime: START + DAY, createdAt: 1 }),
            raid({ id: "soon", title: "**Gruul** [x]", startTime: START, createdAt: 2 }),
        ]);
        const lines = linesOf(payload);
        expect(lines[0]).toContain("· Gruul x ·");
        expect(lines[1]).toContain("· Spät ·");
    });

    it("picks the three raids added last and orders them by start", () => {
        const raids = [
            raid({ id: "old", startTime: START, createdAt: 1 }),
            raid({ id: "b", startTime: START + 3 * DAY, createdAt: 4 }),
            raid({ id: "a", startTime: START + 2 * DAY, createdAt: 3 }),
            raid({ id: "c", startTime: START + DAY, createdAt: 2 }),
        ];
        expect(pickRaids(raids).map((e) => e.id)).toEqual(["c", "a", "b"]);
        expect(pickRaids(undefined)).toEqual([]);
        // the same creation time: the sooner start wins the place
        const tie = [
            raid({ id: "a", startTime: START + 2 * DAY, createdAt: 8 }),
            raid({ id: "b", startTime: START + 3 * DAY, createdAt: 7 }),
            raid({ id: "x", startTime: START + DAY, createdAt: 5 }),
            raid({ id: "y", startTime: START, createdAt: 5 }),
        ];
        expect(pickRaids(tie).map((e) => e.id)).toEqual(["y", "a", "b"]);
    });

    it("says channel missing for a deleted channel and shows the plain name when unknown", () => {
        const missing = build([raid()], { channelInfo: () => ({ state: "missing", url: "" }) });
        expect(linesOf(missing)[0]).toMatch(/· Kanal fehlt$/);
        const unknown = build([raid()], { lang: "en", channelInfo: () => ({ state: "unknown", url: "" }) });
        expect(linesOf(unknown)[0]).toMatch(/· #kara-do$/);
    });

    it("leaves out the channel part without channel, and names an untitled raid", () => {
        const payload = build([raid({ channelId: "", title: "" })]);
        expect(linesOf(payload)[0]).toBe(`**Do 17.12.** · <t:${START}:t> · Raid`);
    });

    it("shows only the heading without raids, even with a card", () => {
        expect(texts(build([]))).toEqual(["### Neueste Raids"]);
        expect(build(undefined).components[0].components).toHaveLength(1);
        const empty = build([], { card });
        expect(empty.components[0].components).toHaveLength(1);
        expect(empty.images).toBeUndefined();
    });

    it("shows the three raids added last and says nothing about the others", () => {
        const lines = linesOf(build(many(MAX_RAIDS + 2)));
        expect(MAX_RAIDS).toBe(3);
        expect(lines).toHaveLength(3);
        expect(lines.map((l) => l.match(/Raid \d/)[0])).toEqual(["Raid 2", "Raid 3", "Raid 4"]);
        expect(lines.join("\n")).not.toMatch(/weitere|Web/);
        expect(linesOf(build(many(5), { lang: "en" })).join("\n")).not.toMatch(/more|web/);
    });

    it("stays below Discord's 4000 characters with long titles", () => {
        const long = Array.from({ length: 20 }, (_, i) => raid({ id: `e${i}`, title: "X".repeat(300), startTime: START + i }));
        const payload = build(long);
        expect(texts(payload).join("\n").length).toBeLessThan(4000);
    });

    describe("with the drawn card", () => {
        it("shows the picture of the three raids added last as alt text and their channel links, no footer", () => {
            const payload = build(many(5), { card });
            const parts = payload.components[0].components;
            expect(parts.map((c) => c.type)).toEqual([10, 12, 10]);
            const item = parts[1].items[0];
            expect(item.media.url).toBe(`attachment://${IMAGE_NAME}`);
            expect(item.description).toContain("Raid 2");
            expect(item.description).toContain("Raid 4");
            expect(item.description).not.toContain("Raid 1");
            expect(item.description.length).toBeLessThanOrEqual(1024);
            expect(parts[2].content).toBe([2, 3, 4].map((i) => `[#raid-${i}](https://discord.com/channels/${GUILD}/c${i})`).join(" · "));
            expect(payload.images).toEqual([{ name: IMAGE_NAME, svg: expect.stringMatching(/^<svg/) }]);
        });

        it("draws into the picture what the card brings (lead names)", () => {
            const payload = build([raid({ leaderId: "9" })], { card: { leaders: { e1: "Hraker" } } });
            expect(payload.images[0].svg).toContain("Hraker");
            expect(payload.components[0].components[1].items[0].description).toContain("Hraker");
        });
    });

    it("fingerprints payload, picture and language", () => {
        const a = build([raid()]);
        const b = build([raid({ title: "Gruul" })]);
        expect(payloadHash(a, "de")).toBe(payloadHash(build([raid()]), "de"));
        expect(payloadHash(a, "de")).not.toBe(payloadHash(b, "de"));
        expect(payloadHash(a, "de")).not.toBe(payloadHash(a, "en"));
        const filled = build([raid({ size: 10, counts: 2 })], { card });
        const fuller = build([raid({ size: 10, counts: 6 })], { card });
        expect(payloadHash(filled, "de")).not.toBe(payloadHash(fuller, "de"));
    });
});
