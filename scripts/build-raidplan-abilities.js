// Generates src/config/generated/raidplanAbilities.json (read by src/services/raidplan/raidplanCatalogDefaults.js as ABILITIES)
// from the researched boss abilities of the WoW Forever encounters. Run again whenever the source changes:
//     npm run data:abilities            (or: node scripts/build-raidplan-abilities.js [<source.json>])
//
// Source: scripts/data-sources/raidplan/encounter-abilities.json, one block per boss key ("forever-hyjal/<boss>") with
// { wclEncounter, abilities: [{ name, spells, shape, radius, length, angle, duration, action, icon, note, sources,
// confirmed, confirmedBy }] } plus "playerTools" (abilities of the players that belong on a plan, e.g. the Frost Trap).
// Only an entry with confirmed === true is shipped, and its sources are the two confirming links (confirmedBy) — an
// unconfirmed or contradictory entry stays in the source for later research (docs/raidplan/abilities.md).
//
// Game versions stay strictly apart (docs/game-versions.md): a boss ability is ["forever"] with id d:f-<slug>; a player
// tool names its versions in the source ("versions": ["forever", "tbc"]) and becomes one entry per version,
// d:f-<slug> for Forever and d:<slug> for TBC — never one entry for two versions.
//
// Units: radius and length in yards, angle in degrees, duration in seconds; null = no source has it (the board then
// draws a marked default, docs/raidplan/abilities.md). The German research note is not shipped.
const fs = require("fs");
const path = require("path");
const { writeGeneratedJson } = require("./lib/generatedJson");

const SOURCE = path.join(__dirname, "data-sources", "raidplan", "encounter-abilities.json");
const OUT = "raidplanAbilities.json";

const SHAPES = ["circle-boss", "circle-target", "aura-player", "puddle", "cone", "line", "other"];
const ACTIONS = ["tank", "dispel", "run-out", "dodge", "spread", "stack", "interrupt", "other"];
const VERSIONS = ["tbc", "forever"];

/** "Heaven's Wrath" -> "heavens-wrath". */
function slugOf(name) {
    return String(name).toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

const num = (v) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);

function check(cond, msg) {
    if (!cond) throw new Error(`raidplan abilities: ${msg}`);
}

/** One shipped entry from a confirmed source entry. */
function entryOf(a, extra) {
    check(typeof a.name === "string" && a.name.trim(), "an ability without a name");
    check(SHAPES.includes(a.shape), `${a.name}: unknown shape "${a.shape}"`);
    check(ACTIONS.includes(a.action), `${a.name}: unknown action "${a.action}"`);
    const sources = (a.confirmedBy || []).filter((u) => typeof u === "string" && /^https:\/\//.test(u));
    // two confirming https sources, like every piece of game data (projektprofil "Spieldaten")
    check(sources.length >= 2, `${a.name}: confirmed with fewer than two confirming sources`);
    return {
        name: a.name.trim(),
        spells: (a.spells || []).filter((s) => Number.isInteger(s) && s > 0),
        shape: a.shape,
        radius: num(a.radius),
        length: num(a.length),
        angle: num(a.angle),
        duration: num(a.duration),
        action: a.action,
        icon: typeof a.icon === "string" ? a.icon.toLowerCase() : "",
        ...(a.areaIcon ? { areaIcon: String(a.areaIcon).toLowerCase() } : {}),
        sources,
        ...extra,
    };
}

/**
 * The shipped list from the source object: the confirmed boss abilities (per boss in source order), then the player
 * tools once per version. Ids are unique; a name that two bosses share gets the boss's slug appended.
 */
function buildAbilities(source) {
    const out = [];
    const seen = new Set();
    const idOf = (prefix, name, bossSlug) => {
        let id = `${prefix}${slugOf(name)}`;
        if (seen.has(id) && bossSlug) id = `${id}-${bossSlug}`;
        check(!seen.has(id), `duplicate id ${id}`);
        seen.add(id);
        return id;
    };
    for (const bossKey of Object.keys(source)) {
        if (bossKey === "playerTools") continue;
        check(/^forever-[a-z0-9-]+\/[a-z0-9-]+$/.test(bossKey), `boss key "${bossKey}" is not forever-<instance>/<boss>`);
        const bossSlug = bossKey.split("/")[1];
        for (const a of (source[bossKey] && source[bossKey].abilities) || []) {
            if (a.confirmed !== true) continue;
            const e = entryOf(a, { bossKey, versions: ["forever"] });
            out.push({ id: idOf("d:f-", a.name, bossSlug), ...e });
        }
    }
    for (const t of source.playerTools || []) {
        if (t.confirmed !== true) continue;
        const versions = Array.isArray(t.versions) && t.versions.length ? t.versions : ["forever"];
        for (const v of versions) {
            check(VERSIONS.includes(v), `${t.name}: unknown version "${v}"`);
            const e = entryOf(t, { bossKey: "", tool: true, versions: [v] });
            out.push({ id: idOf(v === "forever" ? "d:f-" : "d:", t.name, ""), ...e });
        }
    }
    return out;
}

function main(argv) {
    const file = argv[0] ? path.resolve(argv[0]) : SOURCE;
    const source = JSON.parse(fs.readFileSync(file, "utf8"));
    const abilities = buildAbilities(source);
    writeGeneratedJson(OUT, { abilities });
    const byBoss = {};
    for (const a of abilities) byBoss[a.bossKey || "(tools)"] = (byBoss[a.bossKey || "(tools)"] || 0) + 1;
    for (const [k, n] of Object.entries(byBoss)) console.log(`${k}: ${n}`);
    console.log(`${abilities.length} abilities -> src/config/generated/${OUT}`);
}

if (require.main === module) main(process.argv.slice(2));

module.exports = { buildAbilities, slugOf, SHAPES, ACTIONS };
