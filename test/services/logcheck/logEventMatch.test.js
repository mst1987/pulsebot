const {
    candidatesFor, bestMatch, autoMatches, annotateMatches, isLinked, eventStartMs,
    HOUR_MS, withChannelCategory,
} = require("../../../src/services/logcheck/logEventMatch");
const { event: baseEvent } = require("../../factories/events");
const { saveConfig } = require("../../../src/stores/settings/configStore");

// Raid-Helper hands out start times in SECONDS; the logs carry ms timestamps.
const START = Date.UTC(2026, 6, 24, 18, 0, 0); // Fri 24.07.2026 18:00 UTC
const secs = (ms) => Math.floor(ms / 1000);

const event = (over = {}) => baseEvent({
    title: "SSC/TK", startTime: secs(START), categoryId: "cat1", ...over,
});
const log = (over = {}) => ({
    id: "l1", reportId: "RPT1", postedAt: START + 30 * 60 * 1000, ...over,
});

describe("services/logcheck/logEventMatch", () => {
    describe("eventStartMs", () => {
        it("converts second-based Raid-Helper times to ms", () => {
            expect(eventStartMs({ startTime: secs(START) })).toBe(START);
        });

        it("passes millisecond values through", () => {
            expect(eventStartMs({ startTime: START })).toBe(START);
        });

        it("returns 0 for missing/invalid times", () => {
            expect(eventStartMs({})).toBe(0);
            expect(eventStartMs({ startTime: "x" })).toBe(0);
            expect(eventStartMs({ startTime: -5 })).toBe(0);
            expect(eventStartMs(null)).toBe(0);
        });
    });

    describe("candidatesFor", () => {
        it("matches a log posted shortly after the raid start", () => {
            const cands = candidatesFor(log(), [event()]);
            expect(cands).toHaveLength(1);
            expect(cands[0].event.id).toBe("e1");
            expect(cands[0].diffMs).toBe(30 * 60 * 1000);
        });

        it("matches a log posted slightly BEFORE the start (early logging)", () => {
            const cands = candidatesFor(log({ postedAt: START - 45 * 60 * 1000 }), [event()]);
            expect(cands).toHaveLength(1);
            expect(cands[0].diffMs).toBe(-45 * 60 * 1000);
        });

        it("ignores events outside the window in both directions", () => {
            const tooEarly = log({ postedAt: START - 5 * HOUR_MS });
            const tooLate = log({ postedAt: START + 20 * HOUR_MS });
            expect(candidatesFor(tooEarly, [event()])).toEqual([]);
            expect(candidatesFor(tooLate, [event()])).toEqual([]);
        });

        it("honours a custom window", () => {
            const early = log({ postedAt: START - 5 * HOUR_MS });
            expect(candidatesFor(early, [event()], { beforeMs: 6 * HOUR_MS })).toHaveLength(1);
        });

        it("ranks the closest event first", () => {
            const later = event({ id: "e2", title: "Kara", startTime: secs(START + 3 * HOUR_MS) });
            const cands = candidatesFor(log({ postedAt: START + 2.5 * HOUR_MS }), [event(), later]);
            expect(cands.map((c) => c.event.id)).toEqual(["e2", "e1"]);
        });

        it("prefers an event from the log channel's own category over a closer one", () => {
            const sameCat = event({ id: "e2", title: "Kara", startTime: secs(START - 4 * HOUR_MS), categoryId: "cat9" });
            const cands = candidatesFor(log({ categoryId: "cat9" }), [event(), sameCat]);
            expect(cands[0].event.id).toBe("e2");
            expect(cands[0].sameCategory).toBe(true);
            expect(cands[1].sameCategory).toBe(false);
        });

        it("returns nothing without a usable log time", () => {
            expect(candidatesFor({ id: "l1" }, [event()])).toEqual([]);
        });

        it("skips events without a start time and tolerates empty input", () => {
            expect(candidatesFor(log(), [{ id: "x" }])).toEqual([]);
            expect(candidatesFor(log(), [])).toEqual([]);
            expect(candidatesFor(log(), null)).toEqual([]);
        });

        it("derives the log time from the Discord message id when postedAt is missing", () => {
            // snowflake = ((ms - discord epoch) << 22)
            const messageId = String((BigInt(START + 60 * 60 * 1000 - 1420070400000) << 22n));
            const cands = candidatesFor({ id: "l1", messageId }, [event()]);
            expect(cands).toHaveLength(1);
            expect(cands[0].diffMs).toBe(60 * 60 * 1000);
        });
    });

    describe("bestMatch", () => {
        it("returns the single obvious match as unambiguous", () => {
            const { match, ambiguous } = bestMatch(log(), [event()]);
            expect(match.event.id).toBe("e1");
            expect(ambiguous).toBe(false);
        });

        it("flags two similarly plausible events as ambiguous", () => {
            // two raids the same evening, log posted right between them
            const a = event({ id: "e1", startTime: secs(START) });
            const b = event({ id: "e2", startTime: secs(START + 2 * HOUR_MS) });
            const { match, ambiguous } = bestMatch(log({ postedAt: START + HOUR_MS }), [a, b]);
            expect(match).not.toBeNull();
            expect(ambiguous).toBe(true);
        });

        it("is not ambiguous when the second event is clearly further away", () => {
            const a = event({ id: "e1", startTime: secs(START) });
            const b = event({ id: "e2", startTime: secs(START - 9 * HOUR_MS) });
            const res = bestMatch(log(), [a, b]);
            expect(res.candidates).toHaveLength(2); // both in the window …
            expect(res.match.event.id).toBe("e1"); // … but only one is close
            expect(res.ambiguous).toBe(false);
        });

        it("resolves an otherwise ambiguous pair via the log's category", () => {
            const a = event({ id: "e1", startTime: secs(START), categoryId: "cat1" });
            const b = event({ id: "e2", startTime: secs(START + 2 * HOUR_MS), categoryId: "cat2" });
            const l = log({ postedAt: START + HOUR_MS, categoryId: "cat2" });
            const { match, ambiguous } = bestMatch(l, [a, b]);
            expect(match.event.id).toBe("e2");
            expect(ambiguous).toBe(false);
        });

        it("reports no match when nothing is in the window", () => {
            const res = bestMatch(log({ postedAt: START + 30 * HOUR_MS }), [event()]);
            expect(res).toEqual({ match: null, candidates: [], ambiguous: false });
        });
    });

    describe("withChannelCategory", () => {
        it("the category of the log's own channel wins, else the log's own, else none", () => {
            const map = { c1: { categoryId: "k1" }, c2: { categoryId: "" } };
            expect(withChannelCategory({ id: "l", channelId: "c1", categoryId: "old" }, map)).toEqual({ id: "l", channelId: "c1", categoryId: "k1" });
            expect(withChannelCategory({ channelId: "c2", categoryId: "old" }, map).categoryId).toBe("old");
            expect(withChannelCategory({ channelId: "cx" }, map).categoryId).toBe("");
            expect(withChannelCategory({ channelId: "c1" }, null).categoryId).toBe("");
            expect(withChannelCategory(null, map)).toEqual({ categoryId: "" });
        });
    });

    describe("isLinked", () => {
        it("detects an existing assignment", () => {
            expect(isLinked({ eventId: "e1" })).toBe(true);
            expect(isLinked({ eventId: "  " })).toBe(false);
            expect(isLinked({})).toBe(false);
            expect(isLinked(null)).toBe(false);
        });
    });

    describe("annotateMatches", () => {
        it("attaches render-ready candidates and the ambiguity flag", () => {
            const items = [log()];
            annotateMatches(items, [event({ categoryName: "Raids" })]);
            expect(items[0].matchAmbiguous).toBe(false);
            expect(items[0].candidates).toEqual([{
                eventId: "e1", title: "SSC/TK", startTime: secs(START),
                categoryName: "Raids", diffMs: 30 * 60 * 1000, sameCategory: false, versionId: "", raidGroupIndex: 0,
            }]);
        });

        it("leaves already linked logs untouched", () => {
            const items = [log({ eventId: "e9", eventLabel: "Alt" })];
            annotateMatches(items, [event()]);
            expect(items[0].candidates).toBeUndefined();
            expect(items[0].eventId).toBe("e9");
        });

        it("annotates an empty candidate list when nothing matches", () => {
            const items = [log({ postedAt: START + 30 * HOUR_MS })];
            annotateMatches(items, [event()]);
            expect(items[0].candidates).toEqual([]);
        });
    });

    describe("autoMatches", () => {
        it("returns one pairing per unambiguously matched log", () => {
            const logs = [log({ id: "l1" }), log({ id: "l2", postedAt: START + 2 * HOUR_MS })];
            const pairs = autoMatches(logs, [event()]);
            expect(pairs.map((p) => [p.log.id, p.event.id])).toEqual([["l1", "e1"], ["l2", "e1"]]);
        });

        it("skips ambiguous, unmatched and already linked logs", () => {
            const a = event({ id: "e1", startTime: secs(START) });
            const b = event({ id: "e2", startTime: secs(START + 5 * HOUR_MS) });
            // a second raid two hours after `a` makes the early log a coin flip
            const c = event({ id: "e3", startTime: secs(START + 2 * HOUR_MS) });
            const logs = [
                log({ id: "ambiguous", postedAt: START + HOUR_MS }),
                log({ id: "nomatch", postedAt: START + 40 * HOUR_MS }),
                log({ id: "linked", eventId: "e1" }),
                log({ id: "clean", postedAt: START + 5 * HOUR_MS + 10 * 60 * 1000 }),
            ];
            const pairs = autoMatches(logs, [a, b, c]);
            expect(pairs.map((p) => p.log.id)).toEqual(["clean"]);
            expect(pairs[0].event.id).toBe("e2");
        });

        it("tolerates empty input", () => {
            expect(autoMatches([], [event()])).toEqual([]);
            expect(autoMatches(null, null)).toEqual([]);
        });
    });

    describe("the game version of the log (#746)", () => {
        // A TBC and a Forever raid the same evening, in two categories; the log
        // is posted in a third channel, so only the version can tell them apart.
        const tbcRaid = event({ id: "tbc", title: "SSC/TK", startTime: secs(START), categoryId: "catT", versionId: "tbc" });
        const foreverRaid = event({ id: "forever", title: "Barrow", startTime: secs(START + 15 * 60 * 1000), categoryId: "catF", versionId: "forever" });

        it("matches a log only to a raid of the version its host told", () => {
            const forever = log({ hostVersionId: "forever" });
            expect(candidatesFor(forever, [tbcRaid, foreverRaid]).map((c) => c.event.id)).toEqual(["forever"]);
            expect(autoMatches([forever], [tbcRaid, foreverRaid]).map((m) => m.event.id)).toEqual(["forever"]);
            const tbc = log({ hostVersionId: "tbc" });
            expect(autoMatches([tbc], [tbcRaid, foreverRaid]).map((m) => m.event.id)).toEqual(["tbc"]);
        });

        it("an old log reads the version from its link; an event without a version stays a candidate", () => {
            const old = log({ link: "https://fresh.warcraftlogs.com/reports/RPT1" });
            const bare = event({ id: "bare", startTime: secs(START), categoryId: "catT" });
            // fresh is the TBC site of the standard settings
            const ids = candidatesFor(old, [tbcRaid, foreverRaid, bare]).map((c) => c.event.id).sort();
            expect(ids).toEqual(["bare", "tbc"]);
        });

        it("for a log of unknown version, the version of the channel's category breaks the tie", () => {
            saveConfig({ categoryVersion: { catLogs: "forever" } });
            const unknown = log({ hostVersionId: "", categoryId: "catLogs" });
            const { match, ambiguous, candidates } = bestMatch(unknown, [tbcRaid, foreverRaid]);
            expect(candidates.map((c) => [c.event.id, c.sameVersion])).toEqual([["forever", true], ["tbc", false]]);
            expect(match.event.id).toBe("forever");
            expect(ambiguous).toBe(false);
        });

        it("without a category the two raids of the evening stay a question for the admin", () => {
            const unknown = log({ hostVersionId: "" });
            expect(bestMatch(unknown, [tbcRaid, foreverRaid]).ambiguous).toBe(true);
            expect(autoMatches([unknown], [tbcRaid, foreverRaid])).toEqual([]);
        });
    });
});
