const { parseReportLink } = require("./logLinks");
const { buildGearIssues, buildArmory } = require("./gear/gearIssues");
const { analyzeConsumables } = require("./consumables/consumables");
const { analyzeShadowResi } = require("./consumables/shadowResi");
const { analyzeDrums } = require("./consumables/drums");
const { analyzePotions, potionsByName, potionGroupKeys, noPotions } = require("./consumables/potions");
const { analyzeSunder } = require("./buffs/sunder");
const { analyzeBossUptimes } = require("./buffs/bossUptimes");
const { analyzeFightTimeline } = require("./fights/fightTimeline");
const { analyzeFightSeries, summarizeFightSeries } = require("./fights/fightSeries");
const { analyzeRaidDebuffs } = require("./buffs/raidDebuffs");
const { analyzeCooldownTimeline } = require("./fights/cooldownTimeline");
const { analyzeTotems } = require("./buffs/totems");
const { analyzeMechanics } = require("./fights/mechanics");
const { analyzeActivityTimeline } = require("./fights/activityTimeline");
const { analyzeHealers } = require("./fights/healers");
const { analyzeRaidBuffs } = require("./buffs/raidBuffs");
const { buildRecommendations } = require("./recommendations/recommendations");
const { analyzeRpb, rpbSummaryLines } = require("./rpb");
const { selectPlayers } = require("./common");
const { analyzeRaidProgress, progressSummary } = require("./raid/raidProgress");
const { buildKillRoster } = require("./raid/killRoster");
const { resolveSituationalGear } = require("./gear/gearVariants");
const { withMainGear } = require("./gear/mainGear");
const { logcheckRules, RPB_ANALYZER } = require("./rules");
const { saveReport, getReport } = require("../../stores/loot/reportStore");
const { getConfig } = require("../../stores/settings/settingsStore");
const WarcraftLogsV2 = require("../../classes/warcraftlogsV2");
const { publicBaseUrl } = require("../../config/variables");
const { isApiClosed, apiClosedMessage, isKeyNotOptedIn, keyOptInMessage } = require("../../services/logcheck/apiClosed");
const { resolveReportVersion, logcheckSupported, wclClientFor, wclApiSite, reportLink, unsupportedMessage } = require("../../services/logcheck/logVersion");

// A user-facing failure whose message is safe to show directly.
class ReportError extends Error {}

/**
 * The raid was still running: its final boss is not down yet. Thrown before any
 * of the expensive analysis happens, and carries the progress so the caller can
 * offer "evaluate anyway" (opts.force) with the actual reason in hand.
 */
class IncompleteRaidError extends ReportError {
    constructor(progress) {
        super(`Der Raid sieht noch nicht abgeschlossen aus. ${progressSummary(progress)}`);
        this.progress = progress;
        // Callers branch on this flag rather than `instanceof`: they are spread
        // over the bot and the web api, and every one of them mocks this module
        // in its tests — a mock without the class turns `instanceof` into a
        // TypeError, which would swallow the real error behind it.
        this.incomplete = true;
    }
}

/**
 * The log belongs to a game version the log check has no rules for yet
 * (services/logcheck/logVersion.js, #746). Thrown before any request to
 * Warcraft Logs; `unsupported` and `versionId` let the bot word it in the
 * reader's language (same flag-not-instanceof reason as IncompleteRaidError).
 */
class UnsupportedVersionError extends ReportError {
    constructor(versionId) {
        super(unsupportedMessage(versionId));
        this.unsupported = true;
        this.versionId = versionId;
    }
}

/**
 * Warcraft Logs does not give the version's logs out over its API (services/logcheck/
 * apiClosed.js). `unsupported` as above, so every caller words it as a refusal and
 * not as a broken link; `apiClosed` tells the two apart.
 */
class ApiClosedError extends ReportError {
    constructor(versionId) {
        super(apiClosedMessage(versionId));
        this.unsupported = true;
        this.apiClosed = true;
        this.versionId = versionId;
    }
}

// In-flight guard keyed by WCL report id + the sections being built, so a double
// form submit (or two tabs) racing on the same link joins the build already
// underway instead of spending several seconds of API calls twice and leaving two
// duplicate report entries. CLA and RPB are keyed apart so clicking both buttons
// in quick succession runs them side by side rather than returning one for both.
const inFlight = new Map();

