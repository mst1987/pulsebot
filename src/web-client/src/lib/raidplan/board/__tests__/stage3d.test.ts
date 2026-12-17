// The oblique view (lib/raidplan/board/stage3d.ts): projection and its inverse, sprite direction, figure choice, depth order.
import { describe, expect, it } from "vitest";
import * as s3 from "../stage3d";
import * as bs from "../boardScale";

describe("oblique board projection", () => {
    it("the frame is exactly the squashed floor: no empty band above the back edge", () => {
        expect(s3.HEADROOM).toBe(0);
        expect(s3.projectFloor(0.5, 0).y).toBe(0);
        expect(s3.tiltAspect(1)).toBeCloseTo(1 / s3.TILT_C, 6);
    });
    it("draws the discs smaller and the boss and add figures about as in the top view, never smaller than a raider", () => {
        expect(s3.tiltSizeFactor("disc")).toBeLessThan(0.7);
        expect(s3.tiltSizeFactor("disc")).toBeGreaterThan(0.6);
        expect(s3.tiltSizeFactor("figure")).toBeGreaterThanOrEqual(1.1);
        expect(s3.tiltSizeFactor("figure")).toBeLessThanOrEqual(1.25);
        expect(s3.tiltSizeFactor("figure")).toBeGreaterThan(s3.tiltSizeFactor("disc") * 1.5);
        expect(s3.tiltSizeFactor("flat")).toBe(1);
    });
    it("squashes the floor by cos 45 degrees (generic in the headroom)", () => {
        expect(s3.TILT_DEG).toBe(45);
        expect(s3.TILT_C).toBeCloseTo(0.7071, 4);
        expect(s3.projectFloor(0.3, 0).y).toBeCloseTo(s3.HEADROOM / (s3.HEADROOM + s3.TILT_C), 6);
        expect(s3.projectFloor(0.3, 1).y).toBeCloseTo(1, 6);
        expect(s3.projectFloor(0.3, 0.5).x).toBe(0.3);
        expect(s3.tiltAspect(1.6)).toBeCloseTo(1.6 / (s3.TILT_C + s3.HEADROOM), 6);
    });
    it("maps a screen point back to the same floor point (inverse)", () => {
        for (const [x, y] of [[0, 0], [0.25, 0.4], [1, 1], [0.7, 0.93]]) {
            const p = s3.projectFloor(x, y);
            const q = s3.unprojectFloor(p.x, p.y);
            expect(q.x).toBeCloseTo(x, 9);
            expect(q.y).toBeCloseTo(y, 9);
        }
    });
    it("the tilted canvas style is a plain scale, so the canvas' screen rect is the floor: fractions of it are board fractions", () => {
        const ar = 1.6;
        const frameW = 1000;
        const frameH = frameW / s3.tiltAspect(ar);
        const st = bs.canvasStyle(frameW, frameH, ar, 1, 0, 0, { c: s3.TILT_C, head: s3.HEADROOM }) as { transform: string; height: number };
        const m = st.transform.match(/translate\(([-\d.]+)px, ([-\d.]+)px\) scale\(([-\d.]+), ([-\d.]+)\)/);
        expect(m).not.toBeNull();
        const [, tx, ty, sx, sy] = (m as RegExpMatchArray).map(Number);
        expect(tx).toBe(0);
        // A floor point at board fraction y lands where projectFloor says, in fractions of the frame.
        for (const y of [0, 0.5, 1]) {
            const screenY = ty + y * st.height * sy;
            expect(screenY / frameH).toBeCloseTo(s3.projectFloor(0, y).y, 6);
        }
        expect(sx * bs.REF_W).toBeCloseTo(frameW, 6);
    });
    it("stretches pointer deltas back to the floor for angles", () => {
        expect(s3.floorDelta(3, s3.TILT_C).y).toBeCloseTo(1, 9);
    });
    it("measures a grip's angle on the floor in the oblique view, on the screen in the top view", () => {
        const c = { x: 100, y: 100 };
        // a pointer 45 degrees down-right on the floor sits only cos 45 as far down on the screen
        const down = 50 * s3.TILT_C;
        const flat = s3.floorAngle(c, 150, 100 + down, false);
        const tilted = s3.floorAngle(c, 150, 100 + down, true);
        expect(tilted).not.toBeCloseTo(flat, 3);
        expect(s3.floorAngle(c, 150, 150, false)).toBeCloseTo(s3.floorAngle(c, 150, 100 + down, true), 9);
        // straight right is the same angle in both views
        expect(s3.floorAngle(c, 160, 100, true)).toBeCloseTo(s3.floorAngle(c, 160, 100, false), 9);
    });
    it("measures a size grip's distance on the floor in the oblique view", () => {
        const c = { x: 0, y: 0 };
        expect(s3.floorDistance(c, 0, 10 * s3.TILT_C, true)).toBeCloseTo(10, 9);
        expect(s3.floorDistance(c, 0, 10, false)).toBeCloseTo(10, 9);
        expect(s3.floorDistance(c, 6, 0, true)).toBeCloseTo(6, 9);
    });
});

