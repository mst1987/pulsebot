// RPB (Role Performance Breakdown) — orchestrates the individual analyzers and
// returns one structured result grouped by role, mirroring what the original
// spreadsheet produces across its Tank/Healer/Caster/Physical sheets.
//
// This is the RPB counterpart to the CLA analyzers that already live one level up
// (gearIssues, consumables, drums, ...). The two do not overlap: the CLA covers
// gear and consumables, the RPB covers performance.
const rpbData = require("../../../config/data/rpbData");
const { ROLES, exclusionOf, withExclusion, collectFromSummaries, roleForClass, bossFights, totalFightTime } = require("./common");
const { analyzeDamage, DAMAGE_PARTS } = require("./damage");
const { analyzeActivity } = require("./activity");
const { analyzeInterrupts, usageForPlayer, bossSecondsOf } = require("./usage");
const { analyzeValidation } = require("./validate");
const { RPB_PARTS } = require("../rules");

/**
 * Fetch one report/tables/summary per boss fight. These carry the raid
 * composition (for roles) and the gear snapshot (for spell haste + trinkets).
 */
async function fetchBossSummaries(wcl, reportId, fights, excluded) {
    const out = [];
    for (const f of bossFights(fights, excluded)) {
        try {
            out.push(await wcl.getSummary(reportId, f.start_time, f.end_time));
        } catch {
            // a single boss failing is not fatal — roles fall back to the majority
            // of the remaining fights
        }
    }
    return out;
}

/**
 * Per-player tables, fetched once and shared by the usage and activity
 * analyzers: the full cast table, a trash-only one, and the buffs (needed for
 * the haste correction).
 */
async function fetchPlayerTables(wcl, reportId, end, players, bossSeconds, excluded) {
    const tables = {};
    const usage = [];
    for (const p of players) {
        let all;
        let trash = null;
        let buffs = null;
        try {
            all = await wcl.getCasts(reportId, 0, end, withExclusion({ sourceid: p.id }, excluded));
        } catch {
            continue;
        }
        try {
            trash = await wcl.getCasts(reportId, 0, end, withExclusion({ sourceid: p.id, encounter: 0 }, excluded));
        } catch {
            // without the trash table everything counts as boss usage
        }
        try {
            buffs = await wcl.getBuffs(reportId, 0, end, withExclusion({ sourceid: p.id }, excluded));
        } catch {
            // buffs only feed the haste correction
        }
        tables[p.name] = { casts: all, buffs };
        usage.push(usageForPlayer(p, (all && all.entries) || [], (trash && trash.entries) || [], bossSeconds));
    }
    return { tables, usage };
}

/** The roster grouped by role for the role-oriented output, with each raider's trinkets. */
function groupByRole(players, roles, trinkets) {
    const byRole = {};
    for (const role of ROLES) byRole[role] = [];
    for (const p of players) {
        const role = roles[p.name] || "Physical";
        (byRole[role] || (byRole[role] = [])).push({
            name: p.name,
            type: p.type,
            trinkets: Object.entries(trinkets[p.name] || {})
                .sort((a, b) => b[1] - a[1])
                .map(([itemName, count]) => ({ itemName, count })),
        });
    }
    return byRole;
}

/**
 * Run the RPB analysis: every part the rule set switches on (rules.rpbParts, see
 * utils/logcheck/rules.js; all of them without a rule set). A part that is off
 * makes none of its Warcraft-Logs calls and leaves its field null:
 * - "roles": roles from one summary per boss fight (roles stays {}, byRole null)
 * - "usage" / "activity": the three cast/buff tables per player behind both
 * - "avoidable", "reflected", "friendlyFire", "deaths": the columns of `damage`
 * - "interrupts", "validation"
 *
 * @param {WarcraftLogs} wcl
 * @param {string} reportId
 * @param {object} fights   WCL fights response
 * @param {Array<{id,name,type}>} players  selected players (see logcheck/common.js)
 * @param {{ rules?: object }} [opts]  the report's rule set (role mapping, parts); TBC without one
 * @returns {Promise<null | object>}
 */
