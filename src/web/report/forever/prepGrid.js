// The preparation tab of the Forever report as a grid ("Raster"): every thing has its
// fixed column, so the same item stands below itself and an empty cell reads as "not
// used". Elixirs stack in Forever and only the strongest per stat counts, so there is
// one column per stat (the aura's `stat` in foreverConsumables.json), grouped into
// attack, spells, mana and defence; potions have one per group. The raiders stand by
// role. Below it the enchants, one column per slot that is judged, only gaps with an
// icon. The same rows as prepTable.js (the "Liste"), over all fights or for a picked one.

const { esc } = require("../layout");
const { icon, missing, gearIcon } = require("./icons");
const { ROLE_NAME, ROLE_ORDER } = require("./model");
const { raiderCell, FALLBACK_ICON, LABEL, LEGACY_SUB, WEAPON_ICON, NO_DATA } = require("./prepTable");

/** The elixir columns: which stats share one, in which group. \u00ad = soft hyphen for the narrow heads. */
const ELIXIR_GROUPS = [
    { label: "Angriff", cols: [
        { label: "Beweg\u00adlichkeit", stats: ["agility"] },
        { label: "Stärke", stats: ["strength"] },
        { label: "Angriffs\u00adkraft", stats: ["attackPower"] },
        { label: "Körper\u00adschaden", stats: ["physicalDamage"] },
    ] },
    { label: "Zauber", cols: [
        { label: "Zauber\u00admacht", stats: ["spellPower"] },
        { label: "Feuer", stats: ["firePower"] },
        { label: "Frost", stats: ["frostPower"] },
        { label: "Schatten", stats: ["shadowPower"] },
        { label: "Natur", stats: ["naturePower"] },
        { label: "Heilig", stats: ["holyPower"] },
        { label: "Heilung", stats: ["healing"] },
    ] },
    { label: "Mana", cols: [
        { label: "Intelli\u00adgenz", stats: ["intellect"] },
        { label: "Willens\u00adkraft", stats: ["spirit"] },
        { label: "Mana\u00adregen.", tip: "Mana alle 5 Sekunden", stats: ["mp5"] },
    ] },
    { label: "Schutz", cols: [
        { label: "Rüstung", stats: ["armor"] },
        { label: "Leben", stats: ["health"] },
        { label: "Lebens\u00adregen.", tip: "Gesundheitsregeneration", stats: ["healthRegen"] },
        { label: "Abwehr", tip: "Widerstand, Ausweichen oder Arthas' Gabe", stats: ["resistance", "dodge", "enemyDamageTaken"] },
    ] },
];
const KNOWN_STATS = new Set(ELIXIR_GROUPS.flatMap((g) => g.cols.flatMap((c) => c.stats)));

const POTION_COLS = [
    { key: "combat", label: "Kampf" },
    { key: "mana", label: "Mana" },
    { key: "healing", label: "Heilung" },
    { key: "protection", label: "Schutz" },
];
const KNOWN_POTIONS = new Set(POTION_COLS.map((c) => c.key));

/** WCL slots in the order of the character window. */
const SLOT_ORDER = [0, 1, 2, 14, 4, 8, 9, 5, 6, 7, 10, 11, 12, 13, 15, 16, 17];
const GROUP_NAME = { ...ROLE_NAME, tank: "Tanks" };

const cellOf = (row, key) => row.cells.find((c) => c.key === key);
const inElixirCol = (col, it) => (col.rest ? !KNOWN_STATS.has(it.stat) : col.stats.includes(it.stat));
const inPotionCol = (col, it) => (col.rest ? !KNOWN_POTIONS.has(it.group) : it.group === col.key);

/** An icon with its short word below; the word's line is always there, so icons stay in line. */
function tile(pic, word = "", tone = "", tip = "") {
    return `<span class="tl">${pic}<small${tone ? ` class="${tone}"` : ""}${tip ? ` data-tip="${esc(tip)}"` : ""}>${esc(word)}</small></span>`;
}

function td(tiles, cls = "") {
    return `<td${cls ? ` class="${cls}"` : ""}>${tiles ? `<span class="tls">${tiles}</span>` : ""}</td>`;
}

/** One worn consumable: Wowhead's tooltip, or ours where a better one exists. */
function itemIcon(it, scope) {
    const base = { icon: it.icon, itemId: it.itemId, spellId: it.itemId ? 0 : it.auraId, label: it.label };
    if (!it.better) return icon(base);
    return icon({ ...base, cls: "sub", tip: it.label, tipSub: [`Ersatz, besser: ${it.better}`, scope].filter(Boolean).join(" · ") });
}

