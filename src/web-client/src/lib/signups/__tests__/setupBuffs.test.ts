import { describe, expect, it } from "vitest";
import { MAGE, PRIEST, TANK, editorData, person } from "../../../test/fixtures/setupEditor";
import { inLang } from "../../../test/i18n";
import type { SetupBuffDef, StoredSetup } from "../../../api";
import { missingFirst, setupCoverage } from "../setupBuffs";

const def = (key: string, providers: string[]): SetupBuffDef => ({ key, label: `de-${key}`, labelEn: `en-${key}`, icon: "x", providers });
const TABLE = {
    raid: [def("intellect", ["mage-fire", "mage-frost", "mage-arcane"]), def("motw", ["druid-feral"])],
    party: [def("windfury", ["shaman-enhancement"])],
    debuffs: [def("armor", ["warrior-protection"])],
};
const cover = (setup: Partial<StoredSetup> = {}, table = TABLE) => {
    const data = editorData({ buffTable: table }, setup);
    return setupCoverage(data, data.setup!);
};

describe("setupCoverage", () => {
    it("says what is there and who brings it, from the groups alone", () => {
        const c = cover();
        expect(c.raid[0]).toMatchObject({ key: "intellect", present: true, by: [{ userId: MAGE.userId, character: MAGE.character, group: 1 }] });
        expect(c.raid[1]).toMatchObject({ key: "motw", present: false, by: [], waiting: [] });
        expect(c.debuffs[0].by.map((b) => b.userId)).toEqual([TANK.userId]);
    });

    it("names who could bring a missing one from the bench or \"Angemeldet\", also with a further character", () => {
        const druid = person("u-druid", "Fell", { spec: "druid-feral" });
        const twink = person("u-two", "Haupt", {
            spec: "mage-fire",
            characters: [{ character: "Zweit", spec: "druid-feral", role: "melee", status: "signed", priority: 1, classId: "druid", classColor: "#ff7c0a", classLabel: "", specLabel: "", specIcon: "" }],
        });
        expect(cover({ bench: [druid], pool: [twink, PRIEST] }).raid[1].waiting.map((w) => w.character)).toEqual(["Zweit", "Fell"]);
    });

    it("keeps a required buff missing when the server says so, though somebody could bring it", () => {
        const shaman = person("u-s", "Donner", { spec: "shaman-enhancement" });
        const checks = { ...editorData().setup!.checks, buffs: { ok: false, required: [{ key: "windfury", label: "", present: false }], raid: [], party: [] } };
        const [windfury] = cover({ groups: [{ index: 2, slots: [shaman] }], checks }).party;
        expect(windfury).toMatchObject({ required: true, present: false });
        expect(windfury.by).toHaveLength(1);
    });

    it("takes a shaman per air totem, the required one first", () => {
        const air = (key: string) => ({ ...def(key, ["shaman-enhancement"]), slot: "air" });
        const table = { raid: [air("windfury"), air("graceOfAir"), def("strength", ["shaman-enhancement"])], party: [], debuffs: [] };
        const shaman = (id: string) => person(id, id, { spec: "shaman-enhancement" });
        const there = (setup: Partial<StoredSetup>) => cover(setup, table).raid.filter((b) => b.present).map((b) => b.key);
        expect(there({ groups: [{ index: 1, slots: [shaman("a")] }] })).toEqual(["windfury", "strength"]);
        expect(there({ groups: [{ index: 1, slots: [shaman("a")] }, { index: 2, slots: [shaman("b")] }] })).toEqual(["windfury", "graceOfAir", "strength"]);
        const checks = { ...editorData().setup!.checks, buffs: { ok: true, required: [{ key: "graceOfAir", label: "", present: true }], raid: [], party: [] } };
        expect(there({ groups: [{ index: 1, slots: [shaman("a")] }], checks })).toEqual(["graceOfAir", "strength"]);
    });

    it("says the whole class, or the one spec", () => {
        const c = cover({}, { raid: [def("a", ["Mage-Fire", "Mage-Frost", "Mage-Arcane"]), def("b", ["Priest-Shadow"])], party: [], debuffs: [] });
        expect(c.raid[0].from).toEqual(["Magier"]);
        expect(c.raid[1].from).toHaveLength(1);
        expect(c.raid[1].from[0]).not.toBe("Priester");
    });

    it("speaks the menu's language and copes without a table", async () => {
        expect(cover().raid[0].name).toBe("de-intellect");
        await inLang("en", () => expect(cover().raid[0].name).toBe("en-intellect"));
        const data = editorData();
        expect(setupCoverage({ ...data, buffTable: undefined }, data.setup!)).toEqual({ raid: [], party: [], debuffs: [] });
    });
});

describe("missingFirst", () => {
    it("puts required gaps first, then the others, then what is there", () => {
        const base = { name: "", icon: "", by: [], waiting: [], from: [] };
        const list = [
            { ...base, key: "there", required: true, present: true }, { ...base, key: "gap", required: false, present: false }, { ...base, key: "must", required: true, present: false },
        ];
        expect(missingFirst(list).map((b) => b.key)).toEqual(["must", "gap", "there"]);
    });
});
