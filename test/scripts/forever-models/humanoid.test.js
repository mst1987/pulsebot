// scripts/forever-models/humanoid.js: geosets and textures of a humanoid NPC from the client tables (rows as wago CSV
// objects; the real tables are not part of the suite).
const humanoid = require("../../../scripts/forever-models/humanoid");

const { SLOT, groupBy, byId, materialFdid, chosenElements, wantedGeosets, itemGeosets, wearsRobe, layerMaterials, humanoidOf } = humanoid;

describe("groupBy, byId and materialFdid", () => {
    const files = groupBy(
        [
            { MaterialResourcesID: "7", FileDataID: "70", UsageType: "1" },
            { MaterialResourcesID: "7", FileDataID: "71", UsageType: "0" },
            { MaterialResourcesID: "8", FileDataID: "80", UsageType: "2" },
        ],
        "MaterialResourcesID",
    );

    it("prefers the plain texture, else the first file, else 0", () => {
        expect(materialFdid(7, files)).toBe(71);
        expect(materialFdid(8, files)).toBe(80);
        expect(materialFdid(9, files)).toBe(0);
    });

    it("indexes rows by id", () => {
        expect(byId([{ ID: "3", x: 1 }]).get(3)).toEqual({ ID: "3", x: 1 });
    });
});

describe("chosenElements", () => {
    const elements = groupBy(
        [
            { ID: "1", ChrCustomizationChoiceID: "10", RelatedChrCustomizationChoiceID: "0" },
            { ID: "2", ChrCustomizationChoiceID: "10", RelatedChrCustomizationChoiceID: "20" },
            { ID: "3", ChrCustomizationChoiceID: "10", RelatedChrCustomizationChoiceID: "21" },
            { ID: "4", ChrCustomizationChoiceID: "20", RelatedChrCustomizationChoiceID: "0" },
        ],
        "ChrCustomizationChoiceID",
    );

    it("keeps an element bound to another choice only when that choice is taken", () => {
        expect(chosenElements([10, 20], elements).map((e) => e.ID)).toEqual(["1", "2", "4"]);
        expect(chosenElements([10], elements).map((e) => e.ID)).toEqual(["1"]);
    });
});

describe("wantedGeosets", () => {
    const sections = [0, 1, 2, 3, 401, 402, 501, 502, 701, 702, 1301, 1302, 3401];

    it("starts with the body, the first hair style and the first variant of every group", () => {
        expect([...wantedGeosets(sections)].sort((a, b) => a - b)).toEqual([0, 1, 401, 501, 701, 1301, 3401]);
    });

    it("applies the customization, hides groups with id 0 and lets the items win", () => {
        const custom = [
            { type: 0, id: 3 },
            { type: 7, id: 2 },
            { type: 34, id: 0 },
        ];
        const items = [
            { group: 4, value: 1 },
            { group: 13, value: 0 },
            { group: 7, value: 0 },
        ];
        expect([...wantedGeosets(sections, custom, items)].sort((a, b) => a - b)).toEqual([0, 3, 402, 501, 702, 1301]);
    });
});

describe("itemGeosets", () => {
    it("maps the geoset groups of each slot, the chest last so its robe wins over the trousers", () => {
        const items = [
            { slot: SLOT.CHEST, display: { GeosetGroup_0: "1", GeosetGroup_1: "0", GeosetGroup_2: "1", GeosetGroup_3: "0" } },
            { slot: SLOT.LEGS, display: { GeosetGroup_0: "2", GeosetGroup_1: "0", GeosetGroup_2: "0" } },
            { slot: SLOT.HEAD, display: { GeosetGroup_0: "5" } },
            { slot: SLOT.BELT, display: null },
        ];
        const out = itemGeosets(items);
        expect(out).toEqual([
            { group: 11, value: 2 },
            { group: 9, value: 0 },
            { group: 13, value: 0 },
            { group: 8, value: 1 },
            { group: 10, value: 0 },
            { group: 13, value: 1 },
            { group: 22, value: 0 },
        ]);
        expect([...wantedGeosets([0, 801, 802, 1101, 1103, 1301, 1302], [], out)].sort((a, b) => a - b)).toEqual([0, 802, 1103, 1302]);
    });
});

describe("wearsRobe", () => {
    it("is true only when group 13 gets a value (robe 1302), not for trousers or other groups", () => {
        expect(wearsRobe([{ group: 13, value: 1 }])).toBe(true);
        expect(wearsRobe([{ group: 13, value: 0 }, { group: 11, value: 2 }])).toBe(false);
        expect(wearsRobe([])).toBe(false);
    });
});

describe("layerMaterials", () => {
    const layers = [
        { CharComponentTextureLayoutsID: "109", TextureType: "1", Layer: "0", ChrModelTextureTargetID_0: "1" },
        { CharComponentTextureLayoutsID: "109", TextureType: "6", Layer: "1", ChrModelTextureTargetID_0: "11" },
        { CharComponentTextureLayoutsID: "109", TextureType: "6", Layer: "0", ChrModelTextureTargetID_0: "10" },
        { CharComponentTextureLayoutsID: "109", TextureType: "19", Layer: "0", ChrModelTextureTargetID_0: "25" },
        { CharComponentTextureLayoutsID: "110", TextureType: "6", Layer: "0", ChrModelTextureTargetID_0: "12" },
    ];

    it("takes the base layer of each type except the body and only chosen targets", () => {
        const targets = new Map([
            [1, 100],
            [10, 110],
            [11, 111],
            [12, 112],
        ]);
        expect(layerMaterials(109, layers, targets)).toEqual({ 6: 110 });
    });
});

