// Reads the parts of a WoW model (.m2, chunked "MD21" since Legion, or a bare "MD20") and of its .skin profile
// that a still picture needs: vertices in bind pose with their bone weights, the triangles of every submesh with its
// texture and blend mode, and the texture list. The stand pose is computed from the bone tables in pose.js; particles
// and ribbons are left out on purpose.
// Layout: https://wowdev.wiki/M2 and https://wowdev.wiki/M2/.skin (header offsets of version 264+).

const VERTEX_SIZE = 48;
const TEXTURE_SIZE = 16;
const SECTION_SIZE = 48;
const BATCH_SIZE = 24;
const ATTACHMENT_SIZE = 40;

// Byte offsets of the M2Array fields in the MD20 header.
const MD20 = {
    version: 4,
    vertices: 60,
    numSkinProfiles: 68,
    textures: 80,
    materials: 112,
    textureCombos: 128,
    boundingBox: 160,
    attachments: 240,
};

// Blend modes of M2Material (wowdev "M2/Rendering"): 0 opaque, 1 alpha key, 2 alpha, 3 no alpha add, 4 add,
// 5 mod, 6 mod2x, 7 blend add.
const BLEND = { OPAQUE: 0, ALPHA_KEY: 1, ALPHA: 2 };

function array(buf, base, at) {
    return { count: buf.readUInt32LE(base + at), offset: buf.readUInt32LE(base + at + 4) };
}

function checkRange(buf, start, bytes, what) {
    if (start < 0 || start + bytes > buf.length) throw new Error(`M2: ${what} liegt ausserhalb der Datei.`);
}

/** Splits a chunked file into `{ [magic]: Buffer }`; the first chunk with a magic wins. */
function readChunks(buf) {
    const chunks = {};
    let p = 0;
    while (p + 8 <= buf.length) {
        const magic = buf.toString("latin1", p, p + 4);
        const size = buf.readUInt32LE(p + 4);
        if (p + 8 + size > buf.length) throw new Error(`M2: Chunk ${magic} ist abgeschnitten.`);
        if (!chunks[magic]) chunks[magic] = buf.subarray(p + 8, p + 8 + size);
        p += 8 + size;
    }
    return chunks;
}

/**
 * Parses an .m2. Returns `{ version, vertices: { position: Float32Array(n*3), normal: Float32Array(n*3),
 * uv: Float32Array(n*2), boneWeights: Uint8Array(n*4), boneIndices: Uint8Array(n*4) }, textures: [{ type, flags, fdid }], materials: [{ flags, blend }], textureCombos: number[],
 * bounds: { min: [x,y,z], max: [x,y,z] }, skinFdids: number[], numSkinProfiles, md20: Buffer, animFiles: [{ id, sub, fdid }], skeletonFdid }`
 * (skeletonFdid: the .skel of the SKID chunk, 0 without one).
 */
