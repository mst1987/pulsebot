// The preparation tab of the Forever report as a grid ("Raster"), three tables without
// lines: the consumables with their names (flask, food, weapon, potions), the elixirs as
// a matrix and the enchants per slot. Every thing has its fixed column, so the same item
// stands below itself and an empty cell reads as "not used". Elixirs stack in Forever and
// only the strongest per stat counts, so there is one column per stat (the aura's `stat`
// in foreverConsumables.json), grouped into attack, spells, mana and defence. The raiders
// stand by role in every table. The same rows as prepTable.js (the "Liste"), over all
// fights or for a picked one.

const { esc } = require("../layout");
const { classIconUrl, iconUrl } = require("../widgets");
const { icon, missing, gearIcon } = require("./icons");
const { ROLE_NAME, ROLE_ORDER, classLabel, classColor, betterEnchant } = require("./model");
const { FALLBACK_ICON, LABEL, LEGACY_SUB, WEAPON_ICON, NO_DATA } = require("./prepTable");

/** The elixir columns: which stats share one, in which group. \u00ad = soft hyphen for the narrow heads. */
const ELIXIR_GROUPS = [
    { label: "Angriff", cols: [
        { label: "Beweg\u00adlichkeit", icon: "spell_holy_blessingofagility", stats: ["agility"] },
        { label: "Stärke", icon: "spell_nature_strength", stats: ["strength"] },
        { label: "Angriffs\u00adkraft", icon: "ability_warrior_battleshout", stats: ["attackPower"] },
        { label: "Körper\u00adschaden", icon: "ability_meleedamage", stats: ["physicalDamage"] },
    ] },
    { label: "Zauber", cols: [
        { label: "Zauber\u00admacht", icon: "spell_arcane_arcanepotency", stats: ["spellPower"] },
        { label: "Feuer", icon: "spell_fire_firebolt02", stats: ["firePower"] },
        { label: "Frost", icon: "spell_frost_frostbolt02", stats: ["frostPower"] },
        { label: "Schatten", icon: "spell_shadow_shadowbolt", stats: ["shadowPower"] },
        { label: "Natur", icon: "spell_nature_lightning", stats: ["naturePower"] },
        { label: "Heilig", icon: "spell_holy_holybolt", stats: ["holyPower"] },
        { label: "Heilung", icon: "spell_holy_flashheal", stats: ["healing"] },
    ] },
    { label: "Mana", cols: [
        { label: "Intelli\u00adgenz", icon: "spell_holy_magicalsentry", stats: ["intellect"] },
        { label: "Willens\u00adkraft", icon: "spell_holy_divinespirit", stats: ["spirit"] },
        { label: "Mana\u00adregen.", icon: "spell_magic_managain", tip: "Mana alle 5 Sekunden", stats: ["mp5"] },
    ] },
    { label: "Schutz", cols: [
        { label: "Rüstung", icon: "spell_holy_devotionaura", stats: ["armor"] },
        { label: "Leben", icon: "spell_holy_wordfortitude", stats: ["health"] },
        { label: "Lebens\u00adregen.", icon: "spell_nature_rejuvenation", tip: "Gesundheitsregeneration", stats: ["healthRegen"] },
        { label: "Abwehr", icon: "spell_shadow_antimagicshell", tip: "Widerstand, Ausweichen oder Arthas' Gabe", stats: ["resistance", "dodge", "enemyDamageTaken"] },
    ] },
];
const KNOWN_STATS = new Set(ELIXIR_GROUPS.flatMap((g) => g.cols.flatMap((c) => c.stats)));

const POTION_COLS = [
    { key: "combat", label: "Kampf", icon: "ability_dualwield" },
    { key: "mana", label: "Mana", icon: "spell_magic_managain" },
    { key: "healing", label: "Heilung", icon: "spell_holy_flashheal" },
    { key: "protection", label: "Schutz", icon: "spell_holy_powerwordshield" },
];
const KNOWN_POTIONS = new Set(POTION_COLS.map((c) => c.key));

