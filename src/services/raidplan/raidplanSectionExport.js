// Export and import of one raid plan section (one boss board) as a JSON file (docs/raidplan/export.md):
// the board with its objects, zones, lines, texts, mobs and view settings, the animations and the tactic,
// plus the section's own map when it has one. A file is a template, never a lineup: players do not travel.
//
//   { format: "eventhelper-raidplan-section", v: 1, gameVersion, instanceId, bossKey, bossName, exportedAt,
//     board, map: null | { kind: "embedded", mime, dataUrl } | { kind: "reference", source, key } }
//
// Players (buildExport): a role slot keeps its place and loses its player; a hand-placed player token becomes
// a role slot of his role on this boss (the next free number of that role); a token without a role is dropped.
// `user:` references of assignments and steps point at the slot the player became, or are dropped; a player
// target becomes that slot as target. Whatever the animations did with a removed object is dropped with it.
//
// Import (readImport) never trusts the file: it is parsed, its catalog references are checked against the
// target's game version (TBC and Forever stay apart: the other version's entries are unknown there and dropped,
// listed), the boss reference `b:<key>` follows the section, and the board goes through the same cleaner as a
// save, with no players allowed. Pure apart from the catalog lookups passed in; tested in
// test/services/raidplan/raidplanSectionExport.test.js.
const boardOf = require("./raidplanBoard");
const assignOf = require("./raidplanAssign");
const stepsOf = require("./raidplanSteps");
const scenesOf = require("./raidplanScenes");
const { str } = require("../../utils/text");

