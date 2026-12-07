// Command statistics (src/services/discord/commandUsage.js): recording without
// throwing, the buffered write, the summary per command and the report.
const mockResolveUserNames = jest.fn(async () => ({}));
const mockListGuilds = jest.fn(() => []);
jest.mock("../../../src/services/discord/discord", () => ({
    resolveUserNames: (...a) => mockResolveUserNames(...a),
    listGuilds: (...a) => mockListGuilds(...a),
}));

const usage = require("../../../src/services/discord/commandUsage");
const store = require("../../../src/stores/discord/commandUsageStore");
const { tempStoreFile } = require("../../helpers/tempStore");

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 7, 12);
const G1 = "900000000000000001";
const G2 = "900000000000000002";
const U1 = "100000000000000001";
const U2 = "100000000000000002";

function slash(commandName, { group = null, sub = null, guildId = G1, userId = U1 } = {}) {
    return {
        commandName,
        guildId,
        user: { id: userId },
        isChatInputCommand: () => true,
        options: { getSubcommandGroup: () => group, getSubcommand: () => sub },
    };
}

beforeEach(() => {
    store.useFile(tempStoreFile("command-usage.json"));
    usage.resetForTests();
    mockResolveUserNames.mockReset().mockResolvedValue({});
    mockListGuilds.mockReset().mockReturnValue([]);
});
afterEach(() => jest.useRealTimers());
afterAll(() => store.useFile(null));

describe("record", () => {
    it("buffers and writes on flush, with subcommand, kind and result", () => {
        usage.record(slash("gearcheck"), "ok", { now: NOW });
        usage.record(slash("event", { group: "series", sub: "create" }), "denied", { now: NOW });
        usage.record({
            commandName: "Event verwalten", guildId: null, user: { id: U2 },
            isChatInputCommand: () => false,
            options: { getSubcommand: () => { throw new Error("no subcommand"); } },
        }, "error", { now: NOW });
        expect(store.listUses()).toEqual([]);
        expect(usage.flush()).toBe(3);
        expect(store.listUses()).toEqual([
            { at: NOW, guildId: G1, userId: U1, command: "gearcheck", subcommand: "", kind: "slash", result: "ok" },
            { at: NOW, guildId: G1, userId: U1, command: "event", subcommand: "series create", kind: "slash", result: "denied" },
            { at: NOW, guildId: "", userId: U2, command: "Event verwalten", subcommand: "", kind: "context", result: "error" },
        ]);
        expect(usage.flush()).toBe(0);
    });

    it("writes by itself after FLUSH_MS", () => {
        jest.useFakeTimers();
        usage.record(slash("gearcheck"));
        expect(store.listUses()).toHaveLength(0);
        jest.advanceTimersByTime(usage.FLUSH_MS);
        expect(store.listUses()).toHaveLength(1);
    });

    it("never throws, and ignores interactions without a command or user", () => {
        expect(() => usage.record(null)).not.toThrow();
        expect(() => usage.record({ commandName: "x" })).not.toThrow();
        const hostile = { commandName: "x", user: { id: U1 } };
        Object.defineProperty(hostile, "guildId", { get() { throw new Error("boom"); } });
        expect(() => usage.record(hostile)).not.toThrow();
        expect(usage.flush()).toBe(0);
    });

    it("keeps the buffer when the write fails", () => {
        const spy = jest.spyOn(store, "appendMany").mockImplementationOnce(() => { throw new Error("disk full"); });
        usage.record(slash("gearcheck"), "ok", { now: NOW });
        expect(usage.flush()).toBe(0);
        spy.mockRestore();
        expect(usage.flush()).toBe(1);
    });

    it("keeps at most MAX_BUFFER uses, the oldest drop out", () => {
        for (let i = 0; i < usage.MAX_BUFFER + 3; i += 1) usage.record(slash("gearcheck"), "ok", { now: NOW + i });
        expect(usage.flush()).toBe(usage.MAX_BUFFER);
        const uses = store.listUses();
        expect(uses).toHaveLength(usage.MAX_BUFFER);
        expect(uses[0].at).toBe(NOW + 3);
    });

    it("caps the buffer also when a failed write puts the batch back", () => {
        const spy = jest.spyOn(store, "appendMany").mockImplementationOnce(() => { throw new Error("disk full"); });
        for (let i = 0; i < usage.MAX_BUFFER; i += 1) usage.record(slash("gearcheck"), "ok", { now: NOW + i });
        expect(usage.flush()).toBe(0);
        spy.mockRestore();
        usage.record(slash("gearcheck"), "ok", { now: NOW + usage.MAX_BUFFER });
        expect(usage.flush()).toBe(usage.MAX_BUFFER);
        expect(store.listUses()[0].at).toBe(NOW + 1);
    });

    it("reads the subcommand only when the options can tell", () => {
        expect(usage.subcommandOf({})).toBe("");
        expect(usage.subcommandOf({ options: {} })).toBe("");
        expect(usage.subcommandOf({ options: { getSubcommandGroup: () => { throw new Error("x"); }, getSubcommand: () => "list" } })).toBe("list");
    });
});

