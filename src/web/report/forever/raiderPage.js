// The Forever raider page /r/<id>/p/<idx> (variant A): one raider of the report on
// its own page to share. A head with the spec and one sentence about the gaps,
// "Benutzt" (what was worn over the raid), "Je Kampf" (one row per boss fight) and
// the gear per slot. Previous and next follow the roster order.

const { esc, shellPage, renderNotFound } = require("../layout");
const { iconUrl, classIconUrl } = require("../widgets");
const { icon, missing, gearIcon } = require("./icons");
const { raiders, fightList, itemOfAura, auraLabel, classLabel, classColor, ROLE_NAME, COLUMNS, guideFor, betterEnchant } = require("./model");
const { clock, outcome, fightName, triesOf } = require("./parts");
const { canReview } = require("../recommendations");
const { applyReview } = require("../../../utils/logcheck/recommendations/recommendations");

const NONE = "<span class=\"none\">–</span>";
const FALLBACK_ICON = { flask: "inv_potion_97", food: "inv_misc_food_01", elixir: "inv_potion_168" };
const SINGULAR = { flask: "Fläschchen", food: "Essen", elixir: "Elixier" };
/** The weapon row's icon when the log names no main hand: an oil flask. */
const WEAPON_ICON = "inv_potion_105";

function plural(n, one, many) {
    return `${n} ${n === 1 ? one : many}`;
}

/** "Fläschchen fehlte in 8 von 17 Kämpfen. Alles andere vollständig." */
function summary(r) {
    const gaps = r.cells.filter((c) => !c.nodata && !c.pct && c.of && c.have < c.of);
    const parts = gaps.map((c) => `${COLUMNS.find((x) => x.key === c.key).label} ${c.key === "elixir" ? "fehlten" : "fehlte"} in ${c.of - c.have} von ${plural(c.of, "Kampf", "Kämpfen")}`);
    // no aura data at all is said first and never reads as "complete"
    if (r.cells.every((c) => c.nodata)) parts.unshift("Keine Verbrauchsgüter im Log");
    if (r.weapon.state === "missing") parts.push("Waffe ohne Öl oder Stein");
    if (r.gear.count) parts.push(`Ausrüstung: ${r.gear.text}`);
    if (!parts.length) return "Alles vollständig.";
    const text = parts.join(". ");
    return text.endsWith(".") ? text : `${text}.`;
}

/** "Benutzt": each column with the items and how often they were up. */
function usedTable(report, r) {
    const generic = (key) => (report.icons && report.icons[key === "elixir" ? "battle" : key]) || FALLBACK_ICON[key];
    const rows = r.cells.map((c) => {
        const label = COLUMNS.find((x) => x.key === c.key).label;
        if (c.nodata) return `<tr><th scope="row">${esc(label)}</th><td><span class="muted">keine Daten</span></td></tr>`;
        if (c.pct) return `<tr><th scope="row">${esc(label)}</th><td>${c.have} % der Kämpfe <span class="muted">(vor dem Update ausgewertet, erneut auswerten zeigt die Items)</span></td></tr>`;
        if (!c.items.length) return `<tr><th scope="row">${esc(label)}</th><td><span class="cc">${missing(generic(c.key), c.required ? "bad" : "mid", `Kein ${SINGULAR[c.key]}`)}<span class="gap ${c.required ? "bad" : "mid"}">in keinem Kampf</span></span></td></tr>`;
        const list = c.items.map((it) => `<span class="cc">${icon({ icon: it.icon, itemId: it.itemId, spellId: it.itemId ? 0 : it.auraId, cls: it.better ? "sub" : "", tip: it.better ? it.label : "", tipSub: it.better ? `Ersatz, besser: ${it.better}` : "", label: it.label })}<span>${esc(it.label)}</span><span class="muted">in ${it.fights} von ${plural(c.of, "Kampf", "Kämpfen")}</span></span>`).join("");
        return `<tr><th scope="row">${esc(label)}</th><td><div class="stack">${list}</div></td></tr>`;
    });
    const w = r.weapon;
    // the main hand's icon with a check mark (or the missing tile), the state in words beside it
    // a stone or oil the table names by its enchant id shows as that item
    const t = w.state === "ok" ? w.treatment : null;
    const wText = t ? t.label : w.state === "ok" ? "Öl, Stein oder Gift" : w.state === "missing" ? "ohne Öl, Stein oder Gift" : "nicht bewertet";
    const wCls = w.state === "missing" ? "bad" : w.state === "ok" ? "" : "muted";
    const wPic = (w.item && w.item.icon) || WEAPON_ICON;
    let wIcon = "";
    if (t) wIcon = icon({ icon: t.icon, itemId: t.itemId, cls: "ok", label: t.label });
    else if (w.state === "ok") wIcon = icon({ icon: wPic, cls: "ok", label: "Waffe behandelt" });
    else if (w.state === "missing") wIcon = missing(wPic, "bad", "Waffe ohne Öl, Stein oder Gift");
    rows.push(`<tr><th scope="row">Waffe</th><td><span class="cc">${wIcon}<span class="${wCls}">${esc(wText)}</span>${w.item ? `<span class="muted">auf ${esc(w.item.itemName)}</span>` : ""}</span></td></tr>`);
    const p = r.potions;
    rows.push(`<tr><th scope="row">Tränke</th><td>${p.items.length ? `<div class="stack">${p.items.map((it) => `<span class="cc">${icon({ icon: it.icon, itemId: it.itemId, count: it.count, label: it.label })}<span>${esc(it.label)}</span><span class="muted">${it.count}-mal</span></span>`).join("")}</div>` : NONE}</td></tr>`);
    return `<table class="g kv"><tbody>${rows.join("")}</tbody></table>`;
}

