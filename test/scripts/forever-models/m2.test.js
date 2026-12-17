// scripts/forever-models/m2.js: model and skin parsing against hand-built buffers.
const { parseM2, parseSkin, readChunks, pickGeosets, MD20, VERTEX_SIZE, TEXTURE_SIZE, SECTION_SIZE, BATCH_SIZE, ATTACHMENT_SIZE } = require("../../../scripts/forever-models/m2");

// Header up to and including the attachment list (real MD20 headers are longer still).
const HEADER = 256;

function chunk(magic, body) {
    const head = Buffer.alloc(8);
    head.write(magic, 0, "latin1");
    head.writeUInt32LE(body.length, 4);
    return Buffer.concat([head, body]);
}

/** A bare MD20 with two vertices, one texture, one material and one texture combo. */
function md20() {
    const vertices = HEADER;
    const textures = vertices + 2 * VERTEX_SIZE;
    const materials = textures + TEXTURE_SIZE;
    const combos = materials + 4;
    const buf = Buffer.alloc(combos + 4);
    buf.write("MD20", 0, "latin1");
    buf.writeUInt32LE(274, MD20.version);
    buf.writeUInt32LE(2, MD20.vertices);
    buf.writeUInt32LE(vertices, MD20.vertices + 4);
    buf.writeUInt32LE(1, MD20.numSkinProfiles);
    buf.writeUInt32LE(1, MD20.textures);
    buf.writeUInt32LE(textures, MD20.textures + 4);
    buf.writeUInt32LE(1, MD20.materials);
    buf.writeUInt32LE(materials, MD20.materials + 4);
    buf.writeUInt32LE(1, MD20.textureCombos);
    buf.writeUInt32LE(combos, MD20.textureCombos + 4);
    [-1, -2, 0, 1, 2, 3].forEach((f, i) => buf.writeFloatLE(f, MD20.boundingBox + i * 4));
    for (let v = 0; v < 2; v++) {
        const p = vertices + v * VERTEX_SIZE;
        [1 + v, 2 + v, 3 + v].forEach((f, k) => buf.writeFloatLE(f, p + k * 4));
        [0, 0, 1].forEach((f, k) => buf.writeFloatLE(f, p + 20 + k * 4));
        buf.writeFloatLE(0.25 * v, p + 32);
        buf.writeFloatLE(0.5, p + 36);
    }
    buf.writeUInt32LE(11, textures);
    buf.writeUInt32LE(3, textures + 4);
    buf.writeUInt16LE(4, materials);
    buf.writeUInt16LE(1, materials + 2);
    buf.writeUInt16LE(0, combos);
    return buf;
}

function u32(...values) {
    const buf = Buffer.alloc(values.length * 4);
    values.forEach((v, i) => buf.writeUInt32LE(v, i * 4));
    return buf;
}