// The two analysis halves a report can carry.
const SECTION_CLA = "cla";
const SECTION_RPB = "rpb";
const ALL_SECTIONS = [SECTION_CLA, SECTION_RPB];

/** Normalise the sections option to a clean, ordered list. */
function normalizeSections(sections) {
    if (!sections) return [...ALL_SECTIONS];
    const list = Array.isArray(sections) ? sections : [sections];
    const wanted = ALL_SECTIONS.filter((s) => list.includes(s));
    return wanted.length ? wanted : [...ALL_SECTIONS];
}

/**
 * Build a logcheck report from a WCL link/id. Shared by the /logcheck Discord
 * command, the log-channel buttons and the web admin CLA panel.
 * Returns { id, url, report }.
 *
 * @param {string} link
 * @param {object} [opts]
 * @param {string|string[]} [opts.sections]  "cla", "rpb" or both (default: both)
 * @param {string} [opts.mergeIntoId]  existing report id to merge the result into,
 *   so both halves of a log end up on one page under one link
 * @param {boolean} [opts.force]  build even though the raid's final boss is not
 *   down yet — the deliberate answer to an IncompleteRaidError
 * @param {object} [opts.event]  the raid the log is linked to: its version is the report's
 * @param {string} [opts.versionId]  the stored version of a tracked log (logStore);
 *   without event or version the link's host decides, else TBC (logVersion.js)
 * @param {string[]} [opts.plannedIds]  the instances the linked raid planned: each
 *   one has to be finished too, even before the log reached it (raidProgress.js)
 * @param {string} [opts.guildId]  the Discord server the evaluation is made on (#920); a merged page keeps its own
 * @throws {ReportError} with a user-friendly message on any expected failure
 * @throws {IncompleteRaidError} when the raid is still running and force is not set
 * @throws {UnsupportedVersionError} for a version the log check has no rules for — before any WCL request
 */
async function buildReport(link, opts = {}) {
    const { host, id: reportId } = parseReportLink(link);
    if (!reportId) {
        throw new ReportError("Konnte keine Report-ID aus dem Link lesen.");
    }
    const { versionId } = resolveReportVersion({ event: opts.event, versionId: opts.versionId, host });
    if (!logcheckSupported(versionId)) throw new UnsupportedVersionError(versionId);
    const sections = normalizeSections(opts.sections);
    // A forced build must not join an in-flight one that is about to refuse, and
    // vice versa — they answer different questions about the same report. The same
    // log built for two servers at once is two evaluations, one per server (#920).
    const key = `${reportId}:${sections.join("+")}${opts.force ? ":force" : ""}:${opts.guildId || ""}`;
    const running = inFlight.get(key);
    if (running) return running;
    const build = buildReportForId(reportId, sections, opts.mergeIntoId, !!opts.force, { host, versionId, plannedIds: opts.plannedIds, guildId: opts.guildId })
        .finally(() => inFlight.delete(key));
    inFlight.set(key, build);
    return build;
}

