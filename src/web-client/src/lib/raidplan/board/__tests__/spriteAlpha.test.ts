import { afterEach, describe, expect, it, vi } from "vitest";
import { clearSpriteAlpha, spriteClearAt } from "../spriteAlpha";

/** A loaded 10 x 10 picture shown at 100 x 100 px from (0, 0): only its left half (x < 5) is drawn. */
function picture(src = "/rp-model/mob-1/0.png") {
    const img = document.createElement("img");
    img.src = src;
    Object.defineProperty(img, "complete", { value: true });
    Object.defineProperty(img, "naturalWidth", { value: 10 });
    Object.defineProperty(img, "naturalHeight", { value: 10 });
    img.getBoundingClientRect = () => ({ left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    return img;
}
function fakeCanvas() {
    const data = new Uint8ClampedArray(10 * 10 * 4);
    for (let y = 0; y < 10; y++) for (let x = 0; x < 5; x++) data[(y * 10 + x) * 4 + 3] = 255;
    const ctx = { drawImage: vi.fn(), getImageData: vi.fn(() => ({ data })) };
    return vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
}

afterEach(() => { vi.restoreAllMocks(); clearSpriteAlpha(); });

describe("see-through parts of a model picture", () => {
    it("is empty on the undrawn side, solid on the drawn one and right next to it", () => {
        const spy = fakeCanvas();
        const img = picture();
        expect(spriteClearAt(img, 95, 50)).toBe(true);
        expect(spriteClearAt(img, 20, 50)).toBe(false);
        // two pixels of slack round the model's outline: just right of it still grabs the model
        expect(spriteClearAt(img, 62, 50)).toBe(false);
        // the picture is read once
        spriteClearAt(img, 90, 10);
        expect(spy).toHaveBeenCalledTimes(1);
    });

    it("cannot tell before the picture is loaded or without a canvas", () => {
        const img = document.createElement("img");
        expect(spriteClearAt(img, 1, 1)).toBeNull();
        vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
        expect(spriteClearAt(picture("/rp-model/mob-2/0.png"), 95, 50)).toBeNull();
        expect(spriteClearAt(document.createElement("div"), 1, 1)).toBeNull();
    });
});
