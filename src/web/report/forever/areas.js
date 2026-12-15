// The tabs of the Forever report beside the preparation: Fehler (deaths, friendly
// fire, interrupts), Debuffs (boss uptimes, sunder) and Kämpfe (the fight list and
// one fight's deaths). A tab exists only where its data does; areas that did not
// run for the report never show up.

const { esc } = require("../layout");
const { iconUrl, classColorOf } = require("../widgets");
const { icon } = require("./icons");
const { clock, outcome, fightName, triesOf, query, th } = require("./parts");

const NONE = "<span class=\"none\">–</span>";

/** The tabs with data, in their fixed order. */
function areasOf(report) {
    const fights = (report.timeline && report.timeline.fights) || [];
    const rpb = report.rpb || {};
    const has = {
        vorbereitung: !!((report.consumables && report.consumables.players && report.consumables.players.length) || (report.potions && report.potions.players && report.potions.players.length) || (report.roster && report.roster.length)),
        fehler: !!(fights.some((f) => (f.deaths || []).length) || (rpb.damage && rpb.damage.players && rpb.damage.players.length) || (rpb.interrupts && rpb.interrupts.players && rpb.interrupts.players.length)),
        debuffs: !!((report.bossUptimes && report.bossUptimes.rows && report.bossUptimes.rows.length) || (report.sunder && report.sunder.length)),
        kaempfe: fights.length > 0,
    };
    return [
        { key: "vorbereitung", label: "Vorbereitung" },
        { key: "fehler", label: "Fehler" },
        { key: "debuffs", label: "Debuffs" },
        { key: "kaempfe", label: "Kämpfe" },
    ].filter((a) => has[a.key]);
}

function nameTd(name, type, linkFor) {
    const color = classColorOf(type) || "currentColor";
    const href = linkFor(name);
    const inner = href ? `<a class="rn" href="${esc(href)}" style="--cc:${esc(color)}">${esc(name)}</a>` : `<span class="rn" style="--cc:${esc(color)}">${esc(name)}</span>`;
    return `<td data-v="${esc(String(name).toLowerCase())}">${inner}</td>`;
}

/** Deaths per raider in the boss fights (one fight when picked), friendly fire and interrupts over the report. */
function renderErrors(report, { picked, names, linkFor }) {
    const fights = ((report.timeline && report.timeline.fights) || []).filter((f) => !picked || f.id === picked);
    const deaths = new Map();
    for (const f of fights) for (const d of f.deaths || []) deaths.set(d.name, (deaths.get(d.name) || 0) + 1);
    const rpb = report.rpb || {};
    const ff = new Map(((rpb.damage && rpb.damage.players) || []).map((p) => [p.name, p]));
    const ints = new Map(((rpb.interrupts && rpb.interrupts.players) || []).map((p) => [p.name, p]));
    const showFf = !picked && [...ff.values()].some((p) => p.hostile > 0);
    const showInt = !picked && ints.size > 0;
    const types = new Map((report.roster || []).map((r) => [r.name, r.type]));
    const rows = names.map((name) => {
        const n = deaths.get(name) || 0;
        const f = ff.get(name);
        const i = ints.get(name);
        const spells = i ? (i.spells || []).map((s) => icon({ icon: s.icon, spellId: s.spellId, count: s.count, label: `${s.count} × ${s.name}` })).join("") : "";
        return `<tr>${nameTd(name, types.get(name), linkFor)}<td class="num" data-v="${n}">${n ? `<span class="${n >= 3 ? "bad" : ""}">${n} ${n === 1 ? "Tod" : "Tode"}</span>` : NONE}</td>${showFf ? `<td class="num" data-v="${f ? f.hostile : 0}">${f && f.hostile ? `<span class="mid">${Math.round(f.hostile).toLocaleString("de-DE")} Schaden</span>` : NONE}</td>` : ""}${showInt ? `<td data-v="${i ? i.count : 0}">${i && i.count ? `<span class="cc">${spells}<span class="gap">${i.count} unterbrochen</span></span>` : NONE}</td>` : ""}</tr>`;
    }).join("");
    const head = `<thead><tr>${th("Raider")}${th("Tode", { num: true, tip: picked ? "In diesem Kampf" : "In allen Bosskämpfen" })}${showFf ? th("Friendly Fire", { num: true, tip: "Schaden an der eigenen Gruppe, über alle Kämpfe" }) : ""}${showInt ? th("Unterbrechungen", { num: true, tip: "Über alle Kämpfe" }) : ""}</tr></thead>`;
    const note = picked && (ff.size || ints.size) ? "<p class=\"note\">Friendly Fire und Unterbrechungen gibt es nur über alle Kämpfe.</p>" : "";
    return `<table class="g" data-sort>${head}<tbody>${rows}</tbody></table>${note}`;
}

