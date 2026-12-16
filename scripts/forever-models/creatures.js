// Which creature a sprite key stands for. Every entry names its source; a display nobody could prove stays null
// ("unbelegt") and the build then needs --display, which marks the sprites as a stand-in in meta.json.
//
// The NPC -> display link is server data: the client knows it only for NPCs it has met (creaturecache.wdb), so it
// cannot be read from the client's CASC like CreatureDisplayInfo. For the raid creatures of WoW Forever the display
// comes from the model viewer of Wowhead's forever-ptr NPC pages (the /forever/ pages answer 403), the only source
// for displays (as of 2026-12-16); NPC id and name are checked against a second source where `checked` is true
// (guide, SpellEffect summon or the zone list). Left out on purpose: Raging Rumbler (267629, display 171), Ravus
// (259905, 105317) and Darlissa (259906, 2834) - their displays look like placeholders.

// Warcraft Logs encounter id -> NPC id of the boss whose model stands for the encounter.
const ENCOUNTERS = {
    3337: { npc: 249790 }, // forever-hyjal/bandalar-summit-guardian
    3338: { npc: 250070 }, // forever-hyjal/old-gloomlurker
    3339: { npc: 250081 }, // forever-hyjal/time-lost-battalion
    3340: { npc: 257638 }, // forever-hyjal/sylvestris-dusksong
    3341: { npc: 249787 }, // forever-hyjal/anara-chillwind
    3342: { npc: 253861 }, // forever-hyjal/elder-minderel
    3343: { npc: 250074 }, // forever-hyjal/tracker-stillwind
    3344: { npc: 250076 }, // forever-hyjal/ancient-of-decay
    3345: { npc: 250075 }, // forever-hyjal/gharalis-the-abyssal
    3346: { npc: 250077 }, // forever-hyjal/kathris-the-haunted
    3347: { npc: 250082 }, // forever-hyjal/council-of-thorns
    3348: { npc: 250078 }, // forever-hyjal/nythus-the-dreambound
    3349: { npc: 256466 }, // forever-hyjal/the-wild-king
    3483: { npc: 259866 }, // forever-barrow/well-of-sorrow
    3484: { npc: 259907 }, // forever-barrow/amethrax
    3486: { npc: 259904 }, // forever-barrow/elder-tangleclaw
    3487: { npc: 259911 }, // forever-barrow/del-lynar-songwood
    3489: { npc: 259902 }, // forever-barrow/khalith-the-dreadspinner
    3490: { npc: 259912 }, // forever-barrow/sonya-darkhollow
    3491: { npc: 259867 }, // forever-barrow/chillhowl
    251084: { npc: 10184 }, // forever-ony/onyxia
};

const WOWHEAD = "Display: Wowhead forever-ptr, NPC-Seite (Modellanzeige), Stand 2026-12-16; einzige Quelle für Displays";

