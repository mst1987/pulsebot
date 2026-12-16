// Renders boss and add models of WoW Forever from the locally installed client into sprites for the raid plan
// stage: 8 view directions as PNG plus meta.json under <out>/<key>/ (default data/cache/forever-models/out/, git-ignored:
// the pictures are made from Blizzard's files and never go into the repo). The client is only read. upload.js brings a
// finished folder to an instance through the admin API; this script never writes the live folder data/raidplan-models/.
//
// Chain: NPC -> display id (scripts/forever-models/creatures.js, or --display) -> wago.tools CreatureDisplayInfo.csv
// (ModelID, scale, skin textures) -> CreatureModelData.csv (M2 FileDataID, ModelScale) -> .m2 + .skin + BLP textures
// from the client's CASC -> software rasterizer (raster.js). Usage and the camera contract: docs/raidplan/models.md.

const fs = require("fs");
const path = require("path");
const { openCasc } = require("../forever-raidart/casc");
const { parseDb2 } = require("../forever-raidart/db2");
const { keyNameHex } = require("../forever-raidart/blte");
const { collectKeys, FDID } = require("../forever-raidart/tactKeys");
const { decodeBlp } = require("../forever-raidart/blp");
const { readAdb } = require("../forever-items/adb");
const { toObjs } = require("../forever-items/csv");
const sources = require("../forever-items/sources");
const png = require("../lib/png");
const { parseM2, parseSkin, readChunks, pickGeosets, BLEND } = require("./m2");
const pose = require("./pose");
const { renderAll, DIRECTIONS, ELEVATION } = require("./raster");
const { ENCOUNTERS, NPCS } = require("./creatures");
const humanoid = require("./humanoid");
const { parseMeta } = require("../../src/stores/raidplan/raidplanModelStore");

const ROOT = path.resolve(__dirname, "../..");
const CACHE_DIR = path.join(ROOT, "data", "cache", "forever-models");
const OUT_DIR = path.join(CACHE_DIR, "out");
const HEIGHT = 256;
/** Sprite height in px: below 32 nothing is left to see, above 4096 the store refuses the size. */
const HEIGHT_RANGE = [32, 4096];

// M2Texture types that take their file from CreatureDisplayInfo (wowdev "M2#Textures": 11-13 = monster skin 1-3).
const SKIN_TYPES = { 11: 0, 12: 1, 13: 2 };

const DEFAULTS = {
    npc: "",
    display: "",
    encounter: "",
    out: OUT_DIR,
    client: "D:/Spiele/World of Warcraft",
    product: "wowf",
    flavor: "_forever_",
    build: "", // wago build of the CSVs; empty = the client's build, looked up in the wago build list
    height: String(HEIGHT),
    pose: "stand", // stand = first frame of the Stand animation, bind = the bind pose the model is stored in
};
const USAGE = "Aufruf: node scripts/forever-models/build.js (--encounter <WCL-Encounter> | --npc <NPC-ID> | --display <Display-ID>) [--display <Display-ID>] [--out <ordner>] [--client <WoW-Ordner>] [--product wowf] [--flavor _forever_] [--build <version>] [--height <32-4096, Standard 256>] [--pose stand|bind]";

function parseArgs(argv) {
    const opts = { ...DEFAULTS };
    for (let i = 0; i < argv.length; i++) {
        const key = argv[i].replace(/^--/, "");
        if (!Object.hasOwn(DEFAULTS, key) || argv[i] === key || i + 1 >= argv.length) throw new Error(`Unbekannte oder unvollständige Option: ${argv[i]}\n${USAGE}`);
        opts[key] = argv[++i];
    }
    for (const k of ["npc", "display", "encounter", "height"]) {
        if (opts[k] !== "" && !/^\d{1,9}$/.test(opts[k])) throw new Error(`--${k} erwartet eine Zahl, nicht "${opts[k]}".`);
    }
    if (!["stand", "bind"].includes(opts.pose)) throw new Error(`--pose erwartet stand oder bind, nicht "${opts.pose}".`);
    const height = Number(opts.height);
    if (height < HEIGHT_RANGE[0] || height > HEIGHT_RANGE[1]) throw new Error(`--height erwartet ${HEIGHT_RANGE[0]} bis ${HEIGHT_RANGE[1]} px, nicht ${opts.height}.`);
    if (opts.encounter && opts.npc) throw new Error(`--encounter und --npc schließen sich aus.\n${USAGE}`);
    if (!opts.encounter && !opts.npc && !opts.display) throw new Error(`Eines von --encounter, --npc oder --display fehlt.\n${USAGE}`);
    return opts;
}