/** Boss uptimes per fight and the sunder table. */
function renderDebuffs(report, { picked }) {
    const fights = (report.timeline && report.timeline.fights) || [];
    const bu = report.bossUptimes || {};
    const rows = bu.rows || [];
    // match by WCL fight id; older reports without it fall back to the order, if the counts agree
    const byId = rows.some((r) => r.fightId !== undefined && r.fightId !== null);
    const sameOrder = !byId && rows.length === fights.length;
    const fightOf = (r, i) => (byId ? fights.find((f) => f.id === r.fightId) || null : sameOrder ? fights[i] : null);
    let unmatched = false;
    const metrics = (bu.metrics || []).filter((m) => rows.some((r) => Number(r[m.key]) > 0));
    const tries = triesOf(fights);
    const counter = new Map();
    let html = "";
    if (rows.length && metrics.length) {
        const body = rows.map((r, i) => {
            const n = (counter.get(r.boss) || 0) + 1;
            counter.set(r.boss, n);
            const f = fightOf(r, i);
            if (picked && !f) unmatched = true;
            if (picked && (!f || f.id !== picked)) return "";
            const label = fightName({ boss: r.boss, try: n }, tries.get(r.boss) || 1);
            return `<tr><td data-v="${i}">${esc(label)}</td><td data-v="${r.kill ? 1 : 0}">${r.kill ? "<span class=\"good\">Kill</span>" : "Wipe"}</td>${metrics.map((m) => `<td class="num" data-v="${Number(r[m.key]) || 0}">${Number(r[m.key]) || 0} %</td>`).join("")}</tr>`;
        }).join("");
        html += `<h2 class="h2">Debuffs am Boss</h2><table class="g" data-sort><thead><tr>${th("Kampf", { num: true })}${th("Ergebnis", { num: true })}${metrics.map((m) => th(m.label, { num: true, tip: "Anteil der Kampfzeit" })).join("")}</tr></thead><tbody>${body}</tbody></table>${unmatched ? "<p class=\"note\">Nicht jeder Zeile lässt sich ein Kampf zuordnen; ohne Zuordnung bleibt sie beim gewählten Kampf weg.</p>" : ""}`;
    }
    const sunder = report.sunder || [];
    if (sunder.length) {
        const body = sunder.map((s) => `<tr><td data-v="${esc(s.name.toLowerCase())}"><span class="rn" style="--cc:${esc(classColorOf(s.type) || "currentColor")}">${esc(s.name)}</span></td><td class="num" data-v="${s.total}">${s.total} gesetzt</td><td class="num" data-v="${s.below5}">${s.below5} unter 5 Stapeln</td></tr>`).join("");
        html += `<h2 class="h2">Rüstung zerreißen</h2><table class="g" data-sort><thead><tr>${th("Krieger")}${th("Gesamt", { num: true })}${th("Aufbau", { num: true, tip: "Gesetzt, solange das Ziel weniger als 5 Stapel trug" })}</tr></thead><tbody>${body}</tbody></table>${picked ? "<p class=\"note\">Rüstung zerreißen gibt es nur über alle Kämpfe.</p>" : ""}`;
    }
    return html;
}

/** The fight list; with a fight picked, that fight's deaths in order. */
function renderFights(report, { picked, state, linkFor }) {
    const fights = (report.timeline && report.timeline.fights) || [];
    const tries = triesOf(fights);
    const counter = new Map();
    const rows = fights.map((f) => {
        const n = (counter.get(f.boss) || 0) + 1;
        counter.set(f.boss, n);
        const deaths = (f.deaths || []).length;
        const mark = f.id === picked ? " class=\"on\"" : "";
        return `<tr${mark}><td data-v="${f.id}"><a href="${esc(query(state, { kampf: String(f.id), bereich: "kaempfe" }))}">${esc(fightName({ ...f, try: n }, tries.get(f.boss) || 1))}</a></td><td data-v="${f.kill ? 101 : Number(f.fightPercentage) || 0}">${f.kill ? "<span class=\"good\">Kill</span>" : esc(outcome(f))}</td><td class="num" data-v="${f.duration || 0}">${clock(f.duration)}</td><td class="num" data-v="${deaths}">${deaths ? `${deaths} ${deaths === 1 ? "Tod" : "Tode"}` : NONE}</td></tr>`;
    }).join("");
    let html = `<table class="g" data-sort><thead><tr>${th("Kampf", { num: true })}${th("Ergebnis", { num: true })}${th("Dauer", { num: true })}${th("Tode", { num: true })}</tr></thead><tbody>${rows}</tbody></table>`;
    const f = picked ? fights.find((x) => x.id === picked) : null;
    if (f) {
        const list = (f.deaths || []).map((d) => {
            const href = linkFor(d.name);
            const who = href ? `<a class="rn" href="${esc(href)}" style="--cc:${esc(classColorOf(d.type) || "currentColor")}">${esc(d.name)}</a>` : `<span class="rn">${esc(d.name)}</span>`;
            const by = d.ability ? `<span class="cc"><img class="si" src="${esc(iconUrl(d.abilityIcon))}" alt="">${esc(d.ability)}</span>` : NONE;
            return `<tr><td class="num">${clock(d.at)}</td><td>${who}</td><td>${by}</td></tr>`;
        }).join("");
        html += `<h2 class="h2">Tode in diesem Kampf</h2>${list ? `<table class="g"><thead><tr><th class="num">Zeit</th><th>Raider</th><th>Getötet durch</th></tr></thead><tbody>${list}</tbody></table>` : "<p class=\"note\">Niemand ist gestorben.</p>"}`;
    }
    return html;
}

module.exports = { areasOf, renderErrors, renderDebuffs, renderFights };
