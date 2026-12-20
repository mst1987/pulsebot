"use strict";

// Wowhead's TBC Blue Tracker RSS (real feed, trimmed to four items): every item with guid, link, title, the day of
// its pubDate where it was posted and the description without Wowhead's "By ... on ..." tail; CDATA and entities;
// which titles count as relevant.
const fs = require("fs");
const path = require("path");
const { parseFeed, isRelevantTitle, _shortDescription: shortDescription, _feedDate: feedDate } = require("../../../src/services/gameData/blueTrackerFeed");

const FEED = fs.readFileSync(path.join(__dirname, "../../fixtures/gameData/tbc-blue-tracker.xml"), "utf8");

describe("parseFeed", () => {
    it("reads every item of the real feed in feed order", () => {
        const entries = parseFeed(FEED);
        expect(entries).toHaveLength(4);
        expect(entries[0]).toEqual({
            guid: "https://www.wowhead.com/tbc/blue-tracker/topic/us/2450837",
            link: "https://www.wowhead.com/tbc/blue-tracker/topic/us/2450837",
            title: "Fury of the Sunwell PTR Testing is now Underway",
            date: "2026-12-14",
            description: "Burning Crusade Classic - Fury of the Sunwell PTR",
        });
        expect(entries[1].guid).toBe("https://www.wowhead.com/tbc/blue-tracker/topic/eu/651188");
        expect(entries[2]).toMatchObject({
            title: "The Burning Crusade Hotfixes - Updated October 27",
            date: "2026-10-27",
            description: expect.stringMatching(/^October 27, 2026 The Burning Crusade Classic Heroic Dungeon keys now require Honored/),
        });
        expect(entries.every((e) => !/\bBy\b.*\bon 20\d\d\//.test(e.description))).toBe(true);
        expect(entries[3].description).toContain("we’re");
    });

    it("unwraps CDATA, falls back to the link without guid and drops items without either", () => {
        const xml = `<rss><channel>
            <item><title><![CDATA[Patch Notes & more]]></title><link>https://x/1</link><pubDate>Tue, 01 Dec 2026 10:00:00 +0000</pubDate>
                <description><![CDATA[Short <b>text</b><br><br>By <a href="a">Kaivax</a> on 2026/12/01]]></description></item>
            <item><title>No link</title></item>
        </channel></rss>`;
        expect(parseFeed(xml)).toEqual([{ guid: "https://x/1", link: "https://x/1", title: "Patch Notes & more", date: "2026-12-01", description: "Short text" }]);
        expect(parseFeed("")).toEqual([]);
        expect(parseFeed(null)).toEqual([]);
    });
});

describe("helpers", () => {
    it("feedDate keeps the day of the poster's time zone", () => {
        expect(feedDate("Mon, 14 Dec 2026 23:30:00 -0600")).toBe("2026-12-14");
        expect(feedDate("gestern")).toBeNull();
        expect(feedDate("")).toBeNull();
    });

    it("shortDescription cuts the author tail and turns line breaks into spaces", () => {
        expect(shortDescription("Line one<br>Line two<br><br>By<a href=\"x\">Name</a> on 2026/01/01")).toBe("Line one Line two");
        expect(shortDescription("")).toBe("");
    });

    it("isRelevantTitle keeps hotfix and patch news, not single bug threads", () => {
        for (const title of ["The Burning Crusade Hotfixes - Updated October 27", "Fury of the Sunwell PTR", "Phase 5 is live", "Patch Notes", "Class Changes coming", "Anniversary Realms"]) {
            expect(isRelevantTitle(title)).toBe(true);
        }
        expect(isRelevantTitle("Mob armor values incorrect?")).toBe(false);
        expect(isRelevantTitle(undefined)).toBe(false);
    });

    it("isRelevantTitle drops shop posts unless they also name a hotfix or patch notes", () => {
        for (const title of [
            "Save 25% on Burning Crusade Classic Anniversary Upgrades",
            "Burning Crusade Anniversary Sale",
            "Dark Portal Bundle for Burning Crusade Anniversary",
            "Burning Crusade Anniversary Mount Packs",
            "Anniversary Pack now available",
        ]) {
            expect(isRelevantTitle(title)).toBe(false);
        }
        expect(isRelevantTitle("Burning Crusade Hotfixes - Bundle of fixes")).toBe(true);
        expect(isRelevantTitle("Patch Notes: Sale vendor changes for Anniversary")).toBe(true);
        // "Phase"/"Packet" do not count as "Pack(s)".
        expect(isRelevantTitle("Anniversary Packet loss investigation")).toBe(true);
    });
});
