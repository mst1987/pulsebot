// settingsMigration: every server that plays WoW Forever and has no Forever top
// items yet gets the researched BiS weapons and trinkets once
// (src/config/data/forever/foreverTopItems.json).
jest.mock("fs", () => require("../../helpers/memoryFs").memoryFs());

const fs = require("fs");
const { settingsPath } = require("../../../src/config/paths");
const { migrateForeverTopItems, migrateSettings } = require("../../../src/stores/settings/settingsMigration");
const configStore = require("../../../src/stores/settings/configStore");
const { topItemIds } = require("../../../src/services/loot/topItems");
const { items: SEED } = require("../../../src/config/data/forever/foreverTopItems.json");

const CONFIG_FILE = settingsPath("config.json");
const NAMES_FILE = settingsPath("category-names.json");
const FRESH = "1400000000000000001";
const PUGS = "1400000000000000002";
const TBC = "1400000000000000003";
const CAT_FRESH = "1500000000000000001";
const CAT_PUGS = "1500000000000000002";
const CAT_TBC = "1500000000000000003";
const stored = () => JSON.parse(fs.__store.get(CONFIG_FILE));
const servers = { servers: [{ guildId: FRESH, label: "" }, { guildId: PUGS, label: "" }, { guildId: TBC, label: "" }] };
const own = [{ id: 1, name: "Eigen", iconUrl: "", quality: 4 }];

function setup(extra = {}) {
    fs.__store.set(CONFIG_FILE, JSON.stringify({
        guildId: FRESH, discordServers: servers, mainVersion: "tbc",
        categoryVersion: { [CAT_FRESH]: "forever", [CAT_PUGS]: "forever", [CAT_TBC]: "tbc" },
        ...extra,
    }));
    fs.__store.set(NAMES_FILE, JSON.stringify({ guilds: { [FRESH]: { [CAT_FRESH]: "Fresh" }, [PUGS]: { [CAT_PUGS]: "PuGs" }, [TBC]: { [CAT_TBC]: "Raids" } } }));
}

beforeEach(() => {
    fs.__store.clear();
    configStore.useFile(null);
});

describe("stores/settings/settingsMigration migrateForeverTopItems", () => {
    it("seeds the empty Forever list of every Forever server with id, name, icon and quality", () => {
        setup();
        const lines = migrateForeverTopItems();
        expect(lines).toEqual([`config.json: ${SEED.length} Forever-Top-Item(s) (BiS-Waffen und Schmuckstücke) angelegt -> ${FRESH}, ${PUGS}`]);
        const file = stored();
        const list = file.serverSettings[FRESH].topItems.forever;
        expect(list).toHaveLength(SEED.length);
        expect(list[0]).toEqual({ id: SEED[0].id, name: SEED[0].name, iconUrl: "", quality: SEED[0].quality });
        expect(file.serverSettings[PUGS].topItems.forever).toEqual(list);
        const config = configStore.getConfig();
        expect(topItemIds(PUGS, "forever", { config }).has(SEED[0].id)).toBe(true);
    });

    it("leaves a filled Forever list and the other blocks of a server alone", () => {
        setup({ serverSettings: { [FRESH]: { botLanguage: "en", topItems: { forever: own } } } });
        expect(migrateForeverTopItems()[0]).toContain(`-> ${PUGS}`);
        expect(stored().serverSettings[FRESH]).toEqual({ botLanguage: "en", topItems: { forever: own } });
    });

    it("skips servers that do not play Forever and never touches a TBC list", () => {
        const tbcList = [{ id: 32837, name: "Warglaive of Azzinoth", iconUrl: "", quality: 5 }];
        setup({ serverSettings: { [TBC]: { topItems: { tbc: tbcList } }, [PUGS]: { topItems: { tbc: tbcList } } } });
        migrateForeverTopItems();
        const file = stored();
        expect(file.serverSettings[TBC]).toEqual({ topItems: { tbc: tbcList } });
        expect(file.serverSettings[PUGS].topItems.tbc).toEqual(tbcList);
        expect(file.serverSettings[PUGS].topItems.forever).toHaveLength(SEED.length);
    });

    it("never counts a server by the main version: only an explicit category version makes it a Forever server", () => {
        // Prod: mainVersion forever, the TBC server's categories (and every non-raid
        // category) have no entry of their own - they must not be seeded.
        setup({ mainVersion: "forever", categoryVersion: { [CAT_PUGS]: "forever" } });
        expect(migrateForeverTopItems()).toEqual([`config.json: ${SEED.length} Forever-Top-Item(s) (BiS-Waffen und Schmuckstücke) angelegt -> ${PUGS}`]);
        const file = stored();
        expect(file.serverSettings[FRESH]).toBeUndefined();
        expect(file.serverSettings[TBC]).toBeUndefined();
    });

    it("sets no mark without a Forever server, so a later start seeds once one exists", () => {
        setup({ mainVersion: "forever", categoryVersion: { [CAT_TBC]: "tbc" } });
        expect(migrateForeverTopItems()).toEqual([]);
        expect(stored().serverSettings).toBeUndefined();
        configStore.writeStored({ ...stored(), categoryVersion: { [CAT_TBC]: "tbc", [CAT_FRESH]: "forever" } });
        expect(migrateForeverTopItems()[0]).toContain(`-> ${FRESH}`);
        expect(stored().serverSettings[FRESH].topItems.forever).toHaveLength(SEED.length);
    });

    it("keeps an error to itself: a warning, no mark, and migrateSettings goes on", () => {
        setup();
        const foreverItemsStore = require("../../../src/stores/loot/foreverItemsStore");
        const spy = jest.spyOn(foreverItemsStore, "itemById").mockImplementation(() => { throw new Error("kaputt"); });
        const warn = jest.fn();
        try {
            const { changes, error } = migrateSettings({ log: jest.fn(), warn });
            expect(error).toBeUndefined();
            expect(changes.some((line) => line.includes("Forever-Top-Item(s)"))).toBe(false);
            expect(warn).toHaveBeenCalledWith(expect.stringContaining("Forever-Top-Items fehlgeschlagen (kaputt)"));
        } finally {
            spy.mockRestore();
        }
        expect(migrateForeverTopItems()[0]).toContain(`-> ${FRESH}, ${PUGS}`);
    });

    it("runs once: items the orga switched off later are never re-added", () => {
        setup();
        migrateForeverTopItems();
        configStore.writeStored({ ...stored(), serverSettings: { ...stored().serverSettings, [FRESH]: { topItems: { forever: [] } } } });
        const after = fs.__store.get(CONFIG_FILE);
        expect(migrateForeverTopItems()).toEqual([]);
        expect(fs.__store.get(CONFIG_FILE)).toBe(after);
        expect(stored().serverSettings[FRESH].topItems.forever).toEqual([]);
    });

    it("runs as part of migrateSettings with its log line", () => {
        setup();
        const { changes, error } = migrateSettings({ log: jest.fn(), warn: jest.fn() });
        expect(error).toBeUndefined();
        expect(changes.some((line) => line.includes("Forever-Top-Item(s)"))).toBe(true);
        expect(stored().serverSettings[FRESH].topItems.forever).toHaveLength(SEED.length);
    });
});
