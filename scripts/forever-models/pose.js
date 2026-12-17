// Puts an .m2 into its stand pose: the first frame of the "Stand" sequence (AnimationData id 0) is applied to the
// skeleton and the vertices are skinned with up to four bone weights, like the client does it. Without this a model
// shows its bind pose - fine for most creatures, but the HD character models (e.g. female night elves, M2 921844) are
// bound in a T-pose. Pure math plus readers of the MD20 bone and sequence tables; no file access (the caller hands
// an external .anim in). This is the first step towards animated figures (#1191).
// Layout: https://wowdev.wiki/M2 (M2Sequence, M2CompBone, M2Track, M2CompQuat; header offsets of version 264+).

const SEQUENCE_SIZE = 64;
const BONE_SIZE = 88;
const STAND = 0;

// Byte offsets of the M2Array fields in the MD20 header.
const HEADER = { sequences: 28, bones: 44 };

// M2Sequence flag: the keyframes of this sequence live in the .m2 itself; without it they are in an .anim file
// (AFID chunk: animation id, sub id -> FileDataID).
const SEQ_INLINE = 0x20;

// Track offsets inside an M2CompBone: translation, rotation, scale (M2Track, 20 bytes each), then the pivot.
const TRACK = { translation: 16, rotation: 36, scale: 56 };
const PIVOT = 76;

function array(buf, at) {
    return { count: buf.readUInt32LE(at), offset: buf.readUInt32LE(at + 4) };
}

/** One component of an M2CompQuat (int16) as a float in -1..1 (wowdev: values are stored shifted by 32767). */
function unpackQuatComponent(v) {
    return (v < 0 ? v + 32768 : v - 32767) / 32767;
}

/** A packed quaternion (four int16: x, y, z, w) as a unit quaternion [x, y, z, w]. */
function unpackQuat(packed) {
    const q = packed.map(unpackQuatComponent);
    const len = Math.hypot(q[0], q[1], q[2], q[3]);
    return len ? q.map((c) => c / len) : [0, 0, 0, 1];
}

/** The sequence table: `[{ id, sub, flags, duration }]` in file order. */
function readSequences(md20) {
    const s = array(md20, HEADER.sequences);
    const list = [];
    for (let i = 0; i < s.count; i++) {
        const p = s.offset + i * SEQUENCE_SIZE;
        if (p + SEQUENCE_SIZE > md20.length) break;
        list.push({ id: md20.readUInt16LE(p), sub: md20.readUInt16LE(p + 2), duration: md20.readUInt32LE(p + 4), flags: md20.readUInt32LE(p + 12) });
    }
    return list;
}

/**
 * Index of the sequence to pose from: "Stand" (id 0) with the lowest sub variant; without it the first sequence
 * whose id is in `fallbackIds` (other stand-like animations, in that order). -1 when there is none.
 */
function pickStand(sequences, fallbackIds = []) {
    for (const id of [STAND, ...fallbackIds]) {
        let best = -1;
        sequences.forEach((s, i) => {
            if (s.id === id && (best < 0 || s.sub < sequences[best].sub)) best = i;
        });
        if (best >= 0) return best;
    }
    return -1;
}

/** The first keyframe of a track for sequence `seq`, or null when the track has none (then the bind value holds). */
function firstValue(md20, at, seq, anim, read) {
    const globalSequence = md20.readInt16LE(at + 2);
    const values = array(md20, at + 12);
    const slot = globalSequence >= 0 ? 0 : seq;
    if (slot >= values.count) return null;
    const head = values.offset + slot * 8;
    if (head + 8 > md20.length) return null;
    const sub = array(md20, head);
    if (!sub.count) return null;
    // keyframes of a sequence that is not inline sit in the .anim file; global loops always in the .m2
    const src = globalSequence < 0 && anim ? anim : md20;
    return read(src, sub.offset);
}

const readVec3 = (buf, p) => (p + 12 <= buf.length ? [buf.readFloatLE(p), buf.readFloatLE(p + 4), buf.readFloatLE(p + 8)] : null);
const readQuat = (buf, p) => (p + 8 <= buf.length ? unpackQuat([0, 2, 4, 6].map((k) => buf.readInt16LE(p + k))) : null);