/** "Je Kampf": the consumables in each boss fight the raider was in, and the death there. */
function fightTable(report, r) {
    const c = ((report.consumables && report.consumables.players) || []).find((x) => x.name === r.name);
    const fights = fightList(report);
    const tries = triesOf(fights);
    const own = new Set(r.fights);
    const deathIn = new Map();
    for (const f of fights) {
        const d = (f.deaths || []).find((x) => x.name === r.name);
        if (d) { deathIn.set(f.id, d); own.add(f.id); }
    }
    const mine = fights.filter((f) => own.has(f.id));
    if (!mine.length) return "<p class=\"note\">Für diesen Raider gibt es keine Bosskämpfe im Log.</p>";
    const generic = (key) => (report.icons && report.icons[key === "elixir" ? "battle" : key]) || FALLBACK_ICON[key];
    const cell = (col, fid) => {
        if (!c || !c.used || !(c.fights || []).length) return `<td>${NONE}</td>`;
        const items = (c.used[col.key] || []).filter((u) => (u.fights || []).includes(fid));
        if (!items.length) return `<td data-v="0">${missing(generic(col.key), col.required ? "bad" : "mid", `Kein ${SINGULAR[col.key]}`)}</td>`;
        return `<td data-v="1"><span class="cc">${items.map((u) => icon({ icon: u.icon, itemId: itemOfAura(u.id, u.name), spellId: itemOfAura(u.id, u.name) ? 0 : u.id, label: auraLabel(u.id, u.name) })).join("")}</span></td>`;
    };
    const rows = mine.map((f) => {
        const d = deathIn.get(f.id);
        const death = d ? `<span class="cc"><span class="bad">${clock(d.at)}</span>${d.ability ? `<img class="si" src="${esc(iconUrl(d.abilityIcon))}" alt="">${esc(d.ability)}` : ""}</span>` : NONE;
        return `<tr${f.kill ? "" : " class=\"wipe\""}><td>${esc(fightName(f, tries.get(f.boss)))}</td><td>${f.kill ? "<span class=\"good\">Kill</span>" : esc(outcome(f))}</td>${COLUMNS.map((col) => cell(col, f.id)).join("")}<td>${death}</td></tr>`;
    }).join("");
    return `<table class="g fights"><thead><tr><th>Kampf</th><th>Ergebnis</th>${COLUMNS.map((col) => `<th>${esc(col.label)}</th>`).join("")}<th>Tod</th></tr></thead><tbody>${rows}</tbody></table>`;
}

/** The enchant to take instead: its icon with Wowhead's tooltip and our short text. */
function enchantFix(item) {
    const fix = betterEnchant(item);
    return fix ? icon({ icon: fix.icon, itemId: fix.itemId, spellId: fix.spellId, tip: fix.text, tipSub: fix.now, label: fix.text }) : "";
}

