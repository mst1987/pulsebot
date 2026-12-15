// A raid that continues an earlier one of the same raid ID: what may be continued,
// the chain read back (each link checked again), the candidates of the edit dialog.
const eventStore = require("../../../src/stores/events/eventStore");
const {
    continuationProblem, continuationRefusal, continuationChain, continuationCandidates, continuationHead, linkedByContinuation,
    continuationNotice, outsideScope,
} = require("../../../src/services/setup/raidIdContinuation");
const { raidIdOf } = require("../../../src/utils/time/raidId");
const { tempStoreFile } = require("../../helpers/tempStore");

const GUILD = "100000000000000001";
const DAY = 86400;
// the evening of a Wednesday in 2032: the first day of a raid ID, always ahead
const WED = raidIdOf(Date.UTC(2032, 5, 16, 18)) / 1000 + 18 * 3600;

function raid(title, over = {}) {
    const { event, error } = eventStore.createEvent({
        guildId: GUILD, channelId: "c1", categoryId: "cat", title, startTime: WED, versionId: "forever", instanceIds: ["forever-hyjal"], ...over,
    });
    if (error) throw new Error(error);
    return event;
}
const link = (event, target) => {
    eventStore.updateEvent(event.id, { continuationOf: target.id });
    return eventStore.getEvent(event.id);
};

beforeEach(() => {
    eventStore.useFile(tempStoreFile("events.json"));
});
afterAll(() => eventStore.useFile(null));

describe("continuationProblem", () => {
    it("accepts an earlier raid of the same server, raid ID and weekly instance", () => {
        const a = raid("A");
        const b = raid("B", { startTime: WED + DAY });
        expect(continuationProblem(b, a)).toBeNull();
        expect(continuationRefusal(b, a.id)).toBeNull();
        expect(continuationRefusal(b, "")).toBeNull();
    });

    it("refuses every raid that cannot pass on its ID", () => {
        const b = raid("B", { startTime: WED + DAY });
        expect(continuationRefusal(b, "rh-123")).toMatch(/gibt es auf diesem Server nicht/);
        expect(continuationProblem(b, raid("anderer Server", { guildId: "100000000000000002" }))).toMatch(/nicht/);
        expect(continuationProblem(b, b)).toMatch(/eigene Fortsetzung/);
        const cancelled = raid("abgesagt");
        eventStore.setEventState(cancelled.id, { status: "cancelled" });
        expect(continuationProblem(b, eventStore.getEvent(cancelled.id))).toMatch(/abgesagter Raid/);
        expect(continuationProblem(b, raid("letzte Woche", { startTime: WED - 7 * DAY }))).toMatch(/Raid-ID \(Woche\)/);
        expect(continuationProblem(b, raid("Onyxia", { instanceIds: ["forever-ony"] }))).toMatch(/gemeinsame Instanz/);
        expect(continuationProblem(b, raid("später", { startTime: WED + 2 * DAY }))).toMatch(/vor diesem beginnen/);
    });

    it("refuses a raid of the same raid group", () => {
        const first = raid("Raid 1");
        const second = raid("Raid 2", { startTime: WED + DAY });
        eventStore.setEventRaidGroup(first.id, { raidGroupId: first.id, raidGroupIndex: 1 });
        eventStore.setEventRaidGroup(second.id, { raidGroupId: first.id, raidGroupIndex: 2 });
        expect(continuationProblem(eventStore.getEvent(second.id), eventStore.getEvent(first.id))).toMatch(/Raid-Gruppe/);
    });

    it("refuses a loop", () => {
        const a = raid("A");
        const b = link(raid("B", { startTime: WED + DAY }), a);
        // A moved behind B afterwards and would continue B
        const moved = { ...eventStore.getEvent(a.id), startTime: WED + 2 * DAY };
        expect(continuationProblem(moved, b)).toMatch(/Schleife/);
    });
});

describe("continuationChain", () => {
    it("reads a chain nearest first", () => {
        const a = raid("A");
        const b = link(raid("B", { startTime: WED + DAY }), a);
        const c = link(raid("C", { startTime: WED + 2 * DAY }), b);
        expect(continuationChain(c).map((e) => e.title)).toEqual(["B", "A"]);
        expect(continuationChain(a)).toEqual([]);
    });

    it("ends at a link that no longer holds", () => {
        const a = raid("A");
        const b = link(raid("B", { startTime: WED + DAY }), a);
        eventStore.setEventState(a.id, { status: "cancelled" });
        expect(continuationChain(b)).toEqual([]);
    });
});

describe("continuationCandidates", () => {
    it("lists the raids that may be continued, by start, with their place in a raid group", () => {
        const b = raid("B", { startTime: WED + 2 * DAY });
        const second = raid("Mi 2", { startTime: WED + 3600 });
        const first = raid("Mi 1");
        eventStore.setEventRaidGroup(first.id, { raidGroupId: first.id, raidGroupIndex: 1 });
        eventStore.setEventRaidGroup(second.id, { raidGroupId: first.id, raidGroupIndex: 2 });
        raid("Onyxia", { instanceIds: ["forever-ony"] });
        raid("später", { startTime: WED + 3 * DAY });
        expect(continuationCandidates(b)).toEqual([
            { id: first.id, title: "Mi 1", startTime: WED, raidNo: 1 },
            { id: second.id, title: "Mi 2", startTime: WED + 3600, raidNo: 2 },
        ]);
    });

    it("has none for a raid without a weekly instance", () => {
        raid("A");
        expect(continuationCandidates(raid("B", { startTime: WED + DAY, instanceIds: [] }))).toEqual([]);
        expect(continuationCandidates(null)).toEqual([]);
    });
});

