// The softres card: who is expected, the match against softres.it, the card's
// options, posting/editing and the one job. softres.it, Discord and the stores
// are mocked — nothing here leaves the process.
jest.mock("../../../src/utils/loot/softres", () => {
    const actual = jest.requireActual("../../../src/utils/loot/softres");
    return { normalizeTitle: actual.normalizeTitle, nameOf: actual.nameOf, iconOf: actual.iconOf, fetchRaid: jest.fn() };
});
jest.mock("../../../src/stores/events/eventSoftresStore", () => ({
    getEventSoftres: jest.fn(() => null),
    listEventSoftres: jest.fn(() => []),
    markEventSoftresPosted: jest.fn(),
    clearEventSoftresPosted: jest.fn(),
    setEventSoftresStatus: jest.fn(),
}));
jest.mock("../../../src/stores/events/eventStore", () => ({
    isOwnEventId: jest.fn((id) => String(id).startsWith("eh-")),
    getEvent: jest.fn(() => null),
}));
jest.mock("../../../src/services/events/raidGroup", () => ({ groupEvents: jest.fn(() => []) }));
jest.mock("../../../src/stores/events/raidhelperEventsStore", () => ({ readSnapshot: jest.fn(() => ({ events: [] })) }));
jest.mock("../../../src/stores/roster/raiderProfileStore", () => ({
    getProfile: jest.fn(() => null),
    charactersOfVersion: jest.fn((profile, versionId) => ((profile && profile.characters) || []).filter((c) => !versionId || c.versionId === versionId)),
}));
jest.mock("../../../src/services/events/eventSources", () => ({ getStoredEvent: jest.fn(() => null) }));
jest.mock("../../../src/services/versions/mainVersion", () => ({ versionOfEvent: jest.fn(() => "tbc") }));
jest.mock("../../../src/services/setup/setupCore", () => ({
    approvedSetupOf: (event) => (event && event.setup && event.setup.approved) || null,
}));
jest.mock("../../../src/services/events/embedLook", () => ({ embedColor: jest.fn(() => 0x123456) }));
jest.mock("../../../src/services/discord/discord", () => ({
    postLink: jest.fn(async (channelId) => ({ channelId, messageId: "m-new" })),
    editLink: jest.fn(async (channelId, messageId) => ({ channelId, messageId })),
}));
jest.mock("../../../src/services/discord/botLanguage", () => ({ eventLang: jest.fn(() => "de") }));

const softres = require("../../../src/utils/loot/softres");
const store = require("../../../src/stores/events/eventSoftresStore");
const eventStore = require("../../../src/stores/events/eventStore");
const { readSnapshot } = require("../../../src/stores/events/raidhelperEventsStore");
const { getProfile } = require("../../../src/stores/roster/raiderProfileStore");
const { getStoredEvent } = require("../../../src/services/events/eventSources");
const { eventLang } = require("../../../src/services/discord/botLanguage");
const discord = require("../../../src/services/discord/discord");
const { groupEvents } = require("../../../src/services/events/raidGroup");
const s = require("../../../src/services/loot/softresStatus");
const { ComponentType } = require("discord.js");
const { cardStack, countComponents, MAX_COMPONENTS } = require("../../../src/utils/discord/card");
const { wowIconUrl } = require("../../../src/config/menu");
const { RAID_GROUP_COLORS } = require("../../../src/config/constants");

const signup = (userId, name, extra = {}) => ({ userId, name, ...extra });
const reserve = (name, discordId = "") => ({ name, discordId, items: [] });
const raid = (reserves, extra = {}) => ({ raidId: "r1", reserves, hideReserves: false, reserveLimit: 2, instances: ["kara"], isManager: false, ...extra });
const SR = { eventId: "eh-1", raidId: "r1", url: "https://softres.it/raid/r1", instances: ["kara"], amount: 1 };

beforeEach(() => {
    jest.clearAllMocks();
    eventLang.mockReturnValue("de");
    // clearAllMocks keeps return values a test set — reset the lookups each test leans on.
    getStoredEvent.mockReset().mockReturnValue(null);
    eventStore.getEvent.mockReset().mockReturnValue(null);
    readSnapshot.mockReset().mockReturnValue({ events: [] });
    getProfile.mockReset().mockReturnValue(null);
    store.getEventSoftres.mockReset().mockReturnValue(null);
    store.listEventSoftres.mockReset().mockReturnValue([]);
    store.markEventSoftresPosted.mockReset();
    store.clearEventSoftresPosted.mockReset();
    softres.fetchRaid.mockReset();
    groupEvents.mockReset().mockReturnValue([]);
    discord.postLink.mockReset().mockImplementation(async (channelId) => ({ channelId, messageId: "m-new" }));
    discord.editLink.mockReset().mockImplementation(async (channelId, messageId) => ({ channelId, messageId }));
    s.clearFetchCache();
});