function parseM2(buf) {
    let md20 = buf;
    let chunks = {};
    const magic = buf.toString("latin1", 0, 4);
    if (magic === "MD21") {
        chunks = readChunks(buf);
        md20 = chunks.MD21;
    } else if (magic !== "MD20") throw new Error(`M2: unbekannte Kennung "${magic}".`);
    if (!md20 || md20.toString("latin1", 0, 4) !== "MD20") throw new Error("M2: MD20-Kopf fehlt.");
    checkRange(md20, 0, 216, "Kopf");
    const version = md20.readUInt32LE(MD20.version);

    const v = array(md20, 0, MD20.vertices);
    checkRange(md20, v.offset, v.count * VERTEX_SIZE, "Vertexliste");
    const position = new Float32Array(v.count * 3);
    const normal = new Float32Array(v.count * 3);
    const uv = new Float32Array(v.count * 2);
    const boneWeights = new Uint8Array(v.count * 4);
    const boneIndices = new Uint8Array(v.count * 4);
    for (let i = 0; i < v.count; i++) {
        const p = v.offset + i * VERTEX_SIZE;
        for (let k = 0; k < 3; k++) {
            position[i * 3 + k] = md20.readFloatLE(p + k * 4);
            normal[i * 3 + k] = md20.readFloatLE(p + 20 + k * 4);
        }
        for (let k = 0; k < 4; k++) {
            boneWeights[i * 4 + k] = md20[p + 12 + k];
            boneIndices[i * 4 + k] = md20[p + 16 + k];
        }
        uv[i * 2] = md20.readFloatLE(p + 32);
        uv[i * 2 + 1] = md20.readFloatLE(p + 36);
    }

    const txid = chunks.TXID;
    const t = array(md20, 0, MD20.textures);
    checkRange(md20, t.offset, t.count * TEXTURE_SIZE, "Texturliste");
    const textures = [];
    for (let i = 0; i < t.count; i++) {
        const p = t.offset + i * TEXTURE_SIZE;
        const fdid = txid && txid.length >= (i + 1) * 4 ? txid.readUInt32LE(i * 4) : 0;
        textures.push({ type: md20.readUInt32LE(p), flags: md20.readUInt32LE(p + 4), fdid });
    }

    const m = array(md20, 0, MD20.materials);
    checkRange(md20, m.offset, m.count * 4, "Materialliste");
    const materials = [];
    for (let i = 0; i < m.count; i++) materials.push({ flags: md20.readUInt16LE(m.offset + i * 4), blend: md20.readUInt16LE(m.offset + i * 4 + 2) });

    const c = array(md20, 0, MD20.textureCombos);
    checkRange(md20, c.offset, c.count * 2, "Texturkombinationen");
    const textureCombos = [];
    for (let i = 0; i < c.count; i++) textureCombos.push(md20.readUInt16LE(c.offset + i * 2));

    const b = MD20.boundingBox;
    const bounds = {
        min: [md20.readFloatLE(b), md20.readFloatLE(b + 4), md20.readFloatLE(b + 8)],
        max: [md20.readFloatLE(b + 12), md20.readFloatLE(b + 16), md20.readFloatLE(b + 20)],
    };

    // M2Attachment (40 bytes): id u32, bone u16, unknown u16, position C3Vector, animate_attached track (ignored).
    // The position is in bind-pose model space; posed, it moves with its bone (wowdev "M2#Attachments").
    const attachments = [];
    if (md20.length >= MD20.attachments + 8) {
        const a = array(md20, 0, MD20.attachments);
        checkRange(md20, a.offset, a.count * ATTACHMENT_SIZE, "Anbaupunkte");
        for (let i = 0; i < a.count; i++) {
            const p = a.offset + i * ATTACHMENT_SIZE;
            attachments.push({ id: md20.readUInt32LE(p), bone: md20.readUInt16LE(p + 4), position: [md20.readFloatLE(p + 8), md20.readFloatLE(p + 12), md20.readFloatLE(p + 16)] });
        }
    }

    const skinFdids = [];
    if (chunks.SFID) for (let p = 0; p + 4 <= chunks.SFID.length; p += 4) skinFdids.push(chunks.SFID.readUInt32LE(p));

    // AFID: external .anim files per animation id and sub id (keyframes of sequences without the inline flag)
    const animFiles = [];
    if (chunks.AFID) for (let p = 0; p + 8 <= chunks.AFID.length; p += 8) animFiles.push({ id: chunks.AFID.readUInt16LE(p), sub: chunks.AFID.readUInt16LE(p + 2), fdid: chunks.AFID.readUInt32LE(p + 4) });

    return {
        version,
        vertices: { count: v.count, position, normal, uv, boneWeights, boneIndices },
        textures,
        materials,
        textureCombos,
        bounds,
        skinFdids,
        numSkinProfiles: md20.readUInt32LE(MD20.numSkinProfiles),
        md20,
        animFiles,
        attachments,
        skeletonFdid: chunks.SKID && chunks.SKID.length >= 4 ? chunks.SKID.readUInt32LE(0) : 0,
    };
}

/**
 * Parses a .skin profile. Returns `{ triangles: Uint32Array (global vertex indices, 3 per triangle),
 * sections: [{ id, indexStart, indexCount }], batches: [{ section, color, material, textureCount, textureCombo, weightCombo }] }`.
 * `color` (0xFFFF = none) and `weightCombo` point at the animated transparency the pose evaluates (pose.batchAlpha).
 * `indexStart`/`indexCount` count entries of `triangles`. `vertexCount` (the model's vertex count, optional) checks
 * that every lookup entry names a real vertex — a broken file stops here instead of drawing garbage.
 */
