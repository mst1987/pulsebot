// Mock fs with an in-memory store so tests never touch the repo's disk.
jest.mock("fs", () => require("../../helpers/memoryFs").memoryFs());

const fs = require("fs");
const {
    listEventSoftres, getEventSoftres, saveEventSoftres, setEventSoftresLink,
    markEventSoftresPosted, setEventSoftresStatus, deleteEventSoftres, clearEventSoftresPosted,
} =require("../../../src/stores/events/eventSoftresStore.js");

beforeEach(() => {
    fs.__store.clear();
});

describe("stores/events/eventSoftresStore", () => {
    it("returns null when nothing is recorded", () => {
        expect(getEventSoftres("evt1")).toBeNull();
        expect(getEventSoftres("")).toBeNull();
    });

    it("saves and reads back a softres record", () => {
        const saved = saveEventSoftres("evt1", {
            raidId: "abc", token: "tok", url: "https://softres.it/raid/abc",
            editUrl: "https://softres.it/raid/abc/tok", edition: "tbc",
            instances: ["kara", "gruul"], amount: 2, hardReserveCount: 1,
        });
        expect(saved.eventId).toBe("evt1");
        const got = getEventSoftres("evt1");
        expect(got.raidId).toBe("abc");
        expect(got.instances).toEqual(["kara", "gruul"]);
        expect(got.amount).toBe(2);
        expect(got.hardReserveCount).toBe(1);
        expect(got.createdAt).toEqual(expect.any(Number));
    });

    it("replaces the previous record for the same event (no duplicates)", () => {
        saveEventSoftres("evt1", { raidId: "old", instances: ["kara"] });
        saveEventSoftres("evt1", { raidId: "new", instances: ["gruul"] });
        const all = listEventSoftres().filter((e) => e.eventId === "evt1");
        expect(all).toHaveLength(1);
        expect(all[0].raidId).toBe("new");
    });

    it("ignores a blank event id", () => {
        expect(saveEventSoftres("", { raidId: "x" })).toBeNull();
    });

    it("sets a manual link on top of an existing record, keeping its metadata", () => {
        saveEventSoftres("evt1", {
            raidId: "abc", token: "tok", url: "https://softres.it/raid/abc",
            editUrl: "https://softres.it/raid/abc/tok", edition: "tbc",
            instances: ["kara"], amount: 2, hardReserveCount: 1,
        });
        const updated = setEventSoftresLink("evt1", {
            url: "https://softres.it/raid/xyz", editUrl: "https://softres.it/raid/xyz/newtok",
        });
        expect(updated.raidId).toBe("xyz");
        expect(updated.token).toBe("newtok");
        expect(updated.url).toBe("https://softres.it/raid/xyz");
        expect(updated.editUrl).toBe("https://softres.it/raid/xyz/newtok");
        // unrelated metadata from the previous record survives the link swap
        expect(updated.instances).toEqual(["kara"]);
        expect(updated.amount).toBe(2);
        expect(updated.hardReserveCount).toBe(1);
    });

    it("sets a manual link when no record exists yet", () => {
        const created = setEventSoftresLink("evt2", { url: "https://softres.it/raid/xyz" });
        expect(created.raidId).toBe("xyz");
        expect(created.url).toBe("https://softres.it/raid/xyz");
        expect(created.editUrl).toBe("https://softres.it/raid/xyz");
        expect(created.instances).toEqual([]);
    });

    it("ignores a blank event id when setting a manual link", () => {
        expect(setEventSoftresLink("", { url: "https://softres.it/raid/xyz" })).toBeNull();
    });

    describe("setEventSoftresStatus", () => {
        it("returns null without a record or id", () => {
            expect(setEventSoftresStatus("evt1", { ok: true })).toBeNull();
            expect(setEventSoftresStatus("", { ok: true })).toBeNull();
        });

        it("keeps the last fill count next to the record", () => {
            saveEventSoftres("evt1", { raidId: "abc" });
            setEventSoftresStatus("evt1", { ok: true, filled: 14, expected: 25, missingKey: "a|b", checkedAt: 5 });
            expect(getEventSoftres("evt1").status).toEqual({ ok: true, filled: 14, expected: 25, missingKey: "a|b", checkedAt: 5 });
            setEventSoftresStatus("evt1", {});
            expect(getEventSoftres("evt1").status).toMatchObject({ ok: false, filled: 0, expected: 0, missingKey: "" });
        });
    });

    describe("markEventSoftresPosted", () => {
        it("returns null for an event with no softres record", () => {
            expect(markEventSoftresPosted("evt1", { channelId: "c1", messageId: "m1" })).toBeNull();
        });

        it("records the posted message on top of an existing softres record", () => {
            saveEventSoftres("evt1", { raidId: "abc" });
            const saved = markEventSoftresPosted("evt1", { channelId: "c1", messageId: "m1", message: "Bitte eintragen!" });
            expect(saved).toMatchObject({
                eventId: "evt1", raidId: "abc", postedChannelId: "c1", postedMessageId: "m1", postedMessage: "Bitte eintragen!",
            });
            expect(typeof saved.postedAt).toBe("number");
            expect(getEventSoftres("evt1")).toMatchObject({ postedChannelId: "c1", postedMessageId: "m1" });
        });
    });

    describe("posted card survives a new list (#811)", () => {
        it("creating the list again keeps the posted card and the count of the same raid", () => {
            saveEventSoftres("evt1", { raidId: "abc", url: "https://softres.it/raid/abc" });
            markEventSoftresPosted("evt1", { channelId: "c1", messageId: "m1", message: "Hi" });
            setEventSoftresStatus("evt1", { ok: true, filled: 3, expected: 10 });
            const again = saveEventSoftres("evt1", { raidId: "abc", url: "https://softres.it/raid/abc", amount: 2 });
            expect(again).toMatchObject({ postedChannelId: "c1", postedMessageId: "m1", postedMessage: "Hi", amount: 2 });
            expect(again.postedAt).toBeGreaterThan(0);
            expect(again.status).toMatchObject({ filled: 3, expected: 10 });
            // another softres.it raid: the card stays, its old count does not
            const other = saveEventSoftres("evt1", { raidId: "xyz", url: "https://softres.it/raid/xyz" });
            expect(other).toMatchObject({ postedMessageId: "m1" });
            expect(other.status).toBeUndefined();
        });

        it("a list on a record holding only the card keeps that card", () => {
            expect(markEventSoftresPosted("evt1", { channelId: "c1", messageId: "m1", message: "Hi", create: true }))
                .toMatchObject({ eventId: "evt1", url: "", raidId: "", postedMessageId: "m1" });
            const saved = saveEventSoftres("evt1", { raidId: "abc", url: "https://softres.it/raid/abc" });
            expect(saved).toMatchObject({ url: "https://softres.it/raid/abc", postedChannelId: "c1", postedMessageId: "m1", postedMessage: "Hi" });
        });

        it("explicit posted fields in the data win", () => {
            saveEventSoftres("evt1", { raidId: "abc" });
            markEventSoftresPosted("evt1", { channelId: "c1", messageId: "m1" });
            expect(saveEventSoftres("evt1", { raidId: "abc", postedChannelId: "", postedMessageId: "" }))
                .toMatchObject({ postedChannelId: "", postedMessageId: "" });
        });
    });

    describe("clearEventSoftresPosted (#811)", () => {
        it("forgets the posted card but keeps the list", () => {
            saveEventSoftres("evt1", { raidId: "abc", url: "https://softres.it/raid/abc" });
            markEventSoftresPosted("evt1", { channelId: "c1", messageId: "m1", message: "Hi" });
            const cleared = clearEventSoftresPosted("evt1");
            expect(cleared).toMatchObject({ raidId: "abc", postedChannelId: "", postedMessageId: "", postedMessage: "", postedAt: 0 });
            expect(getEventSoftres("evt1")).toMatchObject({ url: "https://softres.it/raid/abc", postedMessageId: "" });
        });

        it("returns null without a record or without a posted card", () => {
            expect(clearEventSoftresPosted("evt1")).toBeNull();
            saveEventSoftres("evt1", { raidId: "abc" });
            expect(clearEventSoftresPosted("evt1")).toBeNull();
            expect(clearEventSoftresPosted("")).toBeNull();
        });
    });

    it("deletes a record", () => {
        saveEventSoftres("evt1", { raidId: "abc" });
        expect(deleteEventSoftres("evt1")).toBe(true);
        expect(getEventSoftres("evt1")).toBeNull();
        expect(deleteEventSoftres("evt1")).toBe(false);
    });
});
