// scripts/forever-models/attach.js: worn item choice, helm geosets, attachment transforms and the pose sequence.
const attach = require("../../../scripts/forever-models/attach");
const { SLOT } = require("../../../scripts/forever-models/humanoid");

const NE = { race: 4, sex: 0 };

describe("pickSequence", () => {
    const seqs = [{ id: 0, sub: 1 }, { id: 0, sub: 0 }, { id: 25, sub: 0 }, { id: 26, sub: 0 }];

    it("takes the first id of the order, lowest sub id", () => {
        expect(attach.pickSequence(seqs, attach.POSE_ORDER.ready)).toBe(2);
        expect(attach.pickSequence(seqs, attach.POSE_ORDER.stand)).toBe(1);
    });

    it("falls back along the order and returns -1 when nothing fits", () => {
        expect(attach.pickSequence([{ id: 4, sub: 0 }, { id: 0, sub: 0 }], attach.POSE_ORDER.ready)).toBe(1);
        expect(attach.pickSequence([{ id: 27, sub: 0 }], attach.POSE_ORDER.ready)).toBe(0);
        expect(attach.pickSequence([{ id: 4, sub: 0 }], attach.POSE_ORDER.ready)).toBe(-1);
    });
});

describe("item model choice", () => {
    const comps = new Map([
        [10, { RaceID: "4", GenderIndex: "0", PositionIndex: "-1" }],
        [11, { RaceID: "4", GenderIndex: "1", PositionIndex: "-1" }],
        [12, { RaceID: "0", GenderIndex: "2", PositionIndex: "-1" }],
        [20, { RaceID: "0", GenderIndex: "2", PositionIndex: "0" }],
        [21, { RaceID: "0", GenderIndex: "2", PositionIndex: "1" }],
    ]);

    it("checks race, gender and position only where the row sets them", () => {
        expect(attach.fits(comps.get(10), NE)).toBe(true);
        expect(attach.fits(comps.get(11), NE)).toBe(false);
        expect(attach.fits(comps.get(10), { race: 1, sex: 0 })).toBe(false);
        expect(attach.fits(comps.get(12), { race: 1, sex: 1 })).toBe(true);
        expect(attach.fits(comps.get(20), { ...NE, position: 1 })).toBe(false);
        expect(attach.fits(comps.get(20), NE)).toBe(true);
        expect(attach.fits(comps.get(10), { ...NE, position: 1 })).toBe(true);
    });

    it("ranks exact race and gender above any, a file without a row lowest", () => {
        expect(attach.rank(comps.get(10), NE)).toBe(3);
        expect(attach.rank(comps.get(12), NE)).toBe(1);
        expect(attach.rank(undefined, NE)).toBe(0);
    });

    it("picks the best fitting file of a resource", () => {
        const files = new Map([[7, [{ FileDataID: "12" }, { FileDataID: "11" }, { FileDataID: "10" }]], [8, [{ FileDataID: "11" }]], [9, [{ FileDataID: "99" }]]]);
        expect(attach.itemModelFdid(7, NE, files, comps)).toBe(10);
        expect(attach.itemModelFdid(7, { race: 1, sex: 1 }, files, comps)).toBe(12);
        expect(attach.itemModelFdid(8, NE, files, comps)).toBe(0);
        expect(attach.itemModelFdid(9, NE, files, comps)).toBe(99);
        expect(attach.itemModelFdid(0, NE, files, comps)).toBe(0);
        expect(attach.itemModelFdid(5, NE, files, comps)).toBe(0);
    });

    it("chooses the shoulder side by PositionIndex", () => {
        const files = new Map([[3, [{ FileDataID: "20" }, { FileDataID: "21" }]]]);
        expect(attach.itemModelFdid(3, { ...NE, position: attach.POSITION.LEFT }, files, comps)).toBe(20);
        expect(attach.itemModelFdid(3, { ...NE, position: attach.POSITION.RIGHT }, files, comps)).toBe(21);
    });

    it("prefers plain textures (UsageType 0)", () => {
        const tex = new Map([[4, [{ FileDataID: "30", UsageType: "1" }, { FileDataID: "31", UsageType: "0" }]], [6, [{ FileDataID: "32", UsageType: "2" }]]]);
        expect(attach.itemTextureFdid(4, NE, tex, new Map())).toBe(31);
        expect(attach.itemTextureFdid(6, NE, tex, new Map())).toBe(32);
        expect(attach.itemTextureFdid(0, NE, tex, new Map())).toBe(0);
    });
});