/** WCL slots in the order of the character window. */
const SLOT_ORDER = [0, 1, 2, 14, 4, 8, 9, 5, 6, 7, 10, 11, 12, 13, 15, 16, 17];
/** The game's own pictures of the empty slots; it draws none for the cloak, so a cape in grey. */
const SLOT_ICON = {
    0: "inv_helmet_03", 1: "inv_jewelry_necklace_07", 2: "inv_shoulder_22", 4: "inv_chest_plate16",
    5: "inv_belt_03", 6: "inv_pants_04", 7: "inv_boots_05", 8: "inv_bracer_07",
    9: "inv_gauntlets_05", 10: "inv_jewelry_ring_03", 11: "inv_jewelry_ring_03", 12: "inv_jewelry_talisman_07",
    13: "inv_jewelry_talisman_07", 14: "inv_misc_cape_18", 15: "inv_sword_27", 16: "inv_shield_04",
    17: "inv_weapon_bow_05",
};
const GAP_TIP = { fehlt: "Verzauberung fehlt", schwach: "Schwache Verzauberung", leer: "Kein Gegenstand" };
const GROUP_NAME = { ...ROLE_NAME, tank: "Tanks" };
const ROLE_ICON = {
    tank: "ability_warrior_defensivestance", healer: "spell_nature_healingtouch", melee: "ability_dualwield",
    ranged: "ability_marksmanship", dps: "ability_meleedamage",
};

const cellOf = (row, key) => row.cells.find((c) => c.key === key);
const inElixirCol = (col, it) => (col.rest ? !KNOWN_STATS.has(it.stat) : col.stats.includes(it.stat));
const inPotionCol = (col, it) => (col.rest ? !KNOWN_POTIONS.has(it.group) : it.group === col.key);

const pic = (name, cls = "") => `<img${cls ? ` class="${cls}"` : ""} src="${esc(iconUrl(name))}" alt="" loading="lazy">`;

/** An icon with its short word below; `cls` "n" makes the word a large number. */
function tile(img, word = "", tone = "", tip = "", cls = "") {
    const small = word ? `<small${tone ? ` class="${tone}"` : ""}${tip ? ` data-tip="${esc(tip)}"` : ""}>${esc(word)}</small>` : "";
    return `<span class="tl${cls ? ` ${cls}` : ""}">${img}${small}</span>`;
}

/** An icon with its name beside it and a small second line. */
function named(img, name, sub = "", o = {}) {
    return `<span class="nt">${img}<span><b${o.bad ? " class=\"bad\"" : ""}>${esc(name)}</b>${sub ? `<small${o.tone ? ` class="${o.tone}"` : ""}>${esc(sub)}</small>` : ""}</span></span>`;
}

function td(content, cls = "") {
    return `<td${cls ? ` class="${cls}"` : ""}>${content}</td>`;
}

const tiles = (list) => (list.length ? `<span class="tls">${list.join("")}</span>` : "");

/** The raider: spec icon, name in the class colour, the spec below. */
function raiderTd(r, reportId) {
    const img = r.info && r.info.icon ? iconUrl(r.info.icon) : classIconUrl(r.type);
    const color = `style="--cc:${esc(classColor(r.type) || "currentColor")}"`;
    const name = r.idx >= 0 ? `<a class="rn" href="/r/${esc(reportId)}/p/${r.idx}" ${color}>${esc(r.name)}</a>` : `<span class="rn" ${color}>${esc(r.name)}</span>`;
    const spec = [r.info ? r.info.label : "", classLabel(r.type)].filter(Boolean).join(" ");
    return `<td><span class="rd"><img src="${esc(img)}" alt=""><span>${name}<small>${esc(spec)}</small></span></span></td>`;
}

/** One worn consumable with its mark: a check, or the orange ! for a substitute and for one worn too rarely (`rare`). */
function itemIcon(it, scope, rare = false) {
    const base = { icon: it.icon, itemId: it.itemId, spellId: it.itemId ? 0 : it.auraId, label: it.label };
    if (!it.better) return icon(rare ? { ...base, cls: "sub", tip: "Nicht in jedem Kampf", tipSub: scope } : { ...base, cls: "ok" });
    return icon({ ...base, cls: "sub", tip: it.label, tipSub: [`Ersatz, besser: ${it.better}`, scope].filter(Boolean).join(" · ") });
}

