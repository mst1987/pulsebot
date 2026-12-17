// scripts/forever-models/build.js: arguments, target keys, display -> model lookup, mesh and meta.json; the run
// against a real client is not part of the suite (it reads the installed game).
const fs = require("fs");
const path = require("path");
const build = require("../../../scripts/forever-models/build");
const { ENCOUNTERS, NPCS } = require("../../../scripts/forever-models/creatures");
const png = require("../../../scripts/lib/png");
const pose = require("../../../scripts/forever-models/pose");
const { renderAll } = require("../../../scripts/forever-models/raster");
const { parseMeta } = require("../../../src/stores/raidplan/raidplanModelStore");
const { tempStoreFile } = require("../../helpers/tempStore");

const { parseArgs, resolveTarget, rowsById, modelOf, textureFdid, buildMesh, meshHeight, metaFor, writeSprites, SKIN_TYPES } = build;

describe("parseArgs", () => {
    it("takes one of --encounter, --npc or --display and numbers only", () => {
        expect(parseArgs(["--encounter", "3337"])).toMatchObject({ encounter: "3337", npc: "", display: "", height: "256" });
        expect(parseArgs(["--npc", "249823", "--display", "130229", "--out", "x"])).toMatchObject({ npc: "249823", display: "130229", out: "x" });
        expect(() => parseArgs([])).toThrow("fehlt");
        expect(() => parseArgs(["--npc", "abc"])).toThrow("erwartet eine Zahl");
        expect(() => parseArgs(["--encounter", "1", "--npc", "2"])).toThrow("schließen sich aus");
    });

    it("writes to the cache folder, never to the live folder", () => {
        expect(parseArgs(["--display", "1"]).out).toBe(build.OUT_DIR);
        expect(path.relative(path.resolve(__dirname, "../../.."), build.OUT_DIR).split(path.sep)).toEqual(["data", "cache", "forever-models", "out"]);
    });

    it("keeps --height between 32 and 4096 px", () => {
        expect(build.HEIGHT_RANGE).toEqual([32, 4096]);
        expect(parseArgs(["--display", "1", "--height", "32"]).height).toBe("32");
        expect(parseArgs(["--display", "1", "--height", "4096"]).height).toBe("4096");
        expect(() => parseArgs(["--display", "1", "--height", "31"])).toThrow("32 bis 4096");
        expect(() => parseArgs(["--display", "1", "--height", "4097"])).toThrow("32 bis 4096");
        expect(() => parseArgs(["--display", "1", "--height", "0"])).toThrow("32 bis 4096");
    });

    it("poses in the combat stance unless --pose stand or bind is given", () => {
        expect(parseArgs(["--display", "1"]).pose).toBe("ready");
        expect(parseArgs(["--display", "1", "--pose", "stand"]).pose).toBe("stand");
        expect(parseArgs(["--display", "1", "--pose", "bind"]).pose).toBe("bind");
        expect(() => parseArgs(["--display", "1", "--pose", "walk"])).toThrow("--pose erwartet ready, stand oder bind");
    });

    it.each([[["--foo", "1"]], [["--npc"]], [["npc", "1"]], [["--toString", "1"]]])("rejects %j", (argv) => {
        expect(() => parseArgs(argv)).toThrow("Unbekannte oder unvollst");
    });
});

