// scripts/forever-items/arith.js: arithmetic of ${...} in spell descriptions, without eval.
const { evaluate } = require("../../../scripts/forever-items/arith");

describe("evaluate", () => {
    it.each([
        ["1+2*3", 7],
        ["(1+2)*3", 9],
        ["10/4", 2.5],
        ["-3+5", 2],
        ["-(2*3)", -6],
        ["+.5*4", 2],
        ["8 - 2 - 1", 5],
    ])("%s = %d", (expr, value) => {
        expect(evaluate(expr)).toBe(value);
    });

    it.each(["", "2+", "(1+2", "1)", "a*2", "process.exit()", "NaN*2", "2**3"])("%s is not arithmetic", (expr) => {
        expect(evaluate(expr)).toBeNaN();
    });
});