/** Flask and food: the item, below it the gap ("11/13") or "Ersatz". */
function requiredTd(cell, report, picked, cls = "") {
    if (cell.nodata) return `<td${cls ? ` class="${cls}"` : ""}>${NO_DATA}</td>`;
    const generic = (report.icons && report.icons[cell.key]) || FALLBACK_ICON[cell.key];
    if (cell.pct) {
        const pic = icon({ icon: generic, cls: cell.have ? "" : "miss bad", tip: `${LABEL[cell.key]}: ${cell.have} % der Kämpfe`, tipSub: LEGACY_SUB });
        return td(tile(pic, cell.have < 100 ? `${cell.have} %` : "", cell.tone), cls);
    }
    if (!cell.items.length) {
        const scope = picked ? "in diesem Kampf" : `in keinem von ${cell.of} Kämpfen`;
        return td(tile(missing(generic, "bad", `Kein ${LABEL[cell.key]}`, scope), "fehlt", "bad"), cls);
    }
    const gap = !picked && cell.have < cell.of;
    return td(cell.items.map((it, i) => {
        const pic = itemIcon(it, picked ? "" : `in ${it.fights} von ${cell.of} Kämpfen`);
        if (gap && i === 0) return tile(pic, `${cell.have}/${cell.of}`, cell.tone, `Fehlte in ${cell.of - cell.have} von ${cell.of} Kämpfen`);
        return it.better && !gap ? tile(pic, "Ersatz", "mid") : tile(pic);
    }).join(""), cls);
}

function weaponTd(w) {
    const on = w.item ? `auf ${w.item.itemName}` : "";
    const pic = (w.item && w.item.icon) || WEAPON_ICON;
    if (w.state === "missing") return td(tile(missing(pic, "bad", "Waffe ohne Öl, Stein oder Gift", on), "fehlt", "bad"));
    if (w.state !== "ok") return "<td><span class=\"none\" data-tip=\"Nicht bewertet\" data-tip-sub=\"Keine Waffe im Log oder eine Klasse ohne Waffenöl\">–</span></td>";
    const t = w.treatment;
    return td(tile(t
        ? icon({ icon: t.icon, itemId: t.itemId, cls: "ok", tip: t.label, tipSub: on, label: t.label })
        : icon({ icon: pic, cls: "ok", tip: "Öl, Stein oder Gift auf der Waffe", tipSub: on, label: "Waffe behandelt" })));
}

/** In how many fights any elixir was up: the one elixir figure that is judged. */
function elixirSumTd(cell, picked) {
    if (cell.nodata) return `<td class="gl">${NO_DATA}</td>`;
    if (cell.pct) return `<td class="gl"><span class="${cell.tone}" data-tip="${cell.have} % der Kämpfe" data-tip-sub="${esc(LEGACY_SUB)}">${cell.have} %</span></td>`;
    if (!cell.have) return "<td class=\"gl\"><span class=\"mid\">keins</span></td>";
    if (picked) return `<td class="gl">${cell.items.length}</td>`;
    return `<td class="gl"><span class="${cell.tone}">${cell.have < cell.of ? `${cell.have}/${cell.of}` : "alle"}</span></td>`;
}

/** The elixirs of one stat; the count below only when it was not up in every fight. */
function elixirTd(cell, col, picked) {
    const tiles = cell.items.filter((it) => inElixirCol(col, it)).map((it) => {
        const scope = picked ? "" : `in ${it.fights} von ${cell.of} Kämpfen`;
        return !picked && it.fights < cell.of ? tile(itemIcon(it, scope), `${it.fights}/${cell.of}`, "", scope) : tile(itemIcon(it, scope));
    });
    return td(tiles.join(""), col.first ? "gl" : "");
}

function potionTd(p, col) {
    const tiles = p.items.filter((it) => inPotionCol(col, it))
        .map((it) => tile(icon({ icon: it.icon, itemId: it.itemId, label: `${it.count} × ${it.label}` }), `${it.count}×`));
    return td(tiles.join(""), col.first ? "gl" : "");
}