describe("resolveTarget", () => {
    const encounters = { 10: { npc: 100 } };
    const npcs = { 100: { name: "Boss", display: 5, source: "Quelle" }, 200: { name: "Add", display: null, source: "unbelegt" } };

    it("keys a boss by encounter, an NPC by its id and a bare display by the display", () => {
        expect(resolveTarget({ encounter: "10" }, encounters, npcs)).toEqual({ key: "boss-10", npc: 100, encounter: 10, display: 5, displaySource: "Quelle", standIn: false, name: "Boss" });
        expect(resolveTarget({ npc: "100" }, encounters, npcs).key).toBe("mob-100");
        expect(resolveTarget({ display: "7" }, encounters, npcs)).toMatchObject({ key: "display-7", npc: null, display: 7, standIn: false });
    });

    it("marks another display than the proven one as a stand-in", () => {
        expect(resolveTarget({ npc: "200", display: "9" }, encounters, npcs)).toMatchObject({ key: "mob-200", display: 9, standIn: true, name: "Add" });
        expect(resolveTarget({ npc: "100", display: "5" }, encounters, npcs).standIn).toBe(false);
        expect(resolveTarget({ npc: "300", display: "9" }, encounters, npcs)).toMatchObject({ key: "mob-300", standIn: true, name: null });
    });

    it("asks for --display when the display is unproven and rejects unknown encounters", () => {
        expect(() => resolveTarget({ npc: "200" }, encounters, npcs)).toThrow("--display");
        expect(() => resolveTarget({ npc: "300" }, encounters, npcs)).toThrow("nicht eingetragen");
        expect(() => resolveTarget({ encounter: "11" }, encounters, npcs)).toThrow("nicht in scripts/forever-models/creatures.js");
    });

    it("knows Bandalar and his treant with sources", () => {
        expect(ENCOUNTERS[3337].npc).toBe(249790);
        for (const npc of Object.values(NPCS)) expect(npc.source).toEqual(expect.any(String));
    });

    it("every encounter names a boss with a display, every NPC carries a whole display id", () => {
        for (const [id, enc] of Object.entries(ENCOUNTERS)) {
            expect(NPCS[enc.npc]).toBeDefined();
            expect(Number.isInteger(NPCS[enc.npc].display)).toBe(true);
            expect(() => resolveTarget({ encounter: id })).not.toThrow();
        }
        for (const npc of Object.values(NPCS)) expect(Number.isInteger(npc.display) && npc.display > 0).toBe(true);
        // the treant of Bandalar's Force of Nature and the Hyjal boss Bandalar have their own displays now
        expect(resolveTarget({ npc: "249823" })).toMatchObject({ key: "mob-249823", display: 136080, standIn: false });
        expect(resolveTarget({ encounter: "3337" })).toMatchObject({ key: "boss-3337", display: 136071, standIn: false });
        // displays that look like placeholders stay out
        for (const doubtful of [267629, 259905, 259906]) expect(NPCS[doubtful]).toBeUndefined();
        expect(resolveTarget({ encounter: "3337", display: "150" })).toMatchObject({ key: "boss-3337", npc: 249790, standIn: true });
    });
});

describe("rowsById and modelOf", () => {
    const displays = rowsById("ID,ModelID,CreatureModelScale,ExtendedDisplayInfoID,TextureVariationFileDataID_0,TextureVariationFileDataID_1,TextureVariationFileDataID_2\n150,25,1.5,0,124671,0,0\n151,99,0,0,0,0,0\n152,25,1,161562,0,0,0\n");
    const models = rowsById("ID,FileDataID,ModelScale\n25,124670,2\n");

    it("follows display -> model -> M2 file", () => {
        expect(modelOf(150, displays, models)).toEqual({ modelId: 25, fdid: 124670, displayScale: 1.5, modelScale: 2, skins: [124671, 0, 0], extraId: 0 });
    });

    it("names the extra display info of a humanoid NPC", () => {
        expect(modelOf(152, displays, models).extraId).toBe(161562);
    });

    it("names the missing link", () => {
        expect(() => modelOf(1, displays, models)).toThrow("CreatureDisplayInfo 1");
        expect(() => modelOf(151, displays, models)).toThrow("CreatureModelData 99");
    });
});