async function buildReportForId(reportId, sections, mergeIntoId, force, { host, versionId, plannedIds, guildId }) {
    // The version's rule set (#747): its classes, its role mapping and which
    // analyzers run. TBC runs every one, exactly as before.
    const rules = logcheckRules(versionId);
    const wcl = connectWcl(versionId);
    const fights = await loadFromWcl(() => wcl.getFights(reportId), versionId);

    // Before anything expensive: has the raid actually ended? The fight list is
    // the one request this needs, and it is the one already made — so a refusal
    // costs a single call instead of the dozens the analysis would spend.
    const progress = analyzeRaidProgress(fights, { versionId, plannedIds });
    if (!force && !progress.complete) throw new IncompleteRaidError(progress);

    const table = await loadFromWcl(() => wcl.getCasts(reportId, 0, fights.end || 999999999999), versionId);
    // gem and enchant rules are version data: a rule set without them checks no gear
    // where enchants are judged per spec, by the gear of most boss fights and not by every swap piece
    const gearTable = rules.data.gear && rules.data.gear.enchants ? await withMainGear(wcl, reportId, fights, table) : table;
    const players = rules.data.gear ? buildGearIssues(gearTable, { gemsToConsider: 3, rules }) : [];
    const playerEntries = selectPlayers(table, rules);
    const idToPlayer = {};
    for (const p of playerEntries) idToPlayer[p.id] = { name: p.name, type: p.type };

    // these hit the API; failures should not abort the whole report
    const ctx = { wcl, reportId, fights, table, playerEntries, idToPlayer, versionId, rules };
    const cla = sections.includes(SECTION_CLA) ? await runClaAnalyzers(ctx) : emptyCla();
    const rpb = sections.includes(SECTION_RPB) && rules.analyzers.includes(RPB_ANALYZER) ? await runRpb(ctx) : null;

    const roster = buildRoster(selectPlayers(gearTable, rules), players, cla.potions, rules);
    // A piece worn for one boss only (Mark of the Champion and its like) is not
    // what the raider plays with, and the loot council must not compare against
    // it. So for those slots — and only those — the fights are walked to find
    // what they wore the rest of the night. Costs nothing on a normal raid,
    // because normally nobody wears one.
    try {
        await resolveSituationalGear(wcl, reportId, fights, roster, { rules });
    } catch (e) {
        console.error("situational gear failed:", e.message);
    }

    const report = {
        title: fights.title || reportId,
        zone: fights.zoneName || (fights.zone ? String(fights.zone) : ""),
        date: fights.start ? new Date(fights.start).toLocaleString("de-DE") : "",
        reportId,
        // where the link pointed, else the site of the report's version (#746)
        reportUrl: reportLink({ host, reportId, versionId }),
        reportHost: host,
        versionId,
        generatedAt: Date.now(),
        sections,
        // Kept on the report so a page built over a still-running raid says so,
        // instead of the reader having to remember that it was forced.
        raidProgress: progress,
        players,
        ...cla,
        rpb,
        roster,
        // who stood in which boss kill (#990): the attendance reads it to suggest "left early"
        kills: buildKillRoster(fights),
        icons: collectIcons(cla),
    };
    return finishReport(report, sections, mergeIntoId, guildId);
}

// ---- buildReportForId's phases (#431) ---------------------------------------

/** The v1 client on the site the log check reads the version from (logVersion.wclApiSite). */
function connectWcl(versionId) {
    let wcl;
    try {
        wcl = wclClientFor(versionId);
    } catch {
        throw new ReportError("WCL-API-Key fehlt (WARCRAFTLOGS_API_KEY in .env).");
    }
    if (!wcl) throw new UnsupportedVersionError(versionId);
    return wcl;
}

/** One WCL request the report cannot do without; a failure becomes a ReportError. */
async function loadFromWcl(request, versionId) {
    try {
        return await request();
    } catch (e) {
        if (isApiClosed(versionId, e)) throw new ApiClosedError(versionId);
        if (isKeyNotOptedIn(e)) throw new ReportError(keyOptInMessage(wclApiSite(versionId)));
        const status = e.response ? ` (HTTP ${e.response.status})` : "";
        throw new ReportError(`Report konnte nicht geladen werden${status}. Stimmt der Link und ist der Report öffentlich?`);
    }
}

/**
 * The CLA analyzers in the order they run — later ones build on the fight
 * timeline and write their bands into it. `run(ctx, out)` sees the results so
 * far in `out`; a failing analyzer leaves its field null and is logged as
 * "<key> failed". Only those the report's rule set lists run
 * (`rules.analyzers`, utils/logcheck/rules.js, whose CLA_ANALYZER_KEYS name
 * these keys in this order); the others leave their field null as well.
 */
