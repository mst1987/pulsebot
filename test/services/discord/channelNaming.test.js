// #285: which name and design a new event channel gets — the previous event
// channel of the category, the stored schema, or the default one — and that
// the result always says so.
jest.mock("../../../src/services/discord/discord", () => ({ listAllChannels: jest.fn(() => []), resolveUserNames: jest.fn(async () => ({})) }));
jest.mock("../../../src/stores/discord/channelArchiveStore", () => ({ getChannelConfig: jest.fn(() => ({ schemas: {} })) }));
jest.mock("../../../src/stores/events/eventStore", () => ({
    isOwnEventId: (id) => String(id).startsWith("eh-"),
    getEvent: jest.fn(() => null),
}));
jest.mock("../../../src/services/events/raidEventGroups", () => ({ loadEventGroups: jest.fn(), eventLookbackSince: jest.fn(() => 1) }));
jest.mock("../../../src/services/events/overview/raidListing", () => ({
    raidContentIds: ({ title }) => ({ contentIds: /hyjal/i.test(title || "") ? ["hyjal", "bt"] : /ssc/i.test(title || "") ? ["ssc", "tk"] : [] }),
}));

const discord = require("../../../src/services/discord/discord");
const eventStore = require("../../../src/stores/events/eventStore");
const archiveStore = require("../../../src/stores/discord/channelArchiveStore");
const { loadEventGroups } = require("../../../src/services/events/raidEventGroups");
const naming = require("../../../src/services/discord/channelNaming");

const CAT = "cat-mi";
// Berlin 19:30 on a day
const at = (y, m, d) => Date.UTC(y, m - 1, d, 17, 30) / 1000;

const CHANNELS = [
    { id: "c1", name: "🔥・mi-09-09-ssc-tk", parentId: CAT },
    { id: "c2", name: "🔥・mi-16-09-ssc-tk", parentId: CAT },
    { id: "c3", name: "⚔┃do-17-09-hyjal-bt", parentId: CAT },
    { id: "c9", name: "mi-16-09-kara", parentId: "cat-other" },
    { id: "tpl", name: "vorlage", parentId: CAT },
];
const EVENTS = [
    { id: "1", title: "SSC + TK", channelId: "c1", channelName: "🔥・mi-09-09-ssc-tk", startTime: at(2026, 9, 9) },
    { id: "eh-2", title: "Mittwoch", instanceIds: ["ssc", "tk"], channelId: "c2", startTime: at(2026, 9, 16) },
    { id: "3", title: "Hyjal + BT", channelId: "c3", startTime: at(2026, 9, 17) },
    { id: "9", title: "Kara", channelId: "c9", startTime: at(2026, 9, 18) },
    { id: "gone", title: "SSC", channelId: "deleted", startTime: at(2026, 9, 20) },
];
const ctxFor = (over = {}) => naming.namingContext({ events: EVENTS, channels: CHANNELS, schemas: {}, categoryId: CAT, ...over });

beforeEach(() => {
    jest.clearAllMocks();
    discord.listAllChannels.mockReturnValue(CHANNELS);
    archiveStore.getChannelConfig.mockReturnValue({ schemas: {} });
    loadEventGroups.mockResolvedValue({ groups: [{ categoryId: CAT, events: EVENTS.slice(0, 3) }, { categoryId: "cat-other", events: [EVENTS[3]] }] });
});

