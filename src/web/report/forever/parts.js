// Small pieces shared by the Forever report pages: times, fight names and the query
// string of the page's pickers.

/** "2:31" for a fight. */
function clock(ms) {
    const s = Math.max(0, Math.round((Number(ms) || 0) / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** "3 Std. 41 Min." for the raid. */
function hoursMinutes(ms) {
    const m = Math.max(0, Math.round((Number(ms) || 0) / 60000));
    const h = Math.floor(m / 60);
    return h ? `${h} Std. ${m % 60} Min.` : `${m} Min.`;
}

/** "Kill" or "Wipe, Boss bei 53 %". */
function outcome(f) {
    if (f.kill) return "Kill";
    const pct = Number(f.fightPercentage);
    return Number.isFinite(pct) && pct > 0 ? `Wipe, Boss bei ${Math.round(pct)} %` : "Wipe";
}

/** "The Wild King, Versuch 3" (a boss fought once keeps its bare name). */
function fightName(f, tries) {
    return tries > 1 ? `${f.boss}, Versuch ${f.try}` : f.boss;
}

/** How many tries each boss had. */
function triesOf(fights) {
    const n = new Map();
    for (const f of fights) n.set(f.boss, (n.get(f.boss) || 0) + 1);
    return n;
}

const WEEKDAYS = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];

/** "Donnerstag, 10.12.2026" from the report's "10.12.2026, 14:08:44". */
function dayOf(date) {
    const m = String(date || "").match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);
    if (!m) return String(date || "");
    const d = new Date(Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1])));
    return `${WEEKDAYS[d.getUTCDay()]}, ${m[1].padStart(2, "0")}.${m[2].padStart(2, "0")}.${m[3]}`;
}

/** The query string of the page's pickers; empty values are left out. */
function query(state, change = {}) {
    const next = { ...state, ...change };
    const parts = [];
    for (const key of ["kampf", "rolle", "bereich"]) if (next[key]) parts.push(`${key}=${encodeURIComponent(next[key])}`);
    return parts.length ? `?${parts.join("&")}` : "";
}

module.exports = { clock, hoursMinutes, outcome, fightName, triesOf, dayOf, query, WEEKDAYS };
