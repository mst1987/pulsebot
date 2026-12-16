// The portrait of a figure: its portrait file, else the crop of its model sprite, else the caller's fallback.
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import FigurePortrait from "../FigurePortrait";

const models = { "mob-249823": { key: "mob-249823", size: { width: 200, height: 240 } } };

describe("FigurePortrait", () => {
    it("hands over from the portrait to the crop to the fallback, one failed picture at a time", () => {
        const { container } = render(<FigurePortrait iconKey="mob:249823" models={models} className="rp-pal-boss" size={28} fallback={<span>fallback</span>} />);
        let img = container.querySelector("img") as HTMLImageElement;
        expect(img.getAttribute("src")).toBe("/mobs/249823.png");
        expect(img.className).toBe("rp-pal-boss");
        fireEvent.error(img);
        img = container.querySelector("img") as HTMLImageElement;
        expect(img.getAttribute("src")).toBe("/rp-model/mob-249823/0.png");
        expect(img.className).toBe("rp-pal-boss rp-portrait-crop");
        fireEvent.error(img);
        expect(container.querySelector("img")).toBeNull();
        expect(screen.getByText("fallback")).toBeInTheDocument();
    });
    it("shows the fallback at once for a key without pictures", () => {
        const { container } = render(<FigurePortrait iconKey="enemy" models={models} fallback={<span>sword</span>} />);
        expect(container.querySelector("img")).toBeNull();
        expect(screen.getByText("sword")).toBeInTheDocument();
    });
});
