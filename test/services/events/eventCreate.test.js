jest.mock("fs", () => require("../../helpers/memoryFs").memoryFs());
const mockCreateEvent = jest.fn();
const mockGetEvent = jest.fn();
jest.mock("../../../src/utils/raidhelper/client", () => ({
    ...jest.requireActual("../../../src/utils/raidhelper/client"),
    createRaidhelperClient: () => ({ createEvent: mockCreateEvent, getEvent: mockGetEvent }),
}));
// #927: Raid-Helper is switched on per Discord server - g1 has it unless a test turns it off
let mockRaidhelperGuilds = ["g1"];
jest.mock("../../../src/utils/raidhelper/servers", () => {
    const actual = jest.requireActual("../../../src/utils/raidhelper/servers");
    return {
        ...actual,
        raidhelperOf: (guildId) => ({ guildId, active: mockRaidhelperGuilds.includes(guildId) }),
        raidhelperActive: (guildId) => mockRaidhelperGuilds.includes(guildId),
        activeRaidhelperGuilds: () => mockRaidhelperGuilds.slice(),
    };
});
jest.mock("../../../src/services/discord/discord", () => ({
    getChannelCategoryMap: jest.fn(() => ({})),
    duplicateChannel: jest.fn(),
    listAllChannels: jest.fn(() => []),
    listCategories: jest.fn(() => [{ id: "cat-eh", name: "EventHelper-Raids" }]),
}));
jest.mock("../../../src/services/discord/discordChannels", () => ({
    createFromTemplate: jest.fn(),
    placeChannel: jest.fn(async () => true),
    discordErrorText: jest.requireActual("../../../src/services/discord/discordChannels").discordErrorText,
}));
jest.mock("../../../src/stores/settings/settingsStore", () => ({ getConfig: jest.fn(() => ({})), getRaidTemplate: jest.fn(() => null) }));
jest.mock("../../../src/services/events/eventMessage", () => ({ postEventMessage: jest.fn(), refreshEventMessage: jest.fn() }));
// #305: the Discord event is best-effort — here it only records that it was asked.
jest.mock("../../../src/services/discord/discordEvent", () => ({
    createForEvent: jest.fn(async () => ({ skipped: "disabled" })),
    syncForEvent: jest.fn(async () => ({ skipped: "disabled" })),
    warningOf: (r) => (r && r.warning ? `Discord-Event: ${r.warning}` : ""),
}));
jest.mock("../../../src/services/events/eventAnnounce", () => ({ announceEvent: jest.fn(async () => ({ announced: true })) }));
jest.mock("../../../src/services/talk/talkOverview", () => ({ scheduleOverviewSync: jest.fn(), RAIDHELPER_CREATE_DELAY_MS: 35000 }));
jest.mock("../../../src/services/talk/newestRaids", () => ({ scheduleNewestRaids: jest.fn() }));
jest.mock("../../../src/services/signups/availability", () => ({ applyToEvent: jest.fn(async () => []) }));
jest.mock("../../../src/stores/events/raidEventStore", () => ({ getRaidEvent: jest.fn(() => null), listRaidEvents: jest.fn(() => []) }));
jest.mock("../../../src/services/events/raidEventGroups", () => ({
    loadEventGroups: jest.fn(() => Promise.resolve({ groups: [], error: null })),
    eventLookbackSince: jest.fn(() => 1),
}));
jest.mock("../../../src/services/events/overview/raidListing", () => ({
    raidContentIds: ({ title }) => ({ contentIds: /kara/i.test(title || "") ? ["kara"] : [], sources: [] }),
}));

const fs = require("fs");
const discord = require("../../../src/services/discord/discord");
const discordChannels = require("../../../src/services/discord/discordChannels");
const { getConfig, getRaidTemplate } = require("../../../src/stores/settings/settingsStore");
const { postEventMessage, refreshEventMessage } = require("../../../src/services/events/eventMessage");
const { announceEvent } = require("../../../src/services/events/eventAnnounce");
const { scheduleOverviewSync } = require("../../../src/services/talk/talkOverview");
const { scheduleNewestRaids } = require("../../../src/services/talk/newestRaids");
const { createFromTemplate } = discordChannels;
const channelArchiveStore = require("../../../src/stores/discord/channelArchiveStore");
const raidEventGroups = require("../../../src/services/events/raidEventGroups");
const eventStore = require("../../../src/stores/events/eventStore");
const discordEvent = require("../../../src/services/discord/discordEvent");
const availability = require("../../../src/services/signups/availability");
const { createEvent, updateEvent, startTimeOf, schemaChannelName, requestedCategoryId } = require("../../../src/services/events/eventCreate");

const user = { id: "42" };
const body = (over = {}) => ({
    title: "Kara Donnerstag", date: "2026-10-01", time: "20:00", templateId: "t1", leaderId: "7", channelId: "c1", description: "Treffpunkt Eingang", ...over,
});

