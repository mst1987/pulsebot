// Export and import of one raid plan section (src/services/raidplan/raidplanSectionExport.js): players never travel,
// the file is checked like a save, catalog references follow the target's game version.
const exp = require("../../../src/services/raidplan/raidplanSectionExport");
const store = require("../../../src/stores/raidplan/raidplanStore");

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
const sniff = store.sniffImage;
const meta = { gameVersion: "tbc", instanceId: "bt", bossKey: "supremus", bossName: "Supremus" };
const catalog = { mobs: [{ id: "d:flame" }], spells: [{ id: "d:taunt" }] };
const target = { gameVersion: "tbc", bossKey: "supremus", bossKeys: ["supremus", "najentus"] };

function sampleBoard() {
    return {
        tokens: [{ userId: "u1", x: 0.1, y: 0.2 }, { userId: "u2", x: 0.3, y: 0.3 }, { userId: "u9", x: 0.5, y: 0.5 }],
        slots: [{ id: "s1", kind: "tank", n: 1, label: "", x: 0.4, y: 0.4, userId: "u3" }],
        zones: [{ id: "z1", shape: "rect", type: "danger", x: 0.1, y: 0.1, w: 0.2, h: 0.2 }],
        texts: [{ id: "t1", text: "Hier", x: 0.4, y: 0.4 }],
        icons: [{ id: "f1", iconKey: "enemy", label: "", x: 0.5, y: 0.5, size: 48, rotation: 0, mobId: "d:flame" }],
        mobs: [{ id: "d:flame", name: "Flamme", icon: "" }, { id: "b:supremus", name: "Supremus", icon: "" }, { id: "d:f-forever", name: "Fremd", icon: "" }],
        targets: [{ id: "tg", title: "MT", userIds: ["u1"] }],
        roles: { u2: "ranged" },
        assignments: [{
            id: "r1", type: "tank", title: "", assignees: ["user:u1", "user:u3", "user:u9", "role:healer"],
            targets: [{ kind: "mob", ref: "d:flame", name: "Flamme", icon: "" }, { kind: "player", ref: "u2" }, { kind: "player", ref: "u9" }],
            picks: { u1: "x" },
        }],
        steps: [{ id: "st1", sentence: "Pull", participants: ["user:u1", "user:u9", "group:1"] }],
        scenes: [{ id: "sc1", title: "Lauf", frames: [{ id: "f1", at: 0, changes: [
            { obj: "token:u1", x: 0.9, y: 0.9 }, { obj: "token:u9", x: 0.2, y: 0.2 }, { obj: "zone:z1", opacity: 0.5 },
        ] }] }],
        notes: "Taktik",
    };
}
const roster = [{ userId: "u1", role: "tank" }, { userId: "u2", role: "healer" }, { userId: "u3", role: "tank" }];

