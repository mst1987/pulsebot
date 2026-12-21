// The tabs of the Forever report beside the preparation: Fehler (deaths, friendly
// fire, interrupts), Debuffs (boss uptimes, sunder) and Kämpfe (the fight list and
// one fight's deaths). They speak the overview's language (prepGrid.js): icons with a
// mark, the words in the tooltip. A tab exists only where its data does; areas that did
// not run for the report never show up.

const { esc } = require("../layout");
const { icon } = require("./icons");
const { fightList } = require("./model");
const { clock, outcome, triesOf, query } = require("./parts");
const { NONE, td, icons, head, scroll, bandBodies, raider, boss, count, bar } = require("./grid");

/** A debuff is fine from UP_OK on and poor under UP_LOW percent of the fight. */
const UP_OK = 90;
const UP_LOW = 50;
/** The boss debuffs with their icon and highest rank (checked on Wowhead Forever, 21.12.2026). */
const DEBUFFS = {
    faerie: { icon: "spell_nature_faeriefire", spellId: 9907 },
    expose: { icon: "ability_warrior_riposte", spellId: 11198 },
    jWisdom: { icon: "spell_holy_righteousnessaura", spellId: 20355 },
    jLight: { icon: "spell_holy_healingaura", spellId: 20346 },
};
const SUNDER = { icon: "ability_warrior_sunder", spellId: 11597 };
/** So many deaths a tooltip names before it only counts them. */
const TIP_LINES = 10;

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

/** What killed somebody; the log's id 1 is the plain swing, which Wowhead has no page for. */
function killer(d) {
    const swing = Number(d.abilityId) === 1;
    return { label: swing ? "Nahkampfangriff" : d.ability || "Unbekannt", icon: d.abilityIcon, spellId: swing ? 0 : Number(d.abilityId) || 0 };
}

/** At most TIP_LINES lines, then "und 4 weitere". */
function capped(lines) {
    if (lines.length <= TIP_LINES) return lines;
    return [...lines.slice(0, TIP_LINES - 1), ["m", `und ${lines.length - TIP_LINES + 1} weitere`]];
}

/** The deaths ({ fight, death }) as one icon per killer (and boss, when `byBoss`), counted in the corner; `line` words one death. */
function deathIcons(deaths, byBoss, line) {
    const groups = new Map();
    for (const x of deaths) {
        const by = killer(x.death);
        const key = `${byBoss ? x.fight.boss : ""}|${by.label}`;
        if (!groups.has(key)) groups.set(key, { by, fight: x.fight, list: [] });
        groups.get(key).list.push(x);
    }
    return [...groups.values()].map(({ by, fight, list }) => icon({
        icon: by.icon, spellId: by.spellId, count: list.length, label: `${list.length} × ${by.label}`,
        lines: [["t", by.label], ["q1", byBoss ? fight.boss : ""], ...capped(list.map((x) => ["m", line(x)]))],
    }));
}

/**
 * Deaths per raider in the boss fights (one fight when picked), friendly fire and interrupts over the report.
 * @param {object} report
 * @param {{ picked: number|null, rows: Array }} o  rows = model.raiders(), filtered by role and fight
 */