// NPC id -> { name, display, source, checked }.
const NPCS = {
    10184: { name: "Onyxia", display: 8570, source: WOWHEAD, checked: false }, // forever-ony/onyxia
    11262: { name: "Onyxian Whelp", display: 397, source: WOWHEAD, checked: false }, // forever-ony/onyxia; Summon Onyxia Whelp 17646
    247016: { name: "Suffused Treant", display: 130229, source: "creaturecache.wdb (Forever-Client, enUS)", checked: true }, // forever-hyjal (Trash)
    249787: { name: "Anara Chillwind", display: 136065, source: WOWHEAD, checked: true }, // forever-hyjal/anara-chillwind
    249790: { name: "Bandalar", display: 136071, source: WOWHEAD, checked: false }, // forever-hyjal/bandalar-summit-guardian
    249823: { name: "Treant", display: 136080, source: WOWHEAD, checked: true }, // forever-hyjal/bandalar-summit-guardian; Force of Nature (1250320 -> 1250350, SpellEffect summon)
    250070: { name: "Old Gloomlurker", display: 140148, source: WOWHEAD, checked: true }, // forever-hyjal/old-gloomlurker
    250071: { name: "Stormwraith", display: 140324, source: WOWHEAD, checked: true }, // forever-hyjal/sylvestris-dusksong; joins the fight
    250073: { name: "Ala'ro", display: 136173, source: WOWHEAD, checked: true }, // forever-hyjal/elder-minderel
    250074: { name: "Tracker Stillwind", display: 136167, source: WOWHEAD, checked: true }, // forever-hyjal/tracker-stillwind
    250075: { name: "Gharalis the Abyssal", display: 138177, source: WOWHEAD, checked: true }, // forever-hyjal/gharalis-the-abyssal
    250076: { name: "Ancient of Decay", display: 137771, source: WOWHEAD, checked: true }, // forever-hyjal/ancient-of-decay
    250077: { name: "Kathris (ghost)", display: 136184, source: WOWHEAD, checked: true }, // forever-hyjal/gharalis-the-abyssal; leaves Gharalis phase 2
    250078: { name: "Nythus the Dreambound", display: 137726, source: WOWHEAD, checked: true }, // forever-hyjal/nythus-the-dreambound
    250079: { name: "Valdrus Blackthorne", display: 136172, source: WOWHEAD, checked: false }, // forever-hyjal/the-wild-king
    250080: { name: "Basaltus", display: 136166, source: WOWHEAD, checked: true }, // forever-hyjal/time-lost-battalion
    250081: { name: "Vaelorian", display: 136165, source: WOWHEAD, checked: true }, // forever-hyjal/time-lost-battalion
    250082: { name: "Elder Sendariel", display: 136168, source: WOWHEAD, checked: true }, // forever-hyjal/council-of-thorns
    250083: { name: "Lady Starsong", display: 136169, source: WOWHEAD, checked: true }, // forever-hyjal/council-of-thorns
    250084: { name: "Baelin Ashleaf", display: 136171, source: WOWHEAD, checked: true }, // forever-hyjal/council-of-thorns
    250085: { name: "Mave Whisperwind", display: 136170, source: WOWHEAD, checked: true }, // forever-hyjal/council-of-thorns
    253861: { name: "Elder Minderel", display: 138023, source: WOWHEAD, checked: true }, // forever-hyjal/elder-minderel
    254160: { name: "Huntress Aelandra", display: 138055, source: WOWHEAD, checked: true }, // forever-hyjal/elder-minderel
    254161: { name: "Huntress Sylandris", display: 138056, source: WOWHEAD, checked: true }, // forever-hyjal/elder-minderel
    256466: { name: "The Wild King", display: 139660, source: WOWHEAD, checked: false }, // forever-hyjal/the-wild-king
    256477: { name: "Druid of the Talon", display: 143674, source: WOWHEAD, checked: true }, // forever-hyjal/elder-minderel
    256478: { name: "Druid of the Claw", display: 144434, source: WOWHEAD, checked: true }, // forever-hyjal/elder-minderel
    256481: { name: "Blackthorne Sentinel", display: 139672, source: WOWHEAD, checked: true }, // forever-hyjal/elder-minderel
    256654: { name: "Wild Spirit", display: 125159, source: WOWHEAD, checked: true }, // forever-hyjal/the-wild-king; Convoke the Spirits 1269510
    256819: { name: "Fragmented Soul", display: 142876, source: WOWHEAD, checked: false }, // forever-hyjal/kathris-the-haunted; Soul Rip / Soul Tether
    257495: { name: "Mist-Forgotten Horror", display: 140156, source: WOWHEAD, checked: true }, // forever-hyjal/old-gloomlurker; Beseech the Mists (1315307 -> 1271853)
    257638: { name: "Sylvestris Dusksong", display: 140306, source: WOWHEAD, checked: true }, // forever-hyjal/sylvestris-dusksong
    259866: { name: "Well of Sorrow", display: 144287, source: WOWHEAD, checked: true }, // forever-barrow/well-of-sorrow
    259867: { name: "Chillhowl", display: 141938, source: WOWHEAD, checked: true }, // forever-barrow/chillhowl
    259902: { name: "Khalith the Dreadspinner", display: 144154, source: WOWHEAD, checked: true }, // forever-barrow/khalith-the-dreadspinner
    259904: { name: "Elder Tangleclaw", display: 145087, source: WOWHEAD, checked: true }, // forever-barrow/elder-tangleclaw
    259907: { name: "Amethrax", display: 144670, source: WOWHEAD, checked: true }, // forever-barrow/amethrax
    259911: { name: "Del'lynar Songwood", display: 142070, source: WOWHEAD, checked: false }, // forever-barrow/del-lynar-songwood
    259912: { name: "Sonya Darkhallow", display: 142071, source: WOWHEAD, checked: false }, // forever-barrow/sonya-darkhollow
    261790: { name: "Astraea", display: 142976, source: WOWHEAD, checked: true }, // forever-hyjal/time-lost-battalion
    263934: { name: "Boulder", display: 143912, source: WOWHEAD, checked: false }, // forever-hyjal/time-lost-battalion; Basaltus Boulder Toss (1291080)
    264341: { name: "Coiled Gallows", display: 144107, source: WOWHEAD, checked: false }, // forever-barrow/khalith-the-dreadspinner; Coiled Gallows 1292099/1292119
    264891: { name: "Corrupted Tear", display: 144303, source: WOWHEAD, checked: true }, // forever-barrow/well-of-sorrow; Summon Corrupted Tear 1293401
    265113: { name: "Foglurker", display: 148230, source: WOWHEAD, checked: true }, // forever-hyjal/old-gloomlurker
    267197: { name: "Onyxian Lair Guard", display: 12891, source: WOWHEAD, checked: false }, // forever-ony/onyxia; Summon Lair Guard 1298427
    267834: { name: "Crystal Revenant", display: 145174, source: WOWHEAD, checked: true }, // forever-barrow/amethrax; at about 15% health
    268428: { name: "Crushing Waters", display: 145450, source: WOWHEAD, checked: true }, // forever-barrow/elder-tangleclaw; Water Totem 1301177
    271308: { name: "Broodweaver Arrax", display: 146609, source: WOWHEAD, checked: true }, // forever-barrow/khalith-the-dreadspinner
};

module.exports = { ENCOUNTERS, NPCS };