describe("textureFdid", () => {
    const m2 = { textures: [{ type: 0, fdid: 11 }, { type: 11, fdid: 0 }, { type: 13, fdid: 0 }, { type: 2, fdid: 0 }] };

    it("takes the model's own file or the display's skin", () => {
        expect(SKIN_TYPES).toEqual({ 11: 0, 12: 1, 13: 2 });
        expect(textureFdid(m2, 0, [21, 22, 23])).toBe(11);
        expect(textureFdid(m2, 1, [21, 22, 23])).toBe(21);
        expect(textureFdid(m2, 2, [21, 22, 0])).toBe(0);
        expect(textureFdid(m2, 3, [21, 22, 23])).toBe(0);
        expect(textureFdid(m2, 9, [21, 22, 23])).toBe(0);
    });

    it("takes a humanoid's texture by type, but never over the model's own file", () => {
        const overrides = { 0: 99, 2: 31, 11: 32 };
        expect(textureFdid(m2, 0, [21, 22, 23], overrides)).toBe(11);
        expect(textureFdid(m2, 3, [21, 22, 23], overrides)).toBe(31);
        expect(textureFdid(m2, 1, [21, 22, 23], overrides)).toBe(32);
        expect(textureFdid(m2, 2, [21, 22, 23], overrides)).toBe(23);
    });
});

function model() {
    const m2 = {
        vertices: { position: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 2, 0, 0, 5]), normal: new Float32Array(12), uv: new Float32Array(8) },
        textures: [{ type: 0, fdid: 500 }, { type: 11, fdid: 0 }],
        materials: [{ blend: 0 }, { blend: 1 }, { blend: 4 }],
        textureCombos: [0, 1],
    };
    const skin = {
        triangles: Uint32Array.from([0, 1, 2, 0, 1, 3, 0, 2, 3]),
        sections: [{ id: 0, indexStart: 0, indexCount: 3 }, { id: 101, indexStart: 3, indexCount: 3 }, { id: 102, indexStart: 6, indexCount: 3 }],
        batches: [
            { section: 0, material: 0, textureCombo: 0 },
            { section: 0, material: 1, textureCombo: 1 },
            { section: 0, material: 2, textureCombo: 0 },
            { section: 2, material: 0, textureCombo: 0 },
        ],
    };
    return { m2, skin };
}

describe("buildMesh and meshHeight", () => {
    it("draws the chosen geosets, skips glow materials and loads each texture", () => {
        const { m2, skin } = model();
        const loaded = [];
        const { mesh, textures, skipped } = buildMesh(m2, skin, [600, 0, 0], (fdid) => (loaded.push(fdid), { fdid }));
        expect(skipped).toBe(1);
        expect(textures).toEqual([500, 600]);
        expect(loaded).toEqual([500, 600]);
        expect(mesh.draws).toHaveLength(2);
        expect([...mesh.draws[0].triangles]).toEqual([0, 1, 2]);
        expect(mesh.draws[0]).toMatchObject({ texture: { fdid: 500 }, alphaTest: false });
        expect(mesh.draws[1]).toMatchObject({ texture: { fdid: 600 }, alphaTest: true });
        // vertex 3 (z = 5) only belongs to geosets that are not drawn
        expect(meshHeight(mesh)).toBe(2);
    });

    it("leaves out the batches the pose hides (alpha 0), without counting them as skipped materials", () => {
        const { m2, skin } = model();
        const { mesh, textures, skipped } = buildMesh(m2, skin, [600, 0, 0], (fdid) => ({ fdid }), { hidden: new Set([1]) });
        expect(skipped).toBe(1);
        expect(textures).toEqual([500]);
        expect(mesh.draws).toHaveLength(1);
    });

    it("draws grey without a texture file", () => {
        const { m2, skin } = model();
        const loaded = [];
        const { mesh, textures } = buildMesh(m2, skin, [0, 0, 0], (fdid) => (loaded.push(fdid), {}));
        expect(loaded).toEqual([500]);
        expect(textures).toEqual([500]);
        expect(mesh.draws[1].texture).toBeNull();
    });

    it("draws exactly the given geosets with the humanoid's textures", () => {
        const { m2, skin } = model();
        const { mesh, textures } = buildMesh(m2, skin, [0, 0, 0], (fdid) => ({ fdid }), { geosets: new Set([0, 102]), textures: { 11: 700 } });
        expect(textures).toEqual([500, 700]);
        expect(mesh.draws.map((d) => [...d.triangles])).toEqual([[0, 1, 2], [0, 1, 2], [0, 2, 3]]);
        expect(mesh.draws[1].texture).toEqual({ fdid: 700 });
        expect(meshHeight(mesh)).toBe(5);
    });
});

