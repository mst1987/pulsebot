// Safe evaluator for the arithmetic inside `${...}` of spell descriptions: numbers, + - * /, parentheses,
// unary minus. Anything else returns NaN - no eval/Function.

/** Value of `expr`, or NaN when it is not plain arithmetic. */
function evaluate(expr) {
    const tokens = expr.match(/\d+(?:\.\d+)?|\.\d+|[-+*/()]|\S/g) || [];
    let pos = 0;
    const peek = () => tokens[pos];
    const next = () => tokens[pos++];

    function primary() {
        const token = next();
        if (token === "(") {
            const value = sum();
            if (next() !== ")") throw new Error("paren");
            return value;
        }
        if (token === "-") return -primary();
        if (token === "+") return primary();
        if (token !== undefined && /^(\d|\.\d)/.test(token)) return Number(token);
        throw new Error("token");
    }
    function product() {
        let value = primary();
        while (peek() === "*" || peek() === "/") value = next() === "*" ? value * primary() : value / primary();
        return value;
    }
    function sum() {
        let value = product();
        while (peek() === "+" || peek() === "-") value = next() === "+" ? value + product() : value - product();
        return value;
    }

    try {
        if (!tokens.length) return NaN;
        const value = sum();
        return pos === tokens.length ? value : NaN;
    } catch {
        return NaN;
    }
}

module.exports = { evaluate };
