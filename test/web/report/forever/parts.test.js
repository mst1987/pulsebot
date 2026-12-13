const { clock, hoursMinutes, outcome, fightName, triesOf, dayOf, query, th } = require("../../../../src/web/report/forever/parts");

describe("forever/parts", () => {
    test("clock", () => {
        expect(clock(151000)).toBe("2:31");
        expect(clock(5000)).toBe("0:05");
        expect(clock(undefined)).toBe("0:00");
    });

    test("hoursMinutes", () => {
        expect(hoursMinutes(13260000)).toBe("3 Std. 41 Min.");
        expect(hoursMinutes(600000)).toBe("10 Min.");
    });

    test("outcome", () => {
        expect(outcome({ kill: true })).toBe("Kill");
        expect(outcome({ kill: false, fightPercentage: 52.6 })).toBe("Wipe, Boss bei 53 %");
        expect(outcome({ kill: false })).toBe("Wipe");
    });

    test("fightName and triesOf", () => {
        const tries = triesOf([{ boss: "A" }, { boss: "A" }, { boss: "B" }]);
        expect(tries.get("A")).toBe(2);
        expect(fightName({ boss: "A", try: 2 }, 2)).toBe("A, Versuch 2");
        expect(fightName({ boss: "B", try: 1 }, 1)).toBe("B");
    });

    test("dayOf names the weekday", () => {
        expect(dayOf("10.12.2026, 14:08:44")).toBe("Donnerstag, 10.12.2026");
        expect(dayOf("1.2.2026")).toBe("Sonntag, 01.02.2026");
        expect(dayOf("gestern")).toBe("gestern");
        expect(dayOf(null)).toBe("");
    });

    test("query keeps the pickers and drops empty values", () => {
        expect(query({ kampf: "", rolle: "", bereich: "" })).toBe("");
        expect(query({ kampf: "3", rolle: "", bereich: "" }, { bereich: "fehler" })).toBe("?kampf=3&bereich=fehler");
        expect(query({ kampf: "3", rolle: "healer" }, { kampf: "" })).toBe("?rolle=healer");
    });

    test("th: sortable heads, numbers, tooltips", () => {
        expect(th("Raider")).toBe("<th data-sort-key>Raider</th>");
        expect(th("Tode", { num: true, tip: "Alle" })).toBe("<th class=\"num\" data-sort-key data-num data-tip=\"Alle\">Tode</th>");
        expect(th("Zeit", { sort: false })).toBe("<th>Zeit</th>");
    });
});