const FORMAT = "eventhelper-raidplan-section";
const VERSION = 1;
const LIMITS = {
    // the whole file (an embedded map is base64: 3 MB of picture are about 4 MB of text, the rest is the board)
    fileBytes: 8 * 1024 * 1024,
    // an own map is embedded up to the map store's limit (raidplanStore LIMITS.mapBytes, 3 MB): a bigger one could not
    // be imported anyway and is left out (the UI says so)
    embedMapBytes: 3 * 1024 * 1024,
    // dropped references listed in the import answer; the rest is only counted
    droppedRefs: 50,
};
const ROLE_KINDS = ["tank", "healer", "melee", "ranged", "dps"];
const MAP_MIMES = ["image/png", "image/jpeg", "image/webp"];
const CATALOG_REF = /^[dcb]:[\w\-/']{1,70}$/;
const AUTO_MOB_KEY = /^m:([dcb]:[\w\-/']{1,70})#(\d{1,2})$/;

const objectOf = (x) => (x && typeof x === "object" && !Array.isArray(x) ? x : {});
const listOf = (x) => (Array.isArray(x) ? x : []);
const clone = (x) => JSON.parse(JSON.stringify(x === undefined ? null : x));

/**
 * The slot reference every player of the board turns into, and the board with its tokens turned into role slots.
 * `roster` = the lineup ({ userId, role }); a flex role on this boss (board.roles) wins over the setup's role.
 */
function playersToSlots(board, roster) {
    const roleOf = new Map(listOf(roster).map((p) => [str(p && p.userId), str(p && p.role)]));
    const flex = objectOf(board.roles);
    const role = (uid) => (ROLE_KINDS.includes(flex[uid]) ? flex[uid] : roleOf.get(uid) || "");
    const slots = listOf(board.slots).map((s) => ({ ...objectOf(s) }));
    const refOf = new Map();
    const slotIdOf = new Map();
    for (const s of slots) {
        const uid = str(s.userId);
        if (uid && ROLE_KINDS.includes(s.kind) && !refOf.has(uid)) {
            refOf.set(uid, { kind: s.kind, n: Math.max(1, Math.floor(Number(s.n)) || 1) });
            slotIdOf.set(uid, str(s.id));
        }
        s.userId = "";
    }
    const nextN = (kind) => slots.filter((s) => s.kind === kind).reduce((m, s) => Math.max(m, Math.floor(Number(s.n)) || 0), 0) + 1;
    let converted = 0;
    let dropped = 0;
    const tokenRef = new Map();
    for (const t of listOf(board.tokens)) {
        const o = objectOf(t);
        const uid = str(o.userId);
        const kind = role(uid);
        if (!uid || tokenRef.has(uid)) continue;
        // already standing in a slot of this board: the token goes, the slot stays
        if (slotIdOf.has(uid)) { tokenRef.set(uid, `slot:${slotIdOf.get(uid)}`); continue; }
        if (!ROLE_KINDS.includes(kind) || slots.length >= boardOf.LIMITS.slotsPerBoss) { tokenRef.set(uid, ""); dropped += 1; continue; }
        const slot = { ...o, id: boardOf.newId(5), kind, n: nextN(kind), label: "", userId: "", placed: true };
        delete slot.offsets;
        slots.push(slot);
        refOf.set(uid, { kind, n: slot.n });
        slotIdOf.set(uid, slot.id);
        tokenRef.set(uid, `slot:${slot.id}`);
        converted += 1;
    }
    return { slots, refOf, tokenRef, converted, dropped };
}

/** The board without players: what a file carries (see the head of this file). */
function stripPlayers(raw, roster) {
    const board = clone(objectOf(raw));
    const { slots, refOf, tokenRef, converted, dropped } = playersToSlots(board, roster);
    const userRef = (r) => {
        if (!str(r).startsWith("user:")) return r;
        const slot = refOf.get(str(r).slice(5));
        return slot ? `slot:${slot.kind}:${slot.n}` : "";
    };
    const unique = (list) => [...new Set(list.filter(Boolean))];
    board.slots = slots;
    board.tokens = [];
    board.targets = listOf(board.targets).map((t) => ({ ...objectOf(t), userIds: [] }));
    board.roles = {};
    board.assignments = listOf(board.assignments).map((a) => {
        const o = objectOf(a);
        const targets = [];
        for (const t of listOf(o.targets)) {
            if (str(t && t.kind) !== "player") { targets.push(t); continue; }
            const slot = refOf.get(str(t.ref));
            if (slot) targets.push({ kind: "slot", ref: `${slot.kind}:${slot.n}` });
        }
        return { ...o, assignees: unique(listOf(o.assignees).map(userRef)), targets, picks: {} };
    });
    board.steps = listOf(board.steps).map((s) => ({ ...objectOf(s), participants: unique(listOf(objectOf(s).participants).map(userRef)) }));
    // a token's moves follow it to its slot; a single raider of a group is nobody in a file
    board.scenes = scenesOf.renameRefs(board.scenes, (ref) => {
        const r = str(ref);
        if (r.startsWith("token:")) return tokenRef.get(r.slice(6)) || "";
        if (r.startsWith("member:")) return "";
        return r;
    });
    return { board, players: { converted, dropped } };
}

/**
 * The file of one section. `board` = the saved board (or null), `roster` = the lineup of an event (empty for a template),
 * `meta` = { gameVersion, instanceId, bossKey, bossName }, `map` = null | { source, key, buffer, mime } (the section's map:
 * "event" / "template" maps are embedded when small enough, the shipped ones are named). Returns
 * `{ file, mapSkipped, players: { converted, dropped } }` or `{ code, error }` when the board cannot be cleaned.
 */
function buildExport({ board, roster = [], meta = {}, map = null, now = Date.now() } = {}) {
    const { board: bare, players } = stripPlayers(board, roster);
    // the tactic profile goes along as a reference (the saved board was checked when it was saved)
    const cleaned = boardOf.cleanBoard(bare, { allowedUserIds: [], allowTokens: false, profileIds: [str(bare.profileId)].filter(Boolean) });
    if (cleaned.code) return cleaned;
    let fileMap = null;
    let mapSkipped = false;
    if (map && (map.source === "event" || map.source === "template")) {
        if (Buffer.isBuffer(map.buffer) && map.buffer.length <= LIMITS.embedMapBytes && MAP_MIMES.includes(map.mime)) {
            fileMap = { kind: "embedded", mime: map.mime, dataUrl: `data:${map.mime};base64,${map.buffer.toString("base64")}` };
        } else mapSkipped = true;
    } else if (map && map.key) {
        fileMap = { kind: "reference", source: str(map.source), key: str(map.key) };
    }
    const file = {
        format: FORMAT, v: VERSION,
        gameVersion: str(meta.gameVersion), instanceId: str(meta.instanceId), bossKey: str(meta.bossKey), bossName: str(meta.bossName),
        exportedAt: new Date(now).toISOString(),
        board: cleaned.board,
        map: fileMap,
    };
    return { file, mapSkipped, players };
}

/** The decoded embedded map of a file, or a reason why it is not taken. */
function embeddedMap(raw, sniff, maxBytes) {
    const m = str(raw && raw.dataUrl).match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\s]+)$/);
    if (!m) return { warning: "map_invalid" };
    const bytes = Buffer.from(m[2], "base64");
    if (bytes.length > maxBytes) return { warning: "map_too_large" };
    const type = sniff ? sniff(bytes) : null;
    if (!type) return { warning: "map_invalid" };
    return { map: { kind: "embedded", mime: type.mime, bytes: bytes.length } };
}

