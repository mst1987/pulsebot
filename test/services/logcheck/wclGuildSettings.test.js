// The WCL guild list of a server (#922): its final shape, the identity of an
// entry, and that a settings PATCH never writes the job's fields.

// the v2 client, faked: answers per site what mockV2Answers holds (no network)
const mockV2Answers = {};
const mockV2Sites = [];
// one entry per client built (= one token fetch per client), and the lastError a site sets
const mockV2Instances = [];
const mockV2Errors = {};
jest.mock("../../../src/classes/warcraftlogsV2", () => class FakeV2 {
    constructor(opts = {}) {
        this.configured = Boolean(opts.clientId && opts.clientSecret);
        this.site = opts.site;
        this.lastError = null;
        mockV2Instances.push(opts.site);
    }
    isConfigured() {
        return this.configured;
    }
    async query(q, variables) {
        mockV2Sites.push({ site: this.site, query: q, variables });
        this.lastError = mockV2Errors[this.site] || null;
        const a = mockV2Answers[this.site];
        if (typeof a === "function") return a(variables);
        return a === undefined ? null : a;
    }
});
const mockWarn = jest.fn();
jest.mock("../../../src/logger", () => ({ child: () => ({ warn: (...a) => mockWarn(...a), info: jest.fn(), error: jest.fn(), debug: jest.fn() }) }));

const {
    INTERVALS, DEFAULT_INTERVAL, REGIONS, entryKey, normalizeWclGuilds, wclGuildsOf, allWclGuilds, wclGuildsFromBody,
    parseWclGuildLink, resolveWclGuildId, resolveWclGuildLinks, MAX_ID_LINKS, WclGuildLinkError,
} = require("../../../src/services/logcheck/wclGuildSettings");

// the answer WCL v2 gave on prod for guild 840304 (15.12.2026, www and forever alike)
const PULSE_PUG = { guildData: { guild: { id: 840304, name: "Pulse PUG", server: { slug: "normal", name: "Normal", region: { slug: "EU" } } } } };
const V2 = { warcraftlogsV2: { clientId: "id", clientSecret: "pw" } };

// the WCL site per version, as Einstellungen -> Spielversion could hold it
const site = (sub) => `https://${sub}.warcraftlogs.com/character/{region}/{realm}/{char}`;
const SITES = { versionSettings: { tbc: { wclUrlTemplate: site("fresh") }, classic: { wclUrlTemplate: site("vanilla") }, forever: { wclUrlTemplate: site("forever") } } };

const entry = (over = {}) => ({ versionId: "tbc", guildName: "Pulse", realm: "Thunderstrike", region: "EU", interval: 60, ...over });