function renderErrors(report, { picked, rows }) {
    if (!rows.length) return "<p class=\"note\">Niemand passt zur Auswahl.</p>";
    const all = fightList(report);
    const tries = triesOf(all);
    const deaths = new Map();
    for (const fight of all.filter((f) => !picked || f.id === picked)) {
        for (const death of fight.deaths || []) deaths.set(death.name, [...(deaths.get(death.name) || []), { fight, death }]);
    }
    const rpb = report.rpb || {};
    const ff = new Map(((rpb.damage && rpb.damage.players) || []).map((p) => [p.name, p]));
    const ints = new Map(((rpb.interrupts && rpb.interrupts.players) || []).map((p) => [p.name, p]));
    const showFf = !picked && [...ff.values()].some((p) => p.hostile > 0);
    const showInt = !picked && [...ints.values()].some((p) => p.count > 0);
    const when = ({ fight, death }) => [tries.get(fight.boss) > 1 ? `Versuch ${fight.try}` : "", fight.kill ? "Kill" : "Wipe", `nach ${clock(death.at)}`].filter(Boolean).join(", ");

    const deathTd = (name) => {
        const list = deaths.get(name) || [];
        if (!list.length) return td(icon({ icon: "spell_holy_resurrection", cls: "ok", tip: "Nie gestorben", label: "Nie gestorben" }));
        return td(`<span class="nr">${count(list.length, `${list.length} ${list.length === 1 ? "Tod" : "Tode"}`)}${icons(deathIcons(list, true, when))}</span>`);
    };
    const ffTd = (name) => {
        const n = Math.round((ff.get(name) || {}).hostile || 0).toLocaleString("de-DE");
        return td(n === "0" ? "" : `<b class="n mid" data-tip="${n} Schaden an der eigenen Gruppe" data-tip-sub="Über alle Kämpfe">${n}</b>`);
    };
    const intTd = (name) => {
        const p = ints.get(name);
        if (!p || !p.count) return td("");
        const spells = (p.spells || []).map((s) => icon({ icon: s.icon, spellId: s.spellId, count: s.count, lines: [["t", s.name], ["ok", `${s.count}-mal unterbrochen`]], label: `${s.count} × ${s.name}` }));
        return td(`<span class="nr">${count(p.count, `${p.count}-mal unterbrochen`, (p.kicks || []).map((k) => ["m", `${k.name}: ${k.count}`]))}${icons(spells)}</span>`);
    };
    const line = (r) => `<tr>${td(raider(r, report.id))}${deathTd(r.name)}${showFf ? ffTd(r.name) : ""}${showInt ? intTd(r.name) : ""}</tr>`;
    const heads = ["", "Tode", ...(showFf ? ["Friendly Fire"] : []), ...(showInt ? ["Unterbrechungen"] : [])];
    const note = picked && (ff.size || ints.size) ? "<p class=\"note\">Friendly Fire und Unterbrechungen gibt es nur über alle Kämpfe.</p>" : "";
    return `${scroll(`<table class="grid errors">${head(heads)}${bandBodies(rows, line)}</table>`)}${note}`;
}

/** The boss uptimes: one row per fight, one bar per debuff. */
function uptimes(report, picked) {
    const fights = fightList(report);
    const bu = report.bossUptimes || {};
    const rows = bu.rows || [];
    const metrics = (bu.metrics || []).filter((m) => rows.some((r) => Number(r[m.key]) > 0));
    if (!rows.length || !metrics.length) return "";
    // match by WCL fight id; older reports without it fall back to the order, if the counts agree
    const byId = rows.some((r) => r.fightId !== undefined && r.fightId !== null);
    const sameOrder = !byId && rows.length === fights.length;
    const fightOf = (r, i) => (byId ? fights.find((f) => f.id === r.fightId) || null : sameOrder ? fights[i] : null);
    const tries = triesOf(rows);
    const counter = new Map();
    let unmatched = false;
    const body = rows.map((r, i) => {
        const n = (counter.get(r.boss) || 0) + 1;
        counter.set(r.boss, n);
        const f = fightOf(r, i);
        if (picked && !f) unmatched = true;
        if (picked && (!f || f.id !== picked)) return "";
        const cells = metrics.map((m) => {
            const v = Number(r[m.key]) || 0;
            return td(bar(v, v >= UP_OK ? "ok" : v < UP_LOW ? "bad" : "mid", m.label, `${v} % der Kampfzeit`));
        }).join("");
        return `<tr${r.kill ? "" : " class=\"wipe\""}>${td(boss({ ...(f || {}), boss: r.boss, kill: r.kill, try: n }, tries.get(r.boss)))}${cells}</tr>`;
    }).join("");
    const heads = metrics.map((m) => {
        const d = DEBUFFS[m.key];
        return `<span class="dh">${d ? icon({ ...d, tip: m.label, label: m.label }) : ""}${esc(m.label)}</span>`;
    });
    const note = unmatched ? "<p class=\"note\">Nicht jeder Zeile lässt sich ein Kampf zuordnen; ohne Zuordnung bleibt sie beim gewählten Kampf weg.</p>" : "";
    return `${body ? scroll(`<table class="grid uptimes">${head(["", ...heads])}<tbody>${body}</tbody></table>`) : ""}${note}`;
}

