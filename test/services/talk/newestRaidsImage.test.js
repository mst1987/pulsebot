// The drawn "Newest raids" card: one column per raid (at most three), zone picture or a calm
// area, title, day and time in server time, lead, fill bar in the emoji bar's colours, alt text.
const {
    newestRaidsCardSvg, barState, widthFor, MAX_RAIDS, HEIGHT, EMPTY_SEGMENT,
} = require("../../../src/services/talk/newestRaidsImage");
const { PALETTE } = require("../../../src/utils/image/svg");
const { renderPng } = require("../../../src/services/discord/discordImage");

// Fri 11.12.2026 19:30 Berlin
const START = Math.floor(Date.UTC(2026, 11, 11, 18, 30) / 1000);
const NOW = Date.UTC(2026, 11, 10, 12, 0);
const COVER = "data:image/png;base64,iVBORw0KGgo=";
const raid = (over = {}) => ({ id: "e1", title: "Barrow mit Hraker", startTime: START, size: 10, counts: 7, ...over });
const draw = (raids, opts = {}) => newestRaidsCardSvg(raids, { now: NOW, ...opts });
const columns = (svg) => (svg.match(/<clipPath id="nr-col-/g) || []).length;

describe("services/talk/newestRaidsImage", () => {
    it("draws one column per raid, at most three, and grows with them", () => {
        const many = Array.from({ length: 5 }, (_, i) => raid({ id: `e${i}`, title: `Raid ${i}` }));
        for (const n of [1, 2, 3]) {
            const pic = draw(many.slice(0, n));
            expect(columns(pic.svg)).toBe(n);
            expect(pic.width).toBe(widthFor(n));
            expect(pic.height).toBe(HEIGHT);
        }
        const capped = draw(many);
        expect(MAX_RAIDS).toBe(3);
        expect(columns(capped.svg)).toBe(3);
        expect(capped.svg).not.toContain("Raid 3");
        expect(widthFor(2)).toBeGreaterThan(widthFor(1));
    });

    it("shows title, day and time in server time, lead and count", () => {
        const { svg } = draw([raid()], { leaders: { e1: "Hraker" } });
        expect(svg).toContain("Barrow mit Hraker");
        expect(svg).toContain("Fr 11.12.");
        expect(svg).toContain("19:30");
        expect(svg).toContain("Hraker");
        expect(svg).toContain("7 / 10");
    });

    it("speaks English", () => {
        const { svg, alt } = draw([raid({ size: 0 })], { lang: "en" });
        expect(svg).toContain("Fri 11.12.");
        expect(svg).toContain("lead missing");
        expect(alt).toBe("Fri 11.12. 19:30 · Barrow mit Hraker · lead missing · 7 signed up");
    });

    it("colours the bar like the emoji bar: grey below a third, green above, never orange", () => {
        expect(barState(0, 5)).toBeNull();
        expect(barState(10, 2)).toMatchObject({ color: PALETTE.grey, filled: 1, number: 1 });
        expect(barState(10, 0)).toMatchObject({ color: PALETTE.grey, filled: 0 });
        expect(barState(10, 5)).toMatchObject({ color: PALETTE.green, filled: 3 });
        // places taken: the bar shows the raid being filled (nextRaid), green
        expect(barState(10, 10)).toMatchObject({ color: PALETTE.green, filled: 0, number: 2 });
        expect(barState(10, 12)).toMatchObject({ color: PALETTE.green, filled: 1, number: 2 });
        const full = draw([raid({ size: 20, counts: 20 })]).svg;
        expect(full).not.toContain(PALETTE.orange);
        expect(full).toContain(EMPTY_SEGMENT);
        const over = draw([raid({ size: 10, counts: 12 })]).svg;
        expect(over).not.toContain(PALETTE.orange);
        expect(over).toContain(PALETTE.green);
        const low = draw([raid({ size: 40, counts: 12 })]).svg;
        expect(low).toContain(PALETTE.grey);
        expect(low).toContain(EMPTY_SEGMENT);
    });

    it("never says full: an overbooked raid (or a raid group's signups) counts the next raid", () => {
        const { svg, alt } = draw([raid({ size: 10, counts: 12 })]);
        expect(alt).toContain("12 angemeldet · 2. Raid 2 / 10");
        expect(svg).toContain("2. Raid 2 / 10");
        expect(alt).not.toMatch(/voll/i);
        expect(draw([raid({ size: 10, counts: 12 })], { lang: "en" }).alt).toContain("12 signed up · raid 2 2 / 10");
    });

    it("draws no bar once the setup stands", () => {
        const { svg } = draw([raid({ setupDone: true, size: 10, counts: 7 })]);
        expect(svg).not.toContain(EMPTY_SEGMENT);
        expect(svg).not.toContain(PALETTE.green);
    });

    it("draws no bar without a size", () => {
        const { svg } = draw([raid({ size: 0, counts: 4 })]);
        expect(svg).not.toContain(EMPTY_SEGMENT);
        expect(svg).not.toContain(PALETTE.green);
    });

    it("says where the raid stands instead of the count once the setup is ready or signups closed", () => {
        expect(draw([raid({ setupDone: true })]).alt).toContain("Setup steht");
        expect(draw([raid({ signupsClosed: true })], { lang: "en" }).alt).toContain("signups closed");
        expect(draw([raid({ signupDeadline: Math.floor(NOW / 1000) - 60 })]).alt).not.toContain("7 / 10");
    });

    it("uses the zone picture, else a calm neutral area", () => {
        const withCover = draw([raid()], { covers: { e1: COVER } }).svg;
        expect(withCover).toContain("<image");
        expect(withCover).toContain(COVER);
        const without = draw([raid()]).svg;
        expect(without).not.toContain("<image");
        expect(without).toContain(PALETTE.panelSoft);
    });

    it("escapes titles and names", () => {
        const { svg } = draw([raid({ title: "<Kara> & \"Gruul\"" })], { leaders: { e1: "A<b>" } });
        expect(svg).not.toContain("<Kara>");
        expect(svg).toContain("&lt;Kara&gt; &amp;");
        expect(svg).not.toContain("A<b>");
    });

    it("writes the raids as alt text, cut to Discord's 1024 characters", () => {
        const { alt } = draw([raid(), raid({ id: "e2", title: "Onyxia", size: 40, counts: 12 })], { leaders: { e1: "Hraker" } });
        expect(alt).toBe("Fr 11.12. 19:30 · Barrow mit Hraker · Leitung Hraker · 7 / 10 angemeldet"
            + " | Fr 11.12. 19:30 · Onyxia · Leitung fehlt · 12 / 40 angemeldet");
        const long = draw([raid({ title: "X".repeat(900) }), raid({ id: "e2", title: "Y".repeat(900) })]).alt;
        expect(long.length).toBe(1024);
        expect(long.endsWith("…")).toBe(true);
    });

    it("draws no gradient and no glow", () => {
        const { svg } = draw([raid(), raid({ id: "e2" }), raid({ id: "e3" })], { covers: { e1: COVER } });
        expect(svg).not.toMatch(/Gradient|filter|blur/);
    });

    it("renders to a PNG of its size", () => {
        const pic = draw([raid(), raid({ id: "e2", size: 0 })]);
        const png = renderPng(pic.svg);
        expect(png.subarray(1, 4).toString()).toBe("PNG");
        expect(png.readUInt32BE(16)).toBe(pic.width);
        expect(png.readUInt32BE(20)).toBe(HEIGHT);
    });
});
