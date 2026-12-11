// The tactic profiles that come with the bot ("Mitgeliefert"): one boss guide per WoW Forever boss, offered in the library of
// every server for plans of the version "forever" and read-only (raidplanProfileStore lists them after the server's own, update
// and delete refuse them). Nothing is stored: the id `def:<bossKey>` always resolves to this file, so a board that names one
// (`board.profileId`) keeps its name.
//
// Sources (as of 2026-12-11): wowhead.com/forever (guides 35415 Barrow Deeps, 35417 Hyjal Summit; npc and spell tooltips under
// nether.wowhead.com/forever), talentsforever.com/raids/barrow-deeps and /hyjal-summit, conquestcapped.com/guides/wow-forever/,
// method.gg/wow-forever/raids/, warcrafttavern.com/forever/guides/onyxias-lair/, playhub.com/blog/wow-forever/onyxias-lair-raid-guide-608243.
//
// Rule: a step only for an ability two sources describe alike; the ability keeps its in-game (English) name, the sentence says only
// what the sources say (no numbers, timers or phases of our own; no damage or shield values at all - a patch changes them and a
// read-only tactic could never be corrected). Participants are role groups at most (a guide is for any raid),
// targets only Forever mobs of the catalog (raidplanCatalogDefaults.js). A boss without such an ability gets the note only
// (Gharalis the Abyssal, Nythus the Dreambound, The Wild King); Ravus and Darlissa, Del'lynar Songwood and Sonya Darkhollow get
// none (the sources disagree or are missing). German and English: `name`/`nameEn`, `notes`/`notesEn`, `sentence`/`sentenceEn`
// (the client shows the user's language; the board gets the German or English sentence when the tactic is applied).
const { MOBS } = require("./raidplanCatalogDefaults");

const DEFAULT_PREFIX = "def:";
const CATEGORY = "Bosskunde";
const CATEGORY_EN = "Boss guide";
const VERSION = "forever";

const NOTE_END = "Mitgeliefert: aus zwei Quellen belegt, Stand 11.12.2026. Fähigkeiten heißen wie im Spiel (englisch).";
const NOTE_END_EN = "Shipped with the bot: confirmed by two sources, as of 11 Dec 2026. Abilities carry their in-game names.";

const NO_TIMING = { kind: "", from: null, to: null, text: "" };
const phase = (n) => ({ kind: "phase", from: n, to: null, text: "" });

const mobName = new Map(MOBS.map((m) => [m.id, m.name]));
/** A mob target of the catalog by its slug (`d:f-<slug>`), with the catalog's name; the icon stays empty like the catalog's. */
const mob = (slug) => ({ kind: "mob", ref: `d:f-${slug}`, name: mobName.get(`d:f-${slug}`) || "", icon: "" });

/** One step: action, role groups, German and English sentence, mob slugs, timing. */
const step = (action, roles, de, en, mobs = [], timing = NO_TIMING) => ({
    action, participants: roles.map((r) => `role:${r}`), sentence: de, sentenceEn: en, targets: mobs.map(mob), timing,
});

