// Name plates on the board (docs/raidplan/stage3d.md "Namen"): with few names only the viewer, the raiders his tasks tie him to and the
// single selection carry a plate - everyone else shows the name on hover; every plate takes the first side of its disc that covers no boss.
import { render } from "@testing-library/react";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { RaidplanIcon, RaidplanPlayer, RaidplanToken } from "../../../api";
import PlanBoard from "../PlanBoard";

vi.mock("../useRaidplanModels", () => ({ useRaidplanModels: () => ({}) }));

class NoResize { observe() {} unobserve() {} disconnect() {} }
vi.stubGlobal("ResizeObserver", NoResize);
const widths = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
const heights = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight");
Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 1000 });
Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 625 });
afterAll(() => {
    if (widths) Object.defineProperty(HTMLElement.prototype, "clientWidth", widths);
    if (heights) Object.defineProperty(HTMLElement.prototype, "clientHeight", heights);
});

const boss: RaidplanIcon = { id: "boss", iconKey: "boss:609", label: "Boss", showLabel: false, x: 0.5, y: 0.5, size: 48, rotation: 0, mobId: "", autoFace: true, opacity: 1, lock: false, hidden: false } as RaidplanIcon;
const tok = (userId: string, x: number, y: number) => ({ userId, x, y, size: 38, opacity: 1, lock: false, hidden: false }) as unknown as RaidplanToken;
const player = (userId: string, character: string) => ({ userId, character, classId: "Rogue", className: "Rogue", classColor: "", spec: "", specLabel: "", role: "melee", iconUrl: "", group: 1 }) as unknown as RaidplanPlayer;
const players = new Map([["me", player("me", "Selia")], ["mate", player("mate", "Partner")], ["far", player("far", "Fremder")]]);
// the viewer stands right under the boss: his plate must not go above (onto the boss), it takes the next free side
const tokens = [tok("me", 0.5, 0.56), tok("mate", 0.2, 0.3), tok("far", 0.8, 0.3)];

function classesOf(props: Record<string, unknown>) {
    const { container, unmount } = render(
        <PlanBoard bossName="Boss" bossIcon="" mapUrl="" tokens={tokens} zones={[]} icons={[boss]} players={players} roster={[]} me="me" {...props} />,
    );
    const of = (id: string) => (container.querySelector(`[data-obj='token:${id}']`) as HTMLElement).className;
    const out = { me: of("me"), mate: of("mate"), far: of("far") };
    unmount();
    return out;
}

describe("name plates", () => {
    it("few names: the viewer and his task partners carry a plate, everyone else only on hover", () => {
        const c = classesOf({ fewNames: true, namedIds: ["mate"] });
        expect(c.me).not.toContain("rp-nm-hover");
        expect(c.mate).toContain("rp-nm-above");
        expect(c.far).toContain("rp-nm-hover");
    });

    it("the viewer's plate never lies on the boss: right under it, it leaves the side above", () => {
        const c = classesOf({ fewNames: true });
        expect(c.me).not.toContain("rp-nm-above");
        expect(c.me).toMatch(/rp-nm-(below|right|left)/);
    });

    it("all names: every raider gets a side, in the oblique view as well", () => {
        for (const tilt of [false, true]) {
            const c = classesOf({ fewNames: false, tilt });
            for (const v of [c.me, c.mate, c.far]) expect(v).toMatch(/rp-nm-(above|below|right|left)/);
        }
    });

    it("a single selection keeps its name even with few names", () => {
        const c = classesOf({ fewNames: true, selected: { kind: "token", id: "far" } });
        expect(c.far).not.toContain("rp-nm-hover");
    });

    it("a multi-selection names nobody but the viewer: the others only on hover, the count under the box", () => {
        const multi = [{ kind: "token", id: "mate" }, { kind: "token", id: "far" }];
        const c = classesOf({ fewNames: true, tilt: true, multi, multiBox: { x0: 0.1, y0: 0.2, x1: 0.9, y1: 0.4 } });
        expect(c.mate).toContain("rp-nm-hover");
        expect(c.far).toContain("rp-nm-hover");
        expect(c.me).not.toContain("rp-nm-hover");
    });
});

describe("name plate layer", () => {
    it("a shown name is its own element over all discs; the disc itself keeps no name, a hover name stays in the disc", () => {
        const { container, unmount } = render(
            <PlanBoard bossName="Boss" bossIcon="" mapUrl="" tokens={tokens} zones={[]} icons={[boss]} players={players} roster={[]} me="me" fewNames namedIds={["mate"]} tilt />,
        );
        const stack = container.querySelector(".rp-stack") as HTMLElement;
        const plate = stack.querySelector("[data-plate='token:mate']") as HTMLElement;
        expect(plate).not.toBeNull();
        expect(plate.className).toMatch(/rp-rplate.*rp-nm-above/);
        expect(plate.textContent).toContain("Partner");
        // drawn after every disc in the same stack, so no disc can cover it
        expect(plate.parentElement).toBe(stack);
        expect(container.querySelector("[data-obj='token:mate'] .rp-token-name")).toBeNull();
        expect(container.querySelector("[data-obj='token:far'] .rp-token-name")).not.toBeNull();
        expect(stack.querySelector("[data-plate='token:far']")).toBeNull();
        unmount();
    });

    it("the multi-selection grips are obstacles: a plate never lies under a corner grip", () => {
        // a lone raider right under the top right grip of the box: his plate cannot go above
        const lone = [tok("me", 0.6, 0.3)];
        const multi = [{ kind: "token", id: "me" }, { kind: "icon", id: "boss" }];
        const side = (grips: boolean) => {
            const { container, unmount } = render(
                <PlanBoard bossName="Boss" bossIcon="" mapUrl="" tokens={lone} zones={[]} icons={[boss]} players={players} roster={[]} me="me" onObjectDown={() => {}}
                    multi={multi} multiBox={{ x0: 0.4, y0: 0.25, x1: 0.6, y1: 0.6 }} onMultiScale={grips ? () => {} : undefined} />,
            );
            const cls = (container.querySelector("[data-obj='token:me']") as HTMLElement).className;
            unmount();
            return cls;
        };
        expect(side(false)).toContain("rp-nm-above");
        expect(side(true)).not.toContain("rp-nm-above");
        expect(side(true)).toMatch(/rp-nm-(below|right|left)/);
    });
});

describe("area labels in the oblique view", () => {
    const zone = { id: "z1", type: "danger", shape: "rect", label: "Frostfalle", x: 0.1, y: 0.1, w: 0.3, h: 0.2, color: "#000", opacity: 0.3, rotation: 0, lock: false, hidden: false };
    const plates = (tilt: boolean) => {
        const { container, unmount } = render(<PlanBoard bossName="Boss" bossIcon="" mapUrl="" tokens={[]} zones={[zone] as never} icons={[boss]} players={players} roster={[]} tilt={tilt} />);
        const out = Array.from(container.querySelectorAll(".rp-zoneplate"), (e) => e.textContent);
        unmount();
        return out;
    };
    it("stand upright over the figures, outside the floor's stack", () => {
        expect(plates(true)).toEqual([expect.stringContaining("Frostfalle")]);
    });
    it("lie in the area in the top view (no extra plate)", () => {
        expect(plates(false)).toEqual([]);
    });
});
