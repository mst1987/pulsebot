// The preview of a template card while no board is filled: the raid's picture, without one the icon of
// the first real boss (not "Allgemein", whose icon is no boss).
import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RaidplanTemplate } from "../../../api";
import { TemplateThumb } from "../RaidplanTemplatesPage";

beforeEach(() => {
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});

const BOSSES = [
    { key: "general", general: true, name: "Allgemein", iconUrl: "/icons/general.png" },
    { key: "forever-barrow/chillhowl", instanceId: "forever-barrow", name: "Chillhowl", iconUrl: "/bosses/3491.jpg" },
    { key: "forever-barrow/trash", trash: true, name: "Trash", iconUrl: "/icons/trash.png" },
];

function tpl(over: Partial<RaidplanTemplate> = {}): RaidplanTemplate {
    return { id: "t1", name: "Barrow", instanceIds: ["forever-barrow"], bosses: {}, bossList: BOSSES, ...over } as unknown as RaidplanTemplate;
}

describe("TemplateThumb without a filled board", () => {
    it("shows the raid's picture", () => {
        const { container } = render(<TemplateThumb tpl={tpl({ art: "/raid-art/forever-barrow?v=1" })} />);
        expect(container.querySelector("img.rp-thumb-art")).toHaveAttribute("src", "/raid-art/forever-barrow?v=1");
        expect(container.querySelector("img.rp-thumb-icon")).toBeNull();
    });

    it("without a raid picture shows the first real boss, not \"Allgemein\"", () => {
        const { container } = render(<TemplateThumb tpl={tpl({ art: "" })} />);
        expect(container.querySelector("img.rp-thumb-art")).toBeNull();
        expect(container.querySelector("img.rp-thumb-icon")).toHaveAttribute("src", "/bosses/3491.jpg");
    });
});
