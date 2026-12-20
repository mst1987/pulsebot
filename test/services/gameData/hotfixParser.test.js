"use strict";

const fs = require("fs");
const path = require("path");
const { parseHotfixes, extractArticle, decodeEntities, isoDate } = require("../../../src/services/gameData/hotfixParser");

const FIXTURE = fs.readFileSync(path.join(__dirname, "../../fixtures/gameData/forever-hotfixes.html"), "utf8");

const wrap = (body) => `<html><body><div class="detail"><h2><strong>Hotfixes</strong></h2>${body}</div><div>Follow</div></body></html>`;

describe("hotfixParser", () => {
    describe("on the shortened Forever article", () => {
        const sections = parseHotfixes(FIXTURE);

        test("splits it into dated sections, newest first", () => {
            expect(sections.map((s) => s.date)).toEqual(["2026-12-18", "2026-12-17", "2026-12-16", "2026-12-14", "2026-12-11", "2026-11-05"]);
            expect(sections[0].title).toBe("Hotfixes December 18, 2026");
            expect(sections.every((s) => s.lines.length > 0)).toBe(true);
        });

        test("keeps category and label path in the display line", () => {
            const all = sections.flatMap((s) => s.lines.map((l) => l.display));
            expect(all).toContain("Hyjal Summit – Anara Chillwind: Lunar Mark now hits 3 targets (was 6).");
            expect(all.some((d) => d.startsWith("Hyjal Summit – Sylvestris Dusksong: Increased the duration of Ruination"))).toBe(true);
            const lunar = sections.flatMap((s) => s.lines).find((l) => /Lunar Mark/.test(l.text));
            expect(lunar.category).toBe("Dungeons and Raids");
            expect(lunar.labels).toEqual(["Hyjal Summit", "Anara Chillwind"]);
        });

        test("gives every line and section a stable hash", () => {
            const again = parseHotfixes(FIXTURE);
            expect(again[0].hash).toBe(sections[0].hash);
            expect(sections[0].hash).toMatch(/^[0-9a-f]{12}$/);
            const hashes = sections[2].lines.map((l) => l.hash);
            expect(new Set(hashes).size).toBe(hashes.length);
        });

        test("reads the same from CRLF line endings", () => {
            const crlf = parseHotfixes(FIXTURE.replace(/\n/g, "\r\n"));
            expect(crlf.map((s) => s.hash)).toEqual(sections.map((s) => s.hash));
        });
    });

    test("developer notes feed the hash but not the display", () => {
        const html = (note) => wrap(`<p><strong>December 1, 2026</strong></p><p><strong>Items</strong></p>
            <ul><li>Gear is better.<ul><li>${note}</li></ul></li></ul>`);
        const a = parseHotfixes(html("Developer note: one"))[0];
        const b = parseHotfixes(html("Developer note: two"))[0];
        expect(a.lines).toHaveLength(1);
        expect(a.lines[0].display).toBe("Items: Gear is better.");
        expect(a.lines[0].hash).not.toBe(b.lines[0].hash);
        expect(a.hash).not.toBe(b.hash);
    });

    test("a changed line changes the section hash only for its section", () => {
        const page = (text) => wrap(`<p><strong>December 2, 2026</strong></p><p><strong>Classes</strong></p><ul><li>${text}</li></ul>
            <hr /><p><strong>December 1, 2026</strong></p><p><strong>Classes</strong></p><ul><li>Old line.</li></ul>`);
        const a = parseHotfixes(page("Line A."));
        const b = parseHotfixes(page("Line B."));
        expect(a[0].hash).not.toBe(b[0].hash);
        expect(a[1].hash).toBe(b[1].hash);
    });

    test("decodes entities in lines", () => {
        const [section] = parseHotfixes(wrap("<p><strong>December 1, 2026</strong></p><p><strong>Raids</strong></p><ul><li>Onyxia&rsquo;s Lair &amp; more&nbsp;fixes.</li></ul>"));
        expect(section.lines[0].text).toBe("Onyxia’s Lair & more fixes.");
        expect(decodeEntities("&#8211;&#x2019;&unknown;")).toBe("–’&unknown;");
    });

    test("returns [] without the Hotfixes heading", () => {
        expect(parseHotfixes("<html><body><p>Maintenance</p></body></html>")).toEqual([]);
        expect(parseHotfixes("")).toEqual([]);
        expect(extractArticle("<p>nothing</p>")).toBeNull();
    });

    test("isoDate turns the gold heading into a date", () => {
        expect(isoDate("December 18, 2026")).toBe("2026-12-18");
        expect(isoDate("May 3, 2026")).toBe("2026-05-03");
        expect(isoDate("Patch notes")).toBeNull();
    });

    test("game headings set the game of the lines below (Classic page)", () => {
        const html = wrap(`<p><strong>December 3, 2026</strong></p>
            <p><strong>Mists of Pandaria Classic</strong></p><p><strong>Classes</strong></p><ul><li>Monk fix.</li></ul>
            <p><strong>Burning Crusade Classic Anniversary</strong></p><p><strong>Dungeons and Raids</strong></p>
            <ul><li><strong>Karazhan</strong><ul><li>Attumen fix.</li></ul></li></ul>`);
        const [section] = parseHotfixes(html, { gameHeadings: [/mists of pandaria/i, /burning crusade/i] });
        expect(section.lines.map((l) => [l.game, l.text])).toEqual([
            ["Mists of Pandaria Classic", "Monk fix."],
            ["Burning Crusade Classic Anniversary", "Attumen fix."],
        ]);
        expect(section.lines[1].display).toBe("Karazhan: Attumen fix.");
    });
});
