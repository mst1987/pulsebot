// Worn item models of humanoid NPCs (helm, shoulders, belt buckle) and the combat pose. An item in
// NPCModelItemSlotDisplayInfo names an ItemDisplayInfo row; its ModelResourcesID_<n> lists one M2 per race and sex
// (ModelFileData + ComponentModelFileData), its ModelMaterialResourcesID_<n> the texture (TextureFileData +
// ComponentTextureFileData). The M2 hangs at an attachment point of the character model; a helm hides geoset groups
// (hair, ears) through HelmetGeosetData. Everything here is pure: rows in, choices out. build.js reads the files.
// Background and limits: docs/raidplan/models.md, "Worn items and combat pose".

const { SLOT } = require("./humanoid");
const { multiply } = require("./pose");

// The wago CSVs this module reads in addition to humanoid.TABLES.
const TABLES = ["ModelFileData", "ComponentModelFileData", "ComponentTextureFileData", "HelmetGeosetData"];

// M2Attachment ids (wowdev "M2#Attachments").
const ATTACH = { HAND_RIGHT: 1, HAND_LEFT: 2, SHOULDER_RIGHT: 5, SHOULDER_LEFT: 6, HELM: 11, BELT_BUCKLE: 53 };

// ComponentModelFileData.PositionIndex of the two shoulder models: 0 = left, 1 = right. Measured on 79 shoulder M2s of
// the client: 77 PositionIndex 0 models lie at +Y on average, the side of attachment 6 (ShoulderLeft; X front, Z up).
const POSITION = { LEFT: 0, RIGHT: 1 };

// AnimationData ids (wowdev "M2/AnimationList"; AnimationData.Fallback: 25 -> 0, 26/27 -> 25).
const ANIM = { STAND: 0, READY_UNARMED: 25, READY_1H: 26, READY_2H: 27, READY_2HL: 28 };

// Order in which a pose sequence is picked. Ready: the combat stance without a weapon (the client data names no
// weapons for these NPCs, see docs), then Stand. Stand: Stand, then the ready stances (#1191).
const POSE_ORDER = {
    ready: [ANIM.READY_UNARMED, ANIM.STAND, ANIM.READY_1H, ANIM.READY_2H, ANIM.READY_2HL],
    stand: [ANIM.STAND, ANIM.READY_UNARMED, ANIM.READY_1H, ANIM.READY_2H, ANIM.READY_2HL],
};

const num = (v) => Number(v) || 0;

/** Index of the sequence to pose from: the first id of `order` that the model has, lowest sub id; -1 = none. */
function pickSequence(sequences, order) {
    for (const id of order) {
        let best = -1;
        sequences.forEach((s, i) => {
            if (s.id === id && (best < 0 || s.sub < sequences[best].sub)) best = i;
        });
        if (best >= 0) return best;
    }
    return -1;
}

/**
 * Whether a component row fits the character: race 0 and gender index 2 or 3 mean "any"; a PositionIndex is only
 * checked when `position` is given and the row sets one (>= 0).
 */
function fits(comp, { race, sex, position = null }) {
    const r = num(comp.RaceID);
    const g = num(comp.GenderIndex);
    if (r !== 0 && r !== race) return false;
    if (g < 2 && g !== sex) return false;
    const p = Number(comp.PositionIndex);
    if (position !== null && Number.isFinite(p) && p >= 0 && p !== position) return false;
    return true;
}

/** Rank of a fitting component row: exact race and exact gender before "any". A file without a row ranks lowest. */
function rank(comp, { race, sex }) {
    if (!comp) return 0;
    return (num(comp.RaceID) === race ? 2 : 1) + (num(comp.GenderIndex) === sex ? 1 : 0);
}

/**
 * The best file of `fdids` for the character: fitting component rows by rank, a file without a row only when no row
 * fits better. `components` maps FileDataID -> component row. Returns 0 when nothing fits.
 */
function bestFile(fdids, components, who) {
    let best = 0;
    let bestRank = -1;
    for (const fdid of fdids) {
        const comp = components.get(fdid);
        if (comp && !fits(comp, who)) continue;
        const r = rank(comp, who);
        if (r > bestRank) {
            best = fdid;
            bestRank = r;
        }
    }
    return best;
}

/** M2 FileDataID of model resource `resourceId` for `who` (`{ race, sex, position? }`); 0 = none fits. */
function itemModelFdid(resourceId, who, modelFiles, components) {
    if (!resourceId) return 0;
    const fdids = (modelFiles.get(resourceId) || []).map((r) => num(r.FileDataID));
    return bestFile(fdids, components, who);
}

/** Texture FileDataID of material resource `materialId` for `who`; plain textures (UsageType 0) first. */
function itemTextureFdid(materialId, who, textureFiles, components) {
    if (!materialId) return 0;
    const rows = textureFiles.get(materialId) || [];
    const plain = rows.filter((r) => num(r.UsageType) === 0);
    return bestFile((plain.length ? plain : rows).map((r) => num(r.FileDataID)), components, who);
}