const CLA_ANALYZERS = [
    { key: "consumables", run: (c) => analyzeConsumables(c.wcl, c.reportId, c.fights, c.playerEntries, c.rules) },
    { key: "drums", run: (c) => analyzeDrums(c.wcl, c.reportId, c.fights) },
    { key: "potions", run: (c) => analyzePotions(c.wcl, c.reportId, c.fights, c.rules) },
    { key: "shadowResi", run: (c) => analyzeShadowResi(c.table, c.fights, c.rules) },
    { key: "sunder", run: (c) => analyzeSunder(c.wcl, c.reportId, c.fights, c.idToPlayer, c.rules.data.sunderLog || {}) },
    { key: "bossUptimes", run: (c) => analyzeBossUptimes(c.wcl, c.reportId, c.fights) },
    // The time axis every fight chart draws on: fight bounds and deaths now,
    // debuff/totem/cooldown bands from the analyzers that build on it.
    { key: "timeline", run: (c) => analyzeFightTimeline(c.wcl, c.reportId, c.fights, c.idToPlayer, { versionId: c.versionId }) },
    // Raid DPS/HPS and boss health per fight, on the timeline, plus each
    // raider's own curve from the same answer; the dip summary is its own
    // field. Needs the WCL v2 client from the settings; without one the
    // series stays null.
    {
        key: "fightSeries",
        run: async (c, out) => {
            const v2 = getConfig().warcraftlogsV2 || {};
            await analyzeFightSeries(new WarcraftLogsV2(v2), c.reportId, c.fights, out.timeline, c.idToPlayer);
            return summarizeFightSeries(out.timeline);
        },
    },
    // Debuffs on the boss per fight, written into the timeline; the summary is its own field.
    { key: "raidDebuffs", run: (c, out) => analyzeRaidDebuffs(c.wcl, c.reportId, c.fights, c.playerEntries, out.timeline) },
    // Cooldown presses per player per fight, on the timeline; the summary is its own field.
    { key: "cooldowns", run: (c, out) => analyzeCooldownTimeline(c.wcl, c.reportId, c.fights, c.idToPlayer, out.timeline) },
    // Each shaman's totems per fight (drops, party-buff bands, twisting), written into the timeline.
    { key: "totems", run: (c, out) => analyzeTotems(c.wcl, c.reportId, c.fights, c.playerEntries, out.timeline) },
    // Avoidable hits and judged deaths per fight, on the timeline; the summary is its own field.
    { key: "mechanics", run: (c, out) => analyzeMechanics(c.wcl, c.reportId, c.fights, c.idToPlayer, out.timeline) },
    // Activity bands and holes per player per fight (after mechanics, which label the holes).
    { key: "activity", run: (c, out) => analyzeActivityTimeline(c.wcl, c.reportId, c.fights, c.idToPlayer, out.timeline) },
    // Healers per fight (overheal, mana, dispels, the tank's shields), on the timeline; the summary is its own field.
    { key: "healers", run: (c, out) => analyzeHealers(c.wcl, c.reportId, c.fights, c.idToPlayer, out.timeline) },
    // Raid buffs on every player per fight (missing, run out, wrong role), on the timeline; the summary is its own field.
    { key: "raidBuffs", run: (c, out) => analyzeRaidBuffs(c.wcl, c.reportId, c.fights, c.playerEntries, c.idToPlayer, out.timeline) },
];

/** Every CLA field null, in the report's order (CLA_FIELDS). */
function emptyCla() {
    return Object.fromEntries(CLA_FIELDS.map((key) => [key, null]));
}

async function runClaAnalyzers(ctx) {
    const out = emptyCla();
    const wanted = new Set(ctx.rules.analyzers);
    for (const analyzer of CLA_ANALYZERS) {
        if (!wanted.has(analyzer.key)) continue;
        try {
            out[analyzer.key] = await analyzer.run(ctx, out);
        } catch (e) {
            console.error(`${analyzer.key} failed:`, e.message);
        }
    }
    return out;
}

/**
 * RPB (Role Performance Breakdown) — the performance half of the analysis.
 * Considerably more API calls than the CLA sections, so it runs last and its
 * failure leaves the rest of the report intact.
 */
async function runRpb(ctx) {
    try {
        return await analyzeRpb(ctx.wcl, ctx.reportId, ctx.fights, ctx.playerEntries, { rules: ctx.rules });
    } catch (e) {
        console.error("rpb failed:", e.message);
        return null;
    }
}

/** The icons captured from the API (for headers / detail page). */
function collectIcons({ consumables, potions, drums }) {
    const potionIcon = (key) => potions && potions.icons && potions.icons[key];
    if (potions && potions.groups) {
        return { ...(consumables && consumables.icons), ...Object.fromEntries(potionGroupKeys(potions).map((g) => [g, potionIcon(g)])) };
    }
    return {
        ...(consumables && consumables.icons),
        destruction: potionIcon("destruction"),
        haste: potionIcon("haste"),
        mana: potionIcon("mana"),
        drums: drums && drums.icon,
    };
}