describe("metaFor and writeSprites", () => {
    const target = { key: "mob-249823", name: "Treant", npc: 249823, encounter: null, display: 130229, displaySource: "--display", standIn: true };
    const mesh = { position: new Float32Array([0, 0, 0, 0, 0, 3.4]), draws: [{ triangles: Uint32Array.from([0, 1, 1]) }] };
    const rendered = { frame: { width: 204, height: 256, scale: 50.12345, footX: 102, footY: 195.6123 } };
    const meta = metaFor({ target, model: { modelId: 141, fdid: 123756, displayScale: 0.65, modelScale: 1 }, rendered, mesh, textures: [123758], skipped: 0, build: "1.60.1.71427" });

    it("states size, foot point, height in yards and the camera", () => {
        expect(meta).toMatchObject({
            key: "mob-249823",
            standIn: true,
            model: { id: 141, fdid: 123756 },
            scale: 0.65,
            height: 2.21,
            dirs: 8,
            elevation: 35,
            projection: "orthographic",
            size: { width: 204, height: 256 },
            foot: { x: 102, y: 195.6 },
            pxPerYard: 77.113,
            build: "1.60.1.71427",
        });
    });

    it("names the pose, bind when none is given", () => {
        expect(meta.pose).toBe("bind");
        const posed = metaFor({ target, model: { modelId: 141, fdid: 123756, displayScale: 0.65, modelScale: 1 }, rendered, mesh, textures: [], skipped: 0, build: "1", pose: "stand 0.0" });
        expect(posed.pose).toBe("stand 0.0");
        expect(parseMeta(JSON.stringify(posed))).not.toBeNull();
    });

    it("writes eight PNGs and meta.json under the key", () => {
        const out = path.dirname(tempStoreFile("x"));
        const img = { width: 2, height: 2, data: Buffer.alloc(16, 255) };
        const dir = writeSprites(out, meta, Array.from({ length: 8 }, () => img));
        expect(dir).toBe(path.join(out, "mob-249823"));
        expect(fs.readdirSync(dir).sort()).toEqual(["0.png", "1.png", "2.png", "3.png", "4.png", "5.png", "6.png", "7.png", "meta.json"]);
        expect(png.decode(fs.readFileSync(path.join(dir, "7.png")))).toMatchObject({ width: 2, height: 2 });
        expect(JSON.parse(fs.readFileSync(path.join(dir, "meta.json"), "utf8"))).toEqual(meta);
    });

    it("writes nothing when the upload would refuse the meta", () => {
        const out = path.dirname(tempStoreFile("x"));
        const bad = { ...meta, key: "mob-1", foot: { x: 102, y: 381 } };
        expect(() => writeSprites(out, bad, [])).toThrow("meta.json von mob-1 würde beim Upload abgelehnt");
        expect(fs.existsSync(path.join(out, "mob-1"))).toBe(false);
    });
});

/** A cube 1 x 1 x 1 centred over the origin, its bottom `lift` above the feet. */
function cube(lift) {
    const corners = [];
    for (const x of [-0.5, 0.5]) for (const y of [-0.5, 0.5]) for (const z of [0, 1]) corners.push([x, y, z + lift]);
    const faces = [];
    for (const axis of [0, 1, 2]) {
        for (const v of axis === 2 ? [lift, lift + 1] : [-0.5, 0.5]) {
            const quad = corners.map((c, i) => (c[axis] === v ? i : -1)).filter((i) => i >= 0);
            faces.push(quad[0], quad[1], quad[3], quad[0], quad[3], quad[2]);
        }
    }
    return {
        position: new Float32Array(corners.flat()),
        normal: new Float32Array(corners.flatMap(([x, y, z]) => [x, y, z - lift - 0.5])),
        uv: new Float32Array(corners.length * 2),
        draws: [{ triangles: Uint32Array.from(faces), texture: null, alphaTest: false }],
    };
}

