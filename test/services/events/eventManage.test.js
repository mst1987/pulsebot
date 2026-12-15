// Event verwalten (#288): the service behind the web menu and the Discord
// message — move, close/open, sign raiders up and off, cancel, reopen, the log.
// Stores run for real on an in-memory fs; Discord, the message, the talk
// overview and every DM/ping are mocks.
jest.mock("fs", () => require("../../helpers/memoryFs").memoryFs());
jest.mock("../../../src/services/discord/discord", () => require("../../helpers/discordMock").withClientHelpers({
    listAllChannels: jest.fn(() => []),
    resolveUserNames: jest.fn(async () => ({})),
    listMembersWithRoles: jest.fn(async () => ({ members: [], error: null })),
    listHumanMembers: jest.fn(async () => ({ members: [], error: null })),
    memberRoleIds: jest.fn(async () => null),
    getClient: jest.fn(() => null),
}));
jest.mock("../../../src/services/discord/discordChannels", () => ({
    editChannel: jest.fn(async (id, { name }) => ({ id, name })),
    placeChannel: jest.fn(async () => true),
    archiveChannel: jest.fn(async (id) => ({ id, name: "mi-24-09-ssc-tk", fromParentId: "cat", fromCategory: "Raids", guildId: "g1" })),
    discordErrorText: jest.requireActual("../../../src/services/discord/discordChannels").discordErrorText,
}));
jest.mock("../../../src/services/discord/channelNaming", () => ({ ...jest.requireActual("../../../src/services/discord/channelNaming"), deriveChannelName: jest.fn() }));
jest.mock("../../../src/services/events/eventMessage", () => ({ refreshEventMessage: jest.fn(async () => null) }));
jest.mock("../../../src/services/talk/talkOverview", () => ({ scheduleOverviewSync: jest.fn() }));
jest.mock("../../../src/services/talk/newestRaids", () => ({ scheduleNewestRaids: jest.fn() }));
jest.mock("../../../src/services/discord/pingDelivery", () => ({
    deliverUserPing: jest.fn(async () => ({})),
    sendDms: jest.fn(async (ids) => ({ sent: ids, failed: [] })),
}));
jest.mock("../../../src/stores/settings/settingsStore", () => ({ getConfig: jest.fn(() => ({})) }));
jest.mock("../../../src/services/setup/setupEditor", () => ({ setupSummary: jest.fn(() => null) }));
jest.mock("../../../src/services/setup/setupMessage", () => ({ refreshSetupMessage: jest.fn(async () => null) }));
// #305: the Discord event rides along — mocked here, so the calls can be asserted.
jest.mock("../../../src/services/discord/discordEvent", () => ({
    syncForEvent: jest.fn(async () => ({ skipped: "disabled" })),
    cancelForEvent: jest.fn(async () => ({ skipped: "none" })),
    reopenForEvent: jest.fn(async () => ({ skipped: "disabled" })),
    deleteForEvent: jest.fn(async () => ({ skipped: "none" })),
    warningOf: (r) => (r && r.warning ? `Discord-Event: ${r.warning}` : ""),
}));
// Absences and attendances follow a moved or reopened raid — mocked, so the call can be asserted.
jest.mock("../../../src/services/signups/availability", () => ({ applyToEvent: jest.fn(async () => []) }));

const { DateTime } = require("luxon");
const fs = require("fs");
const discordChannels = require("../../../src/services/discord/discordChannels");
const channelNaming = require("../../../src/services/discord/channelNaming");
const { refreshEventMessage } = require("../../../src/services/events/eventMessage");
const { refreshSetupMessage } = require("../../../src/services/setup/setupMessage");
const { scheduleOverviewSync } = require("../../../src/services/talk/talkOverview");
const { scheduleNewestRaids } = require("../../../src/services/talk/newestRaids");
const { deliverUserPing, sendDms } = require("../../../src/services/discord/pingDelivery");
const { cardText, cardColor } = require("../../helpers/cardText");
const { KIND_COLORS } = require("../../../src/utils/discord/card");
const { isCardPayload } = require("../../helpers/card");
const discord = require("../../../src/services/discord/discord");
const settings = require("../../../src/stores/settings/settingsStore");
const eventStore = require("../../../src/stores/events/eventStore");
const signupStore = require("../../../src/stores/events/signupStore");
const profiles = require("../../../src/stores/roster/raiderProfileStore");
const reminderStore = require("../../../src/stores/events/reminderStore");
const archiveStore = require("../../../src/stores/discord/channelArchiveStore");
const signupService = require("../../../src/services/signups/signupService");
const discordEvent = require("../../../src/services/discord/discordEvent");
const availability = require("../../../src/services/signups/availability");
const manage =require("../../../src/services/events/eventManage");
const { makeClient, makeChannel } = require("../../helpers/discordClient");

const ZONE = "Europe/Berlin";
const ORGA = { id: "900000000000000001", name: "Orga" };
const RAIDER = "800000000000000001";
const OTHER = "800000000000000002";
const day = (days, time = "19:30") => {
    const d = DateTime.now().setZone(ZONE).plus({ days }).startOf("day");
    const [h, m] = time.split(":").map(Number);
    return d.set({ hour: h, minute: m });
};

let event;
function seed(over = {}) {
    const start = day(7);
    const { event: created } = eventStore.createEvent({
        guildId: "g1", channelId: "c1", channelName: "mi-24-09-ssc-tk", categoryId: "cat", categoryName: "Raids",
        title: "SSC + TK", startTime: Math.floor(start.toSeconds()), signupDeadline: Math.floor(start.toSeconds()) - 24 * 3600,
        instanceIds: ["ssc", "tk"], size: 25, ...over,
    });
    return created;
}
function signUp(userId, character, spec, status = "signed") {
    profiles.addCharacter(userId, { name: character, className: spec.split("-")[0], specs: [{ key: spec }] });
    return signupStore.saveSignup(event.id, userId, { character, spec, status });
}

beforeEach(() => {
    fs.__store.clear();
    jest.clearAllMocks();
    settings.getConfig.mockReturnValue({});
    discord.listAllChannels.mockReturnValue([{ id: "c1", name: "mi-24-09-ssc-tk", parentId: "cat" }]);
    event = seed();
});

