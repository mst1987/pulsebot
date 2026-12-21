// A hand-made WoW Forever report in the shape the Warcraft-Logs v1 API gives out:
// it was made while the API did not serve Forever yet (services/logcheck/apiClosed.js),
// so there is no recorded one. Zone and bosses are invented on purpose - the log check takes
// them from the report and knows no Forever encounter list.
//
//   Brokk  Fury warrior       everything right, two elixirs beside the flask, a second necklace for one boss
//   Ayla   Fire mage          wrong flask and food, bare chest, weak bracers, no oil, no ring
//   Elun   Discipline priest  one elixir, no food; nothing settled for the spec
//   Shiv   Combat rogue       nothing at all
//
// Deaths, boss debuffs, Sunder events, interrupts and friendly fire answer for the timeline,
// boss uptimes, Sunder and the RPB parts Forever runs; any other call throws.

const FIGHTS = {
    title: "Forever Testraid",
    zoneName: "Testgewölbe",
    zone: 9001,
    start: 1759990000000,
    end: 1759990400000,
    fights: [
        { id: 1, boss: 0, name: "Trash", start_time: 0, end_time: 50000 },
        { id: 2, boss: 990001, name: "Wächter Eins", kill: true, start_time: 60000, end_time: 160000 },
        { id: 3, boss: 990002, name: "Wächter Zwei", kill: true, start_time: 200000, end_time: 400000 },
    ],
    friendlies: [[1, "Brokk", "Warrior"], [2, "Ayla", "Mage"], [3, "Elun", "Priest"], [4, "Shiv", "Rogue"]]
        .map(([id, name, type]) => ({ id, name, type, fights: [{ id: 1 }, { id: 2 }, { id: 3 }] })),
    enemies: [],
    friendlyPets: [],
};
const BOTH = [{ startTime: 0, endTime: 400000 }];
const FIRST = [{ startTime: 55000, endTime: 165000 }];

/** A worn set: every slot filled, `enchants` by slot, `over` per slot (null = empty). */
function gearSet(enchants, over = {}) {
    return [0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 17].filter((slot) => over[slot] !== null).map((slot) => ({
        id: 3000 + slot, slot, quality: 4, icon: `inv_${slot}.jpg`, name: `Teil ${slot}`, itemLevel: 66,
        ...(enchants[slot] ? { permanentEnchant: enchants[slot] } : {}),
        ...(over[slot] || {}),
    }));
}

// a second necklace without enchant that Brokk wore on trash and at the first boss only
const SWAP = { id: 3901, slot: 1, quality: 3, icon: "inv_swap.jpg", name: "Wechselkette", itemLevel: 60 };
const MAGE = { 0: 2544, 1: 8218, 6: 2544, 7: 8492, 8: 41, 9: 8492, 14: 1889, 15: 7662 };
const ENTRIES = [
    { id: 1, name: "Brokk", type: "Warrior", icon: "Warrior-Fury", total: 900, gear: gearSet({ 0: 1506, 1: 856, 4: 1891, 6: 1506, 7: 911, 8: 1885, 9: 2563, 14: 7667, 15: 1900 }, { 15: { temporaryEnchant: 2506 } }).concat(SWAP) },
    { id: 2, name: "Ayla", type: "Mage", icon: "Mage-Fire", total: 800, gear: gearSet(MAGE, { 11: null }) },
    { id: 3, name: "Elun", type: "Priest", icon: "Priest-Discipline", total: 700, gear: gearSet(MAGE, { 15: { temporaryEnchant: 2629 } }) },
    { id: 4, name: "Shiv", type: "Rogue", icon: "Rogue-Combat", total: 600, gear: gearSet({}) },
];

const pull = (fight, neck) => ({ type: "combatantinfo", fight, sourceID: 1, gear: [{ id: 3000, permanentEnchant: 1506 }, neck] });
const PULLS = [pull(1, { id: 3901 }), pull(2, { id: 3901 }), pull(3, { id: 3001, permanentEnchant: 856 }), pull(3, { id: 3001, permanentEnchant: 856 })];

const aura = (guid, name, bands) => ({ guid, name, abilityIcon: `${guid}.jpg`, bands });
const AURAS = {
    1: [aura(1293742, "Flask of Natural Precision", BOTH), aura(11405, "Elixir of Giants", BOTH), aura(17538, "Elixir of the Mongoose", BOTH), aura(1249519, "Well Fed", BOTH)],
    2: [aura(17626, "Flask of the Titans", BOTH), aura(1249519, "Well Fed", BOTH)],
    3: [aura(17539, "Greater Arcane Elixir", FIRST), aura(1243, "Power Word: Fortitude", BOTH)],
    4: [aura(1243, "Power Word: Fortitude", BOTH)],
};

const POTIONS = [
    { id: 1, name: "Brokk", type: "Warrior", icon: "Warrior-Fury", abilities: [{ guid: 17528, name: "Mighty Rage", total: 2, icon: "rage.jpg" }] },
    { id: 3, name: "Elun", type: "Priest", icon: "Priest-Discipline", abilities: [{ guid: 17531, name: "Restore Mana", total: 3, icon: "mana.jpg" }, { guid: 16666, name: "Demonic Rune", total: 1, icon: "rune.jpg" }] },
];

