// Classifies on-equip spells of items by their SpellEffect auras (not by text) and resolves the en/de texts.
// A passive, unconditional effect that maps to a stat ("Increases defense rating by 10.") is added to the
// item's stats and marked `asStat`; procs and conditional effects ("while in Bear Form") only stay as text.

const { makeResolver } = require("./spellText");

// SPELL_AURA_MOD_RATING (189) misc mask: CR_* bit -> [category, scope].
const RATING_BITS = {
    1: ["defense", null],
    2: ["dodge", null],
    3: ["parry", null],
    4: ["block_chance", null],
    5: ["hit", "melee"],
    6: ["hit", "ranged"],
    7: ["hit", "spell"],
    8: ["crit", "melee"],
    9: ["crit", "ranged"],
    10: ["crit", "spell"],
    23: ["expertise", null],
};
const PRIMARY_STATS = { 0: "strength", 1: "agility", 2: "stamina", 3: "intellect", 4: "spirit" };
const APPLY_AURA = 6;
const PROC_AURAS = [42, 43]; // PROC_TRIGGER_SPELL, PROC_TRIGGER_DAMAGE

// Auras that map the same whatever their misc value.
const PLAIN_AURAS = {
    10: { cat: "threat_pct", unit: "pct" },
    274: { cat: "block_value", unit: "flat" },
    99: { cat: "attack_power", unit: "flat" },
    124: { cat: "attack_power", unit: "flat", scope: "ranged" },
    51: { cat: "block_chance", unit: "pct" },
    47: { cat: "parry", unit: "pct" },
    49: { cat: "dodge", unit: "pct" },
    52: { cat: "crit", unit: "pct", scope: "melee_ranged" },
    57: { cat: "crit", unit: "pct", scope: "spell" },
    54: { cat: "hit", unit: "pct", scope: "melee_ranged" },
};

/** One effect row (effect APPLY_AURA) -> `{ cat, unit, value, scope?, stat?, mechanic? }` or null. */
function mapAura(e) {
    if (!e || e.effect !== APPLY_AURA) return null;
    const value = Math.round(e.base);
    if (PLAIN_AURAS[e.aura]) return { ...PLAIN_AURAS[e.aura], value };
    switch (e.aura) {
        case 22: case 83: return e.misc0 === 1 ? { cat: "armor", unit: "flat", value } : null;
        case 101: return e.misc0 === 1 ? { cat: "armor_pct", unit: "pct", value } : null;
        case 29:
            if (e.misc0 === 2) return { cat: "stamina", unit: "flat", value, stat: "stamina" };
            return PRIMARY_STATS[e.misc0] ? { cat: "other", unit: "flat", value, stat: PRIMARY_STATS[e.misc0] } : null;
        case 30: return e.misc0 === 95 ? { cat: "defense", unit: "flat", value } : null;
        case 117: case 232: return { cat: "cc_reduction", unit: "pct", mechanic: e.misc0, value };
        case 13: case 135: return e.misc0 === 126 ? { cat: "other", unit: "flat", value, stat: "spell_power" } : null;
        case 85: return e.misc0 === 0 ? { cat: "other", unit: "flat", value, stat: "mp5" } : null;
        case 189:
            for (const bit of Object.keys(RATING_BITS)) {
                if (e.misc0 & (1 << Number(bit))) {
                    const [cat, scope] = RATING_BITS[bit];
                    return scope ? { cat, unit: "rating", scope, value } : { cat, unit: "rating", value };
                }
            }
            return null;
        default: return null;
    }
}

// Wording that makes an effect situational - such an effect is never counted as a stat.
const COND = /\b(while|against|when|only|doubled|every|if)\b|\bin (the |a |an )?[A-Z]|\b(areas?|forms?|zones?)\b/;
const BLOCK_WORDING = /every time you block|when (you|the shield) block|when blocking/i;