describe("sprite direction", () => {
    it("0 faces the viewer, 2 screen left, 4 away, 6 screen right", () => {
        expect(s3.spriteDir(180)).toBe(0);
        expect(s3.spriteDir(270)).toBe(2);
        expect(s3.spriteDir(0)).toBe(4);
        expect(s3.spriteDir(90)).toBe(6);
        expect(s3.spriteDir(-90)).toBe(2);
        expect(s3.spriteDir(200)).toBe(0);
        expect(s3.spriteDir(205)).toBe(1);
        expect(s3.spriteDir(359)).toBe(4);
    });
});

describe("figure choice", () => {
    const models = s3.normalizeModels({ models: { "boss-3337": { v: 3, height: 4.12, dirs: 8, size: { width: 228, height: 256 }, foot: { x: 114, y: 214.5 }, pxPerYard: 58.5 } } });
    it("reads the models as an object or an array, drops broken entries", () => {
        expect(Object.keys(models)).toEqual(["boss-3337"]);
        const arr = s3.normalizeModels([{ key: "mob-1", size: { width: 10, height: 20 } }, { key: "mob-2" }]);
        expect(Object.keys(arr)).toEqual(["mob-1"]);
        expect(s3.normalizeModels(null)).toEqual({});
    });
    it("maps icon keys to model keys", () => {
        expect(s3.modelKeyOf("boss:3337")).toBe("boss-3337");
        expect(s3.modelKeyOf("mob:249823")).toBe("mob-249823");
        expect(s3.modelKeyOf("wow:spell_x")).toBe("");
        expect(s3.modelKeyOf("mob:12345678")).toBe("mob-12345678");
        expect(s3.modelKeyOf("mob:123456789")).toBe("");
    });
    it("takes the sprite in the facing's direction, scaled by yards, anchored at the foot", () => {
        const f = s3.figureOf("boss:3337", models, 117, 90);
        expect(f.kind).toBe("sprite");
        if (f.kind !== "sprite") return;
        expect(f.url).toBe("/rp-model/boss-3337/6.png?v=3");
        const k = ((117 * 0.5) / 58.5) * (s3.shownHeight(4.12, true) / 4.12); // a boss, damped above 4 yd
        expect(f.w).toBeCloseTo(228 * k, 6);
        expect(f.fy).toBeCloseTo(214.5 * k, 6);
        expect(f.fx).toBeCloseTo(114 * k, 6);
    });
    it("falls back to the portrait on a stand without a model", () => {
        expect(s3.figureOf("boss:1", models, 40, 0).kind).toBe("portrait");
        expect(s3.figureOf("wow:abc", models, 40, 0).kind).toBe("portrait");
    });
    it("estimates pixels per yard from the height when the model has none", () => {
        expect(s3.modelPxPerYard({ height: 2, size: { width: 10, height: 104 } })).toBe(50);
    });
});

describe("depth order", () => {
    it("a figure further front always draws over one further back, whatever its layer", () => {
        expect(s3.standZ(0.6, 8)).toBeGreaterThan(s3.standZ(0.5, 800));
        expect(s3.standZ(0.5, 16)).toBeGreaterThan(s3.standZ(0.5, 8));
        expect(s3.standZ(2, 99999)).toBeLessThanOrEqual(99999);
        expect(s3.standZ(0, 0)).toBeGreaterThan(10000);
    });
});

