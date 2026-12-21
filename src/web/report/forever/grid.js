// What the lists of the Forever report share: the raider and the boss at the start of a
// row, the bands by role, the number in front of a cell's icons and the bar for a share.
// A row's marks are always the same: green check fine, orange "!" weak, red cross missing
// (a boss: check for a kill, cross for a wipe). Every word but the names is in a tooltip.

const { esc } = require("../layout");
const { classIconUrl, iconUrl } = require("../widgets");
const { bossIconUrl } = require("../../../config/data/bosses");
const { icon } = require("./icons");
const { classLabel, classColor } = require("./model");
const { clock, outcome } = require("./parts");

/** The bands of a raider list, in order. */
const BANDS = [
    { key: "tank", label: "Tanks" }, { key: "healer", label: "Heiler" },
    { key: "physical", label: "Physischer Schaden" }, { key: "caster", label: "Zauberer" },
];
/** Elixirs only a physical damage dealer drinks, for a log without the spec (agility is no sign: casters take it for crit). */
const PHYSICAL_STATS = new Set(["strength", "attackPower", "physicalDamage"]);
/** A boss without a picture of its own. */
const BOSS_ICON = "inv_misc_head_dragon_01";

const NONE = "<span class=\"none\">–</span>";

const td = (content) => `<td>${content}</td>`;
const icons = (list) => (list.length ? `<span class="ics">${list.join("")}</span>` : "");
const head = (labels) => `<thead><tr>${labels.map((l) => `<th>${l}</th>`).join("")}</tr></thead>`;
const scroll = (table) => `<div class="scroll">${table}</div>`;

/** Hunters stand with the physical damage, whatever their range. */
function bandOf(r) {
    if (r.role === "tank" || r.role === "healer") return r.role;
    if (r.role === "melee" || r.type === "Hunter") return "physical";
    if (r.role === "ranged") return "caster";
    return r.cells.find((c) => c.key === "elixir").items.some((it) => PHYSICAL_STATS.has(it.stat)) ? "physical" : "caster";
}

/** The raiders by role, each band in its colour; the same order on every tab. */
function bandBodies(rows, line) {
    return BANDS.map((b) => {
        const list = rows.filter((r) => bandOf(r) === b.key).sort((x, y) => (x.type + x.spec).localeCompare(y.type + y.spec));
        return list.length ? `<tbody class="band ${b.key}" aria-label="${esc(b.label)}">${list.map(line).join("")}</tbody>` : "";
    }).join("");
}

/** The spec icon and the name (a link to the raider's page); class and spec are the tooltip. */
function raider(r, reportId) {
    const img = r.info && r.info.icon ? iconUrl(r.info.icon) : classIconUrl(r.type);
    const color = `style="--cc:${esc(classColor(r.type) || "currentColor")}"`;
    const name = r.idx >= 0 ? `<a class="rn" href="/r/${esc(reportId)}/p/${r.idx}" ${color}>${esc(r.name)}</a>` : `<span class="rn" ${color}>${esc(r.name)}</span>`;
    const spec = [r.info ? r.info.label : "", classLabel(r.type)].filter(Boolean).join(" ");
    return `<span class="rd"><img src="${esc(img)}" alt="" data-tip="${esc(spec)}">${name}</span>`;
}

/**
 * The boss picture with its mark and the name; the try stands small below a boss fought more than once.
 * @param {object} f  a fight of model.fightList() ({ boss, try, kill, encounterId, duration, … })
 * @param {number} tries  how often the boss was fought
 * @param {string} [href]  makes the name a link
 */
function boss(f, tries, href = "") {
    const lines = [["t", f.boss], [f.kill ? "ok" : "bad", outcome(f)], ["m", f.duration ? `Dauer ${clock(f.duration)}` : ""]];
    const pic = icon({ src: bossIconUrl(f.encounterId), icon: BOSS_ICON, cls: f.kill ? "ok" : "gap-bad", lines, label: outcome(f) });
    const attempt = tries > 1 ? `<small>Versuch ${f.try}</small>` : "";
    const name = `<span class="bn">${esc(f.boss)}${attempt}</span>`;
    return `<span class="rd boss">${pic}${href ? `<a href="${esc(href)}">${name}</a>` : name}</span>`;
}

/** The number before a cell's icons, in the headline font. */
function count(n, tip = "", lines = []) {
    const attrs = lines.length ? ` data-tip="${esc(tip)}" data-tip-lines="${esc(JSON.stringify([["t", tip], ...lines]))}"` : tip ? ` data-tip="${esc(tip)}"` : "";
    return `<b class="n"${attrs}>${esc(String(n))}</b>`;
}

/** A share in percent as a filled bar with its number; tone "ok", "mid" or "bad". */
function bar(pct, tone, tip, tipSub = "") {
    const v = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
    return `<span class="up ${tone}" data-tip="${esc(tip)}"${tipSub ? ` data-tip-sub="${esc(tipSub)}"` : ""}><i style="width:${v}%"></i><b>${v} %</b></span>`;
}

module.exports = { NONE, td, icons, head, scroll, bandBodies, raider, boss, count, bar };
