// The Forever raider page /r/<id>/p/<idx>: one raider of the report on its own page to
// share. A head with the spec and one sentence about the gaps, the raider's row of the
// preparation tab, then "Je Kampf" (one row per boss fight) beside the gear per slot.
// Previous and next follow the roster order.

const { esc, shellPage, renderNotFound } = require("../layout");
const { iconUrl, classIconUrl } = require("../widgets");
const { icon, gearIcon } = require("./icons");
const { raiders, fightList, classLabel, classColor, betterEnchant, recommended, ROLE_NAME, COLUMNS } = require("./model");
const { clock, triesOf } = require("./parts");
const { NONE, td, icons, head, scroll, boss } = require("./grid");
const { renderPrepGrid, gapIcon, absent, FALLBACK_ICON, LABEL, SLOT_ORDER, STAT_ORDER } = require("./prepGrid");
const { killer } = require("./areas");
const { canReview } = require("../recommendations");
const { applyReview } = require("../../../utils/logcheck/recommendations/recommendations");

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

/** One icon of a consumable that was up in a fight; its mark only where the column is judged. */
function used(it, judged) {
    const lines = [["t", it.label], ["mid", it.better ? `Ersatz, besser: ${it.better}` : ""]];
    return icon({ icon: it.icon, itemId: it.itemId, spellId: it.itemId ? 0 : it.auraId, cls: judged ? (it.better ? "sub" : "ok") : "", lines, label: it.label });
}

/**
 * The consumables of one column in one fight. Every elixir the raider drank in the raid keeps its place, grey in the
 * fights it was not up, so a gap shows as a hole in the column.
 */
function columnTd(report, r, col, fid) {
    const c = r.cells.find((x) => x.key === col.key);
    if (c.nodata || c.pct) return td(NONE);
    const up = c.items.filter((it) => it.fightIds.includes(fid));
    if (col.required) {
        if (up.length) return td(icons(up.map((it) => used(it, true))));
        return td(absent(recommended(r.spec, col.key)[0], { icon: (report.icons && report.icons[col.key]) || FALLBACK_ICON[col.key], tone: "bad", tip: `${LABEL[col.key]} fehlt`, sub: "" }));
    }
    const at = (it) => (STAT_ORDER.includes(it.stat) ? STAT_ORDER.indexOf(it.stat) : STAT_ORDER.length);
    const list = [...c.items].sort((a, b) => at(a) - at(b));
    return td(icons(list.map((it) => (up.includes(it) ? used(it, false) : absent(it, { tone: "", tip: "Elixier fehlt", sub: "" })))));
}

/** "Je Kampf": the consumables in each boss fight the raider was in, and the death there. */
function fightTable(report, r) {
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
    const deathTd = (d) => {
        if (!d) return td("");
        const by = killer(d);
        return td(`<span class="nr">${icon({ icon: by.icon, spellId: by.spellId, lines: [["t", by.label], ["m", `Gestorben nach ${clock(d.at)}`]], label: by.label })}<b class="n">${clock(d.at)}</b></span>`);
    };
    const rows = mine.map((f) => `<tr${f.kill ? "" : " class=\"wipe\""}>${td(boss(f, tries.get(f.boss)))}${COLUMNS.map((col) => columnTd(report, r, col, f.id)).join("")}${deathTd(deathIn.get(f.id))}</tr>`).join("");
    return scroll(`<table class="grid perfight">${head(["", ...COLUMNS.map((col) => col.label), ...(deathIn.size ? ["Tod"] : [""])])}<tbody>${rows}</tbody></table>`);
}

/** The gear per slot: the item with its mark, and for a gap the enchant to take in words. */
function gearTable(r) {
    if (!r.armory.length) return "<p class=\"note\">Keine Ausrüstung im Log.</p>";
    const place = (a) => (SLOT_ORDER.includes(Number(a.slot)) ? SLOT_ORDER.indexOf(Number(a.slot)) : SLOT_ORDER.length);
    const rows = [...r.armory].sort((a, b) => place(a) - place(b)).map((a) => {
        const e = a.enchant || {};
        const tone = e.status === "missing" ? "bad" : e.status === "bad" ? "mid" : "";
        const gap = tone && { slot: Number(a.slot), slotName: a.slotName, word: tone === "bad" ? "fehlt" : "schwach", tone, label: e.reason || "" };
        const fix = tone ? betterEnchant(a) : null;
        const text = fix ? fix.text : tone === "bad" ? "Verzauberung fehlt" : e.reason || "Verzauberung schwach";
        const hint = tone ? `<small class="${tone}">${esc(text)}</small>` : "";
        const pic = gap ? gapIcon(r, gap) : gearIcon(a, e.status === "ok" ? "ok" : "");
        return `<tr><td><span class="rd">${pic}<span class="bn"><span class="qn iq${Number(a.quality) || 0}">${esc(a.itemName)}</span>${hint}</span></span></td><td class="muted">${esc(a.slotName)}</td><td class="muted">${a.itemLevel ? `<span data-tip="Gegenstandsstufe">${esc(String(a.itemLevel))}</span>` : ""}</td></tr>`;
    }).join("");
    return scroll(`<table class="grid gear"><tbody>${rows}</tbody></table>`);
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
    const recs = visibleRecs(report, r.name, user) > 0;
    const body = `<div class="fa">
<nav class="fa-nav"><a class="mlink" href="/r/${esc(report.id)}">Zum Raid</a><span class="sp"></span>${prev}${next}<button type="button" class="btn btn-ghost btn-sm" data-copy>Link kopieren</button></nav>
<header class="fa-head"><div><h1 class="rd"><img src="${esc(pic)}" alt=""><span class="rn" style="--cc:${esc(color)}">${esc(r.name)}</span></h1><p class="meta">${sub}</p><p class="lead">${esc(summary(r))}</p></div></header>
${renderPrepGrid(report, [r], null, { solo: true })}
<div class="cols">
<section><h2 class="h2">Je Kampf</h2>${fightTable(report, r)}</section>
<section><h2 class="h2">Ausrüstung</h2>${gearTable(r)}</section>
</div>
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