/** The gear per slot with the enchant state. */
function gearTable(r) {
    if (!r.armory.length) return "<p class=\"note\">Keine Ausrüstung im Log.</p>";
    const rows = [...r.armory].sort((a, b) => a.slot - b.slot).map((a) => {
        const e = a.enchant || {};
        let ench = NONE;
        if (e.status === "ok") ench = "<span class=\"okt\">ok</span>";
        else if (e.status === "missing") ench = `<span class="cc"><span class="gap bad">fehlt</span>${enchantFix(a)}</span>`;
        else if (e.status === "bad") ench = `<span class="cc"><span class="gap mid" data-tip="Schwache Verzauberung" data-tip-sub="${esc(e.reason || "")}">schwach</span>${enchantFix(a)}</span>`;
        return `<tr><td class="muted">${esc(a.slotName)}</td><td><span class="cc">${gearIcon(a)}<span class="qn q${Number(a.quality) || 0}">${esc(a.itemName)}</span>${a.itemLevel ? `<span class="muted">Stufe ${esc(String(a.itemLevel))}</span>` : ""}</span></td><td>${ench}</td></tr>`;
    }).join("");
    return `<table class="g gear"><thead><tr><th>Platz</th><th>Item</th><th>Verzauberung</th></tr></thead><tbody>${rows}</tbody></table>`;
}

/**
 * How many recommendations of this raider the user may see, as on the classic
 * raider page: a reviewer all of them, everyone else only the approved ones.
 * So the link never gives away that unreleased points exist.
 */
function visibleRecs(report, name, user) {
    if (!report.recommendations) return 0;
    const rec = applyReview({ raid: [], players: [], ...report.recommendations }, report.recommendationReview);
    const p = (rec.players || []).find((x) => x && x.name === name);
    if (!p) return 0;
    const items = p.items || [];
    return canReview(user) ? items.length : items.filter((x) => x.approved === true).length;
}

/**
 * @param {object} report  the stored Forever report (with .id)
 * @param {number} idx     the roster index
 * @param {object} user
 */
function renderForeverRaider(report, idx, user) {
    const roster = report.roster || [];
    if (!roster[idx]) return renderNotFound();
    const all = raiders(report, null);
    const r = all.find((x) => x.idx === idx);
    if (!r) return renderNotFound();
    const color = classColor(r.type) || "currentColor";
    const pic = r.info && r.info.icon ? iconUrl(r.info.icon) : classIconUrl(r.type);
    const sub = [
        [classLabel(r.type), r.info ? r.info.label : ""].filter(Boolean).join(", "),
        ROLE_NAME[r.role] || "",
        r.fights.length ? plural(r.fights.length, "Kampf", "Kämpfe") : "",
    ].filter(Boolean).map(esc).join(" · ");
    const prev = idx > 0 ? `<a class="btn btn-ghost btn-sm" href="/r/${esc(report.id)}/p/${idx - 1}" rel="prev">‹ ${esc(roster[idx - 1].name)}</a>` : "";
    const next = idx < roster.length - 1 ? `<a class="btn btn-ghost btn-sm" href="/r/${esc(report.id)}/p/${idx + 1}" rel="next">${esc(roster[idx + 1].name)} ›</a>` : "";
    const guide = guideFor(r.spec);
    const recs = visibleRecs(report, r.name, user) > 0;
    const body = `<div class="fa">
<nav class="fa-nav"><a class="mlink" href="/r/${esc(report.id)}">Zum Raid</a><span class="sp"></span>${prev}${next}<button type="button" class="btn btn-ghost btn-sm" data-copy>Link kopieren</button></nav>
<header class="fa-head"><div><h1 class="who"><img class="si big" src="${esc(pic)}" alt=""><span class="rn" style="--cc:${esc(color)}">${esc(r.name)}</span></h1><p class="meta">${sub}</p><p class="lead">${esc(summary(r))}</p></div></header>
<div class="cols">
<section><h2 class="h2">Benutzt</h2>${usedTable(report, r)}${guide.length ? `<p class="note">Bestes laut Guide für die Spezialisierung: ${esc(guide.join(", "))}.</p>` : ""}</section>
<section><h2 class="h2">Ausrüstung</h2>${gearTable(r)}</section>
</div>
<h2 class="h2">Je Kampf</h2><div class="scroll">${fightTable(report, r)}</div>
${recs ? `<p class="note"><a class="mlink" href="/r/${esc(report.id)}/p/${idx}?ansicht=klassisch">Empfehlungen in der klassischen Ansicht</a></p>` : `<p class="note"><a class="mlink" href="/r/${esc(report.id)}/p/${idx}?ansicht=klassisch">Klassische Ansicht</a></p>`}
</div>`;
    return shellPage(`${r.name} — ${report.title || ""}`, {
        user,
        body,
        crumbs: [{ label: report.title || "Log-Check", href: `/r/${report.id}` }, { label: r.name }],
        extraCss: "report-forever.css",
    });
}

module.exports = { renderForeverRaider, summary, visibleRecs };
