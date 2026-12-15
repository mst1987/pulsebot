// How good a setup is — one number, and the parts it is made of.
//
// Hard rules are not weighed, they are walls: a state that breaks one (more
// raiders than the raid holds, a group of six, more tanks than planned) scores
// -Infinity, so the search can never accept it. Everything else is a sum:
//
//   FILL          per placed raider — a free place is always worse than a filled one
//   ROLE_MIN      per raider a role is short of its target or minimum
//   LEADER_MIN    per raid without a raider who may lead it (#1036) - only when the
//                 input names who may lead (event.leaderRule); a second leader adds nothing.
//                 Plus LEADER_ORDER per later raid of the run: too few leaders go to the
//                 first raids, the last ones stay without
//   BENCH_STATUS  subtracted per placed raider who signed up as "Ersatzbank":
//                 still better than an empty place, never better than anyone else
//   RAID_ID_HOME  per placed character that carries the raid's lockout from a raid it
//                 continues (option.raidIdHome, model.markRaidIdHome) - above every soft
//                 goal together, so the ID's characters come first; never for a raider of the
//                 "Ersatzbank" (the bench rule stays), and below FILL and the role minimums
//   RAID_ID_BENCH per placed character that stood on the bench of the raid it continues
//                 (option.raidIdBench, model.markRaidIdBench) - a little below RAID_ID_HOME,
//                 still above every soft goal; the same bench rule
//   weights.*     the soft goals, adjustable per run (see DEFAULT_WEIGHTS)
//
// The ranking, from strongest to weakest - and why the numbers are what they are:
//
//   ROLE_MIN = LEADER_MIN (48000)  >  FILL (16000)  >  BENCH_STATUS (8000)  >  14 × MAX_WEIGHT (7000)
//   RAID_ID_HOME (7500)  >  RAID_ID_BENCH (7250)  >  14 × MAX_WEIGHT (7000);  RAID_ID_HOME + 14 × MAX_WEIGHT  <  FILL
//
// The minimum rules sit above the SUM of every soft goal at its maximum: the 14
// weights of DEFAULT_WEIGHTS (the last one `balance`, #1038) at MAX_WEIGHT each
// are 7000. So even with every slider pushed to the end no
// weight can trade a missing healer, a missing leader, an empty place or a
// raider of the bench for a nicer group. Each weight is built so one unit of it
// is worth at most its weight per raider (loot is capped at 1 per raider, balance
// too - see raidStrength.js balanceCost). FILL keeps ROLE_MIN = 3 × FILL as before; LEADER_ORDER
// stays below FILL. A new weight raises the count above - and these constants
// with it, keep score.test.js asserting the ranking.

const { ROLES } = require("../../config/gameVersions");
const { GROUP_SIZE, STATUS_FACTOR, GEAR_FACTOR, ROSTER_FACTOR } = require("./model");

const { CLASS_OF_ROLE, CLASSES, balanceCost } = require("./raidStrength");

// soft goals the ranking above budgets for: the weights of DEFAULT_WEIGHTS
const SOFT_GOALS = 14;
const FILL = 16000;
const ROLE_MIN = 48000;
// One leader per raid (#1036) weighs like a missing role: a raid without anybody
// who may lead it is worse than any lineup that has one.
const LEADER_MIN = 48000;
// A leader missing in an earlier raid weighs a little more (below FILL, far above any weight):
// raid 1 of a group gets its leader first, a missing one shows in the last raids.
const LEADER_ORDER = 1000;
const LEADER_ORDER_MAX = 9;
// above SOFT_GOALS × MAX_WEIGHT: a raider of the "Ersatzbank" never beats anyone else
const BENCH_STATUS = 8000;
// above SOFT_GOALS × MAX_WEIGHT: a character that already has the raid's ID beats any soft goal
const RAID_ID_HOME = 7500;
// a little less: stood on the bench of the raid it continues - no lockout, still before any soft goal
const RAID_ID_BENCH = 7250;
const MAX_WEIGHT = 500;
// A party buff everybody wants (Blood Pact, Healing Stream) is worth having, but
// it must not outbid a targeted one for the same totem slot (Mana Spring for casters).
const UNIVERSAL_FACTOR = 0.5;

