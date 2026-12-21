// The preparation tab: one list, one row per raider and
// nothing but icons. A mark in the icon's corner judges it (green check, orange !, red
// cross), a grey icon was recommended and not used, and every word (names, fights,
// what would be better) stands in the tooltip. The raiders stand by role, told apart by
// the colour of the row: tanks grey, healers green, physical damage red, casters blue.
// Counted over the raider's own boss fights, or judged for a picked one. The raider page
// shows the same row for its one raider (`solo`).

const { icon, missing, gearIcon } = require("./icons");
const { YELLOW, betterEnchant, recommended } = require("./model");
const { NONE, td, icons, head, scroll, bandBodies, raider } = require("./grid");

const FALLBACK_ICON = { flask: "inv_potion_97", food: "inv_misc_food_01", elixir: "inv_potion_168" };
const LABEL = { flask: "Fläschchen", food: "Essen", elixir: "Elixier" };
const LEGACY_SUB = "Vor dem Update ausgewertet, die einzelnen Items fehlen. Erneut auswerten zeigt jedes mit Tooltip.";
/** The weapon column's icon when the log names no main hand: an oil flask. */
const WEAPON_ICON = "inv_potion_105";
const NO_DATA = "<span class=\"none\" data-tip=\"Keine Daten\" data-tip-sub=\"Zu diesem Raider stehen keine Verbrauchsgüter im Log.\">–</span>";

/** The order of the elixirs in a row, so that raiders of one role read alike; one icon per stat, only the strongest counts. */
const STAT_ORDER = [
    "agility", "strength", "attackPower", "physicalDamage",
    "spellPower", "firePower", "frostPower", "shadowPower", "naturePower", "holyPower", "healing",
    "intellect", "spirit", "mp5",
    "armor", "health", "healthRegen", "dodge", "resistance", "enemyDamageTaken",
];
const POTION_ORDER = ["combat", "mana", "healing", "protection"];
/** The slots in the character window's order. */
const SLOT_ORDER = [0, 1, 2, 14, 4, 8, 9, 5, 6, 7, 10, 11, 12, 13, 15, 16, 17];
const GAP_TIP = { fehlt: "Verzauberung fehlt", schwach: "schwache Verzauberung", leer: "kein Gegenstand" };

const at = (order, key) => (order.includes(key) ? order.indexOf(key) : order.length);
const cellOf = (r, key) => r.cells.find((c) => c.key === key);
const also = (more) => ["m", more.length ? `Auch: ${more.map((m) => m.label).join(", ")}` : ""];

/** "In allen 14 Kämpfen", "In 11 von 14 Kämpfen"; nothing for a picked fight. */
function scope(have, of, picked, rare) {
    return [rare ? "mid" : "ok", picked ? "" : have >= of ? `In allen ${of} Kämpfen` : `In ${have} von ${of} Kämpfen`];
}

/** A worn consumable with its mark: "ok", "sub" (orange) or "" (not judged). */
function worn(it, cls, lines) {
    return icon({ icon: it.icon, itemId: it.itemId, spellId: it.itemId ? 0 : it.auraId, cls, lines: [["t", it.label], ...lines], label: it.label });
}

/** A grey icon: what the spec should have used, with Wowhead's tooltip where the guide names an item. */
function absent(best, o) {
    if (!best) return missing(o.icon, o.tone, o.tip, o.sub);
    const lines = [[o.tone || "t", o.tip], ["m", o.sub], ["ench", `Empfohlen: ${best.label}`]];
    return icon({ icon: best.icon, itemId: best.itemId, cls: `miss ${o.tone}`.trim(), lines, label: `${o.tip}: ${best.label}` });
}

/** A report from before the icon lists knows only the share in percent. */
function shareIcon(c, generic, label, none) {
    return icon({ icon: generic, cls: c.have ? (c.tone ? "sub" : "ok") : none, tip: `${label}: ${c.have} % der Kämpfe`, tipSub: LEGACY_SUB });
}

