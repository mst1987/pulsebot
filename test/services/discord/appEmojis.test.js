// App-Emojis der Bot-Anwendung (#287): Namensschema, Katalog, Cache, Text-Fallback.
const appEmojis = require("../../../src/services/discord/appEmojis");
const { buildClasses, ROLES } = require("../../../src/config/gameVersions/classes");
const { SIGNUP_STATUSES } = require("../../../src/utils/attendance");
const { DEFAULT_ADDONS } = require("../../../src/services/addons/addonConfig");
const raidPrepTable = require("../../../src/config/data/foreverRaidPrep.json");

describe("services/discord/appEmojis", () => {
    beforeEach(() => appEmojis.resetAppEmojis());

    it("names specs, classes, roles and statuses by the schema", () => {
        expect(appEmojis.specEmojiName("Priest-Shadow")).toBe("eh_priest_shadow");
        expect(appEmojis.specEmojiName("Hunter-BeastMastery")).toBe("eh_hunter_beastmastery");
        expect(appEmojis.specEmojiName("Priest")).toBe("");
        expect(appEmojis.classEmojiName("Warrior")).toBe("eh_class_warrior");
        // the roles and the statuses are flat UI icons now, no longer the WoW icons eh_role_*/eh_status_*
        expect(appEmojis.roleUiEmojiName("tank")).toBe("eh_ui_tank");
        expect(appEmojis.roleUiEmojiName("nonsense")).toBe("");
        expect(appEmojis.statusEmojiName("absence")).toBe("eh_ui_absence");
        expect(appEmojis.uiEmojiName("leader")).toBe("eh_ui_leader");
        // the addon download centre: one WoW icon per default addon
        expect(appEmojis.addonEmojiName("eventhelper-sync")).toBe("eh_addon_eventhelpersync");
        expect(appEmojis.addonEmojiName("")).toBe("");
        expect(appEmojis.emojiCatalog().find((e) => e.name === "eh_addon_levelhelper")).toMatchObject({ icon: "inv_misc_map02", url: expect.stringContaining("inv_misc_map02.jpg") });
    });

    it("takes the addon icons from the configured list plus the defaults, one per name", () => {
        const crafthelper = { id: "pulse-crafthelper", icon: "trade_blacksmithing" };
        const catalog = appEmojis.emojiCatalog({ addons: [crafthelper] });
        expect(catalog.find((e) => e.name === "eh_addon_pulsecrafthelper")).toEqual({
            name: "eh_addon_pulsecrafthelper", icon: "trade_blacksmithing", url: "https://wow.zamimg.com/images/wow/icons/medium/trade_blacksmithing.jpg",
        });
        // the defaults stay, and the whole catalogue grows by exactly the one new addon
        expect(catalog.find((e) => e.name === "eh_addon_levelhelper")).toBeTruthy();
        expect(catalog).toHaveLength(appEmojis.emojiCatalog().length + 1);
        expect(new Set(catalog.map((e) => e.name)).size).toBe(catalog.length);
    });

    it("dedupes a configured default addon against the defaults - the configured entry wins", () => {
        const out = appEmojis.addonEmojiCatalog([{ id: "levelhelper", icon: "inv_misc_book_09" }]);
        const levelhelper = out.filter((e) => e.name === "eh_addon_levelhelper");
        expect(levelhelper).toEqual([expect.objectContaining({ icon: "inv_misc_book_09" })]);
        expect(out).toHaveLength(DEFAULT_ADDONS.length);
    });

    it("gives an addon with an unsafe or missing icon no emoji, and no list only the defaults", () => {
        const out = appEmojis.addonEmojiCatalog([
            { id: "quote", icon: "inv_misc_head_dragon'01" },
            { id: "dash", icon: "inv-misc-map02" },
            { id: "upper", icon: "INV_Misc_Map02" },
            { id: "noicon", icon: "" },
            { icon: "inv_misc_map02" },
            null,
        ]);
        expect(out.map((e) => e.name)).toEqual(appEmojis.addonEmojiCatalog().map((e) => e.name));
        expect(appEmojis.addonEmojiCatalog("nonsense")).toEqual(appEmojis.addonEmojiCatalog());
        expect(appEmojis.emojiCatalog({})).toEqual(appEmojis.emojiCatalog());
        expect(appEmojis.addonEmojiCatalog()).toHaveLength(DEFAULT_ADDONS.length);
    });

    it("lets a default addon's icon stand in for a list entry with an unsafe icon", () => {
        const out = appEmojis.addonEmojiCatalog([{ id: "levelhelper", icon: "inv-misc-map02" }]);
        const levelhelper = out.filter((e) => e.name === "eh_addon_levelhelper");
        const fallback = DEFAULT_ADDONS.find((a) => a.id === "levelhelper").icon;
        expect(levelhelper).toEqual([expect.objectContaining({ icon: fallback })]);
    });

    it("warns when two addons share an emoji name - the first one wins; an overridden default does not warn", () => {
        const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
        try {
            const long = "a-very-long-addon-identifier-that-is-cut";
            const out = appEmojis.addonEmojiCatalog([
                { id: `${long}-one`, icon: "inv_misc_map02" },
                { id: `${long}-two`, icon: "inv_misc_book_09" },
                { id: "levelhelper", icon: "inv_misc_book_09" },
            ]);
            const shared = appEmojis.addonEmojiName(`${long}-one`);
            expect(appEmojis.addonEmojiName(`${long}-two`)).toBe(shared);
            expect(out.filter((e) => e.name === shared)).toEqual([expect.objectContaining({ icon: "inv_misc_map02" })]);
            expect(warn).toHaveBeenCalledTimes(1);
            expect(warn.mock.calls[0][0]).toContain(shared);
        } finally {
            warn.mockRestore();
        }
    });

    it("names the letter tiles and role icons per emoji style — plain has none of its own", () => {
        expect(appEmojis.tileEmojiName("H")).toBe("eh_ta_h");
        expect(appEmojis.tileEmojiName("+", "gold")).toBe("eh_tg_plus");
        expect(appEmojis.tileEmojiName("&", "parchment")).toBe("eh_tp_amp");
        expect(appEmojis.tileEmojiName("7", "arcane")).toBe("eh_ta_7");
        expect(appEmojis.tileEmojiName("h")).toBe("");
        expect(appEmojis.tileEmojiName("Ä")).toBe("");
        expect(appEmojis.tileEmojiName("H", "plain")).toBe("");
        expect(appEmojis.roleEmojiName("tank")).toBe("eh_ra_tank");
        expect(appEmojis.roleEmojiName("healer", "gold")).toBe("eh_rg_healer");
        expect(appEmojis.roleEmojiName("tank", "plain")).toBe("eh_ui_tank");
        expect(appEmojis.roleEmojiName("nonsense")).toBe("");
        // melee is two crossed swords — under a new name, the old sword stays uploaded
        expect(appEmojis.roleEmojiName("melee")).toBe("eh_ra_swords");
        expect(appEmojis.roleEmojiName("melee", "parchment")).toBe("eh_rp_swords");
        expect(appEmojis.roleEmojiName("melee", "plain")).toBe("eh_ui_swords");
        expect(appEmojis.roleUiEmojiName("melee")).toBe("eh_ui_swords");
        const fs = require("fs");
        for (const e of appEmojis.emojiCatalog().filter((x) => /swords/.test(x.name))) expect(fs.existsSync(e.file)).toBe(true);
        // an unknown style is the default
        expect(appEmojis.emojiStyleOf("neon")).toBe("arcane");
        expect(appEmojis.emojiStyleOf(undefined)).toBe("arcane");
        expect(appEmojis.emojiStyleOf("parchment")).toBe("parchment");
        expect(appEmojis.tileEmojiName("H", "neon")).toBe("eh_ta_h");
    });

    it("names a WoW icon once, whether an item or an enchant shows it, and cuts a long name with a hash", () => {
        expect(appEmojis.iconEmojiName("inv_potion_24")).toBe("eh_w_inv_potion_24");
        // 27 characters and more: the first 18, then 8 of a sha1 - unique and at most 32
        const long = "inv_enchant_formulasuperior_01";
        const name = appEmojis.iconEmojiName(long);
        expect(name).toMatch(/^eh_w_inv_enchant_formul_[0-9a-f]{8}$/);
        expect(name).toHaveLength(32);
        expect(appEmojis.iconEmojiName("inv_enchant_formulasuperior_02")).not.toBe(name);
        expect(appEmojis.iconEmojiName("a".repeat(27))).toHaveLength(32);
        expect(appEmojis.iconEmojiName("a".repeat(26))).toBe(`eh_w_${"a".repeat(26)}`);
        for (const bad of ["", null, undefined, "INV_Potion_24", "inv-potion", "inv_potion'1", "a".repeat(81)]) expect(appEmojis.iconEmojiName(bad)).toBe("");
    });

    it("has one emoji per icon of the raid preparation and the enchants, shared between both", () => {
        const enchantTable = require("../../../src/config/data/foreverEnchants.json");
        const catalog = appEmojis.emojiCatalog();
        const byName = new Map(catalog.map((e) => [e.name, e]));
        const flask = raidPrepTable.items["13457"].icon;
        expect(byName.get(appEmojis.iconEmojiName(flask))).toEqual({
            name: appEmojis.iconEmojiName(flask), icon: flask, url: `https://wow.zamimg.com/images/wow/icons/medium/${flask}.jpg`,
        });
        const enchantIcons = Object.values(enchantTable.enchants).map((e) => e.icon).filter(Boolean);
        for (const icon of enchantIcons) expect(byName.get(appEmojis.iconEmojiName(icon))).toMatchObject({ icon });
        // an icon on both sides is one emoji
        const itemIcons = new Set(Object.values(raidPrepTable.items).map((i) => i.icon));
        const shared = enchantIcons.filter((i) => itemIcons.has(i));
        for (const icon of shared) expect(catalog.filter((e) => e.icon === icon && e.name.startsWith("eh_w_"))).toHaveLength(1);
        expect(catalog.some((e) => e.name.startsWith("eh_item_"))).toBe(false);
    });

    it("names the slots of the character sheet", () => {
        expect(appEmojis.slotEmojiName("HEAD")).toBe("eh_slot_head");
        expect(appEmojis.slotEmojiName("FINGER_2")).toBe("eh_slot_finger");
        expect(appEmojis.slotEmojiName("MAIN_HAND")).toBe("eh_slot_mainhand");
        expect(appEmojis.slotEmojiName("BACK")).toBe("eh_slot_back");
        expect(appEmojis.slotEmojiName("SHIRT")).toBe("");
        expect(appEmojis.slotEmojiName("constructor")).toBe("");
        const catalog = appEmojis.emojiCatalog();
        // the back borrows the chest's empty slot (zamimg has no inventoryslot_back)
        expect(catalog.find((e) => e.name === "eh_slot_back").icon).toBe("inventoryslot_chest");
        expect(catalog.find((e) => e.name === "eh_slot_wrists").icon).toBe("inventoryslot_wrists");
        // never the prefix of another bot's emojis
        expect(catalog.some((e) => e.name.startsWith("gb_"))).toBe(false);
    });

    it("has one valid, unique emoji per spec, class, default addon, role, UI icon, tile, styled role, item and slot", () => {
        const catalog = appEmojis.emojiCatalog();
        const classes = buildClasses();
        const specs = classes.reduce((n, c) => n + c.specs.length, 0);
        const styled = Object.values(appEmojis.EMOJI_STYLES).filter(Boolean).length;
        const perStyle = Object.keys(appEmojis.TITLE_TILES).length + ROLES.length;
        const enchants = Object.values(require("../../../src/config/data/foreverEnchants.json").enchants);
        const icons = new Set([...Object.values(raidPrepTable.items), ...enchants].map((e) => e.icon).filter(Boolean)).size;
        const slots = new Set(Object.keys(appEmojis.SLOT_ICONS).map(appEmojis.slotEmojiName)).size; // rings and trinkets share one each
        expect(catalog).toHaveLength(specs + classes.length + DEFAULT_ADDONS.length + appEmojis.UI_ICONS.length + styled * perStyle + icons + slots);
        expect(new Set(catalog.map((e) => e.name)).size).toBe(catalog.length);
        for (const e of catalog) {
            expect(appEmojis.validEmojiName(e.name)).toBe(true);
            if (e.tile) expect(e.name).toMatch(/^eh_[tr][agp]_[a-z0-9]+$/);
            else if (e.file) expect(e.name.startsWith("eh_ui_")).toBe(true);
            else expect(e.url).toBe(`https://wow.zamimg.com/images/wow/icons/medium/${e.icon}.jpg`);
        }
        // every signup status and every role has its flat icon
        for (const status of SIGNUP_STATUSES) expect(appEmojis.UI_ICONS).toContain(status);
        for (const role of ROLES) expect(appEmojis.UI_ICONS).toContain(role);
        expect(catalog.some((e) => e.name.startsWith("eh_status_"))).toBe(false);
        // the WoW role icons are gone with #320 — the setup message was their last reader
        expect(catalog.some((e) => e.name.startsWith("eh_role_"))).toBe(false);
        expect(appEmojis.validEmojiName("Eh-Bad")).toBe(false);
        expect(appEmojis.validEmojiName("x".repeat(33))).toBe(false);
    });

    it("ships every UI icon, tile and styled role icon as a checked-in 128 px PNG within Discord's size limit", () => {
        const fs = require("fs");
        const { MAX_BYTES } = require("../../../src/services/discord/appEmojiSync");
        const { ICONS } = require("../../../scripts/render-ui-emojis");
        for (const e of appEmojis.emojiCatalog().filter((x) => x.file)) {
            // the UI icons are drawn by the script; tiles and styled roles are generated images
            if (!e.tile) expect(Object.keys(ICONS)).toContain(e.icon);
            const buf = fs.readFileSync(e.file);
            expect(buf.length).toBeLessThanOrEqual(MAX_BYTES);
            // PNG signature, then the IHDR's width and height
            expect(buf.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
            expect([buf.readUInt32BE(16), buf.readUInt32BE(20)]).toEqual([128, 128]);
        }
    });

    it("carries the Twitch symbol as the filled, violet exception among the UI icons", () => {
        const { svgFor } = require("../../../scripts/render-ui-emojis");
        expect(appEmojis.UI_ICONS).toContain("twitch");
        expect(appEmojis.uiEmojiName("twitch")).toBe("eh_ui_twitch");
        expect(appEmojis.emojiCatalog().some((e) => e.name === "eh_ui_twitch" && e.file)).toBe(true);
        expect(svgFor("twitch")).toContain("<path fill=\"#9146FF\" stroke=\"none\"");
    });

    it("renders an emoji from a map, or the fallback", () => {
        const map = { eh_ui_tank: { id: "9", name: "eh_ui_tank" }, eh_anim: { id: "8", name: "eh_anim", animated: true } };
        expect(appEmojis.emojiText(map, "eh_ui_tank", "T")).toBe("<:eh_ui_tank:9>");
        expect(appEmojis.emojiText(map, "eh_anim")).toBe("<a:eh_anim:8>");
        expect(appEmojis.emojiText(map, "eh_ui_healer", "💚")).toBe("💚");
        expect(appEmojis.emojiText(null, "eh_ui_tank")).toBe("");
        expect(appEmojis.emojiOption(map, "eh_ui_tank")).toEqual({ id: "9", name: "eh_ui_tank", animated: false });
        expect(appEmojis.emojiOption(map, "missing", "✅")).toEqual({ name: "✅" });
        expect(appEmojis.emojiOption(map, "missing")).toBeUndefined();
    });

    it("reads the application's emojis once and caches them by name", async () => {
        const fetch = jest.fn(async () => new Map([
            ["1", { id: "1", name: "eh_ui_tank" }],
            ["2", { id: "2", name: "someone_elses" }],
        ]));
        const client = { application: { emojis: { fetch } } };
        await appEmojis.loadAppEmojis(client);
        await appEmojis.loadAppEmojis(client);
        expect(fetch).toHaveBeenCalledTimes(1);
        expect(appEmojis.appEmojiMap()).toEqual({ eh_ui_tank: { id: "1", name: "eh_ui_tank", animated: false } });
        expect(appEmojis.emojiFor("eh_ui_tank")).toBe("<:eh_ui_tank:1>");
        expect(appEmojis.emojiFor("eh_ui_healer", "H")).toBe("H");
        await appEmojis.loadAppEmojis(client, { force: true });
        expect(fetch).toHaveBeenCalledTimes(2);
    });

    it("lets a read that was in flight when the cache was reset fall on the floor (#315)", async () => {
        let release;
        const pending = new Promise((resolve) => { release = resolve; });
        const fetch = jest.fn(async () => {
            await pending;
            return new Map([["1", { id: "1", name: "eh_ui_tank" }]]);
        });
        const inFlight = appEmojis.loadAppEmojis({ application: { emojis: { fetch } } });
        // What a suite's beforeEach does between two tests - or a reconnect in the bot.
        appEmojis.resetAppEmojis();
        release();
        await inFlight;
        expect(appEmojis.appEmojiMap()).toEqual({});
        expect(appEmojis.appEmojisLoaded()).toBe(false);
    });

    it("keeps working without a client and retries a failed read only after a while", async () => {
        await expect(appEmojis.loadAppEmojis(null)).resolves.toEqual({});
        await expect(appEmojis.loadAppEmojis({ application: null })).resolves.toEqual({});
        const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
        try {
            const fetch = jest.fn(async () => { throw new Error("offline"); });
            const client = { application: { emojis: { fetch } } };
            await expect(appEmojis.loadAppEmojis(client, { now: 1000 })).resolves.toEqual({});
            await appEmojis.loadAppEmojis(client, { now: 2000 });
            expect(fetch).toHaveBeenCalledTimes(1);
            await appEmojis.loadAppEmojis(client, { now: 1000 + 11 * 60 * 1000 });
            expect(fetch).toHaveBeenCalledTimes(2);
        } finally {
            warn.mockRestore();
        }
    });
});
