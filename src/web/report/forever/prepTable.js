// The preparation table of the Forever report (variant A, the "Details"; prepGrid.js draws
// the same rows as icons only, for the first look): one row per raider,
// the gear in a short text, then flask, food, elixirs, weapon and potions as the
// icons of what was worn. Counted over the raider's own boss fights; with a fight
// picked only "there" or "missing" is shown and the potions (totals only) leave.

const { esc } = require("../layout");
const { classIconUrl, iconUrl } = require("../widgets");
const { icon, missing, gearIcon } = require("./icons");
const { classLabel, classColor, ROLE_NAME } = require("./model");
const { th } = require("./parts");

const FALLBACK_ICON = { flask: "inv_potion_97", food: "inv_misc_food_01", elixir: "inv_potion_168" };
const LABEL = { flask: "Fläschchen", food: "Essen", elixir: "Elixier" };
const NONE = "<span class=\"none\">–</span>";
const LEGACY_SUB = "Vor dem Update ausgewertet, die einzelnen Items fehlen. Erneut auswerten zeigt jedes mit Tooltip.";
/** The weapon column's icon when the log names no main hand: an oil flask. */
const WEAPON_ICON = "inv_potion_105";
const NO_DATA = "<span class=\"none\" data-tip=\"Keine Daten\" data-tip-sub=\"Zu diesem Raider stehen keine Verbrauchsgüter im Log.\">–</span>";

function raiderCell(r, reportId) {
    const pic = r.info && r.info.icon ? iconUrl(r.info.icon) : classIconUrl(r.type);
    const who = [classLabel(r.type), r.info ? r.info.label : ""].filter(Boolean).join(", ");
    const name = r.idx >= 0
        ? `<a class="rn" href="/r/${esc(reportId)}/p/${r.idx}" style="--cc:${esc(classColor(r.type) || "currentColor")}">${esc(r.name)}</a>`
        : `<span class="rn" style="--cc:${esc(classColor(r.type) || "currentColor")}">${esc(r.name)}</span>`;
    return `<td data-v="${esc(r.name.toLowerCase())}"><span class="who"><img class="si" src="${esc(pic)}" alt="" data-tip="${esc(who)}" data-tip-sub="${esc(ROLE_NAME[r.role] || "")}">${name}</span></td>`;
}

/**
 * The gear: the items with a gap as their icons (Wowhead's tooltip with the enchant
 * on hover), then the short text; on a narrow screen the text gives way to the count.
 */
function gearTd(r) {
    if (!r.gear.count && !r.armory.length) return `<td data-v="-1">${NONE}</td>`;
    if (!r.gear.count) return "<td data-v=\"0\"><span class=\"okt\">in Ordnung</span></td>";
    const weight = r.gear.count + (r.gear.tone === "bad" ? 100 : 0);
    const items = r.gear.slots.map((slot) => r.armory.find((a) => Number(a.slot) === Number(slot))).filter(Boolean);
    const icons = items.map((a) => gearIcon(a)).join("");
    const tip = ` data-tip="${esc(r.gear.lines[0])}" data-tip-sub="${esc(r.gear.lines.slice(1).join(" · "))}"`;
    const short = `${r.gear.count} ${r.gear.count === 1 ? "Lücke" : "Lücken"}`;
    return `<td data-v="${weight}"><span class="cc gear">${icons}<span class="gt ${r.gear.tone}"${tip}><span class="lg">${esc(r.gear.text)}</span><span class="sh">${esc(short)}</span></span></span></td>`;
}

/** One consumable column of a raider. */
function consumableTd(cell, report, picked) {
    if (cell.nodata) return `<td data-v="-1">${NO_DATA}</td>`;
    const generic = (report.icons && report.icons[cell.key === "elixir" ? "battle" : cell.key]) || FALLBACK_ICON[cell.key];
    if (cell.pct) {
        // a report built before the icon lists knows only the share, not which items
        const pic = icon({ icon: generic, cls: cell.have ? "" : `miss ${cell.required ? "bad" : "mid"}`, tip: `${LABEL[cell.key]}: ${cell.have} % der Kämpfe`, tipSub: LEGACY_SUB });
        return `<td data-v="${cell.have}"><span class="cc">${pic}${cell.have < 100 ? `<span class="gap ${cell.tone}">${cell.have} %</span>` : ""}</span></td>`;
    }
    const of = cell.of;
    const v = of ? Math.round((cell.have * 1000) / of) : 0;
    if (!cell.items.length) {
        const tone = cell.required ? "bad" : "mid";
        const sub = picked ? "in diesem Kampf" : `in keinem von ${of} Kämpfen`;
        return `<td data-v="${v}"><span class="cc">${missing(generic, tone, `Kein ${LABEL[cell.key]}`, sub)}</span></td>`;
    }
    const icons = cell.items.map((it) => {
        const scope = picked ? "" : `in ${it.fights} von ${of} Kämpfen`;
        if (it.better) {
            return icon({ icon: it.icon, itemId: it.itemId, spellId: it.itemId ? 0 : it.auraId, cls: "sub", tip: it.label, tipSub: [`Ersatz, besser: ${it.better}`, scope].filter(Boolean).join(" · ") });
        }
        return icon({ icon: it.icon, itemId: it.itemId, spellId: it.itemId ? 0 : it.auraId, label: it.label });
    }).join("");
    const gap = !picked && cell.have < of
        ? `<span class="gap ${cell.tone}" data-tip="Fehlte in ${of - cell.have} von ${of} Kämpfen">${cell.have} von ${of}</span>`
        : "";
    return `<td data-v="${v}"><span class="cc${cell.key === "elixir" ? " many" : ""}">${icons}${gap}</span></td>`;
}

