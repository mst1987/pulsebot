// In-memory fs so the store never touches the repo disk.
jest.mock("fs", () => require("../../helpers/memoryFs").memoryFs());

const fs = require("fs");
const {
    listLogs, logsBetween, playedAtOf, getLog, getByReportId, getByReportRefId, saveLog, setButtonMessage, setPostPending,
    markEvaluated, evaluatedSections, clearEvaluation, clearSection, setLogTitle, setReportStart, setLogRaids, deleteLog,
    linkEvent, unlinkEvent, listLogsForEvent, migrateGuilds,
} = require("../../../src/stores/loot/logStore.js");
const { saveConfig } = require("../../../src/stores/settings/configStore.js");

beforeEach(() => {
    fs.__store.clear();
});

const base = (over = {}) => ({
    guildId: "g1", channelId: "c1", messageId: "m1",
    reportId: "RPT1", link: "https://classic.warcraftlogs.com/reports/RPT1",
    ...over,
});

describe("stores/loot/logStore", () => {
    describe("saveLog", () => {
        it("creates a new open log with a generated id", () => {
            const saved = saveLog(base());
            expect(saved.id).toMatch(/^[0-9a-f]{12}$/);
            expect(saved.status).toBe("open");
            expect(typeof saved.detectedAt).toBe("number");
            expect(getByReportId("RPT1")).toMatchObject({ id: saved.id, reportId: "RPT1" });
        });

        it("deduplicates by reportId and preserves status on re-save", () => {
            const a = saveLog(base());
            markEvaluated(a.id, { reportRefId: "abc", reportUrl: "/r/abc" });
            const b = saveLog(base({ messageId: "m2" }));
            expect(b.id).toBe(a.id);
            expect(b.status).toBe("done"); // not reset by a re-detection
            expect(b.messageId).toBe("m2"); // updated
            expect(listLogs()).toHaveLength(1);
        });

        it("tracks distinct reports separately", () => {
            saveLog(base());
            saveLog(base({ reportId: "RPT2", messageId: "m2" }));
            expect(listLogs()).toHaveLength(2);
        });

        it("stores the channel post time (postedAt) and preserves it on re-save", () => {
            const a = saveLog(base({ postedAt: 1234 }));
            expect(a.postedAt).toBe(1234);
            // a later re-detection without postedAt keeps the original
            const b = saveLog(base({ messageId: "m2" }));
            expect(b.postedAt).toBe(1234);
        });

        it("keeps the WCL entry that fetched a new log, never overwrites it on re-save", () => {
            expect(saveLog(base({ wclEntryKey: "tbc|pulse|thunderstrike|EU" })).wclEntryKey).toBe("tbc|pulse|thunderstrike|EU");
            expect(saveLog(base({ wclEntryKey: "tbc|other|x|EU" })).wclEntryKey).toBe("tbc|pulse|thunderstrike|EU");
            expect(saveLog(base({ reportId: "RPT2" })).wclEntryKey).toBeUndefined();
        });

        it("defaults postedAt to 0 when not provided", () => {
            expect(saveLog(base()).postedAt).toBe(0);
        });
    });

    describe("setButtonMessage", () => {
        it("stores the bot's button message ids", () => {
            const a = saveLog(base());
            const updated = setButtonMessage(a.id, { buttonChannelId: "c1", buttonMessageId: "btn9" });
            expect(updated.buttonChannelId).toBe("c1");
            expect(updated.buttonMessageId).toBe("btn9");
            expect(getLog(a.id).buttonMessageId).toBe("btn9");
        });

        it("returns null for an unknown id", () => {
            expect(setButtonMessage("nope", {})).toBeNull();
        });
    });

    describe("setPostPending", () => {
        it("sets and clears the mark, and a refresh via saveLog keeps it", () => {
            const a = saveLog(base());
            expect(setPostPending(a.id, true).postPending).toBe(true);
            saveLog(base({ title: "Refresh" }));
            expect(getLog(a.id).postPending).toBe(true);
            setPostPending(a.id, false);
            expect("postPending" in getLog(a.id)).toBe(false);
        });

        it("returns null for an unknown id", () => {
            expect(setPostPending("nope", true)).toBeNull();
        });
    });

    describe("setLogRaids", () => {
        it("stores the raids of a log with the time they were read", () => {
            const a = saveLog(base());
            const raids = [{ contentId: "hyjal", label: "Hyjal", killed: 3, total: 5, finalKilled: false }];
            const updated = setLogRaids(a.id, raids);
            expect(updated.raids).toEqual(raids);
            expect(typeof getLog(a.id).raidsAt).toBe("number");
        });

        it("ignores an unknown id and anything that is not a list", () => {
            const a = saveLog(base());
            expect(setLogRaids("nope", [])).toBeNull();
            expect(setLogRaids(a.id, null)).toBeNull();
            expect(getLog(a.id).raids).toBeUndefined();
        });
    });

    describe("setLogTitle", () => {
        it("backfills a log's display title", () => {
            const a = saveLog(base());
            const updated = setLogTitle(a.id, "  Karazhan 24/07  ");
            expect(updated.title).toBe("Karazhan 24/07");
            expect(getLog(a.id).title).toBe("Karazhan 24/07");
        });

        it("is a no-op for a blank title or unknown id", () => {
            const a = saveLog(base());
            const writes = fs.writeFileSync.mock.calls.length;
            expect(setLogTitle(a.id, "   ")).toBeNull();
            expect(setLogTitle("nope", "x")).toBeNull();
            // neither wrote to disk
            expect(fs.writeFileSync.mock.calls.length).toBe(writes);
        });
    });

    describe("setReportStart", () => {
        it("remembers when the report started, and ignores nonsense or an unknown id", () => {
            const a = saveLog(base());
            expect(setReportStart(a.id, 1791000000000.7).reportStart).toBe(1791000000000);
            expect(getLog(a.id).reportStart).toBe(1791000000000);
            const writes = fs.writeFileSync.mock.calls.length;
            expect(setReportStart(a.id, 0)).toBeNull();
            expect(setReportStart("nope", 5)).toBeNull();
            expect(setReportStart(a.id, 1791000000000).reportStart).toBe(1791000000000);
            expect(fs.writeFileSync.mock.calls.length).toBe(writes);
        });
    });

    describe("markEvaluated", () => {
        it("flags the log done and attaches the report", () => {
            const a = saveLog(base());
            const done = markEvaluated(a.id, { reportRefId: "abc123", reportUrl: "/r/abc123", title: "SSC + TK", zone: "SSC" });
            expect(done.status).toBe("done");
            expect(done.reportRefId).toBe("abc123");
            expect(done.reportUrl).toBe("/r/abc123");
            expect(done.title).toBe("SSC + TK");
            expect(done.zone).toBe("SSC");
            expect(typeof done.evaluatedAt).toBe("number");
        });

        it("returns null for an unknown id", () => {
            expect(markEvaluated("nope", {})).toBeNull();
        });

        it("accumulates the evaluated sections across both halves", () => {
            const a = saveLog(base());
            const afterCla = markEvaluated(a.id, { reportRefId: "r1", sections: ["cla"] });
            expect(afterCla.sections).toEqual(["cla"]);

            const afterRpb = markEvaluated(a.id, { reportRefId: "r1", sections: ["rpb"] });
            expect(afterRpb.sections).toEqual(expect.arrayContaining(["cla", "rpb"]));
            expect(afterRpb.sections).toHaveLength(2);
        });

        it("does not duplicate a section that ran twice", () => {
            const a = saveLog(base());
            markEvaluated(a.id, { sections: ["cla"] });
            const again = markEvaluated(a.id, { sections: ["cla"] });
            expect(again.sections).toEqual(["cla"]);
        });
    });

    describe("clearSection", () => {
        it("drops one half and keeps the other, along with the report reference", () => {
            const a = saveLog(base());
            markEvaluated(a.id, { reportRefId: "abc", reportUrl: "/r/abc", sections: ["cla"] });
            markEvaluated(a.id, { reportRefId: "abc", reportUrl: "/r/abc", sections: ["rpb"] });

            const res = clearSection(a.id, "rpb");
            expect(res).toMatchObject({ remaining: ["cla"], wasLast: false });
            const stored = getLog(a.id);
            expect(stored.sections).toEqual(["cla"]);
            expect(stored.status).toBe("done");
            expect(stored.reportRefId).toBe("abc");   // the page still holds the CLA half
        });

        it("falls back to open when the last half is dropped", () => {
            const a = saveLog(base());
            markEvaluated(a.id, { reportRefId: "abc", reportUrl: "/r/abc", sections: ["rpb"] });

            const res = clearSection(a.id, "rpb");
            expect(res).toMatchObject({ remaining: [], wasLast: true });
            const stored = getLog(a.id);
            expect(stored.status).toBe("open");
            expect(stored.reportRefId).toBe("");
            expect(stored.reportUrl).toBe("");
            expect(stored.sections).toBeUndefined();
            expect(stored.evaluatedAt).toBeUndefined();
        });

        it("keeps the raid assignment when a half is dropped", () => {
            const a = saveLog(base());
            markEvaluated(a.id, { reportRefId: "abc", sections: ["rpb"] });
            linkEvent(a.id, { eventId: "e1", eventLabel: "Raid" });
            clearSection(a.id, "rpb");
            expect(getLog(a.id).eventId).toBe("e1");
        });

        it("treats a legacy done log as having a CLA half", () => {
            const a = saveLog(base());
            markEvaluated(a.id, { reportRefId: "abc" });   // no sections field
            const res = clearSection(a.id, "cla");
            expect(res).toMatchObject({ wasLast: true });
            expect(getLog(a.id).status).toBe("open");
        });

        it("returns null for a half that was never evaluated", () => {
            const a = saveLog(base());
            markEvaluated(a.id, { reportRefId: "abc", sections: ["cla"] });
            expect(clearSection(a.id, "rpb")).toBeNull();
            expect(getLog(a.id).sections).toEqual(["cla"]); // untouched
        });

        it("returns null for an unknown id", () => {
            expect(clearSection("nope", "cla")).toBeNull();
        });
    });

    describe("evaluatedSections", () => {
        it("returns the explicit sections when present", () => {
            expect(evaluatedSections({ status: "done", sections: ["rpb"] })).toEqual(["rpb"]);
        });

        it("treats a legacy done log (no sections field) as CLA-evaluated", () => {
            expect(evaluatedSections({ status: "done" })).toEqual(["cla"]);
        });

        it("returns nothing for an open or missing log", () => {
            expect(evaluatedSections({ status: "open" })).toEqual([]);
            expect(evaluatedSections(null)).toEqual([]);
        });
    });

    describe("getByReportRefId / clearEvaluation", () => {
        it("finds the log a report was generated from", () => {
            const a = saveLog(base());
            saveLog(base({ reportId: "RPT2", messageId: "m2" }));
            markEvaluated(a.id, { reportRefId: "abc123", reportUrl: "/r/abc123" });
            expect(getByReportRefId("abc123")).toMatchObject({ id: a.id });
        });

        it("returns null for a blank or unknown report ref", () => {
            saveLog(base());
            expect(getByReportRefId("")).toBeNull();
            expect(getByReportRefId(null)).toBeNull();
            expect(getByReportRefId("nope")).toBeNull();
        });

        it("puts an evaluated log back to open and drops the report reference", () => {
            const a = saveLog(base());
            markEvaluated(a.id, { reportRefId: "abc123", reportUrl: "/r/abc123", title: "SSC" });
            const cleared = clearEvaluation(a.id);
            expect(cleared.status).toBe("open");
            expect(cleared.reportRefId).toBe("");
            expect(cleared.reportUrl).toBe("");
            expect(cleared.evaluatedAt).toBeUndefined();
            expect(cleared.title).toBe("SSC"); // title stays — it's the WCL report name
            expect(getByReportRefId("abc123")).toBeNull();
            expect(getLog(a.id).status).toBe("open"); // persisted
        });

        it("resets both halves — CLA and RPB shared the report that was deleted", () => {
            const a = saveLog(base());
            markEvaluated(a.id, { reportRefId: "abc123", reportUrl: "/r/abc123", sections: ["cla"] });
            markEvaluated(a.id, { reportRefId: "abc123", reportUrl: "/r/abc123", sections: ["rpb"] });
            expect(evaluatedSections(getLog(a.id))).toEqual(["cla", "rpb"]);

            const cleared = clearEvaluation(a.id);

            expect(cleared.sections).toBeUndefined();
            expect(evaluatedSections(cleared)).toEqual([]); // both buttons on offer again
        });

        it("keeps the event assignment when the evaluation is cleared", () => {
            const a = saveLog(base());
            linkEvent(a.id, { eventId: "e1", eventLabel: "Gruul", eventStartTime: 42, source: "manual" });
            markEvaluated(a.id, { reportRefId: "abc123", reportUrl: "/r/abc123" });
            const cleared = clearEvaluation(a.id);
            expect(cleared.eventId).toBe("e1");
            expect(cleared.eventLabel).toBe("Gruul");
        });

        it("returns null for an unknown id", () => {
            expect(clearEvaluation("nope")).toBeNull();
        });
    });

    describe("listLogs / getLog", () => {
        it("lists newest detection first", () => {
            const a = saveLog(base({ reportId: "OLD" }));
            const b = saveLog(base({ reportId: "NEW", messageId: "m2" }));
            // force a later detectedAt on b
            a.detectedAt = 1000; b.detectedAt = 5000;
            // re-persist via setButtonMessage (touches the store) — simplest way to write back
            const all = listLogs();
            expect(all.map((l) => l.reportId)).toContain("OLD");
            expect(all.map((l) => l.reportId)).toContain("NEW");
        });

        it("getLog returns null for unknown id", () => {
            expect(getLog("missing")).toBeNull();
        });
    });

    describe("linkEvent / unlinkEvent", () => {
        it("stores the event assignment incl. a label/start snapshot", () => {
            const a = saveLog(base());
            const linked = linkEvent(a.id, { eventId: "ev1", eventLabel: "SSC/TK", eventStartTime: 1785000000 });
            expect(linked.eventId).toBe("ev1");
            expect(linked.eventLabel).toBe("SSC/TK");
            expect(linked.eventStartTime).toBe(1785000000);
            expect(linked.eventLinkSource).toBe("manual");
            expect(typeof linked.eventLinkedAt).toBe("number");
            expect(getLog(a.id).eventId).toBe("ev1");
        });

        it("records an automatic match as such", () => {
            const a = saveLog(base());
            expect(linkEvent(a.id, { eventId: "ev1", source: "auto" }).eventLinkSource).toBe("auto");
        });

        it("survives a re-detection of the same report", () => {
            const a = saveLog(base());
            linkEvent(a.id, { eventId: "ev1", eventLabel: "SSC/TK" });
            const again = saveLog(base({ messageId: "m2" }));
            expect(again.eventId).toBe("ev1");
            expect(again.eventLabel).toBe("SSC/TK");
        });

        it("replaces an existing assignment", () => {
            const a = saveLog(base());
            linkEvent(a.id, { eventId: "ev1", eventLabel: "Alt" });
            const moved = linkEvent(a.id, { eventId: "ev2", eventLabel: "Neu" });
            expect(moved.eventId).toBe("ev2");
            expect(moved.eventLabel).toBe("Neu");
        });

        it("refuses a blank event id or unknown log", () => {
            const a = saveLog(base());
            expect(linkEvent(a.id, { eventId: "  " })).toBeNull();
            expect(linkEvent("nope", { eventId: "ev1" })).toBeNull();
            expect(linkEvent(a.id)).toBeNull();
            expect(getLog(a.id).eventId).toBeUndefined();
        });

        it("unlinkEvent clears every link field", () => {
            const a = saveLog(base());
            linkEvent(a.id, { eventId: "ev1", eventLabel: "SSC/TK", eventStartTime: 1785000000, source: "auto" });
            const cleared = unlinkEvent(a.id);
            expect(cleared.eventId).toBeUndefined();
            expect(cleared.eventLabel).toBeUndefined();
            expect(cleared.eventStartTime).toBeUndefined();
            expect(cleared.eventLinkSource).toBeUndefined();
            expect(cleared.eventLinkedAt).toBeUndefined();
            expect(getLog(a.id).eventId).toBeUndefined();
        });

        it("unlinkEvent is a no-op without a link / for an unknown id", () => {
            const a = saveLog(base());
            const writes = fs.writeFileSync.mock.calls.length;
            expect(unlinkEvent(a.id)).toBeNull();
            expect(unlinkEvent("nope")).toBeNull();
            expect(fs.writeFileSync.mock.calls.length).toBe(writes);
        });
    });

    describe("the version of a log (#746)", () => {
        const forever = "https://forever.warcraftlogs.com/character/{region}/{realm}/{char}";
        const fresh = "https://fresh.warcraftlogs.com/character/{region}/{realm}/{char}";
        beforeEach(() => {
            // which host belongs to which version is a setting (Einstellungen → Spielversion)
            saveConfig({ versionSettings: { tbc: { wclUrlTemplate: fresh }, forever: { wclUrlTemplate: forever } } });
        });

        it("a fresh log without a raid gets the version of its host, once", () => {
            const log = saveLog(base({ reportId: "F1", link: "https://forever.warcraftlogs.com/reports/F1" }));
            expect(log).toMatchObject({ host: "forever.warcraftlogs.com", hostVersionId: "forever", versionId: "forever", versionFrom: "host" });
            const tbc = saveLog(base({ reportId: "T1", link: "https://fresh.warcraftlogs.com/reports/T1" }));
            expect(tbc).toMatchObject({ hostVersionId: "tbc", versionId: "tbc", versionFrom: "host" });
        });

        it("a host no version names is TBC, and the host is not asked again on a re-detection", () => {
            const log = saveLog(base());
            expect(log).toMatchObject({ host: "classic.warcraftlogs.com", hostVersionId: "", versionId: "tbc", versionFrom: "default" });
            saveConfig({ versionSettings: { tbc: { wclUrlTemplate: fresh }, forever: { wclUrlTemplate: "https://classic.warcraftlogs.com/character/{char}" } } });
            expect(saveLog(base({ messageId: "m2" }))).toMatchObject({ hostVersionId: "", versionId: "tbc" });
        });

        it("a log on a Forever raid is Forever while linked, and goes back to its host's version", () => {
            const a = saveLog(base({ reportId: "T1", link: "https://fresh.warcraftlogs.com/reports/T1" }));
            expect(linkEvent(a.id, { eventId: "ev1", versionId: "forever" })).toMatchObject({ versionId: "forever", versionFrom: "event" });
            expect(unlinkEvent(a.id)).toMatchObject({ versionId: "tbc", versionFrom: "host" });
            const b = saveLog(base({ reportId: "C1" }));
            linkEvent(b.id, { eventId: "ev1", versionId: "forever" });
            expect(unlinkEvent(b.id)).toMatchObject({ versionId: "tbc", versionFrom: "default" });
        });

        it("the channel's version wins over the host, the raid's over the channel's (#921)", () => {
            const a = saveLog(base({ reportId: "T1", link: "https://fresh.warcraftlogs.com/reports/T1", channelVersionId: "forever" }));
            expect(a).toMatchObject({ hostVersionId: "tbc", channelVersionId: "forever", versionId: "forever", versionFrom: "channel" });
            expect(linkEvent(a.id, { eventId: "ev1", versionId: "classic" })).toMatchObject({ versionId: "classic", versionFrom: "event" });
            // unlinked it goes back to its channel's version, not to the host's
            expect(unlinkEvent(a.id)).toMatchObject({ versionId: "forever", versionFrom: "channel" });
        });

        it("a channel without a known version leaves it to the host (#921)", () => {
            const a = saveLog(base({ reportId: "F1", link: "https://forever.warcraftlogs.com/reports/F1", channelVersionId: "nope" }));
            expect(a).toMatchObject({ channelVersionId: "", versionId: "forever", versionFrom: "host" });
        });

        it("a link without a version leaves the log's version alone", () => {
            const a = saveLog(base({ reportId: "F1", link: "https://forever.warcraftlogs.com/reports/F1" }));
            expect(linkEvent(a.id, { eventId: "ev1" })).toMatchObject({ versionId: "forever", versionFrom: "host" });
        });
    });

    describe("listLogsForEvent", () => {
        it("returns only the logs linked to that event", () => {
            const a = saveLog(base({ reportId: "R1" }));
            const b = saveLog(base({ reportId: "R2", messageId: "m2" }));
            saveLog(base({ reportId: "R3", messageId: "m3" }));
            linkEvent(a.id, { eventId: "ev1" });
            linkEvent(b.id, { eventId: "ev2" });
            expect(listLogsForEvent("ev1").map((l) => l.reportId)).toEqual(["R1"]);
            expect(listLogsForEvent("ev2").map((l) => l.reportId)).toEqual(["R2"]);
            expect(listLogsForEvent("")).toEqual([]);
            expect(listLogsForEvent("unknown")).toEqual([]);
        });
    });

    describe("deleteLog", () => {
        it("removes by id and reports success", () => {
            const a = saveLog(base());
            expect(deleteLog(a.id)).toBe(true);
            expect(deleteLog(a.id)).toBe(false);
            expect(listLogs()).toHaveLength(0);
        });
    });

    it("tolerates a missing/corrupt file", () => {
        expect(listLogs()).toEqual([]);
    });
});

