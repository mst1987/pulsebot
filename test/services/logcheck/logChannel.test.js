jest.mock("../../../src/stores/settings/settingsStore.js");
jest.mock("../../../src/stores/loot/logStore.js");
jest.mock("../../../src/services/discord/discord.js");
jest.mock("../../../src/utils/logcheck/report.js", () => {
    class ReportError extends Error {}
    return { buildReport: jest.fn(), ReportError };
});
const mockGetFights = jest.fn();
jest.mock("../../../src/classes/warcraftlogs.js", () =>
    jest.fn().mockImplementation(() => ({ getFights: mockGetFights })));

const { ChannelType } = require("discord.js");
const { getConfig } = require("../../../src/stores/settings/settingsStore.js");
const logStore = require("../../../src/stores/loot/logStore.js");
const discord = require("../../../src/services/discord/discord.js");
require("../../helpers/discordMock").withClientHelpers(discord);
const { buildReport, ReportError } = require("../../../src/utils/logcheck/report.js");
const { handleLogMessage, evaluateLog, scanLogChannels, backfillLogTitles, messageText, enrichLogButton, refreshLogButton } = require("../../../src/services/logcheck/logChannel.js");

const { makeClient, makeChannel } = require("../../helpers/discordClient");

const BOT = { id: "botself" };
const CLIENT = makeClient({ user: BOT });

function msg(over = {}) {
    return {
        author: { id: "someuser" },
        guildId: "g1",
        channelId: "logch",
        id: "m1",
        createdTimestamp: 111000,
        content: "",
        embeds: [],
        components: [],
        reply: jest.fn(),
        ...over,
    };
}

beforeEach(() => {
    jest.clearAllMocks();
    discord.getClient.mockReturnValue(CLIENT);
    getConfig.mockReturnValue({ serverSettings: { g1: { logChannels: [{ channelId: "logch", versionId: "forever" }] } } });
    logStore.getByReportId.mockReturnValue(null);
    // the real saveLog dedups by reportId and keeps the existing entry's state,
    // so a refresh of an already-evaluated log carries its sections along
    logStore.saveLog.mockImplementation((d) => {
        const existing = logStore.getByReportId(d.reportId);
        return { id: "log1", status: "open", ...(existing || {}), ...d };
    });
    logStore.setButtonMessage.mockReturnValue(null);
    // mirror the real implementation: explicit sections win, a legacy "done" log
    // counts as having had its CLA half evaluated
    logStore.evaluatedSections.mockImplementation((log) => {
        if (!log) return [];
        if (Array.isArray(log.sections) && log.sections.length) return log.sections;
        return log.status === "done" ? ["cla"] : [];
    });
    discord.postLogButton.mockResolvedValue({ channelId: "logch", messageId: "btn1" });
});

describe("services/logcheck/logChannel — messageText", () => {
    it("gathers text from content, embeds and link buttons", () => {
        const text = messageText(msg({
            content: "hi https://classic.warcraftlogs.com/reports/AAA",
            embeds: [{ url: "https://fresh.warcraftlogs.com/reports/BBB", title: "T", description: "D", fields: [{ name: "n", value: "v" }] }],
            components: [{ components: [{ url: "https://classic.warcraftlogs.com/reports/CCC" }] }],
        }));
        expect(text).toContain("AAA");
        expect(text).toContain("BBB");
        expect(text).toContain("CCC");
        expect(text).toContain("v");
    });
});