/** Flask and food: the one of most fights (a second one is named in the tooltip), or the recommended one in grey. */
function requiredTd(r, key, report, picked) {
    const c = cellOf(r, key);
    if (c.nodata) return td(NO_DATA);
    const generic = (report.icons && report.icons[key]) || FALLBACK_ICON[key];
    if (c.pct) return td(shareIcon(c, generic, LABEL[key], "miss bad"));
    if (!c.items.length) {
        const sub = picked ? "" : `In keinem von ${c.of} Kämpfen`;
        return td(absent(recommended(r.spec, key)[0], { icon: generic, tone: "bad", tip: `${LABEL[key]} fehlt`, sub }));
    }
    const [it, ...more] = [...c.items].sort((a, b) => b.fights - a.fights);
    return td(worn(it, it.better || c.tone ? "sub" : "ok", [scope(c.have, c.of, picked, c.tone), ["mid", it.better ? `Ersatz, besser: ${it.better}` : ""], also(more)]));
}

function weaponTd(r) {
    const w = r.weapon;
    const on = w.item ? `auf ${w.item.itemName}` : "";
    const img = (w.item && w.item.icon) || WEAPON_ICON;
    if (w.state === "missing") return td(absent(recommended(r.spec, "weapon")[0], { icon: img, tone: "bad", tip: "Waffe ohne Öl, Stein oder Gift", sub: on }));
    if (w.state !== "ok") return td("<span class=\"none\" data-tip=\"Nicht bewertet\" data-tip-sub=\"Keine Waffe im Log oder eine Klasse ohne Waffenöl\">–</span>");
    const t = w.treatment;
    return td(t
        ? icon({ icon: t.icon, itemId: t.itemId, cls: "ok", tip: t.label, tipSub: on, label: t.label })
        : icon({ icon: img, cls: "ok", tip: "Öl, Stein oder Gift auf der Waffe", tipSub: on, label: "Waffe behandelt" }));
}

/**
 * The elixirs of one stat as one icon, the one of most fights. Checked where the guide knows it (or names no
 * elixirs for the spec), orange when it was up too rarely or is a weaker one of its stat, bare when the guide
 * does not ask for the stat.
 */
function wornElixir(items, guide, of, picked) {
    const [it, ...more] = [...items].sort((a, b) => b.fights - a.fights);
    const have = new Set(items.flatMap((i) => i.fightIds)).size;
    const listed = [...guide.best, ...guide.ok].some((g) => g.itemId === it.itemId);
    const best = guide.best.find((g) => g.stat === it.stat);
    const asked = listed || best || !guide.best.length;
    const weaker = !listed && best ? `Besser: ${best.label}` : "";
    const rare = !picked && (have * 100) / of < YELLOW;
    const cls = !asked ? "" : weaker || rare ? "sub" : "ok";
    return worn(it, cls, [asked ? scope(have, of, picked, rare) : ["m", scope(have, of, picked)[1]], ["mid", weaker], ["m", asked ? "" : "Für die Spezialisierung nicht empfohlen"], also(more)]);
}

/** Every elixir stat the raider used or should have used, in one order; what is missing is grey. */
function elixirTd(r, report, picked) {
    const c = cellOf(r, "elixir");
    if (c.nodata) return td(NO_DATA);
    const generic = (report.icons && report.icons.battle) || FALLBACK_ICON.elixir;
    if (c.pct) return td(shareIcon(c, generic, "Elixiere", "miss"));
    const guide = { best: recommended(r.spec, "elixirs"), ok: recommended(r.spec, "elixirs", "ok") };
    const keyOf = (it) => it.stat || `aura-${it.auraId}`;
    const stats = [...new Set([...c.items.map(keyOf), ...guide.best.map((g) => g.stat)])].sort((a, b) => at(STAT_ORDER, a) - at(STAT_ORDER, b));
    if (!stats.length) return td(missing(generic, "", "Kein Elixier", picked ? "" : `In keinem von ${c.of} Kämpfen`));
    return td(icons(stats.map((stat) => {
        const used = c.items.filter((it) => keyOf(it) === stat);
        return used.length ? wornElixir(used, guide, c.of, picked) : absent(guide.best.find((g) => g.stat === stat), { tone: "", tip: "Elixier fehlt" });
    })));
}

