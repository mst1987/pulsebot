const fs = require("fs");
const path = require("path");
const { icon, missing, gearIcon } = require("../../../../src/web/report/forever/icons");
const { withReportVersion } = require("../../../../src/web/report/widgets");

const forever = (fn) => withReportVersion({ versionId: "forever" }, fn);

describe("forever/icons", () => {
    test("an item links to Wowhead and leaves the tooltip to power.js", () => {
        const html = forever(() => icon({ icon: "inv_flask_red", itemId: 274275, label: "Fläschchen" }));
        expect(html).toContain("href=\"https://www.wowhead.com/forever/item=274275\"");
        expect(html).toContain("aria-label=\"Fläschchen\"");
        expect(html).not.toContain("data-disable-wowhead-tooltip");
        expect(html).toContain("inv_flask_red.jpg");
    });

    test("with an own tooltip there is one box: ours, filled up with Wowhead's text", () => {
        const html = forever(() => icon({ icon: "x", itemId: 5, cls: "sub", tip: "Ersatz", tipSub: "besser: Y" }));
        expect(html).toContain("class=\"ii sub\"");
        expect(html).toContain("data-tip-wh data-disable-wowhead-tooltip=\"true\"");
        expect(html).toContain("data-tip=\"Ersatz\"");
        expect(html).toContain("data-tip-sub=\"besser: Y\"");
    });

    test("a spell links to the spell", () => {
        const html = forever(() => icon({ icon: "ability_kick", spellId: 1766 }));
        expect(html).toContain("spell=1766");
    });

    test("a count above one sits in the corner", () => {
        expect(icon({ icon: "x", count: 3 })).toContain("<b>3</b>");
        expect(icon({ icon: "x", count: 1 })).not.toContain("<b>");
    });

    test("without a link the icon is a span with the page tooltip", () => {
        const html = icon({ icon: "x", tip: "Waffe behandelt" });
        expect(html).toMatch(/^<span class="ii" data-tip="Waffe behandelt">/);
    });

    test("missing: pale dashed tile in red or yellow", () => {
        expect(missing("x", "bad", "Kein Fläschchen")).toContain("class=\"ii miss bad\"");
        expect(missing("x", "mid", "Kein Elixier", "in keinem von 3 Kämpfen")).toContain("data-tip-sub=\"in keinem von 3 Kämpfen\"");
        expect(missing("x", "", "Nichts")).toContain("class=\"ii miss\"");
    });

    test("gearIcon frames the quality and hands the enchant to Wowhead", () => {
        const html = forever(() => gearIcon({ itemId: 28773, itemName: "Gorehowl", icon: "inv_axe_09", quality: 4, enchant: { enchantId: 2667 } }));
        expect(html).toContain("class=\"ii gi q4\"");
        expect(html).toContain("item=28773?ench=2667");
        expect(html).toContain("aria-label=\"Gorehowl\"");
    });

    test("gearIcon takes a class and our own short text", () => {
        const html = forever(() => gearIcon({ itemId: 1, itemName: "Helm", quality: 3 }, "gap-bad", [["bad", "Verzauberung fehlt"], ["q3", "Helm"], ["m", ""], ["evil\"", "x"]]));
        expect(html).toContain("class=\"ii gi q3 gap-bad\"");
        // empty lines and unknown colours are left out
        expect(html).toContain("data-tip=\"Verzauberung fehlt\" data-tip-lines=\"[[&quot;bad&quot;,&quot;Verzauberung fehlt&quot;],[&quot;q3&quot;,&quot;Helm&quot;]]\" data-tip-wh");
        expect(html).toContain("aria-label=\"Helm, Verzauberung fehlt\"");
    });

    test("the page script and the stylesheet know what the tooltip attributes carry", () => {
        const read = (name) => fs.readFileSync(path.join(__dirname, "..", "..", "..", "..", "src", "web", "static", name), "utf8");
        for (const attr of ["data-tip-lines", "data-tip-wh"]) expect(read("report.js")).toContain(`"${attr}"`);
        const css = read("report-forever.css");
        for (const tone of ["t", "ok", "mid", "bad", "ench", "m", "q1", "q2", "q3", "q4", "q5"]) expect(css).toContain(`.tl-${tone}`);
    });

    test("gearIcon without an enchant id links the bare item; without item nothing", () => {
        const html = forever(() => gearIcon({ itemId: 1, quality: 2, enchant: { status: "missing" } }));
        expect(html).toContain("item=1\"");
        expect(gearIcon(null)).toBe("");
        expect(gearIcon({ itemName: "x" })).toBe("");
    });
});
