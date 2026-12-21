// What a raider wore in most boss fights.
//
// The casts table spans the whole raid and lists every item a raider had on: a swap
// piece for one boss, a whole second set for an off-spec. Judged as one list, the necklace
// without an enchant that was worn twice counts as a gap although the one worn twelve
// times is enchanted (Dec 2026), and a healer's set is held against a damage dealer.
// So per slot only the item of most boss fights stays; a slot that was empty in most of
// them (a two-hander's off hand) stays empty.
//
// The fights' gear comes from the `combatantinfo` events, one request for the whole
// report, and only when somebody swapped at all. Without an answer the gear stays as it was.

const FILTER = "type=\"combatantinfo\"";
const isEmpty = (id) => id === undefined || id === null || String(id) === "0";

/** Whether anyone has more than one item in a slot. */
function anySwaps(entries) {
    return entries.some((p) => {
        const slots = (p.gear || []).filter((g) => g && !isEmpty(g.id)).map((g) => Number(g.slot));
        return new Set(slots).size < slots.length;
    });
}

/** sourceID -> slot -> item id ("0" = empty) -> { fights, enchant }, over the boss fights. */
function countWorn(events, bossIds) {
    const worn = new Map();
    for (const e of events) {
        if (!Array.isArray(e.gear) || !e.gear.length || !bossIds.has(e.fight)) continue;
        if (!worn.has(e.sourceID)) worn.set(e.sourceID, new Map());
        const slots = worn.get(e.sourceID);
        e.gear.forEach((g, slot) => {
            if (!slots.has(slot)) slots.set(slot, new Map());
            const id = g && !isEmpty(g.id) ? String(g.id) : "0";
            const seen = slots.get(slot).get(id) || { fights: 0 };
            // the events come in order, so the last fight's enchant stands
            slots.get(slot).set(id, { fights: seen.fights + 1, enchant: g ? g.permanentEnchant : undefined });
        });
    }
    return worn;
}

/** The gear with one item per slot: the one of most fights. A slot the events say nothing about keeps its first item. */
function mainGear(gear, slots) {
    const out = [];
    const done = new Set();
    for (const item of gear) {
        const slot = Number(item && item.slot);
        if (!item || done.has(slot)) continue;
        done.add(slot);
        const here = gear.filter((g) => g && Number(g.slot) === slot);
        const seen = slots && slots.get(slot);
        const top = seen ? [...seen].reduce((a, b) => (b[1].fights > a[1].fights ? b : a)) : null;
        if (!top) { out.push(item); continue; }
        if (top[0] === "0") {
            const empty = here.find((g) => isEmpty(g.id));
            if (empty) out.push(empty);
            continue;
        }
        const main = here.find((g) => String(g.id) === top[0]);
        if (!main) { out.push(item); continue; }
        const worn = { ...main };
        if (top[1].enchant) worn.permanentEnchant = top[1].enchant;
        else delete worn.permanentEnchant;
        out.push(worn);
    }
    return out;
}

/**
 * The entries of the casts table with the gear of most boss fights.
 * @param {object} wcl
 * @param {string} reportId
 * @param {object} fights   the report's fight list (report/fights response)
 * @param {object} table    the casts table over the whole raid; not changed
 * @returns {Promise<object>} the table to judge the gear by
 */
async function withMainGear(wcl, reportId, fights, table) {
    const entries = (table && table.entries) || [];
    if (!anySwaps(entries)) return table;
    const list = (fights && fights.fights) || [];
    const bossIds = new Set(list.filter((f) => f.boss > 0).map((f) => f.id));
    if (!bossIds.size) return table;
    let events;
    try {
        events = await wcl.getAllEvents(reportId, "summary", 0, Math.max(...list.map((f) => f.end_time || 0)), { filter: FILTER });
    } catch (e) {
        console.error("main gear failed:", e.message);
        return table;
    }
    const worn = countWorn(events || [], bossIds);
    return { ...table, entries: entries.map((p) => (worn.has(p.id) ? { ...p, gear: mainGear(p.gear || [], worn.get(p.id)) } : p)) };
}

module.exports = { withMainGear };