describe("services/logcheck/wclGuildSettings (#922)", () => {
    beforeEach(() => {
        for (const k of Object.keys(mockV2Answers)) delete mockV2Answers[k];
        for (const k of Object.keys(mockV2Errors)) delete mockV2Errors[k];
        mockV2Sites.length = 0;
        mockV2Instances.length = 0;
        mockWarn.mockClear();
    });

    it("offers off, 15/30/60 minutes and 3/6/24 hours, 60 by default, the WCL regions", () => {
        expect(INTERVALS).toEqual([0, 15, 30, 60, 180, 360, 1440]);
        expect(DEFAULT_INTERVAL).toBe(60);
        expect(REGIONS).toEqual(["EU", "US", "KR", "TW", "CN"]);
    });

    describe("entryKey", () => {
        it("is version, guild, realm and region, case-blind on the names", () => {
            expect(entryKey(entry())).toBe("tbc|pulse|thunderstrike|EU");
            expect(entryKey(entry({ guildName: " PULSE ", realm: "thunderstrike", region: "eu" }))).toBe("tbc|pulse|thunderstrike|EU");
        });

        it("defaults the region to EU and copes with nothing", () => {
            expect(entryKey(entry({ region: "" }))).toBe("tbc|pulse|thunderstrike|EU");
            expect(entryKey(null)).toBe("|||EU");
        });
    });

    describe("normalizeWclGuilds", () => {
        it("trims, upper-cases the region and keeps the job's fields", () => {
            const out = normalizeWclGuilds([{
                ...entry({ guildName: " Pulse ", realm: " Thunderstrike ", region: "us" }),
                lastRunAt: 123, lastSuccessAt: 120, lastResult: { found: 2.7, error: "", at: 123 },
            }]);
            expect(out).toEqual([{
                versionId: "tbc", guildName: "Pulse", realm: "Thunderstrike", region: "US", interval: 60, fallbackChannelId: "",
                lastRunAt: 123, lastSuccessAt: 120, lastResult: { found: 2, error: "", at: 123, posted: 0, postError: "" },
            }]);
        });

        it("drops entries without guild, realm or a known version, and non-objects", () => {
            expect(normalizeWclGuilds([
                entry({ guildName: "" }), entry({ realm: " " }), entry({ versionId: "nope" }), null, "x", [1],
            ])).toEqual([]);
            expect(normalizeWclGuilds("not a list")).toEqual([]);
        });

        it("an unknown interval becomes the default, an unknown region EU, 0 stays off", () => {
            const [a, b] = normalizeWclGuilds([entry({ interval: 7, region: "Mars" }), entry({ versionId: "classic", interval: 0 })]);
            expect(a).toMatchObject({ interval: 60, region: "EU" });
            expect(b).toMatchObject({ interval: 0 });
        });

        it("keeps one entry per key (the first)", () => {
            const out = normalizeWclGuilds([entry({ interval: 15 }), entry({ guildName: "pulse", interval: 30 })]);
            expect(out).toHaveLength(1);
            expect(out[0].interval).toBe(15);
        });

        it("caps the names and the error text", () => {
            const [e] = normalizeWclGuilds([{ ...entry({ guildName: "g".repeat(80) }), lastResult: { error: "e".repeat(400) } }]);
            expect(e.guildName).toHaveLength(64);
            expect(e.lastResult.error).toHaveLength(300);
            expect(normalizeWclGuilds([{ ...entry(), lastResult: [] }])[0].lastResult).toBeNull();
        });

        it("keeps a fallback channel only as a Discord id, and the post result capped", () => {
            const [e] = normalizeWclGuilds([{ ...entry(), fallbackChannelId: " 123456789012345678 ", lastResult: { found: 1, posted: 2.9, postError: "p".repeat(400) } }]);
            expect(e.fallbackChannelId).toBe("123456789012345678");
            expect(e.lastResult).toMatchObject({ posted: 2 });
            expect(e.lastResult.postError).toHaveLength(300);
            expect(normalizeWclGuilds([{ ...entry(), fallbackChannelId: "abc" }])[0].fallbackChannelId).toBe("");
            expect(normalizeWclGuilds([{ ...entry(), lastResult: { found: 1, posted: -3 } }])[0].lastResult).toMatchObject({ posted: 0, postError: "" });
        });
    });

    describe("wclGuildsOf / allWclGuilds", () => {
        const config = {
            serverSettings: {
                g1: { wclGuilds: [entry(), entry({ versionId: "classic", guildName: "Alt" })] },
                g2: { wclGuilds: [entry({ guildName: "Other" })] },
                g3: { logChannels: [] },
            },
        };

        it("reads the list of one server, [] for a server without one", () => {
            expect(wclGuildsOf("g1", { config }).map((e) => e.guildName)).toEqual(["Pulse", "Alt"]);
            expect(wclGuildsOf("g3", { config })).toEqual([]);
            expect(wclGuildsOf("unknown", { config })).toEqual([]);
        });

        it("lists every server's entries with server and key", () => {
            const all = allWclGuilds({ config });
            expect(all.map((e) => [e.guildId, e.key])).toEqual([
                ["g1", "tbc|pulse|thunderstrike|EU"],
                ["g1", "classic|alt|thunderstrike|EU"],
                ["g2", "tbc|other|thunderstrike|EU"],
            ]);
        });

        it("reads the stored config without one handed in", () => {
            jest.isolateModules(() => {
                jest.doMock("../../../src/stores/settings/settingsStore", () => ({ getConfig: () => config }));
                const mod = require("../../../src/services/logcheck/wclGuildSettings");
                expect(mod.allWclGuilds()).toHaveLength(3);
            });
            jest.dontMock("../../../src/stores/settings/settingsStore");
        });
    });

    describe("wclGuildsFromBody", () => {
        const current = [{ ...entry(), lastRunAt: 500, lastSuccessAt: 400, lastResult: { found: 1, error: "", at: 500 } }];

        it("keeps lastRunAt/lastResult of the stored entry with the same key, whatever the body says", async () => {
            const out = await wclGuildsFromBody([{ ...entry({ guildName: "PULSE", region: "eu", interval: 15 }), lastRunAt: 9, lastSuccessAt: 9, lastResult: { found: 99 } }], { current });
            expect(out).toEqual([{
                versionId: "tbc", guildName: "PULSE", realm: "Thunderstrike", region: "EU", interval: 15, fallbackChannelId: "",
                lastRunAt: 500, lastSuccessAt: 400, lastResult: { found: 1, error: "", at: 500, posted: 0, postError: "" },
            }]);
        });

        it("takes the fallback channel from the body (the page edits it)", async () => {
            const [e] = await wclGuildsFromBody([{ ...entry(), fallbackChannelId: "123456789012345678" }], { current });
            expect(e.fallbackChannelId).toBe("123456789012345678");
            expect((await wclGuildsFromBody([{ ...entry(), fallbackChannelId: "#general" }], { current }))[0].fallbackChannelId).toBe("");
        });

        it("a new entry starts unfetched", async () => {
            const [e] = await wclGuildsFromBody([{ ...entry({ guildName: "Neu" }), lastRunAt: 9, lastResult: { found: 3 } }], { current });
            expect(e).toMatchObject({ guildName: "Neu", lastRunAt: 0, lastSuccessAt: 0, lastResult: null });
        });

        it("an empty or broken body clears the list", async () => {
            expect(await wclGuildsFromBody([], { current })).toEqual([]);
            expect(await wclGuildsFromBody(null, { current })).toEqual([]);
            expect(await wclGuildsFromBody([null, "x"])).toEqual([]);
        });

        it("a new row with a link takes version, guild, realm and region from it", async () => {
            const [e] = await wclGuildsFromBody([{ link: "https://vanilla.warcraftlogs.com/guild/us/living-flame/Late%20Night", interval: 15, fallbackChannelId: "" }], { current, config: SITES });
            expect(e).toMatchObject({ versionId: "classic", guildName: "Late Night", realm: "living-flame", region: "US", interval: 15, lastRunAt: 0, lastResult: null });
        });

        it("a link that does not parse throws instead of saving a half row", () => {
            expect(() => wclGuildsFromBody([{ link: "https://example.com/guild/eu/x/y" }], { current, config: SITES })).toThrow(WclGuildLinkError);
            expect(() => wclGuildsFromBody([{ link: "" }], { current, config: SITES })).toThrow(WclGuildLinkError);
        });

        it("an id link not resolved beforehand is refused (it needs resolveWclGuildLinks first), without a request", () => {
            expect(() => wclGuildsFromBody([{ link: "https://forever.warcraftlogs.com/guild/id/840304" }], { current, config: { ...SITES, ...V2 } }))
                .toThrow(expect.objectContaining({ code: "id_unresolved" }));
            expect(mockV2Sites).toEqual([]);
        });
    });

    describe("resolveWclGuildLinks", () => {
        const FOREVER = "https://forever.warcraftlogs.com";
        const idRow = (id, over = {}) => ({ link: `${FOREVER}/guild/id/${id}`, interval: 60, fallbackChannelId: "", ...over });
        const guildAnswer = (name) => ({ guildData: { guild: { name, server: { slug: "normal", region: { slug: "EU" } } } } });

        it("a /guild/id/<n> row comes back as name, realm and region, ready for wclGuildsFromBody", async () => {
            mockV2Answers[FOREVER] = PULSE_PUG;
            const rows = await resolveWclGuildLinks([idRow(840304)], { config: { ...SITES, ...V2 } });
            expect(rows).toEqual([{ versionId: "forever", guildName: "Pulse PUG", realm: "normal", region: "EU", interval: 60, fallbackChannelId: "" }]);
            expect(wclGuildsFromBody(rows, { config: SITES })).toEqual([{
                versionId: "forever", guildName: "Pulse PUG", realm: "normal", region: "EU", interval: 60, fallbackChannelId: "",
                lastRunAt: 0, lastSuccessAt: 0, lastResult: null,
            }]);
        });

        it("rows without an id link pass through untouched, a non-list too", async () => {
            const named = { link: "https://vanilla.warcraftlogs.com/guild/us/living-flame/Late%20Night", interval: 15 };
            const plain = entry();
            const rows = await resolveWclGuildLinks([named, plain], { config: { ...SITES, ...V2 } });
            expect(rows[0]).toBe(named);
            expect(rows[1]).toBe(plain);
            expect(await resolveWclGuildLinks(null)).toBeNull();
            expect(mockV2Instances).toEqual([]);
        });

        it("a broken link throws before any request", async () => {
            await expect(resolveWclGuildLinks([idRow(840304), { link: "https://example.com/guild/eu/x/y" }], { config: { ...SITES, ...V2 } }))
                .rejects.toThrow(WclGuildLinkError);
            expect(mockV2Sites).toEqual([]);
        });

        it("the same id twice is asked once; several ids share one client (one token) per site", async () => {
            mockV2Answers[FOREVER] = (vars) => guildAnswer(`G${vars.id}`);
            const rows = await resolveWclGuildLinks([idRow(11), idRow(12, { interval: 15 }), idRow(11)], { config: { ...SITES, ...V2 } });
            expect(rows.map((r) => r.guildName)).toEqual(["G11", "G12", "G11"]);
            expect(mockV2Sites.map((c) => c.variables.id)).toEqual([11, 12]);
            expect(mockV2Instances).toEqual([FOREVER]);
        });

        it("a www fallback builds one www client for all ids, not one per id", async () => {
            mockV2Answers["https://www.warcraftlogs.com"] = (vars) => guildAnswer(`W${vars.id}`);
            const rows = await resolveWclGuildLinks([idRow(21), idRow(22)], { config: { ...SITES, ...V2 } });
            expect(rows.map((r) => r.guildName)).toEqual(["W21", "W22"]);
            expect(mockV2Instances).toEqual([FOREVER, "https://www.warcraftlogs.com"]);
        });

        it(`more than ${MAX_ID_LINKS} different ids: too_many_ids, no request at all`, async () => {
            expect(MAX_ID_LINKS).toBe(5);
            const many = [1, 2, 3, 4, 5, 6].map((n) => idRow(n));
            const err = await resolveWclGuildLinks(many, { config: { ...SITES, ...V2 } }).catch((e) => e);
            expect(err).toBeInstanceOf(WclGuildLinkError);
            expect(err.code).toBe("too_many_ids");
            expect(err.message).toMatch(/Höchstens 5 Gilden-ID-Links/);
            expect(mockV2Sites).toEqual([]);
            // five distinct ids (one repeated) are fine
            mockV2Answers[FOREVER] = (vars) => guildAnswer(`G${vars.id}`);
            await expect(resolveWclGuildLinks([...many.slice(0, 5), idRow(1)], { config: { ...SITES, ...V2 } })).resolves.toHaveLength(6);
        });

        it("one id that does not resolve fails the whole list with id_unresolved", async () => {
            mockV2Answers[FOREVER] = (vars) => (vars.id === 2 ? { guildData: { guild: null } } : guildAnswer("Ok"));
            await expect(resolveWclGuildLinks([idRow(1), idRow(2)], { config: { ...SITES, ...V2 } }))
                .rejects.toMatchObject({ code: "id_unresolved", message: expect.stringMatching(/\b2\b/) });
        });

        it("a failing site logs its status as warning, never the credentials", async () => {
            mockV2Errors[FOREVER] = { status: 401, message: "Unauthenticated." };
            mockV2Errors["https://www.warcraftlogs.com"] = { reason: "graphql", message: "x".repeat(500) };
            await expect(resolveWclGuildLinks([idRow(7)], { config: { ...SITES, warcraftlogsV2: { clientId: "cid-123", clientSecret: "pw-456" } } }))
                .rejects.toMatchObject({ code: "id_unresolved" });
            expect(mockWarn).toHaveBeenCalledTimes(2);
            expect(mockWarn.mock.calls[0][0]).toBe(`guild id 7 on ${FOREVER}: 401 Unauthenticated.`);
            expect(mockWarn.mock.calls[1][0]).toMatch(/^guild id 7 on https:\/\/www\.warcraftlogs\.com: graphql x+$/);
            expect(mockWarn.mock.calls[1][0].length).toBeLessThan(300);
            const logged = mockWarn.mock.calls.flat().join(" ");
            expect(logged).not.toMatch(/cid-123|pw-456/);
        });

        it("an unknown id without a lastError logs nothing", async () => {
            await expect(resolveWclGuildLinks([idRow(8)], { config: { ...SITES, ...V2 } })).rejects.toMatchObject({ code: "id_unresolved" });
            expect(mockWarn).not.toHaveBeenCalled();
        });

        it("the hint uses the server's own version settings (overrides of the guild)", async () => {
            const config = {
                ...SITES,
                serverSettings: { g1: { versionOverrides: { tbc: { blizzardRegion: "us", blizzardRealmSlug: "nightslayer" } } } },
                versionSettings: { ...SITES.versionSettings, tbc: { wclUrlTemplate: SITES.versionSettings.tbc.wclUrlTemplate, blizzardRegion: "eu", blizzardRealmSlug: "spineshatter" } },
            };
            const err = await resolveWclGuildLinks([{ link: "https://fresh.warcraftlogs.com/guild/id/9" }], { config, guildId: "g1" }).catch((e) => e);
            expect(err.code).toBe("id_unresolved");
            expect(err.message).toContain("https://fresh.warcraftlogs.com/guild/us/nightslayer/<Gildenname>");
        });
    });

    describe("resolveWclGuildId", () => {
        const forever = { versionId: "forever", wclGuildId: 840304, site: "https://forever.warcraftlogs.com" };
        const errorOf = async (parsed, config) => {
            try {
                await resolveWclGuildId(parsed, { config });
            } catch (err) {
                expect(err).toBeInstanceOf(WclGuildLinkError);
                return err;
            }
            throw new Error("resolved");
        };

        it("asks the version's own site first, with the id as variable", async () => {
            mockV2Answers["https://forever.warcraftlogs.com"] = PULSE_PUG;
            expect(await resolveWclGuildId(forever, { config: { ...SITES, ...V2 } }))
                .toEqual({ versionId: "forever", guildName: "Pulse PUG", realm: "normal", region: "EU" });
            expect(mockV2Sites).toEqual([{ site: "https://forever.warcraftlogs.com", query: expect.stringContaining("guild(id: $id)"), variables: { id: 840304 } }]);
        });

        it("falls back to www when the version's site does not answer", async () => {
            mockV2Answers["https://www.warcraftlogs.com"] = PULSE_PUG;
            expect(await resolveWclGuildId(forever, { config: { ...SITES, ...V2 } })).toMatchObject({ guildName: "Pulse PUG", realm: "normal" });
            expect(mockV2Sites.map((c) => c.site)).toEqual(["https://forever.warcraftlogs.com", "https://www.warcraftlogs.com"]);
        });

        it("asks www only once for a link from www itself, and upper-cases the region", async () => {
            mockV2Answers["https://www.warcraftlogs.com"] = { guildData: { guild: { name: " Late Night ", server: { slug: "living-flame", region: { slug: "us" } } } } };
            expect(await resolveWclGuildId({ versionId: "classic", wclGuildId: 5, site: "https://www.warcraftlogs.com" }, { config: { ...SITES, ...V2 } }))
                .toEqual({ versionId: "classic", guildName: "Late Night", realm: "living-flame", region: "US" });
            expect(mockV2Sites).toHaveLength(1);
        });

        it("without v2 credentials: id_unresolved, no request, the hint names the credentials and the name link of that site", async () => {
            const err = await errorOf(forever, SITES);
            expect(err.code).toBe("id_unresolved");
            expect(mockV2Sites).toEqual([]);
            expect(err.message).toMatch(/840304/);
            expect(err.message).toMatch(/Zugangsdaten/);
            expect(err.message).toContain("https://forever.warcraftlogs.com/guild/eu/normal/<Gildenname>");
        });

        it("a GraphQL answer without a usable guild is id_unresolved, after both sites", async () => {
            mockV2Answers["https://forever.warcraftlogs.com"] = { guildData: { guild: null } };
            mockV2Answers["https://www.warcraftlogs.com"] = { guildData: { guild: { name: "X", server: { slug: "normal", region: { slug: "Mars" } } } } };
            const err = await errorOf(forever, { ...SITES, ...V2 });
            expect(err.code).toBe("id_unresolved");
            expect(err.message).toMatch(/kennt diese Gilde nicht/);
            expect(mockV2Sites).toHaveLength(2);
        });

        it("a version with realms names its own realm in the hint, not normal", async () => {
            const config = { versionSettings: { ...SITES.versionSettings, tbc: { wclUrlTemplate: SITES.versionSettings.tbc.wclUrlTemplate, blizzardRegion: "eu", blizzardRealmSlug: "spineshatter" } } };
            const err = await errorOf({ versionId: "tbc", wclGuildId: 7, site: "https://fresh.warcraftlogs.com" }, config);
            expect(err.message).toContain("https://fresh.warcraftlogs.com/guild/eu/spineshatter/<Gildenname>");
        });

        it("reads the stored config without one handed in", async () => {
            let mod;
            jest.isolateModules(() => {
                jest.doMock("../../../src/stores/settings/settingsStore", () => ({ getConfig: () => ({ ...SITES, ...V2 }) }));
                mod = require("../../../src/services/logcheck/wclGuildSettings");
            });
            mockV2Answers["https://forever.warcraftlogs.com"] = PULSE_PUG;
            await expect(mod.resolveWclGuildId(forever)).resolves.toMatchObject({ guildName: "Pulse PUG" });
            jest.dontMock("../../../src/stores/settings/settingsStore");
        });
    });

    describe("parseWclGuildLink", () => {
        const parse = (link) => parseWclGuildLink(link, { config: SITES });
        const codeOf = (link) => {
            try {
                parse(link);
                return "";
            } catch (err) {
                expect(err).toBeInstanceOf(WclGuildLinkError);
                return err.code;
            }
        };

        it("reads the version from the host, region, realm and name from the path", () => {
            expect(parse("https://fresh.warcraftlogs.com/guild/eu/thunderstrike/Pulse")).toEqual({ versionId: "tbc", region: "EU", realm: "thunderstrike", guildName: "Pulse" });
            expect(parse("https://forever.warcraftlogs.com/guild/eu/normal/Pulse")).toMatchObject({ versionId: "forever", realm: "normal" });
        });

        it("decodes special characters, spaces and umlauts, ignores trailing parts and the query", () => {
            expect(parse("https://fresh.warcraftlogs.com/guild/eu/thunderstrike/D%C3%A4mmerung%20%26%20Co/?zone=1007")).toMatchObject({ guildName: "Dämmerung & Co" });
            expect(parse("fresh.warcraftlogs.com/guild/EU/spineshatter/%3CNo%20Name%3E")).toMatchObject({ region: "EU", realm: "spineshatter", guildName: "<No Name>" });
            expect(parse("https://fresh.warcraftlogs.com/guild/eu/thunderstrike/Pulse/reports")).toMatchObject({ guildName: "Pulse" });
        });

        it("refuses an unknown host, a foreign scheme or no link", () => {
            expect(codeOf("https://www.warcraftlogs.com/guild/eu/thunderstrike/Pulse")).toBe("unknown_host");
            expect(codeOf("https://example.com/guild/eu/thunderstrike/Pulse")).toBe("unknown_host");
            expect(codeOf("ftp://fresh.warcraftlogs.com/guild/eu/x/y")).toBe("bad_url");
            expect(codeOf("http://")).toBe("bad_url");
            expect(codeOf("  ")).toBe("empty");
        });

        it("a /guild/id/<n> link answers the id and the site it came from (resolved later over v2)", () => {
            expect(parse("https://forever.warcraftlogs.com/guild/id/840304")).toEqual({ versionId: "forever", wclGuildId: 840304, site: "https://forever.warcraftlogs.com" });
            expect(parse("forever.warcraftlogs.com/guild/ID/840304/?x=1")).toMatchObject({ wclGuildId: 840304, site: "https://forever.warcraftlogs.com" });
            expect(codeOf("https://forever.warcraftlogs.com/guild/id/84x")).toBe("bad_path");
            expect(codeOf("https://forever.warcraftlogs.com/guild/id/1234567890123")).toBe("bad_path");
        });

        it("refuses a path that is no guild page, a part missing, a broken escape or an unknown region", () => {
            expect(codeOf("https://fresh.warcraftlogs.com/reports/abc123")).toBe("bad_path");
            expect(codeOf("https://fresh.warcraftlogs.com/guild/eu/thunderstrike")).toBe("bad_path");
            expect(codeOf("https://fresh.warcraftlogs.com/guild/eu/thunderstrike/%E0%A4%A")).toBe("bad_path");
            expect(codeOf(`https://fresh.warcraftlogs.com/guild/eu/thunderstrike/${"x".repeat(65)}`)).toBe("bad_path");
            expect(codeOf("https://fresh.warcraftlogs.com/guild/xx/thunderstrike/Pulse")).toBe("bad_region");
        });

        // the same links the client's mirror reads (SettingsWclGuilds.test.tsx), so both stay in step
        describe("shared link fixture", () => {
            const fixture = require("../../fixtures/wcl/guildLinks.json");
            const sites = { versionSettings: Object.fromEntries(Object.entries(fixture.sites).map(([id, host]) => [id, { wclUrlTemplate: `https://${host}/character/{region}/{realm}/{char}` }])) };
            it.each(fixture.cases)("$link", ({ link, result, error }) => {
                if (result) {
                    expect(parseWclGuildLink(link, { config: sites })).toEqual(result);
                    return;
                }
                let code = "";
                try {
                    parseWclGuildLink(link, { config: sites });
                } catch (err) {
                    expect(err).toBeInstanceOf(WclGuildLinkError);
                    code = err.code;
                }
                expect(code).toBe(error);
            });
        });
    });
});