/** Flask and food: the item with its name, below it the gap ("in 11 von 13 Kämpfen"); missing and substitute are marks on the icon. */
function requiredTd(cell, report, picked) {
    if (cell.nodata) return td(NO_DATA, "nc");
    const generic = (report.icons && report.icons[cell.key]) || FALLBACK_ICON[cell.key];
    if (cell.pct) {
        const img = icon({ icon: generic, cls: cell.have ? "" : "miss bad", tip: `${LABEL[cell.key]}: ${cell.have} % der Kämpfe`, tipSub: LEGACY_SUB });
        return td(named(img, `${cell.have} %`, "der Kämpfe", { bad: cell.tone === "bad", tone: cell.tone }), "nc");
    }
    if (!cell.items.length) {
        const scope = picked ? "in diesem Kampf" : `in keinem von ${cell.of} Kämpfen`;
        return td(missing(generic, "bad", `Kein ${LABEL[cell.key]}`, scope), "nc");
    }
    const gap = !picked && cell.have < cell.of;
    return td(cell.items.map((it, i) => {
        const img = itemIcon(it, picked ? "" : `in ${it.fights} von ${cell.of} Kämpfen`, gap && ["bad", "mid"].includes(cell.tone));
        if (gap && i === 0) return named(img, it.label, `in ${cell.have} von ${cell.of} Kämpfen`, { tone: cell.tone });
        return named(img, it.label);
    }).join(""), "nc");
}

function weaponTd(w) {
    const on = w.item ? `auf ${w.item.itemName}` : "";
    const img = (w.item && w.item.icon) || WEAPON_ICON;
    if (w.state === "missing") return td(missing(img, "bad", "Waffe ohne Öl, Stein oder Gift", on), "nc");
    if (w.state !== "ok") return td("<span class=\"none\" data-tip=\"Nicht bewertet\" data-tip-sub=\"Keine Waffe im Log oder eine Klasse ohne Waffenöl\">–</span>", "nc");
    const t = w.treatment;
    return td(t
        ? named(icon({ icon: t.icon, itemId: t.itemId, cls: "ok", tip: t.label, tipSub: on, label: t.label }), t.label)
        : named(icon({ icon: img, cls: "ok", tip: "Öl, Stein oder Gift auf der Waffe", tipSub: on, label: "Waffe behandelt" }), "behandelt"), "nc");
}

/** In how many fights any elixir was up: the one elixir figure that is judged. */
function elixirSumTd(cell, picked) {
    if (cell.nodata) return td(NO_DATA);
    if (cell.pct) return td(`<span class="sum ${cell.tone}" data-tip="${cell.have} % der Kämpfe" data-tip-sub="${esc(LEGACY_SUB)}">${cell.have} %</span>`);
    if (!cell.have) return td("<span class=\"sum mid\">keins</span>");
    if (picked) return td(`<span class="sum">${cell.items.length}</span>`);
    return td(`<span class="sum ${cell.tone}">${cell.have < cell.of ? `${cell.have}/${cell.of}` : "alle"}</span>`);
}

/** The elixirs of one stat; the count below only when it was not up in every fight. */
function elixirTd(cell, col, picked) {
    return td(tiles(cell.items.filter((it) => inElixirCol(col, it)).map((it) => {
        const scope = picked ? "" : `in ${it.fights} von ${cell.of} Kämpfen`;
        return !picked && it.fights < cell.of ? tile(itemIcon(it, scope), `${it.fights}/${cell.of}`, "", scope) : tile(itemIcon(it, scope));
    })), col.first ? "gl" : "");
}