describe("services/logcheck/logChannel — enrichLogButton", () => {
    it("reads name and start of the report and draws them into the message", async () => {
        const log = { id: "log1", reportId: "RPT1", link: "https://classic.warcraftlogs.com/reports/RPT1" };
        logStore.getLog.mockReturnValue({ ...log, title: "Black Temple", reportStart: 1791000000000 });
        discord.finishLogButton.mockResolvedValue(true);
        const client = { getFights: jest.fn(async () => ({ title: "Black Temple", start: 1791000000000, fights: [] })) };
        expect(await enrichLogButton(log, { channelId: "logch", messageId: "btn1" }, { client })).toBe(true);
        expect(client.getFights).toHaveBeenCalledWith("RPT1");
        expect(logStore.setLogTitle).toHaveBeenCalledWith("log1", "Black Temple");
        expect(logStore.setReportStart).toHaveBeenCalledWith("log1", 1791000000000);
        expect(discord.finishLogButton).toHaveBeenCalledWith("logch", "btn1", expect.objectContaining({
            logId: "log1", title: "Black Temple", link: log.link, startMs: 1791000000000, doneSections: [],
        }));
    });

    it("leaves the message alone when Warcraft Logs answers nothing or fails", async () => {
        const log = { id: "log1", reportId: "RPT1" };
        expect(await enrichLogButton(log, { channelId: "c", messageId: "m" }, { client: { getFights: jest.fn(async () => ({})) } })).toBe(false);
        expect(await enrichLogButton(log, { channelId: "c", messageId: "m" }, { client: { getFights: jest.fn(async () => { throw new Error("429"); }) } })).toBe(false);
        expect(discord.finishLogButton).not.toHaveBeenCalled();
    });

    it("a fresh log asks for name and date right after posting its message", async () => {
        mockGetFights.mockResolvedValue({ title: "SSC", start: 1791000000000 });
        logStore.getLog.mockReturnValue({ id: "log1", title: "SSC", reportStart: 1791000000000 });
        await handleLogMessage(msg({ content: "log https://classic.warcraftlogs.com/reports/RPT1" }));
        await new Promise((r) => setImmediate(r));
        expect(mockGetFights).toHaveBeenCalledWith("RPT1");
        expect(discord.finishLogButton).toHaveBeenCalledWith("logch", "btn1", expect.objectContaining({ title: "SSC" }));
    });
});