/**
 * Bones with their local transform at the first frame of sequence `seq`: `[{ parent, pivot, translation, rotation,
 * scale }]`. `anim` (optional) is the keyframe data of an external .anim for that sequence.
 */
function readBones(md20, seq, anim = null) {
    const b = array(md20, HEADER.bones);
    const bones = [];
    for (let i = 0; i < b.count; i++) {
        const p = b.offset + i * BONE_SIZE;
        if (p + BONE_SIZE > md20.length) break;
        bones.push({
            parent: md20.readInt16LE(p + 8),
            pivot: readVec3(md20, p + PIVOT),
            translation: (seq >= 0 && firstValue(md20, p + TRACK.translation, seq, anim, readVec3)) || [0, 0, 0],
            rotation: (seq >= 0 && firstValue(md20, p + TRACK.rotation, seq, anim, readQuat)) || [0, 0, 0, 1],
            scale: (seq >= 0 && firstValue(md20, p + TRACK.scale, seq, anim, readVec3)) || [1, 1, 1],
        });
    }
    return bones;
}

// 4x4 matrices, row-major: m[row * 4 + col]; a point p maps to M * [p, 1].
function multiply(a, b) {
    const out = new Array(16);
    for (let r = 0; r < 4; r++) {
        for (let c = 0; c < 4; c++) {
            out[r * 4 + c] = a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c] + a[r * 4 + 3] * b[12 + c];
        }
    }
    return out;
}

const translate = ([x, y, z]) => [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z, 0, 0, 0, 1];
const scaling = ([x, y, z]) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1];

/** Rotation matrix of a unit quaternion [x, y, z, w]. */
function rotation([x, y, z, w]) {
    return [
        1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 0,
        2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 0,
        2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y), 0,
        0, 0, 0, 1,
    ];
}

/** Local matrix of a bone: around its pivot, first scale, then rotate, then move. */
function localMatrix(bone) {
    const pivot = bone.pivot || [0, 0, 0];
    let m = translate(pivot);
    m = multiply(m, translate(bone.translation));
    m = multiply(m, rotation(bone.rotation));
    m = multiply(m, scaling(bone.scale));
    return multiply(m, translate(pivot.map((c) => -c)));
}

/** Model-space matrix of every bone: parent matrix times local matrix, up the hierarchy. */
function boneMatrices(bones) {
    const out = new Array(bones.length);
    const visit = (i, depth) => {
        if (out[i]) return out[i];
        const bone = bones[i];
        const parent = bone.parent;
        // a parent outside the list or a cycle (broken file) ends the chain at this bone
        const valid = parent >= 0 && parent < bones.length && parent !== i && depth < bones.length;
        out[i] = valid ? multiply(visit(parent, depth + 1), localMatrix(bone)) : localMatrix(bone);
        return out[i];
    };
    for (let i = 0; i < bones.length; i++) visit(i, 0);
    return out;
}

/**
 * Skins vertices: every position is the weighted sum of its bones' matrices applied to the bind position, normals
 * use the rotation part and are normalised again. `boneIndices`/`boneWeights` are 4 bytes per vertex (weights sum to
 * 255). A vertex without weights, or with an index outside `matrices`, keeps its bind values for that share.
 * Returns `{ position, normal }` as new Float32Arrays.
 */
