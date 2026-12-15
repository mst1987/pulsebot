// After a confirmation: the other raids of the same category, kind and raid ID
// the raider is still signed up for, the sign-off from them, and the question in
// Discord (setupConfirmBot.js). The stores are the real ones on scratch files.
const mockConfig = {};
jest.mock("../../../src/stores/settings/settingsStore", () => ({ getConfig: () => mockConfig }));
jest.mock("../../../src/services/discord/discord", () => ({
    getClient: jest.fn(), sendDirectMessage: jest.fn(), channelVisible: () => true,
    memberRoleIds: jest.fn(async () => []), postNotice: jest.fn(async () => ({})), guildMembership: jest.fn(async () => ({ member: true })),
}));
jest.mock("../../../src/config/variables", () => ({ publicBaseUrl: "https://eh.example", embedAccentColor: 7 }));

const { MessageFlags } = require("discord.js");
const eventStore = require("../../../src/stores/events/eventStore");
const signupStore = require("../../../src/stores/events/signupStore");
const profiles = require("../../../src/stores/roster/raiderProfileStore");
const signals = require("../../../src/stores/roster/userSignalsStore");
const { otherSignups, signOffOthers, hasConfirmed } = require("../../../src/services/setup/confirmOthers");
const { handleConfirmComponent, parseConfirmId } = require("../../../src/services/setup/setupConfirmBot");
const { raidIdOf } = require("../../../src/utils/time/raidId");
const { tempStoreFile } = require("../../helpers/tempStore");
const { cardText, cardButtons } = require("../../helpers/cardText");

const ANNA = "200000000000000001";
const GUILD = "100000000000000001";
const DAY = 86400;
// the evening of a Wednesday in 2032: the first day of a raid ID, always ahead
const WED = raidIdOf(Date.UTC(2032, 5, 16, 18)) / 1000 + 18 * 3600;

function raid(title, over = {}) {
    const { event, error } = eventStore.createEvent({
        guildId: GUILD, channelId: "c1", categoryId: "cat-pug", title, startTime: WED, versionId: "forever", instanceIds: ["forever-hyjal"], ...over,
    });
    if (error) throw new Error(error);
    return event;
}
const signUp = (event, over = {}) => signupStore.saveSignup(event.id, ANNA, {
    characters: [{ character: "Nerathil Sol", spec: "Mage-Fire" }], status: "signed", ...over,
}, { versionId: event.versionId });
const slot = (userId = ANNA) => ({ userId, character: "Nerathil Sol", classId: "Mage", spec: "Mage-Fire", role: "ranged" });
function place(event, confirmed = "") {
    const groups = [{ index: 1, slots: [slot()] }];
    eventStore.setEventSetup(event.id, { status: "approved", version: 1, groups, bench: [], approved: { version: 1, groups, bench: [] } });
    if (confirmed) eventStore.setEventSetupPost(event.id, { confirmations: { [ANNA]: { status: confirmed, at: 1, by: ANNA } } });
    return eventStore.getEvent(event.id);
}
const statusOf = (event) => (signupStore.getSignup(event.id, ANNA) || {}).status;
const titles = (event, opts) => otherSignups(event, ANNA, opts).map((r) => r.title);

beforeEach(() => {
    eventStore.useFile(tempStoreFile("events.json"));
    signupStore.useFile(tempStoreFile("signups.json"));
    profiles.useFile(tempStoreFile("profiles.json"));
    signals.useFile(tempStoreFile("signals.json"));
    for (const k of Object.keys(mockConfig)) delete mockConfig[k];
    profiles.addCharacter(ANNA, { name: "Nerathil Sol", className: "Mage", specs: ["Mage-Fire"], versionId: "forever" }, { name: "Anna" });
});
afterAll(() => {
    for (const s of [eventStore, signupStore, profiles, signals]) s.useFile(null);
});