function parseSkin(buf, vertexCount = Infinity) {
    if (buf.toString("latin1", 0, 4) !== "SKIN") throw new Error("Skin: Kennung SKIN fehlt.");
    checkRange(buf, 0, 44, "Skin-Kopf");
    const lookup = array(buf, 0, 4);
    const indices = array(buf, 0, 12);
    const sections = array(buf, 0, 28);
    const batches = array(buf, 0, 36);
    checkRange(buf, lookup.offset, lookup.count * 2, "Skin-Vertexliste");
    checkRange(buf, indices.offset, indices.count * 2, "Skin-Indexliste");
    checkRange(buf, sections.offset, sections.count * SECTION_SIZE, "Skin-Abschnitte");
    checkRange(buf, batches.offset, batches.count * BATCH_SIZE, "Skin-Batches");

    const triangles = new Uint32Array(indices.count);
    for (let i = 0; i < indices.count; i++) {
        const local = buf.readUInt16LE(indices.offset + i * 2);
        if (local >= lookup.count) throw new Error(`Skin: Index ${local} ausserhalb der Vertexliste.`);
        const vertex = buf.readUInt16LE(lookup.offset + local * 2);
        if (vertex >= vertexCount) throw new Error(`Skin: Vertex ${vertex} gibt es im Modell nicht (nur ${vertexCount}) - Datei kaputt oder falsches Modell.`);
        triangles[i] = vertex;
    }

    const sectionList = [];
    for (let i = 0; i < sections.count; i++) {
        const p = sections.offset + i * SECTION_SIZE;
        const level = buf.readUInt16LE(p + 2);
        // indexStart overflows 16 bits on big models: `level` holds the high part (multiplied, so no sign flip)
        const indexStart = buf.readUInt16LE(p + 8) + level * 65536;
        const indexCount = buf.readUInt16LE(p + 10);
        if (indexStart + indexCount > indices.count) throw new Error(`Skin: Abschnitt ${i} (Index ${indexStart} + ${indexCount}) ragt über die Indexliste (${indices.count}) hinaus.`);
        sectionList.push({ id: buf.readUInt16LE(p), indexStart, indexCount });
    }

    const batchList = [];
    for (let i = 0; i < batches.count; i++) {
        const p = batches.offset + i * BATCH_SIZE;
        const section = buf.readUInt16LE(p + 4);
        if (section >= sections.count) throw new Error(`Skin: Batch ${i} nennt Abschnitt ${section}, es gibt nur ${sections.count}.`);
        batchList.push({
            section,
            color: buf.readUInt16LE(p + 8),
            material: buf.readUInt16LE(p + 10),
            textureCount: buf.readUInt16LE(p + 14),
            textureCombo: buf.readUInt16LE(p + 16),
            weightCombo: buf.readUInt16LE(p + 20),
        });
    }
    return { triangles, sections: sectionList, batches: batchList };
}

/**
 * Which submeshes (geosets) are drawn: id 0 always; of every other group (id / 100) only its lowest variant above 0,
 * like a creature without CreatureGeosetData shows them. `wanted` (optional Set of ids) overrides the choice.
 */
function pickGeosets(sections, wanted = null) {
    if (wanted) return new Set(sections.map((s, i) => (wanted.has(s.id) ? i : -1)).filter((i) => i >= 0));
    const lowest = new Map();
    for (const s of sections) {
        if (s.id === 0) continue;
        const group = Math.floor(s.id / 100);
        const variant = s.id % 100;
        if (variant === 0) continue;
        if (!lowest.has(group) || variant < lowest.get(group)) lowest.set(group, variant);
    }
    const keep = new Set();
    sections.forEach((s, i) => {
        if (s.id === 0 || (s.id % 100 !== 0 && lowest.get(Math.floor(s.id / 100)) === s.id % 100)) keep.add(i);
    });
    return keep;
}

module.exports = { parseM2, parseSkin, readChunks, pickGeosets, BLEND, MD20, VERTEX_SIZE, TEXTURE_SIZE, SECTION_SIZE, BATCH_SIZE, ATTACHMENT_SIZE };