/**
 * What to render and under which key: `{ key, npc, encounter, display, displaySource, standIn, name }`.
 * Key: `boss-<encounterId>` for a boss, `mob-<npcId>` for an NPC, `display-<id>` for a bare display. A --display
 * given next to --npc/--encounter keeps the key and marks the sprite as a stand-in.
 */
function resolveTarget(opts, encounters = ENCOUNTERS, npcs = NPCS) {
    const display = opts.display ? Number(opts.display) : null;
    let npc = opts.npc ? Number(opts.npc) : null;
    const encounter = opts.encounter ? Number(opts.encounter) : null;
    if (encounter) {
        if (!encounters[encounter]) throw new Error(`Encounter ${encounter} ist nicht in scripts/forever-models/creatures.js eingetragen.`);
        npc = encounters[encounter].npc;
    }
    const known = npc ? npcs[npc] : null;
    const key = encounter ? `boss-${encounter}` : npc ? `mob-${npc}` : `display-${display}`;
    if (display) {
        return { key, npc, encounter, display, displaySource: "--display", standIn: Boolean(npc) && (!known || known.display !== display), name: known ? known.name : null };
    }
    if (!known || !known.display) {
        throw new Error(`Für NPC ${npc} ist keine Display-ID belegt (${known ? known.source : "nicht eingetragen"}). Mit --display <id> einen Platzhalter wählen.`);
    }
    return { key, npc, encounter, display: known.display, displaySource: known.source, standIn: false, name: known.name };
}

/** `id -> row` of a wago CSV text. */
function rowsById(text) {
    const out = new Map();
    for (const row of toObjs(text)) out.set(Number(row.ID), row);
    return out;
}

/** Display + model data of `displayId`: `{ modelId, fdid, displayScale, modelScale, skins: [fdid x 3], extraId }` (extraId > 0 = humanoid NPC). */
function modelOf(displayId, displays, models) {
    const d = displays.get(displayId);
    if (!d) throw new Error(`CreatureDisplayInfo ${displayId} gibt es in diesem Build nicht.`);
    const modelId = Number(d.ModelID);
    const m = models.get(modelId);
    if (!m) throw new Error(`CreatureModelData ${modelId} (aus Display ${displayId}) gibt es in diesem Build nicht.`);
    return {
        modelId,
        fdid: Number(m.FileDataID),
        displayScale: Number(d.CreatureModelScale) || 1,
        modelScale: Number(m.ModelScale) || 1,
        skins: [0, 1, 2].map((i) => Number(d[`TextureVariationFileDataID_${i}`]) || 0),
        extraId: Number(d.ExtendedDisplayInfoID) || 0,
    };
}

/**
 * FileDataID of texture `index` of the model: its own file, the display's skin for types 11-13, or for a humanoid NPC
 * the texture of its type from `overrides` (`{ [type]: fdid }`, humanoid.js: baked body, hair, cape).
 */
function textureFdid(m2, index, skins, overrides = {}) {
    const tex = m2.textures[index];
    if (!tex) return 0;
    if (tex.type === 0) return tex.fdid;
    if (Object.hasOwn(overrides, tex.type)) return overrides[tex.type];
    return Object.hasOwn(SKIN_TYPES, tex.type) ? skins[SKIN_TYPES[tex.type]] || 0 : 0;
}

/**
 * The mesh for the rasterizer from the parsed model and skin. `loadTexture(fdid)` returns a decoded image or null.
 * Additive and modulating materials (glows, shadows) are left out: a still picture with alpha test cannot show them.
 * `geosets` (Set of section ids) draws exactly those instead of the first variant per group; `textures` overrides
 * textures by type (see textureFdid). Returns `{ mesh, textures: [fdid], skipped: number }`.
 */