function tables() {
    return {
        CreatureDisplayInfoExtra: [{ ID: "500", DisplayRaceID: "4", DisplaySexID: "0", BakeMaterialResourcesID: "900", HDBakeMaterialResourcesID: "901" }],
        ChrRaceXChrModel: [
            { ChrRacesID: "4", Sex: "0", ChrModelID: "7" },
            { ChrRacesID: "4", Sex: "1", ChrModelID: "8" },
        ],
        ChrModel: [
            { ID: "7", CharComponentTextureLayoutID: "109" },
            { ID: "8", CharComponentTextureLayoutID: "110" },
        ],
        CreatureDisplayInfoOption: [
            { CreatureDisplayInfoExtraID: "500", ChrCustomizationChoiceID: "40" },
            { CreatureDisplayInfoExtraID: "500", ChrCustomizationChoiceID: "41" },
            { CreatureDisplayInfoExtraID: "501", ChrCustomizationChoiceID: "42" },
        ],
        ChrCustomizationElement: [
            { ChrCustomizationChoiceID: "40", RelatedChrCustomizationChoiceID: "0", ChrCustomizationGeosetID: "60", ChrCustomizationMaterialID: "0" },
            { ChrCustomizationChoiceID: "41", RelatedChrCustomizationChoiceID: "0", ChrCustomizationGeosetID: "0", ChrCustomizationMaterialID: "70" },
            { ChrCustomizationChoiceID: "41", RelatedChrCustomizationChoiceID: "42", ChrCustomizationGeosetID: "0", ChrCustomizationMaterialID: "71" },
        ],
        ChrCustomizationGeoset: [{ ID: "60", GeosetType: "0", GeosetID: "6" }],
        ChrCustomizationMaterial: [
            { ID: "70", ChrModelTextureTargetID: "10", MaterialResourcesID: "910" },
            { ID: "71", ChrModelTextureTargetID: "10", MaterialResourcesID: "911" },
        ],
        ChrModelTextureLayer: [{ CharComponentTextureLayoutsID: "109", TextureType: "6", Layer: "0", ChrModelTextureTargetID_0: "10" }],
        TextureFileData: [
            { MaterialResourcesID: "900", FileDataID: "9000", UsageType: "0" },
            { MaterialResourcesID: "901", FileDataID: "9010", UsageType: "0" },
            { MaterialResourcesID: "910", FileDataID: "9100", UsageType: "0" },
            { MaterialResourcesID: "920", FileDataID: "9200", UsageType: "0" },
        ],
        NPCModelItemSlotDisplayInfo: [
            { NpcModelID: "500", ItemSlot: String(SLOT.LEGS), ItemDisplayInfoID: "800" },
            { NpcModelID: "500", ItemSlot: String(SLOT.CAPE), ItemDisplayInfoID: "801" },
            { NpcModelID: "500", ItemSlot: String(SLOT.SHOULDER), ItemDisplayInfoID: "802" },
            { NpcModelID: "500", ItemSlot: String(SLOT.HANDS), ItemDisplayInfoID: "999" },
        ],
        ItemDisplayInfo: [
            { ID: "800", GeosetGroup_0: "1", GeosetGroup_1: "0", GeosetGroup_2: "0", ModelResourcesID_0: "0", ModelResourcesID_1: "0", ModelMaterialResourcesID_0: "0" },
            { ID: "801", GeosetGroup_0: "2", ModelResourcesID_0: "0", ModelResourcesID_1: "0", ModelMaterialResourcesID_0: "920" },
            { ID: "802", ModelResourcesID_0: "5084", ModelResourcesID_1: "5085", ModelMaterialResourcesID_0: "0" },
        ],
    };
}

describe("humanoidOf", () => {
    it("returns null without the extra row", () => {
        expect(humanoidOf(1, tables())).toBeNull();
    });

    it("collects race, layout, textures, geosets and items of the NPC", () => {
        const npc = humanoidOf(500, tables());
        expect(npc).toMatchObject({ extraId: 500, race: 4, sex: 0, layoutId: 109 });
        // HD bake for the body, the chosen hair colour (not the one bound to choice 42), the cape's material
        expect(npc.textures).toEqual({ 1: 9010, 2: 9200, 6: 9100 });
        expect([...npc.geosets([0, 1, 6, 1101, 1102, 1501, 1503])].sort((a, b) => a - b)).toEqual([0, 6, 1102, 1503]);
        expect(npc.robe).toBe(false);
        expect(npc.items).toEqual([
            { slot: SLOT.LEGS, displayId: 800, modelResources: [0, 0] },
            { slot: SLOT.CAPE, displayId: 801, modelResources: [0, 0] },
            { slot: SLOT.SHOULDER, displayId: 802, modelResources: [5084, 5085] },
            { slot: SLOT.HANDS, displayId: 999, modelResources: [0, 0] },
        ]);
    });

    it("flags a robe from the legs' third geoset group", () => {
        const t = tables();
        t.ItemDisplayInfo[0].GeosetGroup_2 = "1";
        expect(humanoidOf(500, t).robe).toBe(true);
    });

    it("falls back to the old bake when the HD bake has no file", () => {
        const t = tables();
        t.CreatureDisplayInfoExtra[0].HDBakeMaterialResourcesID = "0";
        expect(humanoidOf(500, t).textures[1]).toBe(9000);
    });
});