/** Stat key a mapped effect part adds to, or null. */
function STAT_KEY(p) {
    if (p.stat) return p.stat;
    const spell = p.scope === "spell";
    const rating = p.unit === "rating";
    switch (p.cat) {
        case "attack_power": return p.scope === "ranged" ? "ranged_attack_power" : "attack_power";
        case "hit": return rating ? (spell ? "spell_hit_rating" : "hit_rating") : (spell ? "spell_hit_pct" : "hit_pct");
        case "crit": return rating ? (spell ? "spell_crit_rating" : "crit_rating") : (spell ? "spell_crit_pct" : "crit_pct");
        case "dodge": return rating ? "dodge_rating" : "dodge_pct";
        case "parry": return rating ? "parry_rating" : "parry_pct";
        case "block_chance": return rating ? "block_rating" : "block_pct";
        case "defense": return rating ? "defense_rating" : "defense_skill";
        case "expertise": return "expertise_rating";
        case "armor": return "bonus_armor";
        case "block_value": return "block_value";
        default: return null;
    }
}

/** `effectFor(spellId)` (cached): classification and texts of one on-equip spell. */
function makeEffectFor(spells, radius) {
    const resolver = makeResolver(spells, radius);
    const cache = new Map();
    return function effectFor(spellId) {
        if (cache.has(spellId)) return cache.get(spellId);
        const sp = spells.get(spellId);
        const en = sp ? resolver.resolve(sp.en.desc, spellId, "en") : { text: "", raw: 0 };
        const de = sp ? resolver.resolve(sp.de.desc, spellId, "de") : { text: "", raw: 0 };
        const out = {
            spellId,
            cat: "other",
            value: 0,
            unit: "none",
            proc: false,
            conditional: false,
            text: { en: en.text, de: de.text },
            parts: [],
            unresolved: en.raw + de.raw > 0,
            missing: !sp,
        };
        cache.set(spellId, out);
        if (!sp || !sp.effects.some(Boolean)) return out;

        const parts = [];
        let procAura = false;
        let proc = false;
        for (const e of sp.effects) {
            if (!e) continue;
            let part = mapAura(e);
            if (e.effect === APPLY_AURA && PROC_AURAS.includes(e.aura)) procAura = true;
            if (!part && e.effect === APPLY_AURA && e.aura === 42 && e.trigger && spells.get(e.trigger)) {
                const triggered = spells.get(e.trigger).effects.map(mapAura).find(Boolean);
                if (triggered) {
                    part = triggered;
                    proc = true;
                }
            }
            if (part) parts.push(part);
        }
        if (procAura && !parts.length && BLOCK_WORDING.test(out.text.en)) {
            const m = out.text.en.match(/(\d+(?:\.\d+)?)/);
            parts.push({ cat: "block_damage", unit: "flat", value: m ? Number(m[1]) : 0 });
            proc = true;
        }
        if (!parts.length) {
            const a = sp.effects.find((e) => e && e.effect === APPLY_AURA && PROC_AURAS.includes(e.aura));
            if (a) {
                parts.push({ cat: "on_hit_proc", unit: "none", value: Math.round(a.base) });
                proc = true;
            }
        }
        if (parts.length) {
            const first = parts[0];
            Object.assign(out, { cat: first.cat, value: first.value, unit: first.unit });
            if (first.scope) out.scope = first.scope;
            if (first.stat) out.stat = first.stat;
            if (first.mechanic !== undefined) out.mechanic = first.mechanic;
        }
        out.proc = proc || procAura;
        if (out.proc && sp.procChance) out.procChance = sp.procChance;
        out.conditional = COND.test(out.text.en);
        out.parts = parts;
        return out;
    };
}

/**
 * Effects of one item from its on-equip spell ids; adds passive unconditional ones to `stats` (mutated).
 * Returns the effect list of the item file: `{ spellId, cat, value, unit, proc, conditional, asStat, text, ... }`.
 */
function itemEffects(spellIds, stats, effectFor) {
    return spellIds.map((spellId) => {
        const f = effectFor(spellId);
        const effect = { spellId, cat: f.cat, value: f.value, unit: f.unit, proc: f.proc, conditional: f.conditional, asStat: false, text: f.text };
        if (f.scope) effect.scope = f.scope;
        if (f.stat) effect.stat = f.stat;
        if (f.mechanic !== undefined) effect.mechanic = f.mechanic;
        if (f.procChance) effect.procChance = f.procChance;
        if (!f.proc && !f.conditional) {
            for (const p of f.parts) {
                const key = STAT_KEY(p);
                if (!key || !p.value) continue;
                stats[key] = (stats[key] || 0) + p.value;
                effect.asStat = true;
            }
        }
        return effect;
    });
}

module.exports = { mapAura, COND, STAT_KEY, makeEffectFor, itemEffects, RATING_BITS };
