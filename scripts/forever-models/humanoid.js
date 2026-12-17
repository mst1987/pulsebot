// Humanoid NPCs (night elves and other character models): the NPC is a player-race body plus a baked texture,
// customization choices and item geosets. CreatureDisplayInfo.ExtendedDisplayInfoID -> CreatureDisplayInfoExtra
// (race, sex, baked body texture) -> CreatureDisplayInfoOption (customization choices: hair style and colour, ears,
// eyebrows, beard) and NPCModelItemSlotDisplayInfo (worn items: their geoset groups and the cape texture).
// Everything here is pure: the rows come in as parsed CSV objects, out comes what build.js draws.
// Background and limits: docs/raidplan/models.md, "Humanoid NPCs".

// The wago CSVs this module reads, next to CreatureDisplayInfo and CreatureModelData.
const TABLES = [
    "CreatureDisplayInfoExtra",
    "CreatureDisplayInfoOption",
    "ChrCustomizationElement",
    "ChrCustomizationGeoset",
    "ChrCustomizationMaterial",
    "ChrModelTextureLayer",
    "ChrModel",
    "ChrRaceXChrModel",
    "TextureFileData",
    "NPCModelItemSlotDisplayInfo",
    "ItemDisplayInfo",
];

// NPCModelItemSlotDisplayInfo.ItemSlot: the old NPCItemDisplay order of CreatureDisplayInfoExtra.
const SLOT = { HEAD: 0, SHOULDER: 1, SHIRT: 2, CHEST: 3, BELT: 4, LEGS: 5, FEET: 6, WRIST: 7, HANDS: 8, TABARD: 9, CAPE: 10 };

// ItemDisplayInfo.GeosetGroup_<i> of an item in a slot -> character geoset group (wowdev "Character geosets",
// "ItemDisplayInfo"): the item picks variant 1 + value of that group. Shoulders, helmets and weapons are attached
// models and have no geoset group here.
const ITEM_GEOSETS = {
    [SLOT.SHIRT]: [8, 10],
    [SLOT.CHEST]: [8, 10, 13, 22],
    [SLOT.BELT]: [18],
    [SLOT.LEGS]: [11, 9, 13],
    [SLOT.FEET]: [5, 20],
    [SLOT.HANDS]: [4, 23],
    [SLOT.TABARD]: [12],
    [SLOT.CAPE]: [15],
};
// Later slots win a shared group: the chest's robe (13) and sleeves (8) over the legs' trousers and the shirt.
const ITEM_ORDER = [SLOT.SHIRT, SLOT.LEGS, SLOT.FEET, SLOT.HANDS, SLOT.BELT, SLOT.TABARD, SLOT.CAPE, SLOT.CHEST];

// M2 texture types of character models: 1 = body (the NPC's baked texture), 2 = cape. Every other type (6 hair,
// 19 eyes, 10 and others) is filled from the customization material of the matching ChrModelTextureLayer.
const BODY = 1;
const CAPE = 2;

const num = (v) => Number(v) || 0;

/** `key -> [rows]` of CSV objects. */
function groupBy(rows, key) {
    const out = new Map();
    for (const row of rows) {
        const k = num(row[key]);
        if (!out.has(k)) out.set(k, []);
        out.get(k).push(row);
    }
    return out;
}

/** `id -> row` of CSV objects. */
function byId(rows) {
    return new Map(rows.map((row) => [num(row.ID), row]));
}

/** FileDataID of a material resource: the plain texture (UsageType 0) if there is one, else the first. */
function materialFdid(materialId, textureFiles) {
    const rows = textureFiles.get(materialId) || [];
    const plain = rows.find((r) => num(r.UsageType) === 0) || rows[0];
    return plain ? num(plain.FileDataID) : 0;
}

/**
 * The elements of the NPC's customization choices that apply: an element bound to another choice
 * (RelatedChrCustomizationChoiceID, e.g. the hair texture for one hair colour) only counts when that choice is taken.
 */
function chosenElements(choiceIds, elementsByChoice) {
    const chosen = new Set(choiceIds);
    const out = [];
    for (const id of choiceIds) {
        for (const el of elementsByChoice.get(id) || []) {
            const related = num(el.RelatedChrCustomizationChoiceID);
            if (!related || chosen.has(related)) out.push(el);
        }
    }
    return out;
}

/**
 * Geosets to draw: one variant per group. Start: group 0 = body (0) + hair style 1, every other group its first
 * variant (G*100+1, absent in the model = nothing). Then the customization geosets (GeosetType/GeosetID, ID 0 = hide
 * the group), then the items (variant 1 + GeosetGroup value, only where the value is set). Returns a Set of section ids.
 */
function wantedGeosets(sectionIds, custom = [], items = []) {
    const groups = new Map();
    for (const id of sectionIds) {
        const group = Math.floor(id / 100);
        if (id !== 0 && !groups.has(group)) groups.set(group, 1);
    }
    for (const { type, id } of custom) groups.set(type, id);
    for (const { group, value } of items) if (value > 0) groups.set(group, 1 + value);
    const out = new Set([0]);
    for (const [group, variant] of groups) if (variant > 0) out.add(group * 100 + variant);
    return out;
}

/** Item geoset overrides in slot order: `[{ group, value }]` from `[{ slot, display }]` (display = ItemDisplayInfo row). */
function itemGeosets(items) {
    const out = [];
    for (const slot of ITEM_ORDER) {
        for (const { slot: s, display } of items) {
            if (s !== slot || !display) continue;
            ITEM_GEOSETS[slot].forEach((group, i) => out.push({ group, value: num(display[`GeosetGroup_${i}`]) }));
        }
    }
    return out;
}