function skinVertices({ position, normal }, boneIndices, boneWeights, matrices) {
    const count = position.length / 3;
    const outPos = new Float32Array(position.length);
    const outNormal = new Float32Array(normal.length);
    for (let v = 0; v < count; v++) {
        const x = position[v * 3], y = position[v * 3 + 1], z = position[v * 3 + 2];
        const nx = normal[v * 3], ny = normal[v * 3 + 1], nz = normal[v * 3 + 2];
        let px = 0, py = 0, pz = 0, qx = 0, qy = 0, qz = 0, total = 0;
        for (let k = 0; k < 4; k++) {
            const w = boneWeights[v * 4 + k] / 255;
            if (!w) continue;
            const m = matrices[boneIndices[v * 4 + k]];
            total += w;
            if (!m) {
                px += x * w; py += y * w; pz += z * w;
                qx += nx * w; qy += ny * w; qz += nz * w;
                continue;
            }
            px += (m[0] * x + m[1] * y + m[2] * z + m[3]) * w;
            py += (m[4] * x + m[5] * y + m[6] * z + m[7]) * w;
            pz += (m[8] * x + m[9] * y + m[10] * z + m[11]) * w;
            qx += (m[0] * nx + m[1] * ny + m[2] * nz) * w;
            qy += (m[4] * nx + m[5] * ny + m[6] * nz) * w;
            qz += (m[8] * nx + m[9] * ny + m[10] * nz) * w;
        }
        if (total <= 0) {
            px = x; py = y; pz = z; qx = nx; qy = ny; qz = nz;
        } else if (total < 1) {
            // rounding of the byte weights: the missing share stays in bind pose
            const rest = 1 - total;
            px += x * rest; py += y * rest; pz += z * rest;
            qx += nx * rest; qy += ny * rest; qz += nz * rest;
        }
        const len = Math.hypot(qx, qy, qz) || 1;
        outPos[v * 3] = px; outPos[v * 3 + 1] = py; outPos[v * 3 + 2] = pz;
        outNormal[v * 3] = qx / len; outNormal[v * 3 + 1] = qy / len; outNormal[v * 3 + 2] = qz / len;
    }
    return { position: outPos, normal: outNormal };
}

// Header fields of the animated transparency (MD20, version 264+): M2Color (color track + alpha track, 40 bytes),
// M2TextureWeight (one alpha track, 20 bytes) and the texture weight lookup a skin batch points into.
const TRANSPARENCY = { colors: 72, textureWeights: 88, weightCombos: 144 };
const COLOR_SIZE = 40;
const COLOR_ALPHA = 20;
const WEIGHT_SIZE = 20;
const NO_COLOR = 0xffff;

const readFixed16 = (buf, p) => (p + 2 <= buf.length ? Math.max(0, Math.min(1, buf.readInt16LE(p) / 32767)) : null);

/**
 * How opaque a skin batch is at the first frame of sequence `seq`: color alpha times texture weight, 0..1. A track
 * without keyframes for the sequence counts as 1, like a batch without a color. The client fades parts of a model in
 * and out this way (the loose seaweed of the Gloomlurker M2 sits at alpha 0 in "Stand"); the bind pose ignores it.
 */
function batchAlpha(md20, batch, seq, anim = null) {
    let alpha = 1;
    const colors = array(md20, TRANSPARENCY.colors);
    if (batch.color !== undefined && batch.color !== NO_COLOR && batch.color < colors.count) {
        const v = firstValue(md20, colors.offset + batch.color * COLOR_SIZE + COLOR_ALPHA, seq, anim, readFixed16);
        if (v !== null) alpha *= v;
    }
    const combos = array(md20, TRANSPARENCY.weightCombos);
    const weights = array(md20, TRANSPARENCY.textureWeights);
    if (batch.weightCombo !== undefined && batch.weightCombo < combos.count) {
        const w = md20.readUInt16LE(combos.offset + batch.weightCombo * 2);
        const v = w < weights.count ? firstValue(md20, weights.offset + w * WEIGHT_SIZE, seq, anim, readFixed16) : null;
        if (v !== null) alpha *= v;
    }
    return alpha;
}

/** Indices of the skin batches that are invisible (alpha 0) at the first frame of sequence `seq`. */
function hiddenBatches(md20, batches, seq, anim = null) {
    const hidden = new Set();
    batches.forEach((b, i) => {
        if (batchAlpha(md20, b, seq, anim) <= 0) hidden.add(i);
    });
    return hidden;
}

module.exports = {
    TRANSPARENCY,
    batchAlpha,
    hiddenBatches,
    STAND,
    SEQ_INLINE,
    SEQUENCE_SIZE,
    BONE_SIZE,
    unpackQuatComponent,
    unpackQuat,
    readSequences,
    pickStand,
    readBones,
    multiply,
    rotation,
    localMatrix,
    boneMatrices,
    skinVertices,
};