describe("summarize", () => {
    it("counts calls, people, last use, denied, errors and subcommands per command", () => {
        const rows = usage.summarize([
            { at: 1, guildId: G1, userId: U1, command: "event", subcommand: "create", kind: "slash", result: "ok" },
            { at: 3, guildId: G2, userId: U1, command: "event", subcommand: "create", kind: "slash", result: "denied" },
            { at: 2, guildId: G1, userId: U2, command: "event", subcommand: "list", kind: "slash", result: "error" },
            { at: 5, guildId: G1, userId: U2, command: "gearcheck", subcommand: "", kind: "slash", result: "ok" },
        ]);
        expect(rows.map((r) => r.command)).toEqual(["event", "gearcheck"]);
        expect(rows[0]).toMatchObject({ calls: 3, people: 2, last: 3, denied: 1, errors: 1 });
        expect(rows[0].subcommands).toEqual([{ name: "create", calls: 2 }, { name: "list", calls: 1 }]);
        expect(rows[0].users).toEqual([
            { userId: U1, guildId: G2, calls: 2, last: 3 },
            { userId: U2, guildId: G1, calls: 1, last: 2 },
        ]);
        expect(rows[1].subcommands).toEqual([]);
    });
});

describe("report", () => {
    it("filters by range and server, adds names and the server list", async () => {
        store.appendMany([
            { at: NOW - 40 * DAY, guildId: G1, userId: U1, command: "old" },
            { at: NOW - DAY, guildId: G2, userId: U2, command: "gearcheck" },
        ], { now: NOW });
        usage.record(slash("gearcheck"), "ok", { now: NOW });
        mockResolveUserNames.mockImplementation(async (gid) => (gid === G1 ? { [U1]: "Ostrava" } : Promise.reject(new Error("timeout"))));
        mockListGuilds.mockReturnValue([{ id: G1, name: "Pulse" }]);

        const r = await usage.report({ days: 30, now: NOW, waitMs: 5 });
        expect(r).toMatchObject({ days: 30, guildId: "", since: NOW - 40 * DAY, keepDays: 180, total: 2 });
        expect(r.guilds).toEqual([{ id: G2, name: "" }, { id: G1, name: "Pulse" }]);
        expect(r.commands).toHaveLength(1);
        expect(r.commands[0].users).toEqual([
            { userId: U1, name: "Ostrava", calls: 1, last: NOW },
            { userId: U2, name: "", calls: 1, last: NOW - DAY },
        ]);
        expect(mockResolveUserNames).toHaveBeenCalledWith(G1, [U1], { waitMs: 5 });

        const one = await usage.report({ days: "all", guildId: G1, now: NOW });
        expect(one.days).toBe("all");
        expect(one.commands.map((c) => c.command)).toEqual(["gearcheck", "old"]);
    });

    it("knows 7, 30 and 90 days and \"all\", everything else means 30", () => {
        expect([7, "30", 90, "all", 12, "x", "", undefined, 0].map(usage.rangeDays)).toEqual([7, 30, 90, 0, 30, 30, 30, 30, 30]);
    });

    it("reports an unknown range as 30 days", async () => {
        store.appendMany([{ at: NOW - 40 * DAY, guildId: G1, userId: U1, command: "old" }], { now: NOW });
        const r = await usage.report({ days: "12", now: NOW });
        expect(r.days).toBe(30);
        expect(r.total).toBe(0);
    });

    it("asks Discord for names in blocks of at most 100 ids per server", async () => {
        const ids = Array.from({ length: 2 * usage.NAME_CHUNK + 1 }, (_, i) => String(200000000000000000n + BigInt(i)));
        store.appendMany(ids.map((userId, i) => ({ at: NOW - i, guildId: G1, userId, command: "gearcheck" })), { now: NOW });
        store.appendMany([{ at: NOW, guildId: G2, userId: U1, command: "gearcheck" }], { now: NOW });
        mockResolveUserNames.mockImplementation(async (gid, chunk) => Object.fromEntries(chunk.map((id) => [id, `n${id}`])));

        const r = await usage.report({ now: NOW, waitMs: 5 });
        const calls = mockResolveUserNames.mock.calls;
        expect(calls).toHaveLength(4);
        expect(calls.every(([, chunk, opts]) => chunk.length <= usage.NAME_CHUNK && opts.waitMs === 5)).toBe(true);
        const asked = calls.filter(([gid]) => gid === G1).flatMap(([, chunk]) => chunk);
        expect(asked.sort()).toEqual([...ids].sort());
        expect(calls.filter(([gid]) => gid === G2)).toEqual([[G2, [U1], { waitMs: 5 }]]);
        expect(r.commands[0].users.every((p) => p.name === `n${p.userId}`)).toBe(true);
    });
});