describe("services/discord/channelNaming — several raids of one day", () => {
    const TAKEN = { id: "c4", name: "🔥・mi-23-09-ssc-tk", parentId: CAT };
    const derive = (over = {}) => naming.deriveChannelName({
        guildId: "g1", categoryId: CAT, date: "2026-09-23", instanceIds: ["ssc", "tk"], unique: true, leaderId: "l1", ...over,
    });
    beforeEach(() => {
        eventStore.getEvent.mockReturnValue(null);
        discord.resolveUserNames.mockResolvedValue({ l1: "Devihra | Tank" });
    });

    it("leaves a free name alone and asks nobody for a leader's name", async () => {
        expect(await derive()).toMatchObject({ name: "🔥・mi-23-09-ssc-tk", baseName: "🔥・mi-23-09-ssc-tk", channelSuffix: "" });
        discord.listAllChannels.mockReturnValue([...CHANNELS, { ...TAKEN, parentId: "cat-other" }]);
        expect((await derive()).channelSuffix).toBe("");
        expect(discord.resolveUserNames).not.toHaveBeenCalled();
    });

    it("puts the leader behind a taken one and says why", async () => {
        discord.listAllChannels.mockReturnValue([...CHANNELS, TAKEN]);
        const result = await derive();
        expect(result).toMatchObject({ name: "🔥・mi-23-09-ssc-tk-devihra", baseName: "🔥・mi-23-09-ssc-tk", channelSuffix: "devihra" });
        expect(result.detail).toBe("Datum 16-09 → 23-09; #🔥・mi-23-09-ssc-tk gibt es schon, daher „devihra“ dahinter");
        // only asked for, and only for a day
        expect((await derive({ unique: false })).name).toBe("🔥・mi-23-09-ssc-tk");
        expect((await derive({ date: "" })).channelSuffix).toBe("");
        // the channel being renamed does not stand in its own way
        expect((await derive({ excludeChannelId: "c4" })).channelSuffix).toBe("");
    });

    it("counts when the leader has one too or is unknown", async () => {
        discord.listAllChannels.mockReturnValue([...CHANNELS, TAKEN, { id: "c5", name: "🔥・mi-23-09-ssc-tk-devihra", parentId: CAT }]);
        expect((await derive()).name).toBe("🔥・mi-23-09-ssc-tk-devihra-2");
        discord.resolveUserNames.mockRejectedValueOnce(new Error("offline"));
        expect((await derive()).name).toBe("🔥・mi-23-09-ssc-tk-2");
        expect((await derive({ leaderId: "" })).name).toBe("🔥・mi-23-09-ssc-tk-2");
    });

    it("does not hand the suffix on to the next date", async () => {
        discord.listAllChannels.mockReturnValue(CHANNELS.map((c) => (c.id === "c2" ? { ...c, name: `${c.name}-devihra` } : c)));
        eventStore.getEvent.mockReturnValue({ channelSuffix: "devihra" });
        expect(await derive()).toMatchObject({ name: "🔥・mi-23-09-ssc-tk", label: "abgeleitet aus #🔥・mi-16-09-ssc-tk-devihra" });
    });

    it("looks the suffix up for raw event rows, too (renaming by schema)", () => {
        eventStore.getEvent.mockReturnValue({ channelSuffix: "devihra" });
        const channels = CHANNELS.map((c) => (c.id === "c2" ? { ...c, name: `${c.name}-devihra` } : c));
        expect(naming.describeResult(ctxFor({ channels, raid: "ssc-tk" }), "2026-09-23", "ssc-tk").name).toBe("🔥・mi-23-09-ssc-tk");
    });

    it("frees a name that was changed afterwards within its category", async () => {
        const free = (over = {}) => naming.freeChannelName({ guildId: "g1", name: "mi-16-09-kara", parentId: "cat-other", leaderId: "l1", ...over });
        expect(await free()).toEqual({ name: "mi-16-09-kara-devihra", suffix: "devihra" });
        expect(await free({ parentId: CAT })).toEqual({ name: "mi-16-09-kara", suffix: "" });
        discord.listAllChannels.mockImplementationOnce(() => { throw new Error("offline"); });
        expect(await free()).toEqual({ name: "mi-16-09-kara", suffix: "" });
    });

    it("keeps a long name within Discord's limit", () => {
        const long = "a".repeat(100);
        const { name, suffix } = naming.freeName(long, new Set([long]), "Devihra");
        expect([name.length, suffix]).toEqual([100, "devihra"]);
        expect(naming.withoutSuffix("devihra", "devihra")).toBe("devihra");
        expect(naming.withoutSuffix("mi-kara-devihra", "")).toBe("mi-kara-devihra");
    });
});

