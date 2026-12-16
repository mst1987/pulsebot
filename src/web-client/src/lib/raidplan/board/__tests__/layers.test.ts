// One layer order over every kind of board object (lib/raidplan/board/layers.ts): front / back put an object above /
// below everything whatever its kind, the lists keep their order, the z is what changes.
import { describe, expect, it } from "vitest";
import * as raidplan from "../..";
import { Z_LIMIT, clampZ, layerKey, layerOrder, layerPosition, layerZIndex, reorderLayer } from "../layers";

const look = { opacity: 1, lock: false, hidden: false };
const zone = (id, extra = {}) => ({ id, shape: "rect", type: "melee", label: "", color: "#fff", x: 0.4, y: 0.4, w: 0.2, h: 0.2, ...look, ...extra });
const icon = (id, extra = {}) => ({ id, iconKey: "boss:609", label: "Illidan", showLabel: false, x: 0.5, y: 0.5, size: 48, rotation: 0, mobId: "", autoFace: true, ...look, ...extra });
const mark = (id, extra = {}) => ({ id, mark: "skull", x: 0.1, y: 0.1, size: 34, ...look, ...extra });
const line = (id, extra = {}) => ({ id, kind: "line", x1: 0, y1: 0, x2: 1, y2: 1, color: "#fff", width: 4, ...look, ...extra });
const text = (id, extra = {}) => ({ id, text: "Fear", x: 0.5, y: 0.5, color: "#fff", size: 18, ...look, ...extra });
const token = (userId, extra = {}) => ({ userId, x: 0.5, y: 0.5, size: 38, ...look, ...extra });
const board = (over = {}) => ({ ...raidplan.emptyBoard(), ...over });
const ids = (b, keys?) => layerOrder(b, keys).map((e) => e.id);

describe("the layer order", () => {
    it("a board without any z keeps the order it always had: areas, lines, marks, icons, mobs, slots, tokens, tanks, texts", () => {
        const b = board({ zones: [zone("z")], lines: [line("l")], marks: [mark("m")], icons: [icon("i")], tokens: [token("u")], texts: [text("t")], autoAt: { "t:r1:1": { x: 0, y: 0 }, "m:b:x#1": { x: 0, y: 0 } } });
        expect(ids(b)).toEqual(["z", "l", "m", "i", "m:b:x#1", "u", "t:r1:1", "t"]);
        // inside a kind the list order, the last added in front
        expect(ids(board({ marks: [mark("a"), mark("b")] }))).toEqual(["a", "b"]);
        // a role slot that is not on the map is not in it
        const slots = raidplan.addSlot(board(), "tank", "").slots.map((s) => ({ ...s, placed: false }));
        expect(layerOrder(board({ slots }))).toEqual([]);
    });

    it("clamps a stored z to an integer within the limit", () => {
        expect(clampZ(3.6)).toBe(4);
        expect(clampZ(-9e9)).toBe(-Z_LIMIT);
        expect(clampZ(Number.NaN)).toBe(0);
        // a number in a string counts, as on the server; anything else in a string does not
        expect(clampZ("5")).toBe(5);
        expect(clampZ(" -7.4 ")).toBe(-7);
        expect(clampZ("")).toBe(0);
        expect(clampZ("vorne")).toBe(0);
        expect(clampZ(-0)).toBe(0);
    });
});

describe("front and back across the kinds (the melee area and the boss)", () => {
    const b = board({ zones: [zone("melee")], icons: [icon("boss")], marks: [mark("m")] });

    it("brings the melee area in front of the boss icon and sends it back again", () => {
        const front = reorderLayer(b, "zone", "melee", "front");
        expect(ids(front)).toEqual(["m", "boss", "melee"]);
        expect(front.zones).toHaveLength(1);
        expect(front.zones[0].z).toBeGreaterThan(0);
        const back = reorderLayer(front, "zone", "melee", "back");
        expect(ids(back)).toEqual(["melee", "m", "boss"]);
        // the boss sent back lies behind the area
        expect(ids(reorderLayer(b, "icon", "boss", "back"))).toEqual(["boss", "melee", "m"]);
    });

    it("does the same with the boss of a tank row (an auto mob)", () => {
        const withMob = { ...b, autoAt: { "m:b:bt/illidan#1": { x: 0.5, y: 0.5 } } };
        expect(ids(withMob)).toEqual(["melee", "m", "boss", "m:b:bt/illidan#1"]);
        const back = reorderLayer(withMob, "auto", "m:b:bt/illidan#1", "back");
        expect(ids(back)).toEqual(["m:b:bt/illidan#1", "melee", "m", "boss"]);
        expect(back.autoStyle["m:b:bt/illidan#1"].z).toBe(99 - 500);
        const melee = reorderLayer(withMob, "zone", "melee", "front");
        expect(ids(melee).at(-1)).toBe("melee");
    });

    it("one step up / down passes exactly its neighbour; at the end nothing changes", () => {
        expect(ids(reorderLayer(b, "zone", "melee", "up"))).toEqual(["m", "melee", "boss"]);
        expect(ids(reorderLayer(b, "icon", "boss", "down"))).toEqual(["melee", "boss", "m"]);
        expect(reorderLayer(b, "icon", "boss", "front")).toBe(b);
        expect(reorderLayer(b, "zone", "melee", "back")).toBe(b);
        expect(reorderLayer(b, "zone", "nope", "front")).toBe(b);
        expect(reorderLayer(b, "member", "x", "front")).toBe(b);
    });

    it("only the objects that have to give way get a z, and a z back at 0 is dropped", () => {
        const up = reorderLayer(b, "zone", "melee", "up");
        expect(up.icons[0].z).toBeUndefined();
        expect(up.marks[0].z).toBeUndefined();
        const again = reorderLayer(up, "zone", "melee", "down");
        expect(ids(again)).toEqual(["melee", "m", "boss"]);
        // many steps in a row stay ordered
        let many = b;
        for (let i = 0; i < 6; i++) many = reorderLayer(many, i % 2 ? "icon" : "zone", i % 2 ? "boss" : "melee", "front");
        expect(ids(many)).toEqual(["m", "melee", "boss"]);
        expect(layerPosition(many, "icon", "boss")).toBe(2);
        expect(layerPosition(many, "icon", "gone")).toBe(-1);
    });
});

