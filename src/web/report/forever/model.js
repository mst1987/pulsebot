// The data behind the Forever report view (variant A, "one table like Warcraft Logs"):
// one row per raider, one cell per preparation column, counted over the raider's
// own boss fights or judged for one picked fight. Pure functions over the stored
// report; the renderers in this folder only turn the result into HTML.

const consTable = require("../../../config/data/foreverConsumables.json");
const prep = require("../../../config/data/foreverRaidPrep.json");
const { CLASSES, ROLE_LABELS } = require("../../../config/gameVersions/classes");
const { enchantTable, enchantSources } = require("../../../config/data/enchants");
const { enchantInfo, enchantSource } = require("../../../utils/gear/enchantCheck");
const { SLOT_NAMES } = require("../../../utils/logcheck/gear/enchantIssues");
const { specInfo } = require("../../../stores/roster/raiderProfileStore");

/** Under this share of the fights a required column is red, under YELLOW it is yellow. */
const RED = 70;
const YELLOW = 90;

/** Classes whose damage dealers all stand at one range, for a log that names no spec. */
const CLASS_ROLE = { Hunter: "ranged", Mage: "ranged", Warlock: "ranged", Rogue: "melee", Warrior: "melee" };
const ROLE_ORDER = ["tank", "healer", "melee", "ranged", "dps"];
const ROLE_NAME = { ...ROLE_LABELS, dps: "Schaden" };

/** The preparation columns: what is required turns red, a recommendation yellow at most. */
const COLUMNS = [
    { key: "flask", label: "Fläschchen", required: true },
    { key: "food", label: "Essen", required: true },
    { key: "elixir", label: "Elixiere", required: false },
];

const CLASS_BY_ID = new Map(CLASSES.map((c) => [c.id, c]));

/** The item of a consumable aura, matched by its English name (the aura table has no item ids). */
const ITEM_BY_EN = new Map(Object.entries(prep.items)
    .filter(([, it]) => it && it.en)
    .map(([id, it]) => [String(it.en).toLowerCase(), Number(id)]));

function itemOfAura(auraId, name) {
    const aura = consTable.auras[String(auraId)];
    const en = (aura && aura.en) || name || "";
    return ITEM_BY_EN.get(String(en).toLowerCase()) || null;
}

/** The item's own icon where the prep table has the item, else what the log says. */
function ownIcon(itemId, fallback) {
    return (prep.items[itemId] || {}).icon || fallback;
}

function auraLabel(auraId, name) {
    const aura = consTable.auras[String(auraId)];
    return (aura && aura.de) || name || "";
}

function classLabel(type) {
    const c = CLASS_BY_ID.get(type);
    return c ? c.label : type || "";
}

function classColor(type) {
    const c = CLASS_BY_ID.get(type);
    return c ? c.color : "";
}

/** tank / healer / melee / ranged from the spec; a log without spec falls back to the class, else "dps". */
function roleOf(spec, type) {
    const info = spec ? specInfo(spec) : null;
    if (info && ROLE_ORDER.includes(info.role)) return info.role;
    return CLASS_ROLE[type] || "dps";
}

/** "" (fine), "mid" (yellow) or "bad" (red) for `have` of `of` fights. */
function toneOf(have, of, required) {
    if (!of) return "";
    const pct = (have * 100) / of;
    if (pct >= YELLOW) return "";
    return required && pct < RED ? "bad" : "mid";
}

/** The boss fights of the report in order, with the try number within their boss. */
function fightList(report) {
    const fights = (report.timeline && report.timeline.fights) || [];
    const tries = new Map();
    return fights.map((f) => {
        const n = (tries.get(f.boss) || 0) + 1;
        tries.set(f.boss, n);
        return { ...f, try: n };
    });
}

/**
 * A neutral cell for a raider the log says nothing about: no consumables entry, or
 * one without a single fight (the aura call failed or nothing was up). Never red.
 */
function noDataCell(col) {
    return { key: col.key, items: [], have: 0, of: 0, tone: "", required: col.required, nodata: true };
}

/** One column's cell of a raider: the items worn, how many fights they covered, the tone. */
function consumableCell(c, col, fightIds, picked) {
    if (!fightIds.size) return noDataCell(col);
    const used = (c.used && c.used[col.key]) || [];
    const wrong = new Map((c.wrong || []).filter((w) => w.kind === col.key).map((w) => [w.name, w.better]));
    const inScope = (f) => (picked ? f === picked : fightIds.has(f));
    const items = used
        .map((u) => {
            const label = auraLabel(u.id, u.name);
            const fights = (u.fights || []).filter(inScope);
            const itemId = itemOfAura(u.id, u.name);
            return {
                // every food shares one "Well Fed" aura icon, so the item's own comes first
                auraId: u.id, itemId, label, icon: ownIcon(itemId, u.icon), fights: fights.length, fightIds: fights,
                stat: (consTable.auras[String(u.id)] || {}).stat || "",
                better: wrong.has(label) ? wrong.get(label) : "",
            };
        })
        .filter((u) => u.fights > 0);
    const covered = new Set();
    for (const u of used) for (const f of u.fights || []) if (inScope(f)) covered.add(f);
    const of = picked ? 1 : fightIds.size;
    return { key: col.key, items, have: covered.size, of, tone: toneOf(covered.size, of, col.required), required: col.required };
}

