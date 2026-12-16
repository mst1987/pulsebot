// The portrait of a figure: its portrait file, else the crop of its model sprite, else the caller's fallback.
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import FigurePortrait from "../FigurePortrait";

const models = {
    "mob-22855": { key: "mob-22855", size: { width: 200, height: 240 } },
    "mob-249823": { key: "mob-249823", size: { width: 200, height: 240 } },
};

describe("FigurePortrait", () => {
    it("hands over from the portrait to the crop to the fallback, one failed picture at a time", () => {
        // 22855 ships a portrait (public/mobs) and has a model
        const { container } = render(<FigurePortrait iconKey="mob:22855" models={models} className="rp-pal-boss" size={28} fallback={<span>fallback</span>} />);
        let img = container.querySelector("img") as HTMLImageElement;
        expect(img.getAttribute("src")).toBe("/mobs/22855.png");
        expect(img.className).toBe("rp-pal-boss");
        fireEvent.error(img);
        img = container.querySelector("img") as HTMLImageElement;
        expect(img.getAttribute("src")).toBe("/rp-model/mob-22855/0.png");
        expect(img.className).toBe("rp-pal-boss rp-portrait-crop");
        fireEvent.error(img);
        expect(container.querySelector("img")).toBeNull();
        expect(screen.getByText("fallback")).toBeInTheDocument();
    });
    it("never asks for a portrait the client does not ship: straight to the crop of the model (no 404)", () => {
        const { container } = render(<FigurePortrait iconKey="mob:249823" models={models} fallback={<span>fallback</span>} />);
        const imgs = [...container.querySelectorAll("img")].map((i) => i.getAttribute("src"));
        expect(imgs).toEqual(["/rp-model/mob-249823/0.png"]);
    });
    it("shows the fallback at once for a key without pictures", () => {
        const { container } = render(<FigurePortrait iconKey="enemy" models={models} fallback={<span>sword</span>} />);
        expect(container.querySelector("img")).toBeNull();
        expect(screen.getByText("sword")).toBeInTheDocument();
    });
});