describe("itemAttachments", () => {
    const display = (m0, m1, t0, t1) => ({ ModelResourcesID_0: String(m0), ModelResourcesID_1: String(m1), ModelMaterialResourcesID_0: String(t0), ModelMaterialResourcesID_1: String(t1) });

    it("hangs helm, both shoulders and the belt buckle at their points", () => {
        const out = attach.itemAttachments([
            { slot: SLOT.HEAD, display: display(1, 0, 100, 0) },
            { slot: SLOT.SHOULDER, display: display(2, 3, 200, 300) },
            { slot: SLOT.BELT, display: display(4, 0, 400, 0) },
            { slot: SLOT.CAPE, display: display(5, 0, 500, 0) },
            { slot: SLOT.HEAD, display: null },
        ]);
        expect(out).toEqual([
            { slot: SLOT.HEAD, attachment: 11, position: null, resourceId: 1, materialId: 100 },
            { slot: SLOT.SHOULDER, attachment: 6, position: 0, resourceId: 2, materialId: 200 },
            { slot: SLOT.SHOULDER, attachment: 5, position: 1, resourceId: 3, materialId: 300 },
            { slot: SLOT.BELT, attachment: 53, position: null, resourceId: 4, materialId: 400 },
        ]);
    });

    it("reuses the left shoulder for the right one and the first material for a second helm part", () => {
        expect(attach.itemAttachments([{ slot: SLOT.SHOULDER, display: display(2, 0, 200, 0) }]).map((a) => [a.attachment, a.position, a.resourceId, a.materialId])).toEqual([[6, 0, 2, 200], [5, 1, 2, 200]]);
        expect(attach.itemAttachments([{ slot: SLOT.HEAD, display: display(1, 9, 100, 0) }]).map((a) => a.materialId)).toEqual([100, 100]);
    });
});

describe("helm geosets", () => {
    const rows = [
        { HelmetGeosetVisDataID: "249", RaceID: "4", HideGeosetGroup: "7" },
        { HelmetGeosetVisDataID: "249", RaceID: "4", HideGeosetGroup: "0" },
        { HelmetGeosetVisDataID: "249", RaceID: "1", HideGeosetGroup: "3" },
        { HelmetGeosetVisDataID: "369", RaceID: "4", HideGeosetGroup: "1" },
    ];
    const helm = { HelmetGeosetVis_0: "249", HelmetGeosetVis_1: "369" };

    it("reads the vis id of the sex and the rows of the race", () => {
        expect(attach.helmetHiddenGroups(helm, 4, 0, rows)).toEqual([0, 7]);
        expect(attach.helmetHiddenGroups(helm, 4, 1, rows)).toEqual([1]);
        expect(attach.helmetHiddenGroups(helm, 2, 0, rows)).toEqual([]);
        expect(attach.helmetHiddenGroups(null, 4, 0, rows)).toEqual([]);
        expect(attach.helmetHiddenGroups({ HelmetGeosetVis_0: "0" }, 4, 0, rows)).toEqual([]);
    });

    it("sets hidden groups back to their default when the model has it", () => {
        const geosets = new Set([0, 5, 101, 702, 1301]);
        expect([...attach.hideGroups(geosets, [0, 7], [0, 1, 5, 101, 701, 702, 1301])].sort((a, b) => a - b)).toEqual([0, 1, 101, 701, 1301]);
        expect([...attach.hideGroups(geosets, [7], [0, 5, 101, 702, 1301])].sort((a, b) => a - b)).toEqual([0, 5, 101, 1301]);
        expect(attach.hideGroups(geosets, [], [])).toBe(geosets);
    });
});

describe("attachment transforms", () => {
    const att = { id: 11, bone: 1, position: [1, 2, 3] };

    it("translates to the point without matrices and follows the bone with them", () => {
        expect(attach.attachmentMatrix(att, null)).toEqual([1, 0, 0, 1, 0, 1, 0, 2, 0, 0, 1, 3, 0, 0, 0, 1]);
        // Bone 1: 90 degrees about Z plus a shift of 10 along X.
        const rot = [0, -1, 0, 10, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
        const m = attach.attachmentMatrix(att, [null, rot]);
        const { position } = attach.transformVertices({ position: new Float32Array([0, 0, 0]), normal: new Float32Array([1, 0, 0]) }, m);
        expect(Array.from(position)).toEqual([8, 1, 3]);
    });

    it("moves positions and only rotates normals", () => {
        const m = [0, -1, 0, 5, 1, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 1];
        const out = attach.transformVertices({ position: new Float32Array([1, 0, 1]), normal: new Float32Array([0, 0, 1]) }, m);
        expect(Array.from(out.position)).toEqual([5, 1, 2]);
        expect(Array.from(out.normal)).toEqual([0, 0, 1]);
    });
});