/**
 * The first list of a file's board that is longer than the store would ever keep, as an error text, or "".
 * Checked before anything else touches the lists, so a crafted file cannot make the import work through
 * thousands of entries (an exported board is always within these limits).
 */
function overLimit(board) {
    const B = boardOf.LIMITS;
    const S = scenesOf.LIMITS;
    const lists = [
        ["slots", B.slotsPerBoss, "Slots"], ["marks", B.marksPerBoss, "Marker"], ["zones", B.zonesPerBoss, "Zonen"],
        ["lines", B.linesPerBoss, "Linien"], ["texts", B.textsPerBoss, "Texte"], ["icons", B.iconsPerBoss, "Icons"],
        ["mobs", B.mobsPerBoss, "Mobs"], ["targets", B.targetsPerBoss, "Aufgabenzeilen"],
        ["assignments", assignOf.LIMITS.perBoard, "Einteilungen"], ["steps", stepsOf.LIMITS.steps, "Schritte"],
        ["scenes", S.scenes, "Animationen"],
    ];
    const too = (max, what) => `Höchstens ${max} ${what} je Boss.`;
    for (const [key, max, what] of lists) if (listOf(board[key]).length > max) return too(max, what);
    for (const key of ["autoPos", "autoStyle"]) if (Object.keys(objectOf(board[key])).length > B.autoPos) return too(B.autoPos, "verschobene Objekte");
    for (const scene of listOf(board.scenes)) {
        const s = objectOf(scene);
        if (listOf(s.frames).length > S.frames) return too(S.frames, "Bilder je Animation");
        if (listOf(s.loops).length > S.loops) return too(S.loops, "Schleifen je Animation");
        for (const frame of listOf(s.frames)) if (listOf(objectOf(frame).changes).length > S.changes) return too(S.changes, "Änderungen je Bild");
    }
    return "";
}

/**
 * Reads a file into the board of the section it is imported into. `target` = { gameVersion, bossKey, bossKeys } (the keys of
 * the sections of the target plan or template), `catalog` = { mobs, spells } of the target's game version (catalogView),
 * `sniff` / `mapBytes` = the map store's image check and limit, `profileIds` = the tactic profiles the target may use
 * (the file's `profileId` stays when it is one of them, else it is dropped and listed). Returns
 * `{ board, warnings, droppedRefs, droppedMore, map, source }` or `{ code: "invalid", error }`; `droppedRefs` lists at
 * most LIMITS.droppedRefs references, `droppedMore` counts the others.
 */