/** Per-raider detail data: armory, their gear issues, their potions. */
function buildRoster(playerEntries, players, potions, rules) {
    const issuesByName = {};
    for (const p of players) issuesByName[p.name] = p.issues;
    const potionMap = potionsByName(potions);
    return playerEntries.map((p) => ({
        name: p.name,
        type: p.type,
        armory: buildArmory(p, { gemsToConsider: 3, rules }),
        issues: issuesByName[p.name] || [],
        potions: potionMap[p.name] || noPotions(rules),
    }));
}

/** Merge into an existing page if asked, rebuild the recommendations, save. */
function finishReport(fresh, sections, mergeIntoId, guildId = "") {
    // When the other half of this log was already evaluated, fold this result into
    // that page instead of creating a second one — the Discord link stays valid and
    // simply gains the new tabs.
    const existing = mergeIntoId ? getReport(mergeIntoId) : null;
    const report = existing ? mergeReports(existing, fresh, sections) : fresh;

    // The recommendations read the whole page, so they are rebuilt after every
    // half; what the raid lead already approved or rewrote is kept beside them
    // (recommendationReview, keyed by player and finding) and survives the rebuild.
    report.recommendations = buildRecommendations(report);
    if (existing && existing.recommendationReview) report.recommendationReview = existing.recommendationReview;
    // The Discord server the evaluation belongs to (#920): a merged page keeps the server it already had.
    // Only set when known, so a build without a server stays byte for byte as before (golden master).
    const ownGuild = String((existing && existing.guildId) || guildId || "");
    if (ownGuild) report.guildId = ownGuild;

    const id = saveReport(report, existing ? mergeIntoId : undefined);
    const url = `${publicBaseUrl}/r/${id}`;
    return { id, url, report };
}

/**
 * Fold a freshly built half into an existing report. Only the sections that were
 * just computed are taken from `fresh`; everything else is kept from `existing`,
 * so re-running the CLA never wipes an RPB result that is already on the page.
 */
function mergeReports(existing, fresh, sections) {
    const merged = { ...existing };
    // shared meta always follows the newer run
    for (const key of ["title", "zone", "date", "reportId", "reportUrl", "reportHost", "versionId", "generatedAt", "players", "kills"]) {
        if (fresh[key] !== undefined && fresh[key] !== null) merged[key] = fresh[key];
    }
    merged.roster = mergeRoster(existing.roster, fresh.roster, sections);
    if (sections.includes(SECTION_CLA)) {
        for (const key of CLA_FIELDS) {
            merged[key] = fresh[key];
        }
        merged.icons = { ...(existing.icons || {}), ...(fresh.icons || {}) };
    }
    if (sections.includes(SECTION_RPB)) {
        merged.rpb = fresh.rpb;
    }
    merged.sections = [...new Set([...(existing.sections || []), ...sections])];
    return merged;
}

/**
 * The roster is shared by both halves, but not every field in it is.
 *
 * Armory and gear issues are computed on every run, so the fresh roster is the
 * right base. The potion counts are not: they come from the CLA analyzers, so an
 * RPB-only run builds them as zeros. Taking that roster wholesale used to blank
 * the Potions column of an already-evaluated CLA half — the Tränke tab kept its
 * numbers (it reads report.potions) while the Raider tab showed nothing but 0s.
 */
function mergeRoster(existingRoster, freshRoster, sections) {
    // An empty fresh roster means the run could not resolve the raid at all; the
    // roster already on the page is better than none.
    const fresh = (freshRoster && freshRoster.length) ? freshRoster : (existingRoster || []);
    if (sections.includes(SECTION_CLA)) return fresh;
    const byName = new Map((existingRoster || []).map((p) => [p.name, p]));
    return fresh.map((p) => {
        const previous = byName.get(p.name);
        return previous && previous.potions ? { ...p, potions: previous.potions } : p;
    });
}

// Report fields each half owns. Only these are dropped when a half is discarded;
// the shared meta (title, players, roster, ...) belongs to the page itself.
const CLA_FIELDS = ["consumables", "shadowResi", "drums", "potions", "sunder", "bossUptimes", "timeline", "fightSeries", "raidDebuffs", "cooldowns", "totems", "mechanics", "activity", "healers", "raidBuffs"];
const RPB_FIELDS = ["rpb"];