describe("oblique read view on a narrow stage", () => {
    it("a wide stage keeps the normal frame", () => {
        expect(s3.tiltFrame(1400, 800, 1.6)).toBe(null);
        expect(s3.tiltFrame(0, 800, 1.6)).toBe(null);
    });
    it("a phone stage gets the full stage as frame and the picture's height share", () => {
        const f = s3.tiltFrame(366, 700, 1.6);
        expect(f).not.toBe(null);
        expect(f!.aspect).toBeCloseTo(366 / 700, 9);
        expect(f!.ky).toBeCloseTo(366 / s3.tiltAspect(1.6) / 700, 9);
        expect(f!.ky).toBeLessThan(s3.TILT_FILL_MIN);
    });
});

describe("oblique read view: room cut to the picture", () => {
    const room = { top: 68, under: 140 };
    it("a wide stage cuts the room to the whole picture plus the rows for caption and controls", () => {
        const l = s3.tiltLayout(1500, 1000, 1.6, room);
        expect(l && l.kind).toBe("cut");
        if (!l || l.kind !== "cut") return;
        const fitH = 1500 / s3.tiltAspect(1.6);
        expect(l.picH).toBe(Math.round(fitH));
        expect(l.top).toBeGreaterThanOrEqual(room.top);
        expect(l.cutH).toBe(l.top + l.picH + room.under);
        expect(l.cutH).toBeLessThanOrEqual(1000 + room.top);
    });
    it("keeps the caption's row over the room of the figures on the back edge (the caption never covers a figure)", () => {
        const fitH = 1500 / s3.tiltAspect(1.6);
        const bare = s3.tiltLayout(1500, 1000, 1.6, { top: 0, under: 140 });
        const capped = s3.tiltLayout(1500, 1000, 1.6, { top: s3.captionRow(false), under: 140 });
        if (!bare || bare.kind !== "cut" || !capped || capped.kind !== "cut") throw new Error("cut expected");
        expect(bare.top).toBe(Math.round(fitH * s3.TILT_TOP_SHARE));
        expect(capped.top - bare.top).toBe(s3.captionRow(false));
        expect(s3.captionRow(true)).toBeGreaterThan(s3.captionRow(false));
    });
    it("a low stage shrinks the picture instead of cutting the controls", () => {
        const l = s3.tiltLayout(2000, 700, 1.6, room);
        expect(l && l.kind).toBe("cut");
        if (!l || l.kind !== "cut") return;
        expect(l.top + l.picH + room.under).toBeLessThanOrEqual(700);
    });
    it("a narrow stage fills and starts zoomed instead of cutting", () => {
        const l = s3.tiltLayout(366, 700, 1.6, room);
        expect(l && l.kind).toBe("fill");
        expect(s3.tiltLayout(0, 700, 1.6, room)).toBe(null);
    });
    it("never makes the picture wider than TILT_MAX_W, so a wide window adds air, not bigger figures", () => {
        const l = s3.tiltLayout(2400, 1200, 1.6, room);
        expect(l && l.kind).toBe("cut");
        const fitH = s3.TILT_MAX_W / s3.tiltAspect(1.6);
        if (l && l.kind === "cut") expect(l.picH).toBeLessThanOrEqual(Math.round(fitH) + 1);
    });
    it("fills only narrow or low stages, the same rule for editor and read view", () => {
        expect(s3.tiltFill(1500, 900, 1.6)).toBe(null);
        expect(s3.tiltFill(2400, 900, 1.6)).toBe(null);
        expect(s3.tiltFill(0, 900, 1.6)).toBe(null);
        const f = s3.tiltFill(366, 700, 1.6);
        expect(f).not.toBe(null);
        expect(f!.ky).toBeLessThan(s3.TILT_FILL_MIN);
    });
});

