// The sources of the game-data watch: hotfix pages parsed into sections, a page without dated sections and a
// timeout as errors of that source only, the wowsims release against our version, Wowhead's dateModified per
// guide (unreadable guides are null), and only the open PRs with the "spieldaten" label.
jest.mock("axios", () => require("../../helpers/axiosMock").mockAxios());
const fs = require("fs");
const path = require("path");
const { transport, reply, fail, timeout } = require("../../helpers/axiosMock");
const sources = require("../../../src/services/gameData/gameDataSources");
const wowsimsBis = require("../../../src/config/generated/wowsims/bisSets.json");
const wowheadBis = require("../../../src/config/generated/wowhead/bisSets.json");

const HOTFIX_HTML = fs.readFileSync(path.join(__dirname, "../../fixtures/gameData/forever-hotfixes.html"), "utf8");

/** Answers by URL: the first matching key wins; anything else is a network failure. */
function route(table) {
    transport.mockImplementation((config) => {
        const url = `${config.baseURL || ""}${config.url}`;
        const key = Object.keys(table).find((k) => url.includes(k));
        return (key ? table[key] : fail())(config);
    });
}

const PR = (number, labels) => ({ number, title: `PR ${number}`, html_url: `https://github.com/mst1987/pulsebot/pull/${number}`, labels: labels.map((name) => ({ name })) });

const happy = {
    "news/24315281": reply(200, HOTFIX_HTML),
    "news/24315749": reply(200, HOTFIX_HTML.replace(/Classes/g, "The Burning Crusade Anniversary")),
    "releases/latest": reply(200, { tag_name: "v0.0.130", html_url: "https://github.com/wowsims/tbc-new/releases/tag/v0.0.130" }),
    "wowhead.com": reply(200, "<script>{\"dateModified\":\"2026-10-01T10:00:00-06:00\"}</script>"),
    "/pulls": reply(200, [PR(1, ["spieldaten"]), PR(2, ["bug"]), PR(3, ["Spieldaten", "web"])]),
};

beforeEach(() => {
    transport.mockReset();
    sources._resetForTests();
});

describe("fetchAll", () => {
    it("reads every source in order", async () => {
        route(happy);
        const results = await sources.fetchAll();
        expect(results.map((r) => r.id)).toEqual(sources.SOURCE_IDS);
        const forever = results[0];
        expect(forever.kind).toBe("hotfixes");
        expect(forever.sections.length).toBe(6);
        expect(forever.sections[0].date).toBe("2026-12-18");
        expect(results[2]).toEqual({ id: "wowsims", kind: "version", url: "https://github.com/wowsims/tbc-new/releases/tag/v0.0.130", ours: wowsimsBis.version, latest: "v0.0.130" });
        expect(results[3].ours).toBe(wowheadBis.fetchedAt);
        expect(results[3].guides).toHaveLength(4);
        expect(results[3].guides.every((g) => g.modified === "2026-10-01")).toBe(true);
        expect(results[4].prs).toEqual([
            { number: 1, title: "PR 1", url: "https://github.com/mst1987/pulsebot/pull/1" },
            { number: 3, title: "PR 3", url: "https://github.com/mst1987/pulsebot/pull/3" },
        ]);
    });

    it("asks GitHub for the open PRs only and sends no token", async () => {
        route(happy);
        await sources.fetchAll();
        const pulls = transport.mock.calls.map((c) => c[0]).find((c) => c.url.includes("/pulls"));
        expect(pulls.params).toEqual({ state: "open", per_page: 100 });
        expect(pulls.headers.Authorization).toBeUndefined();
    });

    it("turns a page without dated sections into an error of that source and goes on", async () => {
        route({ ...happy, "news/24315281": reply(200, "<html><body><p>Nichts</p></body></html>") });
        const results = await sources.fetchAll();
        expect(results[0]).toEqual({ id: "forever-hotfixes", url: sources.SOURCE_URLS["forever-hotfixes"], error: expect.stringContaining("Keine datierten Abschnitte") });
        expect(results[1].kind).toBe("hotfixes");
        expect(results[4].kind).toBe("prs");
    });

    it("turns a timeout and an HTTP error into errors of their sources", async () => {
        route({ ...happy, "news/24315749": timeout(), "releases/latest": reply(404, { message: "Not Found" }) });
        const results = await sources.fetchAll();
        expect(results[1].error).toBeTruthy();
        expect(results[2].error).toBeTruthy();
        expect(results[0].kind).toBe("hotfixes");
    });

    it("keeps Wowhead readable guide by guide; none readable gives only nulls", async () => {
        route({ ...happy, "wowhead.com": reply(200, "<html>no date</html>") });
        const [, , , wowhead] = await sources.fetchAll();
        expect(wowhead.error).toBeUndefined();
        expect(wowhead.guides.map((g) => g.modified)).toEqual([null, null, null, null]);
    });

    it("fails the PR source on an answer that is not a list", async () => {
        route({ ...happy, "/pulls": reply(200, { message: "rate limited" }) });
        const results = await sources.fetchAll();
        expect(results[4].error).toBe("Unerwartete Antwort von GitHub");
    });

    it("asks every source at once and keeps the order of SOURCE_IDS", async () => {
        let open;
        const gate = new Promise((resolve) => { open = resolve; });
        route(happy);
        const answer = transport.getMockImplementation();
        transport.mockImplementation((config) => gate.then(() => answer(config)));
        const pending = sources.fetchAll();
        await new Promise((resolve) => setImmediate(resolve));
        // 2 hotfix pages + wowsims + 4 Wowhead guides + PRs, all asked before any answer came back
        expect(transport).toHaveBeenCalledTimes(8);
        open();
        expect((await pending).map((r) => r.id)).toEqual(sources.SOURCE_IDS);
    });

    it("warns when the Classic page has entries but no game heading (real page, trimmed)", async () => {
        const classic = fs.readFileSync(path.join(__dirname, "../../fixtures/gameData/classic-hotfixes.html"), "utf8");
        route({ ...happy, "news/24315749": reply(200, classic) });
        const results = await sources.fetchAll();
        const result = results[1];
        expect(result.id).toBe("classic-hotfixes");
        expect(result.sections.map((s) => s.date)).toEqual(["2026-12-15", "2026-12-11"]);
        expect(result.sections.every((s) => s.lines.length && s.lines.every((l) => !l.game))).toBe(true);
        expect(result.warning).toMatch(/keine Spiel-Überschrift erkannt/);
    });

    it("has no warning when the Classic page names a game", async () => {
        route(happy);
        const results = await sources.fetchAll();
        expect(results[1].warning).toBeUndefined();
        expect(results[0].warning).toBeUndefined();
    });
});

describe("dateModifiedOf", () => {
    it("reads the day of the JSON-LD dateModified", () => {
        expect(sources.dateModifiedOf("\"dateModified\": \"2026-02-14T14:39:31-06:00\"")).toBe("2026-02-14");
        expect(sources.dateModifiedOf("")).toBeNull();
    });
});
