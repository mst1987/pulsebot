// The public event page (#308). Its whole point is that it is reachable without
// a login, so the tests that matter are the ones that hold the line on what may
// leave: the payload is checked against VIEW_KEYS, and the rendered HTML is
// searched for every personal thing a signup carries — user ids, comments,
// wishes, "kann auch mit", the profile and a setup draft.
jest.mock("../../../src/stores/events/eventStore", () => ({ getEvent: jest.fn(), setEventMessage: jest.fn(), listEvents: jest.fn(() => []) }));
jest.mock("../../../src/stores/events/signupStore", () => ({ listSignups: jest.fn(() => []), onSignupsChanged: jest.fn() }));
jest.mock("../../../src/services/discord/discord", () => ({ getClient: jest.fn(() => null) }));
// The server language: English here (the old assertions), German where a test says so.
jest.mock("../../../src/services/discord/botLanguage", () => {
    const mocked = { ...jest.requireActual("../../../src/services/discord/botLanguage"), serverLang: jest.fn(() => "en") };
    // no category language in these tests: an event writes in the (mocked) server language
    mocked.eventLang = jest.fn(() => mocked.serverLang());
    return mocked;
});

// PuG or guild raid (#908): the category's signup rule, a guild raid unless a test says so.
jest.mock("../../../src/services/signups/signupAccess", () => ({
    ...jest.requireActual("../../../src/services/signups/signupAccess"),
    openToAll: jest.fn(() => false),
}));

const eventStore = require("../../../src/stores/events/eventStore");
const signupAccess = require("../../../src/services/signups/signupAccess");
const signupStore = require("../../../src/stores/events/signupStore");
const page = require("../../../src/web/pages/eventPublicPage");
const botLanguage = require("../../../src/services/discord/botLanguage");

const { VIEW_KEYS, renderEventPage } = page;
// View and page in English unless a test passes another language (German is their default).
const publicEventView = (e, list, opts = {}) => page.publicEventView(e, list, { lang: "en", ...opts });
const renderPublicEventPage = (view, opts = {}) => page.renderPublicEventPage(view, { lang: "en", ...opts });
const { ownEvent } = require("../../factories/events");

const NOW = Date.UTC(2026, 8, 20, 12, 0);
const START = Math.floor(Date.UTC(2026, 8, 24, 17, 30) / 1000);

// The three user ids the tests hunt for in the output.
const IDS = { brokk: "111111111111111111", zibbo: "222222222222222222", kael: "333333333333333333" };

const event = (over = {}) => ownEvent({
    id: "eh-1",
    guildId: "999999999999999999",
    channelId: "888888888888888888",
    title: "SSC + TK",
    description: "Invite 19:15",
    startTime: START,
    durationMinutes: 180,
    signupDeadline: START - 86400,
    instanceIds: ["ssc"],
    size: 25,
    composition: { tank: 2, healer: 6, melee: 0, ranged: 0 },
    status: "active",
    signupsClosed: false,
    ...over,
});

const su = (userId, character, spec, role, status = "signed", over = {}) => ({
    userId,
    character,
    spec,
    role,
    status,
    characters: [{ character, spec, role, status: status === "absence" ? undefined : status }],
    // everything below must never reach the page
    comment: "komme 20:30, Frau ist krank",
    canAlso: ["healer"],
    at: 1,
    ...over,
});

const signups = () => [
    su(IDS.brokk, "Brokk", "Warrior-Protection", "tank"),
    su(IDS.zibbo, "Zibbo", "Priest-Holy", "healer"),
    su(IDS.kael, "Kael", "Mage-Fire", "ranged", "bench"),
];

/** Every key name the payload uses, at every level. */
function keysOf(value, out = new Set()) {
    if (Array.isArray(value)) {
        for (const v of value) keysOf(v, out);
        return out;
    }
    if (value && typeof value === "object") {
        for (const [k, v] of Object.entries(value)) {
            out.add(k);
            keysOf(v, out);
        }
    }
    return out;
}

