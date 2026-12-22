// The notes with their text for the setup editor (docs/vermerke.md): what counts on the
// server of the raid, the weightiest first, a shared one with its server's name.
jest.mock("../../../src/stores/settings/settingsStore", () => ({
    ...jest.requireActual("../../../src/stores/settings/settingsStore"),
    getConfig: jest.fn(() => ({
        discordServers: {
            servers: [{ guildId: "A", label: "" }, { guildId: "B", label: "Talkgilde" }],
            links: [{ from: "A", to: "B", channelId: "1400000000000000011", lang: "", versions: [], shareNotes: true }],
        },
    })),
}));

const { tempStoreFile } = require("../../helpers/tempStore");
const notes = require("../../../src/stores/roster/userNotesStore");
const { notesFor, byWeight } = require("../../../src/services/vermerke/vermerkeNotes");

const by = { by: "1", byName: "Orga", name: "Zed" };

beforeEach(() => notes.useFile(tempStoreFile("user-notes.json")));
afterAll(() => notes.useFile(null));

describe("services/vermerke/vermerkeNotes", () => {
    it("sorts by level, then by date", () => {
        const entry = (id, level, at) => ({ id, level, at });
        expect(byWeight([entry("a", "hint", 9), entry("b", "warning", 1), entry("c", "warning", 5), entry("d", "shadowban", 0)]).map((e) => e.id))
            .toEqual(["d", "c", "b", "a"]);
    });

    it("gives the counting entries only, a shared one with its server", () => {
        const old = notes.addEntry("A", "u1", { level: "warning", reason: "loot", text: "alt" }, by);
        notes.archiveEntry("A", "u1", old.id, { archived: true, by: "1", byName: "Orga" });
        notes.addEntry("A", "u1", { level: "hint", reason: "loot", text: "neu" }, by);
        notes.addEntry("B", "u1", { level: "shadowban", reason: "behavior", text: "drüben", shared: true }, by);
        notes.addEntry("B", "u2", { level: "warning", reason: "behavior", text: "nicht geteilt" }, by);
        const out = notesFor("A", ["u1", "u2", "u3"]);
        expect(Object.keys(out)).toEqual(["u1"]);
        expect(out.u1.map((e) => [e.level, e.text, e.originName])).toEqual([["shadowban", "drüben", "Talkgilde"], ["hint", "neu", undefined]]);
    });
});
