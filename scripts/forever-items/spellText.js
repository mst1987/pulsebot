// Resolves the $-placeholders of spell descriptions with SpellEffect data ($s1, $d, $h, $/10;s1, ${...},
// $@spelldesc..., $lsingular:plural;). Placeholders that cannot be resolved stay as they are; `raw` counts them.
//
// `spells`: Map spellId -> { en: { name, desc }, de: { name, desc }, effects: [by index], durationMs, procChance }
// `radius`: Map SpellRadius id -> radius in yards.

const { evaluate } = require("./arith");

const UNITS = {
    en: { sec: "sec", min: "min", hour: "hour", day: "day" },
    de: { sec: "Sek.", min: "Min.", hour: "Std.", day: "Tage" },
};

function formatDuration(ms, lang) {
    const u = UNITS[lang] || UNITS.en;
    const s = ms / 1000;
    if (s >= 86400) return `${s / 86400} ${u.day}`;
    if (s >= 3600) return `${s / 3600} ${u.hour}`;
    if (s >= 60) return `${s / 60} ${u.min}`;
    return `${s} ${u.sec}`;
}

const round2 = (x) => Math.round(x * 100) / 100;
const val = (effect) => Math.abs(Math.round(effect.base));

function makeResolver(spells, radius) {
    // Value of one placeholder kind for effect n of spell `id` (or the spell itself); null when unknown.
    function num(self, id, n, kind) {
        const sp = id ? spells.get(Number(id)) : self;
        if (!sp) return null;
        const e = sp.effects[Number(n) - 1];
        if (!e) return null;
        if (kind === "s" || kind === "m" || kind === "M") return String(val(e));
        if (kind === "x") return String(e.chain);
        if (kind === "t") return e.period ? String(e.period / 1000) : null;
        if (kind === "a" || kind === "r") return radius.get(e.radius0) ? String(radius.get(e.radius0)) : null;
        if (kind === "o") return e.period && sp.durationMs ? String(val(e) * sp.durationMs / e.period) : null;
        return null;
    }

    function resolve(text, spellId, lang, depth = 0) {
        if (!text) return { text: "", raw: 0 };
        const self = spells.get(spellId);
        let t = text
            .replace(/\$(\d*)S(\d)/g, "$$$1s$2")
            .replace(/;S(\d)/g, ";s$1")
            .replace(/\$H\b/g, "$$h")
            .replace(/\$(\d+)d\d\b/g, "$$$1d")
            .replace(/\$(\d+)r\b/g, (m, id) => {
                const sp = spells.get(Number(id));
                const e = sp && sp.effects.find(Boolean);
                return e && radius.get(e.radius0) ? String(radius.get(e.radius0)) : m;
            });
        // $/N;sM, $*N;sM, $<id>/N;sM
        t = t.replace(/\$(\d*)([/*])(\d+);(\d*)([smMxta])(\d)/g, (m, id, op, k, id2, kind, n) => {
            const v = num(self, id || id2, n, kind);
            if (v === null) return m;
            return String(round2(op === "/" ? Number(v) / Number(k) : Number(v) * Number(k)));
        });
        t = t.replace(/\$@spellname(\d+)/g, (m, id) => {
            const sp = spells.get(Number(id));
            return (sp && sp[lang] && sp[lang].name) || m;
        });
        if (depth < 2) {
            t = t.replace(/\$@spelldesc(\d+)/g, (m, id) => {
                const sp = spells.get(Number(id));
                return sp && sp[lang] && sp[lang].desc ? resolve(sp[lang].desc, Number(id), lang, depth + 1).text : m;
            });
        }
        t = t.replace(/\$(\d*)([smMxtao])(\d)/g, (m, id, kind, n) => num(self, id, n, kind) ?? m);
        t = t.replace(/\$(\d*)d\b/g, (m, id) => {
            const sp = id ? spells.get(Number(id)) : self;
            return sp && sp.durationMs ? formatDuration(sp.durationMs, lang) : m;
        });
        t = t.replace(/\$h\b/g, (m) => (self && self.procChance ? String(self.procChance) : m));
        t = t.replace(/\$\{([^{}]*)\}(?:\.(\d))?/g, (m, expr, decimals) => {
            const inner = expr.replace(/\$(\d*)([smM])(\d)/g, (mm, id, kind, n) => num(self, id, n, kind) ?? "NaN");
            const r = evaluate(inner);
            if (!Number.isFinite(r)) return m;
            return decimals !== undefined ? r.toFixed(Number(decimals)) : String(round2(r));
        });
        t = t.replace(/(\d+(?:\.\d+)?) ?\$l([^:;]+):([^;]+);/g, (m, n, one, many) => `${n} ${Number(n) === 1 ? one : many}`);
        const raw = (t.match(/\$/g) || []).length;
        return { text: t.replace(/\s+/g, " ").trim(), raw };
    }

    return { resolve };
}

module.exports = { makeResolver, formatDuration };