describe("the z-index the board draws with", () => {
    it("gives each object its own step of 8 in one stacking context, the links above the areas and the trails above the lines", () => {
        const b = board({ zones: [zone("z")], lines: [line("l")], marks: [mark("m")] });
        const zi = layerZIndex(b);
        expect([zi.of.get(layerKey("zone", "z")), zi.of.get(layerKey("line", "l")), zi.of.get(layerKey("mark", "m"))]).toEqual([8, 16, 24]);
        // in the gap above the area: first the upright content of the area, then the links - each its own z-index
        expect(zi.roleUps.get("z")).toBe(11);
        expect(zi.links).toBe(12);
        expect(zi.trails).toBe(19);
        // the area sent to the front draws above the mark, the links follow the order
        const front = layerZIndex(reorderLayer(b, "zone", "z", "front"));
        expect(front.of.get(layerKey("zone", "z"))).toBe(24);
        expect(front.links).toBe(3);
    });

    it("pseudo layers that fall into one gap keep their own order (trails below the group rings)", () => {
        const g = { id: "g", kind: "group", n: 1, label: "", x: 0.5, y: 0.5, userId: "", size: 38, hideMembers: false, split: true, offsets: {}, placed: true, ...look };
        const zi = layerZIndex(board({ lines: [line("l")], marks: [mark("m")], slots: [g] }));
        expect(zi.trails).toBeGreaterThan(zi.of.get(layerKey("line", "l")));
        expect(zi.groupRings.get("g")).toBeGreaterThan(zi.trails);
        expect(zi.groupRings.get("g")).toBeLessThan(zi.of.get(layerKey("mark", "m")));
    });

    it("the upright content of two overlapping role areas lies above both areas, of an area brought to the front just above it", () => {
        const b = board({ zones: [zone("a", { type: "role" }), zone("b", { type: "role" })], marks: [mark("m")] });
        const zi = layerZIndex(b);
        const area = (id) => zi.of.get(layerKey("zone", id));
        for (const id of ["a", "b"]) {
            expect(zi.roleUps.get(id)).toBeGreaterThan(Math.max(area("a"), area("b")));
            expect(zi.roleUps.get(id)).toBeLessThan(zi.of.get(layerKey("mark", "m")));
        }
        const front = layerZIndex(reorderLayer(b, "zone", "a", "front"));
        expect(front.roleUps.get("a")).toBeGreaterThan(front.of.get(layerKey("zone", "a")));
        expect(front.roleUps.get("a")).toBeGreaterThan(front.of.get(layerKey("mark", "m")));
        // the other area stays where it was, its content still above it and below the mark
        expect(front.roleUps.get("b")).toBeGreaterThan(front.of.get(layerKey("zone", "b")));
        expect(front.roleUps.get("b")).toBeLessThan(front.of.get(layerKey("mark", "m")));
    });
});

describe("a group keeps the three places it always had", () => {
    const group = (id, extra = {}) => ({ id, kind: "group", n: 1, label: "", x: 0.5, y: 0.5, userId: "", size: 38, hideMembers: false, split: true, offsets: {}, placed: true, ...look, ...extra });
    const b = board({ zones: [zone("z")], lines: [line("l")], marks: [mark("m")], icons: [icon("i")], slots: [group("g")], tokens: [token("u")], texts: [text("t")] });

    it("its chip lies above the tokens and the texts", () => {
        expect(ids(b).at(-1)).toBe("g");
        const zi = layerZIndex(b);
        expect(zi.of.get(layerKey("slot", "g"))).toBeGreaterThan(zi.of.get(layerKey("text", "t")));
        expect(zi.of.get(layerKey("slot", "g"))).toBeGreaterThan(zi.of.get(layerKey("token", "u")));
    });

    it("its ring lies above lines and trails but below every mark and icon, its raiders below the tokens", () => {
        const zi = layerZIndex(b);
        const ring = zi.groupRings.get("g");
        expect(ring).toBeGreaterThan(zi.of.get(layerKey("line", "l")));
        expect(ring).toBeGreaterThan(zi.trails);
        expect(ring).toBeLessThan(zi.of.get(layerKey("mark", "m")));
        expect(ring).toBeLessThan(zi.of.get(layerKey("icon", "i")));
        const body = zi.groupBodies.get("g");
        expect(body).toBeGreaterThan(zi.of.get(layerKey("icon", "i")));
        expect(body).toBeLessThan(zi.of.get(layerKey("token", "u")));
    });

    it("sent to the back, the chip, the ring and the raiders all move down; its z counts from the chip", () => {
        const back = reorderLayer(b, "slot", "g", "back");
        expect(ids(back)[0]).toBe("g");
        expect(back.slots[0].z).toBe(99 - 950);
        const zi = layerZIndex(back);
        expect(zi.groupRings.get("g")).toBeLessThan(zi.of.get(layerKey("zone", "z")));
        expect(zi.groupBodies.get("g")).toBeLessThan(zi.of.get(layerKey("zone", "z")));
        // a single step down only passes the text
        expect(ids(reorderLayer(b, "slot", "g", "down")).slice(-2)).toEqual(["g", "t"]);
    });
});