function readImport(input, { target = {}, catalog = {}, sniff = null, mapBytes = 3 * 1024 * 1024, profileIds = [] } = {}) {
    let parsed;
    try {
        parsed = JSON.parse(Buffer.isBuffer(input) ? input.toString("utf8") : str(input));
    } catch {
        return { code: "invalid", error: "Die Datei ist kein gültiges JSON." };
    }
    const file = objectOf(parsed);
    if (file.format !== FORMAT) return { code: "invalid", error: "Die Datei ist kein exportierter Raidplan-Abschnitt." };
    if (file.v !== VERSION) return { code: "invalid", error: "Diese Version des Exports wird nicht unterstützt." };
    if (!file.board || typeof file.board !== "object" || Array.isArray(file.board)) return { code: "invalid", error: "Die Datei enthält keinen Abschnitt." };
    const tooMany = overLimit(file.board);
    if (tooMany) return { code: "invalid", error: tooMany };

    // every text of the file that goes back in the answer is cut short (the file is the sender's, but a huge echo is no use)
    const source = { gameVersion: str(file.gameVersion).slice(0, 40), instanceId: str(file.instanceId).slice(0, 80), bossKey: str(file.bossKey).slice(0, 120), bossName: str(file.bossName).slice(0, 80), exportedAt: str(file.exportedAt).slice(0, 40) };
    const warnings = [];
    if (source.gameVersion !== str(target.gameVersion)) warnings.push({ code: "version", from: source.gameVersion, to: str(target.gameVersion) });
    if (source.bossKey !== str(target.bossKey)) warnings.push({ code: "boss", from: source.bossKey, to: str(target.bossKey) });

    const mobIds = new Set(listOf(catalog.mobs).map((m) => str(m && m.id)));
    const spellIds = new Set(listOf(catalog.spells).map((s) => str(s && s.id)));
    const bossKeys = new Set(listOf(target.bossKeys).map(str));
    const droppedRefs = [];
    const droppedSeen = new Set();
    let droppedMore = 0;
    const drop = (ref, name) => {
        if (droppedSeen.has(ref)) return;
        droppedSeen.add(ref);
        if (droppedRefs.length < LIMITS.droppedRefs) droppedRefs.push({ ref: str(ref).slice(0, 120), name: str(name).slice(0, 80) });
        else droppedMore += 1;
    };
    // a mob reference in the target, "" = unknown there (dropped and listed)
    const mobRef = (ref, name) => {
        const r = str(ref);
        if (!CATALOG_REF.test(r)) return "";
        if (r.startsWith("b:")) {
            const key = r.slice(2);
            if (key === source.bossKey) return `b:${str(target.bossKey)}`;
            if (bossKeys.has(key)) return r;
        } else if (mobIds.has(r)) return r;
        drop(r, name);
        return "";
    };

    const board = clone(file.board);
    // players never come in from a file, whatever it holds
    board.tokens = [];
    const mobName = new Map(listOf(board.mobs).map((m) => [str(m && m.id), str(m && m.name)]));
    board.mobs = listOf(board.mobs).map((m) => ({ ...objectOf(m), id: mobRef(objectOf(m).id, objectOf(m).name) })).filter((m) => m.id);
    board.icons = listOf(board.icons).map((ic) => {
        const o = objectOf(ic);
        return str(o.mobId) ? { ...o, mobId: mobRef(o.mobId, mobName.get(str(o.mobId)) || o.label) } : o;
    });
    const mobTargets = (targets) => listOf(targets).map((t) => {
        const o = objectOf(t);
        return o.kind === "mob" ? { ...o, ref: mobRef(o.ref, o.name) } : o;
    }).filter((t) => t.kind !== "mob" || t.ref);
    board.assignments = listOf(board.assignments).map((a) => {
        const o = objectOf(a);
        const sp = objectOf(o.spell);
        let spell = o.spell || null;
        if (spell && !spellIds.has(str(sp.id))) { drop(str(sp.id), sp.name); spell = null; }
        return { ...o, targets: mobTargets(o.targets), spell };
    });
    board.steps = listOf(board.steps).map((s) => ({ ...objectOf(s), targets: mobTargets(objectOf(s).targets) }));
    const autoKey = (key) => {
        const m = str(key).match(AUTO_MOB_KEY);
        if (!m) return key;
        const ref = mobRef(m[1], mobName.get(m[1]));
        return ref ? `m:${ref}#${m[2]}` : "";
    };
    const rekey = (map) => {
        const out = {};
        for (const [key, value] of Object.entries(objectOf(map))) { const k = autoKey(key); if (k) out[k] = value; }
        return out;
    };
    board.autoPos = rekey(board.autoPos);
    board.autoStyle = rekey(board.autoStyle);
    board.scenes = scenesOf.renameRefs(board.scenes, (ref) => {
        const r = str(ref);
        if (!r.startsWith("auto:")) return r;
        const k = autoKey(r.slice(5));
        return k ? `auto:${k}` : "";
    });

    // the tactic profile: kept when the target knows it (a shipped `def:<bossKey>` or an own profile of its server)
    const profileId = str(board.profileId);
    const profiles = listOf(profileIds).map(str);
    if (profileId && !profiles.includes(profileId)) drop(`profile:${profileId}`, "");

    const cleaned = boardOf.cleanBoard(board, { allowedUserIds: [], allowTokens: false, profileIds: profiles });
    if (cleaned.code) return cleaned;

    let map = null;
    const rawMap = objectOf(file.map);
    if (rawMap.kind === "embedded") {
        const got = embeddedMap(rawMap, sniff, mapBytes);
        if (got.warning) warnings.push({ code: got.warning });
        map = got.map || null;
    } else if (rawMap.kind === "reference") {
        map = { kind: "reference", source: str(rawMap.source).slice(0, 20), key: str(rawMap.key).slice(0, 120) };
    }
    return { board: cleaned.board, warnings, droppedRefs, droppedMore, map, source };
}

module.exports = { FORMAT, VERSION, LIMITS, buildExport, readImport, stripPlayers };