/** A report from before the icon lists: only the share in percent is known. */
function legacyCell(c, col) {
    const pct = Number(c[col.key]) || 0;
    return { key: col.key, items: [], have: pct, of: 100, pct: true, tone: toneOf(pct, 100, col.required), required: col.required };
}

/**
 * The stone or oil behind a weapon enchant id, by the table's enchant → item map
 * (foreverConsumables.json "weapon"); null for an enchant no source names (a poison, Windfury).
 */
function weaponTreatment(enchant) {
    const itemId = enchant ? (consTable.weapon || {})[String(enchant)] : null;
    const item = itemId ? prep.items[itemId] : null;
    return item ? { itemId: Number(itemId), label: item.de, icon: item.icon } : null;
}

/** The main hand with the state of its oil, stone or poison; null where nothing can be said. */
function weaponCell(c, armory) {
    const hand = (armory || []).find((a) => Number(a.slot) === 15) || null;
    const state = c ? c.weaponOiled : null;
    return {
        key: "weapon", item: hand, state: state === true ? "ok" : state === false ? "missing" : "none",
        treatment: state === true ? weaponTreatment(c.weaponEnchant) : null,
        tone: state === false ? "bad" : "",
    };
}

/**
 * The potions the raider drank over the whole report, most first. The report stores one
 * icon per potion group, so two mana potions look alike; the item's own icon tells them apart.
 */
function potionCell(p, types) {
    if (!p) return { items: [], total: 0 };
    const byKey = new Map((types || []).map((t) => [t.key, { ...t, icon: ownIcon(t.itemId, t.icon) }]));
    const items = Object.entries(p.byType || {})
        .filter(([, n]) => n > 0)
        .map(([key, n]) => ({ key, count: n, ...(byKey.get(key) || { label: key, icon: "" }) }))
        .sort((a, b) => b.count - a.count);
    return { items, total: Number(p.total) || items.reduce((s, i) => s + i.count, 0) };
}

/**
 * The enchant to take on an item with a gap: { label, icon, itemId, spellId, text, now }, null where the report
 * names none (one from before Dec 2026, or a weapon whose kind is not known).
 */
function betterEnchant(item) {
    const e = (item && item.enchant) || {};
    const table = enchantTable("forever");
    const info = e.better ? enchantInfo(table, e.better) : null;
    if (!info) return null;
    const src = enchantSource(enchantSources("forever"), e.better, SLOT_NAMES[Number(item.slot)]) || {};
    const worn = e.enchantId ? enchantInfo(table, e.enchantId) : null;
    return {
        label: info.label, icon: info.icon || "trade_engraving", itemId: src.item || 0, spellId: src.spell || 0,
        text: `${e.status === "missing" ? "Empfohlen" : "Besser"}: ${info.label}`,
        now: e.status === "missing" ? "Jetzt: keine Verzauberung" : `Jetzt: ${worn ? worn.label : "eine schwächere Verzauberung"}`,
    };
}

const GAP_WORD = { noItem: "leer", noEnchant: "fehlt", badEnchant: "schwach" };

/** The gear cell's short text and tone from the raider's gear issues. */
function gearCell(issues, armory) {
    const slotName = (slot) => {
        const a = (armory || []).find((x) => Number(x.slot) === Number(slot));
        if (a) return a.slotName;
        return slot === null || slot === undefined || !Number.isFinite(Number(slot)) ? "Ausrüstung" : `Platz ${Number(slot) + 1}`;
    };
    const list = issues || [];
    const noEnchant = list.filter((i) => i.kind === "noEnchant").map((i) => slotName(i.slot));
    const empty = list.filter((i) => i.kind === "noItem").map((i) => slotName(i.slot));
    const weak = list.filter((i) => i.kind === "badEnchant").map((i) => slotName(i.slot));
    const parts = [];
    const names = (arr, one, many) => (arr.length <= 2 ? `${arr.join(", ")} ${one}` : `${arr.length} ${many}`);
    if (empty.length) parts.push(names(empty, "leer", "Plätze leer"));
    if (noEnchant.length) parts.push(names(noEnchant, "ohne Verz.", "ohne Verz."));
    if (weak.length) parts.push(names(weak, "schwach verz.", "schwach verz."));
    const tone = list.some((i) => i.severity === "high") ? "bad" : list.length ? "mid" : "";
    return {
        text: parts.join(" · "), tone, count: list.length,
        // the slots whose item is worn but weak or unenchanted, for the item icons
        slots: [...new Set(list.filter((i) => i.kind !== "noItem").map((i) => Number(i.slot)).filter(Number.isFinite))],
        // one gap per slot for the grid; the worse one wins
        gaps: list.filter((i) => i.slot !== null && i.slot !== undefined && Number.isFinite(Number(i.slot)))
            .sort((a, b) => (b.severity === "high") - (a.severity === "high"))
            .filter((i, at, all) => all.findIndex((x) => Number(x.slot) === Number(i.slot)) === at)
            .map((i) => ({ slot: Number(i.slot), slotName: slotName(i.slot), word: GAP_WORD[i.kind] || "Lücke", tone: i.kind === "badEnchant" ? "mid" : "bad", label: i.label })),
        lines: list.map((i) => `${slotName(i.slot)}: ${i.itemName ? `${i.itemName}, ` : ""}${i.label}`),
    };
}