describe("meta.json contract with the store", () => {
    const target = { key: "mob-1", name: null, npc: 1, encounter: null, display: 2, displaySource: "--display", standIn: true };
    const model = { modelId: 3, fdid: 4, displayScale: 1, modelScale: 1 };

    it.each([
        ["standing on the ground", 0],
        ["floating above the feet (wisp)", 3],
    ])("a cube %s renders to a meta the upload accepts", (label, lift) => {
        const mesh = cube(lift);
        const rendered = renderAll(mesh, { height: 64, supersample: 1 });
        const meta = metaFor({ target, model, rendered, mesh, textures: [], skipped: 0, build: "1.0.0.1" });
        expect(parseMeta(JSON.stringify(meta))).not.toBeNull();
        expect(meta.foot.y).toBeLessThanOrEqual(meta.size.height);
        expect(meta.height).toBe(lift + 1);
    });
});

/**
 * An M2 with one Stand sequence (inline or in an external .anim) and one bone whose translation lifts it by 2 along z;
 * one vertex at (1, 0, 0) fully weighted to that bone.
 */
function standModel({ external = false, skeletonFdid = 0, sequenceId = 0 } = {}) {
    const sequences = 216;
    const bones = sequences + pose.SEQUENCE_SIZE;
    const data = bones + pose.BONE_SIZE;
    const md20 = Buffer.alloc(data + 64);
    md20.write("MD20", 0, "latin1");
    md20.writeUInt32LE(1, 28);
    md20.writeUInt32LE(sequences, 32);
    md20.writeUInt32LE(1, 44);
    md20.writeUInt32LE(bones, 48);
    md20.writeUInt16LE(sequenceId, sequences);
    md20.writeUInt32LE(1000, sequences + 4);
    md20.writeUInt32LE(external ? 0 : pose.SEQ_INLINE, sequences + 12);
    md20.writeInt16LE(-1, bones + 8); // parent
    const tr = bones + 16; // translation: one sub array with one vec3
    md20.writeInt16LE(-1, tr + 2);
    md20.writeUInt32LE(1, tr + 12);
    md20.writeUInt32LE(data, tr + 16);
    md20.writeUInt32LE(1, data);
    md20.writeUInt32LE(data + 8, data + 4);
    const keyframes = external ? Buffer.alloc(md20.length) : md20;
    [0, 0, 2].forEach((f, k) => keyframes.writeFloatLE(f, data + 8 + k * 4));
    md20.writeInt16LE(-1, bones + 36 + 2); // rotation: no keyframes
    md20.writeInt16LE(-1, bones + 56 + 2); // scale: no keyframes
    return {
        m2: {
            md20,
            skeletonFdid,
            animFiles: external ? [{ id: 0, sub: 0, fdid: 777 }] : [],
            vertices: {
                position: new Float32Array([1, 0, 0]),
                normal: new Float32Array([0, 0, 1]),
                boneWeights: Uint8Array.from([255, 0, 0, 0]),
                boneIndices: Uint8Array.from([0, 0, 0, 0]),
            },
        },
        anim: keyframes,
    };
}

describe("animData", () => {
    it("takes the AFM2 chunk of a chunked .anim and a pre-Legion .anim as a whole", () => {
        const body = Buffer.from([1, 2, 3]);
        const head = Buffer.alloc(8);
        head.write("AFM2", 0, "latin1");
        head.writeUInt32LE(body.length, 4);
        expect([...build.animData(Buffer.concat([head, body]))]).toEqual([1, 2, 3]);
        const raw = Buffer.from([9, 9, 9, 9, 9]);
        expect(build.animData(raw)).toBe(raw);
    });
});

