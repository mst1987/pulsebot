// scripts/forever-models/pose.js: the math of the stand pose (packed quaternions, bone chain, skinning) and the
// readers of sequences and bones against hand-built buffers.
const pose = require("../../../scripts/forever-models/pose");

const close = (actual, expected, digits = 5) => {
    expect(actual).toHaveLength(expected.length);
    actual.forEach((v, i) => expect(v).toBeCloseTo(expected[i], digits));
};

/** Applies a row-major 4x4 matrix to a point. */
function apply(m, [x, y, z]) {
    return [0, 1, 2].map((r) => m[r * 4] * x + m[r * 4 + 1] * y + m[r * 4 + 2] * z + m[r * 4 + 3]);
}

/** Packs a float in -1..1 the way an M2CompQuat stores it (inverse of unpackQuatComponent). */
const pack = (f) => (f > 0 ? Math.round(f * 32767 - 32768) : Math.round(f * 32767 + 32767));

const IDENTITY_BONE = { parent: -1, pivot: [0, 0, 0], translation: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] };
const HALF = Math.SQRT1_2;

describe("unpackQuat", () => {
    it("undoes the shift by 32767 of every component", () => {
        expect(pose.unpackQuatComponent(32767)).toBe(0);
        expect(pose.unpackQuatComponent(-1)).toBe(1);
        expect(pose.unpackQuatComponent(0)).toBe(-1);
        expect(pose.unpackQuatComponent(-32768)).toBe(0);
        expect(pose.unpackQuatComponent(-16384)).toBeCloseTo(0.5, 4);
    });

    it("gives unit quaternions and identity for an all-zero entry", () => {
        // packed identity: x = y = z = 0 (stored 32767), w = 1 (stored -1)
        close(pose.unpackQuat([32767, 32767, 32767, -1]), [0, 0, 0, 1]);
        const q = pose.unpackQuat([pack(0), pack(0), pack(HALF), pack(HALF)]);
        close(q, [0, 0, HALF, HALF], 4);
        expect(Math.hypot(...q)).toBeCloseTo(1, 10);
        close(pose.unpackQuat([32767, 32767, 32767, 32767]), [0, 0, 0, 1]);
    });

    it("round-trips the packing helper of this test", () => {
        for (const f of [-1, -0.5, 0, 0.25, HALF, 1]) expect(pose.unpackQuatComponent(pack(f))).toBeCloseTo(f, 4);
    });
});

describe("bone matrices", () => {
    it("rotates a quaternion of 90 degrees about Z from X to Y", () => {
        close(apply(pose.rotation([0, 0, HALF, HALF]), [1, 0, 0]), [0, 1, 0]);
    });

    it("turns, scales and moves a bone around its pivot", () => {
        const bone = { ...IDENTITY_BONE, pivot: [1, 0, 0], rotation: [0, 0, HALF, HALF], scale: [2, 2, 2], translation: [0, 0, 5] };
        const m = pose.localMatrix(bone);
        close(apply(m, [1, 0, 0]), [1, 0, 5]); // the pivot itself only moves
        close(apply(m, [2, 0, 0]), [1, 2, 5]); // one unit off the pivot: doubled, then turned to +Y
    });

    it("chains a child to its parent, also when the child comes first in the list", () => {
        // bone 1 (root): raises everything by 1; bone 0 (child of 1): turns 90 degrees about Z around (1, 0, 0)
        const bones = [
            { ...IDENTITY_BONE, parent: 1, pivot: [1, 0, 0], rotation: [0, 0, HALF, HALF] },
            { ...IDENTITY_BONE, translation: [0, 0, 1] },
        ];
        const [child, root] = pose.boneMatrices(bones);
        close(apply(root, [2, 0, 0]), [2, 0, 1]);
        close(apply(child, [2, 0, 0]), [1, 1, 1]);
    });

    it("ends the chain at a broken parent instead of looping", () => {
        const bones = [
            { ...IDENTITY_BONE, parent: 1, translation: [1, 0, 0] },
            { ...IDENTITY_BONE, parent: 0, translation: [0, 1, 0] },
            { ...IDENTITY_BONE, parent: 9, translation: [0, 0, 1] },
        ];
        const m = pose.boneMatrices(bones);
        expect(m).toHaveLength(3);
        close(apply(m[2], [0, 0, 0]), [0, 0, 1]);
        m.forEach((matrix) => matrix.forEach((v) => expect(Number.isFinite(v)).toBe(true)));
    });
});

