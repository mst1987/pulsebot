// The "Newest raids" message: heading, the three soonest raids (as text lines or
// as the drawn card with their channel links), the footer "+n more until <day> ·
// All raids on the web", channel links only through linkCheck, German and English.
const { MessageFlags } = require("discord.js");
const {
    buildNewestRaidsMessage, payloadHash, sortRaids, MAX_RAIDS, IMAGE_NAME, WEB_PATH,
} = require("../../../src/services/talk/newestRaidsMessage");

const GUILD = "111111111111111111";
// Thu 17.12.2026 20:00 Berlin
const START = Math.floor(Date.UTC(2026, 11, 17, 19, 0) / 1000);
const DAY = 86400;
const WEB = "https://pulse.example/signups";
const raid = (over = {}) => ({
    id: "e1", guildId: GUILD, channelId: "c1", channelName: "kara-do", title: "Karazhan", startTime: START, ...over,
});
const ok = (gid, cid) => ({ state: "ok", url: `https://discord.com/channels/${gid}/${cid}` });
const build = (raids, opts = {}) => buildNewestRaidsMessage(raids, { channelInfo: ok, webUrl: "", ...opts });
const texts = (payload) => payload.components[0].components.map((c) => c.content);
const linesOf = (payload) => (texts(payload)[1] || "").split("\n");
const card = { covers: {}, leaders: {} };
const many = (n) => Array.from({ length: n }, (_, i) => raid({ id: `e${i}`, channelId: `c${i}`, channelName: `raid-${i}`, title: `Raid ${i}`, startTime: START + i * DAY }));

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
            raid({ id: "late", title: "Spät", startTime: START + DAY }),
            raid({ id: "soon", title: "**Gruul** [x]", startTime: START }),
        ]);
        const lines = linesOf(payload);
        expect(lines[0]).toContain("· Gruul x ·");
        expect(lines[1]).toContain("· Spät ·");
        expect(sortRaids([{ startTime: 3 }, { startTime: 1 }]).map((e) => e.startTime)).toEqual([1, 3]);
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

    it("shows three raids and counts the rest until the last one's day", () => {
        const lines = linesOf(build(many(MAX_RAIDS + 2)));
        expect(MAX_RAIDS).toBe(3);
        expect(lines).toHaveLength(4);
        expect(lines[2]).toContain("Raid 2");
        expect(lines[3]).toBe("-# +2 weitere bis Mo 21.12.");
        expect(linesOf(build(many(5), { lang: "en" }))[3]).toBe("-# +2 more until Mon 21.12.");
    });

    it("links all raids on the web in the footer, and leaves the link out without a web address", () => {
        expect(linesOf(build([raid()], { webUrl: WEB }))[1]).toBe(`-# [Alle Raids im Web](${WEB})`);
        expect(linesOf(build(many(4), { lang: "en", webUrl: WEB }))[3])
            .toBe(`-# +1 more until Sun 20.12. · [All raids on the web](${WEB})`);
        expect(linesOf(build([raid()], { webUrl: "" }))).toHaveLength(1);
        expect(WEB_PATH).toBe("/signups");
    });

    it("stays below Discord's 4000 characters with long titles", () => {
        const long = Array.from({ length: 20 }, (_, i) => raid({ id: `e${i}`, title: "X".repeat(300), startTime: START + i }));
        const payload = build(long, { webUrl: WEB });
        expect(texts(payload).join("\n").length).toBeLessThan(4000);
    });

    describe("with the drawn card", () => {
        it("shows the picture with the raids as alt text, the channel links and the footer below a line", () => {
            const payload = build(many(5), { card, webUrl: WEB });
            const parts = payload.components[0].components;
            expect(parts.map((c) => c.type)).toEqual([10, 12, 10, 14, 10]);
            const item = parts[1].items[0];
            expect(item.media.url).toBe(`attachment://${IMAGE_NAME}`);
            expect(item.description).toContain("Raid 0");
            expect(item.description).toContain("Raid 2");
            expect(item.description).not.toContain("Raid 3");
            expect(item.description.length).toBeLessThanOrEqual(1024);
            expect(parts[2].content).toBe([0, 1, 2].map((i) => `[#raid-${i}](https://discord.com/channels/${GUILD}/c${i})`).join(" · "));
            expect(parts[4].content).toBe(`-# +2 weitere bis Mo 21.12. · [Alle Raids im Web](${WEB})`);
            expect(payload.images).toEqual([{ name: IMAGE_NAME, svg: expect.stringMatching(/^<svg/) }]);
        });

        it("has no footer line with three raids and no web address", () => {
            const parts = build(many(3), { card }).components[0].components;
            expect(parts.map((c) => c.type)).toEqual([10, 12, 10]);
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