const GUIDES = [
    // ---- Barrow Deeps -----------------------------------------------------------------------------------------------
    {
        bossKey: "forever-barrow/chillhowl", name: "Chillhowl",
        notes: "Frostkampf mit vielen Flächen: verteilt stehen, Flächen sofort verlassen, die Tanks wechseln wegen Bitter Cold.",
        notesEn: "A frost fight with many areas: stand spread, leave areas at once, the tanks swap because of Bitter Cold.",
        steps: [
            step("swap", ["tank"], "Rime Slam: Tankwechsel wegen der Stapel von Bitter Cold.", "Rime Slam: tank swap because of the Bitter Cold stacks."),
            step("note", [], "Snowlder Toss: der markierte Spieler geht vom Raid weg (5 Meter).", "Snowlder Toss: the marked player moves away from the raid (5 yards)."),
            step("note", [], "Stalagmite Upheaval: mindestens 5 Meter auseinander stehen.", "Stalagmite Upheaval: stand at least 5 yards apart."),
            step("note", [], "Frigid Squall: dreimal im Kampf, 10 Sekunden; weglaufen, auch die Tanks.", "Frigid Squall: three times per fight, 10 seconds; run out, the tanks too."),
            step("note", [], "Blizzard: aus der Fläche gehen.", "Blizzard: move out of the area."),
            step("note", [], "Furious Smash: mehr als 20 Meter Abstand halten.", "Furious Smash: keep more than 20 yards away."),
            step("tank", ["tank"], "Snowdrift: raus aus der Fläche, der Tank zieht den Boss heraus.", "Snowdrift: get out of the area, the tank pulls the boss out of it."),
        ],
    },
    {
        bossKey: "forever-barrow/khalith-the-dreadspinner", name: "Khalith the Dreadspinner",
        notes: "Khalith fixiert Spieler, Broodweaver Arrax wird getankt; Netze befreien, Gift bannen.",
        notesEn: "Khalith fixates players, Broodweaver Arrax is tanked; free the webbed, remove the poison.",
        steps: [
            step("kite", [], "Fixate: Khalith im Kreis um Arrax führen.", "Fixate: lead Khalith in a circle around Arrax.", ["broodweaver-arrax"]),
            step("note", [], "Coiled Gallows: Netze zerstören und die Gefangenen befreien.", "Coiled Gallows: destroy the webs and free the trapped players."),
            step("tank", ["tank"], "Dreadful Pierce: hoher körperlicher Schaden auf den Tank; Cooldown nutzen.", "Dreadful Pierce: heavy physical damage on the tank; use a cooldown.", ["broodweaver-arrax"]),
            step("dispel", [], "Ruinous Blight: Gift entfernen (Paladin, Druide, Schamane).", "Ruinous Blight: remove the poison (paladin, druid, shaman)."),
        ],
    },
    {
        bossKey: "forever-barrow/amethrax", name: "Amethrax",
        notes: "Kristallkampf: Tankwechsel nach jedem Crystal Breaker, vom instabilen Kristall weg, Geode Pulse durchheilen.",
        notesEn: "A crystal fight: swap tanks after each Crystal Breaker, move away from the unstable crystal, heal through Geode Pulse.",
        steps: [
            step("heal", ["healer"], "Geode Pulse: durchheilen.", "Geode Pulse: heal through it."),
            step("swap", ["tank"], "Crystal Breaker: Wechsel nach jedem Schlag, nur der aktive Tank steht vorne.", "Crystal Breaker: swap after every hit, only the active tank stands in front."),
            step("note", [], "Unstable Amethyst: vom Kristall weggehen.", "Unstable Amethyst: move away from the crystal."),
            step("note", [], "Amethyst Attunement: beobachten, wo der große Kristall landet.", "Amethyst Attunement: watch where the large crystal lands."),
        ],
    },
    {
        bossKey: "forever-barrow/elder-tangleclaw", name: "Elder Tangleclaw",
        notes: "Verteilt stehen gegen Chain Lightning; Spieler in der Blase über die Blase befreien, nicht über das Totem.",
        notesEn: "Stand spread against Chain Lightning; free a player in the bubble by breaking the bubble, not the totem.",
        steps: [
            step("note", [], "Chain Lightning: mindestens 5 Meter auseinander stehen.", "Chain Lightning: stand at least 5 yards apart."),
            step("adds", [], "Crushing Waters: die Blase zerstören; das Totem zu töten befreit niemanden.", "Crushing Waters: destroy the bubble; killing the totem frees nobody."),
        ],
    },
    {
        bossKey: "forever-barrow/well-of-sorrow", name: "Well of Sorrow",
        notes: "Die Corrupted Tears geben Stapel; die Träger verteilen sich und bauen sie im Becken ab. Immer jemand in Nahkampfreichweite.",
        notesEn: "The Corrupted Tears give stacks; their carriers spread and clear them in the pool. Always keep someone in melee range.",
        steps: [
            step("note", [], "Power Overwhelming: die Träger verteilen sich (8 Meter) und bauen die Stapel im Becken der Tear ab.", "Power Overwhelming: the carriers spread (8 yards) and clear the stacks in the Tear's pool.", ["corrupted-tear"]),
            step("heal", ["healer"], "Merciless Flood: durchheilen.", "Merciless Flood: heal through it."),
            step("heal", [], "Hydraulic Press: gleichmäßig auf den Tank heilen.", "Hydraulic Press: keep steady healing on the tank."),
            step("tank", [], "Violent Swell: immer jemand in Nahkampfreichweite des Bosses.", "Violent Swell: always keep someone in melee range of the boss."),
        ],
    },
    // ---- Hyjal Summit (Forever) -------------------------------------------------------------------------------------
    {
        bossKey: "forever-hyjal/bandalar-summit-guardian", name: "Bandalar, Summit Guardian",
        notes: "Boss vom Raid wegdrehen, der Offtank sammelt die Treants. Heaven's Wrath ist nicht bannbar, Entangling Roots schon.",
        notesEn: "Turn the boss away from the raid, the off-tank gathers the treants. Heaven's Wrath cannot be dispelled, Entangling Roots can.",
        steps: [
            step("tank", [], "Wild Slash: Boss wegdrehen, Kegel 15 Meter.", "Wild Slash: turn the boss away, 15-yard cone."),
            step("adds", ["tank"], "Force of Nature: der Offtank sammelt die Treants und zieht sie zum Boss (Flächenschaden).", "Force of Nature: the off-tank gathers the treants and brings them to the boss (area damage)."),
            step("dispel", [], "Entangling Roots: Magie bannen, zuerst den Spieler mit Heaven's Wrath.", "Entangling Roots: dispel the magic, the player with Heaven's Wrath first."),
            step("note", [], "Heaven's Wrath: die drei Markierten gehen an den Rand (10 Meter); nicht bannbar.", "Heaven's Wrath: the three marked players go to the edge (10 yards); cannot be dispelled."),
            step("note", ["melee"], "Thorns Aura: nur so viele Nahkämpfer, wie die Heiler tragen können.", "Thorns Aura: only as many melee as the healers can carry."),
        ],
    },
    {
        bossKey: "forever-hyjal/old-gloomlurker", name: "Old Gloomlurker",
        notes: "Tankwechsel nach Mournful Blow; der Mist-Forgotten Horror wird schnell getötet und vom Boss ferngehalten.",
        notesEn: "Swap tanks after Mournful Blow; the Mist-Forgotten Horror is killed fast and kept away from the boss.",
        steps: [
            step("swap", ["tank"], "Mournful Blow: der nächste Tank spottet sofort.", "Mournful Blow: the next tank taunts at once."),
            step("note", [], "Gruesome Wail: Fernkampf und Heiler über 30 Meter weg; den Raid voll halten.", "Gruesome Wail: ranged and healers more than 30 yards away; keep the raid topped."),
            step("note", [], "Beseech the Mists: den Ort des Horrors ansagen.", "Beseech the Mists: call out where the Horror appears.", ["mist-forgotten-horror"]),
            step("focus", [], "Writhing Agony: den Horror schnell töten.", "Writhing Agony: kill the Horror fast.", ["mist-forgotten-horror"]),
            step("kite", [], "Renewing Fog: den Horror vom Boss fernhalten.", "Renewing Fog: keep the Horror away from the boss.", ["mist-forgotten-horror"]),
        ],
    },
    {
        bossKey: "forever-hyjal/time-lost-battalion", name: "Time-Lost Battalion",
        notes: "Rat aus Vaelorian, Basaltus und Astraea. Welcher Zauber von Astraea kommt, ist nicht doppelt belegt; die Schritte nennen sie nicht.",
        notesEn: "A council of Vaelorian, Basaltus and Astraea. Which spells are Astraea's is not confirmed twice; the steps do not name her.",
        steps: [
            step("dispel", [], "Fel Kindling: Magie bannen, die Betroffenen treten vorher weg.", "Fel Kindling: dispel the magic, the affected step away first.", ["vaelorian"]),
            step("tank", [], "Metamorphosis: 20 Sekunden verteilen, Tank-Cooldowns nutzen.", "Metamorphosis: spread for 20 seconds, use tank cooldowns.", ["vaelorian"]),
            step("note", [], "Chaotic Attack: 10 Meter auseinander stehen.", "Chaotic Attack: stand 10 yards apart.", ["vaelorian"]),
            step("note", [], "Boulder Toss: nicht vor Basaltus stehen, der Tank dreht ihn weg.", "Boulder Toss: do not stand in front of Basaltus, the tank turns him away.", ["basaltus"]),
            step("heal", [], "Avalanche Wave: den Raid vorher auffüllen.", "Avalanche Wave: top the raid off beforehand.", ["basaltus"]),
            step("focus", [], "Prismatic Aegis: den Schild schnell brechen.", "Prismatic Aegis: break the shield fast."),
            step("heal", [], "Arcane Bloom: durchheilen; nicht mit Phasic Rend zusammenfallen lassen.", "Arcane Bloom: heal through it; do not let it overlap with Phasic Rend."),
            step("heal", [], "Phasic Rend: den Tank heilen.", "Phasic Rend: heal the tank."),
        ],
    },
    {
        bossKey: "forever-hyjal/sylvestris-dusksong", name: "Sylvestris Dusksong",
        notes: "Sylvestris und Stormwraith teilen sich die Gesundheit. Verteilt stehen, aus dem Pfeilregen gehen.",
        notesEn: "Sylvestris and Stormwraith share their health. Stand spread, leave Rain of Arrows.",
        steps: [
            step("heal", [], "Charged Shot: das Ziel vorheilen (hoher Schaden).", "Charged Shot: pre-heal the target (heavy damage)."),
            step("note", [], "Ricochet: verteilt stehen.", "Ricochet: stand spread."),
            step("note", [], "Rain of Arrows: sofort raus.", "Rain of Arrows: get out at once."),
            step("focus", [], "Elune's Grace: auf den anderen wechseln (geteilte Gesundheit).", "Elune's Grace: switch to the other one (shared health).", ["stormwraith"]),
        ],
    },
    {
        bossKey: "forever-hyjal/anara-chillwind", name: "Anara Chillwind",
        notes: "Zwei Marken mit eigenem Bannort, Tankwechsel bei Lunar Fire, Singularity sofort verlassen.",
        notesEn: "Two marks with their own dispel spot, swap tanks on Lunar Fire, leave Singularity at once.",
        steps: [
            step("swap", [], "Lunar Fire: Tankwechsel; vor dem Platzen 20 Meter weg.", "Lunar Fire: swap tanks; move 20 yards away before it bursts."),
            step("dispel", [], "Lunar Mark: am Raumrand bannen, aus dem Stern gehen.", "Lunar Mark: dispel at the edge of the room, leave the star."),
            step("dispel", [], "Umbral Mark: 20 Meter oder mehr vom Raid entfernt bannen, die Leere meiden.", "Umbral Mark: dispel 20 yards or more away from the raid, avoid the void."),
            step("note", [], "Starfall: 3 Meter auseinander, den Platz verlassen.", "Starfall: 3 yards apart, leave the spot."),
            step("heal", [], "Lunar Cascade: auffüllen, auf den Rückstoß achten.", "Lunar Cascade: top off, mind the knockback."),
            step("note", [], "Singularity: beim Beginn des Zaubers sofort weg.", "Singularity: move away as soon as the cast starts."),
        ],
    },
    {
        bossKey: "forever-hyjal/elder-minderel", name: "Elder Minderel",
        notes: "Mit Ala'ro und den Jägerinnen Aelandra und Sylandris. Crystallize ist das Fenster für Burst.",
        notesEn: "With Ala'ro and the huntresses Aelandra and Sylandris. Crystallize is the window for burst.",
        steps: [
            step("heal", [], "Moonfire: durchheilen.", "Moonfire: heal through it."),
            step("dispel", [], "Bloom: das Gift sofort entfernen.", "Bloom: remove the poison at once."),
            step("focus", [], "Crystallize: 10 Sekunden betäubt, 25 % mehr Feuerschaden; Burst.", "Crystallize: stunned for 10 seconds, 25% more fire damage; burst."),
            step("note", ["melee"], "Lunar Rage: 12 Meter weg, bis der Zauber endet.", "Lunar Rage: 12 yards away until the cast ends.", ["huntress-aelandra", "huntress-sylandris"]),
        ],
    },
    {
        bossKey: "forever-hyjal/tracker-stillwind", name: "Tracker Stillwind",
        notes: "Jägerkampf: aus Kegel und Pfeilen gehen, Blutung heilen, Tankwechsel bei Pierce Armor.",
        notesEn: "A hunter fight: leave cones and arrows, heal the bleed, swap tanks on Pierce Armor.",
        steps: [
            step("note", [], "Multi-Shot: aus dem Kegel gehen.", "Multi-Shot: leave the cone."),
            step("note", [], "Freezing Arrow: innerhalb von 3 Sekunden den Platz verlassen.", "Freezing Arrow: leave the spot within 3 seconds."),
            step("heal", [], "Serrated Barb: die Blutung heilen.", "Serrated Barb: heal the bleed."),
            step("swap", [], "Pierce Armor: Tankwechsel.", "Pierce Armor: swap tanks."),
            step("heal", [], "Biting Chill: durchheilen.", "Biting Chill: heal through it."),
        ],
    },
    {
        bossKey: "forever-hyjal/ancient-of-decay", name: "Ancient of Decay",
        notes: "Atem vom Raid wegdrehen, Krankheit erst nach dem Weggehen bannen, um die Pilze herumgehen.",
        notesEn: "Turn the breath away from the raid, dispel the disease only after moving out, walk around the fungi.",
        steps: [
            step("tank", [], "Rotting Breath: vom Raid wegdrehen; 25 % weniger Heilung für 30 Sekunden.", "Rotting Breath: turn it away from the raid; 25% less healing for 30 seconds."),
            step("dispel", [], "Mycosis: erst aus der Gruppe gehen, dann die Krankheit bannen.", "Mycosis: leave the group first, then dispel the disease."),
            step("note", [], "Spore Explosion: um die Pilze herumgehen.", "Spore Explosion: walk around the fungi."),
        ],
    },
    {
        bossKey: "forever-hyjal/gharalis-the-abyssal", name: "Gharalis the Abyssal",
        notes: "Noch keine Fähigkeit, die zwei Quellen gleich beschreiben: die Schritte trägt die Orga auf dem Board ein.",
        notesEn: "No ability two sources describe alike yet: the raid lead adds the steps on the board.",
        steps: [],
    },
    {
        bossKey: "forever-hyjal/kathris-the-haunted", name: "Kathris the Haunted",
        notes: "Shriek unterbrechen, Fluch entfernen, Furchtschutz bereithalten; die Fragmented Souls vor ihrer Ankunft töten.",
        notesEn: "Interrupt Shriek, remove the curse, keep fear protection ready; kill the Fragmented Souls before they arrive.",
        steps: [
            step("interrupt", [], "Shriek: jeden Zauber unterbrechen; Heiler nicht mitten im Zauber erwischen lassen.", "Shriek: interrupt every cast; healers should not be caught mid-cast."),
            step("dispel", [], "Tortured Mind: den Fluch entfernen (Magier, Druide).", "Tortured Mind: remove the curse (mage, druid)."),
            step("swap", [], "Shrouding Bolt: Tankwechsel nach jedem Bolt.", "Shrouding Bolt: swap tanks after every bolt."),
            step("heal", [], "Haunt: durchheilen.", "Haunt: heal through it."),
            step("buff", [], "Aura of Fear: Fear Ward, Tremor Totem, Berserker Rage.", "Aura of Fear: Fear Ward, Tremor Totem, Berserker Rage."),
            step("adds", [], "Soul Tether: die Seelen töten oder betäuben, bevor sie ankommen.", "Soul Tether: kill or stun the souls before they arrive.", ["fragmented-soul"]),
        ],
    },
    {
        bossKey: "forever-hyjal/council-of-thorns", name: "Council of Thorns",
        notes: "Rat aus Elder Sendariel, Lady Starsong, Baelin Ashleaf und Mave Whisperwind.",
        notesEn: "A council of Elder Sendariel, Lady Starsong, Baelin Ashleaf and Mave Whisperwind.",
        steps: [
            step("note", [], "Hurricane: raus, mehr als 40 Meter.", "Hurricane: get out, more than 40 yards.", ["elder-sendariel"]),
            step("focus", [], "Barkskin: auf einen anderen Druiden wechseln.", "Barkskin: switch to another druid."),
        ],
    },
    {
        bossKey: "forever-hyjal/nythus-the-dreambound", name: "Nythus the Dreambound",
        notes: "Noch keine Fähigkeit, die zwei Quellen gleich beschreiben: die Schritte trägt die Orga auf dem Board ein.",
        notesEn: "No ability two sources describe alike yet: the raid lead adds the steps on the board.",
        steps: [],
    },
    {
        bossKey: "forever-hyjal/the-wild-king", name: "The Wild King",
        notes: "Noch keine Fähigkeit, die zwei Quellen gleich beschreiben: die Schritte trägt die Orga auf dem Board ein. Mit Wild Spirits.",
        notesEn: "No ability two sources describe alike yet: the raid lead adds the steps on the board. With Wild Spirits.",
        steps: [],
    },
    // ---- Onyxia's Lair (Forever) ------------------------------------------------------------------------------------
    {
        bossKey: "forever-ony/onyxia", name: "Onyxia",
        notes: "Drei Phasen: Phase 2 ab 65 %, Phase 3 ab 40 %. Dazu kommen Onyxian Whelps.",
        notesEn: "Three phases: phase 2 from 65%, phase 3 from 40%. Onyxian Whelps join the fight.",
        steps: [
            step("tank", ["tank"], "Wing Buffet: Tank mit dem Rücken zur Wand, die anderen an den Seiten.", "Wing Buffet: tank with the back to the wall, everyone else at the sides.", [], phase(1)),
            step("note", [], "Tail Sweep: an den Seiten bleiben.", "Tail Sweep: stay at the sides.", [], phase(1)),
            step("tank", ["tank"], "Knock Away: der Zweite auf der Bedrohungsliste muss ein Tank sein.", "Knock Away: second on the threat list must be a tank.", [], phase(1)),
            step("note", [], "Fireball: verteilt stehen, raus.", "Fireball: stand spread, get out.", [], phase(2)),
            step("buff", [], "Bellowing Roar: Fear Ward auf den Maintank, Tremor Totem, Berserker Rage.", "Bellowing Roar: Fear Ward on the main tank, Tremor Totem, Berserker Rage.", [], phase(3)),
        ],
    },
];