describe("skinVertices", () => {
    const matrices = pose.boneMatrices([
        { ...IDENTITY_BONE, translation: [0, 0, 2] },
        { ...IDENTITY_BONE, rotation: [0, 0, HALF, HALF] },
    ]);

    it("blends up to four bones by their byte weights", () => {
        const out = pose.skinVertices(
            { position: new Float32Array([1, 0, 0]), normal: new Float32Array([1, 0, 0]) },
            new Uint8Array([0, 1, 0, 0]),
            new Uint8Array([153, 102, 0, 0]), // 60 % bone 0, 40 % bone 1
            matrices,
        );
        // bone 0: (1, 0, 2), bone 1: (0, 1, 0)
        close([...out.position], [0.6, 0.4, 1.2]);
        const n = [0.6, 0.4, 0].map((c) => c / Math.hypot(0.6, 0.4));
        close([...out.normal], n);
    });

    it("keeps a vertex without weights and the share of an unknown bone in bind pose", () => {
        const out = pose.skinVertices(
            { position: new Float32Array([1, 2, 3, 1, 0, 0]), normal: new Float32Array([0, 0, 1, 0, 0, 1]) },
            new Uint8Array([0, 0, 0, 0, 7, 0, 0, 0]),
            new Uint8Array([0, 0, 0, 0, 255, 0, 0, 0]),
            matrices,
        );
        close([...out.position], [1, 2, 3, 1, 0, 0]);
        close([...out.normal], [0, 0, 1, 0, 0, 1]);
    });

    it("fills a rounding gap of the weights with the bind position", () => {
        const out = pose.skinVertices(
            { position: new Float32Array([0, 0, 0]), normal: new Float32Array([0, 0, 1]) },
            new Uint8Array([0, 0, 0, 0]),
            new Uint8Array([254, 0, 0, 0]),
            matrices,
        );
        close([...out.position], [0, 0, 2 * (254 / 255)]);
    });
});

/**
 * A bare MD20 with three sequences (Walk, Stand variant 1, Stand variant 0) and one bone. Its translation track has
 * keyframes per sequence, the rotation track is a global loop, the scale track is empty.
 */
function md20({ external = false } = {}) {
    const HEADER = 216;
    const sequences = HEADER;
    const bones = sequences + 3 * pose.SEQUENCE_SIZE;
    const data = bones + pose.BONE_SIZE;
    const buf = Buffer.alloc(data + 200);
    buf.write("MD20", 0, "latin1");
    buf.writeUInt32LE(3, 28);
    buf.writeUInt32LE(sequences, 32);
    buf.writeUInt32LE(1, 44);
    buf.writeUInt32LE(bones, 48);
    [[4, 0], [0, 1], [0, 0]].forEach(([id, sub], i) => {
        const p = sequences + i * pose.SEQUENCE_SIZE;
        buf.writeUInt16LE(id, p);
        buf.writeUInt16LE(sub, p + 2);
        buf.writeUInt32LE(1000, p + 4);
        buf.writeUInt32LE(external && i === 2 ? 0 : pose.SEQ_INLINE, p + 12);
    });
    buf.writeInt16LE(-1, bones + 8); // parent
    [1, 0, 0].forEach((f, k) => buf.writeFloatLE(f, bones + 76 + k * 4)); // pivot
    // translation: values = 3 sub arrays (one per sequence), each with one vec3
    const tr = bones + 16;
    buf.writeInt16LE(-1, tr + 2);
    buf.writeUInt32LE(3, tr + 12);
    buf.writeUInt32LE(data, tr + 16);
    for (let s = 0; s < 3; s++) {
        buf.writeUInt32LE(1, data + s * 8);
        buf.writeUInt32LE(data + 24 + s * 12, data + s * 8 + 4);
        [s, 10 * s, 0].forEach((f, k) => buf.writeFloatLE(f, data + 24 + s * 12 + k * 4));
    }
    // rotation: global loop 0, one packed quaternion (90 degrees about Z)
    const rot = bones + 36;
    buf.writeInt16LE(0, rot + 2);
    buf.writeUInt32LE(1, rot + 12);
    buf.writeUInt32LE(data + 60, rot + 16);
    buf.writeUInt32LE(1, data + 60);
    buf.writeUInt32LE(data + 68, data + 64);
    [pack(0), pack(0), pack(HALF), pack(HALF)].forEach((v, k) => buf.writeInt16LE(v, data + 68 + k * 2));
    // scale: no keyframes at all
    buf.writeInt16LE(-1, bones + 56 + 2);
    return buf;
}

describe("readSequences and pickStand", () => {
    it("reads id, variant, duration and flags", () => {
        expect(pose.readSequences(md20())).toEqual([
            { id: 4, sub: 0, duration: 1000, flags: pose.SEQ_INLINE },
            { id: 0, sub: 1, duration: 1000, flags: pose.SEQ_INLINE },
            { id: 0, sub: 0, duration: 1000, flags: pose.SEQ_INLINE },
        ]);
    });

    it("takes Stand with the lowest variant, else the first fallback, else none", () => {
        const seqs = pose.readSequences(md20());
        expect(pose.pickStand(seqs)).toBe(2);
        expect(pose.pickStand([{ id: 4, sub: 0 }, { id: 26, sub: 0 }, { id: 25, sub: 0 }], [25, 26])).toBe(2);
        expect(pose.pickStand([{ id: 1, sub: 0 }], [25])).toBe(-1);
    });
});