function buildMesh(m2, skin, skins, loadTexture, { geosets = null, textures: overrides = {} } = {}) {
    const keep = pickGeosets(skin.sections, geosets);
    const draws = [];
    const used = new Set();
    let skipped = 0;
    for (const batch of skin.batches) {
        if (!keep.has(batch.section)) continue;
        const material = m2.materials[batch.material] || { blend: BLEND.OPAQUE };
        if (material.blend > BLEND.ALPHA) {
            skipped++;
            continue;
        }
        const section = skin.sections[batch.section];
        const fdid = textureFdid(m2, m2.textureCombos[batch.textureCombo], skins, overrides);
        if (fdid) used.add(fdid);
        draws.push({
            triangles: skin.triangles.subarray(section.indexStart, section.indexStart + section.indexCount),
            texture: fdid ? loadTexture(fdid) : null,
            alphaTest: material.blend !== BLEND.OPAQUE,
        });
    }
    const v = m2.vertices;
    return { mesh: { position: v.position, normal: v.normal, uv: v.uv, draws }, textures: [...used], skipped };
}

/** Height of the drawn vertices above the feet (model units): max Z of every vertex a draw uses, floor at 0. */
function meshHeight(mesh) {
    let top = 0;
    for (const d of mesh.draws) for (let i = 0; i < d.triangles.length; i++) top = Math.max(top, mesh.position[d.triangles[i] * 3 + 2]);
    return top;
}

const round = (n, digits = 3) => Math.round(n * 10 ** digits) / 10 ** digits;

/** meta.json of a rendered sprite set. */
function metaFor({ target, model, rendered, mesh, textures, skipped, build, pose: posed = "bind" }) {
    const scale = model.displayScale * model.modelScale;
    const { frame } = rendered;
    return {
        key: target.key,
        name: target.name,
        npc: target.npc,
        encounter: target.encounter,
        display: target.display,
        displaySource: target.displaySource,
        standIn: target.standIn,
        model: { id: model.modelId, fdid: model.fdid },
        textures,
        skippedBatches: skipped,
        pose: posed, // "bind" or "stand <AnimationData id>.<sub id>"
        scale: round(scale, 4),
        height: round(meshHeight(mesh) * scale, 2), // yards: model units (= yards) x display scale x model scale
        dirs: DIRECTIONS,
        elevation: ELEVATION,
        projection: "orthographic",
        size: { width: frame.width, height: frame.height },
        foot: { x: round(frame.footX, 1), y: round(frame.footY, 1) },
        pxPerYard: round(frame.scale / scale, 3),
        build,
    };
}

/**
 * Writes `<out>/<key>/<dir>.png` and `meta.json`; returns the folder. The meta is checked first with the store's own
 * check, so a set the upload would refuse (foot point outside the picture, size, height) is never written.
 */
function writeSprites(out, meta, images) {
    if (!parseMeta(JSON.stringify(meta))) {
        const size = meta.size || {};
        const foot = meta.foot || {};
        throw new Error(`meta.json von ${meta.key} würde beim Upload abgelehnt (Höhe ${meta.height} yd, Bild ${size.width}x${size.height} px, Fußpunkt ${foot.x}/${foot.y}) - nichts geschrieben.`);
    }
    const dir = path.join(out, meta.key);
    fs.mkdirSync(dir, { recursive: true });
    images.forEach((img, i) => fs.writeFileSync(path.join(dir, `${i}.png`), png.encode(img)));
    fs.writeFileSync(path.join(dir, "meta.json"), `${JSON.stringify(meta, null, 2)}\n`);
    return dir;
}

function readTable(casc, fdid, keys, name) {
    const file = casc.readFile(fdid, { missingKey: "zero", keys });
    if (!file) throw new Error(`${name} (FileDataID ${fdid}) liegt nicht im Client.`);
    return parseDb2(file.data, { keyName: keyNameHex, requireIdList: true });
}

