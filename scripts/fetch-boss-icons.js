#!/usr/bin/env node
// Downloads the boss icons Warcraft Logs shows for every TBC and WoW Forever raid
// encounter, so the report page and the raid plan can show them without hotlinking.
//
//   node scripts/fetch-boss-icons.js [--force]
//
// Needs WARCRAFTLOGS_API_KEY (from .env.dev or .env) to list the zones; the
// icons themselves are public. Writes:
//   src/web-client/public/bosses/<encounterId>.jpg   (served at /bosses/<id>.jpg)
//   src/config/generated/bossIcons.json                       (zone → encounters, id → name)
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const ENV_DEV = path.join(ROOT, ".env.dev");
require("dotenv").config({ path: fs.existsSync(ENV_DEV) ? ENV_DEV : path.join(ROOT, ".env"), quiet: true });

const ICON_DIR = path.join(ROOT, "src", "web-client", "public", "bosses");
const OUT_JSON = path.join(ROOT, "src", "config", "generated", "bossIcons.json");
const ICON_URL = (id) => `https://assets.rpglogs.com/img/warcraft/bosses/${id}-icon.jpg`;

// The raid zones per WCL site. Each site numbers its own zones; the encounter ids do not overlap
// (TBC 6xx/7xx/11xx, Forever 33xx/34xx and Onyxia 251084), so one id → icon table serves both.
// A zone of another site than TBC's carries `site`, so the TBC zones stay what they were.
const SITES = [
    // TBC: Karazhan, Gruul/Magtheridon, SSC/TK, Hyjal/BT, Zul'Aman, Sunwell
    { origin: "https://classic.warcraftlogs.com", site: "", zones: [1007, 1008, 1010, 1011, 1012, 1013] },
    // WoW Forever: Onyxia's Lair, Hyjal Summit, Barrow Deeps (not the "Complete Raid" speed-run zones)
    { origin: "https://forever.warcraftlogs.com", site: "forever", zones: [3001, 3002, 3003] },
];

// Encounters WCL has no icon of its own for (403), and whose icon to take instead, stored under the
// encounter's own id: Forever's Onyxia (251084) is the classic encounter 1084 under WCL's 250000 offset.
const ICON_FROM = { 251084: 1084 };

async function zonesOf({ origin, site, zones: wanted }, key) {
    const res = await fetch(`${origin}/v1/zones?api_key=${encodeURIComponent(key)}`);
    if (!res.ok) throw new Error(`${origin} zones: HTTP ${res.status}`);
    const zones = (await res.json())
        .filter((z) => wanted.includes(z.id))
        .map((z) => ({
            id: z.id, name: z.name, ...(site ? { site } : {}),
            encounters: (z.encounters || []).map((e) => ({ id: e.id, name: e.name })),
        }));
    const missing = wanted.filter((id) => !zones.some((z) => z.id === id));
    if (missing.length) throw new Error(`${origin}: Zonen fehlen: ${missing.join(", ")}`);
    return zones;
}

async function main() {
    const force = process.argv.includes("--force");
    const key = process.env.WARCRAFTLOGS_API_KEY;
    if (!key) throw new Error("WARCRAFTLOGS_API_KEY fehlt (.env.dev / .env)");

    const zones = [];
    for (const site of SITES) zones.push(...await zonesOf(site, key));

    fs.mkdirSync(ICON_DIR, { recursive: true });
    let fetched = 0;
    let skipped = 0;
    for (const zone of zones) {
        for (const enc of zone.encounters) {
            const file = path.join(ICON_DIR, `${enc.id}.jpg`);
            if (!force && fs.existsSync(file)) { skipped++; continue; }
            const icon = await fetch(ICON_URL(ICON_FROM[enc.id] || enc.id));
            const type = icon.headers.get("content-type") || "";
            if (!icon.ok || !type.startsWith("image/")) {
                console.warn(`kein Icon für ${enc.id} ${enc.name} (HTTP ${icon.status}, ${type})`);
                continue;
            }
            fs.writeFileSync(file, Buffer.from(await icon.arrayBuffer()));
            fetched++;
        }
    }
    fs.writeFileSync(OUT_JSON, `${JSON.stringify({ generatedAt: new Date().toISOString(), zones }, null, 2)}\n`);
    console.log(`${zones.length} Zonen, ${zones.reduce((n, z) => n + z.encounters.length, 0)} Encounter; ${fetched} Icons geladen, ${skipped} vorhanden → ${path.relative(ROOT, ICON_DIR)}`);
}

main().catch((e) => {
    console.error(e.message);
    process.exit(1);
});
