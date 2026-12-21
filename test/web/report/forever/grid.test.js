const { bandBodies, raider, boss, count, bar, icons } = require("../../../../src/web/report/forever/grid");
const { raiders } = require("../../../../src/web/report/forever/model");
const { foreverReport } = require("../../../helpers/foreverReport");

describe("forever/grid", () => {
    test("a raider links to the own page; one only an old log knows does not", () => {
        const [armsy, , , old] = raiders(foreverReport());
        expect(raider(armsy, "f1")).toContain("<a class=\"rn\" href=\"/r/f1/p/0\"");
        expect(raider(armsy, "f1")).toContain("data-tip=\"Waffen Krieger\"");
        expect(raider(old, "f1")).toContain("<span class=\"rn\"");
    });

    test("bandBodies groups by role and leaves empty bands out", () => {
        const html = bandBodies(raiders(foreverReport()), (r) => `<tr>${r.name}</tr>`);
        expect([...html.matchAll(/class="band (\w+)" aria-label="([^"]+)"/g)].map((m) => [m[1], m[2]])).toEqual([["healer", "Heiler"], ["physical", "Physischer Schaden"], ["caster", "Zauberer"]]);
    });

    test("a boss carries a check for a kill, a cross for a wipe, and the try only when there were several", () => {
        const kill = boss({ boss: "Anetheron", kill: true, duration: 61000, encounterId: 3349, try: 1 }, 1);
        expect(kill).toContain("class=\"ii ok\"");
        expect(kill).toContain("src=\"/bosses/3349.jpg\"");
        expect(kill).toContain("Dauer 1:01");
        expect(kill).not.toContain("Versuch");
        const wipe = boss({ boss: "A & B", kill: false, fightPercentage: 12, try: 2 }, 3, "?kampf=1");
        expect(wipe).toContain("class=\"ii gap-bad\"");
        expect(wipe).toContain("inv_misc_head_dragon_01");
        expect(wipe).toContain("<a href=\"?kampf=1\"><span class=\"bn\">A &amp; B<small>Versuch 2</small></span></a>");
    });

    test("count: a number with its words in the tooltip", () => {
        expect(count(3)).toBe("<b class=\"n\">3</b>");
        expect(count(3, "3 Tode")).toBe("<b class=\"n\" data-tip=\"3 Tode\">3</b>");
        expect(count(3, "3-mal", [["m", "Kick: 3"]])).toContain("[&quot;m&quot;,&quot;Kick: 3&quot;]");
    });

    test("bar: rounded, never wider than the cell", () => {
        expect(bar(49.6, "mid", "Feenfeuer")).toBe("<span class=\"up mid\" data-tip=\"Feenfeuer\"><i style=\"width:50%\"></i><b>50 %</b></span>");
        expect(bar(140, "ok", "x", "y")).toContain("width:100%");
        expect(bar(undefined, "bad", "x")).toContain("<b>0 %</b>");
    });

    test("no icons, no wrapper", () => {
        expect(icons([])).toBe("");
        expect(icons(["a", "b"])).toBe("<span class=\"ics\">ab</span>");
    });
});
