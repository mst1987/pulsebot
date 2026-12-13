// A small stored Forever report for the tests of src/web/report/forever/: three
// boss fights (a wipe and a kill on one boss, a kill on a second), three raiders
// in the roster and one more who is only in the consumables of an older log.
//
// Armsy (Warrior, Arms): flask in every fight, a weaker food in one of three, no
//   elixir, oiled weapon, three haste potions, a chest without enchant.
// Holyone (Priest, Holy): everything but the elixir in the last fight; died in fight 1.
// Lurker (Rogue): in the roster, but not in the consumables; two interrupts.
// Oldlog (Mage): only shares in percent (a report from before the icon lists).

function foreverReport(over = {}) {
    return {
        id: "f1",
        versionId: "forever",
        title: "Hyjal Donnerstag",
        date: "10.12.2026, 20:00:00",
        reportUrl: "https://fresh.warcraftlogs.com/reports/AbC",
        raidProgress: { raids: [{ label: "Hyjal (Forever)" }], bossCount: 5, killCount: 2 },
        timeline: {
            fights: [
                { id: 1, boss: "Rage Winterchill", kill: false, fightPercentage: 53, startTime: 0, endTime: 120000, duration: 120000,
                    deaths: [{ name: "Holyone", type: "Priest", at: 61000, ability: "Frostnova", abilityIcon: "spell_frost_frostnova" }] },
                { id: 2, boss: "Rage Winterchill", kill: true, startTime: 200000, endTime: 400000, duration: 200000, deaths: [] },
                { id: 3, boss: "Anetheron", kill: true, startTime: 500000, endTime: 3800000, duration: 180000, deaths: [] },
            ],
        },
        roster: [
            { name: "Armsy", type: "Warrior", armory: [
                { slot: 15, slotName: "Waffenhand", itemId: 28773, itemName: "Gorehowl", icon: "inv_axe_09", quality: 4, itemLevel: 115, enchant: { status: "ok", enchantId: 2667 } },
                { slot: 4, slotName: "Brust", itemId: 30120, itemName: "Brustplatte", icon: "inv_chest_plate", quality: 4, enchant: { status: "missing" } },
                { slot: 0, slotName: "Kopf", itemId: 30115, itemName: "Helm", icon: "inv_helmet", quality: 3, enchant: { status: "bad", reason: "Glyphe zu schwach" } },
            ] },
            { name: "Holyone", type: "Priest", armory: [] },
            { name: "Lurker", type: "Rogue", armory: [] },
        ],
        consumables: {
            players: [
                {
                    name: "Armsy", type: "Warrior", spec: "Warrior-Arms", fights: [1, 2, 3], weaponOiled: true,
                    used: {
                        flask: [{ id: "1293742", name: "Flask of Natural Precision", icon: "inv_flask_red", fights: [1, 2, 3] }],
                        food: [{ id: "1248422", name: "Steaming Stag Steak", icon: "inv_food_stag", fights: [1] }],
                        elixir: [],
                    },
                    wrong: [{ kind: "food", name: "Dampfendes Hirschsteak", better: "Machtfischsteak" }],
                },
                {
                    name: "Holyone", type: "Priest", spec: "Priest-Holy", fights: [1, 2, 3], weaponOiled: null,
                    used: {
                        flask: [{ id: "17626", name: "Flask of the Titans", icon: "inv_potion_62", fights: [1, 2, 3] }],
                        food: [{ id: "1249519", name: "Mightfish Steak", icon: "inv_food_fish", fights: [1, 2, 3] }],
                        elixir: [{ id: "3223", name: "Troll's Blood Elixir", icon: "inv_potion_80", fights: [1, 2] }],
                    },
                },
                { name: "Oldlog", type: "Mage", flask: 50, food: 100, elixir: 0, weaponOiled: false },
            ],
        },
        potions: {
            types: [{ key: "haste", label: "Hasttrank", icon: "inv_potion_108", itemId: 22838 }],
            players: [{ name: "Armsy", total: 3, byType: { haste: 3 } }],
        },
        players: [
            { name: "Armsy", type: "Warrior", issues: [
                { kind: "noEnchant", slot: 4, severity: "high", label: "ohne Verzauberung", itemName: "Brustplatte" },
                { kind: "badEnchant", slot: 0, severity: "medium", label: "schwach verzaubert", itemName: "Helm" },
            ] },
        ],
        rpb: {
            damage: { players: [{ name: "Armsy", hostile: 12345 }] },
            interrupts: { players: [{ name: "Lurker", count: 2, spells: [{ spellId: 1766, name: "Tritt", icon: "ability_kick", count: 2 }] }] },
        },
        bossUptimes: {
            metrics: [{ key: "sunder", label: "Rüstung zerreißen" }, { key: "curse", label: "Fluch der Elemente" }],
            rows: [
                { boss: "Rage Winterchill", kill: false, sunder: 80, curse: 0 },
                { boss: "Rage Winterchill", kill: true, sunder: 95, curse: 0 },
                { boss: "Anetheron", kill: true, sunder: 90, curse: 0 },
            ],
        },
        sunder: [{ name: "Armsy", type: "Warrior", total: 40, below5: 6 }],
        recommendations: { raid: [], players: [{ name: "Armsy", items: [{ key: "x" }] }] },
        ...over,
    };
}

module.exports = { foreverReport };
