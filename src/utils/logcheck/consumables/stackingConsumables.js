// A raider's consumables in a version where elixirs stack (Forever): one flask, any
// number of elixirs beside it - of one stat only the strongest counts -, one food.
// There is no battle/guardian pair, so "buffed" is a flask OR at least one elixir.
//
// The table is the version's (config/data/consumables.js). Presence is judged for
// everybody; whether a flask or a food fits is only said where the guides of the
// raider's spec settle it, and never of an aura the table does not know.

const { specKeyOf } = require("../gear/specKey");

/** Every food's buff is called so, also one whose aura id the table lacks. */
const WELL_FED = /^(well fed|satt)$/i;

/** Classes that may leave the main hand bare: a hunter's melee weapon carries stats only. */
const NO_WEAPON_JUDGEMENT = new Set(["Hunter"]);

/** Resistance flask: taken for a boss, right for everybody. */
const SITUATIONAL = new Set(["17629"]);

const ICON_OF_KIND = { flask: "flask", elixir: "battle", food: "food" };

/**
 * true/false whether the main hand carries a temporary enchant (oil, stone,
 * poison, a shaman's weapon spell); null where nothing can be said.
 */
function weaponState(player) {
    const weapon = (player.gear || []).find((g) => g && Number(g.slot) === 15 && Number(g.id) > 0);
    if (!weapon) return null;
    if (weapon.temporaryEnchant && String(weapon.temporaryEnchant) !== "0") return true;
    return NO_WEAPON_JUDGEMENT.has(player.type) ? null : false;
}

/** The temporary enchant id on the main hand (oil, stone, poison), or null. */
function weaponEnchantOf(player) {
    const weapon = (player.gear || []).find((g) => g && Number(g.slot) === 15 && Number(g.id) > 0);
    const id = weapon && weapon.temporaryEnchant ? Number(weapon.temporaryEnchant) : 0;
    return id > 0 ? id : null;
}

function noteUsed(map, guid, aura, up) {
    const entry = map.get(guid) || { id: Number(guid), name: aura.name || "", icon: aura.abilityIcon || "", fights: new Set() };
    for (const id of up) entry.fights.add(id);
    map.set(guid, entry);
}

/** The auras of one kind, most worn first, each with the boss fights it was up in. */
function usedList(map) {
    return [...map.values()]
        .map((e) => ({ ...e, fights: [...e.fights].sort((a, b) => a - b) }))
        .sort((a, b) => b.fights.length - a.fights.length || a.id - b.id);
}

/**
 * The flask and food that the spec's guides do not name, with what they name first.
 * Only one that was up in at least half of the raider's boss fights (`denom`): a
 * single pull with another one is no habit.
 */
function wrongOnes(table, player, worn, denom) {
    const spec = table.specs[specKeyOf(table, player)];
    const wrong = [];
    for (const kind of ["flask", "food"]) {
        const rule = spec && spec[kind];
        if (!rule || !rule.best.length) continue;
        for (const [id, fights] of worn[kind]) {
            if (fights.size * 2 < denom) continue;
            if (SITUATIONAL.has(id) || rule.best.includes(id) || rule.ok.includes(id)) continue;
            wrong.push({ kind, name: table.auras[id].de, better: table.auras[rule.best[0]].de });
        }
    }
    return wrong;
}

/** The aura ids of the table that carry a fixed duration (`lastsMs`), for an events filter. */
function timedAuraIds(table) {
    return Object.entries((table && table.auras) || {})
        .filter(([, a]) => a && Number(a.lastsMs) > 0)
        .map(([id]) => Number(id));
}

/**
 * Bands of the timed auras rebuilt from their buff events, per player id. WCL's buffs
 * table misses a flask that combatantinfo does not list (Forever's Flask of Natural
 * Precision): there a refresh or a removal is all the log shows. An apply or refresh at
 * t holds the aura until t + lastsMs (a later one extends it), a removal ends it. A
 * refresh that is the raider's first event of that aura proves it ran right before t:
 * it was drunk before the log, so its band also counts back to t - lastsMs (an apply
 * does not). A removal without an open band means the aura ran out, so it was up for
 * the lastsMs before. No band reaches before 0 or past the report's end. A flask drunk
 * before the log that neither runs out nor is renewed in it stays unseen.
 * @param {object} table  the version's consumables (auras with lastsMs)
 * @param {Array} events  WCL buff events (applybuff, refreshbuff, removebuff ...)
 * @param {number} end  the report's end, relative like the events (the last fight's end_time)
 * @returns {Map<number, Map<string, {guid, name, abilityIcon, bands}>>}
 */