describe("otherSignups", () => {
    it("lists the raids of the category and raid ID the raider is signed up for, by start", () => {
        const mine = place(raid("Mittwoch"), "confirmed");
        const fri = raid("Freitag", { startTime: WED + 2 * DAY });
        const thu = raid("Donnerstag", { startTime: WED + DAY });
        for (const e of [mine, fri, thu]) signUp(e);
        signUp(fri, { status: "tentative" });
        place(fri);
        expect(otherSignups(mine, ANNA)).toEqual([
            { id: thu.id, title: "Donnerstag", startTime: WED + DAY, characters: ["Nerathil Sol"], placed: false },
            { id: fri.id, title: "Freitag", startTime: WED + 2 * DAY, characters: ["Nerathil Sol"], placed: true },
        ]);
    });

    it("leaves out every raid that is no choice between the two", () => {
        const mine = place(raid("Mittwoch"), "confirmed");
        const out = {
            nextId: raid("nächste ID", { startTime: WED + 7 * DAY }),
            category: raid("andere Kategorie", { categoryId: "cat-gilde" }),
            server: raid("anderer Server", { guildId: "100000000000000002" }),
            ony: raid("Onyxia", { instanceIds: ["forever-ony"] }),
            cancelled: raid("abgesagter Raid"),
            off: raid("schon abgemeldet"),
            confirmed: raid("auch bestätigt"),
        };
        for (const e of [mine, ...Object.values(out)]) signUp(e);
        signUp(out.off, { status: "absence" });
        eventStore.setEventState(out.cancelled.id, { status: "cancelled" });
        place(out.confirmed, "confirmed");
        raid("nie angemeldet");
        expect(titles(mine)).toEqual([]);
    });

    it("leaves out a raid that has begun", () => {
        const mine = place(raid("Freitag", { startTime: WED + 2 * DAY }), "confirmed");
        const wed = raid("Mittwoch");
        signUp(wed);
        expect(titles(mine)).toEqual(["Mittwoch"]);
        expect(titles(mine, { now: (WED + 3600) * 1000 })).toEqual([]);
    });

    it("counts only instances the raid ID locks - Zul'Aman resets every three days", () => {
        const za = { versionId: "tbc", instanceIds: ["za"] };
        const mine = raid("ZA Mittwoch", za);
        const tbc = { characters: [{ character: "Nerathil", spec: "Mage-Fire" }] };
        signUp(raid("ZA Samstag", { ...za, startTime: WED + 3 * DAY }), tbc);
        expect(titles(mine)).toEqual([]);
    });

    it("goes by the category alone when a raid names no instance", () => {
        const mine = raid("Mittwoch", { instanceIds: [] });
        signUp(raid("Donnerstag", { startTime: WED + DAY }));
        expect(titles(mine)).toEqual(["Donnerstag"]);
    });

    it("never lists the raid's own group: it shares the one signup", () => {
        const first = raid("Raid 1");
        const second = raid("Raid 2");
        eventStore.setEventRaidGroup(first.id, { raidGroupId: first.id, raidGroupIndex: 1 });
        eventStore.setEventRaidGroup(second.id, { raidGroupId: first.id, raidGroupIndex: 2 });
        signUp(first);
        place(second, "confirmed");
        expect(titles(eventStore.getEvent(second.id))).toEqual([]);
        // ... and for another raid, a place in either raid of the group counts for the group
        const other = raid("Freitag", { startTime: WED + 2 * DAY });
        expect(titles(other)).toEqual([]);
        eventStore.setEventSetupPost(second.id, { confirmations: {} });
        expect(otherSignups(other, ANNA)).toEqual([expect.objectContaining({ id: first.id, placed: true })]);
    });

    describe("per character, not per person", () => {
        const KAEL = { character: "Kael Dorn", spec: "Priest-Holy" };
        const NERA = { character: "Nerathil Sol", spec: "Mage-Fire" };
        const placeAs = (event, character, confirmed = "") => {
            const groups = [{ index: 1, slots: [{ ...slot(), character }] }];
            eventStore.setEventSetup(event.id, { status: "approved", version: 1, groups, bench: [], approved: { version: 1, groups, bench: [] } });
            if (confirmed) eventStore.setEventSetupPost(event.id, { confirmations: { [ANNA]: { status: confirmed, at: 1, by: ANNA } } });
            return eventStore.getEvent(event.id);
        };
        beforeEach(() => {
            profiles.addCharacter(ANNA, { name: "Kael Dorn", className: "Priest", specs: ["Priest-Holy"], versionId: "forever" });
        });

        it("lists a raid with the same character in its setup, not one with another character", () => {
            const mine = placeAs(raid("Mittwoch"), "Nerathil Sol", "confirmed");
            const same = raid("Donnerstag", { startTime: WED + DAY });
            const other = raid("Freitag", { startTime: WED + 2 * DAY });
            signUp(mine);
            signUp(same, { characters: [NERA, KAEL] });
            signUp(other, { characters: [NERA, KAEL] });
            placeAs(same, "Nerathil Sol");
            placeAs(other, "Kael Dorn");
            expect(titles(mine)).toEqual(["Donnerstag"]);
        });

        it("lists a raid without a place only when every signed-up character is the confirmed one", () => {
            const mine = placeAs(raid("Mittwoch"), "Nerathil Sol", "confirmed");
            const only = raid("Donnerstag", { startTime: WED + DAY });
            const free = raid("Freitag", { startTime: WED + 2 * DAY });
            const kael = raid("Samstag", { startTime: WED + 3 * DAY });
            signUp(mine);
            signUp(only, { characters: [NERA] });
            signUp(free, { characters: [NERA, KAEL] });
            signUp(kael, { characters: [KAEL] });
            expect(titles(mine)).toEqual(["Donnerstag"]);
        });

        it("takes a place without a name as the first character of the version", () => {
            const mine = placeAs(raid("Mittwoch"), "", "confirmed");
            signUp(mine);
            signUp(raid("Donnerstag", { startTime: WED + DAY }), { characters: [NERA] });
            signUp(raid("Freitag", { startTime: WED + 2 * DAY }), { characters: [KAEL] });
            expect(titles(mine)).toEqual(["Donnerstag"]);
        });

        it("counts the characters of every raid of the confirmed raid's group", () => {
            const first = raid("Raid 1");
            const second = raid("Raid 2");
            eventStore.setEventRaidGroup(first.id, { raidGroupId: first.id, raidGroupIndex: 1 });
            eventStore.setEventRaidGroup(second.id, { raidGroupId: first.id, raidGroupIndex: 2 });
            signUp(first, { characters: [NERA, KAEL] });
            placeAs(first, "Kael Dorn");
            const mine = placeAs(second, "Kael Dorn", "confirmed");
            signUp(raid("Freitag", { startTime: WED + 2 * DAY }), { characters: [KAEL] });
            signUp(raid("Samstag", { startTime: WED + 3 * DAY }), { characters: [NERA] });
            expect(titles(mine)).toEqual(["Freitag"]);
        });

        it("goes by the signup of the raid when the raider has no place there", () => {
            const mine = raid("Mittwoch");
            signUp(mine, { characters: [KAEL] });
            signUp(raid("Donnerstag", { startTime: WED + DAY }), { characters: [KAEL] });
            signUp(raid("Freitag", { startTime: WED + 2 * DAY }), { characters: [NERA] });
            expect(titles(mine)).toEqual(["Donnerstag"]);
        });
    });

    it("never lists a continuation of the confirmed raid, nor the raid it continues", () => {
        const wed = raid("Mittwoch");
        const thu = raid("Donnerstag", { startTime: WED + DAY });
        const fri = raid("Freitag", { startTime: WED + 2 * DAY });
        eventStore.updateEvent(thu.id, { continuationOf: wed.id });
        for (const e of [wed, thu, fri]) signUp(e);
        expect(titles(place(eventStore.getEvent(thu.id), "confirmed"))).toEqual(["Freitag"]);
        eventStore.setEventSetupPost(thu.id, { confirmations: {} });
        expect(titles(place(wed, "confirmed"))).toEqual(["Freitag"]);
        // a chain: Friday continues Thursday, which continues Wednesday
        eventStore.updateEvent(fri.id, { continuationOf: thu.id });
        expect(titles(eventStore.getEvent(wed.id))).toEqual([]);
    });

    it("goes by the raid of a group the raider stands in: only that one may be the continuation", () => {
        const wed = place(raid("Mittwoch"), "confirmed");
        const b1 = raid("Donnerstag 1", { startTime: WED + DAY });
        const b2 = raid("Donnerstag 2", { startTime: WED + DAY });
        eventStore.setEventRaidGroup(b1.id, { raidGroupId: b1.id, raidGroupIndex: 1 });
        eventStore.setEventRaidGroup(b2.id, { raidGroupId: b1.id, raidGroupIndex: 2 });
        eventStore.updateEvent(b1.id, { continuationOf: wed.id });
        signUp(wed);
        signUp(b1);
        // no place in the group yet: the group as a whole carries the link
        expect(titles(eventStore.getEvent(wed.id))).toEqual([]);
        // placed in B2, which continues nothing: a second raid of the ID - asked
        place(b2);
        expect(titles(eventStore.getEvent(wed.id))).toEqual(["Donnerstag 1"]);
        // placed in B1, the continuation: not asked
        eventStore.setEventSetup(b2.id, null);
        place(b1);
        expect(titles(eventStore.getEvent(wed.id))).toEqual([]);
    });

    it("knows whether the confirmation still stands", () => {
        const event = raid("Mittwoch");
        expect(hasConfirmed(event, ANNA)).toBe(false);
        expect(hasConfirmed(place(event, "confirmed"), ANNA)).toBe(true);
        expect(hasConfirmed(place(event, "declined"), ANNA)).toBe(false);
    });
});