describe("services/events/eventCreate", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        fs.__store.clear();
        mockRaidhelperGuilds = ["g1"];
        discord.getChannelCategoryMap.mockReturnValue({
            c1: { name: "kara-do", categoryId: "cat-rh", categoryName: "Raid-Helper-Raids" },
            c2: { name: "kara-fr", categoryId: "cat-eh", categoryName: "EventHelper-Raids" },
        });
        getConfig.mockReturnValue({ categorySignupSource: { "cat-eh": "eventhelper" } });
        postEventMessage.mockResolvedValue({ channelId: "c2", messageId: "m1" });
    });

    it("reads date and time in Berlin time", () => {
        expect(startTimeOf("01-10-2026", "20:00")).toBe(Math.floor(Date.UTC(2026, 9, 1, 18, 0) / 1000));
        expect(startTimeOf("01-10-2026", "kaputt")).toBe(0);
    });

    it("creates the event at Raid-Helper in a category that was not switched", async () => {
        mockCreateEvent.mockResolvedValue({ id: "rh-1" });
        const result = await createEvent({ guildId: "g1", user, body: body() });
        expect(mockCreateEvent).toHaveBeenCalledWith({
            channelId: "c1", leaderId: "7", templateId: "t1", date: "01-10-2026", time: "20:00", title: "Kara Donnerstag", description: "Treffpunkt Eingang",
        });
        expect(result).toEqual({ status: 201, body: { id: "rh-1", channelId: "c1" } });
        expect(scheduleOverviewSync).toHaveBeenCalledWith({ delayMs: 35000 });
        // newest raids only list own events
        expect(scheduleNewestRaids).not.toHaveBeenCalled();
        expect(eventStore.listEvents("g1")).toEqual([]);
        expect(postEventMessage).not.toHaveBeenCalled();
    });

    it("creates the event in the own store on a server without Raid-Helper, whatever the category says (#927)", async () => {
        mockRaidhelperGuilds = [];
        const result = await createEvent({ guildId: "g1", user, body: body({ signupSource: "raidhelper" }) });
        expect(mockCreateEvent).not.toHaveBeenCalled();
        expect(result.status).toBe(201);
        expect(result.body).toMatchObject({ source: "eventhelper" });
    });

    it("creates the event in the own store in an EventHelper category and posts the message", async () => {
        const result = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2" }) });
        expect(mockCreateEvent).not.toHaveBeenCalled();
        expect(result.status).toBe(201);
        expect(result.body).toMatchObject({ source: "eventhelper", messageError: null });
        // #305: the Discord event is asked for after the message, so it can link it
        expect(discordEvent.createForEvent).toHaveBeenCalledWith(result.body.id);
        const stored = eventStore.getEvent(result.body.id);
        expect(stored).toMatchObject({
            guildId: "g1", channelId: "c2", channelName: "kara-fr", categoryId: "cat-eh", categoryName: "EventHelper-Raids",
            title: "Kara Donnerstag", leaderId: "7", startTime: startTimeOf("01-10-2026", "20:00"),
            // instances read from the title, size and tanks/healers from the rule set
            versionId: "tbc", instanceIds: ["kara"], size: 10, composition: { tank: 2, healer: 3, melee: 0, ranged: 0 },
            createdBy: "42",
        });
        expect(postEventMessage).toHaveBeenCalledWith(result.body.id);
        expect(scheduleOverviewSync).toHaveBeenCalledWith();
        // a PuG server's newest raids, debounced inside (a series ends in one message)
        expect(scheduleNewestRaids).toHaveBeenCalledTimes(1);
        // with the raid's creation time, so a channel seen first in that run still counts it
        expect(scheduleNewestRaids).toHaveBeenCalledWith({ since: stored.createdAt });
        expect(stored.createdAt).toEqual(expect.any(Number));
        // absences and attendances of the period sign raiders off / up
        expect(availability.applyToEvent).toHaveBeenCalledWith(result.body.id);
    });

    it("starts an event without version and template in the version its category plays (#541)", async () => {
        getConfig.mockReturnValue({ categorySignupSource: { "cat-eh": "eventhelper" }, mainVersion: "forever" });
        const forever = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2" }) });
        // "Kara" in the title is no TBC instance of a Forever raid
        expect(eventStore.getEvent(forever.body.id)).toMatchObject({ versionId: "forever", instanceIds: [], size: 25 });
        getConfig.mockReturnValue({ categorySignupSource: { "cat-eh": "eventhelper" }, mainVersion: "forever", categoryVersion: { "cat-eh": "tbc" } });
        const tbc = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2" }) });
        expect(eventStore.getEvent(tbc.body.id)).toMatchObject({ versionId: "tbc", instanceIds: ["kara"], size: 10 });
    });

    it("creates nothing in a hidden version (#563): neither the plan's nor the category's, unless the series asks", async () => {
        getConfig.mockReturnValue({ categorySignupSource: { "cat-eh": "eventhelper" }, mainVersion: "tbc", hideOtherVersions: true, categoryVersion: { "cat-eh": "forever" } });
        let result = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2" }) });
        expect(result.error).toMatchObject({ status: 409, code: "version_hidden" });
        expect(result.error.message).toContain("Forever ist ausgeblendet");
        // a TBC plan in the Forever category: the category is hidden all the same
        result = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2", versionId: "tbc" }) });
        expect(result.error).toMatchObject({ code: "version_hidden" });
        expect(eventStore.listEvents("g1")).toEqual([]);
        expect(discord.duplicateChannel).not.toHaveBeenCalled();
        result = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2" }), allowHidden: true });
        expect(result.status).toBe(201);
        // a shown version is created as before
        getConfig.mockReturnValue({ categorySignupSource: { "cat-eh": "eventhelper" }, mainVersion: "tbc", hideOtherVersions: true });
        expect((await createEvent({ guildId: "g1", user, body: body({ channelId: "c2" }) })).status).toBe(201);
    });

    it("remembers the series that creates it, never one from the body", async () => {
        getConfig.mockReturnValue({ categorySignupSource: { "cat-eh": "eventhelper" } });
        const bySeries = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2" }), seriesId: "cat-eh" });
        expect(eventStore.getEvent(bySeries.body.id).seriesId).toBe("cat-eh");
        const byHand = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2", seriesId: "cat-eh" }) });
        expect(eventStore.getEvent(byHand.body.id).seriesId).toBe("");
    });

    it("accepts the planning fields for an EventHelper event", async () => {
        const result = await createEvent({ guildId: "g1", user, body: body({
            channelId: "c2", versionId: "tbc", instanceIds: ["gruul", "mag"], size: 25,
            composition: { tank: 4, healer: 7 }, signupDeadline: startTimeOf("01-10-2026", "12:00"), fairness: true,
        }) });
        expect(eventStore.getEvent(result.body.id)).toMatchObject({
            instanceIds: ["gruul", "mag"], size: 25, composition: { tank: 4, healer: 7 }, fairness: true, wishes: false,
        });
    });

    it("takes what the body leaves open from the category's default raid template", async () => {
        getConfig.mockReturnValue({ categorySignupSource: { "cat-eh": "eventhelper" }, categoryRaidTemplate: { "cat-eh": "tpl-t5" } });
        getRaidTemplate.mockImplementation((_guildId, id) => (id === "tpl-t5" ? {
            id: "tpl-t5", versionId: "tbc", instanceIds: ["ssc", "tk"], size: 25,
            composition: { tank: 3, healer: 7, melee: { min: 4, max: null }, ranged: null },
            signupDeadline: { hoursBefore: 24 }, fairness: true, wishes: false,
        } : null));
        try {
            const result = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2", title: "Donnerstag", size: 20 }) });
            const start = startTimeOf("01-10-2026", "20:00");
            expect(eventStore.getEvent(result.body.id)).toMatchObject({
                instanceIds: ["ssc", "tk"], size: 20, composition: { tank: 3, healer: 7, melee: 4, ranged: 0 },
                signupDeadline: start - 24 * 3600, fairness: true, wishes: false,
            });
        } finally {
            getRaidTemplate.mockReturnValue(null);
        }
    });

    describe("a template of another version (#738)", () => {
        const TBC = { id: "tpl-t5", name: "SSC + TK", versionId: "tbc", instanceIds: ["ssc", "tk"], size: 25, composition: { tank: 3, healer: 7 } };
        beforeEach(() => getRaidTemplate.mockImplementation((_guildId, id) => (id === "tpl-t5" ? TBC : null)));
        afterEach(() => getRaidTemplate.mockReturnValue(null));

        it("creates no event from a TBC default template in a Forever category, before any channel", async () => {
            getConfig.mockReturnValue({ categorySignupSource: { "cat-eh": "eventhelper" }, categoryVersion: { "cat-eh": "forever" }, categoryRaidTemplate: { "cat-eh": "tpl-t5" } });
            const result = await createEvent({ guildId: "g1", user, body: body({ channelId: "", newChannel: { name: "", categoryId: "cat-eh" }, title: "Montag" }) });
            expect(result.error).toMatchObject({ status: 409, code: "template_version_mismatch" });
            expect(result.error.message).toContain("„SSC + TK“ ist für TBC Anniversary, die Kategorie spielt WoW Forever.");
            expect(result.error.message).toContain("Kein Event angelegt");
            expect(eventStore.listEvents("g1")).toEqual([]);
            expect(createFromTemplate).not.toHaveBeenCalled();
            expect(discord.duplicateChannel).not.toHaveBeenCalled();
        });

        it("refuses a chosen TBC template in a Forever category too", async () => {
            getConfig.mockReturnValue({ categorySignupSource: { "cat-eh": "eventhelper" }, categoryVersion: { "cat-eh": "forever" } });
            const result = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2", raidTemplateId: "tpl-t5" }) });
            expect(result.error).toMatchObject({ code: "template_version_mismatch" });
        });

        it("keeps a version the dialog names: no template instances of another version", async () => {
            getConfig.mockReturnValue({ categorySignupSource: { "cat-eh": "eventhelper" }, categoryVersion: { "cat-eh": "forever" } });
            const result = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2", title: "Montag", raidTemplateId: "tpl-t5", versionId: "forever" }) });
            expect(result.status).toBe(201);
            expect(eventStore.getEvent(result.body.id)).toMatchObject({ versionId: "forever", instanceIds: [] });
        });

        it("creates the event when template and category play the same version", async () => {
            getConfig.mockReturnValue({ categorySignupSource: { "cat-eh": "eventhelper" }, categoryVersion: { "cat-eh": "tbc" }, categoryRaidTemplate: { "cat-eh": "tpl-t5" } });
            const result = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2", title: "Montag" }) });
            expect(eventStore.getEvent(result.body.id)).toMatchObject({ versionId: "tbc", instanceIds: ["ssc", "tk"] });
        });
    });

    it("refuses a bad plan before it clones a channel", async () => {
        eventStore.createEvent({ guildId: "g1", channelId: "c2", categoryId: "cat-eh", title: "Alt", startTime: 1900000000 });
        const source = eventStore.listEvents("g1")[0];
        const result = await createEvent({ guildId: "g1", user, body: body({ channelId: "", sourceEventId: source.id, channelName: "neu", size: 99 }) });
        expect(result.error).toMatchObject({ status: 400, code: "invalid_plan" });
        expect(discord.duplicateChannel).not.toHaveBeenCalled();
    });

    it("clones the channel of an own source event and keeps its category's source", async () => {
        const { event: source } = eventStore.createEvent({ guildId: "g1", channelId: "c2", categoryId: "cat-eh", title: "Kara alt", startTime: 1900000000 });
        discord.duplicateChannel.mockResolvedValue({ id: "c3", name: "kara-neu" });
        const result = await createEvent({ guildId: "g1", user, body: body({ channelId: "", sourceEventId: source.id, channelName: "kara-neu" }) });
        expect(mockGetEvent).not.toHaveBeenCalled();
        expect(discord.duplicateChannel).toHaveBeenCalledWith("c2", "kara-neu");
        // the copy is sorted in by date too (#285) — best-effort, nothing to sort against here
        expect(discordChannels.placeChannel).toHaveBeenCalledWith("c3", {});
        expect(eventStore.getEvent(result.body.id)).toMatchObject({ channelId: "c3", channelName: "kara-neu", categoryId: "cat-eh" });
    });

    it("lets two leaders raid on the same day and at the same time: the second channel carries the leader's name", async () => {
        const channels = [];
        discord.listAllChannels.mockImplementation(() => channels);
        discordChannels.createFromTemplate.mockImplementation(async (_g, { name, parentId }) => {
            channels.push({ id: `n${channels.length}`, name, parentId });
            return { id: channels.at(-1).id, name };
        });
        try {
            const make = (name) => createEvent({ guildId: "g1", user, body: body({ channelId: "", newChannel: { name, categoryId: "cat-eh" } }) });
            const first = eventStore.getEvent((await make("")).body.id);
            // the dialog's suggestion, taken while it was open
            const second = eventStore.getEvent((await make(first.channelName)).body.id);
            expect(first.channelSuffix).toBe("");
            expect(second).toMatchObject({ startTime: first.startTime, categoryId: first.categoryId, channelName: `${first.channelName}-2`, channelSuffix: "2" });
            // a name typed by hand stays as it is
            expect(eventStore.getEvent((await make("mein-kanal")).body.id)).toMatchObject({ channelName: "mein-kanal", channelSuffix: "" });
        } finally {
            discord.listAllChannels.mockImplementation(() => []);
        }
    });

    it("creates a new channel in the asked category, only after the plan was checked (#260)", async () => {
        discordChannels.createFromTemplate.mockResolvedValue({ id: "c9", name: "mi-24-09-kara" });
        const bad = await createEvent({ guildId: "g1", user, body: body({
            channelId: "", newChannel: { name: "Mi 24 09 Kara", categoryId: "cat-eh" }, size: 99,
        }) });
        expect(bad.error.code).toBe("invalid_plan");
        expect(discordChannels.createFromTemplate).not.toHaveBeenCalled();

        const result = await createEvent({ guildId: "g1", user, body: body({
            channelId: "", newChannel: { name: "Mi 24 09 Kara", categoryId: "cat-eh", templateChannelId: "c2" },
        }) });
        expect(discordChannels.createFromTemplate).toHaveBeenCalledWith("g1", { name: "mi-24-09-kara", parentId: "cat-eh", templateChannelId: "c2" });
        expect(eventStore.getEvent(result.body.id)).toMatchObject({ channelId: "c9", channelName: "mi-24-09-kara", categoryId: "cat-eh" });
    });

    // #728: the orga of a category - the caller's guard sees what the server worked out, before Discord
    it("asks the caller's guard with the real category and plan, and makes no channel when it refuses", async () => {
        discordChannels.createFromTemplate.mockResolvedValue({ id: "c9", name: "neu" });
        const guard = jest.fn(async () => ({ error: { status: 403, code: "not_category_orga", message: "nein" } }));
        const refused = await createEvent({ guildId: "g1", user, guard, body: body({
            channelId: "", newChannel: { name: "neu", categoryId: "cat-eh", templateChannelId: "t1" },
        }) });
        expect(refused.error.code).toBe("not_category_orga");
        expect(guard).toHaveBeenCalledWith(expect.objectContaining({
            categoryId: "cat-eh",
            plan: expect.objectContaining({ versionId: "tbc" }),
            request: expect.objectContaining({ newChannel: expect.objectContaining({ templateChannelId: "t1" }) }),
        }));
        expect(discordChannels.createFromTemplate).not.toHaveBeenCalled();
        expect(eventStore.listEvents("g1")).toEqual([]);
        // the category of an existing channel is its Discord parent, whatever the body says besides
        guard.mockResolvedValue(null);
        const made = await createEvent({ guildId: "g1", user, guard, body: body({ channelId: "c2" }) });
        expect(made.status).toBe(201);
        expect(guard).toHaveBeenLastCalledWith(expect.objectContaining({ categoryId: "cat-eh" }));
    });

    // #728 review: the gate's first answer comes from the snapshot, Raid-Helper's own answer comes later -
    // the guard sees the late one and refuses before the clone is made
    it("lets the guard refuse a Raid-Helper clone whose channel turns out to be another category's", async () => {
        const { getRaidEvent } = require("../../../src/stores/events/raidEventStore");
        getRaidEvent.mockReturnValue({ id: "rh-9", channelId: "c2", categoryId: "cat-eh" });
        mockGetEvent.mockResolvedValue({ id: "rh-9", channelId: "c1" });
        const cloneBody = body({ channelId: "", sourceEventId: "rh-9", channelName: "kara-neu" });
        try {
            // what the gate saw: the own category (cat-eh)
            expect(requestedCategoryId("g1", cloneBody)).toBe("cat-eh");
            // the guard of the orga of cat-eh (createGuard's category rule)
            const guard = jest.fn(async ({ categoryId }) => (categoryId === "cat-eh" ? null : { error: { status: 403, code: "not_category_orga", message: "nein" } }));
            const result = await createEvent({ guildId: "g1", user, guard, body: cloneBody });
            expect(guard).toHaveBeenCalledWith(expect.objectContaining({ categoryId: "cat-rh" }));
            expect(result.error.code).toBe("not_category_orga");
            expect(discord.duplicateChannel).not.toHaveBeenCalled();
            expect(discordChannels.createFromTemplate).not.toHaveBeenCalled();
            expect(mockCreateEvent).not.toHaveBeenCalled();
            expect(eventStore.listEvents("g1")).toEqual([]);
        } finally {
            getRaidEvent.mockReturnValue(null);
            mockGetEvent.mockReset();
        }
    });

    it("tells the category a create body asks for without a round trip (requestedCategoryId)", () => {
        const { event: source } = eventStore.createEvent({ guildId: "g1", channelId: "c1", categoryId: "cat-old", title: "Alt", startTime: 1900000000 });
        // a clone: the source channel's category now, else the stored one
        expect(requestedCategoryId("g1", { sourceEventId: source.id, channelId: "c2" })).toBe("cat-rh");
        discord.getChannelCategoryMap.mockReturnValue({});
        expect(requestedCategoryId("g1", { sourceEventId: source.id })).toBe("cat-old");
        discord.getChannelCategoryMap.mockReturnValue({ c2: { name: "kara-fr", categoryId: "cat-eh" } });
        expect(requestedCategoryId("g1", { channelId: "c2", newChannel: { categoryId: "cat-x" } })).toBe("cat-eh");
        expect(requestedCategoryId("g1", { newChannel: { name: "neu", categoryId: "cat-x" } })).toBe("cat-x");
        // unknown: an unknown channel, an unknown source, nothing named
        expect(requestedCategoryId("g1", { channelId: "c-unknown" })).toBe("");
        expect(requestedCategoryId("g1", { sourceEventId: "eh-unknown" })).toBe("");
        expect(requestedCategoryId("g1", {})).toBe("");
    });

    it("reports a new channel Discord refused, readable", async () => {
        discordChannels.createFromTemplate.mockRejectedValue(Object.assign(new Error("Missing Permissions"), { code: 50013 }));
        const result = await createEvent({ guildId: "g1", user, body: body({ channelId: "", newChannel: { name: "kara", categoryId: "cat-rh" } }) });
        expect(result.error).toEqual({ status: 400, code: "create_failed", message: "Kanal konnte nicht angelegt werden: fehlende Rechte" });
        expect(mockCreateEvent).not.toHaveBeenCalled();
    });

    it("lets the caller pick the other source for one event", async () => {
        mockCreateEvent.mockResolvedValue({ id: "rh-2" });
        const rh = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2", signupSource: "raidhelper" }) });
        expect(rh.body).toEqual({ id: "rh-2", channelId: "c2" });
        const own = await createEvent({ guildId: "g1", user, body: body({ channelId: "c1", signupSource: "eventhelper" }) });
        expect(own.body.source).toBe("eventhelper");
        const ignored = await createEvent({ guildId: "g1", user, body: body({ channelId: "c1", signupSource: "kaputt" }) });
        expect(ignored.body).toEqual({ id: "rh-2", channelId: "c1" });
    });

    it("still creates the event when the message cannot be posted, and says so", async () => {
        postEventMessage.mockRejectedValue(new Error("Bot nicht verbunden."));
        const result = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2" }) });
        expect(result.status).toBe(201);
        expect(result.body.messageError).toBe("Bot nicht verbunden.");
        expect(eventStore.getEvent(result.body.id)).not.toBeNull();
    });

    it("rejects a missing date or channel for both sources", async () => {
        expect((await createEvent({ guildId: "g1", user, body: body({ date: "x" }) })).error.code).toBe("invalid_date");
        expect((await createEvent({ guildId: "g1", user, body: body({ channelId: "" }) })).error.code).toBe("no_channel");
        expect((await createEvent({ guildId: "g1", user, body: body({ channelId: "c2", time: "" }) })).error.code).toBe("invalid_time");
        expect((await createEvent({ guildId: "g1", user, body: body({ channelId: "c2", title: " " }) })).error.code).toBe("invalid_title");
    });

    // Characterisation of the paths the split of createEvent (#424) moved around.
    it("reports a clone Discord refused and creates nothing", async () => {
        const { event: source } = eventStore.createEvent({ guildId: "g1", channelId: "c2", categoryId: "cat-eh", title: "Kara alt", startTime: 1900000000 });
        discord.duplicateChannel.mockRejectedValueOnce(new Error("Unknown Channel"));
        const result = await createEvent({ guildId: "g1", user, body: body({ channelId: "", sourceEventId: source.id }) });
        expect(result).toEqual({ error: { status: 400, code: "create_failed", message: "Unknown Channel" } });
        discord.duplicateChannel.mockRejectedValueOnce(new Error(""));
        const noText = await createEvent({ guildId: "g1", user, body: body({ channelId: "", sourceEventId: source.id }) });
        expect(noText.error.message).toBe("Channel konnte nicht dupliziert werden.");
        expect(eventStore.listEvents().filter((e) => e.title === "Kara Donnerstag")).toEqual([]);
    });

    it("refuses a new channel with neither a name nor a category, and a source event that does not exist", async () => {
        expect((await createEvent({ guildId: "g1", user, body: body({ channelId: "", newChannel: { name: "" } }) })).error)
            .toEqual({ status: 400, code: "no_channel", message: "Der neue Kanal braucht einen Namen." });
        const missing = await createEvent({ guildId: "g1", user, body: body({ channelId: "", sourceEventId: "eh-gibtsnicht" }) });
        expect(missing.error.status).toBe(400);
        expect(discord.duplicateChannel).not.toHaveBeenCalled();
    });

    it("hands the store's refusal back and posts nothing", async () => {
        const spy = jest.spyOn(eventStore, "createEvent").mockReturnValueOnce({ error: "Speicher voll." });
        const result = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2" }) });
        expect(result).toEqual({ error: { status: 400, code: "create_failed", message: "Speicher voll." } });
        expect(postEventMessage).not.toHaveBeenCalled();
        expect(announceEvent).not.toHaveBeenCalled();
        spy.mockRestore();
    });

    it("answers an own event with every Discord side effect reported, in order: message, Discord event, overview, announcement", async () => {
        discordEvent.createForEvent.mockRejectedValueOnce(new Error("Recht fehlt"));
        announceEvent.mockResolvedValueOnce({ announced: false, error: "Kein Kanal." });
        const result = await createEvent({ guildId: "g1", user: null, body: body({ channelId: "c2", leaderId: "", description: undefined, announce: false }) });
        expect(result.status).toBe(201);
        expect(result.body).toMatchObject({
            source: "eventhelper", messageError: null, discordEventError: "Discord-Event: Recht fehlt", announced: false, announceError: "Kein Kanal.",
        });
        expect(result.body.event).toMatchObject({ channelId: "c2", channelName: "kara-fr", categoryId: "cat-eh", categoryName: "EventHelper-Raids", leaderId: "", description: "", createdBy: "" });
        expect(announceEvent).toHaveBeenCalledWith(result.body.id, { want: false });
        const order = [postEventMessage, discordEvent.createForEvent, scheduleOverviewSync, announceEvent].map((fn) => fn.mock.invocationCallOrder[0]);
        expect([...order].sort((a, b) => a - b)).toEqual(order);
    });

    it("takes a Raid-Helper template linked by the raid template and answers with the channel it landed in", async () => {
        getRaidTemplate.mockReturnValueOnce({ raidhelperTemplateId: "rh-tpl" });
        mockCreateEvent.mockResolvedValueOnce({ id: "rh-3" });
        const result = await createEvent({ guildId: "g1", user, body: body({ templateId: "", raidTemplateId: "tpl-1" }) });
        expect(mockCreateEvent.mock.calls[0][0].templateId).toBe("rh-tpl");
        expect(scheduleOverviewSync).toHaveBeenCalledWith({ delayMs: 35000 });
        expect(result).toEqual({ status: 201, body: { id: "rh-3", channelId: "c1" } });
        mockCreateEvent.mockRejectedValueOnce(new Error(""));
        expect((await createEvent({ guildId: "g1", user, body: body() })).error.message).toBe("Event konnte nicht angelegt werden.");
        mockCreateEvent.mockResolvedValueOnce({ status: "failed" });
        expect((await createEvent({ guildId: "g1", user, body: body() })).error.message).toBe("Raid-Helper hat die Erstellung abgelehnt.");
    });

    it("reports Raid-Helper's refusal", async () => {
        mockCreateEvent.mockResolvedValue({ status: "failed", reason: "invalid token" });
        const result = await createEvent({ guildId: "g1", user, body: body() });
        expect(result.error).toEqual({ status: 400, code: "create_failed", message: "invalid token" });
    });

    describe("planning fields from the web dialog (#261)", () => {
        const T5 = {
            id: "tpl-t5", name: "SSC + TK", versionId: "tbc", instanceIds: ["ssc", "tk"], size: 25,
            composition: { tank: 3, healer: 6, melee: { min: 6, max: 8 }, ranged: null },
            requiredBuffs: ["windfury"], signupDeadline: null, fairness: false, wishes: true, raidhelperTemplateId: "rh-9",
        };
        const snapshot = JSON.parse(JSON.stringify(T5));
        beforeEach(() => getRaidTemplate.mockImplementation((_guildId, id) => (id === "tpl-t5" ? T5 : null)));
        afterEach(() => getRaidTemplate.mockReturnValue(null));

        it("takes size, tanks, healers, ranges and buffs from the chosen raid template", async () => {
            const result = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2", raidTemplateId: "tpl-t5" }) });
            expect(eventStore.getEvent(result.body.id)).toMatchObject({
                raidTemplateId: "tpl-t5", instanceIds: ["ssc", "tk"], size: 25,
                composition: { tank: 3, healer: 6, melee: 6, ranged: 0 }, compositionMax: { melee: 8, ranged: null },
                requiredBuffs: ["windfury"], wishes: true,
            });
        });

        it("overrides the template for this one event without touching the template", async () => {
            const result = await createEvent({ guildId: "g1", user, body: body({
                channelId: "c2", raidTemplateId: "tpl-t5", size: 20, composition: { tank: 2, healer: 5, melee: { min: 4, max: 6 } }, requiredBuffs: [],
            }) });
            expect(eventStore.getEvent(result.body.id)).toMatchObject({
                size: 20, composition: { tank: 2, healer: 5, melee: 4 }, compositionMax: { melee: 6 }, requiredBuffs: [],
            });
            expect(T5).toEqual(snapshot);
        });

        it("takes the waiting-list switches from the raid template (#306)", async () => {
            getRaidTemplate.mockImplementation((_guildId, id) => (id === "tpl-t5" ? { ...T5, overflow: "refuse", lockAtLimit: true } : null));
            const result = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2", raidTemplateId: "tpl-t5" }) });
            expect(eventStore.getEvent(result.body.id)).toMatchObject({ overflow: "refuse", lockAtLimit: true });
        });

        it("lets the create dialog override the template's waiting list (#306)", async () => {
            const result = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2", raidTemplateId: "tpl-t5", overflow: "waitlist", lockAtLimit: true }) });
            expect(eventStore.getEvent(result.body.id)).toMatchObject({ overflow: "waitlist", lockAtLimit: true });
        });

        it("creates an event without a limit by default (#516)", async () => {
            const result = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2" }) });
            expect(eventStore.getEvent(result.body.id)).toMatchObject({ overflow: "none", lockAtLimit: false });
        });

        it("takes the deadline as hours before the start and the auto-suggest switch", async () => {
            const result = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2", signupDeadlineHours: 2, autoSuggest: true }) });
            expect(eventStore.getEvent(result.body.id)).toMatchObject({
                signupDeadline: startTimeOf("01-10-2026", "18:00"), autoSuggest: true,
            });
        });

        it("erbt Farbe und Bild von der Raid-Vorlage und ändert die Vorlage nicht (#307)", async () => {
            const look = { ...T5, color: "#ff8800", image: { mode: "banner", url: "https://cdn.example/a.png" } };
            getRaidTemplate.mockImplementation((_guildId, id) => (id === "tpl-t5" ? look : null));
            const result = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2", raidTemplateId: "tpl-t5" }) });
            expect(eventStore.getEvent(result.body.id)).toMatchObject({
                color: "#ff8800", image: { mode: "banner", url: "https://cdn.example/a.png" },
            });
            expect(look.color).toBe("#ff8800");
        });

        it("ohne eigene Werte bleiben Farbe und Bild leer — der Regelsatz entscheidet erst beim Bauen (#307)", async () => {
            const result = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2", raidTemplateId: "tpl-t5" }) });
            expect(eventStore.getEvent(result.body.id)).toMatchObject({ color: "", image: { mode: "thumbnail", url: "" } });
        });

        it("der Dialog überschreibt die Vorlage — auch mit „keine Farbe“ (#307)", async () => {
            getRaidTemplate.mockImplementation((_guildId, id) => (id === "tpl-t5" ? { ...T5, color: "#ff8800" } : null));
            const own = await createEvent({ guildId: "g1", user, body: body({
                channelId: "c2", raidTemplateId: "tpl-t5", color: "#1f8ba5", image: { mode: "thumbnail", url: "https://cdn.example/b.png" },
            }) });
            expect(eventStore.getEvent(own.body.id)).toMatchObject({ color: "#1f8ba5", image: { url: "https://cdn.example/b.png" } });
            // "" ist eine Entscheidung, kein fehlender Wert: die Vorlagenfarbe darf nicht zurückkommen
            const cleared = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2", raidTemplateId: "tpl-t5", color: "" }) });
            expect(eventStore.getEvent(cleared.body.id).color).toBe("");
        });

        it("nimmt den Emoji-Stil aus der Vorlage, der Dialog überschreibt ihn, ohne beides gilt Arkan", async () => {
            getRaidTemplate.mockImplementation((_guildId, id) => (id === "tpl-t5" ? { ...T5, emojiStyle: "gold" } : null));
            const fromTemplate = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2", raidTemplateId: "tpl-t5" }) });
            expect(eventStore.getEvent(fromTemplate.body.id).emojiStyle).toBe("gold");
            const own = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2", raidTemplateId: "tpl-t5", emojiStyle: "plain" }) });
            expect(eventStore.getEvent(own.body.id).emojiStyle).toBe("plain");
            getRaidTemplate.mockImplementation(() => null);
            const none = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2" }) });
            expect(eventStore.getEvent(none.body.id).emojiStyle).toBe("arcane");
        });

        it("weist eine kaputte Farbe oder Bild-Adresse ab (#307)", async () => {
            const badColor = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2", color: "rot" }) });
            expect(badColor.error).toMatchObject({ code: "invalid_plan", message: expect.stringMatching(/#rrggbb/) });
            const badUrl = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2", image: { mode: "banner", url: "http://x/y.png" } }) });
            expect(badUrl.error).toMatchObject({ code: "invalid_plan", message: expect.stringMatching(/https/) });
        });

        it("inherits the duration from the raid template, lets the body override it and refuses garbage (#305)", async () => {
            getRaidTemplate.mockImplementation((_guildId, id) => (id === "tpl-t5" ? { ...T5, durationMinutes: 300 } : null));
            const fromTemplate = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2", raidTemplateId: "tpl-t5" }) });
            expect(eventStore.getEvent(fromTemplate.body.id).durationMinutes).toBe(300);
            const own = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2", raidTemplateId: "tpl-t5", durationMinutes: 240 }) });
            expect(eventStore.getEvent(own.body.id).durationMinutes).toBe(240);
            // the dialog's emptied field (null or "") means "no duration", even with a template that has one
            const cleared = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2", raidTemplateId: "tpl-t5", durationMinutes: null }) });
            expect(eventStore.getEvent(cleared.body.id).durationMinutes).toBeNull();
            const emptied = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2", raidTemplateId: "tpl-t5", durationMinutes: "" }) });
            expect(eventStore.getEvent(emptied.body.id).durationMinutes).toBeNull();
            // a template without one leaves the event without a duration (optional, no default)
            getRaidTemplate.mockImplementation((_guildId, id) => (id === "tpl-t5" ? T5 : null));
            const plain = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2", raidTemplateId: "tpl-t5" }) });
            expect(eventStore.getEvent(plain.body.id).durationMinutes).toBeNull();
            const bad = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2", durationMinutes: 900 }) });
            expect(bad.error).toMatchObject({ code: "invalid_plan", message: expect.stringMatching(/Dauer/) });
        });

        it("takes the voice channel from the body, else from the category (#305)", async () => {
            getConfig.mockReturnValue({ categorySignupSource: { "cat-eh": "eventhelper" }, categoryVoiceChannel: { "cat-eh": "v-cat" } });
            const preset = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2" }) });
            expect(eventStore.getEvent(preset.body.id).voiceChannelId).toBe("v-cat");
            const picked = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2", voiceChannelId: "v-own" }) });
            expect(eventStore.getEvent(picked.body.id).voiceChannelId).toBe("v-own");
        });

        it("presets the fixed voice channel only when the category or the event's plan uses it", async () => {
            getConfig.mockReturnValue({
                categorySignupSource: { "cat-eh": "eventhelper" },
                categoryVoiceChannel: { "cat-eh": "v-cat" },
                categoryTempVoice: { "cat-eh": { mode: "temp" } },
            });
            const temp = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2" }) });
            expect(eventStore.getEvent(temp.body.id)).toMatchObject({ voiceChannelId: "", voicePlan: null });
            const own = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2", voicePlan: { mode: "existing", leadMinutes: 15 } }) });
            expect(eventStore.getEvent(own.body.id)).toMatchObject({ voiceChannelId: "v-cat", voicePlan: { mode: "existing", leadMinutes: 15 } });
        });

        it("refuses a composition that does not fit the size", async () => {
            const result = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2", size: 10, composition: { tank: 2, healer: 3, melee: { min: 4, max: 3 } } }) });
            expect(result.error).toMatchObject({ code: "invalid_plan", message: expect.stringMatching(/Nahkampf/) });
            const tooMany = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2", size: 10, composition: { tank: 5, healer: 6 } }) });
            expect(tooMany.error.code).toBe("invalid_plan");
            expect(eventStore.listEvents("g1")).toEqual([]);
        });

        it("creates a new channel in the chosen category, named by the category's schema", async () => {
            channelArchiveStore.saveCategorySchema("g1", "cat-eh", { schema: "{raid}-{dd}-{mm}", raid: "t5" });
            createFromTemplate.mockResolvedValue({ id: "c9", name: "ssc-tk-01-10" });
            // the web dialog leaves the name to the server when nobody typed one
            const result = await createEvent({ guildId: "g1", user, body: body({ channelId: "", newChannel: { name: "", categoryId: "cat-eh" }, raidTemplateId: "tpl-t5" }) });
            expect(createFromTemplate).toHaveBeenCalledWith("g1", { name: "ssc-tk-01-10", parentId: "cat-eh", templateChannelId: "" });
            expect(eventStore.getEvent(result.body.id)).toMatchObject({ channelId: "c9", channelName: "ssc-tk-01-10", categoryId: "cat-eh", categoryName: "EventHelper-Raids" });
            // without instances the schema's stored raid fills {raid}; without a schema the default applies
            expect(schemaChannelName("g1", "cat-eh", "2026-10-01", [])).toBe("t5-01-10");
            expect(schemaChannelName("g1", "cat-other", "2026-10-01", ["kara"])).toBe("do-01-10-kara");
        });

        it("names and designs a new channel like the category's previous event channel, sorted in behind it (#285)", async () => {
            discord.listAllChannels.mockReturnValue([
                { id: "prev", name: "🔥・do-24-09-ssc-tk", parentId: "cat-eh" },
                { id: "older", name: "🔥・do-17-09-ssc-tk", parentId: "cat-eh" },
            ]);
            raidEventGroups.loadEventGroups.mockResolvedValue({ groups: [{ categoryId: "cat-eh", events: [
                { id: "eh-a", title: "SSC", instanceIds: ["ssc", "tk"], channelId: "prev", startTime: startTimeOf("24-09-2026", "19:30") },
                { id: "eh-b", title: "SSC", instanceIds: ["ssc", "tk"], channelId: "older", startTime: startTimeOf("17-09-2026", "19:30") },
            ] }] });
            createFromTemplate.mockImplementation(async (guildId, { name }) => ({ id: "c9", name }));
            try {
                const result = await createEvent({ guildId: "g1", user, body: body({ channelId: "", newChannel: { name: "", categoryId: "cat-eh" }, raidTemplateId: "tpl-t5" }) });
                expect(createFromTemplate).toHaveBeenCalledWith("g1", {
                    name: "🔥・do-01-10-ssc-tk", parentId: "cat-eh", templateChannelId: "prev", afterChannelId: "prev",
                });
                expect(result.body.channelNaming).toMatchObject({
                    name: "🔥・do-01-10-ssc-tk", source: "previous", label: "abgeleitet aus #🔥・do-24-09-ssc-tk",
                    design: "Rechte und Thema von #🔥・do-24-09-ssc-tk",
                });
                // both Thursdays: only the date changes, and the line says exactly that
                expect(result.body.channelNaming.detail).toBe("Datum 24-09 → 01-10");
            } finally {
                discord.listAllChannels.mockReturnValue([]);
                raidEventGroups.loadEventGroups.mockResolvedValue({ groups: [], error: null });
            }
        });

        it("keeps a name the dialog sends and the schema's template channel, refuses a new channel with neither name nor category", async () => {
            channelArchiveStore.saveCategorySchema("g1", "cat-eh", { schema: "{raid}", templateChannelId: "c2" });
            createFromTemplate.mockResolvedValue({ id: "c9", name: "mein-kanal" });
            await createEvent({ guildId: "g1", user, body: body({ channelId: "", newChannel: { name: "Mein Kanal", categoryId: "cat-eh" } }) });
            expect(createFromTemplate).toHaveBeenCalledWith("g1", { name: "mein-kanal", parentId: "cat-eh", templateChannelId: "c2" });
            const missing = await createEvent({ guildId: "g1", user, body: body({ channelId: "", newChannel: {} }) });
            expect(missing.error.code).toBe("no_channel");
            expect(eventStore.listEvents("g1")).toHaveLength(1);
        });

        it("lets the dialog pick the signup source against the category's default", async () => {
            // c2 sits in an EventHelper category, the dialog says Raid-Helper
            mockCreateEvent.mockResolvedValue({ id: "rh-2" });
            const rh = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2", signupSource: "raidhelper", templateId: "", raidTemplateId: "tpl-t5" }) });
            expect(rh.body).toEqual({ id: "rh-2", channelId: "c2" });
            // the raid template's linked Raid-Helper template stands in for the missing id
            expect(mockCreateEvent).toHaveBeenCalledWith(expect.objectContaining({ templateId: "rh-9" }));
            // c1 is a Raid-Helper category, the dialog says EventHelper
            const own = await createEvent({ guildId: "g1", user, body: body({ channelId: "c1", signupSource: "eventhelper" }) });
            expect(own.body.source).toBe("eventhelper");
        });
    });

    describe("Ankündigung beim Anlegen (#306)", () => {
        it("kündigt ein neues eigenes Event an und meldet das Ergebnis zurück", async () => {
            const result = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2" }) });
            expect(announceEvent).toHaveBeenCalledWith(result.body.id, { want: undefined });
            expect(result.body.announced).toBe(true);
            expect(result.body.announceError).toBeNull();
        });

        it("reicht den Schalter des Dialogs durch", async () => {
            await createEvent({ guildId: "g1", user, body: body({ channelId: "c2", announce: true }) });
            expect(announceEvent).toHaveBeenCalledWith(expect.any(String), { want: true });
            await createEvent({ guildId: "g1", user, body: body({ channelId: "c2", announce: false }) });
            expect(announceEvent).toHaveBeenLastCalledWith(expect.any(String), { want: false });
        });

        it("lässt das Event stehen, wenn die Ankündigung nicht rausgeht", async () => {
            announceEvent.mockResolvedValueOnce({ announced: false, error: "Kein Ping-Kanal." });
            const result = await createEvent({ guildId: "g1", user, body: body({ channelId: "c2" }) });
            expect(result.status).toBe(201);
            expect(result.body.announceError).toBe("Kein Ping-Kanal.");
            expect(eventStore.getEvent(result.body.id)).toBeTruthy();
        });
    });

    describe("updateEvent (PATCH /api/raids)", () => {
        const own = () => eventStore.createEvent({
            guildId: "g1", channelId: "c2", categoryId: "cat-eh", title: "Kara", startTime: startTimeOf("01-10-2026", "20:00"),
            instanceIds: ["kara"], raidTemplateId: "tpl-x",
        }).event;

        it("changes date, plan and text of an own event and refreshes its message", async () => {
            const ev = own();
            const result = await updateEvent({ guildId: "g1", body: {
                id: ev.id, title: "Kara Freitag", date: "2026-10-02", time: "19:30", size: 10,
                composition: { tank: 2, healer: 2, ranged: { min: 2, max: 4 } }, requiredBuffs: ["kings"],
            } });
            expect(result.status).toBe(200);
            expect(eventStore.getEvent(ev.id)).toMatchObject({
                title: "Kara Freitag", startTime: startTimeOf("02-10-2026", "19:30"), channelId: "c2", raidTemplateId: "tpl-x",
                composition: { tank: 2, healer: 2, ranged: 2 }, compositionMax: { ranged: 4 }, requiredBuffs: ["kings"],
            });
            expect(refreshEventMessage).toHaveBeenCalledWith(ev.id);
            expect(scheduleOverviewSync).toHaveBeenCalledWith();
            expect(scheduleNewestRaids).toHaveBeenCalled();
        });

        it("counts the deadline hours from the (new) Berlin start and stores the switches", async () => {
            const ev = own();
            await updateEvent({ guildId: "g1", body: { id: ev.id, date: "2026-10-03", signupDeadlineHours: 24, autoSuggest: true, fairness: true } });
            expect(eventStore.getEvent(ev.id)).toMatchObject({
                signupDeadline: startTimeOf("02-10-2026", "20:00"), autoSuggest: true, fairness: true,
            });
            await updateEvent({ guildId: "g1", body: { id: ev.id, signupDeadlineHours: 0 } });
            expect(eventStore.getEvent(ev.id).signupDeadline).toBe(0);
        });

        it("ändert den Emoji-Stil und schreibt ihn ins Verlaufsprotokoll", async () => {
            const ev = own();
            expect(eventStore.getEvent(ev.id).emojiStyle).toBe("arcane");
            await updateEvent({ guildId: "g1", body: { id: ev.id, emojiStyle: "parchment" }, user: { id: "u1" }, byName: "Orga" });
            expect(eventStore.getEvent(ev.id)).toMatchObject({ emojiStyle: "parchment", instanceIds: ["kara"] });
            const log = eventStore.getEvent(ev.id).log || [];
            expect(log[log.length - 1].detail).toContain("Emoji-Stil");
            // an unknown style is the default, never stored as it came
            await updateEvent({ guildId: "g1", body: { id: ev.id, emojiStyle: "neon" } });
            expect(eventStore.getEvent(ev.id).emojiStyle).toBe("arcane");
        });

        it("ändert Farbe und Bild, hält den Rest fest und schreibt es ins Verlaufsprotokoll (#307)", async () => {
            const ev = own();
            await updateEvent({ guildId: "g1", body: { id: ev.id, color: "#ff8800", image: { mode: "banner", url: "https://cdn.example/a.png" } }, user: { id: "u1" }, byName: "Orga" });
            expect(eventStore.getEvent(ev.id)).toMatchObject({
                color: "#ff8800", image: { mode: "banner", url: "https://cdn.example/a.png" }, instanceIds: ["kara"],
            });
            const log = eventStore.getEvent(ev.id).log || [];
            expect(log[log.length - 1].detail).toContain("Farbe");
            expect(log[log.length - 1].detail).toContain("Bild");
            // zurücksetzen geht: "" ist ein Wert, kein fehlendes Feld
            await updateEvent({ guildId: "g1", body: { id: ev.id, color: "", image: { mode: "thumbnail", url: "" } } });
            expect(eventStore.getEvent(ev.id)).toMatchObject({ color: "", image: { mode: "thumbnail", url: "" } });
            expect((await updateEvent({ guildId: "g1", body: { id: ev.id, color: "rot" } })).error).toMatchObject({ code: "invalid_plan" });
        });

        it("keeps the time when only the date changes", async () => {
            const ev = own();
            await updateEvent({ guildId: "g1", body: { id: ev.id, date: "2026-10-08" } });
            expect(eventStore.getEvent(ev.id).startTime).toBe(startTimeOf("08-10-2026", "20:00"));
        });

        it("lets absences and attendances follow a raid moved to another day, not a mere rename", async () => {
            const ev = own();
            await updateEvent({ guildId: "g1", body: { id: ev.id, title: "Kara neu" } });
            expect(availability.applyToEvent).not.toHaveBeenCalled();
            await updateEvent({ guildId: "g1", body: { id: ev.id, date: "2026-10-08" } });
            expect(availability.applyToEvent).toHaveBeenCalledWith(ev.id);
        });

        it("lets them follow a raid another leader takes over - entries may be limited to leaders", async () => {
            const ev = own();
            await updateEvent({ guildId: "g1", body: { id: ev.id, leaderId: ev.leaderId } });
            expect(availability.applyToEvent).not.toHaveBeenCalled();
            await updateEvent({ guildId: "g1", body: { id: ev.id, leaderId: "200000000000000077" } });
            expect(availability.applyToEvent).toHaveBeenCalledWith(ev.id);
        });

        it("refuses Raid-Helper events, unknown or foreign events and a bad plan", async () => {
            expect((await updateEvent({ guildId: "g1", body: { id: "123456" } })).error.code).toBe("not_own_event");
            expect((await updateEvent({ guildId: "g1", body: { id: "eh-missing" } })).error.code).toBe("not_found");
            const ev = own();
            expect((await updateEvent({ guildId: "g2", body: { id: ev.id, title: "x" } })).error.code).toBe("not_found");
            expect((await updateEvent({ guildId: "g1", body: { id: ev.id, size: 10, composition: { tank: 6, healer: 6 } } })).error.code).toBe("invalid_plan");
            expect(refreshEventMessage).not.toHaveBeenCalled();
        });

        it("logs who edited what on the event, and refuses a cancelled event (#288)", async () => {
            const ev = own();
            await updateEvent({ guildId: "g1", body: { id: ev.id, title: "Kara Freitag", size: 10, time: "20:00" }, user: { id: "orga", name: "Orga" } });
            // only the fields that really changed: the time was sent unchanged
            expect(eventStore.getEvent(ev.id).log).toEqual([
                expect.objectContaining({ action: "edit", by: "orga", byName: "Orga", detail: "Titel" }),
            ]);
            eventStore.setEventState(ev.id, { status: "cancelled" });
            expect((await updateEvent({ guildId: "g1", body: { id: ev.id, title: "x" } })).error.code).toBe("cancelled");
        });

        it("keeps the Discord event in step and never lets it fail the edit (#305)", async () => {
            const ev = own();
            discordEvent.syncForEvent.mockResolvedValueOnce({ warning: "Recht fehlt" });
            const result = await updateEvent({ guildId: "g1", body: { id: ev.id, title: "Neu", voiceChannelId: "v1" } });
            expect(discordEvent.syncForEvent).toHaveBeenCalledWith(ev.id);
            expect(result.body.discordEventError).toBe("Discord-Event: Recht fehlt");
            expect(eventStore.getEvent(ev.id)).toMatchObject({ title: "Neu", voiceChannelId: "v1" });
            // the two new fields are named in the log
            expect(eventStore.getEvent(ev.id).log[0].detail).toContain("Sprachkanal");
        });

        it("sets and clears the optional duration from the dialog (#305)", async () => {
            const ev = own();
            expect(ev.durationMinutes).toBeNull();
            const set = await updateEvent({ guildId: "g1", body: { id: ev.id, durationMinutes: 210 } });
            expect(set.body.event.durationMinutes).toBe(210);
            expect(eventStore.getEvent(ev.id).log[0].detail).toContain("Dauer");
            const cleared = await updateEvent({ guildId: "g1", body: { id: ev.id, durationMinutes: null } });
            expect(cleared.status).toBe(200);
            expect(eventStore.getEvent(ev.id).durationMinutes).toBeNull();
        });

        it("links a raid as the continuation of an earlier one of the same raid ID, clears it with \"\" and refuses a bad one", async () => {
            const first = own();
            const later = eventStore.createEvent({
                guildId: "g1", channelId: "c2", categoryId: "cat-eh", title: "Kara Teil 2", startTime: startTimeOf("03-10-2026", "20:00"), instanceIds: ["kara"],
            }).event;
            expect(eventStore.getEvent(later.id).continuationOf).toBe("");
            const set = await updateEvent({ guildId: "g1", body: { id: later.id, continuationOf: first.id } });
            expect(set.status).toBe(200);
            expect(eventStore.getEvent(later.id).continuationOf).toBe(first.id);
            // the other way round: the continued raid has to start first
            const back = await updateEvent({ guildId: "g1", body: { id: first.id, continuationOf: later.id } });
            expect(back.error).toMatchObject({ status: 400, code: "invalid_continuation" });
            expect((await updateEvent({ guildId: "g1", body: { id: later.id, continuationOf: "eh-missing" } })).error.code).toBe("invalid_continuation");
            // a valid link carries no notice
            expect(set.body.notice).toBeNull();
            // the dialog sends the link along unchanged: moving B into the next raid ID saves,
            // the link rests and the answer says so (no 400)
            const moved = await updateEvent({ guildId: "g1", body: { id: later.id, date: "2026-10-08", continuationOf: first.id } });
            expect(moved.status).toBe(200);
            expect(eventStore.getEvent(later.id).continuationOf).toBe(first.id);
            expect(moved.body.notice).toContain("passt nicht mehr");
            // any later edit without the field keeps reporting the resting link
            const other = await updateEvent({ guildId: "g1", body: { id: later.id, title: "Kara Teil 2b" } });
            expect(other.body.notice).toContain("passt nicht mehr");
            expect(other.body.notice).toContain(first.title);
            // a category orga outside the continued raid's category does not read its title
            const foreign = await updateEvent({ guildId: "g1", categoryScope: new Set(["other"]), body: { id: later.id, title: "Kara Teil 2c" } });
            expect(foreign.body.notice).toMatch(/^Fortsetzung von dem verknüpften Raid passt nicht mehr/);
            const inScope = await updateEvent({ guildId: "g1", categoryScope: new Set(["cat-eh"]), body: { id: later.id, title: "Kara Teil 2d" } });
            expect(inScope.body.notice).toContain(first.title);
            // a new target that does not fit is still refused
            const second = eventStore.createEvent({
                guildId: "g1", channelId: "c3", categoryId: "cat-eh", title: "Kara Teil 3", startTime: startTimeOf("01-10-2026", "21:00"), instanceIds: ["kara"],
            }).event;
            expect((await updateEvent({ guildId: "g1", body: { id: later.id, continuationOf: second.id } })).error.code).toBe("invalid_continuation");
            // a target outside the orga's categories is refused (#729)
            const scoped = await updateEvent({ guildId: "g1", categoryScope: new Set(["other"]), body: { id: second.id, continuationOf: first.id } });
            expect(scoped.error).toMatchObject({ status: 400, code: "invalid_continuation" });
            const log = eventStore.getEvent(later.id).log || [];
            expect(JSON.stringify(log)).toContain("Fortsetzung");
            const cleared = await updateEvent({ guildId: "g1", body: { id: later.id, continuationOf: "" } });
            expect(cleared.status).toBe(200);
            expect(eventStore.getEvent(later.id).continuationOf).toBe("");
        });

        it("still saves when the message cannot be refreshed, and says so", async () => {
            refreshEventMessage.mockRejectedValueOnce(new Error("Bot offline"));
            const ev = own();
            const result = await updateEvent({ guildId: "g1", body: { id: ev.id, title: "Neu" } });
            expect(result.body).toMatchObject({ messageError: "Bot offline" });
            expect(eventStore.getEvent(ev.id).title).toBe("Neu");
        });
    });
});
