// Which creature a sprite key stands for. Every entry names its source; a display nobody could prove stays null
// ("unbelegt") and the build then needs --display, which marks the sprites as a stand-in in meta.json.
//
// The NPC -> display link is server data: the client knows it only for NPCs it has met (creaturecache.wdb), so it
// cannot be read from the client's CASC like CreatureDisplayInfo.

// Warcraft Logs encounter id -> NPC id of the boss.
const ENCOUNTERS = {
    // Bandalar, Summit Guardian (Hyjal Summit, WoW Forever). NPC 249790: Wowhead Forever search suggestions and the
    // Wowhead tooltip ("Humanoid, Elite"); encounter 3337: Warcraft Logs zone of Hyjal Summit (Forever).
    3337: { npc: 249790 },
};

// NPC id -> { name, display, source }.
const NPCS = {
    249790: { name: "Bandalar, Summit Guardian", display: null, source: "Display unbelegt (kein creaturecache-Eintrag, keine offene Quelle)." },
    // Summoned by Bandalar's "Force of Nature" (spell 1250350, SpellEffect: Effect 28 SUMMON, MiscValue 249823;
    // wago.tools SpellEffect.csv of build 1.60.1.71427), cast through spell 1250320.
    249823: { name: "Treant (Force of Nature)", display: null, source: "NPC aus SpellEffect 1250350; Display unbelegt." },
    // Suffused Treant, Hyjal Summit trash: display 130229 from the local enUS creaturecache.wdb of the Forever client.
    247016: { name: "Suffused Treant", display: 130229, source: "creaturecache.wdb (Forever-Client, enUS)" },
};

module.exports = { ENCOUNTERS, NPCS };