describe("press through the see-through part of a model", () => {
    const objectEl = (ref: string, cls = "") => {
        const wrap = document.createElement("div");
        wrap.setAttribute("data-obj", ref);
        if (cls) wrap.className = cls;
        const inner = document.createElement("button");
        wrap.appendChild(inner);
        return inner;
    };

    it("hands the press to the raider behind the model", () => {
        const boss = objectEl("icon:boss", "is-sprite");
        const raider = objectEl("slot:ot");
        expect(s3.objectThroughFigure([boss, raider])).toBe(raider);
    });

    it("lets the front model win over a model behind it and skips zones and lines", () => {
        const front = objectEl("icon:a", "is-sprite");
        const back = objectEl("icon:b", "is-sprite");
        const zone = objectEl("zone:z");
        const line = objectEl("line:l");
        expect(s3.objectThroughFigure([front, back, zone, line])).toBeNull();
    });

    it("finds tokens, marks, icons, auto mobs and texts but not elements without an object", () => {
        const bare = document.createElement("div");
        for (const kind of ["token", "mark", "icon", "auto", "text"]) {
            const el = objectEl(`${kind}:x`);
            expect(s3.objectThroughFigure([bare, el])).toBe(el);
        }
        expect(s3.objectThroughFigure([bare, objectEl("broken")])).toBeNull();
    });

    // the model picture itself (img.rp-sprite) inside its object; `clear` says what the alpha check answers for it
    const spriteEl = (ref: string) => {
        const wrap = document.createElement("div");
        wrap.setAttribute("data-obj", ref);
        wrap.className = "rp-token is-sprite";
        const img = document.createElement("img");
        img.className = "rp-sprite";
        wrap.appendChild(img);
        return img;
    };

    it("hands the press to a model behind where the front model is empty and the one behind is not", () => {
        const boss = spriteEl("icon:boss");
        const treant = spriteEl("icon:tr1");
        const clear = new Map<Element, boolean | null>([[boss, true], [treant, false]]);
        expect(s3.objectThroughFigure([boss, treant], (img) => clear.get(img) ?? null)).toBe(treant);
    });

    it("keeps the press with the front model where it shows itself, and when the check cannot tell", () => {
        const boss = spriteEl("icon:boss");
        const treant = spriteEl("icon:tr1");
        expect(s3.objectThroughFigure([boss, treant], (img) => (img === boss ? false : false))).toBeNull();
        expect(s3.objectThroughFigure([boss, treant], () => null)).toBeNull();
        // where both are empty nothing below is meant either
        expect(s3.objectThroughFigure([boss, treant], () => true)).toBeNull();
    });

    it("of three models takes the first one that shows itself behind empty ones, never one behind that", () => {
        const a = spriteEl("icon:a");
        const b = spriteEl("icon:b");
        const c = spriteEl("icon:c");
        const clear = new Map<Element, boolean>([[a, true], [b, false], [c, false]]);
        expect(s3.objectThroughFigure([a, b, c], (img) => clear.get(img) ?? null)).toBe(b);
    });

    it("still hands the press to a raider behind a model that shows itself", () => {
        const boss = spriteEl("icon:boss");
        const raider = objectEl("slot:ot");
        expect(s3.objectThroughFigure([boss, raider], () => false)).toBe(raider);
    });
});

describe("name plates in the oblique view", () => {
    it("a boss plate is only a little larger than a raider plate and does not grow with the boss", () => {
        const raider = 11.4 * s3.TILT_NAME;
        const boss = s3.tiltPlateFont(11.4);
        expect(boss).toBeGreaterThan(raider);
        expect(boss).toBeLessThanOrEqual(raider * 1.25);
        expect(s3.TILT_NAME).toBeLessThan(1);
    });
});

describe("animation effects on the board", () => {
    it("screenAngle: the board's aspect stretches x, the oblique view squeezes y", () => {
        expect(s3.screenAngle(1, 0, 2)).toBe(0);
        expect(s3.screenAngle(0, 1, 2)).toBe(90);
        expect(s3.screenAngle(-1, 0, 2)).toBe(180);
        expect(s3.screenAngle(0, -1, 2)).toBe(270);
        // the same way on a wide board is flatter than on a square one
        expect(s3.screenAngle(0.1, 0.1, 1)).toBe(45);
        expect(s3.screenAngle(0.1, 0.1, 2)).toBe(27);
        // oblique: steeper ways lie flatter on the squeezed floor
        expect(s3.screenAngle(0.1, 0.1, 1, s3.TILT_C)).toBe(35);
        expect(s3.screenAngle(0, 1, 1.6, s3.TILT_C)).toBe(90);
    });
    it("auraSize: a quarter of the object, never under 10", () => {
        expect(s3.auraSize(60)).toBe(15);
        expect(s3.auraSize(38)).toBe(10);
        expect(s3.auraSize(12)).toBe(10);
    });
});

