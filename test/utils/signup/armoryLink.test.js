// Welcher Charakter mit einem Namen oder einem eingefügten Link gemeint ist (utils/signup/armoryLink.js).
const { parseArmoryInput } = require("../../../src/utils/signup/armoryLink");

describe("utils/signup/armoryLink", () => {
    it.each([
        ["https://worldofwarcraft.blizzard.com/de-de/forever/eu/armory/character/devi-re", "forever", "Devi Re", ""],
        ["https://worldofwarcraft.blizzard.com/en-gb/forever/eu/armory/character/devi-re/equipment?x=1#y", "forever", "Devi Re", ""],
        ["https://classic-armory.org/character/eu/tbc-anniversary/thunderstrike/brokk", "tbc", "Brokk", "thunderstrike"],
        ["classic-armory.org/character/eu/tbc-anniversary/Thunderstrike/BROKK/", "tbc", "Brokk", "thunderstrike"],
        ["https://fresh.warcraftlogs.com/character/eu/thunderstrike/br%C3%B6kk", "tbc", "Brökk", "thunderstrike"],
    ])("liest %s", (raw, version, name, realm) => {
        expect(parseArmoryInput(raw, version)).toEqual({ name, realm, region: "eu", link: true });
    });

    it("nimmt einen bloßen Namen, so wie ihn das Spiel schreibt", () => {
        expect(parseArmoryInput("  devi   re ", "forever")).toEqual({ name: "Devi Re", realm: "", region: "", link: false });
        expect(parseArmoryInput("Ólaf", "tbc")).toEqual({ name: "Ólaf", realm: "", region: "", link: false });
    });

    it("trennt „Name-Realm“ nur, wo es Realms gibt", () => {
        expect(parseArmoryInput("brokk-Die Aldor", "tbc")).toMatchObject({ name: "Brokk", realm: "Die Aldor" });
        expect(parseArmoryInput("devi-re", "forever")).toMatchObject({ name: "Devi Re", realm: "" });
    });

    it("nennt die Region des Links, nicht seine Sprache", () => {
        expect(parseArmoryInput("https://worldofwarcraft.blizzard.com/en-us/forever/us/armory/character/devi-re", "forever").region).toBe("us");
        expect(parseArmoryInput("https://a.test/en-us/character/thunderstrike/brokk", "tbc").region).toBe("");
    });

    it.each([
        ["", "eingeben"],
        ["Devi123", "weder ein Name"],
        ["https://www.wowhead.com/forever/item=19019", "steht kein Charakter"],
        ["https://www.warcraftlogs.com/character/id/12345", "steht kein Charakter"],
        ["https://x.de/character/%", "steht kein Charakter"],
    ])("lehnt %p ab", (raw, text) => {
        expect(parseArmoryInput(raw, "forever").error).toContain(text);
    });
});

describe("parseArmoryInput / a leading ß", () => {
    const { parseArmoryInput } = require("../../../src/utils/signup/armoryLink");

    test("a typed name and a link keep the ß", () => {
        expect(parseArmoryInput("ßalbina ßäm", "forever").name).toBe("ßalbina ßäm");
        expect(parseArmoryInput("https://worldofwarcraft.blizzard.com/de-de/forever/eu/armory/character/%C3%9Falbina-%C3%9F%C3%A4m", "forever").name).toBe("ßalbina ßäm");
    });
});