describe("buildExport", () => {
    it("writes the header and keeps board objects, the tactic and the animations", () => {
        const r = exp.buildExport({ board: sampleBoard(), roster, meta, now: Date.UTC(2026, 11, 16) });
        expect(r.file).toMatchObject({ format: "eventhelper-raidplan-section", v: 1, ...meta, exportedAt: "2026-12-16T00:00:00.000Z", map: null });
        expect(r.file.board.zones).toHaveLength(1);
        expect(r.file.board.texts[0].text).toBe("Hier");
        expect(r.file.board.notes).toBe("Taktik");
        expect(r.file.board.steps[0].sentence).toBe("Pull");
        expect(r.file.board.scenes).toHaveLength(1);
    });

    it("carries no player: tokens become role slots, user references follow them or go", () => {
        const { file, players } = exp.buildExport({ board: sampleBoard(), roster, meta });
        const b = file.board;
        const text = JSON.stringify(b);
        for (const uid of ["u1", "u2", "u3", "u9"]) expect(text).not.toContain(`"${uid}"`);
        expect(b.tokens).toEqual([]);
        expect(b.roles).toEqual({});
        expect(b.targets[0].userIds).toEqual([]);
        expect(players).toEqual({ converted: 2, dropped: 1 });
        // u3 stood in tank slot 1, u1 (tank) becomes tank 2, u2 (flex ranged) becomes ranged 1
        expect(b.slots.map((s) => [s.kind, s.n, s.userId || ""])).toEqual([["tank", 1, ""], ["tank", 2, ""], ["ranged", 1, ""]]);
        const row = b.assignments[0];
        expect(row.assignees).toEqual(["slot:tank:2", "slot:tank:1", "role:healer"]);
        expect(row.targets).toEqual([expect.objectContaining({ kind: "mob", ref: "d:flame" }), { kind: "slot", ref: "ranged:1" }]);
        expect(b.steps[0].participants).toEqual(["slot:tank:2", "group:1"]);
        const tankSlot = b.slots.find((s) => s.kind === "tank" && s.n === 2);
        expect(b.scenes[0].frames[0].changes.map((c) => c.obj)).toEqual([`slot:${tankSlot.id}`, "zone:z1"]);
    });

    it("embeds an own map and names a shipped one; a too big own map is left out", () => {
        const own = exp.buildExport({ board: {}, meta, map: { source: "event", key: "e/x/supremus", buffer: PNG, mime: "image/png" } });
        expect(own.file.map).toEqual({ kind: "embedded", mime: "image/png", dataUrl: `data:image/png;base64,${PNG.toString("base64")}` });
        expect(own.mapSkipped).toBe(false);
        const shipped = exp.buildExport({ board: {}, meta, map: { source: "boss", key: "supremus" } });
        expect(shipped.file.map).toEqual({ kind: "reference", source: "boss", key: "supremus" });
        const big = exp.buildExport({ board: {}, meta, map: { source: "template", buffer: Buffer.alloc(exp.LIMITS.embedMapBytes + 1), mime: "image/png" } });
        expect(big.file.map).toBeNull();
        expect(big.mapSkipped).toBe(true);
    });

    it("exports an empty section when there is no board yet", () => {
        const r = exp.buildExport({ board: null, meta });
        expect(r.file.board.slots).toEqual([]);
        expect(r.players).toEqual({ converted: 0, dropped: 0 });
    });
});