describe("signOffOthers", () => {
    it("signs off from the chosen raids only, with the reason, and keeps the characters", async () => {
        const mine = place(raid("Mittwoch"), "confirmed");
        const thu = raid("Donnerstag", { startTime: WED + DAY });
        const fri = raid("Freitag", { startTime: WED + 2 * DAY });
        const next = raid("nächste ID", { startTime: WED + 8 * DAY });
        for (const e of [mine, thu, fri, next]) signUp(e);
        const results = await signOffOthers(mine, ANNA, [thu.id, next.id], { comment: "spiele Mittwoch" });
        expect(results).toEqual([{ id: thu.id, title: "Donnerstag", startTime: WED + DAY }]);
        expect(signupStore.getSignup(thu.id, ANNA)).toMatchObject({
            status: "absence", comment: "spiele Mittwoch", characters: [expect.objectContaining({ character: expect.stringMatching(/nerathil/i) })],
        });
        // not chosen, and not one of the raids in question
        expect([statusOf(mine), statusOf(fri), statusOf(next)]).toEqual(["signed", "signed", "signed"]);
    });

    it("works after the deadline and is no hint against the raider", async () => {
        const mine = place(raid("Mittwoch"), "confirmed");
        const thu = raid("Donnerstag", { startTime: WED + DAY, signupDeadline: WED });
        signUp(thu);
        place(thu);
        const now = (WED + DAY - 3600) * 1000;
        expect(await signOffOthers(mine, ANNA, [thu.id], { now })).toEqual([expect.not.objectContaining({ error: expect.anything() })]);
        expect(statusOf(thu)).toBe("absence");
        expect(signals.eventsFor(GUILD, { now })).toEqual({});
    });
});