/**
 * Remove one half's data from a report, keeping the other half intact.
 *
 * Used when an evaluation is discarded — typically an RPB run that was cut short
 * and produced partial numbers — so it can be re-run without also throwing away
 * the CLA result sitting on the same page.
 *
 * @returns {{ report: object, remaining: string[] }}
 */
function stripSection(report, section) {
    const stripped = { ...report };
    for (const key of section === SECTION_RPB ? RPB_FIELDS : CLA_FIELDS) {
        stripped[key] = null;
    }
    const before = Array.isArray(report.sections) && report.sections.length
        ? report.sections
        : [...ALL_SECTIONS].filter((s) => (s === SECTION_RPB ? report.rpb : report.consumables));
    const remaining = before.filter((s) => s !== section);
    stripped.sections = remaining;
    return { report: stripped, remaining };
}

/**
 * Short human-readable summary lines for a built report (Discord/UI).
 *
 * @param {object} report
 * @param {string|string[]} [only]  restrict the lines to one half ("cla"/"rpb");
 *   used by the log-channel buttons so a CLA run does not report RPB numbers that
 *   happen to sit on the same merged page.
 */
/** "genutzt 71 % der möglichen, n verpasst" — the raid's cooldown discipline in one line. */
function cooldownsLine(cooldowns) {
    const players = cooldowns.players || [];
    const possible = players.reduce((n, p) => n + (p.possible || 0), 0);
    const missed = players.reduce((n, p) => n + (p.missed || 0), 0);
    if (!possible) return `${players.length} Spieler`;
    return `${Math.round(((possible - missed) / possible) * 100)} % der möglichen genutzt, ${missed} verpasst`;
}

/** "n Heiler, Ø Overheal p %, n Dispels, n nie entfernt" — the healers' night in one line. */
function healersLine(healers) {
    const players = healers.players || [];
    if (!players.length) return "keine Daten";
    const raw = players.reduce((n, p) => n + (p.healingTotal || 0) + (p.overhealTotal || 0), 0);
    const over = players.reduce((n, p) => n + (p.overhealTotal || 0), 0);
    const dispels = players.reduce((n, p) => n + (p.dispels || 0), 0);
    const missed = (healers.raid && healers.raid.dispelsMissed) || 0;
    const empty = players.reduce((n, p) => n + (p.manaLowFights || 0), 0);
    const parts = [`${players.length} Heiler`, `Ø Overheal ${raw ? Math.round((over / raw) * 100) : 0} %`, `${dispels} Dispels${missed ? `, ${missed} nie entfernt` : ""}`];
    if (empty) parts.push(`${empty}× unter 10 % Mana`);
    return parts.join(", ");
}

/** "n Schamanen, m Kämpfe mit Twisting, Windfury Ø p %" — the melee shamans' twisting at a glance. */
function totemsLine(totems) {
    const players = totems.players || [];
    const melee = players.filter((p) => p.wfFights > 0);
    const twisting = melee.reduce((n, p) => n + p.twistingFights, 0);
    const wf = melee.length ? Math.round(melee.reduce((n, p) => n + (p.wfUptimeAvg || 0), 0) / melee.length) : null;
    return `${players.length} Schamane${players.length === 1 ? "" : "n"}${melee.length ? `, ${twisting} Kämpfe mit Twisting, Windfury Ø ${wf} %` : ""}`;
}

/** The three biggest raid-level findings, one line each — the Discord summary's "what to fix". */
function raidRecommendationLines(recommendations) {
    const raid = (recommendations && recommendations.raid) || [];
    return raid.slice(0, 3).map((i) => `💡 ${i.title}`);
}

/** "Ø 87 % aktiv, n Lücken, davon m unerklärt" — how much of the fights the raid was doing something. */
function activityLine(activity) {
    const players = activity.players || [];
    if (!players.length) return "keine Daten";
    const avg = Math.round(players.reduce((n, p) => n + (p.activeAvg || 0), 0) / players.length);
    const gaps = players.reduce((n, p) => n + (p.gaps || 0), 0);
    const unexplained = players.reduce((n, p) => n + (p.unexplainedMs || 0), 0);
    return `Ø ${avg} % aktiv, ${gaps} Lücken, ${Math.round(unexplained / 1000)} s unerklärt`;
}

