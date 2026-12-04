// A raider's character got its right name: the setups of the coming raids show it
// (services/setup/setupRename.js), through the same edit the profile page makes.
jest.mock("fs", () => require("../../helpers/memoryFs").memoryFs());
jest.mock("../../../src/stores/settings/settingsStore", () => ({ getConfig: jest.fn(() => ({})), getRaidTemplate: () => null }));
jest.mock("../../../src/services/setup/setupMessage", () => ({ scheduleSetupEdit: jest.fn() }));

const fs = require("fs");
const eventStore = require("../../../src/stores/events/eventStore");
const signupStore = require("../../../src/stores/events/signupStore");
const profiles = require("../../../src/stores/roster/raiderProfileStore");
const { scheduleSetupEdit } = require("../../../src/services/setup/setupMessage");
const { editProfileCharacter } = require("../../../src/services/characters/characterEdit");
const { renameInSetups, renamedSetup } = require("../../../src/services/setup/setupRename");

const A = "100000000000000001";
const B = "100000000000000002";
const NOW = Date.now();
const person = (userId, character, over = {}) => ({ userId, character, spec: "Druid-Restoration", role: "healer", ...over });

/** A stored setup: A in group 1, B (same name on another account) on the bench, approved as version 3. */
function setupOf(over = {}) {
    const groups = [{ index: 1, slots: [person(A, "Gentle", { locked: true, pos: 2 })] }];
    const bench = [person(B, "Gentle")];
    return {
        status: "approved", version: 3, approvedVersion: 3, groups, bench, pool: [], checks: { ok: true },
        explanation: { text: "x", version: 3 },
        approved: { version: 3, groups: [{ index: 1, slots: [person(A, "Gentle")] }], bench: [] },
        ...over,
    };
}

function raid(inSeconds, setup, over = {}) {
    const start = Math.floor(NOW / 1000) + 7 * 86400;
    const { event, error } = eventStore.createEvent({
        guildId: "g1", channelId: "c1", categoryId: "cat", title: "Kara", startTime: start, signupDeadline: start - 86400,
        instanceIds: ["kara"], size: 10, versionId: "tbc", composition: { tank: 1, healer: 2, melee: 0, ranged: 0 }, ...over,
    });
    if (error) throw new Error(error);
    // moved by hand: a raid that is over cannot be created
    const file = [...fs.__store.keys()].find((f) => /events\.json$/.test(String(f)) && String(fs.__store.get(f)).includes(event.id));
    const raw = JSON.parse(String(fs.readFileSync(file, "utf8")).replace(`"startTime": ${start}`, `"startTime": ${Math.floor(NOW / 1000) + inSeconds}`));
    fs.writeFileSync(file, JSON.stringify(raw, null, 2));
    eventStore.setEventSetup(event.id, setup);
    return event.id;
}

beforeEach(() => {
    fs.__store.clear();
    jest.clearAllMocks();
});

describe("renamedSetup", () => {
    it("renames only this raider's entries, keeps places and approval and counts the version up", () => {
        const before = setupOf();
        const after = renamedSetup(before, A, "gentle", "Gentleowl");
        expect(after).toMatchObject({ status: "approved", version: 4, approvedVersion: 4, approved: { version: 4 }, explanation: { version: 4 } });
        expect(after.groups[0].slots[0]).toEqual({ ...before.groups[0].slots[0], character: "Gentleowl" });
        expect(after.approved.groups[0].slots[0].character).toBe("Gentleowl");
        expect(after.bench).toEqual(before.bench);
        expect(before.groups[0].slots[0].character).toBe("Gentle");
    });

    it("leaves an older approved lineup on its number and answers null without the character", () => {
        const draft = setupOf({ status: "draft", version: 5, approvedVersion: 3 });
        expect(renamedSetup(draft, A, "gentle", "Gentleowl")).toMatchObject({ version: 6, approvedVersion: 3, approved: { version: 3 }, explanation: { version: 3 } });
        expect(renamedSetup(draft, A, "anders", "Gentleowl")).toBeNull();
    });
});

describe("renameInSetups", () => {
    it("takes the coming raids of the character's version, and redraws a posted message", () => {
        const coming = raid(86400, setupOf());
        eventStore.setEventSetupPost(coming, { messageId: "m1", channelId: "c1" });
        const draft = raid(2 * 86400, setupOf({ status: "draft", approved: null }));
        const over = raid(-3 * 86400, setupOf());
        const changed = renameInSetups(A, { fromKey: "gentle", toName: "Gentleowl", versionId: "tbc" }, { now: NOW });
        expect(changed.sort()).toEqual([coming, draft].sort());
        expect(eventStore.getEvent(coming).setup.groups[0].slots[0].character).toBe("Gentleowl");
        expect(eventStore.getEvent(over).setup.groups[0].slots[0].character).toBe("Gentle");
        expect(scheduleSetupEdit.mock.calls).toEqual([[coming]]);
    });

    it("leaves the raids of another version alone", () => {
        const id = raid(86400, setupOf());
        expect(renameInSetups(A, { fromKey: "forever~gentle", toName: "Gentle Owl", versionId: "forever" }, { now: NOW })).toEqual([]);
        expect(eventStore.getEvent(id).setup.version).toBe(3);
    });

    it("comes with the edit of the profile, next to the signup", () => {
        profiles.addCharacter(A, { name: "Gentle", className: "Druid", source: "manual", specs: ["Druid-Restoration"] });
        const id = raid(86400, setupOf());
        signupStore.saveSignup(id, A, { character: "Gentle", spec: "Druid-Restoration", status: "signed" });
        const res = editProfileCharacter(A, "gentle", { name: "Gentleowl", source: "armory" });
        expect(res.moved).toMatchObject({ signups: 1, setups: 1 });
        expect(signupStore.getSignup(id, A).character).toBe("Gentleowl");
        expect(eventStore.getEvent(id).setup.groups[0].slots[0].character).toBe("Gentleowl");
    });
});