/**
 * The item models to hang on the character: `[{ slot, attachment, position, resourceId, materialId }]`. Helm: both
 * resources at the head (11). Shoulders: resource 0 left (6), resource 1 right (5), the left one again when the right
 * is empty. Belt: the buckle (53). Capes are geosets plus texture (humanoid.js), other slots have no model.
 * `items` = `[{ slot, display }]` with display = ItemDisplayInfo row.
 */
function itemAttachments(items) {
    const out = [];
    for (const { slot, display } of items) {
        if (!display) continue;
        const res = [num(display.ModelResourcesID_0), num(display.ModelResourcesID_1)];
        const mat = [num(display.ModelMaterialResourcesID_0), num(display.ModelMaterialResourcesID_1)];
        if (slot === SLOT.HEAD) {
            res.forEach((r, i) => r && out.push({ slot, attachment: ATTACH.HELM, position: null, resourceId: r, materialId: mat[i] || mat[0] }));
        } else if (slot === SLOT.SHOULDER) {
            if (res[0]) out.push({ slot, attachment: ATTACH.SHOULDER_LEFT, position: POSITION.LEFT, resourceId: res[0], materialId: mat[0] });
            const right = res[1] || res[0];
            if (right) out.push({ slot, attachment: ATTACH.SHOULDER_RIGHT, position: POSITION.RIGHT, resourceId: right, materialId: res[1] ? mat[1] || mat[0] : mat[0] });
        } else if (slot === SLOT.BELT && res[0]) {
            out.push({ slot, attachment: ATTACH.BELT_BUCKLE, position: null, resourceId: res[0], materialId: mat[0] });
        }
    }
    return out;
}

/**
 * Geoset groups the helm hides for this race and sex: ItemDisplayInfo.HelmetGeosetVis_0 (male) / _1 (female) ->
 * HelmetGeosetData rows of that vis id and race -> HideGeosetGroup. `helm` is the ItemDisplayInfo row or null.
 */
function helmetHiddenGroups(helm, race, sex, rows) {
    if (!helm) return [];
    const vis = num(helm[`HelmetGeosetVis_${sex === 1 ? 1 : 0}`]);
    if (!vis) return [];
    const out = new Set();
    for (const r of rows) if (num(r.HelmetGeosetVisDataID) === vis && num(r.RaceID) === race) out.add(num(r.HideGeosetGroup));
    return [...out].sort((a, b) => a - b);
}

/**
 * Geosets with the helm's hidden groups set back to their default: group 0 (hair) to 1, group G to G*100+1 when the
 * model has it, otherwise the group is left out (wowdev "DB/HelmetGeosetData": the group falls back to its default).
 */
function hideGroups(geosets, groups, sectionIds) {
    if (!groups.length) return geosets;
    const have = new Set(sectionIds);
    const hidden = new Set(groups);
    const out = new Set();
    for (const id of geosets) if (id === 0 || !hidden.has(Math.floor(id / 100))) out.add(id);
    for (const g of hidden) {
        const fallback = g === 0 ? 1 : g * 100 + 1;
        if (have.has(fallback)) out.add(fallback);
    }
    return out;
}

/** Transform of an attachment in the posed model: bone matrix x translation to the attachment position. */
function attachmentMatrix(attachment, matrices) {
    const [x, y, z] = attachment.position;
    const t = [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z, 0, 0, 0, 1];
    const bone = matrices ? matrices[attachment.bone] : null;
    return bone ? multiply(bone, t) : t;
}

/** Applies a 4x4 matrix (row-major) to positions and (rotation only, renormalized) normals. */
function transformVertices({ position, normal }, m) {
    const outPos = new Float32Array(position.length);
    const outNormal = new Float32Array(normal.length);
    for (let i = 0; i < position.length; i += 3) {
        const x = position[i], y = position[i + 1], z = position[i + 2];
        outPos[i] = m[0] * x + m[1] * y + m[2] * z + m[3];
        outPos[i + 1] = m[4] * x + m[5] * y + m[6] * z + m[7];
        outPos[i + 2] = m[8] * x + m[9] * y + m[10] * z + m[11];
        const nx = normal[i], ny = normal[i + 1], nz = normal[i + 2];
        const qx = m[0] * nx + m[1] * ny + m[2] * nz;
        const qy = m[4] * nx + m[5] * ny + m[6] * nz;
        const qz = m[8] * nx + m[9] * ny + m[10] * nz;
        const len = Math.hypot(qx, qy, qz) || 1;
        outNormal[i] = qx / len;
        outNormal[i + 1] = qy / len;
        outNormal[i + 2] = qz / len;
    }
    return { position: outPos, normal: outNormal };
}

module.exports = { TABLES, ATTACH, POSITION, ANIM, POSE_ORDER, pickSequence, fits, rank, bestFile, itemModelFdid, itemTextureFdid, itemAttachments, helmetHiddenGroups, hideGroups, attachmentMatrix, transformVertices };
