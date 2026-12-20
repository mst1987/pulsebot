// The WCL guild fetch (#922): when an entry is due, that a new report becomes a
// log of the server and version (a known one creates nothing), the error paths
// (400, 429 with the site pause, network, no key, no site), lost-update safety
// and that a double click or the job joins a running fetch. No network: the WCL
// client is a stand-in.
let mockConfig;
// the logs as the store holds them (saveLog, setReportStart, setPostPending, listLogs)
const mockLogs = new Map();
jest.mock("../../../src/stores/settings/settingsStore", () => ({
    getConfig: jest.fn(() => mockConfig),
    // like the real store: serverSettings merge per server and key
    saveConfig: jest.fn((partial) => {
        const servers = { ...(mockConfig.serverSettings || {}) };
        for (const [gid, block] of Object.entries(partial.serverSettings || {})) servers[gid] = { ...(servers[gid] || {}), ...block };
        mockConfig = { ...mockConfig, serverSettings: servers };
        return mockConfig;
    }),
}));
jest.mock("../../../src/stores/loot/logStore", () => ({
    getByReportId: jest.fn(() => null),
    saveLog: jest.fn((log) => {
        const saved = { id: `log-${log.reportId}`, buttonMessageId: "", ...log };
        mockLogs.set(saved.id, saved);
        return saved;
    }),
    setReportStart: jest.fn((id, start) => { if (mockLogs.has(id)) mockLogs.get(id).reportStart = start; }),
    setPostPending: jest.fn((id, pending) => {
        const l = mockLogs.get(id);
        if (!l) return null;
        if (pending) l.postPending = true;
        else delete l.postPending;
        return l;
    }),
    listLogs: jest.fn(() => [...mockLogs.values()]),
}));
jest.mock("../../../src/services/logcheck/logVersion", () => ({
    wclApiSite: jest.fn((v) => (v === "tbc" ? "https://fresh.warcraftlogs.com" : v === "classic" ? "https://vanilla.warcraftlogs.com" : "")),
    wclClientFor: jest.fn(),
    reportLink: jest.fn(({ reportId }) => `https://fresh.warcraftlogs.com/reports/${reportId}`),
    linkVersion: jest.fn((link) => ({ hostVersionId: /fresh\./.test(link || "") ? "tbc" : /vanilla\./.test(link || "") ? "classic" : "" })),
}));
jest.mock("../../../src/services/logcheck/logAutoLink", () => ({ autoLinkLogs: jest.fn(async () => ({})) }));
jest.mock("../../../src/services/logcheck/wclGuildPost", () => ({ postGuildLogs: jest.fn(async (g, e, logs) => ({ posted: logs.length, skipped: 0, error: "" })) }));
const { postGuildLogs } = require("../../../src/services/logcheck/wclGuildPost");
jest.mock("../../../src/services/discord/discord", () => ({ isOnline: jest.fn(() => true), isGuildAvailable: jest.fn(() => true), listGuilds: jest.fn(() => [{ id: "g1" }]) }));
const discord = require("../../../src/services/discord/discord");

const settingsStore = require("../../../src/stores/settings/settingsStore");
const logStore = require("../../../src/stores/loot/logStore");
const logVersion = require("../../../src/services/logcheck/logVersion");
const { autoLinkLogs } = require("../../../src/services/logcheck/logAutoLink");
const sync = require("../../../src/services/logcheck/wclGuildSync");

const MIN = 60 * 1000;
const KEY = "tbc|pulse|thunderstrike|EU";
const entry = (over = {}) => ({ versionId: "tbc", guildName: "Pulse", realm: "Thunderstrike", region: "EU", interval: 60, lastRunAt: 0, lastResult: null, ...over });
const stored = (gid = "g1") => mockConfig.serverSettings[gid].wclGuilds;
const httpError = (status) => Object.assign(new Error(`HTTP ${status}`), { status });

let client;
beforeEach(() => {
    jest.clearAllMocks();
    mockLogs.clear();
    sync._resetForTests();
    mockConfig = { serverSettings: { g1: { logChannels: [{ channelId: "c1", versionId: "tbc" }], wclGuilds: [entry()] } } };
    client = { getGuildReports: jest.fn(async () => []) };
    logVersion.wclClientFor.mockImplementation(() => client);
    logStore.getByReportId.mockReturnValue(null);
});
afterAll(() => sync._resetForTests());

