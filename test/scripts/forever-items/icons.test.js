// scripts/forever-items/icons.js: icon names from the wowdev community listfile.
const { parseListfile, iconLines, iconName, FALLBACK_ICON } = require("../../../scripts/forever-items/icons");

const LISTFILE = [
    "132940;interface/icons/INV_Gauntlets_06.blp",
    "134955;Interface/Icons/inv_shield_09.BLP",
    "123;interface/icons/sub/nested.blp",
    "124;world/maps/azeroth.blp",
    "bad;interface/icons/x.blp",
    "",
].join("\r\n");

describe("icons", () => {
    it("maps only interface/icons/*.blp, lowercase without extension", () => {
        expect([...parseListfile(LISTFILE)]).toEqual([[132940, "inv_gauntlets_06"], [134955, "inv_shield_09"]]);
    });

    it("keeps only the icon lines for the cache", () => {
        expect(parseListfile(iconLines(LISTFILE))).toEqual(parseListfile(LISTFILE));
        expect(iconLines(LISTFILE)).not.toContain("azeroth");
    });

    it("falls back to the question mark", () => {
        const icons = parseListfile(LISTFILE);
        expect(iconName(icons, 132940)).toBe("inv_gauntlets_06");
        expect(iconName(icons, 1)).toBe(FALLBACK_ICON);
        expect(iconName(icons, 0)).toBe("inv_misc_questionmark");
    });
});
