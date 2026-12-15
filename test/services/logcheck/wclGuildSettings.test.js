// The WCL guild list of a server (#922): its final shape, the identity of an
// entry, and that a settings PATCH never writes the job's fields.

// the v2 client, faked: answers per site what mockV2Answers holds (no network)
const mockV2Answers = {};
const mockV2Sites = [];
jest.mock("../../../src/classes/warcraftlogsV2", () => class FakeV2 {
    constructor(opts = {}) {
        this.configured = Boolean(opts.clientId && opts.clientSecret);
        this.site = opts.site;
    }
    isConfigured() {
        return this.configured;
    }
    async query(q, variables) {
        mockV2Sites.push({ site: this.site, query: q, variables });
        const a = mockV2Answers[this.site];
        return a === undefined ? null : a;
    }
});

const {
    INTERVALS, DEFAULT_INTERVAL, REGIONS, entryKey, normalizeWclGuilds, wclGuildsOf, allWclGuilds, wclGuildsFromBody,
    parseWclGuildLink, resolveWclGuildId, WclGuildLinkError,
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
        mockV2Sites.length = 0;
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

        it("a link that does not parse throws instead of saving a half row", async () => {
            await expect(wclGuildsFromBody([{ link: "https://example.com/guild/eu/x/y" }], { current, config: SITES })).rejects.toThrow(WclGuildLinkError);
            await expect(wclGuildsFromBody([{ link: "" }], { current, config: SITES })).rejects.toThrow(WclGuildLinkError);
        });

        it("a /guild/id/<n> link is resolved once over WCL v2 and saved with name, realm and region", async () => {
            mockV2Answers["https://forever.warcraftlogs.com"] = PULSE_PUG;
            const [e] = await wclGuildsFromBody([{ link: "https://forever.warcraftlogs.com/guild/id/840304", interval: 60, fallbackChannelId: "" }], { current, config: { ...SITES, ...V2 } });
            expect(e).toEqual({
                versionId: "forever", guildName: "Pulse PUG", realm: "normal", region: "EU", interval: 60, fallbackChannelId: "",
                lastRunAt: 0, lastSuccessAt: 0, lastResult: null,
            });
            expect(mockV2Sites).toHaveLength(1);
        });

        it("an id link that does not resolve throws id_unresolved", async () => {
            await expect(wclGuildsFromBody([{ link: "https://forever.warcraftlogs.com/guild/id/1" }], { current, config: SITES }))
                .rejects.toMatchObject({ code: "id_unresolved" });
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