/** The potions with their number in the corner, like the action bar; counted, not judged. */
function potionTd(r) {
    const list = [...r.potions.items].sort((a, b) => at(POTION_ORDER, a.group) - at(POTION_ORDER, b.group));
    return td(icons(list.map((it) => icon({ icon: it.icon, itemId: it.itemId, count: it.count, lines: [["t", it.label], ["m", `${it.count}-mal getrunken`]], label: `${it.count} × ${it.label}` }))));
}

/** One item with a gap; its tooltip says what is wrong and what to take, below it Wowhead's text of that enchant. */
function gapIcon(r, gap) {
    const item = r.armory.find((a) => Number(a.slot) === gap.slot);
    const tip = `${gap.slotName}: ${GAP_TIP[gap.word] || gap.label}`;
    if (!item) return missing(WEAPON_ICON, gap.tone, tip);
    const lines = [[gap.tone, tip], [`q${Number(item.quality) || 1}`, item.itemName]];
    const fix = betterEnchant(item);
    if (!fix || !(fix.itemId || fix.spellId)) return gearIcon(item, `gap-${gap.tone}`, [...lines, ["m", gap.word === "schwach" ? gap.label : ""]]);
    return icon({
        icon: item.icon, itemId: fix.itemId, spellId: fix.spellId, cls: `gap-${gap.tone}`, label: `${tip}, ${fix.text}`,
        lines: [...lines, ["m", gap.word === "schwach" ? fix.now : ""], ["ench", fix.text]],
    });
}

/** Only the items with a gap, or one checked icon when all fits. */
function enchantTd(r) {
    if (r.gear.gaps.length) return td(icons([...r.gear.gaps].sort((a, b) => at(SLOT_ORDER, a.slot) - at(SLOT_ORDER, b.slot)).map((gap) => gapIcon(r, gap))));
    if (!r.armory.length) return td("<span class=\"none\" data-tip=\"Keine Ausrüstung im Log\">–</span>");
    if (!r.armory.some((a) => (a.enchant || {}).status === "ok")) return td(NONE);
    return td(icon({ icon: "trade_engraving", cls: "ok", tip: "Alle Verzauberungen passen", label: "Alle Verzauberungen passen" }));
}

/**
 * The preparation tab.
 * @param {object} report
 * @param {Array} rows  model.raiders(), already filtered by role and fight
 * @param {number|null} picked
 * @param {{ solo?: boolean }} [o]  solo: the row on the raider's own page, without the name and the
 *   enchants (the gear stands below it with both)
 */
function renderPrepGrid(report, rows, picked, { solo = false } = {}) {
    if (!rows.length) return "<p class=\"note\">Niemand passt zur Auswahl.</p>";
    // the potions are only counted over the whole report
    const potions = !picked && rows.some((r) => r.potions.items.length);
    const heads = [...(solo ? [] : [""]), "Fläschchen", "Essen", "Waffe", "Elixiere", ...(potions ? ["Tränke"] : []), ...(solo ? [] : ["Verzauberungen"])];
    const line = (r) => `<tr>${solo ? "" : td(raider(r, report.id))}${requiredTd(r, "flask", report, picked)}${requiredTd(r, "food", report, picked)}${weaponTd(r)}${elixirTd(r, report, picked)}${potions ? potionTd(r) : ""}${solo ? "" : enchantTd(r)}</tr>`;
    return scroll(`<table class="grid${solo ? " solo" : ""}">${head(heads)}${bandBodies(rows, line)}</table>`);
}

module.exports = { renderPrepGrid, gapIcon, absent, FALLBACK_ICON, LABEL, NO_DATA, SLOT_ORDER, STAT_ORDER };