/** "n Tode, m vermeidbar, k früh · x Treffer durch Mechaniken" — the raid's discipline in one line. */
function deathsLine(mechanics) {
    const d = mechanics.deaths || { total: 0, avoidable: 0, early: 0 };
    const hits = (mechanics.mechanics || []).reduce((n, m) => n + (m.hits || 0), 0);
    return `${d.total} Tode, ${d.avoidable} vermeidbar, ${d.early} früh · ${hits} Treffer durch Mechaniken`;
}

/** "n erwartet, m mit Lücken" — the expected debuffs and how many of them fell short somewhere. */
function debuffsMissingLine(raidDebuffs) {
    const rows = (raidDebuffs.rows || []).filter((r) => r.expected);
    const short = rows.filter((r) => r.missing > 0 || r.avgUptime < 90);
    return `${rows.length} erwartet, ${short.length} mit Lücken`;
}

/** "n erwartet, m mit Lücken (Kings auf 5 Spielern)" — the expected raid buffs and where they fell short. */
function raidBuffsLine(raidBuffs) {
    const rows = (raidBuffs.rows || []).filter((r) => r.expected);
    if (!rows.length) return "keine erwartet";
    const short = rows.filter((r) => r.none > 0 || r.partial > 0 || (r.late || 0) > 0);
    const worst = short.slice().sort((a, b) => b.missingPlayers - a.missingPlayers)[0];
    const detail = worst && worst.missingPlayers ? ` (${worst.label} auf ${worst.missingPlayers} Spieler${worst.missingPlayers === 1 ? "" : "n"})` : "";
    return `${rows.length} erwartet, ${short.length} mit Lücken${detail}`;
}

function timelineDeaths(timeline) {
    return (timeline.fights || []).reduce((n, f) => n + ((f.deaths && f.deaths.length) || 0), 0);
}

function reportSummaryLines(report, only) {
    const wanted = only ? normalizeSections(only) : [...ALL_SECTIONS];
    const players = report.players || [];
    const roster = report.roster || [];
    const gearIssues = players.reduce((n, p) => n + (p.issues || []).length, 0);
    const lines = [`👥 Raider: **${roster.length}**`];
    if (wanted.includes(SECTION_CLA)) {
        lines.push(
            `🛡️ Gear: **${players.length}** mit **${gearIssues}** Problem(en)`,
            report.consumables && report.consumables.players.length ? `🧪 Consumables: ${report.consumables.players.length}` : "",
            report.potions ? `⚗️ Potions: ${report.potions.players.length}` : "",
            report.shadowResi ? `🌑 Shadow-Resi (${report.shadowResi.boss}): ${report.shadowResi.players.length}` : "",
            report.drums ? `🥁 Drums: ${report.drums.players.length}` : "",
            report.sunder ? `🪓 Sunder: ${report.sunder.length} Spieler` : "",
            report.bossUptimes ? `📊 Boss-Uptimes: ${report.bossUptimes.rows.length} Kämpfe` : "",
            report.timeline ? `⏱️ Kampfverlauf: ${report.timeline.fights.length} Kämpfe, ${timelineDeaths(report.timeline)} Tode` : "",
            report.raidDebuffs ? `🎯 Raid-Debuffs: ${debuffsMissingLine(report.raidDebuffs)}` : "",
            report.cooldowns ? `⏳ Cooldowns: ${cooldownsLine(report.cooldowns)}` : "",
            report.totems ? `🪶 Totems: ${totemsLine(report.totems)}` : "",
            report.mechanics ? `💀 Tode: ${deathsLine(report.mechanics)}` : "",
            report.activity ? `🕒 Aktivität: ${activityLine(report.activity)}` : "",
            report.healers ? `💧 Heiler: ${healersLine(report.healers)}` : "",
            report.raidBuffs ? `✨ Raid-Buffs: ${raidBuffsLine(report.raidBuffs)}` : "",
            ...raidRecommendationLines(report.recommendations),
        );
    }
    if (wanted.includes(SECTION_RPB)) {
        lines.push(...rpbSummaryLines(report.rpb));
    }
    return lines.filter(Boolean);
}

module.exports = {
    buildReport,
    CLA_ANALYZERS,
    mergeRoster,
    reportSummaryLines,
    normalizeSections,
    stripSection,
    ReportError,
    IncompleteRaidError,
    UnsupportedVersionError,
    ApiClosedError,
    SECTION_CLA,
    SECTION_RPB,
    ALL_SECTIONS,
};
