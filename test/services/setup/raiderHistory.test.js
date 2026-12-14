// What the raider panel shows beside the gear (services/setup/raiderHistory.js): the last
// nights, the character's last loot and the sign-offs at short notice - each only with the right to it.
jest.mock("../../../src/stores/settings/settingsStore", () => ({ getConfig: () => ({}) }));
jest.mock("../../../src/services/characters/profileRaiding", () => ({ lootOf: jest.fn(() => ({ count: 0, items: [] })) }));
jest.mock("../../../src/services/loot/lootServer", () => ({ serverContext: () => ({ ctx: 1 }) }));

const { lootOf } = require("../../../src/services/characters/profileRaiding");
const signals = require("../../../src/stores/roster/userSignalsStore");
const { raiderHistory, signoffsOf, NIGHTS_SHOWN, LOOT_SHOWN } = require("../../../src/services/setup/raiderHistory");
const { tempStoreFile } = require("../../helpers/tempStore");

const U = "100000000000000001";
const EVENT = { id: "eh-now", guildId: "g1", versionId: "forever" };
const WHO = { userId: U, character: "Devi Res" };
const now = Date.now();
const signoff = (kind, eventId, over = {}) => signals.recordEvent("g1", U, { kind, eventId, title: eventId, startTime: Number(eventId.slice(1)) || 1, at: now - 1000, ...over });

beforeEach(() => {
    signals.useFile(tempStoreFile("eh-raider-history-signals.json"));
    jest.clearAllMocks();
});
afterAll(() => signals.useFile(null));

describe("signoffsOf", () => {
    it("has one entry per raid, newest first, with whether the setup was out", () => {
        signoff("late_signoff", "e10", { hoursBefore: 5 });
        signoff("signoff_after_setup", "e10");
        signoff("late_signoff", "e20", { hoursBefore: 2 });
        signals.recordEvent("g1", U, { kind: "left_server", at: now });
        expect(signoffsOf("g1", U)).toEqual([
            { title: "e20", startTime: 20, afterSetup: false, hoursBefore: 2 },
            { title: "e10", startTime: 10, afterSetup: true, hoursBefore: 5 },
        ]);
    });

    it("leaves out this raid, another server, and what the orga hid", () => {
        signoff("late_signoff", "e10");
        expect(signoffsOf("g1", U, "e10")).toEqual([]);
        expect(signoffsOf("g2", U)).toEqual([]);
        signals.ignore("g1", U, "late_signoff");
        expect(signoffsOf("g1", U)).toEqual([]);
    });
});

describe("raiderHistory", () => {
    const raids = Array.from({ length: 9 }, (_, i) => ({ eventId: `e${i}`, title: "Barrow Deeps", startTime: 100 - i, status: i ? "present" : "absence", attended: i > 0, detail: "inLog", reason: "im Log" }));

    it("shows the last nights, and nothing without attendance", () => {
        const { nights } = raiderHistory(EVENT, WHO, { attendance: { raids } });
        expect(nights).toHaveLength(NIGHTS_SHOWN);
        expect(nights[0]).toEqual({ eventId: "e0", title: "Barrow Deeps", startTime: 100, status: "absence", attended: false, detail: "inLog", reason: "im Log" });
        expect(raiderHistory(EVENT, WHO).nights).toEqual([]);
    });

    it("hands on the orga's override and the open question, so the panel can decide the night", () => {
        const override = { status: "noShow", reason: "kam nicht", by: "m", byName: "M", at: 1 };
        const open = { eventId: "o", title: "T", startTime: 1, status: "bench", attended: true, detail: "benchNotInLog", reason: "x", pending: "notInLog" };
        const set = { eventId: "s", title: "T", startTime: 2, status: "noShow", attended: false, detail: "override", reason: "y", override };
        const [a, b] = raiderHistory(EVENT, WHO, { attendance: { raids: [open, set] } }).nights;
        expect(a).toMatchObject({ pending: "notInLog", detail: "benchNotInLog" });
        expect(a).not.toHaveProperty("override");
        expect(b).toMatchObject({ override });
        expect(b).not.toHaveProperty("pending");
    });

    it("gives loot and sign-offs only with the right to them", () => {
        expect(raiderHistory(EVENT, WHO)).toMatchObject({ loot: null, signoffs: null });
        expect(lootOf).not.toHaveBeenCalled();
        expect(raiderHistory(EVENT, WHO, { signoffs: true }).signoffs).toEqual([]);
    });

    it("asks for the character's loot in the raid's version and on its server", () => {
        const row = { itemId: 5, itemName: "Helm", itemIconUrl: "i", itemQuality: 4, itemLink: "l", awardedAt: 9, reasonLabel: "MS", offspec: false, note: "geheim" };
        lootOf.mockReturnValueOnce({ count: 7, items: Array(5).fill(row) });
        const { loot } = raiderHistory(EVENT, WHO, { loot: true });
        expect(lootOf).toHaveBeenCalledWith({ name: "Devi Res" }, "forever", expect.objectContaining({ server: { ctx: 1 } }), "g1");
        expect(loot.count).toBe(7);
        expect(loot.items).toHaveLength(LOOT_SHOWN);
        expect(loot.items[0]).toEqual({ itemId: 5, name: "Helm", iconUrl: "i", quality: 4, link: "l", awardedAt: 9, reasonLabel: "MS", offspec: false });
    });
});
