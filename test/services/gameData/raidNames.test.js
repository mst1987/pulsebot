// Raid and boss labels of hotfix lines fold onto our Forever names: leading "The" and "(…)" do not matter, short
// boss forms become the full name, curly apostrophes become straight ones, a boss decides its instance, and
// unknown names stay as written.
const { resolveRaidBoss, cleanName, nameKey } = require("../../../src/services/gameData/raidNames");

describe("raidNames", () => {
    it("cleans apostrophes and spaces", () => {
        expect(cleanName("  Del’lynar   Songwood ")).toBe("Del'lynar Songwood");
        expect(cleanName("Onyxia‘s Lair")).toBe("Onyxia's Lair");
        expect(nameKey("The Barrow Deeps (Heroic)")).toBe("barrow deeps");
    });

    it("maps instance spellings onto one English name", () => {
        expect(resolveRaidBoss("The Barrow Deeps", "")).toEqual({ raid: "Barrow Deeps", boss: "" });
        expect(resolveRaidBoss("Barrow Deeps", "")).toEqual({ raid: "Barrow Deeps", boss: "" });
        expect(resolveRaidBoss("Hyjal Summit (Forever)", "")).toEqual({ raid: "Hyjal Summit", boss: "" });
        expect(resolveRaidBoss("Onyxia’s Lair", "")).toEqual({ raid: "Onyxia's Lair", boss: "" });
    });

    it("folds short boss forms onto the full name", () => {
        expect(resolveRaidBoss("The Barrow Deeps", "Khalith")).toEqual({ raid: "Barrow Deeps", boss: "Khalith the Dreadspinner" });
        expect(resolveRaidBoss("Hyjal Summit", "Kathris")).toEqual({ raid: "Hyjal Summit", boss: "Kathris the Haunted" });
        expect(resolveRaidBoss("Hyjal Summit", "Bandalar")).toEqual({ raid: "Hyjal Summit", boss: "Bandalar, Summit Guardian" });
        expect(resolveRaidBoss("Hyjal Summit", "Wild King")).toEqual({ raid: "Hyjal Summit", boss: "The Wild King" });
        expect(resolveRaidBoss("Barrow Deeps", "Darlissa")).toEqual({ raid: "Barrow Deeps", boss: "Ravus and Darlissa" });
        expect(resolveRaidBoss("Barrow Deeps", "Del’lynar Songwood")).toEqual({ raid: "Barrow Deeps", boss: "Del'lynar Songwood" });
    });

    it("maps a known alternative final boss name onto the final boss", () => {
        expect(resolveRaidBoss("The Barrow Deeps", "Sonya Darkhallow")).toEqual({ raid: "Barrow Deeps", boss: "Sonya Darkhollow" });
    });

    it("lets the boss decide the instance", () => {
        expect(resolveRaidBoss("Hyjal Summit", "Onyxia")).toEqual({ raid: "Onyxia's Lair", boss: "Onyxia" });
        expect(resolveRaidBoss("Onyxia", "")).toEqual({ raid: "Onyxia's Lair", boss: "Onyxia" });
    });

    it("keeps unknown names as written, short forms need four letters", () => {
        expect(resolveRaidBoss("Karazhan", "Prince Malchezaar")).toEqual({ raid: "Karazhan", boss: "Prince Malchezaar" });
        expect(resolveRaidBoss("Dungeons and Raids", "")).toEqual({ raid: "Dungeons and Raids", boss: "" });
        expect(resolveRaidBoss("Hyjal Summit", "Old")).toEqual({ raid: "Hyjal Summit", boss: "Old" });
    });
});