describe("services/logcheck/wclGuildSync (#922)", () => {
    describe("isDue", () => {
        it.each([15, 30, 60, 180, 360, 1440])("an entry every %i minutes is due once that time has passed", (interval) => {
            const last = 1_000_000;
            expect(sync.isDue({ interval, lastRunAt: last }, last + interval * MIN - 1)).toBe(false);
            expect(sync.isDue({ interval, lastRunAt: last }, last + interval * MIN)).toBe(true);
        });

        it("a never fetched entry is due at once", () => {
            expect(sync.isDue({ interval: 1440, lastRunAt: 0 }, Date.now())).toBe(true);
        });

        it("Aus (0) is never due, however long ago", () => {
            expect(sync.isDue({ interval: 0, lastRunAt: 0 }, Date.now())).toBe(false);
            expect(sync.isDue(null)).toBe(false);
        });
    });

    describe("errorMessage", () => {
        it("names each failure without a key", () => {
            expect(sync.errorMessage(httpError(400))).toMatch(/nicht gefunden/);
            expect(sync.errorMessage({ response: { status: 403 } })).toMatch(/API-Schlüssel/);
            expect(sync.errorMessage(httpError(429))).toMatch(/429/);
            expect(sync.errorMessage(httpError(502))).toMatch(/HTTP 502/);
            expect(sync.errorMessage({ code: "no_key" })).toMatch(/Kein Warcraft-Logs-API-Schlüssel/);
            expect(sync.errorMessage({ code: "no_site" })).toMatch(/keine Warcraft-Logs-Seite/);
            expect(sync.errorMessage(new Error("ECONNRESET"))).toBe("Warcraft Logs nicht erreichbar.");
        });

        it("no longer calls a bare Forever 404 a closed API (open since 2026-12-09)", () => {
            const closed = { response: { status: 404, data: { message: "" } } };
            expect(sync.errorMessage(closed, "forever")).toBe("Warcraft Logs antwortete mit HTTP 404.");
        });

        it("says where to opt the key in when the Forever API refuses it", () => {
            const optIn = { response: { status: 401, data: { error: "To use the WoW Forever API, the API key must be opted into the new API rate limits." } } };
            expect(sync.errorMessage(optIn, "forever")).toMatch(/forever\.warcraftlogs\.com\/profile freischalten/);
            expect(sync.errorMessage({ response: { status: 401, data: { error: "Invalid key" } } }, "forever")).toBe("Warcraft Logs lehnt den API-Schlüssel ab.");
        });
    });

    describe("fetchEntry", () => {
        it("a new report becomes a log of the server and version, linked like a log-channel post", async () => {
            client.getGuildReports.mockResolvedValue([{ id: "AbC123", title: "Karazhan", start: 1700000000000 }]);
            const result = await sync.fetchEntry("g1", KEY);

            expect(result).toMatchObject({ found: 1, error: "" });
            expect(logVersion.wclClientFor).toHaveBeenCalledWith("tbc");
            expect(client.getGuildReports).toHaveBeenCalledWith("Pulse", "Thunderstrike", "EU", { start: expect.any(Number) });
            expect(logStore.saveLog).toHaveBeenCalledWith({
                guildId: "g1", reportId: "AbC123", link: "https://fresh.warcraftlogs.com/reports/AbC123",
                title: "Karazhan", source: "guild", postedAt: 1700000000000, channelVersionId: "tbc", wclEntryKey: "tbc|pulse|thunderstrike|EU",
            });
            expect(logStore.setReportStart).toHaveBeenCalledWith("log-AbC123", 1700000000000);
            expect(autoLinkLogs).toHaveBeenCalledWith("g1");
            expect(stored()[0]).toMatchObject({ lastRunAt: result.at, lastSuccessAt: result.at, lastResult: { found: 1, error: "", at: result.at } });
            // the server's other settings stay
            expect(mockConfig.serverSettings.g1.logChannels).toEqual([{ channelId: "c1", versionId: "tbc" }]);
        });

        it("a report the bot already knows creates nothing, and nothing is linked", async () => {
            client.getGuildReports.mockResolvedValue([{ id: "Known1", start: 5 }, { id: "../bad" }, null]);
            logStore.getByReportId.mockImplementation((id) => (id === "Known1" ? { id: "l1" } : null));
            const result = await sync.fetchEntry("g1", KEY);
            expect(result).toMatchObject({ found: 0, error: "" });
            expect(logStore.saveLog).not.toHaveBeenCalled();
            expect(autoLinkLogs).not.toHaveBeenCalled();
        });

        it("the first fetch looks 14 days back, later ones 48 h before the last successful fetch", async () => {
            const before = Date.now();
            await sync.fetchEntry("g1", KEY);
            const { start } = client.getGuildReports.mock.calls[0][3];
            expect(start).toBeGreaterThanOrEqual(before - sync.FIRST_LOOKBACK_MS);
            expect(start).toBeLessThanOrEqual(Date.now() - sync.FIRST_LOOKBACK_MS);

            const success = Date.now() - 3600 * 1000;
            mockConfig.serverSettings.g1.wclGuilds = [entry({ lastRunAt: success, lastSuccessAt: success })];
            await sync.fetchEntry("g1", KEY);
            expect(client.getGuildReports.mock.calls[1][3]).toEqual({ start: success - sync.LOOKBACK_MS });
        });

        it("the window never reaches further back than 14 days", () => {
            const now = 100 * 24 * 3600 * 1000;
            expect(sync.windowStart({ lastSuccessAt: now - 30 * 24 * 3600 * 1000 }, now)).toBe(now - sync.FIRST_LOOKBACK_MS);
            expect(sync.windowStart({ lastSuccessAt: 0 }, now)).toBe(now - sync.FIRST_LOOKBACK_MS);
            expect(sync.windowStart(null, now)).toBe(now - sync.FIRST_LOOKBACK_MS);
        });

        it("a raid that started hours before the last fetch but was uploaded later is still saved", async () => {
            // WCL filters by the report START: raid from 20:00, last fetch 23:40, upload 23:30 seen only now
            const lastFetch = Date.now() - 5 * MIN;
            const raidStart = lastFetch - 3 * 3600 * 1000 - 40 * MIN;
            mockConfig.serverSettings.g1.wclGuilds = [entry({ lastRunAt: lastFetch, lastSuccessAt: lastFetch })];
            client.getGuildReports.mockImplementation(async (g, r, reg, { start }) => (raidStart >= start ? [{ id: "Late1", start: raidStart }] : []));
            const result = await sync.fetchEntry("g1", KEY);
            expect(result).toMatchObject({ found: 1, error: "" });
            expect(logStore.saveLog).toHaveBeenCalledWith(expect.objectContaining({ reportId: "Late1", postedAt: raidStart }));
        });

        it("a failed fetch moves lastRunAt but not the window: the next one starts from the old success", async () => {
            const success = Date.now() - 2 * 3600 * 1000;
            mockConfig.serverSettings.g1.wclGuilds = [entry({ lastRunAt: success, lastSuccessAt: success })];
            client.getGuildReports.mockRejectedValueOnce(new Error("ETIMEDOUT"));
            const failed = await sync.fetchEntry("g1", KEY);
            expect(stored()[0]).toMatchObject({ lastRunAt: failed.at, lastSuccessAt: success });

            await sync.fetchEntry("g1", KEY);
            expect(client.getGuildReports.mock.calls[1][3]).toEqual({ start: success - sync.LOOKBACK_MS });
            expect(stored()[0].lastSuccessAt).toBeGreaterThan(success);
        });

        it("a report saveLog did not create is not counted", async () => {
            client.getGuildReports.mockResolvedValue([{ id: "Gone1", start: 5 }]);
            logStore.saveLog.mockReturnValueOnce(null);
            await expect(sync.fetchEntry("g1", KEY)).resolves.toMatchObject({ found: 0, error: "" });
            expect(logStore.setReportStart).not.toHaveBeenCalled();
            expect(autoLinkLogs).not.toHaveBeenCalled();
        });

        it("a report without a start keeps the fetch time and sets no start", async () => {
            client.getGuildReports.mockResolvedValue([{ id: "NoStart" }]);
            const result = await sync.fetchEntry("g1", KEY);
            expect(logStore.saveLog).toHaveBeenCalledWith(expect.objectContaining({ title: "", postedAt: result.at }));
            expect(logStore.setReportStart).not.toHaveBeenCalled();
        });

        it("a failing auto link is only logged", async () => {
            client.getGuildReports.mockResolvedValue([{ id: "AbC123", start: 5 }]);
            autoLinkLogs.mockRejectedValueOnce(new Error("boom"));
            await expect(sync.fetchEntry("g1", KEY)).resolves.toMatchObject({ found: 1, error: "" });
        });

        describe("posting the new logs (wclGuildPost)", () => {
            const HOUR = 60 * MIN;
            const seen = () => { mockConfig.serverSettings.g1.wclGuilds = [entry({ lastSuccessAt: Date.now() - HOUR, fallbackChannelId: "555555555555" })]; };

            it("posts a new, recent log after the auto link and notes how many", async () => {
                seen();
                client.getGuildReports.mockResolvedValue([{ id: "New1", title: "Karazhan", start: Date.now() - 3 * HOUR }]);
                const result = await sync.fetchEntry("g1", KEY);
                expect(postGuildLogs).toHaveBeenCalledWith("g1", expect.objectContaining({ fallbackChannelId: "555555555555" }), [expect.objectContaining({ id: "log-New1" })], { now: expect.any(Number) });
                expect(autoLinkLogs.mock.invocationCallOrder[0]).toBeLessThan(postGuildLogs.mock.invocationCallOrder[0]);
                expect(result).toMatchObject({ found: 1, posted: 1, postError: "" });
                expect(stored()[0].lastResult).toMatchObject({ found: 1, posted: 1, postError: "" });
            });

            it("posts nothing on the first fetch of an entry (up to 14 days of old raids)", async () => {
                client.getGuildReports.mockResolvedValue([{ id: "New1", start: Date.now() - HOUR }]);
                const result = await sync.fetchEntry("g1", KEY);
                expect(result).toMatchObject({ found: 1, posted: 0 });
                expect(postGuildLogs).not.toHaveBeenCalled();
            });

            it("posts no report older than 48 h, nor one without a start", async () => {
                seen();
                client.getGuildReports.mockResolvedValue([
                    { id: "Old1", start: Date.now() - sync.LOOKBACK_MS - MIN },
                    { id: "NoStart" },
                    { id: "New1", start: Date.now() - HOUR },
                ]);
                await sync.fetchEntry("g1", KEY);
                expect(postGuildLogs).toHaveBeenCalledTimes(1);
                expect(postGuildLogs.mock.calls[0][2].map((l) => l.id)).toEqual(["log-New1"]);
            });

            it("a known report is not posted again on the next fetch", async () => {
                seen();
                logStore.getByReportId.mockReturnValue({ id: "log-Known" });
                client.getGuildReports.mockResolvedValue([{ id: "Known", start: Date.now() - HOUR }]);
                await sync.fetchEntry("g1", KEY);
                expect(postGuildLogs).not.toHaveBeenCalled();
            });

            it("a click during a running fetch joins it: the log is posted once", async () => {
                seen();
                let answer;
                client.getGuildReports.mockImplementation(() => new Promise((r) => { answer = r; }));
                const a = sync.fetchEntry("g1", KEY);
                const b = sync.fetchEntry("g1", KEY);
                for (let i = 0; i < 50 && !answer; i++) await Promise.resolve();
                answer([{ id: "New1", start: Date.now() - HOUR }]);
                await Promise.all([a, b]);
                expect(postGuildLogs).toHaveBeenCalledTimes(1);
            });

            it("a posting error never fails the fetch: it is a note in the result", async () => {
                seen();
                client.getGuildReports.mockResolvedValue([{ id: "New1", start: Date.now() - HOUR }]);
                postGuildLogs.mockResolvedValueOnce({ posted: 0, skipped: 0, error: "1 Log(s) nicht gepostet: Missing Access" });
                await expect(sync.fetchEntry("g1", KEY)).resolves.toMatchObject({ found: 1, error: "", posted: 0, postError: expect.stringMatching(/Missing Access/) });
                expect(stored()[0].lastSuccessAt).toBeGreaterThan(0);

                client.getGuildReports.mockResolvedValue([{ id: "New2", start: Date.now() - HOUR }]);
                postGuildLogs.mockRejectedValueOnce(new Error("boom"));
                await expect(sync.fetchEntry("g1", KEY)).resolves.toMatchObject({ found: 1, error: "", posted: 0, postError: "Logs nicht gepostet." });
            });

            it("marks a log it owes the channel, never one of the first fetch or older than 48 h", async () => {
                client.getGuildReports.mockResolvedValue([{ id: "First1", start: Date.now() - HOUR }]);
                await sync.fetchEntry("g1", KEY);
                expect(mockLogs.get("log-First1").postPending).toBeUndefined();

                seen();
                client.getGuildReports.mockResolvedValue([
                    { id: "Old1", start: Date.now() - sync.LOOKBACK_MS - MIN },
                    { id: "New1", start: Date.now() - HOUR },
                ]);
                postGuildLogs.mockResolvedValueOnce({ posted: 0, skipped: 1, error: "Discord nicht verbunden, Logs werden beim nächsten Abruf gepostet." });
                await sync.fetchEntry("g1", KEY);
                expect(mockLogs.get("log-Old1").postPending).toBeUndefined();
                expect(mockLogs.get("log-New1").postPending).toBe(true);
            });

            it("Discord down: the next fetch catches the log up, even without new reports", async () => {
                seen();
                client.getGuildReports.mockResolvedValue([{ id: "New1", title: "Karazhan", start: Date.now() - HOUR }]);
                postGuildLogs.mockResolvedValueOnce({ posted: 0, skipped: 1, error: "Discord nicht verbunden, Logs werden beim nächsten Abruf gepostet." });
                const down = await sync.fetchEntry("g1", KEY);
                expect(down).toMatchObject({ found: 1, posted: 0, postError: expect.stringMatching(/Discord nicht verbunden/) });
                expect(stored()[0].lastResult.postError).toMatch(/nächsten Abruf/);

                // the bot is back: the next fetch finds nothing new but posts the marked log
                client.getGuildReports.mockResolvedValue([{ id: "New1", start: Date.now() - HOUR }]);
                logStore.getByReportId.mockImplementation((id) => mockLogs.get(`log-${id}`) || null);
                postGuildLogs.mockImplementationOnce(async (g, e, logs) => {
                    for (const l of logs) logStore.setPostPending(l.id, false);
                    return { posted: logs.length, skipped: 0, error: "" };
                });
                const back = await sync.fetchEntry("g1", KEY);
                expect(back).toMatchObject({ found: 0, posted: 1, postError: "" });
                expect(postGuildLogs).toHaveBeenLastCalledWith("g1", expect.objectContaining({ versionId: "tbc" }), [expect.objectContaining({ id: "log-New1" })], { now: expect.any(Number) });

                // posted once: a third fetch has nothing left to post
                await sync.fetchEntry("g1", KEY);
                expect(postGuildLogs).toHaveBeenCalledTimes(2);
            });

            it("a new log and a marked one go out together, each once", async () => {
                seen();
                mockLogs.set("log-Prev", { id: "log-Prev", source: "guild", guildId: "g1", postGuildId: "g1", channelVersionId: "tbc", reportStart: Date.now() - 2 * HOUR, buttonMessageId: "", postPending: true });
                client.getGuildReports.mockResolvedValue([{ id: "New1", start: Date.now() - HOUR }]);
                await sync.fetchEntry("g1", KEY);
                expect(postGuildLogs.mock.calls[0][2].map((l) => l.id).sort()).toEqual(["log-New1", "log-Prev"]);
            });

            it("never posts logs fetched before (no mark), of another server or version", async () => {
                seen();
                const recent = Date.now() - HOUR;
                const base = { source: "guild", reportStart: recent, buttonMessageId: "" };
                mockLogs.set("pre", { ...base, id: "pre", guildId: "g1", postGuildId: "g1", channelVersionId: "tbc" });
                mockLogs.set("other", { ...base, id: "other", guildId: "g2", postGuildId: "g2", channelVersionId: "tbc", postPending: true });
                mockLogs.set("classic", { ...base, id: "classic", guildId: "g1", postGuildId: "g1", channelVersionId: "classic", postPending: true });
                mockLogs.set("hand", { ...base, id: "hand", source: "listener", guildId: "g1", postGuildId: "g1", channelVersionId: "tbc", postPending: true });
                await sync.fetchEntry("g1", KEY);
                expect(postGuildLogs).not.toHaveBeenCalled();
                expect(mockLogs.get("other").postPending).toBe(true);
            });

            it("drops a mark that is older than 48 h or whose log got its message", async () => {
                seen();
                const base = { source: "guild", guildId: "g1", postGuildId: "g1", channelVersionId: "tbc", buttonMessageId: "", postPending: true };
                mockLogs.set("stale", { ...base, id: "stale", reportStart: Date.now() - sync.LOOKBACK_MS - MIN });
                mockLogs.set("done", { ...base, id: "done", reportStart: Date.now() - HOUR, buttonMessageId: "m-hand" });
                await sync.fetchEntry("g1", KEY);
                expect(postGuildLogs).not.toHaveBeenCalled();
                expect(mockLogs.get("stale").postPending).toBeUndefined();
                expect(mockLogs.get("done").postPending).toBeUndefined();
            });

            it("a log whose raid moved it to another server is still caught up by its origin server", async () => {
                seen();
                mockLogs.set("moved", { id: "moved", source: "guild", guildId: "g9", postGuildId: "g1", channelVersionId: "tbc", reportStart: Date.now() - HOUR, buttonMessageId: "", postPending: true });
                await sync.fetchEntry("g1", KEY);
                expect(postGuildLogs.mock.calls[0][2].map((l) => l.id)).toEqual(["moved"]);
            });

            it("catches up a log a log intake of this server could not post (its version, else the link host's)", async () => {
                seen();
                mockConfig.serverSettings.g1.logChannels.push({ channelId: "in1", versionId: "tbc", intake: true }, { channelId: "in2", versionId: "", intake: true });
                mockConfig.serverSettings.g2 = { logChannels: [{ channelId: "inX", versionId: "tbc", intake: true }] };
                const base = { source: "listener", guildId: "g1", postGuildId: "g1", reportStart: Date.now() - HOUR, buttonMessageId: "", postPending: true };
                mockLogs.set("intake", { ...base, id: "intake", channelId: "in1", channelVersionId: "tbc" });
                mockLogs.set("byHost", { ...base, id: "byHost", channelId: "in2", channelVersionId: "", link: "https://fresh.warcraftlogs.com/reports/H" });
                mockLogs.set("vanilla", { ...base, id: "vanilla", channelId: "in2", channelVersionId: "", link: "https://vanilla.warcraftlogs.com/reports/V" });
                // a normal log channel's log, and one of another server's intake: never
                mockLogs.set("normal", { ...base, id: "normal", channelId: "c1", channelVersionId: "tbc" });
                mockLogs.set("foreign", { ...base, id: "foreign", channelId: "inX", channelVersionId: "tbc" });
                mockLogs.set("staleIntake", { ...base, id: "staleIntake", channelId: "in1", channelVersionId: "tbc", reportStart: Date.now() - sync.LOOKBACK_MS - MIN });
                await sync.fetchEntry("g1", KEY);
                expect(postGuildLogs.mock.calls[0][2].map((l) => l.id).sort()).toEqual(["byHost", "intake"]);
                expect(mockLogs.get("staleIntake").postPending).toBeUndefined();
                expect(mockLogs.get("normal").postPending).toBe(true);
            });
        });

        it("null for a server or key without such an entry, nothing asked", async () => {
            await expect(sync.fetchEntry("g1", "tbc|other|x|EU")).resolves.toBeNull();
            await expect(sync.fetchEntry("g2", KEY)).resolves.toBeNull();
            expect(client.getGuildReports).not.toHaveBeenCalled();
        });

        it("400 (unknown guild) lands in lastResult and creates nothing", async () => {
            client.getGuildReports.mockRejectedValue(httpError(400));
            const result = await sync.fetchEntry("g1", KEY);
            expect(result).toMatchObject({ found: 0, error: expect.stringMatching(/nicht gefunden/) });
            expect(stored()[0].lastResult.error).toMatch(/nicht gefunden/);
            expect(logStore.saveLog).not.toHaveBeenCalled();
        });

        it("a network error lands in lastResult", async () => {
            client.getGuildReports.mockRejectedValue(new Error("ETIMEDOUT"));
            await expect(sync.fetchEntry("g1", KEY)).resolves.toMatchObject({ error: "Warcraft Logs nicht erreichbar." });
        });

        it("no key and no site are noted without asking WCL", async () => {
            logVersion.wclClientFor.mockImplementationOnce(() => { throw new Error("WARCRAFTLOGS_API_KEY missing"); });
            await expect(sync.fetchEntry("g1", KEY)).resolves.toMatchObject({ error: expect.stringMatching(/API-Schlüssel/) });

            logVersion.wclClientFor.mockImplementationOnce(() => null);
            await expect(sync.fetchEntry("g1", KEY)).resolves.toMatchObject({ error: expect.stringMatching(/keine Warcraft-Logs-Seite/) });

            mockConfig.serverSettings.g1.wclGuilds = [entry({ versionId: "forever" })];
            await expect(sync.fetchEntry("g1", "forever|pulse|thunderstrike|EU")).resolves.toMatchObject({ error: expect.stringMatching(/keine Warcraft-Logs-Seite/) });
            expect(client.getGuildReports).not.toHaveBeenCalled();
        });

        it("429 pauses only that site: the next fetch there waits, another site is asked", async () => {
            mockConfig.serverSettings.g1.wclGuilds = [entry(), entry({ versionId: "classic" })];
            client.getGuildReports.mockRejectedValueOnce(httpError(429));
            await expect(sync.fetchEntry("g1", KEY)).resolves.toMatchObject({ error: expect.stringMatching(/429/) });
            expect(client.getGuildReports).toHaveBeenCalledTimes(1);

            await expect(sync.fetchEntry("g1", KEY)).resolves.toMatchObject({ error: expect.stringMatching(/429/) });
            expect(client.getGuildReports).toHaveBeenCalledTimes(1); // paused, not asked

            await expect(sync.fetchEntry("g1", "classic|pulse|thunderstrike|EU")).resolves.toMatchObject({ error: "" });
            expect(client.getGuildReports).toHaveBeenCalledTimes(2);
        });

        it("an edit of the list while WCL answered is kept (lost update), a removed entry gets no note", async () => {
            let answer;
            client.getGuildReports.mockImplementation(() => new Promise((r) => { answer = r; }));
            const p = sync.fetchEntry("g1", KEY);
            await Promise.resolve();
            // the orga adds a guild and changes the interval meanwhile
            mockConfig = { ...mockConfig, serverSettings: { g1: { ...mockConfig.serverSettings.g1, wclGuilds: [entry({ interval: 15 }), entry({ guildName: "Neu" })] } } };
            answer([]);
            const result = await p;
            expect(stored()).toHaveLength(2);
            expect(stored()[0]).toMatchObject({ interval: 15, lastRunAt: result.at });
            expect(stored()[1]).toMatchObject({ guildName: "Neu", lastRunAt: 0, lastResult: null });

            client.getGuildReports.mockImplementation(() => new Promise((r) => { answer = r; }));
            const q = sync.fetchEntry("g1", KEY);
            await Promise.resolve();
            mockConfig.serverSettings.g1.wclGuilds = [];
            const saves = settingsStore.saveConfig.mock.calls.length;
            answer([]);
            await q;
            expect(settingsStore.saveConfig.mock.calls.length).toBe(saves);
            expect(stored()).toEqual([]);
        });

        it("a double click joins the running fetch: WCL is asked once", async () => {
            let answer;
            client.getGuildReports.mockImplementation(() => new Promise((r) => { answer = r; }));
            const a = sync.fetchEntry("g1", KEY);
            const b = sync.fetchEntry("g1", KEY);
            expect(b).toBe(a);
            expect(sync.isFetching("g1", KEY)).toBe(true);
            await Promise.resolve();
            answer([]);
            await a;
            expect(client.getGuildReports).toHaveBeenCalledTimes(1);
            expect(sync.isFetching("g1", KEY)).toBe(false);
        });
    });

    describe("resortPendingLogs (the 10-minute re-sort)", () => {
        const HOUR = 60 * MIN;
        const intake = (id, over = {}) => ({ id, source: "listener", guildId: "g1", postGuildId: "g1", channelId: "in1", channelVersionId: "forever", postedAt: Date.now() - HOUR, buttonMessageId: "", postPending: true, ...over });
        beforeEach(() => {
            mockLogs.clear();
            mockConfig.serverSettings.g1.logChannels.push({ channelId: "in1", versionId: "forever", intake: true });
        });

        it("posts the pending logs per version, with the Ausweichkanal of the version's guild entry", async () => {
            mockConfig.serverSettings.g1.wclGuilds = [entry({ versionId: "forever" }), entry({ versionId: "forever", guildName: "B", fallbackChannelId: "123456789012345678" })];
            mockLogs.set("a", intake("a"));
            mockLogs.set("g", { id: "g", source: "guild", guildId: "g1", channelVersionId: "tbc", reportStart: Date.now() - HOUR, buttonMessageId: "", postPending: true });
            mockLogs.set("done", intake("done", { postPending: false }));
            await expect(sync.resortPendingLogs("g1")).resolves.toEqual({ posted: 2, skipped: 0 });
            const calls = Object.fromEntries(postGuildLogs.mock.calls.map((c) => [c[1].versionId, c]));
            expect(calls.forever[1]).toEqual({ versionId: "forever", fallbackChannelId: "123456789012345678" });
            expect(calls.forever[2].map((l) => l.id)).toEqual(["a"]);
            expect(calls.tbc[1]).toEqual({ versionId: "tbc", fallbackChannelId: "" });
        });

        it("a guild log takes the Ausweichkanal of the entry that fetched it, others the first of the version", async () => {
            mockConfig.serverSettings.g1.wclGuilds = [
                entry({ versionId: "forever", guildName: "A", fallbackChannelId: "111111111111111111" }),
                entry({ versionId: "forever", guildName: "B", fallbackChannelId: "222222222222222222" }),
                entry({ versionId: "forever", guildName: "C", fallbackChannelId: "" }),
            ];
            const guildLog = (id, key) => ({ id, source: "guild", guildId: "g1", channelVersionId: "forever", reportStart: Date.now() - HOUR, buttonMessageId: "", postPending: true, wclEntryKey: key });
            mockLogs.set("fromB", guildLog("fromB", "forever|b|thunderstrike|EU"));
            mockLogs.set("fromC", guildLog("fromC", "forever|c|thunderstrike|EU"));
            mockLogs.set("a", intake("a"));
            await sync.resortPendingLogs("g1");
            const byFallback = Object.fromEntries(postGuildLogs.mock.calls.map((c) => [c[1].fallbackChannelId, c[2].map((l) => l.id).sort()]));
            // B names its own channel; C names none and the intake log no entry: the first one that does
            expect(byFallback).toEqual({ "222222222222222222": ["fromB"], "111111111111111111": ["a", "fromC"] });
        });

        it("needs no guild entry; an intake log without a WCL start counts from its post, past 48 h it loses the mark", async () => {
            mockConfig.serverSettings.g1.wclGuilds = [];
            mockLogs.set("fresh", intake("fresh"));
            mockLogs.set("stale", intake("stale", { postedAt: Date.now() - sync.LOOKBACK_MS - MIN }));
            mockLogs.set("posted", intake("posted", { buttonMessageId: "m1" }));
            await sync.resortPendingLogs("g1");
            expect(postGuildLogs).toHaveBeenCalledTimes(1);
            expect(postGuildLogs.mock.calls[0][2].map((l) => l.id)).toEqual(["fresh"]);
            expect(mockLogs.get("stale").postPending).toBeUndefined();
            expect(mockLogs.get("posted").postPending).toBeUndefined();
        });

        it("does nothing while Discord is offline or the server unavailable, or with nothing pending", async () => {
            mockLogs.set("a", intake("a"));
            discord.isOnline.mockReturnValueOnce(false);
            await expect(sync.resortPendingLogs("g1")).resolves.toEqual({ posted: 0, skipped: 0 });
            discord.isGuildAvailable.mockReturnValueOnce(false);
            await sync.resortPendingLogs("g1");
            await sync.resortPendingLogs("");
            expect(postGuildLogs).not.toHaveBeenCalled();
            mockLogs.clear();
            await sync.resortPendingLogs("g1");
            expect(postGuildLogs).not.toHaveBeenCalled();
        });

        it("never throws: a failed post or a post error is only logged", async () => {
            mockLogs.set("a", intake("a"));
            postGuildLogs.mockRejectedValueOnce(new Error("boom"));
            await expect(sync.resortPendingLogs("g1")).resolves.toEqual({ posted: 0, skipped: 0 });
            postGuildLogs.mockResolvedValueOnce({ posted: 0, skipped: 1, error: "Kanal fehlt" });
            await expect(sync.resortPendingLogs("g1")).resolves.toEqual({ posted: 0, skipped: 1 });
        });

        it("resortAllGuilds re-sorts every server the bot is in and sums the posts", async () => {
            mockLogs.set("a", intake("a"));
            discord.listGuilds.mockReturnValueOnce([{ id: "g1" }, { id: "g2" }]);
            await expect(sync.resortAllGuilds()).resolves.toBe(1);
            expect(postGuildLogs).toHaveBeenCalledTimes(1);
            expect(postGuildLogs.mock.calls[0][0]).toBe("g1");
        });

        it("resortAllGuilds never throws: a failing server list is only logged", async () => {
            discord.listGuilds.mockImplementationOnce(() => { throw new Error("offline"); });
            await expect(sync.resortAllGuilds()).resolves.toBe(0);
            expect(postGuildLogs).not.toHaveBeenCalled();
        });
    });

    describe("runDue", () => {
        it("fetches the due entries of every server one after another, skips Aus and the not yet due", async () => {
            const now = Date.now();
            mockConfig.serverSettings = {
                g1: { wclGuilds: [entry(), entry({ guildName: "Aus", interval: 0 }), entry({ guildName: "Frisch", lastRunAt: now - 5 * MIN })] },
                g2: { wclGuilds: [entry({ versionId: "classic", interval: 15, lastRunAt: now - 20 * MIN })] },
            };
            let active = 0;
            let maxActive = 0;
            client.getGuildReports.mockImplementation(async () => {
                active++; maxActive = Math.max(maxActive, active);
                await new Promise((r) => setImmediate(r));
                active--;
                return [];
            });
            await expect(sync.runDue(now)).resolves.toBe(2);
            expect(client.getGuildReports.mock.calls.map((c) => c[0])).toEqual(["Pulse", "Pulse"]);
            expect(maxActive).toBe(1);
            expect(mockConfig.serverSettings.g2.wclGuilds[0].lastRunAt).toBeGreaterThan(now - 20 * MIN);
            expect(mockConfig.serverSettings.g1.wclGuilds[1].lastRunAt).toBe(0);
        });

        it("a pass still running is joined, not doubled", async () => {
            let answer;
            client.getGuildReports.mockImplementation(() => new Promise((r) => { answer = r; }));
            const a = sync.runDue();
            const b = sync.runDue();
            expect(b).toBe(a);
            await new Promise((r) => setImmediate(r));
            answer([]);
            await a;
            expect(client.getGuildReports).toHaveBeenCalledTimes(1);
        });

        it("a broken config ends the pass with 0, the next one runs again", async () => {
            settingsStore.getConfig.mockImplementationOnce(() => { throw new Error("disk"); });
            await expect(sync.runDue()).resolves.toBe(0);
            await expect(sync.runDue()).resolves.toBe(1);
        });
    });

    describe("start/stop", () => {
        it("a test instance starts no tick, a manual fetch still works", async () => {
            jest.useFakeTimers();
            try {
                sync.startWclGuildSync({ live: false });
                jest.advanceTimersByTime(5 * MIN);
                expect(settingsStore.getConfig).not.toHaveBeenCalled();
            } finally {
                sync._resetForTests();
                jest.useRealTimers();
            }
            await expect(sync.fetchEntry("g1", KEY)).resolves.toMatchObject({ error: "" });
        });

        it("without an option it asks runMode: Jest is not live", () => {
            jest.useFakeTimers();
            try {
                sync.startWclGuildSync();
                jest.advanceTimersByTime(5 * MIN);
                expect(settingsStore.getConfig).not.toHaveBeenCalled();
            } finally {
                sync._resetForTests();
                jest.useRealTimers();
            }
        });

        it("ticks every minute once started (idempotent), stops cleanly", () => {
            jest.useFakeTimers();
            mockConfig.serverSettings.g1.wclGuilds = [];
            try {
                sync.startWclGuildSync({ live: true });
                sync.startWclGuildSync({ live: true });
                jest.advanceTimersByTime(MIN);
                expect(settingsStore.getConfig).toHaveBeenCalledTimes(1);
                sync.stopWclGuildSync();
                jest.advanceTimersByTime(5 * MIN);
                expect(settingsStore.getConfig).toHaveBeenCalledTimes(1);
            } finally {
                sync._resetForTests();
                jest.useRealTimers();
            }
        });
    });
});