function potionTd(p, col) {
    return td(tiles(p.items.filter((it) => inPotionCol(col, it))
        .map((it) => tile(icon({ icon: it.icon, itemId: it.itemId, label: `${it.count} × ${it.label}` }), `${it.count}×`, "", "", "n"))), col.first ? "gl" : "");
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

/** The raiders by role, each role under its own headline when there is more than one. */
function byRole(rows, columns, rowHtml) {
    const groups = ROLE_ORDER.map((role) => ({ role, list: rows.filter((r) => r.role === role) })).filter((g) => g.list.length);
    return groups.map((g) => {
        const head = groups.length > 1 ? `<tr class="grp"><th scope="rowgroup" colspan="${columns}"><span>${pic(ROLE_ICON[g.role])}${esc(GROUP_NAME[g.role])} <i>${g.list.length}</i></span></th></tr>` : "";
        return `<tbody>${head}${g.list.map((r, i) => `<tr${i % 2 ? "" : " class=\"odd\""}>${rowHtml(r)}</tr>`).join("")}</tbody>`;
    }).join("");
}

/** "80 %" of the fights over the whole raid, for flask, food and the elixirs. */
function share(rows, key) {
    const list = rows.map((r) => cellOf(r, key)).filter((c) => !c.nodata && !c.pct && c.of);
    const of = list.reduce((s, c) => s + c.of, 0);
    return of ? `${Math.round((list.reduce((s, c) => s + c.have, 0) * 100) / of)} % der Kämpfe` : "–";
}

/** A head or foot cell; `icon` stands above the word. */
function cell(tag, text, o = {}) {
    const attrs = [
        o.span ? `colspan="${o.span}"` : "", o.tall ? "rowspan=\"2\"" : "",
        o.cls ? `class="${o.cls}"` : "", o.tip ? `data-tip="${esc(o.tip)}"` : "",
    ].filter(Boolean).join(" ");
    return `<${tag}${attrs ? ` ${attrs}` : ""}>${o.icon ? pic(o.icon, "hi") : ""}${esc(text)}</${tag}>`;
}

const section = (iconName, title, table) => `<h2 class="gsec">${pic(iconName)}${esc(title)}</h2><div class="scroll">${table}</div>`;
const colHead = (c) => cell("th", c.label, { cls: c.first ? "gl" : "", tip: c.tip, icon: c.icon });
const groupHead = (label, cols) => cell("th", label, { span: cols.length, cls: "gl gh" });

/** Flask, food and weapon with their names, then the potions with their counts. */
function consumableTable(report, rows, picked) {
    const potions = picked ? [] : potionColumns(rows);
    const tall = potions.length > 0;
    const head = `<thead><tr>${cell("th", "", { tall })}${
        cell("th", "Fläschchen", { tall, cls: "nc", icon: FALLBACK_ICON.flask })}${
        cell("th", "Essen", { tall, cls: "nc", icon: FALLBACK_ICON.food })}${
        cell("th", "Waffe", { tall, cls: "nc", icon: WEAPON_ICON, tip: "Öl, Stein oder Gift auf der Waffe" })}${
        tall ? `${groupHead("Tränke", potions)}</tr><tr>${potions.map(colHead).join("")}` : ""}</tr></thead>`;
    const row = (r) => `${raiderTd(r, report.id)}${requiredTd(cellOf(r, "flask"), report, picked)}${requiredTd(cellOf(r, "food"), report, picked)}${weaponTd(r.weapon)}${potions.map((c) => potionTd(r.potions, c)).join("")}`;
    const judged = rows.filter((r) => r.weapon.state !== "none");
    const treated = judged.filter((r) => r.weapon.state === "ok").length;
    const drunk = (c) => rows.flatMap((r) => r.potions.items).filter((it) => inPotionCol(c, it)).reduce((n, it) => n + it.count, 0);
    const foot = `<tfoot><tr><td>Ganzer Raid</td>${
        cell("td", share(rows, "flask"), { cls: "nc" })}${
        cell("td", share(rows, "food"), { cls: "nc" })}${
        cell("td", judged.length ? `${treated} von ${judged.length} behandelt` : "–", { cls: "nc" })}${
        potions.map((c) => cell("td", `${drunk(c)}×`, { cls: c.first ? "gl" : "" })).join("")}</tr></tfoot>`;
    return `<table class="grid">${head}${byRole(rows, 4 + potions.length, row)}${foot}</table>`;
}

/** The elixirs: one column per stat. */
function elixirTable(report, rows, picked) {
    const groups = elixirColumns(rows);
    const cols = groups.flatMap((g) => g.cols);
    const tall = groups.length > 0;
    const sum = picked ? { label: "Anzahl", tip: "Wie viele Elixiere in diesem Kampf" } : { label: "Kämpfe", tip: "In wie vielen Kämpfen mindestens ein Elixier aktiv war" };
    const head = `<thead><tr>${cell("th", "", { tall })}${cell("th", sum.label, { tall, tip: sum.tip })}${groups.map((g) => groupHead(g.label, g.cols)).join("")}</tr>${tall ? `<tr>${cols.map(colHead).join("")}</tr>` : ""}</thead>`;
    const row = (r) => {
        const elixir = cellOf(r, "elixir");
        return `${raiderTd(r, report.id)}${elixirSumTd(elixir, picked)}${cols.map((c) => elixirTd(elixir, c, picked)).join("")}`;
    };
    const users = (c) => rows.filter((r) => cellOf(r, "elixir").items.some((it) => inElixirCol(c, it))).length;
    const foot = `<tfoot><tr><td>Raider</td><td></td>${cols.map((c) => cell("td", `${users(c)}/${rows.length}`, { cls: c.first ? "gl" : "", tip: "Raider mit diesem Elixier" })).join("")}</tr></tfoot>`;
    return `<table class="grid">${head}${byRole(rows, 2 + cols.length, row)}${foot}</table>`;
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

/**
 * One slot: fine = the item with a green check; a gap = the item with a mark in its colour (orange ! weak,
 * red cross missing), beside it the enchant to take. The words stand in the tooltips, below Wowhead's own.
 */
function gearTd(r, slot) {
    const item = r.armory.find((a) => Number(a.slot) === slot);
    const gap = r.gear.gaps.find((g) => g.slot === slot);
    if (gap) {
        const fix = betterEnchant(item);
        const tip = GAP_TIP[gap.word] || gap.label;
        const worn = item ? gearIcon(item, `gap-${gap.tone}`, tip, fix ? fix.text : gap.word === "schwach" ? gap.label : "") : missing(SLOT_ICON[slot] || WEAPON_ICON, gap.tone, tip, gap.slotName);
        const take = fix ? icon({ icon: fix.icon, itemId: fix.itemId, spellId: fix.spellId, cls: "fix", tip: fix.text, tipSub: fix.now, label: fix.text }) : "";
        return td(`<span class="pair">${worn}${take}</span>`);
    }
    return td(item && (item.enchant || {}).status === "ok" ? gearIcon(item, "ok") : "");
}

function enchantTable(report, rows) {
    const slots = gearSlots(rows);
    if (!slots.length) return "";
    const head = `<thead><tr><th></th>${slots.map((s) => cell("th", s.label.replace("Wand/Idol/Relikt", "Distanz"), { icon: SLOT_ICON[s.slot] })).join("")}</tr></thead>`;
    const row = (r) => `${raiderTd(r, report.id)}${r.armory.length ? slots.map((s) => gearTd(r, s.slot)).join("") : `<td colspan="${slots.length}"><span class="none">keine Ausrüstung im Log</span></td>`}`;
    const foot = slots.map((s) => {
        const n = rows.filter((r) => r.gear.gaps.some((g) => g.slot === s.slot)).length;
        return cell("td", n ? `${n} ${n === 1 ? "Lücke" : "Lücken"}` : "–");
    }).join("");
    return `<table class="grid">${head}${byRole(rows, 1 + slots.length, row)}<tfoot><tr><td>Ganzer Raid</td>${foot}</tr></tfoot></table>`;
}

/**
 * The preparation tab as a grid: consumables, elixirs, enchants.
 * @param {object} report
 * @param {Array} rows  model.raiders(), already filtered by role and fight
 * @param {number|null} picked
 */
function renderPrepGrid(report, rows, picked) {
    if (!rows.length) return "<p class=\"note\">Niemand passt zur Auswahl.</p>";
    const enchants = enchantTable(report, rows);
    return [
        section("inv_potion_97", "Verbrauchsgüter", consumableTable(report, rows, picked)),
        section("inv_potion_32", "Elixiere", elixirTable(report, rows, picked)),
        enchants ? section("trade_engraving", "Verzauberungen", enchants) : "",
    ].join("");
}

module.exports = { renderPrepGrid, KNOWN_STATS };
