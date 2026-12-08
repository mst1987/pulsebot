// Minimal CSV reader for the wago.tools DB2 exports: comma separated, fields in double quotes may hold
// commas, line breaks and doubled quotes. The first line is the header.

/** `{ header, rows }` of a CSV text. */
function parseCsv(text) {
    const rows = [];
    let row = [];
    let field = "";
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (quoted) {
            if (c !== "\"") field += c;
            else if (text[i + 1] === "\"") { field += "\""; i++; }
            else quoted = false;
        } else if (c === "\"") {
            quoted = true;
        } else if (c === ",") {
            row.push(field);
            field = "";
        } else if (c === "\n") {
            row.push(field);
            field = "";
            rows.push(row);
            row = [];
        } else if (c !== "\r") {
            field += c;
        }
    }
    if (field || row.length) {
        row.push(field);
        rows.push(row);
    }
    const header = rows.shift() || [];
    return { header, rows };
}

/** The rows as objects keyed by the header; rows with a different column count are dropped. */
function toObjs(text) {
    const { header, rows } = parseCsv(text);
    return rows
        .filter((r) => r.length === header.length)
        .map((r) => Object.fromEntries(header.map((key, i) => [key, r[i]])));
}

module.exports = { parseCsv, toObjs };