// Ayla dies on the second boss, Shiv on trash; spell ids are Forever's (seen in real logs).
const DEATHS = [
    { id: 2, name: "Ayla", type: "Mage", fight: 3, timestamp: 260000, killingBlow: { guid: 31944, name: "Doomfire", abilityIcon: "fire.jpg" } },
    { id: 4, name: "Shiv", type: "Rogue", fight: 1, timestamp: 20000, killingBlow: { guid: 1, name: "Melee", abilityIcon: "melee.jpg" } },
];
const deathsTable = (opts) => ({ entries: opts && opts.encounter === 0 ? DEATHS.filter((d) => d.fight === 1) : DEATHS });
const BOSS_DEBUFFS = [{ guid: 9907, name: "Faerie Fire", totalUptime: 80000 }, { guid: 20355, name: "Judgement of Wisdom", totalUptime: 50000 }];
// Brokk builds the stack on each boss and keeps it up
// Sunder as a Forever log writes it: stack-ups to 3, 4 and 5 come twice (the stack-up and
// a refresh at the same time), refreshes carry no stack; the casts view holds the casts
const SUNDER_AT = [61000, 62500, 64000, 65500, 67000, 68500];
const SUNDER = SUNDER_AT.flatMap((timestamp, i) => {
    const hit = { sourceID: 1, targetID: 50, targetInstance: 1, timestamp };
    const refresh = { ...hit, type: "refreshdebuff" };
    if (i === 0) return [{ ...hit, type: "applydebuff" }];
    if (i === 5) return [refresh];
    return i >= 2 ? [{ ...hit, type: "applydebuffstack", stack: i + 1 }, refresh] : [{ ...hit, type: "applydebuffstack", stack: i + 1 }];
});
const SUNDER_CASTS = SUNDER_AT.map((timestamp) => ({ type: "cast", sourceID: 1, targetID: 50, targetInstance: 1, timestamp }));
const INTERRUPTS = { entries: [{ entries: [{ guid: 31972, name: "Grip of the Legion", abilityIcon: "grip.jpg", details: [{ name: "Shiv", type: "Rogue", total: 3, abilities: [{ name: "Kick", total: 3 }] }] }] }] };
const FRIENDLY_FIRE = { entries: [{ name: "Ayla", type: "Mage", total: 1200 }] };

/** What the Forever API answers a key that is not opted into its new rate limits. */
function keyNotOptedInError() {
    const error = "To use the WoW Forever API, the API key must be opted into the new API rate limits. Visit your profile page to opt in.";
    return Object.assign(new Error("Request failed with status code 401"), { status: 401, response: { status: 401, data: { error } } });
}

/** The client; `mock` so that a jest.mock factory may use it. */
function mockForeverWcl() {
    const unexpected = (name) => async () => { throw new Error(`unexpected WCL call for Forever: ${name}`); };
    const detail = (p) => ({ id: p.id, name: p.name, type: p.type, specs: [{ spec: p.icon.split("-")[1] }], combatantInfo: { gear: p.gear } });
    return {
        getFights: jest.fn(async () => FIGHTS),
        getSummary: jest.fn(async () => ({
            totalTime: 300000,
            composition: ENTRIES.map((p) => ({ id: p.id, name: p.name, type: p.type, specs: [{ spec: p.icon.split("-")[1], role: p.name === "Elun" ? "healer" : "dps" }] })),
            playerDetails: { tanks: [], healers: ENTRIES.filter((p) => p.name === "Elun").map(detail), dps: ENTRIES.filter((p) => p.name !== "Elun").map(detail) },
        })),
        getCasts: jest.fn(async (report, start, end, opts) => ({ entries: opts && opts.filter ? POTIONS : ENTRIES })),
        getBuffs: jest.fn(async (report, start, end, opts) => ({ auras: AURAS[opts.sourceid] || [] })),
        // timeline and RPB deaths, boss uptimes, Sunder, RPB interrupts and friendly fire
        getDeaths: jest.fn(async (report, start, end, opts) => deathsTable(opts)),
        getDebuffs: jest.fn(async () => ({ auras: BOSS_DEBUFFS })),
        getAllEvents: jest.fn(async (report, type, start, end, opts) => {
            if (type === "debuffs" && opts && /Sunder Armor/.test(opts.filter || "")) return SUNDER;
            if (type === "casts" && opts && /Sunder Armor/.test(opts.filter || "")) return SUNDER_CASTS;
            // the natural flasks' buff events (consumables/flaskEvents); this report has none of them
            if (type === "buffs" && opts && /\b1293742\b/.test(opts.filter || "")) return [];
            // the gear at each boss pull (gear/mainGear), asked for only when somebody swapped
            if (type === "summary" && opts && /combatantinfo/.test(opts.filter || "")) return PULLS;
            throw new Error(`unexpected WCL call for Forever: getAllEvents ${type}`);
        }),
        getInterrupts: jest.fn(async () => INTERRUPTS),
        getDamageDone: jest.fn(async (report, start, end, opts) => {
            if (opts && opts.targetclass === "player") return FRIENDLY_FIRE;
            throw new Error("unexpected WCL call for Forever: getDamageDone");
        }),
        ...Object.fromEntries(["getDamageTaken", "getHealing", "getEvents"].map((n) => [n, jest.fn(unexpected(n))])),
    };
}

module.exports = { mockForeverWcl, keyNotOptedInError };
