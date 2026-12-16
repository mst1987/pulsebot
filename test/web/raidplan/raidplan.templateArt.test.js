// A template card shows its raid's picture while no board is filled: templateView hands it over as `art`, the
// same picture the event pages show (an uploaded one first, else Blizzard's zone art; embedLook.webRaidArt).
const path = require("path");
const raidplan = require("../../../src/web/raidplan/raidplan");
const templateStore = require("../../../src/stores/raidplan/raidplanTemplateStore");
const raidArtStore = require("../../../src/stores/events/raidArtStore");
const { raidArtUrl } = require("../../../src/services/events/embedLook");
const { tempStoreFile } = require("../../helpers/tempStore");

// the library is per server (#945)
const S = "100000000000000001";
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32)]);

beforeAll(() => {
    templateStore.useFile(tempStoreFile("template-art.json"));
    raidArtStore.useDir(path.dirname(tempStoreFile("raid-art/x.json")));
});
afterAll(() => {
    templateStore.useFile();
    raidArtStore.useDir();
});

describe("the raid picture of a template", () => {
    it("is the zone art of its first instance without an upload", () => {
        const { template } = templateStore.createTemplate(S, { name: "BT", instanceIds: ["bt"] });
        expect(raidplan.templateView(template).art).toBe(raidArtUrl("black-temple"));
    });

    it("is the uploaded picture once a super admin stored one (WoW Forever's loading screens)", () => {
        const { template } = templateStore.createTemplate(S, { name: "Barrow", instanceIds: ["forever-barrow"] });
        expect(raidArtStore.saveArt("forever-barrow", JPG).ok).toBe(true);
        expect(raidplan.templateView(template).art).toMatch(/^\/raid-art\/forever-barrow\?v=\d+$/);
    });

    it("is empty when the template's instance is unknown", () => {
        const { template } = templateStore.createTemplate(S, { name: "BT", instanceIds: ["bt"] });
        expect(raidplan.templateView({ ...template, instanceIds: ["nope"] }).art).toBe("");
    });
});