describe("services/logcheck/logChannel — handleLogMessage", () => {
    it("registers a fresh log and posts the evaluate buttons", async () => {
        await handleLogMessage(msg({ content: "log https://classic.warcraftlogs.com/reports/RPT1" }));
        expect(logStore.saveLog).toHaveBeenCalledWith(expect.objectContaining({ reportId: "RPT1", channelId: "logch", source: "listener", postedAt: 111000, channelVersionId: "forever" }));
        expect(discord.postLogButton).toHaveBeenCalledWith(expect.any(Object), expect.objectContaining({ logId: "log1", doneSections: [] }));
        // postLogButton answers { channelId, messageId }, the store keeps them as button* (they were lost before)
        expect(logStore.setButtonMessage).toHaveBeenCalledWith("log1", { buttonChannelId: "logch", buttonMessageId: "btn1" });
    });

    it("ignores messages outside the configured log channels", async () => {
        await handleLogMessage(msg({ channelId: "other", content: "https://classic.warcraftlogs.com/reports/RPT1" }));
        expect(logStore.saveLog).not.toHaveBeenCalled();
        expect(discord.postLogButton).not.toHaveBeenCalled();
    });

    it("ignores a log channel of another server (#921)", async () => {
        await handleLogMessage(msg({ guildId: "g2", content: "https://classic.warcraftlogs.com/reports/RPT1" }));
        expect(logStore.saveLog).not.toHaveBeenCalled();
    });

    it("still listens to the old global list until its migration ran, without a channel version", async () => {
        getConfig.mockReturnValue({ logChannelIds: ["logch"] });
        await handleLogMessage(msg({ content: "https://classic.warcraftlogs.com/reports/RPT1" }));
        expect(logStore.saveLog).toHaveBeenCalledWith(expect.objectContaining({ reportId: "RPT1", channelVersionId: "" }));
    });

    it("ignores the bot's own messages", async () => {
        await handleLogMessage(msg({ author: { id: "botself" }, content: "https://classic.warcraftlogs.com/reports/RPT1" }));
        expect(logStore.saveLog).not.toHaveBeenCalled();
    });

    it("still offers the RPB button for a report whose CLA already ran", async () => {
        logStore.getByReportId.mockReturnValue({ id: "log1", status: "done", sections: ["cla"] });
        await handleLogMessage(msg({ content: "https://classic.warcraftlogs.com/reports/RPT1" }));
        expect(logStore.saveLog).toHaveBeenCalled();
        expect(discord.postLogButton).toHaveBeenCalledWith(expect.any(Object), expect.objectContaining({ doneSections: ["cla"] }));
    });

    it("does not re-post once both analyses are done", async () => {
        logStore.getByReportId.mockReturnValue({ id: "log1", status: "done", sections: ["cla", "rpb"] });
        await handleLogMessage(msg({ content: "https://classic.warcraftlogs.com/reports/RPT1" }));
        expect(logStore.saveLog).not.toHaveBeenCalled();
        expect(discord.postLogButton).not.toHaveBeenCalled();
    });

    it("does not re-post when a live button already exists", async () => {
        logStore.getByReportId.mockReturnValue({ id: "log1", status: "open", buttonChannelId: "logch", buttonMessageId: "btn0" });
        discord.logButtonExists.mockResolvedValue(true);
        await handleLogMessage(msg({ content: "https://classic.warcraftlogs.com/reports/RPT1" }));
        expect(discord.logButtonExists).toHaveBeenCalledWith("logch", "btn0");
        expect(logStore.saveLog).not.toHaveBeenCalled();
        expect(discord.postLogButton).not.toHaveBeenCalled();
    });

    it("posts the buttons again when the stored message was deleted", async () => {
        logStore.getByReportId.mockReturnValue({ id: "log1", status: "open", buttonChannelId: "logch", buttonMessageId: "btn0" });
        discord.logButtonExists.mockResolvedValue(false);
        await handleLogMessage(msg({ content: "https://classic.warcraftlogs.com/reports/RPT1" }));
        expect(discord.postLogButton).toHaveBeenCalled();
        expect(logStore.setButtonMessage).toHaveBeenCalledWith("log1", { buttonChannelId: "logch", buttonMessageId: "btn1" });
    });

    it("posts the buttons when the stored message sits in another channel", async () => {
        logStore.getByReportId.mockReturnValue({ id: "log1", status: "open", buttonChannelId: "otherch", buttonMessageId: "btn0" });
        discord.logButtonExists.mockResolvedValue(true);
        await handleLogMessage(msg({ content: "https://classic.warcraftlogs.com/reports/RPT1" }));
        expect(discord.logButtonExists).not.toHaveBeenCalled();
        expect(discord.postLogButton).toHaveBeenCalled();
    });

    it("does nothing when there is no message link", async () => {
        await handleLogMessage(msg({ content: "just chatting" }));
        expect(logStore.saveLog).not.toHaveBeenCalled();
    });

    it("survives a failing postLogButton without throwing", async () => {
        discord.postLogButton.mockRejectedValue(new Error("discord down"));
        await expect(handleLogMessage(msg({ content: "https://classic.warcraftlogs.com/reports/RPT1" }))).resolves.toBeUndefined();
        expect(logStore.saveLog).toHaveBeenCalled();
    });
});