async function analyzeRpb(wcl, reportId, fights, players, { rules } = {}) {
    if (!players || players.length === 0) return null;
    const end = fights.end || 999999999999;
    const parts = new Set((rules && rules.rpbParts) || RPB_PARTS);
    const on = (part) => parts.has(part);
    // the encounters dropped from every number (TBC: Kalecgos; Forever: none)
    const excluded = exclusionOf(rules || undefined);

    const summaries = on("roles") ? await fetchBossSummaries(wcl, reportId, fights, excluded) : [];
    const { roleCounts, gearSpellHaste, trinkets } = collectFromSummaries(summaries);

    // role per player, with the class-specific tie-breaks of the original
    const roles = {};
    if (on("roles")) {
        for (const p of players) {
            roles[p.name] = roleForClass(p.type, roleCounts[p.id] || {}, rules);
        }
    }

    const bossSeconds = bossSecondsOf(fights, excluded);

    const perPlayer = on("usage") || on("activity");
    const { tables, usage } = perPlayer
        ? await fetchPlayerTables(wcl, reportId, end, players, bossSeconds, excluded)
        : { tables: {}, usage: [] };

    // the remaining analyzers run independently; a failure must not sink the rest
    let damage = null;
    let activity = null;
    let interrupts = null;
    let validation = null;
    const damageParts = DAMAGE_PARTS.filter(on);
    if (damageParts.length) {
        try { damage = await analyzeDamage(wcl, reportId, fights, players, { parts: damageParts, excluded }); } catch (e) { console.error("rpb damage failed:", e.message); }
    }
    if (on("activity")) {
        try { activity = analyzeActivity(fights, players, tables, gearSpellHaste, excluded); } catch (e) { console.error("rpb activity failed:", e.message); }
    }
    if (on("interrupts")) {
        try { interrupts = await analyzeInterrupts(wcl, reportId, fights, { excluded }); } catch (e) { console.error("rpb interrupts failed:", e.message); }
    }
    if (on("validation")) {
        // the trash requirements are TBC's tables; a rule set without them only checks the bosses
        const trashRequirements = !(rules && rules.data && rules.data.rpb === null);
        try { validation = await analyzeValidation(wcl, reportId, fights, { trashRequirements, excluded }); } catch (e) { console.error("rpb validation failed:", e.message); }
    }

    const byRole = on("roles") ? groupByRole(players, roles, trinkets) : null;

    return {
        roles,
        byRole,
        raidSeconds: Math.round(totalFightTime(fights, { excluded }) / 1000),
        bossSeconds,
        damage,
        activity,
        interrupts,
        validation,
        usage: on("usage") ? usage : null,
        headings: rpbData.HEADINGS,
    };
}

/** Short summary lines for the Discord reply / report overview. */
function rpbSummaryLines(rpb) {
    if (!rpb) return [];
    const lines = [];
    const roleCounts = Object.entries(rpb.byRole || {})
        .filter(([, list]) => list.length)
        .map(([role, list]) => `${role} ${list.length}`)
        .join(", ");
    if (roleCounts) lines.push(`🎭 Rollen: ${roleCounts}`);
    if (rpb.damage) {
        const deaths = rpb.damage.players.reduce((n, p) => n + (p.deaths || 0), 0);
        lines.push(`💀 Tode: **${deaths}**`);
    }
    if (rpb.interrupts) lines.push(`🛑 Unterbrechungen: ${rpb.interrupts.players.length} Spieler`);
    if (rpb.validation && rpb.validation.valid !== null) {
        lines.push(rpb.validation.valid ? "✅ Log erfüllt die Trash-Anforderungen" : "⚠️ Trash-Anforderungen nicht erfüllt");
    }
    return lines;
}

module.exports = { analyzeRpb, rpbSummaryLines, fetchBossSummaries };
