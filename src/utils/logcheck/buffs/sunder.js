// Sunder Armor stacking analysis. Uses debuff events (which carry the resulting
// stack count + the applying player) so it also captures Devastate-applied stacks.
const APPLY_TYPES = new Set(["applydebuff", "applydebuffstack", "refreshdebuff"]);
const SUNDER_FILTER = "ability.name=\"Sunder Armor\"";
// a Forever debuff event lands 0-12 ms after its cast (real Barrow report)
const CAST_WINDOW_MS = 50;

const targetKey = (ev) => `${ev.targetID}:${ev.targetInstance || 0}`;

/** A refresh logged with the same time, source and target as the apply/stack-up just before it. */
function isPairedRefresh(ev, prev) {
    return ev.type === "refreshdebuff" && !!prev && (prev.type === "applydebuff" || prev.type === "applydebuffstack")
        && prev.timestamp === ev.timestamp && prev.sourceID === ev.sourceID && targetKey(prev) === targetKey(ev);
}

/**
 * The player whose Sunder cast an application came from: the first unused cast on
 * the same target at most CAST_WINDOW_MS before it, else the debuff's own source.
 */
function makeCasterLookup(casts) {
    const byTarget = {};
    for (const c of casts || []) {
        if (c.type !== "cast") continue;
        (byTarget[targetKey(c)] || (byTarget[targetKey(c)] = [])).push(c);
    }
    const cursor = {};
    return (ev) => {
        const key = targetKey(ev);
        const list = byTarget[key];
        if (!list) return ev.sourceID;
        let i = cursor[key] || 0;
        while (i < list.length && list[i].timestamp < ev.timestamp - CAST_WINDOW_MS) i++;
        cursor[key] = i;
        if (i < list.length && list[i].timestamp <= ev.timestamp) {
            cursor[key] = i + 1;
            return list[i].sourceID;
        }
        return ev.sourceID;
    };
}

/**
 * Per-player Sunder Armor applications and how many landed while the boss had
 * fewer than 5 stacks (i.e. stack-building rather than maintenance at cap).
 *
 * @param {WarcraftLogs} wcl
 * @param {string} reportId
 * @param {object} fights   WCL fights response
 * @param {object} idToPlayer  { [sourceId]: { name, type } }
 * @param {{ refreshKeepsStack?: boolean, skipPairedRefresh?: boolean, creditCaster?: boolean }} [opts]
 *   the quirks of WoW Forever's logs (all seen in a real Barrow report, all off for TBC):
 *   - refreshKeepsStack: a refresh without a stack count counts at the stack its target
 *     holds (applies, stack-ups and removals walked per target), not as stack 1;
 *   - skipPairedRefresh: a stack-up to 3, 4 or 5 is logged twice, as the stack-up and a
 *     refresh with the same time, source and target; the refresh is not counted;
 *   - creditCaster: a debuff event names the debuff's owner, not who cast the Sunder
 *     (a DPS warrior's Sunder on the tank's stack shows as the tank's), so each
 *     application goes to the player of its Sunder cast (one more events query).
 * @returns {Promise<null | Array<{name,type,total,below5}>>}
 */
async function analyzeSunder(wcl, reportId, fights, idToPlayer, { refreshKeepsStack = false, skipPairedRefresh = false, creditCaster = false } = {}) {
    const end = fights.end || 999999999999;
    let events;
    let casterOf = (ev) => ev.sourceID;
    try {
        events = await wcl.getAllEvents(reportId, "debuffs", 0, end, { hostility: 1, filter: SUNDER_FILTER });
        if (creditCaster) casterOf = makeCasterLookup(await wcl.getAllEvents(reportId, "casts", 0, end, { filter: SUNDER_FILTER }));
    } catch {
        return null;
    }
    const bySource = {};
    const held = {}; // target -> its current stack, for refreshes without one
    let prev = null;
    for (const ev of events) {
        const paired = skipPairedRefresh && isPairedRefresh(ev, prev);
        prev = ev;
        const target = targetKey(ev);
        if (ev.type === "removedebuff") delete held[target];
        if (!APPLY_TYPES.has(ev.type) || paired) continue;
        const stack = ev.stack || (refreshKeepsStack && ev.type === "refreshdebuff" && held[target]) || 1; // applydebuff = first stack
        held[target] = stack;
        const source = casterOf(ev);
        if (source === undefined || source === null) continue;
        const rec = bySource[source] || (bySource[source] = { total: 0, below5: 0 });
        rec.total++;
        if (stack < 5) rec.below5++;
    }
    const rows = [];
    for (const [sid, rec] of Object.entries(bySource)) {
        const p = idToPlayer[sid];
        if (!p) continue; // ignore non-raider / pet sources
        rows.push({ name: p.name, type: p.type, total: rec.total, below5: rec.below5 });
    }
    rows.sort((a, b) => b.total - a.total);
    return rows.length ? rows : null;
}

module.exports = { analyzeSunder };