describe("services/logcheck/logChannel — evaluateLog", () => {
    it("builds with the log's stored version, the version of its raid (#746)", async () => {
        logStore.getLog.mockReturnValue({ id: "l1", status: "open", link: "x", versionId: "forever", versionFrom: "event" });
        buildReport.mockRejectedValue(Object.assign(new ReportError("Logs von WoW Forever werden noch nicht ausgewertet."), { unsupported: true, versionId: "forever" }));

        const res = await evaluateLog("l1");

        expect(buildReport).toHaveBeenCalledWith("x", expect.objectContaining({ versionId: "forever" }));
        expect(res).toEqual({ ok: false, unsupported: true, versionId: "forever", error: "Logs von WoW Forever werden noch nicht ausgewertet." });
        expect(logStore.markEvaluated).not.toHaveBeenCalled();
    });

    it("returns an error for an unknown log", async () => {
        logStore.getLog.mockReturnValue(null);
        const res = await evaluateLog("missing");
        expect(res.ok).toBe(false);
        expect(buildReport).not.toHaveBeenCalled();
    });

    it("refuses to run the same half twice and surfaces the existing url", async () => {
        logStore.getLog.mockReturnValue({ id: "l1", status: "done", sections: ["cla"], reportUrl: "/r/xy" });
        const res = await evaluateLog("l1", "cla");
        expect(res).toMatchObject({ ok: false, already: true, url: "/r/xy" });
        expect(res.error).toContain("CLA");
        expect(buildReport).not.toHaveBeenCalled();
    });

    it("still runs the RPB half when only the CLA half is done", async () => {
        logStore.getLog.mockReturnValue({ id: "l1", status: "done", sections: ["cla"], reportRefId: "abc123", link: "x" });
        logStore.markEvaluated.mockReturnValue({ id: "l1", sections: ["cla", "rpb"] });
        buildReport.mockResolvedValue({ id: "abc123", url: "/r/abc123", report: { title: "T", zone: "Z" } });

        const res = await evaluateLog("l1", "rpb");
        expect(res).toMatchObject({ ok: true, section: "rpb" });
        // merges into the page the CLA run created rather than making a second one
        expect(buildReport).toHaveBeenCalledWith("x", { versionId: "tbc", sections: ["rpb"], mergeIntoId: "abc123", force: false, plannedIds: [], guildId: "" });
    });

    it("builds, marks evaluated and returns the url on success", async () => {
        logStore.getLog.mockReturnValue({ id: "l1", status: "open", link: "https://classic.warcraftlogs.com/reports/RPT1" });
        logStore.markEvaluated.mockReturnValue({ id: "l1", status: "done", sections: ["cla"], buttonMessageId: "btn1" });
        buildReport.mockResolvedValue({ id: "abc123", url: "/r/abc123", report: { title: "SSC + TK", zone: "SSC" } });

        const res = await evaluateLog("l1");
        expect(buildReport).toHaveBeenCalledWith(
            "https://classic.warcraftlogs.com/reports/RPT1",
            { versionId: "tbc", sections: ["cla"], mergeIntoId: undefined, force: false, plannedIds: [], guildId: "" },
        );
        expect(logStore.markEvaluated).toHaveBeenCalledWith("l1", expect.objectContaining({
            reportRefId: "abc123", reportUrl: "/r/abc123", title: "SSC + TK", sections: ["cla"],
        }));
        expect(res).toMatchObject({ ok: true, id: "abc123", url: "/r/abc123", section: "cla" });
    });

    it("hands the guard the instances the log's own raid planned", async () => {
        const eventStore = require("../../../src/stores/events/eventStore.js");
        const spy = jest.spyOn(eventStore, "getEvent").mockReturnValue({ id: "eh-1", instanceIds: ["hyjal", "bt"] });
        logStore.getLog.mockReturnValue({ id: "l1", status: "open", link: "x", eventId: "eh-1" });
        buildReport.mockRejectedValue(new ReportError("egal"));
        await evaluateLog("l1");
        expect(spy).toHaveBeenCalledWith("eh-1");
        expect(buildReport).toHaveBeenCalledWith("x", expect.objectContaining({ plannedIds: ["hyjal", "bt"] }));
        spy.mockRestore();
    });

    it("plans nothing for a log linked to a Raid-Helper event", async () => {
        logStore.getLog.mockReturnValue({ id: "l1", status: "open", link: "x", eventId: "1234567890" });
        buildReport.mockRejectedValue(new ReportError("egal"));
        await evaluateLog("l1");
        expect(buildReport).toHaveBeenCalledWith("x", expect.objectContaining({ plannedIds: [] }));
    });

    it("defaults to the CLA half when no section is given", async () => {
        logStore.getLog.mockReturnValue({ id: "l1", status: "open", link: "x" });
        logStore.markEvaluated.mockReturnValue({ id: "l1", sections: ["cla"] });
        buildReport.mockResolvedValue({ id: "a", url: "/r/a", report: { title: "T" } });
        const res = await evaluateLog("l1");
        expect(res.section).toBe("cla");
    });

    it("surfaces a ReportError message and does not mark evaluated", async () => {
        logStore.getLog.mockReturnValue({ id: "l1", status: "open", link: "x" });
        buildReport.mockRejectedValue(new ReportError("Report ist privat."));
        const res = await evaluateLog("l1");
        expect(res).toMatchObject({ ok: false, error: "Report ist privat." });
        expect(logStore.markEvaluated).not.toHaveBeenCalled();
    });

    it("passes on that Warcraft Logs does not give the version's logs out yet", async () => {
        logStore.getLog.mockReturnValue({ id: "l1", status: "open", link: "x" });
        buildReport.mockRejectedValue(Object.assign(new ReportError("zu"), { unsupported: true, apiClosed: true, versionId: "forever" }));
        const res = await evaluateLog("l1");
        expect(res).toMatchObject({ ok: false, unsupported: true, apiClosed: true, versionId: "forever" });
        expect(logStore.markEvaluated).not.toHaveBeenCalled();
    });
});