describe("parseM2", () => {
    it("reads a bare MD20", () => {
        const m2 = parseM2(md20());
        expect(m2.version).toBe(274);
        expect(m2.vertices.count).toBe(2);
        expect([...m2.vertices.position]).toEqual([1, 2, 3, 2, 3, 4]);
        expect([...m2.vertices.normal]).toEqual([0, 0, 1, 0, 0, 1]);
        expect([...m2.vertices.uv]).toEqual([0, 0.5, 0.25, 0.5]);
        expect(m2.textures).toEqual([{ type: 11, flags: 3, fdid: 0 }]);
        expect(m2.materials).toEqual([{ flags: 4, blend: 1 }]);
        expect(m2.textureCombos).toEqual([0]);
        expect(m2.bounds).toEqual({ min: [-1, -2, 0], max: [1, 2, 3] });
        expect(m2.skinFdids).toEqual([]);
        expect(m2.numSkinProfiles).toBe(1);
    });

    it("reads a chunked MD21 with texture and skin file ids", () => {
        const file = Buffer.concat([chunk("MD21", md20()), chunk("TXID", u32(777)), chunk("SFID", u32(1001, 1002))]);
        const m2 = parseM2(file);
        expect(m2.textures[0].fdid).toBe(777);
        expect(m2.skinFdids).toEqual([1001, 1002]);
    });

    it("reads bone weights and indices per vertex and keeps the MD20 for the bone tables", () => {
        const buf = md20();
        const p = HEADER + VERTEX_SIZE; // second vertex
        [153, 102, 0, 0].forEach((w, k) => buf.writeUInt8(w, p + 12 + k));
        [4, 7, 0, 0].forEach((b, k) => buf.writeUInt8(b, p + 16 + k));
        const m2 = parseM2(buf);
        expect([...m2.vertices.boneWeights]).toEqual([0, 0, 0, 0, 153, 102, 0, 0]);
        expect([...m2.vertices.boneIndices]).toEqual([0, 0, 0, 0, 4, 7, 0, 0]);
        expect(m2.md20).toBe(buf);
        expect(m2.animFiles).toEqual([]);
        expect(m2.skeletonFdid).toBe(0);
    });

    it("lists external .anim files (AFID) and the .skel (SKID)", () => {
        const afid = Buffer.alloc(16);
        afid.writeUInt16LE(0, 0);
        afid.writeUInt16LE(0, 2);
        afid.writeUInt32LE(5001, 4);
        afid.writeUInt16LE(4, 8);
        afid.writeUInt16LE(1, 10);
        afid.writeUInt32LE(5002, 12);
        const m2 = parseM2(Buffer.concat([chunk("MD21", md20()), chunk("AFID", afid), chunk("SKID", u32(9001))]));
        expect(m2.animFiles).toEqual([{ id: 0, sub: 0, fdid: 5001 }, { id: 4, sub: 1, fdid: 5002 }]);
        expect(m2.skeletonFdid).toBe(9001);
        expect(m2.md20.toString("latin1", 0, 4)).toBe("MD20");
    });

    it("reads attachment points (id, bone, position) and none from a short header", () => {
        expect(parseM2(md20()).attachments).toEqual([]);
        const short = Buffer.alloc(216);
        short.write("MD20", 0, "latin1");
        expect(parseM2(short).attachments).toEqual([]);
        const base = md20();
        const at = base.length;
        const buf = Buffer.concat([base, Buffer.alloc(2 * ATTACHMENT_SIZE)]);
        buf.writeUInt32LE(2, MD20.attachments);
        buf.writeUInt32LE(at, MD20.attachments + 4);
        buf.writeUInt32LE(11, at);
        buf.writeUInt16LE(7, at + 4);
        [0.5, -0.25, 2].forEach((f, k) => buf.writeFloatLE(f, at + 8 + k * 4));
        buf.writeUInt32LE(53, at + ATTACHMENT_SIZE);
        buf.writeUInt16LE(3, at + ATTACHMENT_SIZE + 4);
        expect(parseM2(buf).attachments).toEqual([
            { id: 11, bone: 7, position: [0.5, -0.25, 2] },
            { id: 53, bone: 3, position: [0, 0, 0] },
        ]);
        buf.writeUInt32LE(99, MD20.attachments);
        expect(() => parseM2(buf)).toThrow("Anbaupunkte");
    });

    it("rejects unknown magic, a missing MD20 and lists outside the file", () => {
        expect(() => parseM2(Buffer.from("XXXX0000"))).toThrow("unbekannte Kennung");
        expect(() => parseM2(chunk("MD21", Buffer.from("NOPE")))).toThrow("MD20-Kopf fehlt");
        const broken = md20();
        broken.writeUInt32LE(1000, MD20.vertices);
        expect(() => parseM2(broken)).toThrow("Vertexliste");
    });
});

describe("readChunks", () => {
    it("keeps the first chunk of a magic and rejects a cut chunk", () => {
        const chunks = readChunks(Buffer.concat([chunk("AAAA", Buffer.from([1])), chunk("AAAA", Buffer.from([2]))]));
        expect([...chunks.AAAA]).toEqual([1]);
        const cut = chunk("BBBB", Buffer.from([1, 2, 3])).subarray(0, 9);
        expect(() => readChunks(cut)).toThrow("abgeschnitten");
    });
});

/**
 * A skin with a vertex lookup [5, 7, 9], indices [0, 1, 2, 2, 1, 0], two sections and one batch. `level` is the high
 * part of the second section's start; the index list then grows to reach it (the extra indices are 0).
 */