describe("standPose", () => {
    const none = () => null;

    it("skins the vertices with the first frame of an inline Stand", () => {
        const posed = build.standPose(standModel().m2, none, 1);
        expect(posed).toMatchObject({ sequence: "0.0", source: "m2", index: 0, anim: null });
        expect([...posed.position]).toEqual([1, 0, 2]);
        expect([...posed.normal]).toEqual([0, 0, 1]);
    });

    it("reads the keyframes of an external Stand from its .anim", () => {
        const { m2, anim } = standModel({ external: true });
        const posed = build.standPose(m2, (fdid) => (fdid === 777 ? anim : null), 1);
        expect(posed).toMatchObject({ sequence: "0.0", source: "anim 777" });
        expect([...posed.position]).toEqual([1, 0, 2]);
        expect(build.standPose(m2, none, 1).reason).toContain(".anim 777");
    });

    it("keeps the bind pose for listed models, .skel skeletons and models without a stand animation", () => {
        build.BIND_POSE_MODELS.set(4243, "test");
        try {
            expect(build.standPose(standModel().m2, none, 4243)).toEqual({ reason: "test" });
        } finally {
            build.BIND_POSE_MODELS.delete(4243);
        }
        expect(build.standPose(standModel({ skeletonFdid: 9001 }).m2, none, 1).reason).toContain("9001");
        expect(build.standPose(standModel({ sequenceId: 4 }).m2, none, 1)).toEqual({ reason: "keine Steh-Animation" });
        expect(build.standPose(standModel({ sequenceId: 25 }).m2, none, 1).sequence).toBe("25.0");
    });

    it("takes ReadyUnarmed in the combat pose, Stand when the model has none or is listed", () => {
        expect(build.standPose(standModel({ sequenceId: 25 }).m2, none, 1, "ready").sequence).toBe("25.0");
        expect(build.standPose(standModel().m2, none, 1, "ready").sequence).toBe("0.0");
        expect(build.standPose(standModel({ sequenceId: 4 }).m2, none, 1, "ready")).toEqual({ reason: "keine Steh-Animation" });
        build.STAND_POSE_MODELS.set(4242, "test");
        try {
            // Listed: the stand order, which still falls back to a ready stance when Stand is missing.
            expect(build.standPose(standModel({ sequenceId: 25 }).m2, none, 4242, "ready").sequence).toBe("25.0");
        } finally {
            build.STAND_POSE_MODELS.delete(4242);
        }
    });
});

describe("pose lists", () => {
    it("keeps the Gloomlurker M2 in Stand: its combat stance spreads the arms", () => {
        expect(build.STAND_POSE_MODELS.has(586057)).toBe(true);
        expect(build.BIND_POSE_MODELS.has(586057)).toBe(false);
    });
});

describe("poseKind", () => {
    it("keeps the requested pose, except ready for a robed humanoid, which stays in stand", () => {
        expect(build.poseKind("ready", null)).toBe("ready");
        expect(build.poseKind("ready", { robe: false })).toBe("ready");
        expect(build.poseKind("ready", { robe: true })).toBe("stand");
        expect(build.poseKind("bind", { robe: true })).toBe("bind");
        expect(build.poseKind("stand", { robe: true })).toBe("stand");
    });
});

describe("mergeMeshes", () => {
    const mesh = (n, tex) => ({
        position: new Float32Array(n * 3).fill(n),
        normal: new Float32Array(n * 3),
        uv: new Float32Array(n * 2),
        draws: [{ texture: tex, triangles: Uint32Array.from([0, 1, n - 1]) }],
    });

    it("returns a single mesh as it is", () => {
        const one = mesh(3, 1);
        expect(build.mergeMeshes([one])).toBe(one);
    });

    it("puts the vertex lists end to end and shifts the triangle indices", () => {
        const out = build.mergeMeshes([mesh(3, 1), mesh(2, 2)]);
        expect(out.position.length).toBe(15);
        expect(out.uv.length).toBe(10);
        expect([...out.position.slice(9)]).toEqual([2, 2, 2, 2, 2, 2]);
        expect(out.draws.map((d) => [d.texture, [...d.triangles]])).toEqual([[1, [0, 1, 2]], [2, [3, 4, 4]]]);
    });
});