describe("the question in Discord", () => {
    const click = (customId, { fields } = {}) => ({
        customId, user: { id: ANNA }, locale: "de", fields,
        reply: jest.fn(async () => {}), deferReply: jest.fn(async () => {}), editReply: jest.fn(async () => {}),
        update: jest.fn(async () => {}), deferUpdate: jest.fn(async () => {}), showModal: jest.fn(async () => {}),
    });
    const modalFields = ({ raids, reason }) => ({
        getStringSelectValues: () => { if (!raids) throw new Error("no field"); return raids; },
        getTextInputValue: () => { if (reason === undefined) throw new Error("no field"); return reason; },
    });
    function evening(count = 2) {
        const mine = place(raid("Hyjal Mittwoch"));
        signUp(mine);
        const others = ["Hyjal Donnerstag", "Hyjal Freitag"].slice(0, count).map((t, i) => raid(t, { startTime: WED + (i + 1) * DAY }));
        others.forEach((e) => signUp(e));
        return { mine, others };
    }
    const confirmed = (event) => place(event, "confirmed");

    it("parses the raid the modal is about, own ids only", () => {
        expect(parseConfirmId("setup-confirm:why:eh-1:eh-2")).toEqual({ field: "why", eventId: "eh-1", otherId: "eh-2" });
        expect(parseConfirmId("setup-confirm:why:eh-1:12345").otherId).toBe("");
    });

    it("asks after a confirmation, with the raids and two buttons", async () => {
        const { mine, others } = evening();
        const i = click(`setup-confirm:y:${mine.id}`);
        await handleConfirmComponent(i);
        const answer = i.editReply.mock.calls[0][0];
        expect(cardText(answer)).toContain("Bestätigt");
        expect(cardText(answer)).toContain("Du bist in dieser ID noch angemeldet für:");
        expect(cardText(answer)).toContain(`• **Hyjal Donnerstag** · <t:${others[0].startTime}:d> <t:${others[0].startTime}:t> · Nerathil Sol`);
        expect(cardButtons(answer).map((b) => [b.label, b.custom_id])).toEqual([
            ["Dort abmelden", `setup-confirm:off:${mine.id}`],
            ["Angemeldet bleiben", `setup-confirm:keep:${mine.id}`],
        ]);
        // asking changes nothing
        expect(others.map(statusOf)).toEqual(["signed", "signed"]);
    });

    it("asks nothing without another signup, and nothing after a cancel", async () => {
        const { mine } = evening(0);
        const alone = click(`setup-confirm:y:${mine.id}`);
        await handleConfirmComponent(alone);
        expect(cardButtons(alone.editReply.mock.calls[0][0])).toEqual([]);
        const other = raid("Hyjal Freitag", { startTime: WED + 2 * DAY });
        signUp(other);
        const cancel = click(`setup-confirm:n:${mine.id}`);
        await handleConfirmComponent(cancel);
        expect(cardButtons(cancel.editReply.mock.calls[0][0])).toEqual([]);
    });

    it("opens the modal with every raid ticked and the reason prefilled", async () => {
        const { mine, others } = evening();
        confirmed(mine);
        const i = click(`setup-confirm:off:${mine.id}`);
        await handleConfirmComponent(i);
        const modal = i.showModal.mock.calls[0][0];
        expect(modal).toMatchObject({ custom_id: `setup-confirm:why:${mine.id}`, title: "Abmelden" });
        const [raids, reason] = modal.components.map((c) => c.component);
        expect(raids).toMatchObject({ type: 3, custom_id: "raids", min_values: 1, max_values: 2 });
        expect(raids.options.map((o) => [o.value, o.default])).toEqual(others.map((o) => [o.id, true]));
        expect(reason).toMatchObject({ type: 4, custom_id: "reason", required: false, max_length: 100 });
        expect(reason.value).toMatch(/^Bestätigt für Hyjal Mittwoch · Mi 16\.06\.$/);
    });

    it("keeps a long title within the reason's length", async () => {
        const mine = confirmed(raid("H".repeat(140)));
        const other = raid("Hyjal Freitag", { startTime: WED + 2 * DAY });
        signUp(other);
        const i = click(`setup-confirm:off:${mine.id}`);
        await handleConfirmComponent(i);
        const modal = i.showModal.mock.calls[0][0];
        // one raid: its id rides in the customId, only the reason is asked
        expect(modal.custom_id).toBe(`setup-confirm:why:${mine.id}:${other.id}`);
        expect(modal.title).toBe("Abmelden: Hyjal Freitag");
        expect(modal.components).toHaveLength(1);
        expect(modal.components[0].component.value.length).toBeLessThanOrEqual(100);
        expect(modal.components[0].component.value).toMatch(/Mi 16\.06\.$/);
    });

    it("signs off from the raids picked in the modal with the raider's reason", async () => {
        const { mine, others } = evening();
        confirmed(mine);
        const i = click(`setup-confirm:why:${mine.id}`, { fields: modalFields({ raids: [others[1].id], reason: "  spiele   Mittwoch " }) });
        await handleConfirmComponent(i);
        expect(i.deferUpdate).toHaveBeenCalledTimes(1);
        expect(signupStore.getSignup(others[1].id, ANNA)).toMatchObject({ status: "absence", comment: "spiele Mittwoch" });
        expect(statusOf(others[0])).toBe("signed");
        const answer = i.editReply.mock.calls[0][0];
        expect(cardText(answer)).toContain("**Abgemeldet von:**\n• **Hyjal Freitag**");
        expect(cardButtons(answer)).toEqual([]);
        expect(answer.flags & MessageFlags.Ephemeral).toBeFalsy();
    });

    it("insists on a reason where the category requires one", async () => {
        mockConfig.categorySignupNotes = { "cat-pug": "required" };
        const { mine, others } = evening(1);
        confirmed(mine);
        const open = click(`setup-confirm:off:${mine.id}`);
        await handleConfirmComponent(open);
        expect(open.showModal.mock.calls[0][0].components[0].component).toMatchObject({ required: true, min_length: 2 });
        const i = click(`setup-confirm:why:${mine.id}:${others[0].id}`, { fields: modalFields({ reason: " " }) });
        await handleConfirmComponent(i);
        expect(cardText(i.reply.mock.calls[0][0])).toContain("Bitte hinterlass eine kurze Nachricht.");
        expect(statusOf(others[0])).toBe("signed");
    });

    it("signs off at once from a single raid where the category asks for no reason", async () => {
        mockConfig.categorySignupNotes = { "cat-pug": "none" };
        const { mine, others } = evening(1);
        signUp(others[0], { comment: "komme später" });
        confirmed(mine);
        const i = click(`setup-confirm:off:${mine.id}`);
        await handleConfirmComponent(i);
        expect(i.showModal).not.toHaveBeenCalled();
        expect(signupStore.getSignup(others[0].id, ANNA)).toMatchObject({ status: "absence", comment: "komme später" });
    });

    it("lets the raider stay signed up", async () => {
        const { mine, others } = evening();
        confirmed(mine);
        const i = click(`setup-confirm:keep:${mine.id}`);
        await handleConfirmComponent(i);
        expect(cardText(i.update.mock.calls[0][0])).toContain("Du bleibst bei den anderen Raids angemeldet.");
        expect(cardButtons(i.update.mock.calls[0][0])).toEqual([]);
        expect(others.map(statusOf)).toEqual(["signed", "signed"]);
    });

    it("changes nothing from an old question once the confirmation is gone", async () => {
        const { mine, others } = evening();
        place(mine, "declined");
        const i = click(`setup-confirm:why:${mine.id}`, { fields: modalFields({ raids: others.map((o) => o.id), reason: "x y" }) });
        await handleConfirmComponent(i);
        expect(cardText(i.update.mock.calls[0][0])).toContain("nicht mehr bestätigt");
        expect(others.map(statusOf)).toEqual(["signed", "signed"]);
    });

    it("says so when there is nothing left to sign off from", async () => {
        const { mine, others } = evening(1);
        confirmed(mine);
        signUp(others[0], { status: "absence" });
        const i = click(`setup-confirm:off:${mine.id}`);
        await handleConfirmComponent(i);
        expect(cardText(i.update.mock.calls[0][0])).toContain("keinen anderen Raid dieser Art");
    });
});