// Geoset group 13 = trousers (1301) or robe (1302, variant 1 + value 1). A long robe is weighted to both legs and
// stretches into a wide skirt in the spread-legged combat stance (contact sheet 2026-12-17), so robed NPCs keep "Stand".
const ROBE_GROUP = 13;

/** True when the item geosets (itemGeosets) put a robe on the character. */
function wearsRobe(itemGeo) {
    return itemGeo.some((g) => g.group === ROBE_GROUP && g.value > 0);
}

/**
 * Texture per M2 texture type from the customization materials: for each type of the model's texture layout the base
 * layer (lowest Layer) names a texture target, the chosen material for that target names the texture. Type 1 (body)
 * is left out: the NPC brings its baked texture for it. Returns `{ [type]: materialResourcesId }`.
 */
function layerMaterials(layoutId, layers, targets) {
    const base = new Map();
    for (const l of layers) {
        if (num(l.CharComponentTextureLayoutsID) !== layoutId) continue;
        const type = num(l.TextureType);
        if (type === BODY) continue;
        if (!base.has(type) || num(l.Layer) < num(base.get(type).Layer)) base.set(type, l);
    }
    const out = {};
    for (const [type, l] of base) {
        const material = targets.get(num(l.ChrModelTextureTargetID_0));
        if (material) out[type] = material;
    }
    return out;
}

/**
 * Everything build.js needs for a humanoid display: `{ extraId, race, sex, layoutId, geosets: (sectionIds) => Set,
 * textures: { [type]: fdid }, items: [{ slot, displayId, modelResources: [id, id] }] }`, or null when the extra row
 * is missing. `t` holds the parsed CSV rows of TABLES by name.
 */
function humanoidOf(extraId, t) {
    const extra = t.CreatureDisplayInfoExtra.find((r) => num(r.ID) === extraId);
    if (!extra) return null;
    const race = num(extra.DisplayRaceID);
    const sex = num(extra.DisplaySexID);
    const textureFiles = groupBy(t.TextureFileData, "MaterialResourcesID");

    const raceModel = t.ChrRaceXChrModel.find((r) => num(r.ChrRacesID) === race && num(r.Sex) === sex);
    const chrModel = raceModel ? t.ChrModel.find((r) => num(r.ID) === num(raceModel.ChrModelID)) : null;
    const layoutId = chrModel ? num(chrModel.CharComponentTextureLayoutID) : 0;

    const choiceIds = t.CreatureDisplayInfoOption.filter((r) => num(r.CreatureDisplayInfoExtraID) === extraId).map((r) => num(r.ChrCustomizationChoiceID));
    const elements = chosenElements(choiceIds, groupBy(t.ChrCustomizationElement, "ChrCustomizationChoiceID"));
    const geosetRows = byId(t.ChrCustomizationGeoset);
    const materialRows = byId(t.ChrCustomizationMaterial);
    const custom = [];
    const targets = new Map();
    for (const el of elements) {
        const geo = geosetRows.get(num(el.ChrCustomizationGeosetID));
        if (geo) custom.push({ type: num(geo.GeosetType), id: num(geo.GeosetID) });
        const mat = materialRows.get(num(el.ChrCustomizationMaterialID));
        if (mat) targets.set(num(mat.ChrModelTextureTargetID), num(mat.MaterialResourcesID));
    }

    const displays = byId(t.ItemDisplayInfo);
    const items = t.NPCModelItemSlotDisplayInfo.filter((r) => num(r.NpcModelID) === extraId).map((r) => ({ slot: num(r.ItemSlot), display: displays.get(num(r.ItemDisplayInfoID)) || null, displayId: num(r.ItemDisplayInfoID) }));
    const itemGeo = itemGeosets(items);

    const textures = {};
    for (const [type, material] of Object.entries(layerMaterials(layoutId, t.ChrModelTextureLayer, targets))) {
        const fdid = materialFdid(material, textureFiles);
        if (fdid) textures[type] = fdid;
    }
    // HD bake first: the current character models are laid out for it (512x256); the old bake (256x256) is the fallback.
    const body = materialFdid(num(extra.HDBakeMaterialResourcesID), textureFiles) || materialFdid(num(extra.BakeMaterialResourcesID), textureFiles);
    if (body) textures[BODY] = body;
    const cape = items.find((i) => i.slot === SLOT.CAPE && i.display);
    const capeFdid = cape ? materialFdid(num(cape.display.ModelMaterialResourcesID_0), textureFiles) : 0;
    if (capeFdid) textures[CAPE] = capeFdid;

    return {
        extraId,
        race,
        sex,
        layoutId,
        geosets: (sectionIds) => wantedGeosets(sectionIds, custom, itemGeo),
        textures,
        robe: wearsRobe(itemGeo),
        items: items.map(({ slot, displayId, display }) => ({ slot, displayId, modelResources: display ? [num(display.ModelResourcesID_0), num(display.ModelResourcesID_1)] : [0, 0] })),
    };
}

module.exports = { TABLES, SLOT, ITEM_GEOSETS, ITEM_ORDER, groupBy, byId, materialFdid, chosenElements, wantedGeosets, itemGeosets, wearsRobe, layerMaterials, humanoidOf };