/** The groups with only the columns someone fills; a stat the table does not know goes to "Andere". */
function elixirColumns(rows) {
    const used = new Set(rows.flatMap((r) => cellOf(r, "elixir").items.map((it) => it.stat)));
    const groups = ELIXIR_GROUPS
        .map((g) => ({ label: g.label, cols: g.cols.filter((c) => c.stats.some((s) => used.has(s))) }))
        .filter((g) => g.cols.length);
    if ([...used].some((s) => !KNOWN_STATS.has(s))) groups.push({ label: "Andere", cols: [{ label: "", rest: true }] });
    return groups.map((g) => ({ ...g, cols: g.cols.map((c, i) => ({ ...c, first: i === 0 })) }));
}

function potionColumns(rows) {
    const used = new Set(rows.flatMap((r) => r.potions.items.map((it) => it.group)));
    const cols = POTION_COLS.filter((c) => used.has(c.key));
    if ([...used].some((g) => !KNOWN_POTIONS.has(g))) cols.push({ label: "Andere", rest: true });
    return cols.map((c, i) => ({ ...c, first: i === 0 }));
}

/** The raiders by role, each role under its own line when there is more than one. */
function byRole(rows, columns, rowHtml) {
    const groups = ROLE_ORDER.map((role) => ({ role, list: rows.filter((r) => r.role === role) })).filter((g) => g.list.length);
    return groups.map((g) => {
        const head = groups.length > 1 ? `<tr class="grp"><th scope="rowgroup" colspan="${columns}"><span>${esc(GROUP_NAME[g.role])}</span></th></tr>` : "";
        return `<tbody>${head}${g.list.map(rowHtml).join("")}</tbody>`;
    }).join("");
}

/** "80 %" of the fights over the whole raid, for flask, food and the elixirs. */
function share(rows, key) {
    const list = rows.map((r) => cellOf(r, key)).filter((c) => !c.nodata && !c.pct && c.of);
    const of = list.reduce((s, c) => s + c.of, 0);
    return of ? `${Math.round((list.reduce((s, c) => s + c.have, 0) * 100) / of)} %` : "–";
}

/** A head or foot cell. */
function cell(tag, text, o = {}) {
    const attrs = [
        o.span ? `colspan="${o.span}"` : "", o.tall ? "rowspan=\"2\"" : "",
        o.cls ? `class="${o.cls}"` : "", o.tip ? `data-tip="${esc(o.tip)}"` : "",
    ].filter(Boolean).join(" ");
    return `<${tag}${attrs ? ` ${attrs}` : ""}>${esc(text)}</${tag}>`;
}

function consumableHead(elixirs, potions, picked) {
    const sub = (c) => cell("th", c.label, { cls: c.first ? "gl" : "", tip: c.tip });
    const group = (label, cols) => cell("th", label, { span: cols.length, cls: "gl gh" });
    return `<thead><tr>${cell("th", "Raider", { tall: true })}${
        cell("th", "Fläsch\u00adchen", { tall: true, cls: "gl" })}${
        cell("th", "Essen", { tall: true })}${
        cell("th", "Waffe", { tall: true, tip: "Öl, Stein oder Gift auf der Waffe" })}${
        cell("th", "Elixiere", { tall: true, cls: "gl", tip: picked ? "Wie viele Elixiere in diesem Kampf" : "In wie vielen Kämpfen mindestens ein Elixier aktiv war" })}${
        elixirs.map((g) => group(g.label, g.cols)).join("")}${
        potions.length ? group("Tränke", potions) : ""}</tr><tr>${elixirs.flatMap((g) => g.cols).map(sub).join("")}${potions.map(sub).join("")}</tr></thead>`;
}

function consumableFoot(rows, cols, potions) {
    const judged = rows.filter((r) => r.weapon.state !== "none");
    const treated = judged.filter((r) => r.weapon.state === "ok").length;
    const users = (c) => rows.filter((r) => cellOf(r, "elixir").items.some((it) => inElixirCol(c, it))).length;
    const drunk = (c) => rows.flatMap((r) => r.potions.items).filter((it) => inPotionCol(c, it)).reduce((n, it) => n + it.count, 0);
    return `<tfoot><tr><td>Raid</td>${
        cell("td", share(rows, "flask"), { cls: "gl", tip: "der Kämpfe mit Fläschchen" })}${
        cell("td", share(rows, "food"), { tip: "der Kämpfe mit Essen" })}${
        cell("td", judged.length ? `${treated}/${judged.length}` : "–", { tip: "Waffen behandelt" })}${
        cell("td", share(rows, "elixir"), { cls: "gl", tip: "der Kämpfe mit Elixier" })}${
        cols.map((c) => cell("td", `${users(c)}/${rows.length}`, { cls: c.first ? "gl" : "", tip: "Raider mit diesem Elixier" })).join("")}${
        potions.map((c) => cell("td", `${drunk(c)}×`, { cls: c.first ? "gl" : "", tip: "im ganzen Raid" })).join("")}</tr></tfoot>`;
}

