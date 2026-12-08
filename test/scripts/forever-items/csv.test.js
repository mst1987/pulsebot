// scripts/forever-items/csv.js: the wago.tools CSV reader.
const { parseCsv, toObjs } = require("../../../scripts/forever-items/csv");

describe("parseCsv", () => {
    it("reads quoted fields with commas, quotes and line breaks", () => {
        const { header, rows } = parseCsv("ID,Name\r\n1,\"Shield, \"\"Big\"\"\"\n2,\"two\nlines\"\n");
        expect(header).toEqual(["ID", "Name"]);
        expect(rows).toEqual([["1", "Shield, \"Big\""], ["2", "two\nlines"]]);
    });

    it("keeps a last line without line break", () => {
        expect(parseCsv("A\n1").rows).toEqual([["1"]]);
        expect(parseCsv("").header).toEqual([]);
    });
});

describe("toObjs", () => {
    it("keys rows by the header and drops rows with another column count", () => {
        expect(toObjs("ID,Name\n1,a\n2\n3,c\n")).toEqual([{ ID: "1", Name: "a" }, { ID: "3", Name: "c" }]);
    });
});
