// The Forever report page /r/<id> (variant A, "one table like Warcraft Logs"):
// a plain head with the raid's facts, the two pickers (fight, role), the tabs of
// the areas that ran and the one table of the open tab. Picker and tab sit in the
// query string (?kampf=&rolle=&bereich=&darstellung=), so every view is a link to share.

const { esc, shellPage } = require("../layout");
const { raiders, rolesPresent, fightList, RED, YELLOW, ROLE_ORDER } = require("./model");
const { renderPrepTable } = require("./prepTable");
const { renderPrepGrid } = require("./prepGrid");
const { areasOf, renderErrors, renderDebuffs, renderFights } = require("./areas");
const { hoursMinutes, outcome, fightName, triesOf, dayOf, query } = require("./parts");

/** The two drawings of the preparation tab; the default one stays out of the URL. */
const VIEWS = [{ key: "liste", label: "Liste" }, { key: "raster", label: "Raster" }];
const DEFAULT_VIEW = "liste";
const LEGEND_GRID = "Haken: passt. Oranges Ausrufezeichen: schwächer als empfohlen oder nicht in jedem Kampf. Rotes Kreuz: fehlt. Einzelheiten stehen im Tooltip.";

/** The picker state from the query options, checked against the report. */
function stateOf(report, opts = {}) {
    const fights = fightList(report);
    const kampf = fights.some((f) => String(f.id) === String(opts.kampf || "")) ? String(opts.kampf) : "";
    const areas = areasOf(report);
    const bereich = areas.some((a) => a.key === opts.bereich) ? opts.bereich : "";
    const view = VIEWS.some((v) => v.key === opts.darstellung) ? opts.darstellung : DEFAULT_VIEW;
    return { kampf, view, darstellung: view === DEFAULT_VIEW ? "" : view, rolle: ROLE_ORDER.includes(String(opts.rolle || "")) ? String(opts.rolle) : "", bereich, picked: kampf ? Number(kampf) : null, areas, fights };
}

/** The raid name for the heading: the raids the log covered, else the log's title (report.zone is only an id). */
function raidName(report) {
    const raids = ((report.raidProgress || {}).raids || []).map((r) => String(r.label || "").replace(/\s*\(Forever\)$/, "")).filter(Boolean);
    return raids.length ? raids.join(" + ") : report.title || "Log-Auswertung";
}

function headLine(report, fights, people) {
    const rp = report.raidProgress || {};
    const wipes = fights.filter((f) => !f.kill).length;
    const kills = rp.bossCount ? `${rp.killCount || 0} von ${rp.bossCount} Bossen` : `${fights.filter((f) => f.kill).length} Kills`;
    const span = fights.length ? fights[fights.length - 1].endTime - fights[0].startTime : 0;
    return [
        report.title && report.title !== raidName(report) ? `„${report.title}“` : "",
        report.date ? dayOf(report.date) : "",
        `${people} Raider`,
        `${kills}${wipes ? `, ${wipes} ${wipes === 1 ? "Wipe" : "Wipes"}` : ""}`,
        span > 0 ? hoursMinutes(span) : "",
    ].filter(Boolean).map(esc).join(" · ");
}

function fightSelect(fights, state) {
    const tries = triesOf(fights);
    const groups = [];
    for (const f of fights) {
        let g = groups.find((x) => x.boss === f.boss);
        if (!g) groups.push(g = { boss: f.boss, list: [] });
        g.list.push(f);
    }
    const opt = (f) => `<option value="${esc(String(f.id))}"${String(f.id) === state.kampf ? " selected" : ""}>${esc(`${fightName(f, tries.get(f.boss))} · ${outcome(f)}`)}</option>`;
    const body = groups.map((g) => (g.list.length > 1 ? `<optgroup label="${esc(g.boss)}">${g.list.map(opt).join("")}</optgroup>` : opt(g.list[0]))).join("");
    return `<select name="kampf" data-autosubmit aria-label="Kampf"><option value="">Alle Kämpfe (${fights.length})</option>${body}</select>`;
}

function roleSelect(roles, state) {
    return `<select name="rolle" data-autosubmit aria-label="Rolle"><option value="">Alle Rollen</option>${roles.map((r) => `<option value="${esc(r.key)}"${r.key === state.rolle ? " selected" : ""}>${esc(r.label)}</option>`).join("")}</select>`;
}