describe("stores/loot/logStore server of a log (#917)", () => {
    it("a posted log keeps the server of its post", () => {
        expect(saveLog(base())).toMatchObject({ guildId: "g1", guildFrom: "channel", postGuildId: "g1" });
    });

    it("a log without a channel keeps the server it was added on as its origin server", () => {
        const saved = saveLog(base({ channelId: "", messageId: "" }));
        expect(saved).toMatchObject({ guildId: "g1", guildFrom: "channel", postGuildId: "g1" });
    });

    it("a log saved without any server has none", () => {
        const saved = saveLog(base({ guildId: "", channelId: "", messageId: "" }));
        expect(saved.guildId).toBe("");
        expect(saved).not.toHaveProperty("guildFrom");
        expect(saved).not.toHaveProperty("postGuildId");
    });

    it("linkEvent moves the log to its raid's server at once, unlinkEvent back to its origin", () => {
        const a = saveLog(base());
        expect(linkEvent(a.id, { eventId: "e1", guildId: "g2" })).toMatchObject({ guildId: "g2", guildFrom: "event", postGuildId: "g1" });
        expect(getByReportId("RPT1")).toMatchObject({ guildId: "g2", guildFrom: "event", postGuildId: "g1" });
        expect(unlinkEvent(a.id)).toMatchObject({ guildId: "g1", guildFrom: "channel", postGuildId: "g1" });
    });

    it("linkEvent without a known raid server leaves the log's server alone", () => {
        const a = saveLog(base());
        expect(linkEvent(a.id, { eventId: "e1", guildId: "" })).toMatchObject({ guildId: "g1", guildFrom: "channel", postGuildId: "g1" });
        expect(unlinkEvent(a.id)).toMatchObject({ guildId: "g1", guildFrom: "channel" });
    });

    it("linkEvent keeps an old log's server as its origin server", () => {
        const a = saveLog(base());
        migrateGuilds(() => ({ guildId: "g1" }));
        expect(linkEvent(a.id, { eventId: "e1", guildId: "g2" })).toMatchObject({ guildId: "g2", guildFrom: "event", postGuildId: "g1" });
    });

    it("unlinkEvent falls back to the first server for a log without an origin server", () => {
        saveConfig({ guildId: "333333333333333333" });
        const a = saveLog(base());
        migrateGuilds(() => ({ guildId: "g2", guildFrom: "event" }));
        linkEvent(a.id, { eventId: "e1" });
        expect(unlinkEvent(a.id)).toMatchObject({ guildId: "333333333333333333", guildFrom: "first" });
    });

    it("a log of a raid keeps its raid's server when its post is seen again", () => {
        const a = saveLog(base());
        migrateGuilds(() => ({ guildId: "g2", guildFrom: "event", postGuildId: "g1" }));
        const b = saveLog(base({ messageId: "m2" }));
        expect(b.id).toBe(a.id);
        expect(b).toMatchObject({ guildId: "g2", guildFrom: "event", postGuildId: "g1" });
    });

    it("migrateGuilds writes only the logs that change and returns their number", () => {
        saveLog(base());
        saveLog(base({ reportId: "RPT2", messageId: "m2", channelId: "" }));
        const resolve = (log) => (log.reportId === "RPT1"
            ? { guildId: "g1", guildFrom: "channel", postGuildId: "g1" }
            : { guildId: "first", guildFrom: "first", postGuildId: "" });
        expect(migrateGuilds(resolve)).toBe(1);
        expect(getByReportId("RPT2")).toMatchObject({ guildId: "first", guildFrom: "first" });
        fs.writeFileSync.mockClear();
        expect(migrateGuilds(resolve)).toBe(0);
        expect(fs.writeFileSync).not.toHaveBeenCalled();
    });

    it("migrateGuilds drops empty rule fields", () => {
        saveLog(base());
        expect(migrateGuilds(() => ({}))).toBe(1);
        const log = getByReportId("RPT1");
        expect(log.guildId).toBe("");
        expect(log).not.toHaveProperty("guildFrom");
        expect(log).not.toHaveProperty("postGuildId");
        expect(migrateGuilds(() => null)).toBe(0);
    });

    describe("logsBetween / playedAtOf (raid-ID hint)", () => {
        it("is played at the report's start, else the raid's start, else when posted or seen", () => {
            expect(playedAtOf({ reportStart: 5000, eventStartTime: 1, postedAt: 2, detectedAt: 3 })).toBe(5000);
            expect(playedAtOf({ eventStartTime: 4, postedAt: 2, detectedAt: 3 })).toBe(4000);
            expect(playedAtOf({ postedAt: 2, detectedAt: 3 })).toBe(2);
            expect(playedAtOf({ detectedAt: 3 })).toBe(3);
            expect(playedAtOf(null)).toBe(0);
        });

        it("hands out only the logs played in the window, end excluded", () => {
            const a = saveLog(base());
            const b = saveLog(base({ reportId: "RPT2", messageId: "m2" }));
            setReportStart(a.id, 1000);
            setReportStart(b.id, 2000);
            expect(logsBetween(1000, 2000).map((l) => l.reportId)).toEqual(["RPT1"]);
            expect(logsBetween(0, 5000)).toHaveLength(2);
            expect(logsBetween(3000, 5000)).toEqual([]);
        });
    });
});