describe("web/pages/eventPublicPage", () => {
    describe("publicEventView", () => {
        it("carries nothing but the allowed fields", () => {
            const view = publicEventView(event(), signups(), { now: NOW });
            const unknown = [...keysOf(view)].filter((k) => !VIEW_KEYS.includes(k));
            expect(unknown).toEqual([]);
        });

        it("names the raid, the times and the counts", () => {
            const view = publicEventView(event(), signups(), { now: NOW });
            expect(view.title).toBe("SSC + TK");
            expect(view.startTime).toBe(START);
            expect(view.endTime).toBe(START + 3 * 3600);
            expect(view.size).toBe(25);
            expect(view.raids.map((r) => r.id)).toEqual(["ssc"]);
            expect(view.counts).toEqual({ attending: 2, accounts: 2, tank: 1, healer: 1, dps: 0, tentative: 0, bench: 1, absence: 0 });
            expect(view.icsUrl).toBe("/r/cal/eh-1.ics");
            expect(view.phase).toBe("open");
        });

        it("counts the single Discord accounts against the seats — overbooked or not (#520)", () => {
            const many = Array.from({ length: 27 }, (_, i) => su(`u${i}`, `Raider${i}`, "Warrior-Fury", "melee", i % 4 ? "signed" : "late"));
            const view = publicEventView(event(), [...many, su("x", "Maybe", "Mage-Fire", "ranged", "tentative")], { now: NOW });
            expect(view.counts.accounts).toBe(27);
            const html = renderPublicEventPage(view);
            // one number, never "of 25" (#908 rework): the seats are no promise
            expect(html).toMatch(/<b>27<\/b> signed up/);
            expect(html).not.toMatch(/of 25|25 \/ 25|\(\+2\)/);
        });

        it("groups the signups by class, with the character and the spec and nothing else", () => {
            const view = publicEventView(event(), signups(), { now: NOW });
            expect(view.classes.map((c) => c.id)).toEqual(["Warrior", "Priest"]);
            expect(view.classes[0].members).toEqual([
                { character: "Brokk", spec: "Warrior-Protection", specLabel: "Protection", specIcon: "ability_warrior_defensivestance", role: "tank" },
            ]);
            // the bench is its own block, not a class one
            expect(view.other.map((o) => [o.id, o.members.map((m) => m.character)])).toEqual([["bench", ["Kael"]]]);
        });

        it("keeps a spec the rule set no longer knows instead of dropping the raider", () => {
            const view = publicEventView(event(), [su(IDS.brokk, "Brokk", "Warrior-Gladiator", "melee")], { now: NOW });
            const rest = view.classes.find((c) => c.label === "Other");
            expect(rest.members.map((m) => m.character)).toEqual(["Brokk"]);
        });

        it("shows the approved setup and never a draft", () => {
            const approved = {
                approvedAt: 1700000000000,
                groups: [{ index: 1, slots: [{ userId: IDS.brokk, character: "Brokk", spec: "Warrior-Protection", role: "tank", reasons: ["War zuletzt auf der Bank"], locked: true }] }],
                bench: [{ userId: IDS.kael, character: "Kael", spec: "Mage-Fire", role: "ranged", reasons: ["Raid voll"] }],
            };
            const withDraft = publicEventView(event({ setup: { status: "draft", groups: approved.groups, bench: [] } }), signups(), { now: NOW });
            expect(withDraft.setup).toBe(null);

            // #517: the bench only once the orga posted it with the setup
            expect(publicEventView(event({ setup: { status: "approved", approved } }), signups(), { now: NOW }).setup.bench).toEqual([]);
            const view = publicEventView(event({ setup: { status: "approved", approved }, setupPost: { bench: true } }), signups(), { now: NOW });
            expect(view.setup.groups).toEqual([{ index: 1, members: [{ character: "Brokk", spec: "Warrior-Protection", specLabel: "Protection", specIcon: "ability_warrior_defensivestance", role: "tank" }] }]);
            expect(view.setup.bench.map((b) => b.character)).toEqual(["Kael"]);
            expect(JSON.stringify(view.setup)).not.toContain("War zuletzt");
            expect(JSON.stringify(view.setup)).not.toContain(IDS.brokk);
        });

        it("says when the event is cancelled or its signup closed", () => {
            const cancelled = publicEventView(event({ status: "cancelled", cancel: { reason: "Zu wenige Heiler" } }), signups(), { now: NOW });
            expect(cancelled.status).toBe("cancelled");
            expect(cancelled.phase).toBe("cancelled");
            expect(cancelled.cancelReason).toBe("Zu wenige Heiler");

            const closed = publicEventView(event({ signupsClosed: true }), signups(), { now: NOW });
            expect(closed.phase).toBe("closed");
            expect(closed.signupsClosed).toBe(true);
        });

        it("is null without an event", () => {
            expect(publicEventView(null, [])).toBe(null);
            expect(publicEventView({}, [])).toBe(null);
        });
    });

    describe("nothing personal leaves the page", () => {
        const full = () => event({
            leaderId: IDS.brokk,
            setup: {
                status: "approved",
                approved: {
                    approvedAt: 1,
                    groups: [{ index: 1, slots: [{ userId: IDS.brokk, character: "Brokk", spec: "Warrior-Protection", role: "tank", reasons: ["Wunsch erfüllt: mit Zibbo (gegenseitig)"] }] }],
                    bench: [],
                },
                // a draft sitting next to the approval must not leak either
                groups: [{ index: 1, slots: [{ userId: IDS.kael, character: "GeheimerEntwurf", spec: "Mage-Fire", role: "ranged" }] }],
            },
        });
        const list = () => [
            ...signups(),
            su(IDS.brokk, "Brokk", "Warrior-Protection", "tank", "signed", {
                canAlso: ["healer"],
                comment: "komme 20:30",
                characters: [
                    { character: "Brokk", spec: "Warrior-Protection", role: "tank", status: "signed" },
                    { character: "Brokkheal", spec: "Priest-Holy", role: "healer", status: "signed" },
                ],
            }),
        ];

        it("neither the payload nor the HTML names a user id, a comment, a wish or a draft", () => {
            const view = publicEventView(full(), list(), { now: NOW });
            const html = renderPublicEventPage(view);
            for (const text of [JSON.stringify(view), html]) {
                for (const id of Object.values(IDS)) expect(text).not.toContain(id);
                expect(text).not.toContain("komme 20:30");
                expect(text).not.toContain("Wunsch");
                expect(text).not.toContain("GeheimerEntwurf");
                expect(text.toLowerCase()).not.toContain("canalso");
                expect(text).not.toContain("kann auch");
            }
        });

        it("carries no Discord link at all — a link is an id, and a visitor need not be on the server", () => {
            const html = renderPublicEventPage(publicEventView(full(), list(), { now: NOW }));
            expect(html).not.toContain("discord.com/channels");
            expect(html).not.toContain("999999999999999999");
            expect(html).not.toContain("888888888888888888");
        });

        it("lists the alternate characters a raider named — they are on the roster, not a secret", () => {
            // "kann auch mit" is the wording and the profile's business; the characters
            // themselves stand in the channel's message too, so they stand here.
            const html = renderPublicEventPage(publicEventView(full(), list(), { now: NOW }));
            expect(html).toContain("Brokkheal");
        });
    });

    describe("renderPublicEventPage", () => {
        it("renders a whole page with the raid, the roster and both links", () => {
            const html = renderPublicEventPage(publicEventView(event(), signups(), { now: NOW }));
            expect(html.startsWith("<!DOCTYPE html>")).toBe(true);
            expect(html).toContain("SSC + TK");
            expect(html).toContain("Brokk");
            expect(html).toContain("/r/cal/eh-1.ics");
            expect(html).toContain("/auth/login?returnTo=%2Fe%2Feh-1");
            expect(html).toContain("Add to calendar");
        });

        it("speaks German by default — the server language", () => {
            const view = page.publicEventView(event({ setupPost: { bench: true } }), signups(), { now: NOW });
            const html = page.renderPublicEventPage(view);
            expect(html).toMatch(/<html lang="de"( data-version="[a-z]+")?>/);
            expect(html).toMatch(/Do\.?, 24\. Sept?\.? 2026, 19:30/);
            expect(html).toContain("bis 22:30 Serverzeit");
            expect(html).toContain("25er");
            for (const word of ["<b>2</b> angemeldet", "Anmeldeschluss", "Priester", "Krieger", "Anmeldungen", "Zum Kalender hinzufügen", "Mit Discord anmelden", "Gilden-Raid", "Tanks 1/2"]) {
                expect(html).toContain(word);
            }
            for (const english of ["signed up", "Signup deadline", "Add to calendar", "server time"]) expect(html).not.toContain(english);
            expect(page.renderPublicEventPage(page.publicEventView(event(), [], { now: NOW }))).toContain("Noch niemand angemeldet.");
        });

        it("renders the page from the stores in the server language", () => {
            eventStore.getEvent.mockReturnValue(event());
            botLanguage.serverLang.mockReturnValueOnce("de");
            expect(renderEventPage("eh-1", { now: NOW })).toContain("Zum Kalender hinzufügen");
        });

        it("is in English with the times written out in server time (no Discord timestamps on the web)", () => {
            const html = renderPublicEventPage(publicEventView(event(), signups(), { now: NOW }));
            expect(html).toMatch(/<html lang="en"( data-version="[a-z]+")?>/);
            // 17:30 UTC on 24 Sep 2026 is 19:30 in Berlin; the end three hours later
            expect(html).toContain("Thu 24 Sep 2026, 19:30");
            expect(html).toContain("until 22:30 server time");
            expect(html).toContain("Wed 23 Sep 2026, 19:30");
            expect(html).toContain("25-man");
            for (const word of ["<b>2</b> signed up", "Signup deadline", "Priest", "Warrior", "Reserve", "Signups", "Healers 1/6", "DPS 0/17"]) expect(html).toContain(word);
            for (const german of ["Angemeldet", "Anmeldeschluss", "Priester", "Krieger", "Ersatz", " Uhr", "Termin"]) expect(html).not.toContain(german);
            expect(html).not.toContain("<t:");
        });

        it("shows no end at all when the raid has no duration (#305: optional, no invented end)", () => {
            const view = publicEventView(event({ durationMinutes: null }), signups(), { now: NOW });
            expect(view.endTime).toBe(0);
            expect(view.durationMinutes).toBeNull();
            const html = renderPublicEventPage(view);
            expect(html).toContain("Thu 24 Sep 2026, 19:30");
            expect(html).not.toContain("until ");
            expect(html).toContain("server time");
        });

        it("escapes a character name instead of letting it write HTML", () => {
            const html = renderPublicEventPage(publicEventView(event(), [su(IDS.brokk, "<img src=x onerror=alert(1)>", "Mage-Fire", "ranged")], { now: NOW }));
            expect(html).not.toContain("<img src=x");
            expect(html).toContain("&lt;img src=x");
        });

        it("says so when nobody signed up", () => {
            expect(renderPublicEventPage(publicEventView(event(), [], { now: NOW }))).toContain("Nobody has signed up yet");
        });
    });

    describe("PuG raids, the seats and the sign-up button (#908)", () => {
        const many = (n, status = "signed") => Array.from({ length: n }, (_, i) => su(`u${i}`, `Raider${i}`, "Warrior-Fury", "melee", status));
        const html = (over, list, opts) => renderPublicEventPage(publicEventView(event(over), list || signups(), { now: NOW, ...(opts || {}) }));
        const render = (view, opts) => renderPublicEventPage(view, opts);

        it("names a PuG raid and a guild raid in the bar", () => {
            expect(html({}, null, { pug: true })).toContain("PuG raid");
            expect(html({}, null, {})).toContain("Guild raid");
            expect(publicEventView(event(), signups(), { now: NOW, pug: true }).pug).toBe(true);
        });

        it("names the leader by the character of their own signup, never by the account", () => {
            const view = publicEventView(event({ leaderId: IDS.brokk }), signups(), { now: NOW });
            expect(view.leader).toBe("Brokk");
            const out = render(view);
            expect(out).toContain("Leader <b>Brokk</b>");
            expect(out).not.toContain(IDS.brokk);
            // a leader without a signup of their own: no name at all
            expect(publicEventView(event({ leaderId: "444444444444444444" }), signups(), { now: NOW }).leader).toBe("");
        });

        it("logged out: the Discord login coming back to this page", () => {
            const out = render(publicEventView(event(), signups(), { now: NOW }));
            expect(out).toContain("href=\"/auth/login?returnTo=%2Fe%2Feh-1\"");
            expect(out).toContain("Sign up with Discord");
            expect(out).not.toContain("href=\"/signups?event=eh-1\"");
        });

        it("logged in: straight to the signup in the menu", () => {
            const out = render(publicEventView(event(), signups(), { now: NOW }), { viewer: { loggedIn: true, isMember: null } });
            expect(out).toContain("href=\"/signups?event=eh-1\"");
            expect(out).not.toContain("/auth/login");
            expect(out).toMatch(/>Sign up</);
        });

        it("the raid's orga gets a link into the setup editor, nobody else", () => {
            const view = publicEventView(event(), signups(), { now: NOW });
            const link = "href=\"/raids/detail?event=eh-1&amp;tab=setup\"";
            const orga = render(view, { viewer: { loggedIn: true, isMember: null, canEditSetup: true } });
            expect(orga).toContain(link);
            expect(orga).toContain(">Edit setup</a>");
            expect(render(view, { viewer: { loggedIn: true, isMember: null } })).not.toContain(link);
            expect(render(view)).not.toContain("Edit setup");
            // German by default
            expect(render(view, { lang: "de", viewer: { loggedIn: true, canEditSetup: true } })).toContain(">Setup bearbeiten</a>");
        });

        it("offers no sign-up once the raid is cancelled, closed or past its deadline", () => {
            for (const over of [{ status: "cancelled" }, { signupsClosed: true }, { signupDeadline: Math.floor(NOW / 1000) - 60 }]) {
                const out = html(over);
                expect(out).not.toContain("class=\"ev-go\"");
                expect(out).toContain("Add to calendar");
            }
            expect(html({ status: "cancelled", cancel: { reason: "Zu wenige Heiler" } })).toContain("<b>Cancelled.</b> Zu wenige Heiler");
        });

        it("a full raid says what a new signup gets, by overflow mode", () => {
            const full = many(25);
            const refuse = publicEventView(event({ overflow: "refuse" }), full, { now: NOW });
            expect(refuse.full).toBe(true);
            expect(render(refuse)).toContain("The raid is full – no new signups.");
            expect(render(refuse)).not.toContain("class=\"ev-go\"");

            const waitlist = render(publicEventView(event({ overflow: "waitlist" }), full, { now: NOW }));
            expect(waitlist).toContain("new signups go to the waiting list");
            expect(waitlist).toContain("class=\"ev-go\"");

            // no limit: never full, no note, the button stays
            const noneView = publicEventView(event({ overflow: "none" }), full, { now: NOW });
            expect(noneView.full).toBe(false);
            const none = render(noneView);
            expect(none).not.toContain("The raid is full");
            expect(none).not.toContain("the leader decides");
            expect(none).toContain("class=\"ev-go\"");

            expect(publicEventView(event(), many(24), { now: NOW }).full).toBe(false);
        });

        it("a PuG raid with an invite shows the way onto the server — as a button when the viewer is not on it", () => {
            const view = publicEventView(event(), signups(), { now: NOW, pug: true });
            const invite = "https://discord.gg/abcdef";
            const notMember = render(view, { viewer: { loggedIn: true, isMember: false }, inviteUrl: invite });
            expect(notMember).toContain("To sign up you need to be on the PuG server first.");
            expect(notMember).toMatch(/class="ev-ghost" href="https:\/\/discord\.gg\/abcdef"/);

            const unknown = render(view, { inviteUrl: invite });
            expect(unknown).toContain("Not on the PuG server yet?");
            expect(unknown).not.toContain("class=\"ev-ghost\"");

            expect(render(view, { viewer: { loggedIn: true, isMember: true }, inviteUrl: invite })).not.toContain(invite);
            // no invite yet (#905), or a guild raid: no join at all
            expect(render(view)).not.toContain("PuG server");
            const guild = publicEventView(event(), signups(), { now: NOW });
            expect(render(guild, { inviteUrl: invite })).not.toContain(invite);
        });

        it("sets role targets only outside a raid group", () => {
            expect(publicEventView(event(), signups(), { now: NOW }).targets).toEqual({ tank: 2, healer: 6, dps: 17 });
            expect(publicEventView(event({ composition: {} }), signups(), { now: NOW }).targets).toBe(null);
            // the same raid with targets, but in a group: its seats are shared, no targets
            const group = { id: "eh-1", primaryId: "eh-1", count: 2, places: 50, raids: [{ id: "eh-1", title: "SSC + TK", index: 1 }, { id: "eh-2", title: "SSC 2", index: 2 }] };
            const grouped = publicEventView(event({ raidGroupId: "eh-1", raidGroupIndex: 1 }), signups(), { now: NOW, group });
            expect(grouped.targets).toBe(null);
            expect(renderPublicEventPage(grouped)).toContain("1 Tank");
        });

        it("counts single roles in the singular", () => {
            const out = renderPublicEventPage(publicEventView(event({ composition: {} }), signups(), { now: NOW }));
            expect(out).toContain("<span>1 Tank</span>");
            expect(out).toContain("<span>1 Healer</span>");
            expect(out).toContain("<span>0 DPS</span>");
            const de = page.renderPublicEventPage(page.publicEventView(event({ composition: {} }), [...signups(), su("u9", "Tank2", "Warrior-Protection", "tank")], { now: NOW }));
            expect(de).toContain("<span>2 Tanks</span>");
            expect(de).toContain("<span>1 Heiler</span>");
        });

        it("names the category in the bar, the kind of raid without one", () => {
            const out = html({}, null, { pug: true, category: "PUG Raids TBC" });
            expect(out).toMatch(/PUG Raids TBC<span class="sep">›<\/span><b>/);
            expect(out).not.toContain("PuG raid");
            expect(html({}, null, { pug: true })).toContain("PuG raid");
        });

        it("labels the theme switch in the page language", () => {
            expect(html()).toContain("aria-label=\"Toggle theme\"");
            expect(page.renderPublicEventPage(page.publicEventView(event(), signups(), { now: NOW }))).toContain("aria-label=\"Design umschalten\"");
        });

        describe("a viewer who is signed up already", () => {
            const own = { character: "Brokk", specLabel: "Protection" };

            it("says as whom and offers to change it, instead of a new signup", () => {
                const out = render(publicEventView(event(), signups(), { now: NOW }), { viewer: { loggedIn: true, isMember: null, own } });
                expect(out).toContain("You are signed up as Brokk (Protection)");
                expect(out).toMatch(/class="ev-go" href="\/signups\?event=eh-1">Change signup</);
                expect(out).not.toMatch(/>Sign up</);
            });

            it("keeps the change even when a full raid refuses new signups", () => {
                const view = publicEventView(event({ overflow: "refuse" }), many(25), { now: NOW });
                const out = render(view, { viewer: { loggedIn: true, isMember: null, own } });
                expect(out).toContain("The raid is full – no new signups.");
                expect(out).toContain("Change signup");
            });

            it("still names the signup once the raid is cancelled or running, without the change", () => {
                for (const over of [{ status: "cancelled" }, { startTime: Math.floor(NOW / 1000) - 600 }]) {
                    const out = render(publicEventView(event(over), signups(), { now: NOW }), { viewer: { loggedIn: true, own } });
                    expect(out).toContain("You are signed up as Brokk");
                    expect(out).not.toContain("class=\"ev-go\"");
                }
            });

            it("ownSignupOf names the first character, never a sign-off, and nothing without an id", () => {
                const list = [...signups(), su("u7", "Gone", "Mage-Fire", "ranged", "absence")];
                expect(page.ownSignupOf(event(), list, IDS.brokk, "en")).toEqual({ character: "Brokk", specLabel: "Protection" });
                expect(page.ownSignupOf(event(), list, "u7", "en")).toBe(null);
                expect(page.ownSignupOf(event(), list, "", "en")).toBe(null);
                expect(page.ownSignupOf(event(), list, "nobody", "en")).toBe(null);
            });

            it("renderEventPage finds the signup by the viewer's id and never writes the id", () => {
                eventStore.getEvent.mockReturnValue(event());
                signupStore.listSignups.mockReturnValue(signups());
                const out = renderEventPage("eh-1", { now: NOW, viewer: { loggedIn: true, isMember: null, userId: IDS.zibbo } });
                expect(out).toContain("You are signed up as Zibbo (Holy)");
                for (const id of Object.values(IDS)) expect(out).not.toContain(id);
            });
        });

        it("in a raid group the first raid decides: closed there, no signup on the second raid", () => {
            const first = event({ id: "eh-1", raidGroupId: "eh-1", raidGroupIndex: 1, signupsClosed: true });
            const second = event({ id: "eh-2", title: "SSC 2", raidGroupId: "eh-1", raidGroupIndex: 2, signupsClosed: false });
            eventStore.getEvent.mockImplementation((id) => ({ "eh-1": first, "eh-2": second })[id] || null);
            eventStore.listEvents.mockReturnValue([first, second]);
            signupStore.listSignups.mockReturnValue(signups());
            const out = renderEventPage("eh-2", { now: NOW, viewer: { loggedIn: true, isMember: null, userId: "" } });
            expect(signupStore.listSignups).toHaveBeenCalledWith("eh-1");
            expect(out).toContain("SSC 2");
            expect(out).not.toContain("class=\"ev-go\"");
            expect(out).not.toContain("/signups?event=");
            eventStore.getEvent.mockReset();
            eventStore.listEvents.mockReturnValue([]);
        });

        it("speaks German on the new parts too", () => {
            const view = page.publicEventView(event({ overflow: "refuse", leaderId: "u0" }), many(25), { now: NOW, pug: true });
            const de = page.renderPublicEventPage(view, { inviteUrl: "https://discord.gg/x" });
            for (const word of ["PuG-Raid", "Raidleitung <b>Raider0</b>", "Der Raid ist voll – keine neuen Anmeldungen.", "<b>25</b> angemeldet"]) {
                expect(de).toContain(word);
            }
        });

        it("renderEventPage asks the category whether it is a PuG raid and passes the viewer through", () => {
            eventStore.getEvent.mockReturnValue(event({ categoryId: "cat-pug" }));
            signupStore.listSignups.mockReturnValue(signups());
            signupAccess.openToAll.mockReturnValueOnce(true);
            const out = renderEventPage("eh-1", { now: NOW, viewer: { loggedIn: true, isMember: null } });
            // the event's own version decides (versionOfEvent)
            expect(signupAccess.openToAll).toHaveBeenCalledWith("cat-pug", expect.objectContaining({ versionId: "tbc", config: expect.any(Object) }));
            expect(out).toContain("PuG raid");
            expect(out).toContain("href=\"/signups?event=eh-1\"");
        });
    });

    describe("renderEventPage", () => {
        it("reads the stores and renders the page", () => {
            eventStore.getEvent.mockReturnValue(event());
            signupStore.listSignups.mockReturnValue(signups());
            const html = renderEventPage("eh-1", { now: NOW });
            expect(eventStore.getEvent).toHaveBeenCalledWith("eh-1");
            expect(html).toContain("SSC + TK");
        });

        it("is null for an unknown event, so the route can 404", () => {
            eventStore.getEvent.mockReturnValue(null);
            expect(renderEventPage("eh-nope")).toBe(null);
        });
    });
});