describe("services/logcheck/logChannel — the message under the log follows every evaluation", () => {
    const LOG = { id: "l1", status: "open", link: "x", channelId: "logch", messageId: "src1", title: "Hyjal + BT", reportStart: 5 };
    // like the store: what markEvaluated saved is what getLog reads afterwards
    const evaluatedAs = (saved) => logStore.markEvaluated.mockImplementation(() => {
        logStore.getLog.mockReturnValue(saved);
        return saved;
    });

    beforeEach(() => {
        logStore.getLog.mockReturnValue(null);
        logStore.markEvaluated.mockReset();
        discord.finishLogButton.mockResolvedValue(true);
        discord.findLogButtonMessage.mockResolvedValue(null);
    });

    it("redraws the stored message after an evaluation, whoever started it (the web too)", async () => {
        logStore.getLog.mockReturnValue(LOG);
        evaluatedAs({ ...LOG, status: "done", sections: ["cla", "rpb"], reportUrl: "/r/a",
            buttonChannelId: "logch", buttonMessageId: "btn1" });
        buildReport.mockResolvedValue({ id: "a", url: "/r/a", report: { title: "Hyjal + BT" } });
        await evaluateLog("l1", "rpb");
        expect(discord.finishLogButton).toHaveBeenCalledWith("logch", "btn1", {
            logId: "l1", title: "Hyjal + BT", link: "x", startMs: 5, doneSections: ["cla", "rpb"], reportUrl: "/r/a",
        });
        expect(discord.findLogButtonMessage).not.toHaveBeenCalled();
    });

    it("takes the clicked message as hint for a log without stored ids and remembers it", async () => {
        logStore.getLog.mockReturnValue(LOG);
        evaluatedAs({ ...LOG, status: "done", sections: ["cla"], reportUrl: "/r/a" });
        buildReport.mockResolvedValue({ id: "a", url: "/r/a", report: { title: "T" } });
        await evaluateLog("l1", "cla", { button: { channelId: "logch", messageId: "btnX" } });
        expect(logStore.setButtonMessage).toHaveBeenCalledWith("l1", { buttonChannelId: "logch", buttonMessageId: "btnX" });
        expect(discord.finishLogButton).toHaveBeenCalledWith("logch", "btnX", expect.objectContaining({ doneSections: ["cla"] }));
        expect(discord.findLogButtonMessage).not.toHaveBeenCalled();
    });

    it("finds the bot's reply under the log post when neither ids nor a hint are there", async () => {
        discord.findLogButtonMessage.mockResolvedValue({ channelId: "logch", messageId: "btnF" });
        discord.finishLogButton.mockResolvedValue(true);
        await expect(refreshLogButton({ ...LOG, sections: ["cla"], status: "done", reportUrl: "/r/a" })).resolves.toBe(true);
        // only a reply of this log counts — a post with two links has two replies
        expect(discord.findLogButtonMessage).toHaveBeenCalledWith("logch", "src1", { logId: "l1", link: "x" });
        expect(logStore.setButtonMessage).toHaveBeenCalledWith("l1", { buttonChannelId: "logch", buttonMessageId: "btnF" });
        expect(discord.finishLogButton).toHaveBeenCalledWith("logch", "btnF", expect.objectContaining({ reportUrl: "/r/a" }));
    });

    it("brings a lagging message up to date when its button is clicked for a half that already ran", async () => {
        logStore.getLog.mockReturnValue({ ...LOG, status: "done", sections: ["cla", "rpb"], reportUrl: "/r/a" });
        const res = await evaluateLog("l1", "rpb", { button: { channelId: "logch", messageId: "btnX" } });
        expect(res).toMatchObject({ ok: false, already: true });
        expect(buildReport).not.toHaveBeenCalled();
        expect(discord.finishLogButton).toHaveBeenCalledWith("logch", "btnX", expect.objectContaining({ doneSections: ["cla", "rpb"] }));
    });

    it("shows an open log without the evaluation's link (a discarded last half) and accepts an id", async () => {
        logStore.getLog.mockReturnValue({ ...LOG, buttonChannelId: "logch", buttonMessageId: "btn1", reportUrl: "" });
        await refreshLogButton("l1");
        expect(discord.finishLogButton).toHaveBeenCalledWith("logch", "btn1", expect.objectContaining({ doneSections: [], reportUrl: "" }));
    });

    it("does nothing without a message to redraw and never throws", async () => {
        discord.findLogButtonMessage.mockResolvedValue(null);
        await expect(refreshLogButton(LOG)).resolves.toBe(false);
        expect(discord.finishLogButton).not.toHaveBeenCalled();
        logStore.getLog.mockReturnValue(null);
        await expect(refreshLogButton("nope")).resolves.toBe(false);
        discord.findLogButtonMessage.mockRejectedValue(new Error("down"));
        await expect(refreshLogButton(LOG)).resolves.toBe(false);
    });

    it("moves to the bot's reply when the stored message is gone", async () => {
        logStore.getLog.mockReturnValue({ ...LOG, buttonChannelId: "logch", buttonMessageId: "old" });
        discord.finishLogButton.mockImplementation(async (ch, id) => id !== "old");
        discord.findLogButtonMessage.mockResolvedValue({ channelId: "logch", messageId: "btnF" });
        await expect(refreshLogButton("l1")).resolves.toBe(true);
        expect(discord.finishLogButton).toHaveBeenCalledWith("logch", "btnF", expect.any(Object));
        expect(logStore.setButtonMessage).toHaveBeenCalledWith("l1", { buttonChannelId: "logch", buttonMessageId: "btnF" });
    });

    it("forgets a stored message that is gone and found nowhere else", async () => {
        logStore.getLog.mockReturnValue({ ...LOG, buttonChannelId: "logch", buttonMessageId: "old" });
        discord.finishLogButton.mockResolvedValue(false);
        await expect(refreshLogButton("l1")).resolves.toBe(false);
        expect(logStore.setButtonMessage).toHaveBeenCalledWith("l1", {});
    });

    it("redraws an older clicked message of the same log as well", async () => {
        logStore.getLog.mockReturnValue({ ...LOG, buttonChannelId: "logch", buttonMessageId: "btn1" });
        await refreshLogButton("l1", { hint: { channelId: "logch", messageId: "btnOld" } });
        expect(discord.finishLogButton).toHaveBeenCalledWith("logch", "btn1", expect.any(Object));
        expect(discord.finishLogButton).toHaveBeenCalledWith("logch", "btnOld", expect.any(Object));
        expect(logStore.setButtonMessage).not.toHaveBeenCalled();
    });

    it("runs one redraw per log at a time, each with the state of its turn", async () => {
        const stored = { ...LOG, buttonChannelId: "logch", buttonMessageId: "btn1" };
        logStore.getLog.mockReturnValue({ ...stored, sections: ["cla"], status: "done" });
        let release;
        discord.finishLogButton.mockImplementationOnce(() => new Promise((r) => { release = r; }));
        const first = refreshLogButton("l1");
        const second = refreshLogButton("l1");
        while (!release) await Promise.resolve();
        // the RPB half lands while the first redraw still waits on Discord
        logStore.getLog.mockReturnValue({ ...stored, sections: ["cla", "rpb"], status: "done" });
        expect(discord.finishLogButton).toHaveBeenCalledTimes(1);
        release(true);
        await Promise.all([first, second]);
        expect(discord.finishLogButton).toHaveBeenCalledTimes(2);
        expect(discord.finishLogButton.mock.calls[1][2]).toMatchObject({ doneSections: ["cla", "rpb"] });
    });
});