describe("moving an event", () => {
    const target = day(9, "20:00");

    it("previews the new date, the deadline at the same distance, the channel's new name and who hears of it", async () => {
        channelNaming.deriveChannelName.mockResolvedValue({
            name: "fr-26-09-ssc-tk", source: "previous", fromChannelId: "c1", label: "abgeleitet aus #mi-24-09-ssc-tk", detail: "Datum 24-09 → 26-09",
        });
        signUp(RAIDER, "Thorwald", "Warrior-Protection");
        signUp(OTHER, "Ysolde", "Priest-Holy", "absence");
        const { plan } = await manage.movePlan({ guildId: "g1", eventId: event.id, date: target.toISODate(), time: "20:00" });
        expect(plan.to.startTime).toBe(Math.floor(target.toSeconds()));
        expect(plan.signupDeadline).toBe(plan.to.startTime - 24 * 3600);
        expect(plan.channel).toMatchObject({ current: "mi-24-09-ssc-tk", next: "fr-26-09-ssc-tk", rename: true, label: "abgeleitet aus #mi-24-09-ssc-tk" });
        // the one who signed off is not told
        expect(plan.recipients).toBe(1);
        expect(channelNaming.deriveChannelName).toHaveBeenCalledWith(expect.objectContaining({ fromEventId: event.id, excludeChannelId: "c1", date: target.toISODate() }));
        // nothing changed yet
        expect(eventStore.getEvent(event.id).startTime).toBe(event.startTime);
    });

    it("keeps a hand-made channel name and says why", async () => {
        channelNaming.deriveChannelName.mockResolvedValue({ name: "raid-26-09", source: "default", fromChannelId: "c1", label: "Standard-Schema" });
        const { plan } = await manage.movePlan({ guildId: "g1", eventId: event.id, date: target.toISODate(), time: "20:00" });
        expect(plan.channel.rename).toBe(false);
        expect(plan.channel.next).toBe("mi-24-09-ssc-tk");
        expect(plan.channel.reason).toMatch(/kein Datum/);
    });

    it("renames by the category schema only when the channel still carries the old day's schema name", async () => {
        channelNaming.deriveChannelName
            .mockResolvedValueOnce({ name: "raid-26-09", source: "schema", label: "nach Schema der Kategorie" })
            .mockResolvedValueOnce({ name: "mi-24-09-ssc-tk", source: "schema" });
        expect((await manage.movePlan({ guildId: "g1", eventId: event.id, date: target.toISODate(), time: "20:00" })).plan.channel.rename).toBe(true);
        channelNaming.deriveChannelName
            .mockResolvedValueOnce({ name: "raid-26-09", source: "schema" })
            .mockResolvedValueOnce({ name: "raid-24-09", source: "schema" });
        expect((await manage.movePlan({ guildId: "g1", eventId: event.id, date: target.toISODate(), time: "20:00" })).plan.channel.rename).toBe(false);
    });

    it("refuses a past date, an unchanged date, garbage and a Raid-Helper id", async () => {
        const past = day(-2);
        expect((await manage.movePlan({ guildId: "g1", eventId: event.id, date: past.toISODate(), time: "19:30" })).error.code).toBe("past");
        const same = DateTime.fromSeconds(event.startTime, { zone: ZONE });
        expect((await manage.movePlan({ guildId: "g1", eventId: event.id, date: same.toISODate(), time: same.toFormat("HH:mm") })).error.code).toBe("unchanged");
        expect((await manage.movePlan({ guildId: "g1", eventId: event.id, date: "morgen", time: "x" })).error.code).toBe("invalid_time");
        expect((await manage.movePlan({ guildId: "g1", eventId: "1234567", date: target.toISODate(), time: "20:00" })).error.code).toBe("not_own_event");
        expect((await manage.movePlan({ guildId: "g2", eventId: event.id, date: target.toISODate(), time: "20:00" })).error.code).toBe("not_found");
    });

    it("keeps track of the leader's name behind a channel name another raid has", async () => {
        const name = (over) => ({ name: "fr-26-09-ssc-tk", baseName: "fr-26-09-ssc-tk", channelSuffix: "", source: "schema", ...over });
        // the channel still carries its old day's schema name, whatever stands behind it: it follows
        eventStore.updateEvent(event.id, { channelName: "mi-24-09-ssc-tk-joe", channelSuffix: "joe" });
        channelNaming.deriveChannelName
            .mockResolvedValueOnce(name({ name: "fr-26-09-ssc-tk-joe", channelSuffix: "joe" }))
            .mockResolvedValueOnce(name({ name: "mi-24-09-ssc-tk", baseName: "mi-24-09-ssc-tk" }));
        discord.listAllChannels.mockReturnValue([{ id: "c1", name: "mi-24-09-ssc-tk-joe", parentId: "cat" }]);
        await manage.moveEvent({ guildId: "g1", eventId: event.id, date: target.toISODate(), time: "20:00", notify: false, user: ORGA });
        expect(channelNaming.deriveChannelName).toHaveBeenCalledWith(expect.objectContaining({ unique: true, leaderId: event.leaderId }));
        expect(eventStore.getEvent(event.id)).toMatchObject({ channelName: "fr-26-09-ssc-tk-joe", channelSuffix: "joe" });
        // alone on its new day: the name goes back to the plain one
        const later = day(10, "20:00");
        channelNaming.deriveChannelName.mockResolvedValue(name({ name: "mo-29-09-ssc-tk", source: "previous", fromChannelId: "c1" }));
        await manage.moveEvent({ guildId: "g1", eventId: event.id, date: later.toISODate(), time: "20:00", notify: false, user: ORGA });
        expect(eventStore.getEvent(event.id)).toMatchObject({ channelName: "mo-29-09-ssc-tk", channelSuffix: "" });
    });

    it("moves, renames the channel, re-arms the reminders, notes it in the channel and logs who did it", async () => {
        channelNaming.deriveChannelName.mockResolvedValue({ name: "fr-26-09-ssc-tk", source: "previous", fromChannelId: "c1", placement: { afterChannelId: "c0" } });
        signUp(RAIDER, "Thorwald", "Warrior-Protection");
        reminderStore.markSent(event.id, "missing");
        const result = await manage.moveEvent({ guildId: "g1", eventId: event.id, date: target.toISODate(), time: "20:00", user: ORGA, byName: "Orga" });
        expect(result.error).toBeUndefined();
        const moved = eventStore.getEvent(event.id);
        expect(moved.startTime).toBe(Math.floor(target.toSeconds()));
        expect(moved.channelName).toBe("fr-26-09-ssc-tk");
        expect(discordChannels.editChannel).toHaveBeenCalledWith("c1", { name: "fr-26-09-ssc-tk" });
        expect(discordChannels.placeChannel).toHaveBeenCalledWith("c1", { afterChannelId: "c0" });
        expect(reminderStore.getSent(event.id).missing).toBeUndefined();
        expect(refreshEventMessage).toHaveBeenCalledWith(event.id);
        expect(scheduleOverviewSync).toHaveBeenCalled();
        expect(scheduleNewestRaids).toHaveBeenCalled();
        expect(deliverUserPing).toHaveBeenCalledWith(expect.objectContaining({ userIds: [RAIDER], text: expect.any(Function) }));
        // #894: always the raid's server, there is no target any more
        expect(deliverUserPing.mock.calls[0][0]).not.toHaveProperty("target");
        // the note in the channel comes in the server language (pingDelivery picks it)
        const note = deliverUserPing.mock.calls[0][0].text;
        expect(note("en")).toContain("has been moved");
        expect(note("de")).toMatch(/^📅 \*\*SSC \+ TK\*\* wurde verschoben: jetzt <t:\d+:d> <t:\d+:t> \(<t:\d+:R>\)\.$/);
        expect(result.body.message).toMatch(/Kanal heißt jetzt #fr-26-09-ssc-tk/);
        expect(moved.log.at(-1)).toMatchObject({ action: "move", by: ORGA.id, byName: "Orga", detail: expect.stringContaining("Kanal #fr-26-09-ssc-tk") });
    });

    it("leaves the channel and the raiders alone when asked, and reports a rename Discord refuses", async () => {
        channelNaming.deriveChannelName.mockResolvedValue({ name: "fr-26-09-ssc-tk", source: "previous", fromChannelId: "c1" });
        signUp(RAIDER, "Thorwald", "Warrior-Protection");
        await manage.moveEvent({ guildId: "g1", eventId: event.id, date: target.toISODate(), time: "20:00", renameChannel: false, notify: false, user: ORGA });
        expect(discordChannels.editChannel).not.toHaveBeenCalled();
        expect(deliverUserPing).not.toHaveBeenCalled();

        discordChannels.editChannel.mockRejectedValueOnce(Object.assign(new Error("Missing Permissions"), { code: 50013 }));
        const later = day(10, "20:00");
        const result = await manage.moveEvent({ guildId: "g1", eventId: event.id, date: later.toISODate(), time: "20:00", notify: false, user: ORGA });
        expect(result.body.warnings).toEqual(["Kanal nicht umbenannt: fehlende Rechte"]);
        expect(eventStore.getEvent(event.id).startTime).toBe(Math.floor(later.toSeconds()));
    });
});

describe("closing and opening the signup", () => {
    it("closes: members may only sign off, the orga still signs people up; logged both ways", async () => {
        const closed = await manage.setSignupsOpen({ guildId: "g1", eventId: event.id, open: false, user: ORGA, byName: "Orga" });
        expect(closed.body.message).toMatch(/geschlossen/);
        const ev = eventStore.getEvent(event.id);
        expect(ev.signupsClosed).toBe(true);
        expect(signupService.allowedStatuses(ev)).toEqual(["absence"]);
        profiles.addCharacter(RAIDER, { name: "Thorwald", className: "Warrior", specs: [{ key: "Warrior-Protection" }] });
        const member = await signupService.submitSignup(event.id, RAIDER, { character: "Thorwald", spec: "Warrior-Protection", status: "signed" }, { roleIds: [] });
        expect(member.code).toBe("closed");
        const off = await signupService.submitSignup(event.id, RAIDER, { status: "absence" }, { roleIds: [] });
        expect(off.error).toBeUndefined();
        expect((await manage.setSignupsOpen({ guildId: "g1", eventId: event.id, open: false, user: ORGA })).error.code).toBe("unchanged");

        await manage.setSignupsOpen({ guildId: "g1", eventId: event.id, open: true, user: ORGA, byName: "Orga" });
        expect(eventStore.getEvent(event.id).signupsClosed).toBe(false);
        expect(eventStore.getEvent(event.id).log.map((l) => l.action)).toEqual(["close", "open"]);
        expect(refreshEventMessage).toHaveBeenCalledTimes(2);
    });
});

describe("signing raiders up and off as the orga", () => {
    it("signs up with a profile character, bypassing a closed signup", async () => {
        profiles.addCharacter(RAIDER, { name: "Thorwald", className: "Warrior", specs: [{ key: "Warrior-Protection" }] });
        eventStore.setEventState(event.id, { signupsClosed: true });
        const result = await manage.addRaider({ guildId: "g1", eventId: event.id, userId: RAIDER, character: "Thorwald", spec: "Warrior-Protection", status: "late", user: ORGA, byName: "Orga" });
        expect(result.body.profileChanged).toBe(false);
        expect(signupStore.getSignup(event.id, RAIDER)).toMatchObject({ character: "Thorwald", spec: "Warrior-Protection", status: "late" });
        expect(eventStore.getEvent(event.id).log.at(-1)).toMatchObject({ action: "add", detail: expect.stringContaining("Thorwald") });
    });

    it("adds a character the profile does not know yet, and refuses a spec of another class", async () => {
        const result = await manage.addRaider({ guildId: "g1", eventId: event.id, userId: RAIDER, character: "Neuling", spec: "Mage-Frost", user: ORGA });
        expect(result.body.profileChanged).toBe(true);
        expect(profiles.getProfile(RAIDER).characters.map((c) => c.name)).toEqual(["Neuling"]);
        expect(signupStore.getSignup(event.id, RAIDER).status).toBe("signed");
        const wrong = await manage.addRaider({ guildId: "g1", eventId: event.id, userId: RAIDER, character: "Neuling", spec: "Priest-Holy", user: ORGA });
        expect(wrong.error.code).toBe("spec");
        expect((await manage.addRaider({ guildId: "g1", eventId: event.id, userId: "x", character: "A", spec: "Mage-Frost" })).error.code).toBe("bad_request");
    });

    describe("keepProfiles (#1072, a holder of only the server-admin rank)", () => {
        const add = (over) => manage.addRaider({ guildId: "g1", eventId: event.id, userId: RAIDER, character: "Thorwald", spec: "Warrior-Protection", user: ORGA, keepProfiles: true, ...over });

        it("signs up a character that exists, with its spec", async () => {
            profiles.addCharacter(RAIDER, { name: "Thorwald", className: "Warrior", specs: [{ key: "Warrior-Protection" }] });
            const result = await add();
            expect(result.body.profileChanged).toBe(false);
            expect(signupStore.getSignup(event.id, RAIDER)).toMatchObject({ character: "Thorwald" });
        });

        it("changes no profile of another account: no new character, no new spec, no alternate", async () => {
            expect((await add()).error.code).toBe("character");
            expect(profiles.getProfile(RAIDER).characters).toEqual([]);
            profiles.addCharacter(RAIDER, { name: "Thorwald", className: "Warrior", specs: [{ key: "Warrior-Protection" }] });
            expect((await add({ spec: "Warrior-Fury" })).error.code).toBe("character");
            expect((await add({ alternates: [{ character: "Heilbert", spec: "Priest-Holy" }] })).error.code).toBe("character");
            expect(profiles.getProfile(RAIDER).characters.map((c) => [c.name, c.specs.map((s) => s.key)])).toEqual([["Thorwald", ["Warrior-Protection"]]]);
            expect(signupStore.getSignup(event.id, RAIDER)).toBeFalsy();
        });

        it("still adds to the caller's own profile", async () => {
            const result = await add({ userId: ORGA.id, character: "Selbst", spec: "Mage-Frost" });
            expect(result.body.profileChanged).toBe(true);
        });
    });

    it("takes further own characters as „kann auch mit“ and keeps them on a later single add (#293)", async () => {
        profiles.addCharacter(RAIDER, { name: "Thorwald", className: "Warrior", specs: [{ key: "Warrior-Protection" }] });
        const result = await manage.addRaider({
            guildId: "g1", eventId: event.id, userId: RAIDER, character: "Thorwald", spec: "Warrior-Protection",
            alternates: [{ character: "Heilbert", spec: "Priest-Holy" }], user: ORGA,
        });
        expect(result.body.profileChanged).toBe(true);
        expect(signupStore.getSignup(event.id, RAIDER).characters.map((c) => [c.character, c.spec])).toEqual([["Thorwald", "Warrior-Protection"], ["Heilbert", "Priest-Holy"]]);
        await manage.addRaider({ guildId: "g1", eventId: event.id, userId: RAIDER, character: "Thorwald", spec: "Warrior-Protection", status: "late", user: ORGA });
        expect(signupStore.getSignup(event.id, RAIDER)).toMatchObject({ status: "late", characters: [expect.anything(), expect.objectContaining({ character: "Heilbert" })] });
        // the category allows three: four are refused before anything lands in the profile, naming the limit
        settings.getConfig.mockReturnValue({ categorySignupCharacters: { cat: 3 } });
        const tooMany = ["Aaa", "Bbb", "Ccc"].map((c) => ({ character: c, spec: "Mage-Frost" }));
        const refused = await manage.addRaider({ guildId: "g1", eventId: event.id, userId: RAIDER, character: "Thorwald", spec: "Warrior-Protection", alternates: tooMany, user: ORGA });
        expect(refused.error).toMatchObject({ code: "characters", message: "Höchstens 3 Charaktere je Anmeldung in dieser Kategorie." });
        expect(profiles.getProfile(RAIDER).characters.map((c) => c.name)).not.toContain("Aaa");
    });

    it("signs a raider off entirely and logs it", async () => {
        signUp(RAIDER, "Thorwald", "Warrior-Protection");
        const result = await manage.removeRaider({ guildId: "g1", eventId: event.id, userId: RAIDER, user: ORGA, byName: "Orga" });
        expect(result.body.message).toBe("Thorwald ausgetragen.");
        expect(signupStore.getSignup(event.id, RAIDER)).toBeNull();
        expect((await manage.removeRaider({ guildId: "g1", eventId: event.id, userId: RAIDER })).error.code).toBe("not_signed_up");
        expect(eventStore.getEvent(event.id).log.at(-1)).toMatchObject({ action: "remove", by: ORGA.id });
    });
});

describe("cancelling an event", () => {
    it("wants a reason and an archive category when the channel should go there", async () => {
        expect((await manage.cancelEvent({ guildId: "g1", eventId: event.id, reason: " ", user: ORGA })).error.code).toBe("reason");
        expect((await manage.cancelEvent({ guildId: "g1", eventId: event.id, reason: "Zu wenig Heiler", archiveChannel: true, user: ORGA })).error.code).toBe("no_archive");
        expect(eventStore.getEvent(event.id).status).toBe("active");
    });

    it("marks it cancelled, DMs everyone signed up, archives the channel and blocks every further signup", async () => {
        archiveStore.saveChannelConfig("g1", { archiveCategoryId: "arch" });
        signUp(RAIDER, "Thorwald", "Warrior-Protection");
        signUp(OTHER, "Ysolde", "Priest-Holy", "absence");
        const result = await manage.cancelEvent({ guildId: "g1", eventId: event.id, reason: "Zu wenig Heiler, wir verschieben auf Do.", archiveChannel: true, user: ORGA, byName: "Orga" });
        expect(result.body).toMatchObject({ archived: true, dm: { sent: 1, failed: 0 } });
        const ev = eventStore.getEvent(event.id);
        expect(ev).toMatchObject({ status: "cancelled", signupsClosed: true, cancel: { reason: "Zu wenig Heiler, wir verschieben auf Do.", by: ORGA.id, archived: true } });
        // each DM in the raider's own language (pingDelivery.sendDms draws it per language)
        expect(sendDms).toHaveBeenCalledWith([RAIDER], expect.any(Function));
        const cancelEn = sendDms.mock.calls[0][1]("en");
        expect(isCardPayload(cancelEn)).toBe(true);
        expect(cancelEn.content).toBe("");
        expect(cardText(cancelEn)).toContain("Reason: Zu wenig Heiler");
        expect(cardColor(cancelEn)).toBe(KIND_COLORS.warn);
        const cancelDe = cardText(sendDms.mock.calls[0][1]("de"));
        expect(cancelDe).toMatch(/^## .+ wurde abgesagt\nGrund: Zu wenig Heiler/);
        expect(cancelDe).toMatch(/\*\*Start\*\* <t:\d+:d> <t:\d+:t>/);
        expect(cancelDe).not.toMatch(/:[Ff]>/);
        expect(discordChannels.archiveChannel).toHaveBeenCalledWith("c1", "arch");
        expect(archiveStore.listArchived("g1")).toEqual([expect.objectContaining({ channelId: "c1", by: ORGA.id })]);
        expect(refreshEventMessage).toHaveBeenCalledWith(event.id);
        expect(scheduleOverviewSync).toHaveBeenCalled();
        expect(scheduleNewestRaids).toHaveBeenCalled();
        expect(ev.log.at(-1)).toMatchObject({ action: "cancel", byName: "Orga", detail: expect.stringContaining("Kanal archiviert") });

        // nobody signs up any more — not even the orga — and nothing else can be done to it
        expect(signupService.allowedStatuses(ev, { byOrga: true })).toEqual([]);
        expect((await signupService.submitSignup(event.id, OTHER, { status: "absence" }, { byOrga: true })).code).toBe("cancelled");
        expect((await manage.addRaider({ guildId: "g1", eventId: event.id, userId: OTHER, character: "Ysolde", spec: "Priest-Holy", user: ORGA })).error.code).toBe("cancelled");
        expect((await manage.setSignupsOpen({ guildId: "g1", eventId: event.id, open: true, user: ORGA })).error.code).toBe("cancelled");
    });

    it("sends no DM when switched off and reports DMs that did not arrive", async () => {
        signUp(RAIDER, "Thorwald", "Warrior-Protection");
        await manage.cancelEvent({ guildId: "g1", eventId: event.id, reason: "Serverwartung", notify: false, user: ORGA });
        expect(sendDms).not.toHaveBeenCalled();
        await manage.reopenEvent({ guildId: "g1", eventId: event.id, user: ORGA });
        sendDms.mockResolvedValueOnce({ sent: [], failed: [RAIDER] });
        const result = await manage.cancelEvent({ guildId: "g1", eventId: event.id, reason: "Serverwartung", user: ORGA });
        expect(result.body.warnings).toEqual(["1 DM kam nicht an (DMs geschlossen?)"]);
    });

    it("takes a cancellation back and says the channel is still in the archive", async () => {
        archiveStore.saveChannelConfig("g1", { archiveCategoryId: "arch" });
        await manage.cancelEvent({ guildId: "g1", eventId: event.id, reason: "Zu wenig Heiler", archiveChannel: true, user: ORGA });
        const result = await manage.reopenEvent({ guildId: "g1", eventId: event.id, user: ORGA, byName: "Orga" });
        expect(result.body.message).toMatch(/Archiv/);
        expect(eventStore.getEvent(event.id)).toMatchObject({ status: "active", signupsClosed: false, cancel: null });
        expect(scheduleNewestRaids).toHaveBeenCalledTimes(2);
        expect((await manage.reopenEvent({ guildId: "g1", eventId: event.id, user: ORGA })).error.code).toBe("unchanged");
        expect(eventStore.getEvent(event.id).log.map((l) => l.action)).toEqual(["cancel", "reopen"]);
    });

    it("marks a posted setup message on cancel and restores it on reopen, reporting its failure (#290)", async () => {
        refreshSetupMessage.mockClear();
        refreshSetupMessage.mockResolvedValueOnce("Bot nicht verbunden.");
        const result = await manage.cancelEvent({ guildId: "g1", eventId: event.id, reason: "Zu wenig Heiler", user: ORGA });
        expect(refreshSetupMessage).toHaveBeenCalledWith(event.id);
        expect(result.body.warnings).toEqual(["Setup-Nachricht: Bot nicht verbunden."]);
        await manage.reopenEvent({ guildId: "g1", eventId: event.id, user: ORGA });
        expect(refreshSetupMessage).toHaveBeenCalledTimes(2);
    });
});

describe("deleting an event", () => {
    const fakeClient = (onDelete = jest.fn(async () => ({}))) => {
        // the event message m1 and the setup post m2, both in the raid channel c1
        const channel = makeChannel({ id: "c1", messages: [{ id: "m1", delete: onDelete }, { id: "m2", delete: onDelete }] });
        return { onDelete, fetchMessage: channel.messages.fetch, client: makeClient({ channels: [channel] }) };
    };
    let logSpy;
    beforeEach(() => {
        logSpy = jest.spyOn(console, "log").mockImplementation(() => {});
    });
    afterEach(() => logSpy.mockRestore());

    it("refuses a Raid-Helper id and another server's event", async () => {
        expect((await manage.deleteEvent({ guildId: "g1", eventId: "1234567", user: ORGA })).error.code).toBe("not_own_event");
        expect((await manage.deleteEvent({ guildId: "g2", eventId: event.id, user: ORGA })).error.code).toBe("not_found");
        expect(eventStore.getEvent(event.id)).not.toBeNull();
    });

    it("removes the event, its signups, reminder marks and both messages; no DM, no archive by default", async () => {
        const { client, onDelete, fetchMessage } = fakeClient();
        discord.getClient.mockReturnValue(client);
        eventStore.setEventMessage(event.id, { channelId: "c1", messageId: "m1" });
        eventStore.setEventSetupPost(event.id, { channelId: "c1", messageId: "m2" });
        signUp(RAIDER, "Thorwald", "Warrior-Protection");
        reminderStore.markSent(event.id, "missing");
        const result = await manage.deleteEvent({ guildId: "g1", eventId: event.id, user: ORGA, byName: "Orga" });
        expect(result.body).toMatchObject({ deleted: { eventId: event.id, signups: 1, messages: 2 }, dm: { sent: 0 }, archived: false, warnings: [] });
        expect(eventStore.getEvent(event.id)).toBeNull();
        expect(signupStore.listSignups(event.id)).toEqual([]);
        expect(reminderStore.getSent(event.id)).toEqual({});
        expect(fetchMessage.mock.calls.map((c) => c[0])).toEqual(["m1", "m2"]);
        expect(onDelete).toHaveBeenCalledTimes(2);
        expect(sendDms).not.toHaveBeenCalled();
        expect(discordChannels.archiveChannel).not.toHaveBeenCalled();
        expect(scheduleOverviewSync).toHaveBeenCalled();
        expect(scheduleNewestRaids).toHaveBeenCalled();
        // who deleted what goes to the console — the event's own log is gone
        expect(logSpy).toHaveBeenCalledWith(expect.stringMatching(/Event eh-\S+ „SSC \+ TK“ .*gelöscht von Orga/));
        expect((await manage.deleteEvent({ guildId: "g1", eventId: event.id, user: ORGA })).error.code).toBe("not_found");
    });

    it("counts a message deleted by hand as gone and reports other Discord failures as warnings", async () => {
        const gone = Object.assign(new Error("Unknown Message"), { code: 10008 });
        const denied = Object.assign(new Error("Missing Permissions"), { code: 50013 });
        const onDelete = jest.fn().mockRejectedValueOnce(gone).mockRejectedValueOnce(denied);
        discord.getClient.mockReturnValue(fakeClient(onDelete).client);
        eventStore.setEventMessage(event.id, { channelId: "c1", messageId: "m1" });
        eventStore.setEventSetupPost(event.id, { channelId: "c1", messageId: "m2" });
        const result = await manage.deleteEvent({ guildId: "g1", eventId: event.id, user: ORGA });
        expect(result.status).toBe(200);
        expect(result.body.warnings).toEqual(["Setup-Nachricht nicht gelöscht: fehlende Rechte"]);
        expect(eventStore.getEvent(event.id)).toBeNull();
    });

    it("archives the channel on request (never deletes it) and DMs only a raid ahead that was not cancelled", async () => {
        discord.getClient.mockReturnValue(null);
        archiveStore.saveChannelConfig("g1", { archiveCategoryId: "arch" });
        signUp(RAIDER, "Thorwald", "Warrior-Protection");
        signUp(OTHER, "Ysolde", "Priest-Holy", "absence");
        const result = await manage.deleteEvent({ guildId: "g1", eventId: event.id, archiveChannel: true, notify: true, user: ORGA, byName: "Orga" });
        expect(result.body).toMatchObject({ archived: true, dm: { sent: 1 } });
        expect(sendDms).toHaveBeenCalledWith([RAIDER], expect.any(Function));
        const deleteEn = sendDms.mock.calls[0][1]("en");
        expect(isCardPayload(deleteEn)).toBe(true);
        expect(cardText(deleteEn)).toContain("will not take place");
        expect(cardColor(deleteEn)).toBe(KIND_COLORS.warn);
        expect(cardText(sendDms.mock.calls[0][1]("de"))).toMatch(/findet nicht statt\nDas Event wurde entfernt\./);
        expect(discordChannels.archiveChannel).toHaveBeenCalledWith("c1", "arch");
        expect(archiveStore.listArchived("g1")).toEqual([expect.objectContaining({ channelId: "c1", by: ORGA.id })]);

        sendDms.mockClear();
        event = seed();
        signUp(RAIDER, "Thorwald", "Warrior-Protection");
        await manage.cancelEvent({ guildId: "g1", eventId: event.id, reason: "Zu wenig Heiler", notify: false, user: ORGA });
        await manage.deleteEvent({ guildId: "g1", eventId: event.id, notify: true, user: ORGA });
        expect(sendDms).not.toHaveBeenCalled();
    });

    it("wants an archive category when the channel should go there", async () => {
        expect((await manage.deleteEvent({ guildId: "g1", eventId: event.id, archiveChannel: true, user: ORGA })).error.code).toBe("no_archive");
        expect(eventStore.getEvent(event.id)).not.toBeNull();
    });

    it("deletes a raid that already started only with confirmation, names what is lost and leaves logs and loot alone", async () => {
        discord.getClient.mockReturnValue(null);
        const started = seed({ startTime: Math.floor(Date.now() / 1000) - 3600, signupDeadline: 0 });
        signupStore.saveSignup(started.id, RAIDER, { character: "Thorwald", spec: "Warrior-Protection", status: "signed" });
        const logStore = require("../../../src/stores/loot/logStore");
        const lootStore = require("../../../src/stores/loot/lootStore");
        const log = logStore.saveLog({ reportId: "abc", channelId: "c9", messageId: "m9", title: "Log" });
        logStore.linkEvent(log.id, { eventId: started.id, eventLabel: "SSC + TK", eventStartTime: started.startTime });
        lootStore.addImport(started.id, [{ source: "rclc", rawId: "1", itemId: 30000, character: "Thorwald" }], { eventLabel: "SSC + TK", categoryId: "cat" });

        const { body } = await manage.manageInfo({ guildId: "g1", eventId: started.id });
        expect(body.deletion).toMatchObject({ started: true, signups: 1, logs: 1, loot: 1, canNotify: false });

        const refused = await manage.deleteEvent({ guildId: "g1", eventId: started.id, notify: true, user: ORGA });
        expect(refused.error).toMatchObject({ status: 409, code: "started", message: expect.stringContaining("1 Anmeldung und die Anwesenheit") });
        expect(eventStore.getEvent(started.id)).not.toBeNull();

        const result = await manage.deleteEvent({ guildId: "g1", eventId: started.id, notify: true, confirmStarted: true, user: ORGA });
        expect(result.status).toBe(200);
        expect(sendDms).not.toHaveBeenCalled();
        expect(eventStore.getEvent(started.id)).toBeNull();
        // the log keeps its link and label, the loot its event id and label
        expect(logStore.listLogsForEvent(started.id)).toEqual([expect.objectContaining({ eventLabel: "SSC + TK" })]);
        expect(lootStore.eventsWithLoot()).toEqual([expect.objectContaining({ eventId: started.id, label: "SSC + TK", count: 1 })]);
    });

    it("keeps a series date taken: the mark becomes deleted — also for a hand-made event in a category with a series", async () => {
        discord.getClient.mockReturnValue(null);
        const seriesStore = require("../../../src/stores/events/eventSeriesStore");
        const date = DateTime.fromSeconds(event.startTime, { zone: ZONE }).toISODate();
        seriesStore.setRun("cat", date, { status: "created", at: 1, eventId: event.id, channelName: "mi-24-09-ssc-tk" });
        expect((await manage.deleteEvent({ guildId: "g1", eventId: event.id, user: ORGA, byName: "Orga" })).body.seriesMarked).toBe(true);
        expect(seriesStore.getRuns("cat")[date]).toMatchObject({ status: "deleted", eventId: event.id, deletedBy: "Orga" });
        expect(seriesStore.claimDate("cat", date)).toBe(false);

        // no series and no mark: nothing is written
        const other = seed({ categoryId: "cat2" });
        expect((await manage.deleteEvent({ guildId: "g1", eventId: other.id, user: ORGA })).body.seriesMarked).toBe(false);
        expect(seriesStore.getRuns("cat2")).toEqual({});

        // a series in the category but no mark yet: the date is taken now
        seriesStore.saveSeries({ categoryId: "cat3", enabled: true, weekdays: [1], time: "19:30" });
        const hand = seed({ categoryId: "cat3" });
        await manage.deleteEvent({ guildId: "g1", eventId: hand.id, user: ORGA });
        expect(seriesStore.getRuns("cat3")[DateTime.fromSeconds(hand.startTime, { zone: ZONE }).toISODate()]).toMatchObject({ status: "deleted" });

        // another leader's raid never stood for the series' date: it stays free
        seriesStore.saveSeries({ categoryId: "cat4", enabled: true, weekdays: [1], time: "19:30", leaderId: "someone" });
        const theirs = seed({ categoryId: "cat4", leaderId: RAIDER });
        expect((await manage.deleteEvent({ guildId: "g1", eventId: theirs.id, user: ORGA })).body.seriesMarked).toBe(false);
        expect(seriesStore.getRuns("cat4")).toEqual({});

        // several series: only the one that made the raid loses the date
        const one = seriesStore.saveSeries({ categoryId: "cat5", enabled: true, weekdays: [1], time: "19:30", leaderId: RAIDER });
        const two = seriesStore.saveSeries({ categoryId: "cat5", enabled: true, weekdays: [1], time: "19:30", leaderId: "someone" });
        const made = seed({ categoryId: "cat5", leaderId: RAIDER, seriesId: two.id });
        expect((await manage.deleteEvent({ guildId: "g1", eventId: made.id, user: ORGA })).body.seriesMarked).toBe(true);
        expect(seriesStore.getRuns(one.id)).toEqual({});
        expect(Object.values(seriesStore.getRuns(two.id))).toEqual([expect.objectContaining({ status: "deleted", eventId: made.id })]);

        // a mark of another event on that day stays as it is
        const mine = seed();
        const day2 = DateTime.fromSeconds(mine.startTime, { zone: ZONE }).toISODate();
        seriesStore.setRun("cat", day2, { status: "created", eventId: "eh-someoneelse" });
        await manage.deleteEvent({ guildId: "g1", eventId: mine.id, user: ORGA });
        expect(seriesStore.getRuns("cat")[day2]).toMatchObject({ status: "created", eventId: "eh-someoneelse" });
    });
});

describe("what the menu shows", () => {
    it("lists state, recipients with names, the archive and the log newest first", async () => {
        signUp(RAIDER, "Thorwald", "Warrior-Protection");
        discord.resolveUserNames.mockResolvedValue({ [RAIDER]: "thor" });
        await manage.setSignupsOpen({ guildId: "g1", eventId: event.id, open: false, user: ORGA, byName: "Orga" });
        await manage.setSignupsOpen({ guildId: "g1", eventId: event.id, open: true, user: ORGA, byName: "Orga" });
        const { body } = await manage.manageInfo({ guildId: "g1", eventId: event.id });
        expect(body.event).toMatchObject({ id: event.id, status: "active", signupsClosed: false, channelName: "mi-24-09-ssc-tk" });
        expect(body.recipients).toEqual([{ userId: RAIDER, name: "thor", character: "Thorwald", status: "signed" }]);
        expect(body.counts).toMatchObject({ attending: 1, accounts: 1, size: 25 });
        expect(body.archive).toEqual({ configured: false });
        expect(body.log.map((l) => l.label)).toEqual(["Anmeldung geöffnet", "Anmeldung geschlossen"]);
    });

    it("offers profiles, role holders and signups as raiders, plus the classes for a new character", async () => {
        settings.getConfig.mockReturnValue({ categoryRoles: { cat: ["role1"] } });
        discord.listMembersWithRoles.mockResolvedValue({ members: [{ id: OTHER, displayName: "Ysi" }], error: null });
        signUp(RAIDER, "Thorwald", "Warrior-Protection");
        const { body } = await manage.raiderCandidates({ guildId: "g1", eventId: event.id });
        const thor = body.raiders.find((r) => r.userId === RAIDER);
        expect(thor.characters[0]).toMatchObject({ name: "Thorwald", className: "Warrior", specs: [expect.objectContaining({ key: "Warrior-Protection" })] });
        expect(thor.signup).toMatchObject({ status: "signed" });
        expect(body.raiders.find((r) => r.userId === OTHER)).toMatchObject({ name: "Ysi", characters: [] });
        expect(body.classes.map((c) => c.id)).toContain("Mage");
    });

    describe("ownServerOnly (#1072, a holder of only the server-admin rank)", () => {
        const THIRD = "800000000000000003";
        const FOREIGN = "800000000000000004";
        const ids = (body) => body.raiders.map((r) => r.userId).sort();
        const hasProfile = (id, name) => profiles.addCharacter(id, { name, className: "Mage", specs: [{ key: "Mage-Frost" }] });

        beforeEach(() => {
            hasProfile(FOREIGN, "Fremder");
            hasProfile(OTHER, "Ysolde");
            signUp(RAIDER, "Thorwald", "Warrior-Protection");
        });

        it("offers the profiles of the server's members and of those signed up, none of another server", async () => {
            discord.listHumanMembers.mockResolvedValueOnce({ members: [{ id: OTHER }, { id: THIRD }], error: null });
            const { body } = await manage.raiderCandidates({ guildId: "g1", eventId: event.id, ownServerOnly: true });
            expect(ids(body)).toEqual([RAIDER, OTHER]);
            expect(discord.listHumanMembers).toHaveBeenCalledWith("g1");
            expect(body.raiders.find((r) => r.userId === OTHER).characters[0]).toMatchObject({ name: "Ysolde" });
        });

        it("offers only those signed up when the member list cannot be shown", async () => {
            discord.listHumanMembers.mockResolvedValueOnce({ members: [], error: "boom" });
            const { body } = await manage.raiderCandidates({ guildId: "g1", eventId: event.id, ownServerOnly: true });
            expect(ids(body)).toEqual([RAIDER]);
        });

        it("offers every profile without the option, and asks for no member list", async () => {
            discord.listHumanMembers.mockClear();
            const { body } = await manage.raiderCandidates({ guildId: "g1", eventId: event.id });
            expect(ids(body)).toEqual([RAIDER, OTHER, FOREIGN]);
            expect(discord.listHumanMembers).not.toHaveBeenCalled();
        });
    });
});

describe("the Discord event rides along (#305)", () => {
    it("is synced on a move, cancelled with the event, created anew on reopen and deleted with it", async () => {
        const target = day(9, "20:00");
        channelNaming.deriveChannelName.mockResolvedValue({ name: "mi-24-09-ssc-tk", source: "previous", fromChannelId: "c1" });
        await manage.moveEvent({ guildId: "g1", eventId: event.id, date: target.toISODate(), time: "20:00", user: ORGA });
        expect(discordEvent.syncForEvent).toHaveBeenCalledWith(event.id);

        await manage.cancelEvent({ guildId: "g1", eventId: event.id, reason: "zu wenige Heiler", notify: false, user: ORGA });
        expect(discordEvent.cancelForEvent).toHaveBeenCalledWith(event.id);

        await manage.reopenEvent({ guildId: "g1", eventId: event.id, user: ORGA });
        expect(discordEvent.reopenForEvent).toHaveBeenCalledWith(event.id);

        await manage.deleteEvent({ guildId: "g1", eventId: event.id, user: ORGA });
        // the store no longer knows the event, so the record is read, never written
        expect(discordEvent.deleteForEvent).toHaveBeenCalledWith(expect.objectContaining({ id: event.id }), { store: false });
    });

    it("turns a refusal into a warning and never fails the action", async () => {
        discordEvent.cancelForEvent.mockResolvedValueOnce({ warning: "Recht fehlt" });
        const result = await manage.cancelEvent({ guildId: "g1", eventId: event.id, reason: "Serverabsturz", notify: false, user: ORGA });
        expect(result.status).toBe(200);
        expect(result.body.warnings).toContain("Discord-Event: Recht fehlt");
        expect(eventStore.getEvent(event.id).status).toBe("cancelled");
    });
});

describe("absences and attendances follow the raid (#584)", () => {
    it("are applied after a move and after a reopen, never on a refused move", async () => {
        const target = day(9, "20:00");
        channelNaming.deriveChannelName.mockResolvedValue({ name: "mi-24-09-ssc-tk", source: "previous", fromChannelId: "c1" });
        expect((await manage.moveEvent({ guildId: "g1", eventId: event.id, date: "kaputt", time: "20:00", user: ORGA })).error).toBeTruthy();
        expect(availability.applyToEvent).not.toHaveBeenCalled();

        await manage.moveEvent({ guildId: "g1", eventId: event.id, date: target.toISODate(), time: "20:00", notify: false, user: ORGA });
        expect(availability.applyToEvent).toHaveBeenCalledWith(event.id);
        expect(eventStore.getEvent(event.id).startTime).toBe(Math.floor(target.toSeconds()));

        availability.applyToEvent.mockClear();
        await manage.cancelEvent({ guildId: "g1", eventId: event.id, reason: "zu wenige Heiler", notify: false, user: ORGA });
        expect(availability.applyToEvent).not.toHaveBeenCalled();
        await manage.reopenEvent({ guildId: "g1", eventId: event.id, user: ORGA });
        expect(availability.applyToEvent).toHaveBeenCalledWith(event.id);
        expect(eventStore.getEvent(event.id).status).toBe("active");
    });
});

describe("Raider eintragen je Spielversion (#543)", () => {
    it("legt einen neuen Charakter in der Version des Events an und bietet nur deren Charaktere an", async () => {
        const forever = seed({ title: "Barrow", versionId: "forever", instanceIds: ["forever-barrow"], size: 10 });
        profiles.addCharacter(RAIDER, { name: "Thorwald", className: "Warrior", specs: [{ key: "Warrior-Protection" }] });
        const result = await manage.addRaider({ guildId: "g1", eventId: forever.id, userId: RAIDER, character: "Thorwald Stein", spec: "Warrior-Protection", user: ORGA });
        expect(result.body.profileChanged).toBe(true);
        expect(profiles.getProfile(RAIDER).characters.map((c) => [c.key, c.versionId])).toEqual([
            ["thorwald", "tbc"], ["forever~thorwald stein", "forever"],
        ]);
        expect(signupStore.getSignup(forever.id, RAIDER)).toMatchObject({ character: "Thorwald Stein" });

        const { body } = await manage.raiderCandidates({ guildId: "g1", eventId: forever.id });
        expect(body.raiders.find((r) => r.userId === RAIDER).characters.map((c) => c.name)).toEqual(["Thorwald Stein"]);
        const tbc = await manage.raiderCandidates({ guildId: "g1", eventId: event.id });
        expect(tbc.body.raiders.find((r) => r.userId === RAIDER).characters.map((c) => c.name)).toEqual(["Thorwald"]);
    });
});