describe("readImport", () => {
    const fileOf = (extra = {}) => JSON.stringify({ ...exp.buildExport({ board: sampleBoard(), roster, meta }).file, ...extra });

    it("round trip: the exported board comes back as it went out", () => {
        const { file } = exp.buildExport({ board: sampleBoard(), roster, meta });
        const r = exp.readImport(Buffer.from(JSON.stringify(file)), { target, catalog: { ...catalog, mobs: [...catalog.mobs, { id: "d:f-forever" }] }, sniff });
        expect(r.warnings).toEqual([]);
        expect(r.droppedRefs).toEqual([]);
        expect(r.board.slots).toEqual(file.board.slots);
        expect(r.board.assignments).toEqual(file.board.assignments);
        expect(r.board.steps).toEqual(file.board.steps);
        expect(r.board.scenes).toEqual(file.board.scenes);
        expect(r.source).toMatchObject(meta);
    });

    it("cuts every text of the file it echoes in the answer", () => {
        const long = "x".repeat(5000);
        const r = exp.readImport(fileOf({ gameVersion: long, instanceId: long, bossKey: long }), { target, catalog, sniff });
        expect(r.source.gameVersion.length).toBeLessThanOrEqual(40);
        expect(r.source.instanceId.length).toBeLessThanOrEqual(80);
        expect(r.source.bossKey.length).toBeLessThanOrEqual(120);
        for (const w of r.warnings) expect(String(w.from).length).toBeLessThanOrEqual(120);
        for (const d of r.droppedRefs) expect(d.ref.length).toBeLessThanOrEqual(120);
        expect(JSON.stringify(r).length).toBeLessThan(200000);
    });

    it("refuses what is not an export", () => {
        expect(exp.readImport("{nope", { target })).toMatchObject({ code: "invalid" });
        expect(exp.readImport(JSON.stringify({ format: "other", v: 1, board: {} }), { target })).toMatchObject({ code: "invalid" });
        expect(exp.readImport(fileOf({ v: 2 }), { target })).toMatchObject({ code: "invalid" });
        expect(exp.readImport(fileOf({ board: [] }), { target })).toMatchObject({ code: "invalid" });
        expect(exp.readImport(fileOf({ board: { slots: "x".repeat(10) , zones: Array.from({ length: 999 }, () => ({})) } }), { target, catalog })).toMatchObject({ code: "invalid" });
    });

    it("never takes players from a file, whatever it holds", () => {
        const sneaky = fileOf({ board: { tokens: [{ userId: "u7", x: 0.1, y: 0.1 }], slots: [{ id: "a", kind: "tank", n: 1, userId: "u7" }], roles: { u7: "tank" },
            assignments: [{ id: "r", type: "tank", assignees: ["user:u7", "slot:tank:1"], targets: [] }] } });
        const r = exp.readImport(sneaky, { target, catalog });
        expect(JSON.stringify(r.board)).not.toContain("u7");
        expect(r.board.assignments[0].assignees).toEqual(["slot:tank:1"]);
    });

    it("warns about another boss or game version and drops unknown catalog references (listed)", () => {
        const r = exp.readImport(fileOf({ gameVersion: "forever", bossKey: "najentus" }), { target: { ...target, gameVersion: "tbc" }, catalog, sniff });
        expect(r.warnings).toEqual([{ code: "version", from: "forever", to: "tbc" }, { code: "boss", from: "najentus", to: "supremus" }]);
        // the file's boss (b:supremus was not the source boss najentus, but is a section of the target) stays
        expect(r.board.mobs.map((m) => m.id)).toEqual(["d:flame", "b:supremus"]);
        expect(r.droppedRefs).toEqual([{ ref: "d:f-forever", name: "Fremd" }]);
    });

    it("lets the source boss reference follow the section and drops a boss the target lacks", () => {
        const file = fileOf({ bossKey: "supremus", board: { mobs: [{ id: "b:supremus", name: "Supremus" }, { id: "b:illidan", name: "Illidan" }],
            assignments: [{ id: "r", type: "tank", assignees: ["slot:tank:1"], targets: [{ kind: "mob", ref: "b:illidan", name: "Illidan" }], spell: { id: "d:gone", name: "Weg", icon: "" } }],
            autoPos: { "m:b:supremus#1": { x: 0.2, y: 0.2 }, "m:b:illidan#1": { x: 0.3, y: 0.3 } } } });
        const r = exp.readImport(file, { target: { gameVersion: "tbc", bossKey: "najentus", bossKeys: ["najentus"] }, catalog });
        expect(r.board.mobs.map((m) => m.id)).toEqual(["b:najentus"]);
        expect(r.board.assignments[0].targets).toEqual([]);
        expect(r.board.assignments[0].spell || null).toBeNull();
        expect(Object.keys(r.board.autoPos)).toEqual(["m:b:najentus#1"]);
        expect(r.droppedRefs.map((d) => d.ref)).toEqual(["b:illidan", "d:gone"]);
    });

    it("checks an embedded map: a real picture is taken, anything else is a warning", () => {
        const good = exp.readImport(fileOf({ map: { kind: "embedded", mime: "image/png", dataUrl: `data:image/png;base64,${PNG.toString("base64")}` } }), { target, catalog, sniff });
        expect(good.map).toEqual({ kind: "embedded", mime: "image/png", bytes: PNG.length });
        const fake = exp.readImport(fileOf({ map: { kind: "embedded", dataUrl: `data:image/png;base64,${Buffer.from("hello").toString("base64")}` } }), { target, catalog, sniff });
        expect(fake.map).toBeNull();
        expect(fake.warnings).toEqual([{ code: "map_invalid" }]);
        const big = exp.readImport(fileOf({ map: { kind: "embedded", dataUrl: `data:image/png;base64,${PNG.toString("base64")}` } }), { target, catalog, sniff, mapBytes: 4 });
        expect(big.warnings).toEqual([{ code: "map_too_large" }]);
        const ref = exp.readImport(fileOf({ map: { kind: "reference", source: "boss", key: "supremus" } }), { target, catalog, sniff });
        expect(ref.map).toEqual({ kind: "reference", source: "boss", key: "supremus" });
    });

    it("embeds and takes a map up to one limit, the map store's", () => {
        expect(exp.LIMITS.embedMapBytes).toBe(store.LIMITS.mapBytes);
    });

    it.each([
        ["slots", { slots: Array.from({ length: 61 }, () => ({})) }, "Slots"],
        ["rows", { assignments: Array.from({ length: 61 }, () => ({})) }, "Einteilungen"],
        ["steps", { steps: Array.from({ length: 31 }, () => ({})) }, "Schritte"],
        ["moved objects", { autoPos: Object.fromEntries(Array.from({ length: 81 }, (_, i) => [`k${i}`, {}])) }, "verschobene Objekte"],
        ["animations", { scenes: Array.from({ length: 9 }, () => ({})) }, "Animationen"],
        ["frames", { scenes: [{ frames: Array.from({ length: 25 }, () => ({})) }] }, "Bilder je Animation"],
        ["changes", { scenes: [{ frames: [{ changes: Array.from({ length: 61 }, () => ({})) }] }] }, "nderungen je Bild"],
        ["loops", { scenes: [{ loops: Array.from({ length: 13 }, () => ({})) }] }, "Schleifen je Animation"],
    ])("refuses a file with too many %s before reading it", (_label, board, text) => {
        const r = exp.readImport(fileOf({ board }), { target, catalog });
        expect(r.code).toBe("invalid");
        expect(r.error).toContain(text);
    });

    it("reads a huge file of unknown references in time and lists only the first ones", () => {
        // 60 rows with 850 unknown mob targets each: about 51k references
        const assignments = Array.from({ length: 60 }, (_, i) => ({
            id: `r${i}`, type: "tank", assignees: [],
            targets: Array.from({ length: 850 }, (_, j) => ({ kind: "mob", ref: `d:x${i}-${j}`, name: "X" })),
        }));
        // the same reference twice is listed once
        assignments[1].targets[0] = { ...assignments[0].targets[0] };
        const start = Date.now();
        const r = exp.readImport(fileOf({ board: { assignments } }), { target, catalog });
        expect(Date.now() - start).toBeLessThan(5000);
        expect(r.droppedRefs).toHaveLength(exp.LIMITS.droppedRefs);
        expect(r.droppedRefs[0]).toEqual({ ref: "d:x0-0", name: "X" });
        expect(r.droppedRefs.length + r.droppedMore).toBe(60 * 850 - 1);
    });

    it.each([
        ["a scene that is null", [null]],
        ["frames that are text", [{ id: "s", frames: "x" }]],
        ["a frame that is null", [{ id: "s", frames: [null] }]],
        ["changes and loops that are null", [{ id: "s", frames: [{ id: "f", changes: [null, 3] }], loops: [null] }]],
    ])("does not break on %s", (_label, scenes) => {
        const r = exp.readImport(fileOf({ board: { scenes } }), { target, catalog });
        expect(r.code).toBeUndefined();
        expect(Array.isArray(r.board.scenes)).toBe(true);
    });

    it("keeps a tactic profile the target knows and drops (and lists) one it does not", () => {
        const board = { ...sampleBoard(), profileId: "def:supremus" };
        const file = JSON.stringify(exp.buildExport({ board, roster, meta }).file);
        expect(JSON.parse(file).board.profileId).toBe("def:supremus");
        const known = exp.readImport(file, { target, catalog, profileIds: ["def:supremus", "p1"] });
        expect(known.board.profileId).toBe("def:supremus");
        expect(known.droppedRefs.map((d) => d.ref)).not.toContain("profile:def:supremus");
        const unknown = exp.readImport(file, { target, catalog, profileIds: ["p1"] });
        expect(unknown.board.profileId || "").toBe("");
        expect(unknown.droppedRefs).toContainEqual({ ref: "profile:def:supremus", name: "" });
    });
});