/**
 * The weapon's state as the main hand's icon with a check mark, or as a missing tile.
 * A stone or oil the table names by its enchant id (foreverConsumables.json "weapon")
 * shows as that item, linked to Wowhead; any other treatment (a poison, Windfury) keeps
 * the main hand's icon with the page's tooltip.
 */
function weaponTd(w) {
    const on = w.item ? `auf ${w.item.itemName}` : "";
    const pic = (w.item && w.item.icon) || WEAPON_ICON;
    if (w.state === "ok" && w.treatment) {
        return `<td data-v="2"><span class="cc">${icon({ icon: w.treatment.icon, itemId: w.treatment.itemId, cls: "ok", tip: w.treatment.label, tipSub: on, label: w.treatment.label })}</span></td>`;
    }
    if (w.state === "ok") {
        return `<td data-v="2"><span class="cc">${icon({ icon: pic, cls: "ok", tip: "Öl, Stein oder Gift auf der Waffe", tipSub: on, label: "Waffe behandelt" })}</span></td>`;
    }
    if (w.state === "missing") return `<td data-v="0"><span class="cc">${missing(pic, "bad", "Waffe ohne Öl, Stein oder Gift", on)}</span></td>`;
    return "<td data-v=\"1\"><span class=\"none\" data-tip=\"Nicht bewertet\" data-tip-sub=\"Keine Waffe im Log oder eine Klasse ohne Waffenöl\">–</span></td>";
}

function potionTd(p) {
    if (!p.items.length) return `<td data-v="0">${NONE}</td>`;
    const icons = p.items.map((it) => icon({ icon: it.icon, itemId: it.itemId, count: it.count, label: `${it.count} × ${it.label}` })).join("");
    return `<td data-v="${p.total}"><span class="cc many">${icons}</span></td>`;
}

/** The footer row: what the whole raid looks like per column. */
function footRow(rows, picked) {
    const withGaps = rows.filter((r) => r.gear.count).length;
    const share = (i) => {
        const list = rows.map((r) => r.cells[i]).filter((c) => !c.nodata && !c.pct && c.of);
        const of = list.reduce((s, c) => s + c.of, 0);
        return of ? `${Math.round((list.reduce((s, c) => s + c.have, 0) * 100) / of)} % der Kämpfe` : "–";
    };
    const judged = rows.filter((r) => r.weapon.state !== "none");
    const treated = judged.filter((r) => r.weapon.state === "ok").length;
    const potions = rows.reduce((s, r) => s + r.potions.total, 0);
    return `<tfoot><tr><td>Raid</td><td>${withGaps ? `${withGaps} mit Lücken` : "alle in Ordnung"}</td>${rows[0].cells.map((c, i) => `<td>${share(i)}</td>`).join("")}<td>${judged.length ? `${treated} von ${judged.length} behandelt` : "–"}</td>${picked ? "" : `<td>${potions} Tränke</td>`}</tr></tfoot>`;
}

/**
 * The table.
 * @param {object} report
 * @param {Array} rows  model.raiders(), already filtered by role and fight
 * @param {number|null} picked
 */
function renderPrepTable(report, rows, picked) {
    if (!rows.length) return "<p class=\"note\">Niemand passt zur Auswahl.</p>";
    // soft hyphens (­) let the narrow grid break long words at a sensible place
    const head = `<thead><tr>${th("Raider")}${th("Aus­rüstung", { num: true })}${rows[0].cells.map((c) => th({ flask: "Fläsch­chen", food: "Essen", elixir: "Elixiere" }[c.key], { num: true })).join("")}${th("Waffe", { num: true, tip: "Öl, Stein oder Gift auf der Waffe" })}${picked ? "" : th("Tränke", { num: true, tip: "Über den ganzen Raid" })}</tr></thead>`;
    const body = rows.map((r) => `<tr>${raiderCell(r, report.id)}${gearTd(r)}${r.cells.map((c) => consumableTd(c, report, picked)).join("")}${weaponTd(r.weapon)}${picked ? "" : potionTd(r.potions)}</tr>`).join("");
    // the value columns after the name, for the narrow layout (name above, values below)
    const n = rows[0].cells.length + (picked ? 2 : 3);
    return `<table class="g prep" data-sort style="--n:${n}">${head}<tbody>${body}</tbody>${footRow(rows, picked)}</table>`;
}

module.exports = { renderPrepTable, raiderCell, FALLBACK_ICON, LABEL, LEGACY_SUB, WEAPON_ICON, NONE, NO_DATA };