function bandsFromEvents(table, events, end) {
    const byPlayer = new Map();
    const sorted = [...(events || [])].filter((e) => e && e.ability).sort((a, b) => a.timestamp - b.timestamp);
    const open = new Map(); // "player:guid" -> the band being built
    const seen = new Set(); // "player:guid" with an earlier event
    for (const e of sorted) {
        const guid = String(e.ability.guid);
        const lasts = Number((table.auras[guid] || {}).lastsMs) || 0;
        if (!lasts || e.targetID === undefined || e.targetID === null) continue;
        if (!byPlayer.has(e.targetID)) byPlayer.set(e.targetID, new Map());
        const auras = byPlayer.get(e.targetID);
        if (!auras.has(guid)) auras.set(guid, { guid: Number(guid), name: e.ability.name || "", abilityIcon: e.ability.abilityIcon || "", bands: [] });
        const key = `${e.targetID}:${guid}`;
        const first = !seen.has(key);
        seen.add(key);
        const band = open.get(key);
        const live = band && band.endTime >= e.timestamp ? band : null; // else it ran out before
        if (!live) open.delete(key);
        if (/^(applybuff|refreshbuff|applybuffstack)$/.test(e.type)) {
            if (live) live.endTime = Math.min(end, e.timestamp + lasts);
            else {
                const before = first && e.type === "refreshbuff" ? lasts : 0; // refreshed before any apply: drunk before the log
                const fresh = { startTime: Math.max(0, e.timestamp - before), endTime: Math.min(end, e.timestamp + lasts) };
                auras.get(guid).bands.push(fresh);
                open.set(key, fresh);
            }
        } else if (e.type === "removebuff") {
            if (live) {
                live.endTime = e.timestamp;
                open.delete(key);
            } else {
                auras.get(guid).bands.push({ startTime: Math.max(0, e.timestamp - lasts), endTime: e.timestamp });
            }
        }
    }
    return byPlayer;
}

/**
 * The player's auras with the rebuilt bands beside them as `extraBands` (an aura WCL
 * lists keeps its own bands); stackingPlayer counts those only in the raider's fights.
 */
function withInferredBands(auras, inferred) {
    if (!inferred || !inferred.size) return auras;
    const out = auras.map((a) => ({ ...a }));
    for (const [guid, extra] of inferred) {
        const have = out.find((a) => String(a.guid) === guid);
        if (have) have.extraBands = [...extra.bands];
        else out.push({ guid: extra.guid, name: extra.name, abilityIcon: extra.abilityIcon, extraBands: [...extra.bands] });
    }
    return out;
}

/**
 * One raider's row.
 * @param {object} table  auras and specs of the version
 * @param {object} player  the WCL player entry (type, icon, gear)
 * @param {Array} auras  the player's buffs, with bands
 * @param {Array} bossFights
 * @param {(bands: Array, fights: Array) => Set} fightsOf  the fights a buff was up in
 * @param {object} icons  collects one icon per column
 */
function stackingPlayer(table, player, auras, bossFights, fightsOf, icons) {
    const cov = { flask: new Set(), elixir: new Set(), food: new Set() };
    const worn = { flask: new Map(), elixir: new Map(), food: new Map() }; // aura id -> the fights it was up in
    const stats = new Map(); // fight id -> the stats its elixirs raise
    const present = new Set();
    const used = { flask: new Map(), elixir: new Map(), food: new Map() }; // every aura worn, also an unknown food
    // the fights the raider was in, from what WCL's buffs table lists; a band rebuilt from
    // events (extraBands) counts only there - a flask outlasts a raider who left
    for (const aura of auras) {
        if (aura.bands) for (const id of fightsOf(aura.bands, bossFights)) present.add(id);
    }
    for (const aura of auras) {
        if (!aura.bands && !aura.extraBands) continue;
        const up = aura.bands ? fightsOf(aura.bands, bossFights) : new Set();
        if (aura.extraBands) for (const id of fightsOf(aura.extraBands, bossFights)) if (present.has(id)) up.add(id);
        const guid = String(aura.guid);
        const known = table.auras[guid];
        const kind = known ? known.kind : (WELL_FED.test(aura.name || "") ? "food" : "");
        if (!kind) continue;
        if (aura.abilityIcon && !icons[ICON_OF_KIND[kind]]) icons[ICON_OF_KIND[kind]] = aura.abilityIcon;
        if (known && up.size) worn[kind].set(guid, new Set([...(worn[kind].get(guid) || []), ...up]));
        if (up.size) noteUsed(used[kind], guid, aura, up);
        for (const id of up) {
            cov[kind].add(id);
            if (kind !== "elixir") continue;
            if (!stats.has(id)) stats.set(id, new Set());
            stats.get(id).add(known.stat || guid);
        }
    }
    const denom = present.size || bossFights.length;
    const pct = (set) => (denom ? Math.round((set.size * 100) / denom) : 0);
    const elixirs = [...stats.values()].reduce((sum, s) => sum + s.size, 0);
    return {
        name: player.name, type: player.type,
        flask: pct(cov.flask), elixir: pct(cov.elixir), buffed: pct(new Set([...cov.flask, ...cov.elixir])), food: pct(cov.food),
        weaponOiled: weaponState(player),
        elixirAvg: denom ? Math.round((elixirs * 10) / denom) / 10 : 0,
        wrong: wrongOnes(table, player, worn, denom),
        spec: String(player.icon || ""),
        fights: [...present].sort((a, b) => a - b),
        used: { flask: usedList(used.flask), elixir: usedList(used.elixir), food: usedList(used.food) },
        weaponEnchant: weaponEnchantOf(player),
    };
}

module.exports = { stackingPlayer, weaponState, weaponEnchantOf, timedAuraIds, bandsFromEvents, withInferredBands };