/** Whether an id names a shipped profile (`def:<bossKey>`). */
function isDefaultId(id) {
    return typeof id === "string" && id.startsWith(DEFAULT_PREFIX);
}

/**
 * The shipped profiles as the store lists them (fresh copies every call, nothing to mutate by accident): `builtin: true`, no
 * server, the version "forever", step ids `s1…` (stable, a board that applied one keeps them apart from its own via reidSteps).
 */
function defaultProfiles() {
    return GUIDES.map((g) => ({
        id: `${DEFAULT_PREFIX}${g.bossKey}`,
        builtin: true,
        serverId: "",
        name: g.name,
        nameEn: g.name,
        category: CATEGORY,
        categoryEn: CATEGORY_EN,
        versionId: VERSION,
        bossKey: g.bossKey,
        steps: g.steps.map((s, i) => ({ id: `s${i + 1}`, ...s, participants: [...s.participants], targets: s.targets.map((t) => ({ ...t })), timing: { ...s.timing } })),
        targets: [],
        notes: `${g.notes}\n\n${NOTE_END}`,
        notesEn: `${g.notesEn}\n\n${NOTE_END_EN}`,
        updatedAt: 0,
    }));
}

module.exports = { DEFAULT_PREFIX, isDefaultId, defaultProfiles };