/** Sunder per warrior: one bar, what built the five stacks up in full colour, the refreshes pale. */
function sunders(report, picked, people) {
    const list = report.sunder || [];
    if (!list.length) return "";
    if (picked) return "<p class=\"note\">Rüstung zerreißen gibt es nur über alle Kämpfe.</p>";
    const most = Math.max(...list.map((s) => s.total), 1);
    const line = (s) => {
        const lines = [["t", `${s.total}-mal gesetzt`], ["m", `${s.below5} zum Aufbau, Ziel unter 5 Stapeln`], ["m", `${s.total - s.below5} zum Auffrischen`]];
        const width = (n) => `width:${Math.round((n * 1000) / most) / 10}%`;
        const r = people.get(s.name) || { name: s.name, type: s.type, spec: "", idx: -1 };
        const split = `<span class="sun" data-tip="${esc(lines[0][1])}" data-tip-lines="${esc(JSON.stringify(lines))}"><i style="${width(s.below5)}"></i><i class="re" style="${width(s.total - s.below5)}"></i></span>`;
        return `<tr>${td(raider(r, report.id))}${td(`<span class="nr">${count(s.total, lines[0][1])}${split}</span>`)}</tr>`;
    };
    const title = `<span class="dh">${icon({ ...SUNDER, tip: "Rüstung zerreißen", label: "Rüstung zerreißen" })}Rüstung zerreißen</span>`;
    return scroll(`<table class="grid sunder">${head(["", title])}<tbody>${list.map(line).join("")}</tbody></table>`);
}

/** Boss uptimes per fight and the sunder list. `people` = name → row of model.raiders(). */
function renderDebuffs(report, { picked, people = new Map() }) {
    return uptimes(report, picked) + sunders(report, picked, people);
}

/** One fight's deaths in order: when, by what, who. */
function deathList(report, f, people) {
    const list = (f.deaths || []).map((d) => {
        const by = killer(d);
        const r = people.get(d.name) || { name: d.name, type: d.type, spec: "", idx: -1 };
        return `<li><b class="n">${clock(d.at)}</b>${icon({ icon: by.icon, spellId: by.spellId, lines: [["t", by.label]], label: by.label })}${raider(r, report.id)}</li>`;
    }).join("");
    return list ? `<ol class="dl" aria-label="Tode in diesem Kampf">${list}</ol>` : "<span class=\"muted\">Niemand ist gestorben.</span>";
}

/** The fight list; a picked fight opens below its row with the deaths in order. */
function renderFights(report, { picked, state, people = new Map() }) {
    const fights = fightList(report);
    const tries = triesOf(fights);
    const wipes = fights.some((f) => !f.kill);
    const who = ({ death }) => `${clock(death.at)} ${death.name}`;
    const rows = fights.map((f) => {
        const open = f.id === picked;
        const n = (f.deaths || []).length;
        // the open fight's name closes it again
        const href = `${query(state, { kampf: open ? "" : String(f.id), bereich: "kaempfe" })}#kampf-${f.id}`;
        const left = Number(f.fightPercentage) || 0;
        const leftTd = wipes ? td(f.kill ? "" : left ? bar(left, "bad", outcome(f)) : NONE) : "";
        const deaths = n ? `<span class="nr">${count(n, `${n} ${n === 1 ? "Tod" : "Tode"}`)}${icons(deathIcons(f.deaths.map((death) => ({ fight: f, death })), false, who))}</span>` : "";
        const cls = [f.kill ? "" : "wipe", open ? "on" : ""].filter(Boolean).join(" ");
        const row = `<tr id="kampf-${f.id}"${cls ? ` class="${cls}"` : ""}>${td(boss(f, tries.get(f.boss), href))}${td(`<b class="n">${clock(f.duration)}</b>`)}${leftTd}${td(deaths)}</tr>`;
        return open ? `${row}<tr class="more${f.kill ? "" : " wipe"} on"><td colspan="${wipes ? 4 : 3}">${deathList(report, f, people)}</td></tr>` : row;
    }).join("");
    return scroll(`<table class="grid fights">${head(["", "Dauer", ...(wipes ? ["Boss übrig"] : []), "Tode"])}<tbody>${rows}</tbody></table>`);
}

module.exports = { areasOf, killer, renderErrors, renderDebuffs, renderFights };
