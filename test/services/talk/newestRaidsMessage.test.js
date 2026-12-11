// The "Newest raids" message: heading, one line per raid (soonest first),
// channel links only through linkCheck, German and English, and its limits.
const { MessageFlags } = require("discord.js");
const { buildNewestRaidsMessage, payloadHash, MAX_LINES } = require("../../../src/services/talk/newestRaidsMessage");

const GUILD = "111111111111111111";
// Thu 17.12.2026 20:00 Berlin
const START = Math.floor(Date.UTC(2026, 11, 17, 19, 0) / 1000);
const raid = (over = {}) => ({
    id: "e1", guildId: GUILD, channelId: "c1", channelName: "kara-do", title: "Karazhan", startTime: START, ...over,
});
const ok = (gid, cid) => ({ state: "ok", url: `https://discord.com/channels/${gid}/${cid}` });
const texts = (payload) => payload.components[0].components.map((c) => c.content);
const linesOf = (payload) => (texts(payload)[1] || "").split("\n");

describe("services/talk/newestRaidsMessage", () => {
    it("builds a Components V2 message without pings", () => {
        const payload = buildNewestRaidsMessage([raid()], { channelInfo: ok });
        expect(payload.flags).toBe(MessageFlags.IsComponentsV2);
        expect(payload).toMatchObject({ content: "", embeds: [], allowedMentions: { parse: [] } });
        expect(payload.components).toHaveLength(1);
        expect(payload.components[0].components).toHaveLength(2);
    });

    it("writes heading and line in German", () => {
        const payload = buildNewestRaidsMessage([raid()], { lang: "de", channelInfo: ok });
        expect(texts(payload)[0]).toBe("### Neueste Raids");
        expect(linesOf(payload)).toEqual([
            `**Do 17.12.** · <t:${START}:t> · Karazhan · [#kara-do](https://discord.com/channels/${GUILD}/c1)`,
        ]);
    });

    it("writes heading and day in English", () => {
        const payload = buildNewestRaidsMessage([raid()], { lang: "en", channelInfo: ok });
        expect(texts(payload)[0]).toBe("### Newest raids");
        expect(linesOf(payload)[0]).toMatch(/^\*\*Thu 17\.12\.\*\* · /);
    });

    it("lists the soonest raid first and strips markdown from titles", () => {
        const payload = buildNewestRaidsMessage([
            raid({ id: "late", title: "Spät", startTime: START + 86400 }),
            raid({ id: "soon", title: "**Gruul** [x]", startTime: START }),
        ], { channelInfo: ok });
        const lines = linesOf(payload);
        expect(lines[0]).toContain("· Gruul x ·");
        expect(lines[1]).toContain("· Spät ·");
    });

    it("says channel missing for a deleted channel and shows the plain name when unknown", () => {
        const missing = buildNewestRaidsMessage([raid()], { channelInfo: () => ({ state: "missing", url: "" }) });
        expect(linesOf(missing)[0]).toMatch(/· Kanal fehlt$/);
        const unknown = buildNewestRaidsMessage([raid()], { lang: "en", channelInfo: () => ({ state: "unknown", url: "" }) });
        expect(linesOf(unknown)[0]).toMatch(/· #kara-do$/);
    });

    it("leaves out the channel part without channel, and names an untitled raid", () => {
        const payload = buildNewestRaidsMessage([raid({ channelId: "", title: "" })], { channelInfo: ok });
        expect(linesOf(payload)[0]).toBe(`**Do 17.12.** · <t:${START}:t> · Raid`);
    });

    it("shows only the heading without raids", () => {
        const payload = buildNewestRaidsMessage([], { channelInfo: ok });
        expect(texts(payload)).toEqual(["### Neueste Raids"]);
        expect(buildNewestRaidsMessage(undefined, { channelInfo: ok }).components[0].components).toHaveLength(1);
    });

    it("stops at the line limit and counts the rest", () => {
        const many = Array.from({ length: MAX_LINES + 3 }, (_, i) => raid({ id: `e${i}`, startTime: START + i * 60 }));
        const lines = linesOf(buildNewestRaidsMessage(many, { channelInfo: ok }));
        expect(lines).toHaveLength(MAX_LINES + 1);
        expect(lines[MAX_LINES]).toBe("-# +3 weitere");
        expect(linesOf(buildNewestRaidsMessage(many, { lang: "en", channelInfo: ok }))[MAX_LINES]).toBe("-# +3 more");
    });

    it("stays below Discord's 4000 characters with long titles", () => {
        const many = Array.from({ length: 20 }, (_, i) => raid({ id: `e${i}`, title: "X".repeat(300), startTime: START + i }));
        const payload = buildNewestRaidsMessage(many, { channelInfo: ok });
        const total = texts(payload).join("\n").length;
        expect(total).toBeLessThan(4000);
        const lines = linesOf(payload);
        expect(lines[lines.length - 1]).toMatch(/^-# \+\d+ weitere$/);
    });

    it("fingerprints payload and language", () => {
        const a = buildNewestRaidsMessage([raid()], { channelInfo: ok });
        const b = buildNewestRaidsMessage([raid({ title: "Gruul" })], { channelInfo: ok });
        expect(payloadHash(a, "de")).toBe(payloadHash(buildNewestRaidsMessage([raid()], { channelInfo: ok }), "de"));
        expect(payloadHash(a, "de")).not.toBe(payloadHash(b, "de"));
        expect(payloadHash(a, "de")).not.toBe(payloadHash(a, "en"));
    });
});
