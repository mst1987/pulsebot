jest.mock("axios");
const axios = require("axios");
const softres = require("../../../src/utils/loot/softres");

afterEach(() => jest.clearAllMocks());

// A softres.it session always starts with a GET of the start page for the
// session + XSRF cookies; every helper below wires that up first.
function mockSession(cookies = ["XSRF-TOKEN=tok%3D%3D; path=/", "softres_session_v2=sess; path=/"]) {
    axios.get.mockResolvedValue({ headers: { "set-cookie": cookies } });
}

function mockCreated(location = "https://softres.it/raid/Le3KEOe6?adminToken=f637dc") {
    axios.request.mockResolvedValue({ status: 302, headers: { location } });
}

describe("utils/loot/softres", () => {
    describe("parseInstancesFromTitle", () => {
        it("derives TBC instances from a compound title", () => {
            expect(softres.parseInstancesFromTitle("Kara + Gruul").map((i) => i.code)).toEqual(["kara", "gruul"]);
            expect(softres.parseInstancesFromTitle("SSC/TK Progress").map((i) => i.code)).toEqual(["ssc", "tempestkeep"]);
            expect(softres.parseInstancesFromTitle("BT & Hyjal").map((i) => i.code)).toEqual(["blacktemple", "hyjal"]);
        });

        it("matches classic raids and keeps a single edition", () => {
            expect(softres.parseInstancesFromTitle("MC BWL Ony", "classic").map((i) => i.code)).toEqual(["mc", "bwl", "onyxia"]);
        });

        it("does not false-match abbreviations inside longer words", () => {
            // "mc" must not match inside "Mechanar"
            expect(softres.parseInstancesFromTitle("Mechanar Heroic")).toEqual([]);
        });

        it("returns [] for an empty or unknown title", () => {
            expect(softres.parseInstancesFromTitle("")).toEqual([]);
            expect(softres.parseInstancesFromTitle("Random Dungeon Night")).toEqual([]);
        });

        it("restricts to a single edition when a preference is given", () => {
            const out = softres.parseInstancesFromTitle("Naxx run", "classic");
            expect(out.every((i) => i.edition === "classic")).toBe(true);
        });
    });

    describe("instancesForEdition", () => {
        it("no longer lists the combined dungeons — multi-select checkboxes cover that", () => {
            const codes = softres.instancesForEdition("tbc").map((i) => i.code);
            expect(codes).not.toContain("gruulmag");
            expect(codes).not.toContain("ssctempestkeep");
            expect(codes).not.toContain("bthyjal");
            // the standalone instances are still there individually
            expect(codes).toEqual(expect.arrayContaining(["gruul", "magtheridon", "ssc", "tempestkeep", "blacktemple", "hyjal"]));
        });

        it("drops the combined world-boss entry softres.it removed in the rewrite", () => {
            expect(softres.instancesForEdition("tbc").map((i) => i.code)).not.toContain("worldbosses");
        });
    });

    describe("editionOf / nameOf", () => {
        it("resolves known codes", () => {
            expect(softres.editionOf("kara")).toBe("tbc");
            expect(softres.editionOf("mc")).toBe("classic");
            expect(softres.nameOf("kara")).toBe("Karazhan");
        });
        it("degrades gracefully for unknown codes", () => {
            expect(softres.editionOf("nope")).toBe("");
            expect(softres.nameOf("nope")).toBe("nope");
        });
        it("uses the short form for the long-named TBC raids", () => {
            expect(softres.nameOf("ssc")).toBe("SSC");
            expect(softres.nameOf("tempestkeep")).toBe("TK");
        });
    });

    describe("targetSizeForInstances", () => {
        it("takes the largest slot count among the chosen instances, not the sum", () => {
            expect(softres.targetSizeForInstances(["gruul", "magtheridon"])).toBe(25);
            expect(softres.targetSizeForInstances(["kara"])).toBe(10);
        });
        it("ignores unknown codes and returns 0 when nothing is known", () => {
            expect(softres.targetSizeForInstances(["nope"])).toBe(0);
            expect(softres.targetSizeForInstances([])).toBe(0);
            expect(softres.targetSizeForInstances()).toBe(0);
        });
    });

    describe("instanceIdsForCodes", () => {
        it("maps our codes to softres.it's numeric instance ids", () => {
            expect(softres.instanceIdsForCodes(["ssc", "tempestkeep"])).toEqual([29, 30]);
            expect(softres.instanceIdsForCodes(["kara"])).toEqual([25]);
        });
        it("de-duplicates and trims, keeping the given order", () => {
            expect(softres.instanceIdsForCodes([" gruul ", "kara", "gruul"])).toEqual([27, 25]);
        });
        it("rejects an unknown code instead of silently dropping the raid", () => {
            expect(() => softres.instanceIdsForCodes(["kara", "worldbosses"])).toThrow("Unbekannte Instanz: worldbosses");
        });
        it("rejects an empty list", () => {
            expect(() => softres.instanceIdsForCodes([])).toThrow("Instanz");
        });
    });

    describe("iconOf", () => {
        it("takes the icon of the rule-set instance behind a softres code", () => {
            expect(softres.iconOf("onyxia")).toBe("achievement_boss_onyxia");
            expect(softres.iconOf("mc")).toBe("achievement_boss_ragnaros");
            expect(softres.iconOf("naxxramas")).toBe("achievement_boss_kelthuzad_01");
            expect(softres.iconOf("za")).toBe("achievement_boss_zuljin");
            expect(softres.iconOf("sunwellplateau")).toBe("achievement_boss_kiljaedan");
            expect(softres.iconOf("barrowdeeps")).toBe("achievement_dungeon_vaultofthewardens");
        });

        it("answers empty for codes without a rule-set instance", () => {
            expect(softres.iconOf("doomwalker")).toBe("");
            expect(softres.iconOf("nope")).toBe("");
            expect(softres.iconOf("")).toBe("");
        });

        it("hands the icon through the catalogue, and leaves it out where none is known", () => {
            const tbc = softres.catalogue().find((g) => g.edition === "tbc").instances;
            expect(tbc.find((i) => i.code === "kara").icon).toBe("achievement_boss_princemalchezaar_02");
            expect(tbc.find((i) => i.code === "doomlordkazzak")).not.toHaveProperty("icon");
        });
    });

    describe("WoW Forever", () => {
        it("knows softres.it's own Forever edition with its three raids and their wire ids", () => {
            expect(softres.instancesForEdition("forever")).toEqual([
                { code: "barrowdeeps", name: "Barrow Deeps", slots: 10, icon: "achievement_dungeon_vaultofthewardens" },
                { code: "hyjalsummit", name: "Hyjal Summit", slots: 20, icon: "achievement_zone_mount-hyjal" },
                { code: "onyxia-forever", name: "Onyxia's Lair", slots: 40, icon: "achievement_boss_onyxia" },
            ]);
            expect(softres.instanceIdsForCodes(["barrowdeeps", "hyjalsummit", "onyxia-forever"])).toEqual([66, 68, 67]);
            expect(softres.listEditions()).toEqual(["classic", "tbc", "wotlk", "forever"]);
            expect(softres.catalogue().find((g) => g.edition === "forever").label).toBe("WoW Forever");
        });

        it("maps an own Forever event's raids to Forever's lists, never to the Classic/TBC namesakes", () => {
            expect(softres.codesForRulesetInstances(["forever-barrow", "forever-hyjal", "forever-ony"], "forever"))
                .toEqual(["barrowdeeps", "hyjalsummit", "onyxia-forever"]);
            expect(softres.codesForRulesetInstances(["hyjal", "ony"], "forever")).toEqual([]);
            expect(softres.codesForRulesetInstances(["forever-hyjal"], "tbc")).toEqual([]);
        });

        it("reads a Forever title within its edition, a TBC title stays TBC", () => {
            expect(softres.parseInstancesFromTitle("Barrow + Hyjal", "forever").map((i) => i.code)).toEqual(["barrowdeeps", "hyjalsummit"]);
            expect(softres.parseInstancesFromTitle("Ony Forever", "forever").map((i) => i.code)).toEqual(["onyxia-forever"]);
            expect(softres.parseInstancesFromTitle("BT & Hyjal").map((i) => i.code)).toEqual(["blacktemple", "hyjal"]);
        });

        it("builds the create payload with edition forever", () => {
            const p = softres.buildCreatePayload({ instances: ["barrowdeeps"], edition: "forever", amount: 2, faction: "Alliance" });
            expect(p).toMatchObject({ edition: "forever", instances: [66], faction: "alliance", reserve_limit: 2 });
        });
    });

    describe("buildItemNotes / hardReserveIds", () => {
        it("keeps only hard reserves that carry a note", () => {
            expect(softres.buildItemNotes([
                { id: 28830, name: "Item" },
                { id: 12345, note: "Guild bank" },
                { id: 0, note: "ignored" },
            ])).toEqual([{ id: 12345, note: "Guild bank" }]);
        });

        it("collects the plain item ids, de-duplicated, dropping invalid ones", () => {
            expect(softres.hardReserveIds([{ id: 28830 }, { id: "12345" }, { id: 28830 }, { id: "abc" }, { id: 0 }]))
                .toEqual([28830, 12345]);
            expect(softres.hardReserveIds()).toEqual([]);
        });
    });

    describe("buildCreatePayload", () => {
        it("emits softres.it's snake_case shape with numeric instance ids", () => {
            const p = softres.buildCreatePayload({ instances: ["ssc", "tempestkeep"], edition: "tbc", amount: 2, faction: "Horde" });
            expect(p).toEqual({
                edition: "tbc",
                instances: [29, 30],
                faction: "horde",
                protection: true,
                reserve_limit: 2,
                item_limit: 0,
                item_reserve_limit: 0,
                hide_reserves: false,
                notes_enabled: true,
                class_restrictions: true,
            });
        });

        it("lower-cases the faction, as the rewritten site expects", () => {
            expect(softres.buildCreatePayload({ instances: ["kara"], faction: "Alliance" }).faction).toBe("alliance");
        });

        it("clamps amount to 1..6 and defaults it to 1", () => {
            expect(softres.buildCreatePayload({ instances: ["kara"], faction: "Horde", amount: 99 }).reserve_limit).toBe(6);
            expect(softres.buildCreatePayload({ instances: ["kara"], faction: "Horde", amount: 0 }).reserve_limit).toBe(1);
            expect(softres.buildCreatePayload({ instances: ["kara"], faction: "Horde" }).reserve_limit).toBe(1);
        });

        it("requires user protection by default and lets the caller opt out", () => {
            expect(softres.buildCreatePayload({ instances: ["kara"], faction: "Horde" }).protection).toBe(true);
            expect(softres.buildCreatePayload({ instances: ["kara"], faction: "Horde", protection: true }).protection).toBe(true);
            expect(softres.buildCreatePayload({ instances: ["kara"], faction: "Horde", protection: false }).protection).toBe(false);
        });

        it("passes hideReserves through as hide_reserves", () => {
            expect(softres.buildCreatePayload({ instances: ["kara"], faction: "Horde", hideReserves: true }).hide_reserves).toBe(true);
        });

        it("rejects an empty instance list", () => {
            expect(() => softres.buildCreatePayload({ instances: [], faction: "Alliance" })).toThrow("Instanz");
        });

        it("rejects an invalid faction", () => {
            expect(() => softres.buildCreatePayload({ instances: ["kara"], faction: "alliance" })).toThrow("Fraktion");
            expect(() => softres.buildCreatePayload({ instances: ["kara"], faction: "" })).toThrow("Fraktion");
        });
    });

    describe("parseCreatedLocation / raidUrls", () => {
        it("reads raid id and admin token out of the create redirect", () => {
            expect(softres.parseCreatedLocation("https://softres.it/raid/Le3KEOe6?adminToken=f637dc"))
                .toEqual({ raidId: "Le3KEOe6", token: "f637dc" });
            expect(softres.parseCreatedLocation("/raid/Le3KEOe6")).toEqual({ raidId: "Le3KEOe6", token: "" });
        });

        it("returns null for anything that is not a raid page", () => {
            expect(softres.parseCreatedLocation("")).toBeNull();
            expect(softres.parseCreatedLocation(null)).toBeNull();
            expect(softres.parseCreatedLocation("https://softres.it/")).toBeNull();
            expect(softres.parseCreatedLocation("https://softres.it/raid/abc/audit")).toBeNull();
        });

        it("builds the edit URL with the adminToken query the new site uses", () => {
            expect(softres.raidUrls("abc123", "sec123")).toEqual({
                url: "https://softres.it/raid/abc123",
                editUrl: "https://softres.it/raid/abc123?adminToken=sec123",
            });
            expect(softres.raidUrls("abc123", "").editUrl).toBe("https://softres.it/raid/abc123");
        });
    });

    describe("createRaid", () => {
        it("opens a session, posts to /raid and reads the ids off the redirect", async () => {
            mockSession();
            mockCreated();

            const res = await softres.createRaid({ instances: ["ssc"], edition: "tbc", amount: 2, faction: "Alliance" });

            expect(axios.get).toHaveBeenCalledWith("https://softres.it/", expect.objectContaining({ timeout: 45000 }));
            expect(axios.request).toHaveBeenCalledTimes(1);
            const call = axios.request.mock.calls[0][0];
            expect(call).toMatchObject({
                method: "post",
                url: "https://softres.it/raid",
                maxRedirects: 0,
                data: expect.objectContaining({ instances: [29], faction: "alliance", reserve_limit: 2 }),
            });
            // The XSRF cookie is URL-encoded; the header wants it decoded.
            expect(call.headers["X-XSRF-TOKEN"]).toBe("tok==");
            expect(call.headers.Cookie).toContain("softres_session_v2=sess");
            expect(res).toEqual({
                raidId: "Le3KEOe6",
                token: "f637dc",
                url: "https://softres.it/raid/Le3KEOe6",
                editUrl: "https://softres.it/raid/Le3KEOe6?adminToken=f637dc",
            });
        });

        it("treats a 302 as success and does not follow it", async () => {
            mockSession();
            mockCreated();
            await softres.createRaid({ instances: ["kara"], faction: "Horde" });
            const { validateStatus } = axios.request.mock.calls[0][0];
            expect(validateStatus(302)).toBe(true);
            expect(validateStatus(422)).toBe(false);
        });

        it("applies hard reserves as follow-up writes after claiming the token", async () => {
            mockSession();
            axios.request.mockResolvedValue({ status: 302, headers: { location: "https://softres.it/raid/R1?adminToken=t1" } });

            await softres.createRaid({
                instances: ["kara"], faction: "Horde",
                hardReserves: [{ id: 29949, name: "Arcanite Steam-Pistol" }, { id: 29922, note: "Für den Tank" }],
            });

            const calls = axios.request.mock.calls.map(([c]) => [c.method, c.url, c.data]);
            expect(calls).toEqual([
                ["post", "https://softres.it/raid", expect.any(Object)],
                ["get", "https://softres.it/raid/R1?adminToken=t1", undefined],
                ["post", "https://softres.it/raid/R1/hardReserve", { items: [29949, 29922] }],
                ["put", "https://softres.it/raid/R1", { item_notes: [{ id: 29922, note: "Für den Tank" }] }],
            ]);
        });

        it("skips the follow-up writes entirely when there is nothing to apply", async () => {
            mockSession();
            mockCreated();
            await softres.createRaid({ instances: ["kara"], faction: "Horde", hardReserves: [] });
            expect(axios.request).toHaveBeenCalledTimes(1);
        });

        it("still returns the list when only the hard reserves fail", async () => {
            mockSession();
            axios.request
                .mockResolvedValueOnce({ status: 302, headers: { location: "https://softres.it/raid/R1?adminToken=t1" } })
                .mockResolvedValueOnce({ status: 302, headers: {} })
                .mockRejectedValueOnce({ response: { status: 422, data: { errors: { items: ["One or more selected items are not available in this raid."] } } } });

            const res = await softres.createRaid({
                instances: ["kara"], faction: "Horde", hardReserves: [{ id: 12345 }],
            });

            expect(res.raidId).toBe("R1");
            expect(res.url).toBe("https://softres.it/raid/R1");
            expect(res.hardReserveError).toMatch("not available in this raid");
        });

        it("surfaces a Laravel validation error from the create call", async () => {
            mockSession();
            axios.request.mockRejectedValue({
                response: { status: 422, data: { message: "The given data was invalid.", errors: { faction: ["The faction field is required."] } } },
            });
            await expect(softres.createRaid({ instances: ["kara"], faction: "Alliance" }))
                .rejects.toThrow("The faction field is required.");
        });

        it("fails loudly when the redirect carries no raid id", async () => {
            mockSession();
            axios.request.mockResolvedValue({ status: 302, headers: { location: "https://softres.it/" } });
            await expect(softres.createRaid({ instances: ["kara"], faction: "Horde" }))
                .rejects.toThrow("keine Raid-ID");
        });

        it("fails when softres.it hands out no CSRF token", async () => {
            axios.get.mockResolvedValue({ headers: { "set-cookie": ["other=1"] } });
            await expect(softres.createRaid({ instances: ["kara"], faction: "Horde" }))
                .rejects.toThrow("CSRF-Token");
            expect(axios.request).not.toHaveBeenCalled();
        });

        it("reports an unreachable softres.it", async () => {
            axios.get.mockRejectedValue(new Error("ETIMEDOUT"));
            await expect(softres.createRaid({ instances: ["kara"], faction: "Horde" }))
                .rejects.toThrow("nicht erreichbar");
        });

        it("validates before opening a session at all", async () => {
            await expect(softres.createRaid({ instances: [], faction: "Horde" })).rejects.toThrow("Instanz");
            expect(axios.get).not.toHaveBeenCalled();
        });
    });

    describe("parseRaidPage / fetchRaid", () => {
        // Shaped like a real softres.it raid page (checked 25.10.2026): Inertia
        // props HTML-escaped in data-page, one reserve with Discord data, one without.
        function raidPage(raid, managerProp = false) {
            const json = JSON.stringify({ component: "Raid/Show", props: { raid, ...(managerProp ? { isManager: true } : {}) } });
            const escaped = json.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
            return `<!DOCTYPE html><html><body><div id="app" data-page="${escaped}"></div></body></html>`;
        }
        const RAID = {
            raidId: "Le3KEOe6",
            hide_reserves: false,
            reserve_limit: 2,
            locked: false,
            instances: ["kara", "gruul"],
            reserves: [
                { id: 1, name: "Thrall", spec: "Enhancement", items: [28588], user_id: 9, discord_id: "111", discord_username: "thrall" },
                { id: 2, name: "Jaína & O'Neil", spec: null, items: [], user_id: null },
            ],
        };

        it("decodes named and numeric entities", () => {
            expect(softres.decodeEntities("&quot;a&quot; &amp; &#039;b&#039; &#x41; &lt;&gt; &unknown;")).toBe("\"a\" & 'b' A <> &unknown;");
        });

        it("reads the raid from the escaped Inertia props", () => {
            const raid = softres.parseRaidPage(raidPage(RAID));
            expect(raid).toMatchObject({ raidId: "Le3KEOe6", hideReserves: false, reserveLimit: 2, locked: false, instances: ["kara", "gruul"], isManager: false });
            expect(raid.reserves).toEqual([
                { id: "1", name: "Thrall", spec: "Enhancement", items: [28588], userId: "9", discordId: "111", discordUsername: "thrall" },
                { id: "2", name: "Jaína & O'Neil", spec: "", items: [], userId: "", discordId: "", discordUsername: "" },
            ]);
        });

        it("sees manager access and hidden reserves", () => {
            const raid = softres.parseRaidPage(raidPage({ ...RAID, hide_reserves: true, isManager: true }));
            expect(raid.hideReserves).toBe(true);
            expect(raid.isManager).toBe(true);
            expect(softres.parseRaidPage(raidPage(RAID, true)).isManager).toBe(true);
        });

        it("returns null for pages without a raid", () => {
            expect(softres.parseRaidPage("<html></html>")).toBeNull();
            expect(softres.parseRaidPage("<div id=\"app\" data-page=\"{broken\"></div>")).toBeNull();
            expect(softres.parseRaidPage("<div id=\"app\" data-page=\"{&quot;props&quot;:{}}\"></div>")).toBeNull();
        });

        it("fetches with the admin token and parses the answer", async () => {
            axios.get.mockResolvedValue({ data: raidPage(RAID) });
            const raid = await softres.fetchRaid("Le3KEOe6", "f637dc");
            expect(raid.reserves).toHaveLength(2);
            expect(axios.get.mock.calls[0][0]).toBe("https://softres.it/raid/Le3KEOe6?adminToken=f637dc");
            await softres.fetchRaid("Le3KEOe6");
            expect(axios.get.mock.calls[1][0]).toBe("https://softres.it/raid/Le3KEOe6");
        });

        it("rejects bad ids, unreachable sites and changed pages", async () => {
            await expect(softres.fetchRaid("../x")).rejects.toThrow("Raid-ID");
            axios.get.mockRejectedValueOnce(new Error("ETIMEDOUT"));
            await expect(softres.fetchRaid("abc")).rejects.toThrow("nicht erreichbar");
            axios.get.mockResolvedValueOnce({ data: "<html></html>" });
            await expect(softres.fetchRaid("abc")).rejects.toThrow("keine Raid-Daten");
        });
    });
});