describe("services/loot/softresStatus", () => {
    describe("nameKey", () => {
        it("ignores case, accents, spaces and the realm suffix", () => {
            expect(s.nameKey("Dévì-Thunderstrike")).toBe(s.nameKey("devi"));
            expect(s.nameKey(" Big Tank ")).toBe("bigtank");
            expect(s.nameKey("")).toBe("");
        });
    });

    describe("resolveEvent", () => {
        it("takes the stored event and, for own events, the raw one", () => {
            getStoredEvent.mockReturnValue({ id: "eh-1", title: "Kara" });
            eventStore.getEvent.mockReturnValue({ id: "eh-1", setup: {} });
            expect(s.resolveEvent("eh-1")).toEqual({ event: { id: "eh-1", title: "Kara" }, raw: { id: "eh-1", setup: {} } });
        });

        it("falls back to the synced Raid-Helper list, never Raid-Helper itself", () => {
            readSnapshot.mockReturnValue({ events: [{ id: "123", title: "Gruul" }] });
            expect(s.resolveEvent("123")).toEqual({ event: { source: "raidhelper", id: "123", title: "Gruul" }, raw: null });
            expect(eventStore.getEvent).not.toHaveBeenCalled();
            expect(s.resolveEvent("")).toEqual({ event: null, raw: null });
            expect(s.resolveEvent("999").event).toBeNull();
        });
    });

    describe("expectedRaiders", () => {
        it("takes the approved setup's slots when there is one", () => {
            const raw = { setup: { approved: { groups: [{ slots: [signup("u1", "Tank"), signup("u2", "Heal"), { name: "Leer" }] }] } } };
            const event = { signUps: [signup("u9", "Someone")] };
            expect(s.expectedRaiders(event, raw).map((r) => r.userId)).toEqual(["u1", "u2"]);
        });

        it("else every active signup — no sign-off, bench or absence — one per raider", () => {
            const event = {
                signUps: [
                    signup("u1", "Alpha"), signup("u1", "AlphaTwo"), signup("u2", "Beta", { status: "tentative" }),
                    signup("u3", "Gamma", { className: "Absence" }), signup("u4", "Delta", { status: "bench" }),
                    signup("u5", "Eps", { status: "declined" }),
                ],
            };
            const out = s.expectedRaiders(event, null);
            expect(out.map((r) => r.userId)).toEqual(["u1", "u2"]);
            expect(out[0]).toMatchObject({ label: "Alpha", names: ["Alpha", "AlphaTwo"] });
        });

        it("adds the profile's characters of the event's version", () => {
            getProfile.mockReturnValue({ characters: [{ name: "Twink", versionId: "tbc" }, { name: "Forever", versionId: "forever" }] });
            const [r] = s.expectedRaiders({ signUps: [signup("u1", "Main", { characters: [{ name: "Alt" }, "Alt2"] })] }, null);
            expect(r.names).toEqual(["Main", "Alt", "Alt2", "Twink"]);
        });
    });

    describe("matchReserves", () => {
        const expected = [
            { userId: "u1", names: ["Alpha"], label: "Alpha" },
            { userId: "u2", names: ["Beta", "BetaAlt"], label: "Beta" },
            { userId: "u3", names: ["Gamma"], label: "Gamma" },
        ];

        it("matches by Discord id first, then by any character name", () => {
            const { filled, missing } = s.matchReserves(expected, [reserve("Whatever", "u1"), reserve("bétaalt")]);
            expect(filled.map((r) => r.userId)).toEqual(["u1", "u2"]);
            expect(missing.map((r) => r.userId)).toEqual(["u3"]);
        });

        it("counts a reserve once only", () => {
            const twins = [{ userId: "a", names: ["Same"] }, { userId: "b", names: ["Same"] }];
            expect(s.matchReserves(twins, [reserve("Same")]).filled).toHaveLength(1);
        });

        it("does not let an account that enters for others take their reserve", () => {
            const two = [{ userId: "A", names: ["Aa"], label: "Aa" }, { userId: "B", names: ["Bb"], label: "Bb" }];
            const { filled, missing } = s.matchReserves(two, [reserve("Bb", "A"), reserve("Aa", "A")]);
            expect(filled.map((r) => r.userId).sort()).toEqual(["A", "B"]);
            expect(missing).toEqual([]);
        });

        it("pairs each filled raider with the reserve that counted (#1037)", () => {
            const two = [{ userId: "A", names: ["Aa"], label: "Aa" }, { userId: "B", names: ["Bb"], label: "Bb" }];
            const { matched } = s.matchReserves(two, [reserve("Bb", "A"), reserve("Aa", "A")]);
            expect(matched.map((m) => [m.raider.userId, m.reserve.name])).toEqual([["A", "Aa"], ["B", "Bb"]]);
        });

        it("still takes a reserve by Discord id alone when no name fits", () => {
            const { filled } = s.matchReserves([{ userId: "A", names: ["Aa"] }], [reserve("Other", "A")]);
            expect(filled).toHaveLength(1);
        });
    });

    describe("readStatus", () => {
        const event = { id: "eh-1", signUps: [signup("u1", "Alpha"), signup("u2", "Beta"), signup("u3", "Gamma")] };

        it("counts who entered and lists the missing", async () => {
            softres.fetchRaid.mockResolvedValue(raid([reserve("alpha"), reserve("x", "u2")]));
            const st = await s.readStatus("eh-1", { event, raw: null, sr: SR });
            expect(softres.fetchRaid).toHaveBeenCalledWith("r1", undefined);
            expect(st).toMatchObject({ ok: true, filled: 2, expected: 3, missing: [{ userId: "u3", label: "Gamma" }], missingKey: "u3", reserveLimit: 2 });
            expect(typeof st.checkedAt).toBe("number");
        });

        it("hands the admin token on and counts hidden reserves when it makes the bot a manager", async () => {
            softres.fetchRaid.mockResolvedValue(raid([reserve("Alpha")], { hideReserves: true, isManager: true }));
            const st = await s.readStatus("eh-1", { event, raw: null, sr: { ...SR, token: "t" } });
            expect(softres.fetchRaid).toHaveBeenCalledWith("r1", "t");
            expect(st.ok).toBe(true);
        });

        it("leaves the count out: no list, hidden reserves, softres.it down, nobody expected", async () => {
            expect(await s.readStatus("eh-1", { event, sr: null })).toMatchObject({ ok: false, reason: "no_softres" });
            softres.fetchRaid.mockResolvedValue(raid([], { hideReserves: true }));
            expect(await s.readStatus("eh-1", { event, raw: null, sr: SR })).toMatchObject({ ok: false, reason: "hidden" });
            s.clearFetchCache();
            softres.fetchRaid.mockRejectedValue(new Error("HTTP 500"));
            expect(await s.readStatus("eh-1", { event, raw: null, sr: SR })).toMatchObject({ ok: false, reason: "fetch_failed" });
            softres.fetchRaid.mockResolvedValue(raid([]));
            s.clearFetchCache();
            expect(await s.readStatus("eh-1", { event: { signUps: [] }, raw: null, sr: SR })).toMatchObject({ ok: false, reason: "nobody_expected" });
        });
    });

    describe("the short cache", () => {
        const event = { id: "eh-1", signUps: [signup("u1", "Alpha")] };

        it("reads softres.it once for many clicks within a minute, again after it", async () => {
            const now = jest.spyOn(Date, "now").mockReturnValue(1000000);
            try {
                softres.fetchRaid.mockResolvedValue(raid([reserve("Alpha")]));
                await Promise.all([1, 2, 3].map(() => s.readStatus("eh-1", { event, raw: null, sr: SR })));
                expect(softres.fetchRaid).toHaveBeenCalledTimes(1);
                now.mockReturnValue(1000000 + s.FETCH_CACHE_MS);
                await s.readStatus("eh-1", { event, raw: null, sr: SR });
                expect(softres.fetchRaid).toHaveBeenCalledTimes(2);
            } finally {
                now.mockRestore();
            }
        });

        it("does not keep a failed read, and keeps lists with and without token apart", async () => {
            softres.fetchRaid.mockRejectedValueOnce(new Error("down")).mockResolvedValue(raid([reserve("Alpha")]));
            expect((await s.readStatus("eh-1", { event, raw: null, sr: SR })).reason).toBe("fetch_failed");
            expect((await s.readStatus("eh-1", { event, raw: null, sr: SR })).ok).toBe(true);
            await s.readStatus("eh-1", { event, raw: null, sr: { ...SR, token: "t" } });
            expect(softres.fetchRaid).toHaveBeenCalledTimes(3);
        });
    });

    describe("softresCardOpts", () => {
        const event = { id: "eh-1", title: "Kara Do", startTime: 1800000000 };
        const ok = { ok: true, filled: 14, expected: 25, reserveLimit: 2, instances: ["kara", "gruul"], checkedAt: 1799990000 };

        it("is the softres card: icon, instances, start, SR per player, entered, two buttons, as-of", () => {
            const o = s.softresCardOpts(event, SR, ok);
            expect(o).toMatchObject({ url: SR.url, kicker: "Kara Do", title: "Softres", thumbnail: s.SOFTRES_ICON, label: "Softres öffnen", color: 0x123456 });
            expect(o.lines).toEqual([`${softres.nameOf("kara")} · ${softres.nameOf("gruul")}`]);
            expect(o.facts).toEqual([
                ["Start", "<t:1800000000:d> <t:1800000000:t> · <t:1800000000:R>"],
                ["SR je Spieler", "2"],
                ["Eingetragen", "14 / 25"],
            ]);
            expect(o.buttons.map((b) => b.toJSON())).toEqual([expect.objectContaining({ custom_id: "softres-missing:eh-1", label: "Wer fehlt?" })]);
            expect(o.note).toBe("Zuletzt geändert <t:1799990000:R>");
        });

        it("speaks the event's language", () => {
            eventLang.mockReturnValue("en");
            const o = s.softresCardOpts(event, SR, ok);
            expect(o.label).toBe("Open Softres");
            expect(o.facts[2]).toEqual(["Entered", "14 / 25"]);
        });

        it("drops the count and the button without a count, the stored instances and amount stand in", () => {
            const o = s.softresCardOpts(event, SR, { ok: false, reason: "hidden", checkedAt: 0 });
            expect(o.facts.map((f) => f[0])).toEqual(["Start", "SR je Spieler"]);
            expect(o.facts[1][1]).toBe("1");
            expect(o.lines).toEqual([softres.nameOf("kara")]);
            expect(o.buttons).toEqual([]);
            expect(o.note).toBe("");
        });
    });

    describe("postSoftresCard", () => {
        const event = { id: "eh-1", title: "Kara", channelId: "chan1", signUps: [signup("u1", "Alpha")] };

        it("reads fresh, posts a new card and remembers message and count", async () => {
            store.getEventSoftres.mockReturnValue(SR);
            softres.fetchRaid.mockResolvedValue(raid([reserve("Alpha")]));
            const r = await s.postSoftresCard({ eventId: "eh-1", event, message: "Bitte" });
            expect(r.edited).toBe(false);
            expect(discord.postLink).toHaveBeenCalledWith("chan1", expect.objectContaining({ title: "Softres", message: "Bitte" }));
            expect(store.markEventSoftresPosted).toHaveBeenCalledWith("eh-1", { channelId: "chan1", messageId: "m-new", message: "Bitte" });
            expect(store.setEventSoftresStatus).toHaveBeenCalledWith("eh-1", expect.objectContaining({ ok: true, filled: 1, expected: 1, missingKey: "" }));
        });

        it("edits the posted card in place, and posts anew when it is gone", async () => {
            store.getEventSoftres.mockReturnValue({ ...SR, postedChannelId: "chan1", postedMessageId: "m1" });
            softres.fetchRaid.mockRejectedValue(new Error("down"));
            expect((await s.postSoftresCard({ eventId: "eh-1", event })).edited).toBe(true);
            expect(discord.editLink).toHaveBeenCalledWith("chan1", "m1", expect.any(Object));
            discord.editLink.mockRejectedValueOnce(new Error("Unknown Message"));
            await s.postSoftresCard({ eventId: "eh-1", event });
            expect(discord.postLink).toHaveBeenCalledWith("chan1", expect.any(Object));
        });

        it("keeps the last known count and button when softres.it is down", async () => {
            const known = { ok: true, filled: 4, expected: 5, missingKey: "u9", reserveLimit: 2, instances: ["kara"], checkedAt: 1799990000 };
            store.getEventSoftres.mockReturnValue({ ...SR, postedChannelId: "chan1", postedMessageId: "m1", status: known });
            softres.fetchRaid.mockRejectedValue(new Error("down"));
            await s.postSoftresCard({ eventId: "eh-1", event });
            const opts = discord.editLink.mock.calls[0][2];
            expect(opts.facts).toContainEqual(["Eingetragen", "4 / 5"]);
            expect(opts.buttons).toHaveLength(1);
            expect(store.setEventSoftresStatus).not.toHaveBeenCalled();
        });

        it("refuses without a list", async () => {
            store.getEventSoftres.mockReturnValue(null);
            await expect(s.postSoftresCard({ eventId: "eh-1", event })).rejects.toThrow(/keine Softres-Liste/);
        });
    });

    describe("refreshSoftresCard", () => {
        const posted = { ...SR, postedChannelId: "chan1", postedMessageId: "m1", postedMessage: "Text" };
        beforeEach(() => getStoredEvent.mockReturnValue({ id: "eh-1", title: "Kara", signUps: [signup("u1", "Alpha"), signup("u2", "Beta")] }));

        it("edits only when count or missing names changed", async () => {
            softres.fetchRaid.mockResolvedValue(raid([reserve("Alpha")]));
            store.getEventSoftres.mockReturnValue({ ...posted, status: { ok: true, filled: 1, expected: 2, missingKey: "u2" } });
            await s.refreshSoftresCard("eh-1");
            expect(discord.editLink).not.toHaveBeenCalled();
            store.getEventSoftres.mockReturnValue({ ...posted, status: { ok: true, filled: 0, expected: 2, missingKey: "u1|u2" } });
            await s.refreshSoftresCard("eh-1");
            expect(discord.editLink).toHaveBeenCalledWith("chan1", "m1", expect.objectContaining({ message: "Text" }));
            expect(store.setEventSoftresStatus).toHaveBeenCalledWith("eh-1", expect.objectContaining({ filled: 1, missingKey: "u2" }));
        });

        it("keeps the last count when softres.it is down, and takes a status already read", async () => {
            store.getEventSoftres.mockReturnValue({ ...posted, status: { ok: true, filled: 1, expected: 2, missingKey: "u2" } });
            softres.fetchRaid.mockRejectedValue(new Error("down"));
            expect(await s.refreshSoftresCard("eh-1")).toMatchObject({ reason: "fetch_failed" });
            expect(discord.editLink).not.toHaveBeenCalled();
            softres.fetchRaid.mockClear();
            await s.refreshSoftresCard("eh-1", { status: { ok: true, filled: 2, expected: 2, missingKey: "", checkedAt: 1 } });
            expect(softres.fetchRaid).not.toHaveBeenCalled();
            expect(discord.editLink).toHaveBeenCalledTimes(1);
        });

        it("does nothing without a posted card and never throws on a Discord error", async () => {
            store.getEventSoftres.mockReturnValue(SR);
            expect(await s.refreshSoftresCard("eh-1")).toBeNull();
            store.getEventSoftres.mockReturnValue(posted);
            softres.fetchRaid.mockResolvedValue(raid([]));
            discord.editLink.mockRejectedValueOnce(new Error("Missing Access"));
            await expect(s.refreshSoftresCard("eh-1")).resolves.toMatchObject({ ok: true });
            expect(store.setEventSoftresStatus).not.toHaveBeenCalled();
        });
    });

    describe("a raid group (#811)", () => {
        const start = 1800000000;
        const raw1 = { id: "eh-1", title: "ZA", raidGroupId: "eh-1", raidGroupIndex: 1, setup: { groups: [{ slots: [signup("u1", "Alpha"), signup("u2", "Beta")] }] } };
        const raw2 = {
            id: "eh-2", title: "ZA 2", raidGroupId: "eh-1", raidGroupIndex: 2,
            setup: { groups: [{ slots: [signup("u3", "Gamma"), { name: "Leer" }] }], bench: [signup("u4", "Delta")] },
        };
        const SR1 = { eventId: "eh-1", raidId: "r1", url: "https://softres.it/raid/r1", instances: ["kara"], amount: 1 };
        const SR2 = { eventId: "eh-2", raidId: "r2", url: "https://softres.it/raid/r2", instances: ["kara"], amount: 1 };
        let lists;

        beforeEach(() => {
            lists = { "eh-1": SR1, "eh-2": SR2 };
            const raws = { "eh-1": raw1, "eh-2": raw2 };
            eventStore.getEvent.mockImplementation((id) => raws[id] || null);
            groupEvents.mockReturnValue([raw1, raw2]);
            store.getEventSoftres.mockImplementation((id) => lists[id] || null);
            // the store's card fields, as far as the card's anchor goes (a record with just the card included)
            store.markEventSoftresPosted.mockImplementation((id, { channelId, messageId, message }) => {
                lists[id] = { eventId: id, url: "", ...lists[id], postedChannelId: channelId, postedMessageId: messageId, postedMessage: message };
            });
            store.clearEventSoftresPosted.mockImplementation((id) => {
                if (lists[id]) lists[id] = { ...lists[id], postedChannelId: "", postedMessageId: "", postedMessage: "" };
            });
            getStoredEvent.mockImplementation((id) => (raws[id]
                ? { id, title: raws[id].title, startTime: start, channelId: "chan1", signUps: [signup("u1", "Alpha"), signup("u2", "Beta"), signup("u3", "Gamma")] }
                : null));
            // r1: Alpha entered, Beta missing; r2: Gamma entered
            softres.fetchRaid.mockImplementation(async (raidId) => (raidId === "r1" ? raid([reserve("Alpha")]) : raid([reserve("Gamma")], { raidId: "r2" })));
        });

        it("expects a further raid's own draft slots, not the bench and not the shared signups", () => {
            expect(s.expectedRaiders(getStoredEvent("eh-2"), raw2).map((r) => r.userId)).toEqual(["u3"]);
            const approved = { ...raw2, setup: { ...raw2.setup, approved: { groups: [{ slots: [signup("u5", "Eps")] }] } } };
            expect(s.expectedRaiders(getStoredEvent("eh-2"), approved).map((r) => r.userId)).toEqual(["u5"]);
        });

        it("collects the lists of the group by index, the event alone outside one", () => {
            expect(s.cardLists("eh-2")).toMatchObject({ primaryId: "eh-1", lists: [{ eventId: "eh-1", index: 1 }, { eventId: "eh-2", index: 2 }] });
            delete lists["eh-1"];
            expect(s.cardLists("eh-2").lists.map((l) => l.eventId)).toEqual(["eh-2"]);
            groupEvents.mockReturnValue([raw1]);
            expect(s.cardLists("eh-1")).toEqual({ lists: [], primaryId: "eh-1", groupIds: null });
        });

        it("expects every active signup while nobody is placed and the group has only one list", () => {
            const empty = { ...raw2, setup: { groups: [{ slots: [] }] } };
            const ev = { ...getStoredEvent("eh-2"), signUps: [signup("u1", "Alpha"), signup("u2", "Beta", { status: "bench" }), signup("u3", "Gamma")] };
            delete lists["eh-1"];
            expect(s.expectedRaiders(ev, empty).map((r) => r.userId)).toEqual(["u1", "u3"]);
            // two lists: each raid only its own raiders — nobody placed, nobody expected
            lists["eh-1"] = SR1;
            expect(s.expectedRaiders(ev, empty)).toEqual([]);
        });

        it("keeps at most eight raids on one card", () => {
            const many = Array.from({ length: 10 }, (_, i) => ({ id: `eh-${i + 1}`, raidGroupId: "eh-1", raidGroupIndex: i + 1 }));
            groupEvents.mockReturnValue(many);
            store.getEventSoftres.mockImplementation((id) => ({ eventId: id, url: `https://softres.it/raid/${id}` }));
            expect(s.cardLists("eh-1").lists).toHaveLength(8);
        });

        it("builds one card: a block per raid with its number, colour, picture and facts, a link and a 'Who is missing?' per raid", () => {
            const entries = [
                { eventId: "eh-1", index: 1, title: "ZA", sr: SR1, shown: { ok: true, filled: 1, expected: 2, reserveLimit: 2, checkedAt: 10 } },
                { eventId: "eh-2", index: 2, title: "ZA 2", sr: { ...SR2, instances: ["gruul"] }, shown: { ok: true, filled: 1, expected: 1, reserveLimit: 1, checkedAt: 20 } },
            ];
            const o = s.groupCardOpts({ id: "eh-1", title: "ZA", startTime: start }, entries, { total: 3 });
            expect(o.url).toBe(SR1.url);
            // what the raids share stays outside the blocks, once
            expect(o.facts).toEqual([["Start", expect.stringContaining(`<t:${start}:d>`)]]);
            expect(o.note).toBe("Zuletzt geändert <t:20:R>");
            expect(o.blocks).toEqual([
                {
                    kicker: "Raid 1 von 3 · ZA",
                    title: `[Softres · Raid 1](${SR1.url})`,
                    text: softres.nameOf("kara"),
                    facts: [["SR je Spieler", "2"], ["Eingetragen", "1 / 2"]],
                    thumbnail: wowIconUrl(softres.iconOf("kara")),
                    color: RAID_GROUP_COLORS[0],
                },
                {
                    kicker: "Raid 2 von 3 · ZA 2",
                    title: `[Softres · Raid 2](${SR2.url})`,
                    text: softres.nameOf("gruul"),
                    facts: [["SR je Spieler", "1"], ["Eingetragen", "1 / 1"]],
                    thumbnail: wowIconUrl(softres.iconOf("gruul")),
                    color: RAID_GROUP_COLORS[1],
                },
            ]);
            expect(softres.iconOf("kara")).toBeTruthy();
            const [link1, link2, row] = o.buttons;
            expect(link1.toJSON()).toMatchObject({ label: "Softres Raid 1", url: SR1.url });
            expect(link2.toJSON()).toMatchObject({ label: "Softres Raid 2", url: SR2.url });
            expect(row.toJSON().components).toEqual([
                expect.objectContaining({ custom_id: "softres-missing:eh-1", label: "Wer fehlt? (Raid 1)" }),
                expect.objectContaining({ custom_id: "softres-missing:eh-2", label: "Wer fehlt? (Raid 2)" }),
            ]);
        });

        it("gives the same raid number the same colour, whichever raids have a list", () => {
            const entry = (n) => ({ eventId: `eh-${n}`, index: n, title: `R${n}`, sr: { ...SR1, url: `https://softres.it/raid/r${n}` }, shown: { ok: false } });
            const a = s.groupCardOpts({ id: "eh-1" }, [entry(1), entry(3)], { total: 3 });
            const b = s.groupCardOpts({ id: "eh-1" }, [entry(3)], { total: 3 });
            expect(a.blocks[0].color).toBe(RAID_GROUP_COLORS[0]);
            expect(a.blocks[1].color).toBe(RAID_GROUP_COLORS[2]);
            expect(b.blocks[0].color).toBe(RAID_GROUP_COLORS[2]);
            expect(b.blocks[0].kicker).toBe("Raid 3 von 3 · R3");
            // eight raids eight colours, raid 9 and on wrap around the palette
            expect(RAID_GROUP_COLORS).toHaveLength(8);
            expect(new Set(RAID_GROUP_COLORS).size).toBe(8);
            expect(s.groupCardOpts({ id: "eh-1" }, [entry(9)]).blocks[0].color).toBe(RAID_GROUP_COLORS[0]);
        });

        it("escapes the raid's title in the line above the heading", () => {
            const entry = { eventId: "eh-1", index: 1, title: "*Kara* [Anmeldung](https://x.y)", sr: SR1, shown: { ok: false } };
            const o = s.groupCardOpts({ id: "eh-1" }, [entry], { total: 1 });
            expect(o.blocks[0].kicker).toBe("Raid 1 von 1 · \\*Kara\\* \\[Anmeldung](https://x.y)");
            // rendered: no bold, no masked link
            const kicker = cardStack(o).components.find((c) => c.type === ComponentType.Container).components[0].components[0].content.split("\n")[0];
            expect(kicker).not.toMatch(/(^|[^\\])\*Kara/);
            expect(kicker).not.toMatch(/(^|[^\\])\[Anmeldung\]\(/);
        });

        it("leaves out the link button of a list without a valid https link, its block stays", () => {
            const entries = [
                { eventId: "eh-1", index: 1, title: "A", sr: { ...SR1, url: "javascript:alert(1)" }, shown: { ok: false } },
                { eventId: "eh-2", index: 2, title: "B", sr: SR2, shown: { ok: false } },
                { eventId: "eh-3", index: 3, title: "C", sr: { ...SR2, url: "" }, shown: { ok: false } },
            ];
            const o = s.groupCardOpts({ id: "eh-1" }, entries, { total: 3 });
            expect(o.blocks).toHaveLength(3);
            expect(o.blocks[0].title).toBe("Softres · Raid 1");
            expect(o.buttons.map((b) => b.toJSON())).toEqual([expect.objectContaining({ label: "Softres Raid 2", url: SR2.url })]);
            expect(() => cardStack(o)).not.toThrow();
        });

        it("leaves out the count and the button of a raid without one, the softres icon without instances", () => {
            const entries = [
                { eventId: "eh-1", index: 1, title: "ZA", sr: { ...SR1, amount: 0, instances: [] }, shown: { ok: false, reason: "hidden" } },
                { eventId: "eh-2", index: 2, title: "ZA 2", sr: SR2, shown: { ok: true, filled: 0, expected: 1, reserveLimit: 2, checkedAt: 0 } },
            ];
            const o = s.groupCardOpts({ id: "eh-1", title: "ZA" }, entries);
            expect(o.blocks[0]).toMatchObject({ facts: [], text: "", thumbnail: s.SOFTRES_ICON, kicker: "Raid 1 von 2 · ZA" });
            expect(o.facts).toEqual([]);
            expect(o.buttons[2].toJSON().components.map((c) => c.custom_id)).toEqual(["softres-missing:eh-2"]);
            expect(o.note).toBe("");
        });

        it("keeps eight raids in one message: a block each, at most five rows, within Discord's 40 components", () => {
            const entries = Array.from({ length: 8 }, (_, i) => ({
                eventId: `eh-${i + 1}`, index: i + 1, title: `Raid ${i + 1}`,
                sr: { ...SR1, url: `https://softres.it/raid/r${i + 1}` },
                shown: { ok: true, filled: 1, expected: 2, reserveLimit: 1, checkedAt: 5 },
            }));
            const o = s.groupCardOpts({ id: "eh-1", title: "ZA", startTime: start }, entries, { total: 8 });
            expect(o.blocks).toHaveLength(8);
            expect(new Set(o.blocks.map((b) => b.color)).size).toBe(8);
            const msg = cardStack({ ...o, text: "Bitte" });
            const containers = msg.components.filter((c) => c.type === ComponentType.Container);
            const rows = msg.components.filter((c) => c.type === ComponentType.ActionRow);
            expect(containers).toHaveLength(8);
            expect(rows.length).toBeLessThanOrEqual(5);
            expect(rows.every((r) => r.components.length <= 5)).toBe(true);
            expect(countComponents(msg.components)).toBeLessThanOrEqual(MAX_COMPONENTS);
            // two lists still carry their pictures
            const two = cardStack(s.groupCardOpts({ id: "eh-1" }, entries.slice(0, 2), { total: 8 }));
            expect(two.components.filter((c) => c.type === ComponentType.Container)
                .every((c) => c.components[0].type === ComponentType.Section)).toBe(true);
        });

        it("posts the one card from any raid, keeps it on the first and forgets the others' cards", async () => {
            const r = await s.postSoftresCard({ eventId: "eh-2", event: { id: "eh-2", title: "ZA 2", channelId: "chan1" }, message: "Bitte" });
            expect(r).toMatchObject({ edited: false, group: true, status: expect.objectContaining({ ok: true, filled: 1, expected: 1 }) });
            expect(discord.postLink).toHaveBeenCalledTimes(1);
            const [, posted] = discord.postLink.mock.calls[0];
            expect(posted).toMatchObject({ message: "Bitte", url: SR1.url });
            expect(posted.blocks.map((b) => b.kicker)).toEqual(["Raid 1 von 2 · ZA", "Raid 2 von 2 · ZA 2"]);
            expect(store.markEventSoftresPosted).toHaveBeenCalledWith("eh-1", { channelId: "chan1", messageId: "m-new", message: "Bitte", create: true });
            expect(store.clearEventSoftresPosted).toHaveBeenCalledWith("eh-2");
            expect(store.setEventSoftresStatus).toHaveBeenCalledWith("eh-1", expect.objectContaining({ filled: 1, expected: 2, missingKey: "u2" }));
            expect(store.setEventSoftresStatus).toHaveBeenCalledWith("eh-2", expect.objectContaining({ filled: 1, expected: 1 }));
        });

        it("moves a card posted at a further raid to the first raid, editing it in place with its text", async () => {
            lists["eh-2"] = { ...SR2, postedChannelId: "chan1", postedMessageId: "m2", postedMessage: "Alt" };
            const r = await s.postSoftresCard({ eventId: "eh-1", event: { id: "eh-1", channelId: "chan1" } });
            expect(r).toMatchObject({ edited: true, group: true });
            expect(discord.postLink).not.toHaveBeenCalled();
            expect(discord.editLink).toHaveBeenCalledWith("chan1", "m2", expect.objectContaining({ message: "Alt" }));
            expect(store.markEventSoftresPosted).toHaveBeenCalledWith("eh-1", { channelId: "chan1", messageId: "m2", message: "Alt", create: true });
            expect(store.clearEventSoftresPosted).toHaveBeenCalledWith("eh-2");
        });

        it("keeps the card's text when a further raid posts without a message", async () => {
            lists["eh-1"] = { ...SR1, postedChannelId: "chan1", postedMessageId: "m1", postedMessage: "Bitte bis Mittwoch" };
            const r = await s.postSoftresCard({ eventId: "eh-2", event: { id: "eh-2", title: "ZA 2", channelId: "chan1" }, message: undefined });
            expect(r).toMatchObject({ edited: true, group: true });
            expect(discord.postLink).not.toHaveBeenCalled();
            expect(discord.editLink).toHaveBeenCalledWith("chan1", "m1", expect.objectContaining({ message: "Bitte bis Mittwoch" }));
            expect(lists["eh-1"].postedMessage).toBe("Bitte bis Mittwoch");
        });

        it("anchors the card at the first raid even when only a further raid has a list (its one block says which raid)", async () => {
            delete lists["eh-1"];
            const r = await s.postSoftresCard({ eventId: "eh-2", event: { id: "eh-2", title: "ZA 2", channelId: "chan1" }, message: "Bitte" });
            expect(r).toMatchObject({ edited: false, group: true, status: expect.objectContaining({ ok: true, expected: 1 }) });
            const [, posted] = discord.postLink.mock.calls[0];
            expect(posted).toMatchObject({ url: SR2.url, message: "Bitte" });
            expect(posted.blocks).toEqual([expect.objectContaining({
                kicker: "Raid 2 von 2 · ZA 2", title: `[Softres · Raid 2](${SR2.url})`, color: RAID_GROUP_COLORS[1],
            })]);
            expect(posted.buttons[0].toJSON()).toMatchObject({ label: "Softres Raid 2", url: SR2.url });
            expect(store.markEventSoftresPosted).toHaveBeenCalledWith("eh-1", { channelId: "chan1", messageId: "m-new", message: "Bitte", create: true });
            // a record with just the card: the job finds it, the refresh edits the card there
            expect(lists["eh-1"]).toMatchObject({ url: "", postedMessageId: "m-new" });
            lists["eh-2"] = { ...lists["eh-2"], status: { ok: true, filled: 0, expected: 1, missingKey: "u3" } };
            await s.refreshSoftresCard("eh-2");
            expect(discord.editLink).toHaveBeenCalledWith("chan1", "m-new", expect.objectContaining({ url: SR2.url, message: "Bitte" }));
            expect(await s.refreshSoftresCard("eh-1")).toBeNull();
        });

        it("keeps an old card of a further raid anchored through a new list and the raid's dissolving — no second post", async () => {
            // before the deploy: raid 2 posted a card of its own, raid 1 had no list
            delete lists["eh-1"];
            lists["eh-2"] = { ...SR2, postedChannelId: "chan1", postedMessageId: "m2", postedMessage: "Alt" };
            // raid 1 gets a list: the group card replaces raid 2's card in place, the ids move to raid 1
            lists["eh-1"] = SR1;
            await s.postSoftresCard({ eventId: "eh-1", event: { id: "eh-1", channelId: "chan1" } });
            expect(discord.editLink).toHaveBeenLastCalledWith("chan1", "m2", expect.objectContaining({ blocks: [expect.anything(), expect.anything()] }));
            expect(lists["eh-1"]).toMatchObject({ postedMessageId: "m2", url: SR1.url });
            expect(lists["eh-2"].postedMessageId).toBe("");
            // raid 2 is dissolved: raid 1 keeps the card and edits it, nothing is posted twice
            const alone2 = { id: "eh-2", title: "ZA 2" };
            eventStore.getEvent.mockImplementation((id) => (id === "eh-1" ? raw1 : alone2));
            groupEvents.mockReturnValue([raw1]);
            const r = await s.postSoftresCard({ eventId: "eh-1", event: { id: "eh-1", channelId: "chan1" } });
            expect(r).toMatchObject({ edited: true, group: false });
            expect(discord.editLink).toHaveBeenLastCalledWith("chan1", "m2", expect.objectContaining({ url: SR1.url, message: "Alt" }));
            expect(discord.postLink).not.toHaveBeenCalled();
        });

        it("moves the ids of an old card at a further raid on the job's refresh, too", async () => {
            lists["eh-2"] = { ...SR2, postedChannelId: "chan1", postedMessageId: "m2", postedMessage: "Alt" };
            await s.refreshSoftresCard("eh-2");
            expect(store.markEventSoftresPosted).toHaveBeenCalledWith("eh-1", { channelId: "chan1", messageId: "m2", message: "Alt", create: true });
            expect(store.clearEventSoftresPosted).toHaveBeenCalledWith("eh-2");
            expect(discord.editLink).toHaveBeenCalledWith("chan1", "m2", expect.objectContaining({ message: "Alt" }));
        });

        it("posts anew when the card is gone", async () => {
            lists["eh-1"] = { ...SR1, postedChannelId: "chan1", postedMessageId: "m1" };
            discord.editLink.mockRejectedValueOnce(new Error("Unknown Message"));
            await s.postSoftresCard({ eventId: "eh-1", event: { id: "eh-1", channelId: "chan1" } });
            expect(discord.postLink).toHaveBeenCalledTimes(1);
            expect(store.markEventSoftresPosted).toHaveBeenCalledWith("eh-1", expect.objectContaining({ messageId: "m-new" }));
        });

        it("refreshes the group's card once and only when a count changed", async () => {
            const known1 = { ok: true, filled: 1, expected: 2, missingKey: "u2" };
            const known2 = { ok: true, filled: 1, expected: 1, missingKey: "" };
            lists["eh-1"] = { ...SR1, postedChannelId: "chan1", postedMessageId: "m1", postedMessage: "Text", status: known1 };
            lists["eh-2"] = { ...SR2, status: known2 };
            expect(await s.refreshSoftresCard("eh-2")).toMatchObject({ ok: true, filled: 1 });
            expect(discord.editLink).not.toHaveBeenCalled();
            lists["eh-2"] = { ...SR2, status: { ...known2, filled: 0, missingKey: "u3" } };
            await s.refreshSoftresCard("eh-2");
            expect(discord.editLink).toHaveBeenCalledTimes(1);
            expect(discord.editLink).toHaveBeenCalledWith("chan1", "m1", expect.objectContaining({ message: "Text" }));
            // the edit carries every block again: it replaces the card, it does not add to it
            expect(discord.editLink.mock.calls[0][2].blocks.map((b) => b.kicker)).toEqual(["Raid 1 von 2 · ZA", "Raid 2 von 2 · ZA 2"]);
        });

        it("takes the status a click read already, and does nothing without a posted card", async () => {
            lists["eh-1"] = { ...SR1, postedChannelId: "chan1", postedMessageId: "m1" };
            const given = { ok: true, filled: 1, expected: 1, missingKey: "", checkedAt: 1 };
            expect(await s.refreshSoftresCard("eh-2", { status: given })).toBe(given);
            expect(softres.fetchRaid).toHaveBeenCalledTimes(1);
            lists["eh-1"] = SR1;
            discord.editLink.mockClear();
            expect(await s.refreshSoftresCard("eh-2")).toBeNull();
            expect(discord.editLink).not.toHaveBeenCalled();
        });

        it("does not throw when Discord refuses the edit", async () => {
            lists["eh-1"] = { ...SR1, postedChannelId: "chan1", postedMessageId: "m1" };
            discord.editLink.mockRejectedValueOnce(new Error("Missing Access"));
            await expect(s.refreshSoftresCard("eh-1")).resolves.toMatchObject({ ok: true });
            expect(store.setEventSoftresStatus).not.toHaveBeenCalled();
        });

        it("sweeps a group's card once, with one edit", async () => {
            const soon = Math.floor(Date.now() / 1000) + 600;
            getStoredEvent.mockImplementation((id) => ({ id, title: id, startTime: soon, signUps: [] }));
            // an old state: both raids still hold a card of their own
            lists["eh-1"] = { ...SR1, postedChannelId: "chan1", postedMessageId: "m1" };
            lists["eh-2"] = { ...SR2, postedChannelId: "chan1", postedMessageId: "m2" };
            store.listEventSoftres.mockReturnValue([lists["eh-1"], lists["eh-2"]]);
            expect(await s.sweep()).toBe(1);
            expect(discord.editLink).toHaveBeenCalledTimes(1);
            expect(softres.fetchRaid).toHaveBeenCalledTimes(2);
        });

        it("sweeps the card of a first raid without a list of its own", async () => {
            const soon = Math.floor(Date.now() / 1000) + 600;
            getStoredEvent.mockImplementation((id) => ({ id, title: id, startTime: soon, signUps: [] }));
            lists["eh-1"] = { eventId: "eh-1", url: "", postedChannelId: "chan1", postedMessageId: "m1" };
            store.listEventSoftres.mockReturnValue([lists["eh-1"], lists["eh-2"]]);
            expect(await s.sweep()).toBe(1);
            expect(discord.editLink).toHaveBeenCalledWith("chan1", "m1", expect.objectContaining({ url: SR2.url }));
            expect(softres.fetchRaid).toHaveBeenCalledTimes(1);
        });
    });

    describe("the job", () => {
        const now = 1800000000;
        const card = (eventId) => ({ eventId, raidId: "r", url: "u", postedChannelId: "c", postedMessageId: "m" });

        it("takes the posted cards of raids from 2 h ago to 7 days ahead", () => {
            store.listEventSoftres.mockReturnValue([card("soon"), card("past"), card("far"), card("old"), { ...card("unposted"), postedMessageId: "" }]);
            const starts = { soon: now + 3600, past: now - 3600, far: now + 8 * 86400, old: now - 3 * 3600, unposted: now };
            getStoredEvent.mockImplementation((id) => ({ id, startTime: starts[id] }));
            expect(s.cardsInWindow(now).map((c) => c.eventId)).toEqual(["soon", "past"]);
            // a group's first raid holding just the card (no list of its own) counts too
            store.listEventSoftres.mockReturnValue([{ ...card("soon"), url: "" }]);
            expect(s.cardsInWindow(now).map((c) => c.eventId)).toEqual(["soon"]);
        });

        it("sweeps the cards one by one and counts the edits", async () => {
            store.listEventSoftres.mockReturnValue([card("eh-a")]);
            store.getEventSoftres.mockReturnValue(card("eh-a"));
            getStoredEvent.mockReturnValue({ id: "eh-a", startTime: Math.floor(Date.now() / 1000) + 600, signUps: [signup("u1", "Alpha")] });
            softres.fetchRaid.mockResolvedValue(raid([]));
            expect(await s.sweep()).toBe(1);
            expect(discord.editLink).toHaveBeenCalledTimes(1);
        });

        it("starts once and stops again", () => {
            jest.useFakeTimers();
            try {
                const a = s.startSoftresStatus({ intervalMs: 1000, firstDelayMs: 10 });
                expect(s.startSoftresStatus()).toBe(a);
                s.stopSoftresStatus();
                expect(jest.getTimerCount()).toBe(0);
            } finally {
                s.stopSoftresStatus();
                jest.useRealTimers();
            }
        });
    });
});