describe("services/logcheck/logChannel — scanLogChannels", () => {
    it("returns 0 when the bot client is not connected", async () => {
        discord.getClient.mockReturnValue(null);
        expect(await scanLogChannels("g1")).toBe(0);
    });

    it("registers new logs found in the configured channels", async () => {
        const messages = new Map([
            ["m1", { content: "https://classic.warcraftlogs.com/reports/RPT1", embeds: [], components: [], createdTimestamp: 222000 }],
        ]);
        const channel = makeChannel({ id: "logch", guildId: "g1", messages: [...messages] });
        discord.getClient.mockReturnValue(makeClient({ user: BOT, channels: [channel] }));
        logStore.getByReportId.mockReturnValue(null);

        const count = await scanLogChannels("g1");
        expect(count).toBe(1);
        expect(logStore.saveLog).toHaveBeenCalledWith(expect.objectContaining({ reportId: "RPT1", source: "scan", postedAt: 222000, channelVersionId: "forever" }));
    });

    it("visits only the channels of the server it scans (#921)", async () => {
        const mine = makeChannel({ id: "logch", guildId: "g1", messages: [] });
        const other = makeChannel({ id: "otherch", guildId: "g2", messages: [] });
        getConfig.mockReturnValue({ serverSettings: {
            g1: { logChannels: [{ channelId: "logch", versionId: "tbc" }] },
            g2: { logChannels: [{ channelId: "otherch", versionId: "classic" }] },
        } });
        const client = makeClient({ user: BOT, channels: [mine, other] });
        discord.getClient.mockReturnValue(client);

        await scanLogChannels("g1");
        expect(client.channels.fetch).toHaveBeenCalledTimes(1);
        expect(client.channels.fetch).toHaveBeenCalledWith("logch");
    });

    it("skips a log intake: a scan only registers, an intake log needs its post into the raid's channel", async () => {
        const intake = makeChannel({ id: "intakech", guildId: "g1", messages: [["m1", { content: "https://fresh.warcraftlogs.com/reports/IN1", embeds: [], components: [] }]] });
        getConfig.mockReturnValue({ serverSettings: {
            g1: { logChannels: [{ channelId: "intakech", versionId: "tbc", intake: true }, { channelId: "logch", versionId: "tbc" }] },
        } });
        const client = makeClient({ user: BOT, channels: [intake] });
        discord.getClient.mockReturnValue(client);

        expect(await scanLogChannels("g1")).toBe(0);
        expect(client.channels.fetch.mock.calls.map((c) => c[0])).toEqual(["logch"]);
        expect(logStore.saveLog).not.toHaveBeenCalled();
    });

    it("visits every server's channels and the old global list without a guild", async () => {
        getConfig.mockReturnValue({
            serverSettings: { g1: { logChannels: [{ channelId: "logch", versionId: "" }] }, g2: { logChannels: [{ channelId: "otherch", versionId: "" }] } },
            logChannelIds: ["legacych", "logch"],
        });
        const client = makeClient({ user: BOT, channels: [] });
        discord.getClient.mockReturnValue(client);

        await scanLogChannels();
        expect(client.channels.fetch.mock.calls.map((c) => c[0])).toEqual(["logch", "otherch", "legacych"]);
    });

    it("skips a channel that is gone or holds no messages", async () => {
        const voice = makeChannel({ id: "voice", type: ChannelType.GuildVoice, guildId: "g1" });
        getConfig.mockReturnValue({ serverSettings: { g1: { logChannels: [{ channelId: "gone", versionId: "" }, { channelId: "voice", versionId: "" }] } } });
        const client = makeClient({ user: BOT, channels: [voice] }); // "gone" is unknown
        const { fetch } = client.channels;
        discord.getClient.mockReturnValue(client);

        expect(await scanLogChannels("g1")).toBe(0);
        expect(fetch).toHaveBeenCalledTimes(2);
        expect(voice.messages.fetch).not.toHaveBeenCalled();
    });
});

describe("services/logcheck/logChannel backfillLogTitles", () => {
    it("is the one of logTitles.js, re-exported for the pages", () => {
        expect(backfillLogTitles).toBe(require("../../../src/services/logcheck/logTitles.js").backfillLogTitles);
    });
});