function tabs(state, open) {
    if (state.areas.length < 2) return "";
    return `<nav class="tabs" aria-label="Bereiche">${state.areas.map((a) => `<a href="${esc(query(state, { bereich: a.key === "vorbereitung" ? "" : a.key }))}"${a.key === open ? " class=\"on\" aria-current=\"page\"" : ""}>${esc(a.label)}</a>`).join("")}</nav>`;
}

/** Which drawing of the preparation tab: two links, right in the row of the pickers. */
function viewSwitch(state) {
    const link = (v) => `<a href="${esc(query(state, { darstellung: v.key === DEFAULT_VIEW ? "" : v.key }) || "?")}"${v.key === state.view ? " class=\"on\" aria-current=\"page\"" : ""}>${esc(v.label)}</a>`;
    return `<nav class="views" aria-label="Darstellung">${VIEWS.map(link).join("")}</nav>`;
}

/**
 * @param {object} report  the stored Forever report (with .id)
 * @param {object} user
 * @param {object} opts    {kampf, rolle, bereich, darstellung} from the query string
 */
function renderForeverReport(report, user, opts = {}) {
    const state = stateOf(report, opts);
    const all = raiders(report, state.picked);
    const roles = rolesPresent(all);
    const rows = all.filter((r) => (!state.rolle || r.role === state.rolle) && (!state.picked || r.present));
    const open = state.bereich || (state.areas[0] && state.areas[0].key) || "vorbereitung";
    const idxBy = new Map(all.filter((r) => r.idx >= 0).map((r) => [r.name, r.idx]));
    const linkFor = (name) => (idxBy.has(name) ? `/r/${report.id}/p/${idxBy.get(name)}` : "");
    const names = rows.map((r) => r.name);

    let table = "";
    const grid = open === "vorbereitung" && state.view === "raster";
    if (grid) table = renderPrepGrid(report, rows, state.picked);
    else if (open === "vorbereitung") table = renderPrepTable(report, rows, state.picked);
    else if (open === "fehler") table = renderErrors(report, { picked: state.picked, names, linkFor });
    else if (open === "debuffs") table = renderDebuffs(report, { picked: state.picked });
    else if (open === "kaempfe") table = renderFights(report, { picked: state.picked, state, linkFor });

    const wcl = report.reportUrl ? `<a class="btn btn-ghost btn-sm" href="${esc(report.reportUrl)}" target="_blank" rel="noopener">Auf Warcraft Logs öffnen</a>` : "";
    const legend = open === "vorbereitung"
        ? `<p class="note">${grid ? LEGEND_GRID : `Rot unter ${RED} %, gelb unter ${YELLOW} % der Kämpfe des Raiders. Ein Ersatz mit gelber Ecke wirkt schwächer als das Beste seiner Spezialisierung. Tränke ohne Wertung, nur über alle Kämpfe.`}</p>`
        : "";
    const body = `<div class="fa${grid ? " wide" : ""}">
<header class="fa-head">
<div><h1>${esc(raidName(report))}</h1><p class="meta">${headLine(report, state.fights, all.length)}</p></div>
<div class="acts">${wcl}<button type="button" class="btn btn-ghost btn-sm" data-copy>Link kopieren</button></div>
</header>
<form class="pick" method="get">${state.fights.length ? fightSelect(state.fights, state) : ""}${roles.length > 1 ? roleSelect(roles, state) : ""}${state.bereich ? `<input type="hidden" name="bereich" value="${esc(state.bereich)}">` : ""}${state.darstellung ? `<input type="hidden" name="darstellung" value="${esc(state.darstellung)}">` : ""}<noscript><button class="btn btn-sm" type="submit">Zeigen</button></noscript>${open === "vorbereitung" ? viewSwitch(state) : ""}</form>
${tabs(state, open)}
${grid ? table : `<div class="scroll">${table}</div>`}
${legend}
<p class="note"><a class="mlink" href="/r/${esc(report.id)}?ansicht=klassisch">Klassische Ansicht mit Empfehlungen</a></p>
</div>`;
    return shellPage(report.title ? `Log-Check: ${report.title}` : "Log-Check", {
        user,
        body,
        crumbs: [{ label: report.title || "Log-Check" }],
        extraCss: "report-forever.css",
    });
}

module.exports = { renderForeverReport, stateOf };