/**
 * The soft goals and what one full unit of each is worth.
 *   partyBuffs     a party buff reaching five raiders who want it (Windfury on
 *                  five melee); fewer beneficiaries count proportionally
 *   raidBuffs      each raid buff of the version somebody in the raid brings
 *   requiredBuffs  each buff the template requires, once present
 *   mainSpec       a raider placed on the spec they signed up with
 *   preferredCharacter  what placing a raider on one of their "kann auch mit"
 *                  characters costs against their first choice (#293) — waived
 *                  when that character's own status makes it the more available
 *                  one (#320, moreAvailableThanFirst)
 *   gear           "ready" over "usable" (unknown counts half)
 *   status         "Dabei" over "Kommt später" (½) and "Vielleicht" (0.3), per
 *                  character since #320 — not per signup
 *   fairness       who sat on the bench last time / often (event flag `fairness`)
 *   attendance     attendance in the category, 0–100 %
 *   wishes         a wish pair in the same group (mutual 1, one-sided ½; event flag `wishes`)
 *   avoid          a penalty for an "nicht zusammen" pair in the same group (one raid)
 *                  or the same raid (parallel raids). Off unless the orga asks for it
 *                  (`options.avoid`) — it separates, it never benches anybody on its own
 *   roster         the roster status in a category with a roster (#658): core 1, trial
 *                  0.6, bench 0.3, no member 0 — so the roster comes first, non-members
 *                  after. Without a roster nobody has a status and it changes nothing
 *   loot           "Loot verteilen" (#1037), only for parallel raids with loaded loot data:
 *                  per raid and item, n interested raiders cost n−1 (a Softres reserve
 *                  counts 1, a BiS item ½, the spec fallback ¼). A raider's wants add up to
 *                  at most 1, so it only moves raiders between raids - never onto the bench
 *   balance        "Raids gleich stark" (#1038), only for parallel raids: per class (tanks,
 *                  healers, damage) how far each raid's strength is from its share of the
 *                  mean (raidStrength.js); tanks and healers count fully, damage half. At most
 *                  1 per raider, and like loot it only moves raiders between the raids
 */
const DEFAULT_WEIGHTS = {
    partyBuffs: 60,
    raidBuffs: 40,
    requiredBuffs: 300,
    mainSpec: 120,
    preferredCharacter: 100,
    gear: 30,
    status: 80,
    fairness: 150,
    attendance: 40,
    wishes: 60,
    avoid: 100,
    roster: 200,
    loot: 150,
    balance: 100,
};

/** Defaults overridden by whatever numbers `given` carries, each clamped to 0…MAX_WEIGHT. */
function resolveWeights(given = {}) {
    const out = {};
    for (const [key, def] of Object.entries(DEFAULT_WEIGHTS)) {
        const raw = given && given[key];
        const n = raw === undefined || raw === null || raw === "" ? def : Number(raw);
        out[key] = Number.isFinite(n) ? Math.max(0, Math.min(MAX_WEIGHT, n)) : def;
    }
    return out;
}

/**
 * Whether an alternate character is *more available* than the raider's first
 * choice — their own statuses say so (#320): "Zibbo kommt später, Zibbowar ist
 * dabei". The order of the characters is a preference, a status is a statement
 * about the evening, so the preference must not outweigh it: the
 * `preferredCharacter` cost is waived for such an option. It is never waived
 * the other way round, and a raider who gave their characters the same status
 * is unaffected. Neither does it count when the first choice is saved in another
 * raid of the same instance this raid ID (`pref.raidIdTaken`, model.blockRaidIdTaken).
 */
function moreAvailableThanFirst(cand, opt) {
    if (!(opt.priority > 0) || !cand.preferred) return false;
    const pref = cand.preferred.get(opt.eventIdx);
    if (!pref) return false;
    // the first choice already stands in another raid of this instance and raid ID: it cannot come
    if (pref.raidIdTaken) return true;
    return (STATUS_FACTOR[opt.status] || 0) > (STATUS_FACTOR[pref.status] || 0);
}