/** TACT keys from the client's TactKey tables and hotfix cache (textures of new creatures can be encrypted). */
function loadKeys(casc, opts, log) {
    const adbFile = path.join(opts.client, opts.flavor, "Cache", "ADB", "enUS", "DBCache.bin");
    const adbEntries = fs.existsSync(adbFile) ? readAdb(fs.readFileSync(adbFile)).entries : [];
    if (!adbEntries.length) log(`Hinweis: kein Hotfix-Cache unter ${adbFile} - nur Schlüssel aus dem CASC.`);
    return collectKeys({
        keyRows: readTable(casc, FDID.TactKey, new Map(), "TactKey.db2").rows,
        lookupRows: readTable(casc, FDID.TactKeyLookup, new Map(), "TactKeyLookup.db2").rows,
        adbEntries,
    });
}

function readOrThrow(casc, fdid, keys, what) {
    const file = casc.readFile(fdid, { keys });
    if (!file) throw new Error(`${what} (FileDataID ${fdid}) liegt nicht im Client.`);
    return file.data;
}

// Stand-like animations (AnimationData ids) to pose from when a model has no "Stand" (0): ReadyUnarmed, Ready1H,
// Ready2H, Ready2HL. Death, spell or walk cycles would show the figure mid-movement, so they are never used.
const STAND_FALLBACK = [25, 26, 27, 28];

// Models (by M2 FileDataID) that keep the bind pose although they have a stand animation. The rule from #1191: a
// model is only posed when the before/after contact sheet shows it at least as good as in the bind pose; a model that
// gets worse stays here, with the reason. Checked 2026-12-17 against all 44 sets.
const BIND_POSE_MODELS = new Map([
    // Old Gloomlurker, Foglurker and Mist-Forgotten Horror share this M2. In "Stand" the loose seaweed tufts drop
    // flat onto the ground around the feet as large separate patches, so the sprite reads as debris instead of one
    // creature. The bind pose keeps them on the body.
    [586057, "Gloomlurker-Modell: Seetang liegt in der Steh-Animation lose am Boden (Vergleich vorher/nachher)"],
]);

/** Keyframe bytes of an external .anim: the AFM2 chunk of a chunked file (Legion+), otherwise the whole file. */
function animData(buf) {
    const magic = buf.toString("latin1", 0, 4);
    if (magic === "AFM2" || magic === "AFSA" || magic === "AFSB") return readChunks(buf).AFM2 || null;
    return buf;
}

/**
 * The model's vertices in its stand pose: `{ position, normal, sequence, source }`, or `{ reason }` when the bind pose
 * has to stay (listed in BIND_POSE_MODELS, no stand sequence, keyframes in a .skel or a missing .anim).
 * `readFile(fdid)` returns a Buffer or null; `modelFdid` is the M2's FileDataID.
 */
function standPose(m2, readFile, modelFdid) {
    if (BIND_POSE_MODELS.has(modelFdid)) return { reason: BIND_POSE_MODELS.get(modelFdid) };
    if (m2.skeletonFdid) return { reason: `Skelett in eigener .skel-Datei (${m2.skeletonFdid}) - wird nicht gelesen` };
    const sequences = pose.readSequences(m2.md20);
    const seq = pose.pickStand(sequences, STAND_FALLBACK);
    if (seq < 0) return { reason: "keine Steh-Animation" };
    const { id, sub, flags } = sequences[seq];
    let anim = null;
    let source = "m2";
    if (!(flags & pose.SEQ_INLINE)) {
        const file = m2.animFiles.find((a) => a.id === id && a.sub === sub);
        const buf = file && readFile(file.fdid);
        anim = buf && animData(buf);
        if (!anim) return { reason: `Keyframes von Animation ${id}.${sub} fehlen (.anim ${file ? file.fdid : "nicht genannt"})` };
        source = `anim ${file.fdid}`;
    }
    const matrices = pose.boneMatrices(pose.readBones(m2.md20, seq, anim));
    const v = m2.vertices;
    const skinned = pose.skinVertices(v, v.boneIndices, v.boneWeights, matrices);
    return { ...skinned, sequence: `${id}.${sub}`, source };
}