function consumableGrid(report, rows, picked) {
    const elixirs = elixirColumns(rows);
    const cols = elixirs.flatMap((g) => g.cols);
    const potions = picked ? [] : potionColumns(rows);
    const row = (r) => {
        const elixir = cellOf(r, "elixir");
        return `<tr>${raiderCell(r, report.id)}${requiredTd(cellOf(r, "flask"), report, picked, "gl")}${requiredTd(cellOf(r, "food"), report, picked)}${weaponTd(r.weapon)}${elixirSumTd(elixir, picked)}${cols.map((c) => elixirTd(elixir, c, picked)).join("")}${potions.map((c) => potionTd(r.potions, c)).join("")}</tr>`;
    };
    return `<div class="scroll"><table class="g grid">${consumableHead(elixirs, potions, picked)}${byRole(rows, 5 + cols.length + potions.length, row)}${consumableFoot(rows, cols, potions)}</table></div>`;
}

/** The slots worth a column: judged on someone, or with a gap. */
function gearSlots(rows) {
    const names = new Map();
    for (const r of rows) {
        for (const a of r.armory) {
            if (["ok", "bad", "missing"].includes((a.enchant || {}).status)) names.set(Number(a.slot), a.slotName);
        }
        for (const g of r.gear.gaps) if (!names.has(g.slot)) names.set(g.slot, g.slotName);
    }
    const at = (s) => (SLOT_ORDER.includes(s) ? SLOT_ORDER.indexOf(s) : SLOT_ORDER.length);
    return [...names].map(([slot, label]) => ({ slot, label })).sort((a, b) => at(a.slot) - at(b.slot));
}

function gearTd(r, slot, cls) {
    const at = cls ? ` class="${cls}"` : "";
    const item = r.armory.find((a) => Number(a.slot) === slot);
    const gap = r.gear.gaps.find((g) => g.slot === slot);
    if (gap) return td(tile(item ? gearIcon(item) : `<span class="ii miss ${gap.tone}"></span>`, gap.word, gap.tone, gap.label), cls);
    if (!item) return `<td${at}></td>`;
    if ((item.enchant || {}).status !== "ok") return `<td${at}><span class="none" data-tip="Nicht bewertet">–</span></td>`;
    return `<td${at}><span class="okc" data-tip="${esc(item.itemName || "")}" data-tip-sub="Verzauberung in Ordnung">✓</span></td>`;
}

function gearGrid(report, rows) {
    const slots = gearSlots(rows);
    if (!slots.length) return "";
    const line = (i) => (i ? "" : "gl");
    const row = (r) => `<tr>${raiderCell(r, report.id)}${r.armory.length ? slots.map((s, i) => gearTd(r, s.slot, line(i))).join("") : `<td class="gl" colspan="${slots.length}"><span class="none">keine Ausrüstung im Log</span></td>`}</tr>`;
    const gaps = (s) => rows.filter((r) => r.gear.gaps.some((g) => g.slot === s.slot)).length;
    const foot = slots.map((s, i) => {
        const n = gaps(s);
        return cell("td", n ? `${n} ${n === 1 ? "Lücke" : "Lücken"}` : "–", { cls: line(i) });
    }).join("");
    return `<h2 class="h2">Verzauberungen</h2><div class="scroll"><table class="g grid enchants"><thead><tr>${cell("th", "Raider")}${slots.map((s, i) => cell("th", s.label, { cls: line(i) })).join("")}</tr></thead>${byRole(rows, 1 + slots.length, row)}<tfoot><tr><td>Raid</td>${foot}</tr></tfoot></table></div>`;
}

/**
 * The preparation tab as a grid: the consumables, below them the enchants per slot.
 * @param {object} report
 * @param {Array} rows  model.raiders(), already filtered by role and fight
 * @param {number|null} picked
 */
function renderPrepGrid(report, rows, picked) {
    if (!rows.length) return "<p class=\"note\">Niemand passt zur Auswahl.</p>";
    return consumableGrid(report, rows, picked) + gearGrid(report, rows);
}

module.exports = { renderPrepGrid, KNOWN_STATS };