/** What placing this option is worth on its own, independent of everyone else. */
function staticParts(model, cand, opt, weights) {
    const event = model.events[opt.eventIdx];
    const fairOn = model.fairnessOverride === undefined ? event.fairness : model.fairnessOverride;
    const att = cand.attendance === null ? 0.5 : cand.attendance / 100;
    return {
        fill: FILL,
        benchStatus: opt.status === "bench" ? -BENCH_STATUS : 0,
        status: weights.status * (STATUS_FACTOR[opt.status] || 0),
        mainSpec: opt.main ? weights.mainSpec : 0,
        // A cost, not a bonus: raiders with a single character score as before.
        preferredCharacter: opt.priority > 0 && !moreAvailableThanFirst(cand, opt) ? -weights.preferredCharacter : 0,
        gear: weights.gear * (GEAR_FACTOR[opt.gear] === undefined ? 0.5 : GEAR_FACTOR[opt.gear]),
        fairness: fairOn ? weights.fairness * cand.fairness.priority : 0,
        attendance: weights.attendance * att,
        roster: weights.roster * (ROSTER_FACTOR[cand.roster] || 0),
        // only in a raid that continues another (older inputs keep their shape)
        ...(model.raidIdHomeOn ? { raidIdHome: opt.raidIdHome && opt.status !== "bench" ? RAID_ID_HOME : 0 } : {}),
        ...(model.raidIdBenchOn ? { raidIdBench: opt.raidIdBench && opt.status !== "bench" ? RAID_ID_BENCH : 0 } : {}),
    };
}

/**
 * The value of the party buffs in one group: for every buff, how many members
 * want it. A buff without a slot counts once per key (a second Moonkin adds
 * nothing); a buff with a slot — a totem's element, a warrior's shout — once per
 * provider per slot, the most valuable first: a shaman drops one air totem, so
 * Windfury and Wrath of Air in one group need two shamans.
 * With `credit` it records which member is credited with which buff.
 */
function groupBuffValue(model, members, credit) {
    let value = 0;
    const partyBuffs = model.partyBuffs;
    const seen = new Set();
    for (const m of members) {
        for (const b of m.opt.data.party) {
            if (seen.has(b)) continue;
            seen.add(b);
            let n = 0;
            for (const x of members) n += x.opt.data.benefits[b];
            value += n * (partyBuffs[b].universal ? UNIVERSAL_FACTOR : 1);
            if (credit && n > 0) credit.push({ member: m, buff: partyBuffs[b], count: n });
        }
    }
    const withSlots = members.filter((m) => m.opt.data.slotted.length);
    if (withSlots.length) {
        const bySlot = new Map();
        for (const m of withSlots) {
            for (const b of m.opt.data.slotted) {
                const slot = partyBuffs[b].slot;
                if (!bySlot.has(slot)) bySlot.set(slot, new Map());
                const byBuff = bySlot.get(slot);
                if (!byBuff.has(b)) byBuff.set(b, []);
                byBuff.get(b).push(m);
            }
        }
        for (const [, byBuff] of bySlot) {
            const options = [...byBuff.entries()].map(([b, providers]) => {
                let n = 0;
                for (const x of members) n += x.opt.data.benefits[b];
                return { b, providers, n, v: n * (partyBuffs[b].universal ? UNIVERSAL_FACTOR : 1) };
            }).filter((o) => o.n > 0).sort((a, b) => b.v - a.v || a.b - b.b);
            const used = new Set();
            for (const o of options) {
                // the provider who wants the buff themselves drops it (the enhancer Windfury)
                const provider = o.providers.find((x) => !used.has(x) && x.opt.data.benefits[o.b])
                    || o.providers.find((x) => !used.has(x));
                if (!provider) continue;
                used.add(provider);
                value += o.v;
                if (credit) credit.push({ member: provider, buff: partyBuffs[o.b], count: o.n });
            }
        }
    }
    return value / GROUP_SIZE;
}

/**
 * Turns "how many bring it" per raid buff into "is it there" (1 / 0). A provider
 * fills a slot once: one shaman in the raid is Windfury or Grace of Air, not both.
 * Whoever has one buff of such a slot can bring the others too, so counting them is
 * enough. A required buff goes first, then the version's order.
 */
function settleRaidBuffs(model, event, raid) {
    for (const slot of model.raidSlots) {
        let free = 0;
        for (const b of slot) free = Math.max(free, raid[b]);
        if (free >= slot.length) continue;
        const order = [...slot.filter((b) => event.requiredRaid.includes(b)), ...slot.filter((b) => !event.requiredRaid.includes(b))];
        for (const b of order) raid[b] = free-- > 0 ? 1 : 0;
    }
    for (let b = 0; b < raid.length; b++) if (raid[b] > 1) raid[b] = 1;
}