/**
 * Every raider of the report with the cells of the preparation table.
 * @param {object} report  the stored Forever report
 * @param {number|null} picked  a WCL fight id, or null for all fights
 */
function raiders(report, picked = null) {
    const cons = (report.consumables && report.consumables.players) || [];
    const consBy = new Map(cons.map((c) => [c.name, c]));
    const potBy = new Map(((report.potions && report.potions.players) || []).map((p) => [p.name, p]));
    const gearBy = new Map((report.players || []).map((p) => [p.name, p.issues || []]));
    const types = report.potions && report.potions.types;
    const roster = report.roster || [];
    const names = [...roster.map((r) => r.name), ...cons.map((c) => c.name).filter((n) => !roster.some((r) => r.name === n))];
    // who died where: a death shows the raider was in that fight, auras or not
    const diedIn = new Map();
    for (const f of (report.timeline && report.timeline.fights) || []) {
        for (const d of f.deaths || []) {
            if (!diedIn.has(d.name)) diedIn.set(d.name, new Set());
            diedIn.get(d.name).add(f.id);
        }
    }
    return names.map((name) => {
        const idx = roster.findIndex((r) => r.name === name);
        const r = idx >= 0 ? roster[idx] : null;
        const c = consBy.get(name) || null;
        const type = (r && r.type) || (c && c.type) || "";
        const spec = (c && c.spec) || "";
        const fightIds = new Set((c && c.fights) || []);
        const legacy = !!(c && !c.used);
        const nodata = !legacy && !fightIds.size;
        // with a fight picked: in it by its auras or by a death there; a raider without
        // any aura data stays, since nothing says they were absent
        const present = picked ? fightIds.has(picked) || (diedIn.has(name) && diedIn.get(name).has(picked)) || nodata : true;
        const cells = COLUMNS.map((col) => {
            if (!c) return { ...noDataCell(col), none: true };
            if (legacy) return legacyCell(c, col);
            return consumableCell(c, col, fightIds, picked);
        });
        return {
            name, type, idx, spec, info: spec ? specInfo(spec) : null, role: roleOf(spec, type),
            fights: [...fightIds], present, nodata, cells,
            weapon: weaponCell(c, r && r.armory),
            potions: potionCell(potBy.get(name), types),
            gear: gearCell(gearBy.get(name), r && r.armory),
            armory: (r && r.armory) || [],
        };
    });
}

/** The roles present, in a fixed order, for the role picker. */
function rolesPresent(list) {
    const have = new Set(list.map((r) => r.role));
    return ROLE_ORDER.filter((r) => have.has(r)).map((r) => ({ key: r, label: ROLE_NAME[r] }));
}

/** The aura of each prep item by its English name, for the stat of a recommended elixir. */
const AURA_BY_EN = new Map(Object.values(consTable.auras).filter((a) => a.en).map((a) => [a.en.toLowerCase(), a]));

/**
 * What the spec's guide recommends (foreverRaidPrep.json): [{ itemId, label, icon, stat }], the best first.
 * Of the elixirs only those the log can show (their aura and stat are known), so none is called missing by mistake.
 * @param {string} spec  "Warrior-Protection"
 * @param {string} kind  flask | food | weapon | elixirs
 * @param {string} [rank]  best | ok
 */
function recommended(spec, kind, rank = "best") {
    const rule = (prep.specs[spec] || {})[kind];
    return ((rule && rule[rank]) || [])
        .map((id) => ({ id, it: prep.items[id] }))
        .filter(({ it }) => it)
        .map(({ id, it }) => ({ itemId: Number(id), label: it.de, icon: it.icon, stat: (AURA_BY_EN.get(String(it.en).toLowerCase()) || {}).stat || "" }))
        .filter((r) => kind !== "elixirs" || r.stat);
}

/** The best flask and food of the spec's guide, as aura labels. */
function guideFor(spec) {
    const rule = consTable.specs[spec];
    if (!rule) return [];
    return ["flask", "food"]
        .map((kind) => rule[kind] && rule[kind].best && rule[kind].best[0])
        .filter(Boolean)
        .map((id) => auraLabel(id));
}

module.exports = {
    RED, YELLOW, COLUMNS, ROLE_NAME, ROLE_ORDER,
    itemOfAura, auraLabel, classLabel, classColor, roleOf, toneOf, fightList, raiders, rolesPresent, betterEnchant, recommended, guideFor, gearCell, potionCell,
};