describe("readBones", () => {
    it("takes the first keyframe of the chosen sequence and the bind value for an empty track", () => {
        const [bone] = pose.readBones(md20(), 2);
        expect(bone.parent).toBe(-1);
        expect(bone.pivot).toEqual([1, 0, 0]);
        expect(bone.translation).toEqual([2, 20, 0]);
        close(bone.rotation, [0, 0, HALF, HALF], 4); // global loop: the same for every sequence
        expect(bone.scale).toEqual([1, 1, 1]);
        expect(pose.readBones(md20(), 0)[0].translation).toEqual([0, 0, 0]);
    });

    it("gives the bind pose for no sequence and for a sequence the track has no keyframes for", () => {
        const [none] = pose.readBones(md20(), -1);
        expect(none.translation).toEqual([0, 0, 0]);
        expect(none.rotation).toEqual([0, 0, 0, 1]);
        expect(pose.readBones(md20(), 7)[0].translation).toEqual([0, 0, 0]);
    });

    it("reads the keyframes of an external .anim at the offsets of the .m2, global loops still from the .m2", () => {
        const buf = md20({ external: true });
        const anim = Buffer.alloc(buf.length);
        const at = buf.readUInt32LE(buf.readUInt32LE(48) + 16 + 16) + 2 * 8;
        const offset = buf.readUInt32LE(at + 4);
        [7, 8, 9].forEach((f, k) => anim.writeFloatLE(f, offset + k * 4));
        const [bone] = pose.readBones(buf, 2, anim);
        expect(bone.translation).toEqual([7, 8, 9]);
        close(bone.rotation, [0, 0, HALF, HALF], 4);
    });
});

/**
 * A bare MD20 with the transparency tables: two M2Colors (the first with an alpha track that is full in sequence 0
 * and 0 in sequence 1, the second without keyframes), one texture weight (half, as a global loop) and a weight
 * lookup [0].
 */
function transparencyMd20() {
    const COLORS = 216;
    const WEIGHTS = COLORS + 2 * 40;
    const COMBOS = WEIGHTS + 20;
    const data = COMBOS + 4;
    const buf = Buffer.alloc(data + 200);
    buf.write("MD20", 0, "latin1");
    buf.writeUInt32LE(2, pose.TRANSPARENCY.colors);
    buf.writeUInt32LE(COLORS, pose.TRANSPARENCY.colors + 4);
    buf.writeUInt32LE(1, pose.TRANSPARENCY.textureWeights);
    buf.writeUInt32LE(WEIGHTS, pose.TRANSPARENCY.textureWeights + 4);
    buf.writeUInt32LE(1, pose.TRANSPARENCY.weightCombos);
    buf.writeUInt32LE(COMBOS, pose.TRANSPARENCY.weightCombos + 4);
    buf.writeUInt16LE(0, COMBOS);
    // a track with one fixed16 key per sequence: the sub arrays at `at`, the keys right behind them
    const track = (trackAt, at, keys, globalSequence = -1) => {
        buf.writeInt16LE(globalSequence, trackAt + 2);
        buf.writeUInt32LE(keys.length, trackAt + 12);
        buf.writeUInt32LE(at, trackAt + 16);
        keys.forEach((k, s) => {
            buf.writeUInt32LE(1, at + s * 8);
            buf.writeUInt32LE(at + keys.length * 8 + s * 2, at + s * 8 + 4);
            buf.writeInt16LE(k, at + keys.length * 8 + s * 2);
        });
    };
    track(COLORS + 20, data, [32767, 0]); // color 0 alpha
    buf.writeInt16LE(-1, COLORS + 40 + 20 + 2); // color 1 alpha: no keyframes
    track(WEIGHTS, data + 100, [16384], 0); // the weight as a global loop
    return buf;
}

describe("batchAlpha and hiddenBatches", () => {
    const md = transparencyMd20();
    const NONE = 0xffff;

    it("multiplies color alpha and texture weight at the first frame of the sequence", () => {
        expect(pose.batchAlpha(md, { color: 0, weightCombo: 0 }, 0)).toBeCloseTo(0.5, 3);
        expect(pose.batchAlpha(md, { color: 0, weightCombo: 9 }, 0)).toBe(1);
        expect(pose.batchAlpha(md, { color: 0, weightCombo: 0 }, 1)).toBe(0);
    });

    it("counts no color, a track without keyframes and an unknown index as fully visible", () => {
        expect(pose.batchAlpha(md, { color: NONE, weightCombo: 9 }, 1)).toBe(1);
        expect(pose.batchAlpha(md, { color: 1, weightCombo: 9 }, 1)).toBe(1);
        expect(pose.batchAlpha(md, { color: 5, weightCombo: 9 }, 1)).toBe(1);
        expect(pose.batchAlpha(md, {}, 1)).toBe(1);
    });

    it("lists the batches that are invisible in the sequence", () => {
        const batches = [{ color: 0, weightCombo: 9 }, { color: 1, weightCombo: 9 }, { color: NONE, weightCombo: 0 }];
        expect([...pose.hiddenBatches(md, batches, 1)]).toEqual([0]);
        expect([...pose.hiddenBatches(md, batches, 0)]).toEqual([]);
    });
});
