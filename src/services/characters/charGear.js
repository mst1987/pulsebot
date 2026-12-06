// A character's live Blizzard data for the character page (GET /api/history/char):
// the profile summary and the equipped gear. The two requests go out side by
// side (they used to run one after the other), and an answer with gear is kept
// for GEAR_CACHE_TTL_MS per character and realm, so opening the same character
// again — the roster, the loot council and the history all link there — does
// not ask Blizzard again. A failed answer is never kept: a fixed realm or
// namespace in the settings shows at once.

const GEAR_CACHE_TTL_MS = 10 * 60 * 1000;
// Looked up by key, never walked, so a plain cap (oldest out) is enough.
const GEAR_CACHE_MAX = 300;
const cache = new Map(); // key -> { at, value }

/** The cache key: the same name on another realm, region or namespace is another character. */
function cacheKey(name, bz, realmSlug = "") {
    return [bz.region, realmSlug || bz.realmSlug, bz.namespace, String(name || "").trim().toLowerCase()].join("|");
}

/**
 * Summary and gear of one character.
 * @param {{ client: object, region?: string, realmSlug?: string, namespace?: string }} bz what
 *   versionSettings.blizzardFor() returns, with a client
 * @param {string} name
 * @param {number} [now]
 * @param {{ realmSlug?: string }} [opts] another realm than the version's own
 * @returns {Promise<{ charSummary: object|null, gear: object[]|null, error: object|null, fetchedAt: number }>} `error`
 *   is the client's lastError of the gear request (null when the gear came back); `fetchedAt` when Blizzard was
 *   asked (a cached answer keeps its own)
 */
async function loadCharGear(bz, name, now = Date.now(), { realmSlug = "" } = {}) {
    const key = cacheKey(name, bz, realmSlug);
    const opts = realmSlug ? [{ realmSlug }] : [];
    const hit = cache.get(key);
    if (hit && now - hit.at < GEAR_CACHE_TTL_MS) return hit.value;
    const client = bz.client;
    // Both requests write the client's lastError: read it the moment the gear request ends.
    const [charSummary, equipment] = await Promise.all([
        client.getCharacterSummary(name, ...opts),
        client.getEquipment(name, ...opts).then((gear) => ({ gear, error: gear === null ? (client.lastError || {}) : null })),
    ]);
    const value = { charSummary, gear: equipment.gear, error: equipment.error, fetchedAt: now };
    if (value.gear !== null) {
        cache.delete(key);
        cache.set(key, { at: now, value });
        if (cache.size > GEAR_CACHE_MAX) cache.delete(cache.keys().next().value);
    }
    return value;
}

// The character sheet's numbers, kept like the gear; a version without them (null) is not asked again for a while either.
const statsCache = new Map(); // key -> { at, value }

/**
 * Summary, gear and the sheet's numbers of one character (the setup panel). The
 * numbers are asked for only once the character is found, so a wrong name costs no
 * third request; without them `statistics` is null.
 */
async function loadCharSheet(bz, name, now = Date.now(), { realmSlug = "" } = {}) {
    const loaded = await loadCharGear(bz, name, now, { realmSlug });
    if (!loaded.charSummary && loaded.gear === null) return { ...loaded, statistics: null };
    const key = cacheKey(name, bz, realmSlug);
    const hit = statsCache.get(key);
    if (hit && now - hit.at < GEAR_CACHE_TTL_MS) return { ...loaded, statistics: hit.value };
    const statistics = await bz.client.getStatistics(name, ...(realmSlug ? [{ realmSlug }] : []));
    statsCache.delete(key);
    statsCache.set(key, { at: now, value: statistics });
    if (statsCache.size > GEAR_CACHE_MAX) statsCache.delete(statsCache.keys().next().value);
    return { ...loaded, statistics };
}

/** Test-only: forget every kept answer. */
function _resetForTests() {
    cache.clear();
    statsCache.clear();
}

module.exports = { loadCharGear, loadCharSheet, GEAR_CACHE_TTL_MS, GEAR_CACHE_MAX, _resetForTests };
