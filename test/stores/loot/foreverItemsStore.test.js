// The WoW Forever item file of the Gear Finder: what an upload must look like, what is stored,
// the status the admin page shows and the lookup by id. The items are made up - no item data in the repo.
const fs = require("fs");
const foreverItems = require("../../../src/stores/loot/foreverItemsStore");
const { tempStoreFile } = require("../../helpers/tempStore");

const item = (id, extra = {}) => ({ id, name: { en: `Item ${id}`, de: `Gegenstand ${id}` }, slot: "chest", cls: 4, sub: 4, ilvl: 60, q: 3, ...extra });
const doc = (count = foreverItems.MIN_ITEMS, extra = {}) => ({
    format: 3, game: "forever", build: " 1.60.1.71309 ", items: Array.from({ length: count }, (_, i) => item(i + 1)), ...extra,
});

let file;
beforeEach(() => {
    file = tempStoreFile("forever-items.json");
    foreverItems.store.useFile(file);
});
afterAll(() => foreverItems.store.useFile(null));

describe("stores/loot/foreverItemsStore", () => {
    describe("validateUpload", () => {
        it("takes a generated file with more than 1000 items", () => {
            expect(foreverItems.validateUpload(doc())).toEqual({ ok: true });
        });

        it.each([
            ["no object", null, "bad_format"],
            ["a list", [], "bad_format"],
            ["another format", doc(1001, { format: 2 }), "bad_format"],
            ["no build", doc(1001, { build: "  " }), "bad_format"],
            ["no item list", doc(1001, { items: {} }), "bad_format"],
            ["1000 items", doc(1000), "too_few"],
        ])("refuses %s", (_label, value, code) => {
            expect(foreverItems.validateUpload(value)).toMatchObject({ ok: false, code, message: expect.any(String) });
        });

        it.each([
            ["no object", null, "kein Objekt"],
            ["no id", { id: 0 }, "id fehlt"],
            ["no English name", { name: { en: "", de: "x" } }, "name.en fehlt"],
            ["no slot", { slot: null }, "slot fehlt"],
            ["no quality", { q: "3" }, "q fehlt"],
            ["no item level", { ilvl: Number.NaN }, "ilvl fehlt"],
        ])("names the first broken item: %s", (_label, change, problem) => {
            const value = doc();
            value.items[4] = change === null ? null : { ...value.items[4], ...change };
            expect(foreverItems.validateUpload(value)).toEqual({ ok: false, code: "bad_item", message: `Item Nr. 5: ${problem}.` });
        });
    });

    describe("saveUpload and status", () => {
        it("shows nothing before the first upload", () => {
            expect(foreverItems.peekData()).toBeNull();
            expect(foreverItems.status()).toEqual({ present: false, count: 0, build: null, uploadedAt: null, uploadedBy: null });
            expect(foreverItems.itemById(1)).toBeNull();
        });

        it("stores the file with who and when, and answers its header", () => {
            const saved = foreverItems.saveUpload(doc(), { by: "Admin", now: 1700000000000 });
            expect(saved).toEqual({ count: 1001, build: "1.60.1.71309", uploadedAt: 1700000000000 });
            const onDisk = JSON.parse(fs.readFileSync(file, "utf8"));
            expect(onDisk).toMatchObject({ format: 3, game: "forever", build: "1.60.1.71309", uploadedAt: 1700000000000, uploadedBy: "Admin", count: 1001 });
            expect(onDisk.items).toHaveLength(1001);
            expect(foreverItems.status()).toEqual({ present: true, count: 1001, build: "1.60.1.71309", uploadedAt: 1700000000000, uploadedBy: "Admin" });
        });

        it("fills missing who and game with empty strings", () => {
            foreverItems.saveUpload(doc(1001, { game: 7 }));
            expect(foreverItems.peekData()).toMatchObject({ game: "", uploadedBy: "", uploadedAt: expect.any(Number) });
        });

        it("replaces the whole file on the next upload", () => {
            foreverItems.saveUpload(doc(), { by: "A", now: 1 });
            foreverItems.saveUpload(doc(1200, { build: "1.60.2" }), { by: "B", now: 2 });
            expect(foreverItems.status()).toMatchObject({ count: 1200, build: "1.60.2", uploadedBy: "B", uploadedAt: 2 });
        });

        it("treats a file of another format as no file", () => {
            fs.writeFileSync(file, JSON.stringify({ format: 2, items: [] }));
            foreverItems.store.useFile(file);
            expect(foreverItems.peekData()).toBeNull();
            expect(foreverItems.status().present).toBe(false);
        });
    });

    describe("itemById", () => {
        it("finds an item by number or numeric string, null for an unknown id", () => {
            foreverItems.saveUpload(doc(), { now: 1 });
            expect(foreverItems.itemById(17)).toMatchObject({ id: 17, name: { en: "Item 17" } });
            expect(foreverItems.itemById("17")).toBe(foreverItems.itemById(17));
            expect(foreverItems.itemById(99999)).toBeNull();
        });

        it("indexes a new upload anew", () => {
            foreverItems.saveUpload(doc(), { now: 1 });
            expect(foreverItems.itemById(5).slot).toBe("chest");
            const next = doc();
            next.items[4] = item(5, { slot: "legs" });
            foreverItems.saveUpload(next, { now: 2 });
            expect(foreverItems.itemById(5).slot).toBe("legs");
        });
    });
});