describe("a category orga's scope (#729)", () => {
    it("outsideScope: no scope sees everything, a scope only its categories", () => {
        expect(outsideScope({ categoryId: "cat" }, null)).toBe(false);
        expect(outsideScope({ categoryId: "cat" }, new Set(["cat"]))).toBe(false);
        expect(outsideScope({ categoryId: "other" }, new Set(["cat"]))).toBe(true);
        expect(outsideScope({}, new Set(["cat"]))).toBe(true);
        expect(outsideScope(null, new Set(["cat"]))).toBe(true);
    });

    it("lists only the candidates of the orga's categories", () => {
        const mine = raid("Meins");
        const foreign = raid("Fremd", { categoryId: "other", startTime: WED + 3600 });
        const b = raid("B", { startTime: WED + DAY });
        expect(continuationCandidates(b).map((c) => c.id)).toEqual([mine.id, foreign.id]);
        expect(continuationCandidates(b, { categoryScope: new Set(["cat"]) }).map((c) => c.id)).toEqual([mine.id]);
        expect(continuationCandidates(b, { categoryScope: new Set() })).toEqual([]);
    });
});

describe("continuationNotice", () => {
    it("is empty without a link and while the link holds", () => {
        const a = raid("Hyjal Teil 1");
        const b = raid("Hyjal Teil 2", { startTime: WED + DAY });
        expect(continuationNotice(b)).toBe("");
        expect(continuationNotice(link(b, a))).toBe("");
        expect(continuationNotice(null)).toBe("");
    });

    it("names the raid and the reason once B moved out of its raid ID - the link rests", () => {
        const a = raid("Hyjal Teil 1");
        const b = link(raid("Hyjal Teil 2", { startTime: WED + DAY }), a);
        eventStore.updateEvent(b.id, { startTime: WED + 7 * DAY });
        const moved = eventStore.getEvent(b.id);
        expect(moved.continuationOf).toBe(a.id);
        expect(continuationNotice(moved)).toMatch(/^Fortsetzung von Hyjal Teil 1 passt nicht mehr und wirkt nicht: ./);
        expect(continuationChain(moved)).toEqual([]);
    });

    it("says \"dem verknüpften Raid\" when the raid is gone", () => {
        const b = raid("B", { startTime: WED + DAY });
        expect(continuationNotice({ ...b, continuationOf: "eh-gone" })).toMatch(/^Fortsetzung von dem verknüpften Raid passt nicht mehr/);
    });

    it("names the raid to a category orga only within its categories (#729)", () => {
        const a = raid("Hyjal Teil 1", { categoryId: "other" });
        const b = link(raid("Hyjal Teil 2", { startTime: WED + DAY }), a);
        eventStore.updateEvent(b.id, { startTime: WED + 7 * DAY });
        const moved = eventStore.getEvent(b.id);
        expect(continuationNotice(moved, { categoryScope: new Set([moved.categoryId]) })).toMatch(/^Fortsetzung von dem verknüpften Raid passt nicht mehr und wirkt nicht: ./);
        expect(continuationNotice(moved, { categoryScope: new Set(["other"]) })).toMatch(/^Fortsetzung von Hyjal Teil 1 /);
        expect(continuationNotice(moved, { categoryScope: null })).toMatch(/^Fortsetzung von Hyjal Teil 1 /);
    });
});

describe("continuationHead", () => {
    it("names the raid a link still holds to, for the raid page's head", () => {
        const a = raid("Hyjal Teil 1");
        const b = link(raid("Hyjal Teil 2", { startTime: WED + DAY }), a);
        expect(continuationHead(b)).toEqual({ id: a.id, title: "Hyjal Teil 1", startTime: WED, raidNo: 0 });
        expect(continuationHead(raid("C", { startTime: WED + 2 * DAY }))).toBeNull();
        expect(continuationHead(null)).toBeNull();
    });

    it("is null once the link no longer holds or A is gone, and for a raider only within the category", () => {
        const a = raid("A", { categoryId: "other" });
        const b = link(raid("B", { startTime: WED + DAY }), a);
        expect(continuationHead(b)).toMatchObject({ id: a.id });
        expect(continuationHead(b, { sameCategory: true })).toBeNull();
        eventStore.updateEvent(a.id, { startTime: WED + 2 * DAY });
        expect(continuationHead(b)).toBeNull();
        expect(continuationHead({ ...b, continuationOf: "eh-gone" })).toBeNull();
    });

    it("is null for a category orga outside its categories (#729)", () => {
        const a = raid("A", { categoryId: "other" });
        const b = link(raid("B", { startTime: WED + DAY }), a);
        expect(continuationHead(b, { categoryScope: new Set([b.categoryId]) })).toBeNull();
        expect(continuationHead(b, { categoryScope: new Set([b.categoryId, "other"]) })).toMatchObject({ id: a.id });
        expect(continuationHead(b, { categoryScope: null })).toMatchObject({ id: a.id });
    });
});

describe("linkedByContinuation", () => {
    it("sees a link either way and along a chain", () => {
        const a = raid("A");
        const b = link(raid("B", { startTime: WED + DAY }), a);
        const c = link(raid("C", { startTime: WED + 2 * DAY }), b);
        const d = raid("D", { startTime: WED + 3 * DAY });
        expect(linkedByContinuation([a], [b])).toBe(true);
        expect(linkedByContinuation([b], [a])).toBe(true);
        expect(linkedByContinuation([a], [c])).toBe(true);
        expect(linkedByContinuation([a], [d])).toBe(false);
        expect(linkedByContinuation([], [])).toBe(false);
    });
});