/**
 * A scorer bound to one model. `evaluate(opt, grp)` takes the two state arrays
 * (option index / group index per candidate, -1 = not placed) and returns the
 * total, or -Infinity when a hard rule is broken. `breakdown(opt, grp)` returns
 * the parts, the per-event facts and the buff credits for the output.
 */
function makeScorer(model) {
    const weights = model.weights;
    const { events, cands, pairs } = model;
    for (const c of cands) {
        for (const o of c.options) {
            o.parts = staticParts(model, c, o, weights);
            o.static = Object.values(o.parts).reduce((s, v) => s + v, 0);
        }
    }
    const wishOn = events.map((e) => (model.wishesOverride === undefined ? e.wishes : model.wishesOverride));
    const avoidPairs = model.avoidOverride === true ? model.avoidPairs || [] : [];
    // Loot (#1037): per raid and item the sum and the largest of the placed wants -
    // sum minus largest is "n interested cost n−1". The buffers live with the scorer
    // (one per run would allocate on every move); `touched` resets only what was used.
    const lootOn = !!(model.lootOn && weights.loot > 0 && events.length > 1);
    const lootItems = lootOn ? model.loot.items.length : 0;
    const lootSum = lootOn ? new Float64Array(lootItems * events.length) : null;
    const lootMax = lootOn ? new Float64Array(lootItems * events.length) : null;
    const touched = [];
    // Balance (#1038): per raid and class the strength sum and the count of the placed raiders
    const balanceOn = !!(model.balanceOn && weights.balance > 0 && events.length > 1);
    const strengthSum = balanceOn ? new Float64Array(events.length * CLASSES) : null;
    const strengthCount = balanceOn ? new Float64Array(events.length * CLASSES) : null;

    /** The balance cost of a state (≥ 0, at most 1 per placed raider, in units of the weight). */
    // The sums are gathered in run's one pass over the raiders (no second pass per evaluate).
    function strengthCost() {
        return balanceCost(strengthSum, strengthCount, events.length);
    }

    /** The loot cost of a state (≥ 0, in units of the weight); every want is > 0 (model.js). */
    function lootCost(opt) {
        touched.length = 0;
        for (let c = 0; c < cands.length; c++) {
            const o = opt[c];
            if (o < 0) continue;
            const option = cands[c].options[o];
            if (!option.loot) continue;
            const base = option.eventIdx * lootItems;
            for (const want of option.loot) {
                const k = base + want.i;
                if (lootSum[k] === 0) touched.push(k);
                lootSum[k] += want.w;
                if (want.w > lootMax[k]) lootMax[k] = want.w;
            }
        }
        let cost = 0;
        for (const k of touched) {
            cost += lootSum[k] - lootMax[k];
            lootSum[k] = 0;
            lootMax[k] = 0;
        }
        return cost;
    }

    function run(opt, grp, detail) {
        const parts = detail ? { fill: 0, benchStatus: 0, status: 0, mainSpec: 0, preferredCharacter: 0, gear: 0, fairness: 0, attendance: 0, roster: 0, roles: 0, raidBuffs: 0, requiredBuffs: 0, partyBuffs: 0, wishes: 0, avoid: 0 } : null;
        // the part shows up only where a leader rule applies - older inputs keep their shape
        if (detail && events.some((e) => e.leaderRule)) parts.leader = 0;
        // the same for loot: only with parallel raids and loaded loot data
        if (detail && lootOn) parts.loot = 0;
        if (detail && balanceOn) parts.balance = 0;
        if (detail && model.raidIdHomeOn) parts.raidIdHome = 0;
        if (detail && model.raidIdBenchOn) parts.raidIdBench = 0;
        let total = 0;
        if (balanceOn) {
            strengthSum.fill(0);
            strengthCount.fill(0);
        }
        const ev = events.map((e) => ({
            count: 0,
            leaders: 0,
            roles: [0, 0, 0, 0],
            groups: Array.from({ length: e.groupCount }, () => []),
            raid: new Uint8Array(model.raidBuffs.length),
            party: new Uint8Array(model.partyBuffs.length),
        }));
        for (let c = 0; c < cands.length; c++) {
            const o = opt[c];
            if (o < 0) continue;
            const option = cands[c].options[o];
            const s = ev[option.eventIdx];
            total += option.static;
            if (detail) for (const [k, v] of Object.entries(option.parts)) parts[k] += v;
            s.count++;
            s.roles[option.roleIdx]++;
            if (balanceOn) {
                const k = option.eventIdx * CLASSES + CLASS_OF_ROLE[option.roleIdx];
                strengthSum[k] += option.strength;
                strengthCount[k] += 1;
            }
            if (cands[c].leadsIn && cands[c].leadsIn.has(option.eventIdx)) s.leaders++;
            s.groups[grp[c]].push({ cand: cands[c], opt: option });
            for (const b of option.data.raid) s.raid[b]++;
            for (const b of option.data.party) s.party[b] = 1;
            for (const b of option.data.slotted) s.party[b] = 1;
        }
        for (let e = 0; e < events.length; e++) {
            const event = events[e];
            const s = ev[e];
            if (s.count > event.size) return detail ? null : -Infinity;
            for (const g of s.groups) if (g.length > GROUP_SIZE) return detail ? null : -Infinity;
            for (let r = 0; r < ROLES.length; r++) {
                if (s.roles[r] > event.hardMax[ROLES[r]]) return detail ? null : -Infinity;
                const short = Math.max(0, event.limits[ROLES[r]].min - s.roles[r]);
                total -= short * ROLE_MIN;
                if (detail) parts.roles -= short * ROLE_MIN;
            }
            if (event.leaderRule && s.leaders === 0) {
                const missing = LEADER_MIN + Math.min(events.length - 1 - e, LEADER_ORDER_MAX) * LEADER_ORDER;
                total -= missing;
                if (detail) parts.leader -= missing;
            }
            settleRaidBuffs(model, event, s.raid);
            let raid = 0;
            for (const v of s.raid) raid += v;
            total += raid * weights.raidBuffs;
            let required = 0;
            for (const b of event.requiredRaid) required += s.raid[b];
            for (const b of event.requiredParty) required += s.party[b];
            total += required * weights.requiredBuffs;
            s.credits = detail ? [] : null;
            let party = 0;
            for (const g of s.groups) party += groupBuffValue(model, g, s.credits);
            total += party * weights.partyBuffs;
            if (detail) {
                parts.raidBuffs += raid * weights.raidBuffs;
                parts.requiredBuffs += required * weights.requiredBuffs;
                parts.partyBuffs += party * weights.partyBuffs;
            }
        }
        for (const p of pairs) {
            const oa = opt[p.a];
            const ob = opt[p.b];
            if (oa < 0 || ob < 0) continue;
            const ea = cands[p.a].options[oa].eventIdx;
            if (ea !== cands[p.b].options[ob].eventIdx || !wishOn[ea]) continue;
            // same raid is most of it when raids run in parallel; same group the rest
            let v = events.length > 1 ? 0.5 : 0.2;
            if (grp[p.a] === grp[p.b]) v = 1;
            total += weights.wishes * p.factor * v;
            if (detail) parts.wishes += weights.wishes * p.factor * v;
        }
        for (const p of avoidPairs) {
            const oa = opt[p.a];
            const ob = opt[p.b];
            if (oa < 0 || ob < 0) continue;
            if (cands[p.a].options[oa].eventIdx !== cands[p.b].options[ob].eventIdx) continue;
            // one raid: another group is enough; parallel raids: another raid
            if (events.length === 1 && grp[p.a] !== grp[p.b]) continue;
            total -= weights.avoid;
            if (detail) parts.avoid -= weights.avoid;
        }
        if (lootOn) {
            const loot = lootCost(opt) * weights.loot;
            total -= loot;
            if (detail) parts.loot -= loot;
        }
        if (balanceOn) {
            const balance = strengthCost() * weights.balance;
            total -= balance;
            if (detail) parts.balance -= balance;
        }
        if (!detail) return total;
        return { total, parts, events: ev };
    }

    return {
        evaluate: (opt, grp) => run(opt, grp, false),
        breakdown: (opt, grp) => run(opt, grp, true),
    };
}

module.exports = {
    DEFAULT_WEIGHTS, MAX_WEIGHT, SOFT_GOALS, FILL, ROLE_MIN, LEADER_MIN, BENCH_STATUS, RAID_ID_HOME, RAID_ID_BENCH,
    resolveWeights, staticParts, moreAvailableThanFirst, groupBuffValue, makeScorer,
};
