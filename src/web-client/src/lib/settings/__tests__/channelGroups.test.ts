import { describe, expect, it } from "vitest";
import { categoryLabel, channelGroups } from "../channelGroups";

describe("categoryLabel", () => {
    it("drops frame and ornament characters around the name", () => {
        expect(categoryLabel("╭ ・ Welcome & Information")).toBe("Welcome & Information");
        expect(categoryLabel("╭ ・WoW Forever")).toBe("WoW Forever");
        expect(categoryLabel("━━ 📢 Raids 2026 ━━")).toBe("Raids 2026");
        expect(categoryLabel("Raid")).toBe("Raid");
    });

    it("keeps a name of ornaments only", () => {
        expect(categoryLabel(" ━━━ ")).toBe("━━━");
    });
});

const ch = (id: string, category: string) => ({ id, name: `c${id}`, category });

describe("channelGroups", () => {
    it("groups by category in list order, channels without one first", () => {
        const groups = channelGroups([ch("1", "Raid"), ch("2", ""), ch("3", "Talk"), ch("4", "Raid")]);
        expect(groups.map(([cat, list]) => [cat, list.map((c) => c.id)])).toEqual([
            ["", ["2"]],
            ["Raid", ["1", "4"]],
            ["Talk", ["3"]],
        ]);
    });

    it("leaves out the empty no-category group", () => {
        expect(channelGroups([ch("1", "Raid")]).map(([cat]) => cat)).toEqual(["Raid"]);
    });

    it("keeps the names as Discord sends them", () => {
        const [[, list]] = channelGroups([{ id: "9", name: "twitch-live", category: "" }]);
        expect(list[0].name).toBe("twitch-live");
    });
});