describe("shownHeight (giant models damped on the board)", () => {
    // real heights from the Forever client (meta.json of the uploaded models)
    const real = { nythus: 71.6, onyxia: 35.7, gloomlurker: 18, arrax: 12.2, amethrax: 11.7, bandalar: 3.88, treant: 3.29 };

    it("is true to scale up to 4 yd and never above 8 yd", () => {
        expect(s3.shownHeight(3.29)).toBeCloseTo(3.29, 6);
        expect(s3.shownHeight(2)).toBe(2);
        for (const h of Object.values(real)) {
            expect(s3.shownHeight(h)).toBeLessThanOrEqual(s3.FIGURE_MAX_YD);
            expect(s3.shownHeight(h, true)).toBeLessThanOrEqual(s3.FIGURE_MAX_YD);
        }
        expect(s3.shownHeight(0)).toBe(0);
        expect(s3.shownHeight(NaN)).toBe(0);
    });

    it("keeps the order: a taller model stays taller", () => {
        const sorted = Object.values(real).sort((a, b) => b - a);
        for (let i = 1; i < sorted.length; i++) {
            expect(s3.shownHeight(sorted[i - 1])).toBeGreaterThan(s3.shownHeight(sorted[i]));
            expect(s3.shownHeight(sorted[i - 1], true)).toBeGreaterThan(s3.shownHeight(sorted[i], true));
        }
    });

    it("damps the giants strongly: Nythus is at most about twice Bandalar", () => {
        expect(s3.shownHeight(real.nythus, true)).toBeLessThan(2 * s3.shownHeight(real.bandalar, true));
        expect(s3.shownHeight(real.gloomlurker, true)).toBeGreaterThan(7);
    });

    it("Bandalar (boss, 3.88 yd) stands visibly taller than a treant (add, 3.29 yd)", () => {
        expect(s3.shownHeight(real.bandalar, true) / s3.shownHeight(real.treant)).toBeGreaterThan(1.25);
    });

    it("figureOf draws the sprite at the shown height", () => {
        const meta = (height: number) => ({ key: "x", height, size: { width: 200, height: 404 }, foot: { x: 100, y: 404 } });
        const models = { "boss-3348": { ...meta(71.6), key: "boss-3348" }, "mob-249823": { ...meta(3.29), key: "mob-249823" } } as unknown as Record<string, s3.ModelMeta>;
        const iconPx = 40; // two yards
        const titan = s3.figureOf("boss:3348", models, iconPx, 0);
        const treant = s3.figureOf("mob:249823", models, iconPx, 0);
        if (titan.kind !== "sprite" || treant.kind !== "sprite") throw new Error("expected sprites");
        // the model fills 400 of its 404 px, so the drawn height in yards is (h - 4/404 h) / (iconPx / 2)
        const yd = (f: { h: number }) => ((f.h * 400) / 404) / (iconPx / 2);
        expect(yd(titan)).toBeCloseTo(s3.shownHeight(71.6, true), 3);
        expect(yd(treant)).toBeCloseTo(3.29, 3);
    });
});

describe("portrait sources of a figure (palette, top view)", () => {
    const meta = { key: "mob-22855", size: { width: 200, height: 240 }, height: 3, dirs: 8, v: 2 } as unknown as s3.ModelMeta;
    it("tries the portrait file first, then the crop of the model's front sprite", () => {
        expect(s3.portraitSources("mob:22855", { "mob-22855": meta })).toEqual([
            { url: "/mobs/22855.png", crop: false },
            { url: "/rp-model/mob-22855/0.png?v=2", crop: true },
        ]);
        expect(s3.portraitSources("boss:609", {})).toEqual([{ url: "/bosses/609.jpg", crop: false }]);
    });
    it("skips a portrait file the client does not ship: a Forever mob goes straight to its model (no 404)", () => {
        expect(s3.portraitSources("mob:249823", { "mob-249823": { ...meta, key: "mob-249823" } as s3.ModelMeta })).toEqual([
            { url: "/rp-model/mob-249823/0.png?v=2", crop: true },
        ]);
        expect(s3.portraitSources("mob:249823", {})).toEqual([]);
    });
    it("has no picture for other keys, nor for ids longer than eight digits", () => {
        expect(s3.portraitSources("enemy", {})).toEqual([]);
        expect(s3.portraitSources("wow:spell_fire_fireball", {})).toEqual([]);
        expect(s3.portraitSources("mob:12345678", { "mob-12345678": { ...meta, key: "mob-12345678" } as s3.ModelMeta })).toEqual([{ url: "/rp-model/mob-12345678/0.png?v=2", crop: true }]);
        expect(s3.portraitSources("mob:123456789", {})).toEqual([]);
    });
});
