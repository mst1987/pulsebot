const data = require("../../../config/data/claData");
const { stackingPlayer } = require("./stackingConsumables");

const FLASK = new Set(data.CONSUMABLES.flask);
const BATTLE = new Set(data.CONSUMABLES.battleElixir);
const GUARDIAN = new Set(data.CONSUMABLES.guardianElixir);
const FOOD = new Set(data.CONSUMABLES.food);

function overlapsAnyFight(bands, fights) {
    const covered = new Set();
    for (const f of fights) {
        for (const b of bands) {
            if (b.startTime <= f.end_time && b.endTime >= f.start_time) {
                covered.add(f.id);
                break;
            }
        }
    }
    return covered;
}

/**
 * Per-player consumable coverage across the raid's boss fights.
 * Coverage = (# boss fights the buff was active on) / (# boss fights) in percent.
 * A flask counts as covering both battle and guardian elixir slots.
 *
 * A version with a consumables table of its own (Forever: elixirs stack) is
 * judged by stackingConsumables.js; its result carries `stacking: true`, which
 * the readers take their wording from.
 *
 * Makes one buffs API call per player (sourceid filter).
 *
 * @param {WarcraftLogs} wcl
 * @param {string} reportId
 * @param {object} fights   WCL fights response
 * @param {Array}  players  selected player entries (need .id, .name, .type)
 * @param {object} [rules]  the version's rule set; without one TBC's consumables
 * @returns {Promise<{players: Array, icons: object, stacking?: boolean}>}
 */
async function analyzeConsumables(wcl, reportId, fights, players, rules) {
    const own = rules && rules.data.consumables && rules.data.consumables.auras ? rules.data.consumables : null;
    const bossFights = (fights.fights || []).filter((f) => f.boss && f.boss > 0);
    const start = 0;
    const end = fights.end || 999999999999;

    const results = [];
    const icons = {};
    for (const p of players) {
        let buffs;
        try {
            buffs = await wcl.getBuffs(reportId, start, end, { sourceid: p.id });
        } catch {
            buffs = null;
        }
        if (own) {
            results.push(stackingPlayer(own, p, (buffs && buffs.auras) || [], bossFights, overlapsAnyFight, icons));
            continue;
        }
        const cov = { flask: new Set(), battle: new Set(), guardian: new Set(), food: new Set() };
        const present = new Set();
        for (const aura of (buffs && buffs.auras) || []) {
            if (!aura.bands) continue;
            // any tracked aura marks the fights the player actually participated in
            for (const id of overlapsAnyFight(aura.bands, bossFights)) present.add(id);
            const g = String(aura.guid);
            let target = null;
            if (FLASK.has(g)) target = "flask";
            else if (BATTLE.has(g)) target = "battle";
            else if (GUARDIAN.has(g)) target = "guardian";
            else if (FOOD.has(g)) target = "food";
            if (!target) continue;
            if (aura.abilityIcon && !icons[target]) icons[target] = aura.abilityIcon;
            for (const id of overlapsAnyFight(aura.bands, bossFights)) cov[target].add(id);
        }
        const denom = present.size || bossFights.length;
        const pct = (set) => (denom ? Math.round((set.size * 100) / denom) : 0);

        // Flask and elixirs are mutually exclusive in-game: a flask occupies both
        // elixir slots. So "elixirs" means BOTH a battle AND a guardian elixir on a
        // fight, and "buffed" = flask OR both elixirs.
        const elixir = new Set([...cov.battle].filter((id) => cov.guardian.has(id)));
        const buffed = new Set([...cov.flask, ...elixir]);

        // weapon enhancement (oil/sharpening stone): main-hand has a temporary enchant
        const weapon = (p.gear || []).find((g) => g && Number(g.slot) === 15);
        const weaponOiled = !!(weapon && weapon.temporaryEnchant && String(weapon.temporaryEnchant) !== "0");

        results.push({
            name: p.name, type: p.type,
            flask: pct(cov.flask), elixir: pct(elixir), buffed: pct(buffed), food: pct(cov.food),
            weaponOiled,
        });
    }
    return own ? { players: results, icons, stacking: true } : { players: results, icons };
}

module.exports = { analyzeConsumables };
