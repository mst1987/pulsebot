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
        expect(parseArmoryInput(raw, version)).toEqual({ name, realm, link: true });
    });

    it("nimmt einen bloßen Namen, so wie ihn das Spiel schreibt", () => {
        expect(parseArmoryInput("  devi   re ", "forever")).toEqual({ name: "Devi Re", realm: "", link: false });
        expect(parseArmoryInput("Ólaf", "tbc")).toEqual({ name: "Ólaf", realm: "", link: false });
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