describe("services/discord/channelNaming — namingContext", () => {
    it("names after the latest event channel with the same raid, and copies it", () => {
        const ctx = ctxFor({ raid: "ssc-tk" });
        expect(ctx).toMatchObject({ source: "previous", fromChannel: "🔥・mi-16-09-ssc-tk", templateChannelId: "c2" });
        const result = naming.describeResult(ctx, "2026-09-23", "ssc-tk");
        expect(result).toMatchObject({
            name: "🔥・mi-23-09-ssc-tk",
            label: "abgeleitet aus #🔥・mi-16-09-ssc-tk",
            detail: "Datum 16-09 → 23-09",
            design: "Rechte und Thema von #🔥・mi-16-09-ssc-tk",
            placement: { afterChannelId: "c3" }, // behind 17-09, the latest earlier date
        });
        expect(naming.namingLine(result)).toBe("abgeleitet aus #🔥・mi-16-09-ssc-tk (Datum 16-09 → 23-09)");
    });

    it("does not care what the category is called (#744): a rename names nothing anew and duplicates nothing", () => {
        const before = ctxFor({ raid: "ssc-tk", events: EVENTS.map((e) => ({ ...e, categoryId: CAT, categoryName: "TBC Mittwoch" })) });
        const after = ctxFor({ raid: "ssc-tk", events: EVENTS.map((e) => ({ ...e, categoryId: CAT, categoryName: "Forever Mittwoch" })) });
        expect(naming.describeResult(after, "2026-09-23", "ssc-tk")).toEqual(naming.describeResult(before, "2026-09-23", "ssc-tk"));
        // the next channel is derived from the previous one, never from the category's name
        expect(naming.describeResult(after, "2026-09-23", "ssc-tk").name).not.toMatch(/forever|tbc/i);
        // quick-create skips a name that exists, so the existing channels are neither renamed nor made twice
        const { planChannels } = require("../../../src/utils/channelNames");
        const plan = planChannels({
            from: "2026-09-16", count: 2, interval: "weekly", existingNames: CHANNELS.map((c) => c.name),
            render: (day) => naming.describeResult(after, day, "ssc-tk").name,
        });
        expect(plan).toEqual([
            { date: "2026-09-16", name: "🔥・mi-16-09-ssc-tk", exists: true },
            { date: "2026-09-23", name: "🔥・mi-23-09-ssc-tk", exists: false },
        ]);
    });

    it("takes the latest channel of the category when no raid matches, and replaces the raid", () => {
        const ctx = ctxFor({ raid: "kara" });
        expect(ctx.fromChannel).toBe("⚔┃do-17-09-hyjal-bt");
        const result = naming.describeResult(ctx, "2026-09-24", "kara");
        expect(result.name).toBe("⚔┃do-24-09-kara");
        expect(result.detail).toBe("Datum 17-09 → 24-09, Raid hyjal-bt → kara");
        expect(result.placement).toEqual({ afterChannelId: "c3" });
    });

    it("ignores channels of other categories, vanished channels and the channel being renamed", () => {
        const ctx = ctxFor({ excludeChannelId: "c3" });
        expect(ctx.fromChannel).toBe("🔥・mi-16-09-ssc-tk");
        expect(ctx.eventChannels.map((r) => r.channelId)).toEqual(["c2", "c1"]);
    });

    it("lets a stored own schema win, with the stored template channel", () => {
        const schemas = { [CAT]: { schema: "raid-{dd}{mm}-{raid}", raid: "t5", templateChannelId: "tpl" } };
        const result = naming.describeResult(ctxFor({ schemas }), "2026-09-23", "");
        expect(result).toMatchObject({
            source: "schema", name: "raid-2309-t5", label: "nach Schema der Kategorie", detail: "Schema raid-{dd}{mm}-{raid}",
            templateChannelId: "tpl", design: "Rechte und Thema von #vorlage", placement: { afterChannelId: "c3" },
        });
    });

    it("treats a stored default schema as none — quick-create stores it by default", () => {
        const schemas = { [CAT]: { schema: "{tag}-{dd}-{mm}-{raid}", raid: "", templateChannelId: "" } };
        expect(ctxFor({ schemas }).source).toBe("previous");
    });

    it("falls back to the default schema with the prefix of the latest channel when no date is recognisable", () => {
        const channels = [{ id: "p1", name: "🌙│kara-pug", parentId: CAT }];
        const ctx = naming.namingContext({ events: [{ id: "x", title: "Kara", channelId: "p1", startTime: at(2026, 9, 16) }], channels, categoryId: CAT });
        const result = naming.describeResult(ctx, "2026-09-23", "kara");
        expect(result).toMatchObject({
            source: "default", name: "🌙│mi-23-09-kara", label: "Standard-Schema", templateChannelId: "p1",
        });
        expect(result.detail).toContain("„🌙│“ von #🌙│kara-pug");
    });

    it("has no design to copy in a category without any event channel", () => {
        const result = naming.describeResult(naming.namingContext({ events: [], channels: CHANNELS, categoryId: "leer" }), "2026-09-23", "bt");
        expect(result).toMatchObject({ source: "default", name: "mi-23-09-bt", templateChannelId: "", design: "Rechte der Kategorie", placement: {} });
        expect(result.detail).toContain("noch keinen Event-Kanal");
    });

    it("duplicates: the chosen event's channel is the source, never the stored template", () => {
        const schemas = { [CAT]: { schema: "", templateChannelId: "tpl" } };
        const ctx = ctxFor({ fromEventId: "1", schemas });
        expect(ctx).toMatchObject({ source: "previous", fromChannel: "🔥・mi-09-09-ssc-tk", templateChannelId: "c1" });
        expect(naming.nameFor(ctx, "2026-09-30", "ssc-tk").name).toBe("🔥・mi-30-09-ssc-tk");
    });

    it("words step 1 of /event anlegen without a date", () => {
        const ctx = ctxFor({ raid: "ssc-tk" });
        expect(naming.stepLine(ctx)).toBe("neu wie #🔥・mi-16-09-ssc-tk — Wochentag, Datum und Raid werden ersetzt");
        expect(naming.describeResult(ctx, "", "").detail).toBe("Wochentag, Datum und Raid werden ersetzt");
        expect(naming.stepLine(naming.namingContext({ categoryId: "leer" }))).toBe("neu nach Standard-Schema `{tag}-{dd}-{mm}-{raid}`");
    });
});

describe("services/discord/channelNaming — deriveChannelName", () => {
    it("reads events, channels and schemas and names the instances' raid", async () => {
        const result = await naming.deriveChannelName({ guildId: "g1", categoryId: CAT, date: "2026-09-24", instanceIds: ["hyjal", "bt"] });
        expect(loadEventGroups).toHaveBeenCalledWith("g1", { sinceSeconds: 1 });
        expect(result).toMatchObject({ source: "previous", name: "⚔┃do-24-09-hyjal-bt", fromChannelId: "c3", templateChannelId: "c3" });
    });

    it("still answers when Raid-Helper and the store fail", async () => {
        loadEventGroups.mockRejectedValue(new Error("down"));
        archiveStore.getChannelConfig.mockImplementation(() => { throw new Error("disk"); });
        const result = await naming.deriveChannelName({ guildId: "g1", categoryId: CAT, date: "2026-09-24", instanceIds: ["ssc"] });
        expect(result).toMatchObject({ source: "default", name: "do-24-09-ssc", templateChannelId: "" });
    });
});