function skin({ badIndex = false, level = 0, indexCount = 6 + level * 65536, batchSection = 1 } = {}) {
    const lookup = 44;
    const indices = lookup + 3 * 2;
    const sections = indices + indexCount * 2;
    const batches = sections + 2 * SECTION_SIZE;
    const buf = Buffer.alloc(batches + BATCH_SIZE);
    buf.write("SKIN", 0, "latin1");
    buf.writeUInt32LE(3, 4);
    buf.writeUInt32LE(lookup, 8);
    buf.writeUInt32LE(indexCount, 12);
    buf.writeUInt32LE(indices, 16);
    buf.writeUInt32LE(2, 28);
    buf.writeUInt32LE(sections, 32);
    buf.writeUInt32LE(1, 36);
    buf.writeUInt32LE(batches, 40);
    [5, 7, 9].forEach((v, i) => buf.writeUInt16LE(v, lookup + i * 2));
    [0, 1, 2, 2, 1, badIndex ? 3 : 0].forEach((v, i) => buf.writeUInt16LE(v, indices + i * 2));
    buf.writeUInt16LE(0, sections);
    buf.writeUInt16LE(0, sections + 8);
    buf.writeUInt16LE(3, sections + 10);
    const second = sections + SECTION_SIZE;
    buf.writeUInt16LE(401, second);
    buf.writeUInt16LE(level, second + 2); // high part of indexStart
    buf.writeUInt16LE(3, second + 8);
    buf.writeUInt16LE(3, second + 10);
    buf.writeUInt16LE(batchSection, batches + 4);
    buf.writeUInt16LE(2, batches + 10);
    buf.writeUInt16LE(1, batches + 14);
    buf.writeUInt16LE(4, batches + 16);
    buf.writeUInt16LE(6, batches + 8); // color
    buf.writeUInt16LE(3, batches + 20); // texture weight combo
    return buf;
}

describe("parseSkin", () => {
    it("maps local indices to model vertices and reads sections and batches", () => {
        const s = parseSkin(skin(), 10);
        expect([...s.triangles]).toEqual([5, 7, 9, 9, 7, 5]);
        expect(s.sections).toEqual([
            { id: 0, indexStart: 0, indexCount: 3 },
            { id: 401, indexStart: 3, indexCount: 3 },
        ]);
        expect(s.batches).toEqual([{ section: 1, color: 6, material: 2, textureCount: 1, textureCombo: 4, weightCombo: 3 }]);
    });

    it("adds the level as the high part of a section start on big models", () => {
        const s = parseSkin(skin({ level: 1 }));
        expect(s.triangles).toHaveLength(6 + 65536);
        expect(s.sections[1]).toEqual({ id: 401, indexStart: 3 + 65536, indexCount: 3 });
    });

    it("rejects a wrong magic and an index outside the lookup", () => {
        expect(() => parseSkin(Buffer.alloc(44))).toThrow("SKIN fehlt");
        expect(() => parseSkin(skin({ badIndex: true }))).toThrow("ausserhalb der Vertexliste");
    });

    it("rejects lookup entries the model does not have", () => {
        expect(() => parseSkin(skin(), 9)).toThrow("Vertex 9 gibt es im Modell nicht (nur 9)");
    });

    it("rejects sections beyond the index list, also with a high level that would flip the sign of a shift", () => {
        expect(() => parseSkin(skin({ level: 1, indexCount: 6 }))).toThrow("Abschnitt 1 (Index 65539 + 3)");
        // 0x8000 << 16 is negative in JavaScript; the start must stay positive and out of range
        expect(() => parseSkin(skin({ level: 0x8000, indexCount: 6 }))).toThrow(`Index ${3 + 0x8000 * 65536} + 3`);
    });

    it("rejects a batch naming a section that does not exist", () => {
        expect(() => parseSkin(skin({ batchSection: 2 }))).toThrow("Batch 0 nennt Abschnitt 2, es gibt nur 2");
    });
});

describe("pickGeosets", () => {
    const sections = [0, 101, 102, 200, 203, 205, 0].map((id) => ({ id }));

    it("keeps id 0 and the lowest variant above 0 of every group", () => {
        expect([...pickGeosets(sections)].sort((a, b) => a - b)).toEqual([0, 1, 4, 6]);
    });

    it("takes a wanted set as is", () => {
        expect([...pickGeosets(sections, new Set([102, 200]))]).toEqual([2, 3]);
    });
});