async function main(argv = process.argv.slice(2), { log = console.log, fetchImpl = fetch, cacheDir = CACHE_DIR } = {}) {
    const opts = parseArgs(argv);
    const target = resolveTarget(opts);
    const casc = openCasc(opts.client, opts.product, { log });
    try {
        const clientVersion = casc.info.Version;
        const build = opts.build || (await sources.resolveBuild(clientVersion.split(".").pop(), fetchImpl));
        log(`Client ${opts.product} ${clientVersion}, CSVs von wago.tools für ${build}`);
        const csv = await sources.fetchCsvs(["CreatureDisplayInfo", "CreatureModelData"], build, cacheDir, fetchImpl, log);
        const model = modelOf(target.display, rowsById(csv.get("CreatureDisplayInfo")), rowsById(csv.get("CreatureModelData")));
        log(`${target.key}: Display ${target.display}${target.standIn ? " (Platzhalter)" : ""} -> Modell ${model.modelId}, M2 ${model.fdid}`);

        const keys = loadKeys(casc, opts, log);
        const m2 = parseM2(readOrThrow(casc, model.fdid, keys, "Modell"));
        if (!m2.skinFdids.length) throw new Error(`Modell ${model.fdid} nennt keine .skin-Datei.`);
        const skin = parseSkin(readOrThrow(casc, m2.skinFdids[0], keys, "Skin"), m2.vertices.count);
        let poseName = "bind";
        if (opts.pose === "stand") {
            const posed = standPose(m2, (fdid) => {
                const file = casc.readFile(fdid, { keys });
                return file ? file.data : null;
            }, model.fdid);
            if (posed.reason) log(`Bind-Pose: ${posed.reason}`);
            else {
                m2.vertices.position = posed.position;
                m2.vertices.normal = posed.normal;
                poseName = `stand ${posed.sequence}`;
                log(`Stand-Pose: Animation ${posed.sequence} aus ${posed.source}`);
            }
        }
        const cache = new Map();
        const loadTexture = (fdid) => {
            if (!cache.has(fdid)) {
                const file = casc.readFile(fdid, { keys });
                cache.set(fdid, file ? decodeBlp(file.data) : null);
                if (!file) log(`Hinweis: Textur ${fdid} liegt nicht im Client - grau gezeichnet.`);
            }
            return cache.get(fdid);
        };
        let look = {};
        if (model.extraId) {
            const tables = await sources.fetchCsvs(humanoid.TABLES, build, cacheDir, fetchImpl, log);
            const rows = Object.fromEntries(humanoid.TABLES.map((name) => [name, toObjs(tables.get(name))]));
            const npc = humanoid.humanoidOf(model.extraId, rows);
            if (!npc) throw new Error(`CreatureDisplayInfoExtra ${model.extraId} (aus Display ${target.display}) gibt es in diesem Build nicht.`);
            look = { geosets: npc.geosets(skin.sections.map((s) => s.id)), textures: npc.textures };
            log(`Menschenähnlich: Extra ${npc.extraId}, Rasse ${npc.race}, Geschlecht ${npc.sex}, Texturen ${JSON.stringify(npc.textures)}`);
        }
        const { mesh, textures, skipped } = buildMesh(m2, skin, model.skins, loadTexture, look);
        const rendered = renderAll(mesh, { height: Number(opts.height) });
        const meta = metaFor({ target, model, rendered, mesh, textures, skipped, build, pose: poseName });
        const dir = writeSprites(opts.out, meta, rendered.images);
        log(`${DIRECTIONS} Bilder ${meta.size.width}x${meta.size.height} px, Fußpunkt (${meta.foot.x}, ${meta.foot.y}), Höhe ${meta.height} yd -> ${dir}`);
        return meta;
    } finally {
        casc.close();
    }
}

if (require.main === module) {
    main().catch((err) => {
        console.error(err.message);
        process.exit(1);
    });
}

module.exports = { OUT_DIR, HEIGHT_RANGE, parseArgs, resolveTarget, rowsById, modelOf, textureFdid, buildMesh, meshHeight, metaFor, writeSprites, main, SKIN_TYPES,
    STAND_FALLBACK, BIND_POSE_MODELS, animData, standPose };
