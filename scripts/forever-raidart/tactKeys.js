// TACT keys for encrypted BLTE chunks, taken from what the client itself already has: TactKey.db2 (16-byte keys) and
// TactKeyLookup.db2 (8-byte key names), both in CASC, overlaid with the hotfix cache (DBCache.bin), which is where the
// server pushes keys for content that is still encrypted in the archives. Key and name rows share the record id.

const { latestEntries } = require("../forever-items/adb");
const { keyNameHex } = require("./blte");

// FileDataIDs and table hashes of the two key tables (matched in the 1.60.1.71346 client, docs/gear-finder.md).
const FDID = { TactKey: 1302850, TactKeyLookup: 1302851 };
const TABLE = { TactKey: 0xdf2f53cf, TactKeyLookup: 0xafc190d1 };

/** Applies the cache rows of one table to `map` (id -> bytes): status 1 sets the first `size` bytes, 2 deletes. */
function overlayBytes(adbEntries, hash, size, map) {
    for (const entry of latestEntries(adbEntries, hash)) {
        if (entry.status === 1 && entry.data.length >= size) map.set(entry.id, Buffer.from(entry.data.subarray(0, size)));
        else if (entry.status === 2) map.delete(entry.id);
    }
}

/**
 * Builds the key map `name hex (as in BLTE) -> 16-byte key`. `keyRows`/`lookupRows`: db2 rows (id -> [bytes]),
 * `adbEntries`: entries of readAdb (may be empty). Rows without a partner are skipped.
 */
function collectKeys({ keyRows = new Map(), lookupRows = new Map(), adbEntries = [] } = {}) {
    const keys = new Map();
    const names = new Map();
    for (const [id, values] of keyRows) if (values[0] && values[0].length === 16) keys.set(id, Buffer.from(values[0]));
    for (const [id, values] of lookupRows) if (values[0] && values[0].length === 8) names.set(id, Buffer.from(values[0]));
    overlayBytes(adbEntries, TABLE.TactKey, 16, keys);
    overlayBytes(adbEntries, TABLE.TactKeyLookup, 8, names);
    const out = new Map();
    for (const [id, key] of keys) {
        const name = names.get(id);
        if (name) out.set(keyNameHex(name), key);
    }
    return out;
}

module.exports = { collectKeys, FDID, TABLE };
