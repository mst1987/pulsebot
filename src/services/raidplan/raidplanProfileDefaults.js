// The tactic profiles that come with the bot ("Mitgeliefert"): one boss guide per WoW Forever boss, offered in the library of
// every server for plans of the version "forever" and read-only (raidplanProfileStore lists them after the server's own, update
// and delete refuse them). Nothing is stored: the id `def:<bossKey>` always resolves to this file, so a board that names one
// (`board.profileId`) keeps its name.
//
// Sources (as of 2026-12-11): wowhead.com/forever (guides 35415 Barrow Deeps, 35417 Hyjal Summit; npc and spell tooltips under
// nether.wowhead.com/forever), talentsforever.com/raids/barrow-deeps and /hyjal-summit, conquestcapped.com/guides/wow-forever/,
// method.gg/wow-forever/raids/, warcrafttavern.com/forever/guides/onyxias-lair/, playhub.com/blog/wow-forever/onyxias-lair-raid-guide-608243.
// Since 2026-12-15 also wowfguides.com (<who>: /hyjal-summit, /barrow-deeps, /onyxias-lair, narrated guides; the text sits in the
// page's script) and mobalytics.gg/wow-forever/raids/<slug> (Progress, with its video youtube.com/watch?v=de8iFcsMWbM for Gharalis
// and Kathris). Hyjal is built on these two; notes and the check of every claim live outside the repo.
//
// Rule: a step only for an ability two sources describe alike; the ability keeps its in-game (English) name, the sentence says only
// what the sources say (no numbers, timers or phases of our own; no damage or shield values at all - a patch changes them and a
// read-only tactic could never be corrected). Participants are role groups at most (a guide is for any raid),
// targets only Forever mobs of the catalog (raidplanCatalogDefaults.js). Where the sources disagree (a direction, a stack count, a
// health percentage) the step keeps only what they share. Ravus and Darlissa, Del'lynar Songwood and Sonya Darkhollow get none (no
// guide yet). German and English: `name`/`nameEn`, `notes`/`notesEn`, `sentence`/`sentenceEn`
// (the client shows the user's language; the board gets the German or English sentence when the tactic is applied).
const { MOBS } = require("./raidplanCatalogDefaults");

const DEFAULT_PREFIX = "def:";
const CATEGORY = "Bosskunde";
const CATEGORY_EN = "Boss guide";
const VERSION = "forever";

const NOTE_END = "Mitgeliefert: aus zwei Quellen belegt, Stand 15.12.2026. Fähigkeiten heißen wie im Spiel (englisch).";
const NOTE_END_EN = "Shipped with the bot: confirmed by two sources, as of 15 Dec 2026. Abilities carry their in-game names.";

const NO_TIMING = { kind: "", from: null, to: null, text: "" };
const phase = (n) => ({ kind: "phase", from: n, to: null, text: "" });
const hp = (n) => ({ kind: "hp", from: n, to: null, text: "" });

const mobName = new Map(MOBS.map((m) => [m.id, m.name]));
/** A mob target of the catalog by its slug (`d:f-<slug>`), with the catalog's name; the icon stays empty like the catalog's. */
const mob = (slug) => ({ kind: "mob", ref: `d:f-${slug}`, name: mobName.get(`d:f-${slug}`) || "", icon: "" });

/** One step: action, role groups, German and English sentence, mob slugs, timing. */
const step = (action, roles, de, en, mobs = [], timing = NO_TIMING) => ({
    action, participants: roles.map((r) => `role:${r}`), sentence: de, sentenceEn: en, targets: mobs.map(mob), timing,
});

const GUIDES = [
    // ---- Barrow Deeps -----------------------------------------------------------------------------------------------
    // Since 15.12. checked against wowfguides.com/barrow-deeps, method.gg/wow-forever/raids and conquestcapped.com (talentsforever is
    // nearly word for word wowfguides and does not count as a second source).
    {
        bossKey: "forever-barrow/chillhowl", name: "Chillhowl",
        notes: "Frostkampf in einer festen Schleife um Frigid Squall: 5 Meter verteilt stehen, Flächen sofort verlassen, nach jedem Squall den Boss vom Eis ziehen, die Tanks wechseln wegen Bitter Cold.",
        notesEn: "A frost fight in a fixed loop around Frigid Squall: stand 5 yards apart, leave areas at once, move the boss off the ice after every Squall, the tanks swap because of Bitter Cold.",
        steps: [
            step("swap", ["tank"], "Rime Slam: Bitter Cold stapelt und fällt nicht ab; Tankwechsel, wenn die Stapel hoch werden.", "Rime Slam: Bitter Cold stacks and never falls off; swap tanks when the stacks get high."),
            step("note", [], "Snowlder Toss: er dreht sich zu einem Spieler; der geht aus der Einschlagstelle (5 Meter).", "Snowlder Toss: he turns to a player; that player moves out of the impact (5 yards)."),
            step("note", [], "Stalagmite Upheaval: mindestens 5 Meter auseinander stehen.", "Stalagmite Upheaval: stand at least 5 yards apart."),
            step("note", [], "Frigid Squall: zieht den Raid heran; dagegen anlaufen, auch die Tanks.", "Frigid Squall: pulls the raid in; run against the pull, the tanks too."),
            step("heal", ["healer"], "Blizzard: Raidschaden während Frigid Squall; Heiler-Cooldowns, nicht in der Fläche bleiben.", "Blizzard: raid damage during Frigid Squall; healer cooldowns, do not stay in the area."),
            step("note", [], "Furious Smash: mehr als 20 Meter Abstand halten.", "Furious Smash: keep more than 20 yards away."),
            step("tank", ["tank"], "Snowdrift: bleibt liegen; der Tank zieht den Boss heraus, jedes Mal in dieselbe Richtung.", "Snowdrift: stays on the ground; the tank moves the boss out of it, the same way every time."),
        ],
    },
    {
        bossKey: "forever-barrow/khalith-the-dreadspinner", name: "Khalith the Dreadspinner",
        notes: "Zwei Bosse: Broodweaver Arrax wird getankt, Khalith jagt einen Spieler nach dem anderen und wird nicht getankt. Beide möglichst gleichzeitig töten, sonst wird der Überlebende deutlich stärker.",
        notesEn: "Two bosses: Broodweaver Arrax is tanked, Khalith chases one player after another and is not tanked. Kill both as close together as possible, or the survivor grows far stronger.",
        steps: [
            step("kite", [], "Fixate: Khalith durch Arrax und den Nahkampf führen, damit sie Cleave abbekommt.", "Fixate: lead Khalith through Arrax and the melee so she takes cleave.", ["broodweaver-arrax"]),
            step("cc", [], "Khalith dauerhaft verlangsamen, ein fester Spieler dafür.", "Keep Khalith slowed, one set player for it."),
            step("note", [], "Coiled Gallows: Netze zerstören und die Gefangenen befreien.", "Coiled Gallows: destroy the webs and free the trapped players."),
            step("tank", ["tank"], "Dreadful Pierce: hoher körperlicher Schaden auf den Tank; Cooldown nutzen.", "Dreadful Pierce: heavy physical damage on the tank; use a cooldown.", ["broodweaver-arrax"]),
            step("dispel", [], "Ruinous Blight: Gift entfernen (Paladin, Druide, Schamane).", "Ruinous Blight: remove the poison (paladin, druid, shaman)."),
            step("focus", [], "Khalith und Arrax möglichst gleichzeitig töten.", "Kill Khalith and Arrax as close together as possible.", ["broodweaver-arrax"]),
        ],
    },
    {
        bossKey: "forever-barrow/amethrax", name: "Amethrax",
        notes: "Kristallkampf an der Wand: Tankwechsel nach jedem Crystal Breaker, den Boss von jedem Kristall wegziehen, Geode Pulse durchheilen. Die Kristalle bleiben liegen und füllen den Raum.",
        notesEn: "A crystal fight at the wall: swap tanks after each Crystal Breaker, move the boss away from every crystal, heal through Geode Pulse. The crystals stay and fill the room.",
        steps: [
            step("heal", ["healer"], "Geode Pulse: durchheilen.", "Geode Pulse: heal through it."),
            step("swap", ["tank"], "Crystal Breaker: frontal mit Rückstoß; Wechsel nach jedem Schlag, nur der aktive Tank steht vorne.", "Crystal Breaker: frontal with a knockback; swap after every hit, only the active tank stands in front."),
            step("tank", ["tank"], "Amethyst Attunement: großer Kristall am Boss; der Tank zieht ihn an der Wand weg, alle folgen.", "Amethyst Attunement: a large crystal by the boss; the tank moves him along the wall, everyone follows."),
            step("tank", ["tank"], "Amethyst Expulsion: der nächste Kristall; weiter in dieselbe Richtung ziehen.", "Amethyst Expulsion: the next crystal; keep moving the same way."),
            step("note", [], "Unstable Amethyst: vom Kristall weggehen.", "Unstable Amethyst: move away from the crystal."),
        ],
    },
    {
        bossKey: "forever-barrow/elder-tangleclaw", name: "Elder Tangleclaw",
        notes: "Ein Tank am Boss, der Rest tötet Totems. Gegen Totems wirkt nur Einzelzielschaden: Feuer zuerst, Erde zuletzt. Bei 30 % kommen alle Totems wieder. Verteilt stehen gegen Chain Lightning.",
        notesEn: "One tank on the boss, everyone else kills totems. Only single-target damage hurts totems: Fire first, Earth last. At 30% every totem returns. Stand spread against Chain Lightning.",
        steps: [
            step("note", [], "Chain Lightning: mindestens 5 Meter auseinander stehen.", "Chain Lightning: stand at least 5 yards apart."),
            step("focus", [], "Totems: nur Einzelzielschaden wirkt; das Feuertotem zuerst, das Erdtotem zuletzt.", "Totems: only single-target damage works; the Fire Totem first, the Earth Totem last."),
            step("heal", ["healer"], "Flame Nova (Feuertotem): jeder Puls trifft härter, je länger es steht.", "Flame Nova (Fire Totem): every pulse hits harder the longer it stands."),
            step("adds", [], "Crushing Waters: die Blase zerstören; das Totem zu töten befreit niemanden.", "Crushing Waters: destroy the bubble; killing the totem frees nobody.", ["crushing-waters"]),
            step("tank", ["tank"], "Windtotem: stapelndes Angriffstempo; Tank-Cooldowns, mit dem Totem fallen die Stapel weg.", "Wind Totem: stacking attack speed; tank cooldowns, the stacks go with the totem."),
            step("adds", ["tank"], "Raging Rumbler (Erdtotem): der Tank nimmt sie, sie verschwinden mit dem Totem.", "Raging Rumbler (Earth Totem): the tank takes them, they vanish with the totem.", ["raging-rumbler"]),
            step("note", [], "Totemic Resurgence: alle Totems kommen zurück, Cooldowns nutzen.", "Totemic Resurgence: every totem returns, use cooldowns.", [], hp(30)),
        ],
    },
    {
        bossKey: "forever-barrow/well-of-sorrow", name: "Well of Sorrow",
        notes: "Ein Tank, der Boss steht. Power Overwhelming tragen, solange die Heiler mitkommen, dann in der Pfütze einer getöteten Corrupted Tear abbauen. Tears getrennt töten. Enrage nach 4 Minuten. Immer jemand in Nahkampfreichweite.",
        notesEn: "One tank, the boss stands still. Carry Power Overwhelming while the healers keep up, then clear it in the pool of a killed Corrupted Tear. Kill the Tears apart. Enrage after 4 minutes. Always keep someone in melee range.",
        steps: [
            step("note", [], "Power Overwhelming: jeder Stapel trifft Umstehende mit Frost; die Träger verteilen sich (8 Meter).", "Power Overwhelming: every stack hits those nearby with frost; the carriers spread (8 yards)."),
            step("note", [], "Power Overwhelming: in der grünen Pfütze einer Corrupted Tear abbauen, eine Pfütze je Träger.", "Power Overwhelming: clear it in the green pool of a Corrupted Tear, one pool per carrier.", ["corrupted-tear"]),
            step("adds", [], "Corrupted Tears: getrennt töten, damit jede ihre eigene Pfütze hinterlässt.", "Corrupted Tears: kill them apart so each leaves its own pool.", ["corrupted-tear"]),
            step("heal", ["healer"], "Merciless Flood: den Raid vorher auffüllen.", "Merciless Flood: top the raid off beforehand."),
            step("heal", [], "Hydraulic Press: gleichmäßig auf den Tank heilen; Träger vom Tank fernhalten.", "Hydraulic Press: keep steady healing on the tank; carriers stay away from the tank."),
            step("tank", [], "Violent Swell: immer jemand in Nahkampfreichweite des Bosses.", "Violent Swell: always keep someone in melee range of the boss."),
        ],
    },
    // ---- Hyjal Summit (Forever) -------------------------------------------------------------------------------------
    // Second pair of sources since 15.12.: wowfguides.com/hyjal-summit (<who>) and mobalytics.gg/wow-forever/raids (Progress, with
    // its video for Gharalis and Kathris) - two teams that describe every step below alike.
    {
        bossKey: "forever-hyjal/bandalar-summit-guardian", name: "Bandalar, Summit Guardian",
        notes: "Boss vom Raid wegdrehen, Nahkampf und Heiler gesammelt hinter ihm, der Offtank sammelt die Treants. Heaven's Wrath ist nicht bannbar, Entangling Roots schon: Wurzeln zuerst bei den Markierten bannen.",
        notesEn: "Turn the boss away from the raid, melee and healers stacked behind him, the off-tank gathers the treants. Heaven's Wrath cannot be dispelled, Entangling Roots can: dispel the roots of the marked players first.",
        steps: [
            step("tank", [], "Wild Slash: Boss wegdrehen, nur der Tank steht vorne.", "Wild Slash: turn the boss away, only the tank stands in front."),
            step("adds", ["tank"], "Force of Nature: der Offtank sammelt die Treants und zieht sie in den Nahkampf unter dem Boss (Flächenschaden).", "Force of Nature: the off-tank gathers the treants and brings them into the melee under the boss (area damage).", ["bandalar-treant"]),
            step("dispel", [], "Entangling Roots: Magie bannen, zuerst den Spieler mit Heaven's Wrath.", "Entangling Roots: dispel the magic, the player with Heaven's Wrath first."),
            step("note", [], "Heaven's Wrath: die drei Markierten laufen aus dem Raid (10 Meter), auch voneinander weg; nicht bannbar.", "Heaven's Wrath: the three marked players run out of the raid (10 yards), away from each other too; cannot be dispelled."),
            step("note", ["melee"], "Thorns Aura: nur so viele Nahkämpfer, wie die Heiler tragen können.", "Thorns Aura: only as many melee as the healers can carry."),
        ],
    },
    {
        bossKey: "forever-hyjal/old-gloomlurker", name: "Old Gloomlurker",
        notes: "Der Foglurker kommt dazu: ein Offtank hält ihn, niemand greift ihn an. Der Mist-Forgotten Horror erscheint an einer zufälligen Stelle, steht still und wird schnell getötet, weit weg vom Boss.",
        notesEn: "The Foglurker joins: an off-tank holds it, nobody attacks it. The Mist-Forgotten Horror appears at a random spot, stands still and is killed fast, far from the boss.",
        steps: [
            step("adds", ["tank"], "Foglurker: der Offtank hält ihn den ganzen Kampf; nicht angreifen.", "Foglurker: the off-tank holds it all fight; do not attack it.", ["foglurker"]),
            step("tank", ["tank"], "Mournful Blow: stößt den Tank zurück; der zweite Tank bleibt auf Platz 2 der Bedrohung, falls er übernehmen muss.", "Mournful Blow: knocks the tank back; the second tank stays second on threat in case they must take over."),
            step("heal", ["healer"], "Gruesome Wail: trifft alle im Umkreis von 30 Metern; den Raid zwischen den Schreien auffüllen.", "Gruesome Wail: hits everyone within 30 yards; top the raid off between wails."),
            step("note", [], "Beseech the Mists: den Horror suchen und den Fundort markieren.", "Beseech the Mists: find the Horror and mark where it is.", ["mist-forgotten-horror"]),
            step("focus", [], "Writhing Agony: der Horror schadet dem ganzen Raid, solange er lebt; schnell töten.", "Writhing Agony: the Horror hurts the whole raid while it lives; kill it fast.", ["mist-forgotten-horror"]),
            step("kite", ["tank"], "Renewing Fog: den Boss mehr als 30 Meter vom Horror fernhalten, sonst heilt er ihn.", "Renewing Fog: keep the boss more than 30 yards from the Horror, or he heals it.", ["mist-forgotten-horror"]),
        ],
    },
    {
        bossKey: "forever-hyjal/time-lost-battalion", name: "Time-Lost Battalion",
        notes: "Drei Bosse nacheinander: Vaelorian, Basaltus, Astraea. Ist der aktive Boss halb unten, kommt der nächste; der freie Tank nimmt ihn sofort. In der zweiten Runde kommt jeder erst, wenn der vorige stirbt. Begleiter sofort töten.",
        notesEn: "Three bosses in turn: Vaelorian, Basaltus, Astraea. When the active boss is about half down the next one joins; the free tank takes him at once. In the second round each comes only when the one before dies. Kill the troops at once.",
        steps: [
            step("tank", ["tank"], "Chaos Brand: der gebrandmarkte Tank hinterlässt Feuer; er legt es vom Raid weg ab.", "Chaos Brand: the branded tank leaves fire behind; they lay it away from the raid.", ["vaelorian"]),
            step("dispel", [], "Fel Kindling: Magie bannen.", "Fel Kindling: dispel the magic.", ["vaelorian"]),
            step("note", [], "Metamorphosis: weit verteilen (Chaotic Attack trifft Umstehende); Heiler-Cooldowns.", "Metamorphosis: spread wide (Chaotic Attack hits those nearby); healer cooldowns.", ["vaelorian"]),
            step("tank", ["tank"], "Basaltus: sofort aufnehmen, bevor er die Heiler erreicht.", "Basaltus: pick him up at once, before he reaches the healers.", ["basaltus"]),
            step("note", [], "Boulder Toss: er dreht sich zu einem Spieler und rollt einen Felsbrocken; seitlich aus der Bahn.", "Boulder Toss: he turns to a player and rolls a boulder; step sideways out of its path.", ["basaltus"]),
            step("heal", ["healer"], "Avalanche Wave: den Raid vorher auffüllen.", "Avalanche Wave: top the raid off beforehand.", ["basaltus"]),
            step("heal", ["healer"], "Phasic Rend: den Tank heilen.", "Phasic Rend: heal the tank.", ["astraea"]),
            step("note", [], "Arcane Bloom: nicht im Raid platzen lassen, die Fläche bleibt liegen.", "Arcane Bloom: do not let it burst in the raid, the area stays on the ground.", ["astraea"]),
            step("focus", [], "Prismatic Aegis: den Schild schnell brechen, bis dahin trifft er den Raid.", "Prismatic Aegis: break the shield fast, until then it hits the raid.", ["astraea"]),
        ],
    },
    {
        bossKey: "forever-hyjal/sylvestris-dusksong", name: "Sylvestris Dusksong",
        notes: "Sylvestris und Stormwraith teilen sich die Gesundheit. Drei Abschnitte: erst sie, dann landet Stormwraith (sie ist unverwundbar), zuletzt reitet sie ihn. Fernkampf und Heiler stehen den ganzen Kampf 10 Meter auseinander.",
        notesEn: "Sylvestris and Stormwraith share their health. Three parts: first her, then Stormwraith lands (she cannot be hurt), last she rides him. Ranged and healers stand 10 yards apart all fight.",
        steps: [
            step("note", [], "Ricochet: Fernkampf und Heiler 10 Meter auseinander.", "Ricochet: ranged and healers 10 yards apart.", [], phase(1)),
            step("heal", [], "Charged Shot: den Tank vorheilen (hoher Schaden).", "Charged Shot: pre-heal the tank (heavy damage).", [], phase(1)),
            step("note", [], "Rain of Arrows: sofort raus, dabei verteilt bleiben.", "Rain of Arrows: get out at once, stay spread.", [], phase(1)),
            step("focus", [], "Elune's Grace: Sylvestris ist unverwundbar, alle wechseln auf Stormwraith.", "Elune's Grace: Sylvestris cannot be hurt, everyone switches to Stormwraith.", ["stormwraith"], phase(2)),
            step("dispel", [], "Ruination: den Fluch sofort entfernen (Magier, Druide), sonst tödlich.", "Ruination: remove the curse at once (mage, druid), or it kills.", ["stormwraith"], phase(2)),
            step("note", [], "Storm Leap: er springt auf einen Spieler und trifft alle in der Nähe; verteilt bleiben, der Tank bleibt stehen.", "Storm Leap: he leaps onto a player and hits everyone near; stay spread, the tank stays put.", ["stormwraith"], phase(2)),
            step("heal", ["healer"], "Rupture: Blutung auf dem Tank heilen.", "Rupture: heal the bleed on the tank.", ["stormwraith"], phase(2)),
            step("tank", ["tank"], "Sie reitet Stormwraith: je ein Tank auf beiden; Lightning Aura trifft alle nahe an ihm.", "She rides Stormwraith: one tank on each; Lightning Aura hits everyone close to him.", ["stormwraith"], phase(3)),
        ],
    },
    {
        bossKey: "forever-hyjal/anara-chillwind", name: "Anara Chillwind",
        notes: "Ein Mondzyklus: erst Lunar, dann Umbral, dann Singularity, dann wieder Lunar. Marken werden erst am Rand gebannt, der Tank mit Fire läuft raus. Der Raid bewegt sich gemeinsam in eine Richtung, damit liegen gebliebene Flächen hinter ihm bleiben.",
        notesEn: "A moon cycle: Lunar first, then Umbral, then Singularity, then Lunar again. Marks are dispelled only at the edge, the tank with Fire walks out. The raid moves together in one direction so what is left on the ground stays behind.",
        steps: [
            step("swap", ["tank"], "Lunar Fire / Umbral Fire: der Tank läuft 20 Meter raus, der andere spottet, dann draußen bannen.", "Lunar Fire / Umbral Fire: the tank walks 20 yards out, the other taunts, then dispel out there."),
            step("dispel", [], "Lunar Mark: die Markierten gehen an den Rand, erst dort bannen; der Stern bleibt liegen, nicht berühren.", "Lunar Mark: the marked go to the edge, dispel only there; the star stays, never touch it."),
            step("note", [], "Starfall: wenn der Zauber endet, bewegt sich der ganze Raid ein Stück in dieselbe Richtung.", "Starfall: as the cast ends, the whole raid moves a few yards the same way."),
            step("note", [], "Lunar Cascade: dreifacher Rückstoß; vorher gemeinsam nah an den Boss, keine Sterne im Rücken.", "Lunar Cascade: three knockbacks; stack close to the boss together first, no stars at your back."),
            step("dispel", [], "Umbral Mark: am Rand bannen; das Schwarze Loch zieht an, so legen, dass niemand eingeschlossen wird.", "Umbral Mark: dispel at the edge; the black hole pulls, place them so nobody gets trapped."),
            step("note", [], "Singularity: zieht alle zur Mitte; dagegen laufen und nicht in der Mitte stehen.", "Singularity: pulls everyone to the middle; walk against it and never stand in the middle."),
        ],
    },
    {
        bossKey: "forever-hyjal/elder-minderel", name: "Elder Minderel",
        notes: "Erst zwei Jägerinnen und Wellen von Adds, Ala'ro wird die ganze Zeit geheilt. Ist er voll geheilt, kommt Elder Minderel; Crystallize ist das Fenster für Burst.",
        notesEn: "First two huntresses and waves of adds, Ala'ro is healed all along. Once he is at full health Elder Minderel joins; Crystallize is the window for burst.",
        steps: [
            step("heal", ["healer"], "Ala'ro ab dem Pull heilen; ist er voll, kommt Elder Minderel.", "Heal Ala'ro from the pull; once he is full, Elder Minderel joins.", ["alaro"]),
            step("tank", ["tank"], "Je ein Tank auf einer Jägerin, die beiden auseinander.", "One tank on each huntress, the two kept apart.", ["huntress-sylandris", "huntress-aelandra"]),
            step("focus", [], "Lunar Rage: eine Jägerin auf die Hälfte bringen, bei ihrem Zauber auf die andere wechseln, dann zurück.", "Lunar Rage: bring one huntress to half, switch to the other as she casts, then switch back.", ["huntress-sylandris", "huntress-aelandra"]),
            step("note", ["melee"], "Lunar Rage: Nahkampf raus, bis der Zauber endet.", "Lunar Rage: melee move out until the cast ends.", ["huntress-aelandra", "huntress-sylandris"]),
            step("note", [], "Lucent Beam: von der getroffenen Stelle weggehen.", "Lucent Beam: step off the spot it hit."),
            step("adds", ["tank"], "Blackthorne Sentinel: der Tank sammelt sie, der Nahkampf tötet sie mit Cleave, sonst laufen sie zu den Heilern.", "Blackthorne Sentinel: the tank gathers them, the melee cleave them down, or they go for the healers.", ["blackthorne-sentinel"]),
            step("adds", ["ranged"], "Druid of the Talon: schaden Ala'ro; der Fernkampf tötet sie.", "Druid of the Talon: they hurt Ala'ro; ranged kill them.", ["druid-of-the-talon"]),
            step("kite", [], "Druid of the Claw: ein Kiter mit Verlangsamung, der Rest tötet ihn.", "Druid of the Claw: one kiter with a slow, the rest kill it.", ["druid-of-the-claw"]),
            step("focus", [], "Crystallize: Minderel ist 10 Sekunden eingefroren und nimmt mehr Feuerschaden; Burst.", "Crystallize: Minderel is frozen for 10 seconds and takes more fire damage; burst."),
            step("swap", ["tank"], "Faerie Fire: auf dem Tank, der andere spottet.", "Faerie Fire: on the tank, the other taunts."),
            step("note", [], "Cyclone: fliegt hinaus und zurück; seitlich ausweichen.", "Cyclone: travels out and back; sidestep it."),
            step("heal", ["healer"], "Moonfire: durchheilen.", "Moonfire: heal through it."),
            step("dispel", [], "Prismatic Affliction: Gift (Bloom) und Fluch (Enfeeble) entfernen.", "Prismatic Affliction: remove the poison (Bloom) and the curse (Enfeeble)."),
        ],
    },
    {
        bossKey: "forever-hyjal/tracker-stillwind", name: "Tracker Stillwind",
        notes: "Seine Waffen wechseln zwischen Feuer und Frost. Nie beim Tank stehen, Fallen verlassen, gegen den Wind in einer Frostfläche stehen, Tankwechsel bei Pierce Armor. Bei 15 % Wut: Cooldowns aufheben.",
        notesEn: "His weapons switch between fire and frost. Never stand by the tank, leave the traps, take the wind in a frost patch, swap tanks on Pierce Armor. Enrage at 15%: save cooldowns.",
        steps: [
            step("tank", ["tank"], "Burning Blade: trifft alle am Tank; der Tank dreht ihn weg, niemand steht beim Tank.", "Burning Blade: hits everyone by the tank; the tank turns him away, nobody stands by the tank."),
            step("note", [], "Multi-Shot: aus dem Kegel seitlich ausweichen.", "Multi-Shot: sidestep out of the cone."),
            step("note", [], "Freezing Arrow: innerhalb von 3 Sekunden die Falle verlassen.", "Freezing Arrow: leave the trap within 3 seconds."),
            step("note", [], "Howling Wind: mittig bleiben; in der Fläche einer ausgelösten Frostfalle ist der Stoß schwächer.", "Howling Wind: stay in the middle; in the patch of a set-off frost trap the push is weaker."),
            step("heal", ["healer"], "Serrated Barb: die Blutung heilen.", "Serrated Barb: heal the bleed."),
            step("swap", ["tank"], "Pierce Armor: Tankwechsel.", "Pierce Armor: swap tanks."),
            step("heal", ["healer"], "Biting Chill: durchheilen.", "Biting Chill: heal through it."),
            step("buff", [], "Enrage: bei 15 % Cooldowns nutzen.", "Enrage: use cooldowns at 15%.", [], hp(15)),
        ],
    },
    {
        bossKey: "forever-hyjal/ancient-of-decay", name: "Ancient of Decay",
        notes: "Am Raumrand tanken, vom Raid weggedreht. Mycosis erst außerhalb des Raids bannen, ein fester Heiler, nie automatisch. Bei Putrefaction wandert der ganze Raid gemeinsam im Uhrzeigersinn weiter.",
        notesEn: "Tank him at the edge of the room, turned away from the raid. Dispel Mycosis only outside the raid, one set healer, never automatically. On Putrefaction the whole raid moves on clockwise together.",
        steps: [
            step("swap", ["tank"], "Rotting Breath: weniger Heilung, stapelt; Tankwechsel, nur der Tank steht vorne.", "Rotting Breath: less healing, stacks; swap tanks, only the tank stands in front."),
            step("dispel", ["healer"], "Mycosis: Träger gehen aus dem Raid, erst dort bannen; kein Disease Cleansing Totem, kein Abolish Disease.", "Mycosis: carriers leave the raid, dispel only there; no Disease Cleansing Totem, no Abolish Disease."),
            step("note", [], "Mycosis: das Pilzfeld vom Bannen bleibt liegen; wer hineintritt, bekommt die Krankheit.", "Mycosis: the fungus patch from the dispel stays; anyone who steps in catches the disease."),
            step("note", [], "Spore-Scarred: jeder Bann erhöht den Naturschaden auf dem Gebannten; nur gezielt bannen.", "Spore-Scarred: every dispel raises the nature damage on that player; dispel only on purpose."),
            step("kite", [], "Putrefaction: der ganze Raid wandert gemeinsam im Uhrzeigersinn weiter, bis alle Pilze geplatzt sind.", "Putrefaction: the whole raid walks on clockwise together until every mushroom has burst."),
        ],
    },
    {
        bossKey: "forever-hyjal/gharalis-the-abyssal", name: "Gharalis the Abyssal",
        notes: "Erst der Körper, dann der Geist Kathris. Sie erscheint in der Mitte und schlägt nur den Tank; der Raid bringt sie in ihrem Fenster auf 40 %, dann flieht sie und der Kampf ist vorbei.",
        notesEn: "First the body, then the ghost Kathris. She appears in the middle and only hits the tank; the raid brings her to 40% in her window, then she flees and the fight ends.",
        steps: [
            step("note", [], "Rotting Spit: aus der Säure gehen, den Boss aus den Pfützen ziehen.", "Rotting Spit: leave the acid, move the boss out of the pools.", [], phase(1)),
            step("heal", ["healer"], "Boiling Scream: Raidschaden; den Raid voll halten.", "Boiling Scream: raid damage; keep the raid topped off.", [], phase(1)),
            step("note", [], "Reeking Miasma: die Betroffenen springen kurz ins Wasser, das wäscht es ab.", "Reeking Miasma: the affected jump into the water briefly, it washes off.", [], phase(1)),
            step("swap", ["tank"], "Vicious Bite: Tankwechsel.", "Vicious Bite: swap tanks.", [], phase(1)),
            step("focus", [], "Kathris: erscheint in der Mitte, alle auf sie bis 40 %.", "Kathris: appears in the middle, everyone on her down to 40%.", [], phase(2)),
            step("note", [], "Unstable Possession: schafft der Raid es nicht, fährt sie zurück in den Körper und es geht von vorn los.", "Unstable Possession: if the raid fails, she goes back into the body and it starts over.", [], phase(2)),
        ],
    },
    {
        bossKey: "forever-hyjal/kathris-the-haunted", name: "Kathris the Haunted",
        notes: "Bei 30, 20 und 10 % Soul Tether mit 5, 8 und 10 Seelen; jede Welle bekommt einen eigenen Bereich, der Tank zieht den Boss vorher dorthin. Beim letzten Tether: Seelen töten oder festhalten und den Boss niederbrennen.",
        notesEn: "At 30, 20 and 10% Soul Tether with 5, 8 and 10 souls; each wave gets its own area, the tank moves the boss there first. On the last tether: kill the souls or hold them and burn the boss.",
        steps: [
            step("interrupt", [], "Shriek: jeden Zauber unterbrechen, zwei Unterbrecher-Gruppen im Wechsel.", "Shriek: interrupt every cast, two kick teams taking turns."),
            step("dispel", [], "Tortured Mind: den Fluch entfernen (Magier, Druide).", "Tortured Mind: remove the curse (mage, druid)."),
            step("swap", ["tank"], "Shrouding Bolt: Tankwechsel nach jedem Bolt.", "Shrouding Bolt: swap tanks after every bolt."),
            step("heal", ["healer"], "Haunt: durchheilen.", "Haunt: heal through it."),
            step("note", ["melee"], "Aura of Fear: während Soul Tether vom Boss weg, sonst Furcht.", "Aura of Fear: back off the boss during Soul Tether, or be feared."),
            step("note", [], "Soul Rip: die Betroffenen gehen in ihren Bereich, nah beieinander, aber nicht aufeinander.", "Soul Rip: the ripped go to their area, near each other but not on top of each other."),
            step("cc", [], "Fragmented Soul: betäuben (Holy Wrath) und töten, bevor sie den Boss erreichen.", "Fragmented Soul: stun (Holy Wrath) and kill them before they reach the boss.", ["fragmented-soul"]),
            step("focus", [], "Letzter Tether: alle Seelen töten oder festhalten und den Boss niederbrennen.", "Last tether: kill every soul, or hold them and burn the boss.", ["fragmented-soul"], hp(10)),
        ],
    },
    {
        bossKey: "forever-hyjal/council-of-thorns", name: "Council of Thorns",
        notes: "Vier Druiden mit geteilter Gesundheit: Elder Sendariel, Lady Starsong, Baelin Ashleaf und Mave Whisperwind, jeder mit eigenem Tank und getrennt getankt.",
        notesEn: "Four druids with shared health: Elder Sendariel, Lady Starsong, Baelin Ashleaf and Mave Whisperwind, each with a tank of its own, tanked apart.",
        steps: [
            step("interrupt", [], "Tranquility: jeden Zauber unterbrechen, mit Ersatz-Unterbrechern.", "Tranquility: interrupt every cast, with backup interrupters.", ["mave-whisperwind"]),
            step("tank", ["tank"], "Bärform: Maul trifft den Tank hart, Tank-Cooldowns; danach ist Baelin 10 Sekunden betäubt.", "Bear form: Maul hits the tank hard, tank cooldowns; afterwards Baelin is stunned for 10 seconds.", ["baelin-ashleaf"]),
            step("dispel", [], "Moonfire: vom Tank bannen; der Tank verlässt die Fläche.", "Moonfire: dispel it off the tank; the tank leaves the area.", ["lady-starsong"]),
            step("dispel", [], "Mass Insect Swarm: das Gift sofort entfernen.", "Mass Insect Swarm: remove the poison at once.", ["lady-starsong"]),
            step("adds", ["tank"], "Force of Nature: der Tank von Sendariel nimmt jeden Treant auf.", "Force of Nature: Sendariel's tank picks up every treant.", ["elder-sendariel"]),
            step("note", [], "Hurricane: sofort raus, auch die Tanks.", "Hurricane: get out at once, the tanks too.", ["elder-sendariel"]),
            step("focus", [], "Barkskin: auf einen anderen Druiden wechseln.", "Barkskin: switch to another druid."),
        ],
    },
    {
        bossKey: "forever-hyjal/nythus-the-dreambound", name: "Nythus the Dreambound",
        notes: "Nythus bewegt sich nicht. Der Tank dreht ihn zur Seite, der Raid steht gesammelt an der anderen. Wurzeln schnell brechen, im Traum Mana auffüllen, im Erwachen alles zünden.",
        notesEn: "Nythus never moves. The tank turns him to one side, the raid stacks at another. Break the brambles fast, refill mana in the Dream, burn everything in the Waking.",
        steps: [
            step("swap", ["tank"], "Breath of Decay: frontal auf den Tank; Tankwechsel, sonst steht niemand vorne.", "Breath of Decay: frontal on the tank; swap tanks, nobody else stands in front."),
            step("note", [], "Emerald Lightning: springt auf Umstehende; wer außerhalb des Pulks steht, hält Abstand zu allen.", "Emerald Lightning: jumps to players nearby; whoever stands outside the stack keeps away from everyone."),
            step("focus", [], "Crushing Brambles: die Wurzeln schnell brechen, sonst tötet sie der Zauber; notfalls CC auf die Wurzel.", "Crushing Brambles: break the brambles fast or the cast kills them; CC a bramble if needed."),
            step("buff", ["healer"], "Unstable Dream: mehr Tempo und Manaregeneration; Heiler füllen Mana auf.", "Unstable Dream: more haste and mana regen; healers refill their mana."),
            step("focus", [], "Dreamless Waking: 10 Sekunden betäubt, doppelter Schaden; alle Cooldowns und Tränke.", "Dreamless Waking: stunned for 10 seconds, double damage; every cooldown and potion."),
        ],
    },
    {
        bossKey: "forever-hyjal/the-wild-king", name: "The Wild King",
        notes: "Er wechselt zufällig zwischen Spinne, Donnerechse und Schreckensrabe. Boss in die Mitte, ein Tank vorne. Ab 85 % Dreamfall (Naturwiderstand hilft), ab 65 % Wild Spirits, zuletzt Wild Form mit allem zugleich.",
        notesEn: "He shifts at random between spider, thunder lizard and dread raven. Boss to the middle, one tank in front. From 85% Dreamfall (nature resistance helps), from 65% Wild Spirits, last Wild Form with everything at once.",
        steps: [
            step("note", [], "Spinne: gesammelt auf dem Boss stehen.", "Spider: stack on the boss."),
            step("dispel", [], "Malignancy: das Gift sofort entfernen.", "Malignancy: remove the poison at once."),
            step("focus", [], "Silken Tomb: die Kokons schnell aufbrechen.", "Silken Tomb: break the cocoons fast."),
            step("note", [], "Donnerechse: Fernkampf und Heiler verteilt; Nahkampf und zweiter Tank weg vom Tank (Chain Lightning).", "Thunder lizard: ranged and healers spread; melee and the other tank away from the tank (Chain Lightning)."),
            step("buff", [], "Chain Lightning: Grounding Totem in der Tankgruppe.", "Chain Lightning: Grounding Totem in the tank's group."),
            step("note", [], "Savage Slam: er springt auf einen Spieler; alle in der Nähe laufen raus, bevor der Zauber endet.", "Savage Slam: he leaps onto a player; everyone near runs out before the cast ends."),
            step("swap", ["tank"], "Schreckensrabe – Dire Laceration: Tankwechsel.", "Dread raven - Dire Laceration: swap tanks."),
            step("buff", [], "Dreadful Screech: Furcht auf mehreren Spielern; Tremor Totem vorher stellen.", "Dreadful Screech: fears several players; put down a Tremor Totem first."),
            step("heal", ["healer"], "Dreamfall: Dauerschaden auf dem Raid.", "Dreamfall: constant damage on the raid.", [], hp(85)),
            step("kite", [], "Wild Spirit: fixiert einen Spieler; der zieht ihn durch den Boss (Cleave), der Fernkampf tötet ihn sofort.", "Wild Spirit: fixates a player; they lead it through the boss (cleave), ranged kill it at once.", ["wild-spirit"], hp(65)),
            step("note", [], "Wild Form: alle Fähigkeiten zugleich; aus den Assimilation-Pfützen sofort raus, sie heilen ihn.", "Wild Form: every ability at once; leave the Assimilation pools at once, they heal him.", [], phase(2)),
        ],
    },
    // ---- Onyxia's Lair (Forever) ------------------------------------------------------------------------------------
    // Since 15.12. also checked against wowfguides.com/onyxias-lair, method.gg and conquestcapped.com (Lair Guard: NPC and Blast Nova
    // in the Wowhead Forever data).
    {
        bossKey: "forever-ony/onyxia", name: "Onyxia",
        notes: "Drei Phasen: Phase 2 ab 65 % in der Luft, Phase 3 ab 40 % wieder am Boden mit Furcht. Ihr Kopf zur Wand, der Raid an ihrer Seite. In Phase 2 kommen Onyxian Whelps und Onyxian Lair Guards.",
        notesEn: "Three phases: phase 2 from 65% in the air, phase 3 from 40% back on the ground with fear. Her head to the wall, the raid at her side. In phase 2 Onyxian Whelps and Onyxian Lair Guards join.",
        steps: [
            step("tank", ["tank"], "Flame Breath / Wing Buffet: Tank mit dem Rücken zur Wand, sie schaut zur Wand, niemand vor ihr.", "Flame Breath / Wing Buffet: tank with the back to the wall, she faces the wall, nobody in front of her.", [], phase(1)),
            step("note", [], "Tail Sweep: an den Seiten bleiben.", "Tail Sweep: stay at the sides.", [], phase(1)),
            step("tank", ["tank"], "Knock Away: der Zweite auf der Bedrohungsliste muss ein Tank sein.", "Knock Away: second on the threat list must be a tank.", [], phase(1)),
            step("adds", [], "Onyxian Whelps: kommen aus den Seitenhöhlen, mit Flächenschaden töten; den Höhlen nicht zu nahe kommen.", "Onyxian Whelps: they come from the side caves, kill them with area damage; do not get close to the caves.", ["onyxian-whelp"], phase(2)),
            step("note", [], "Blast Nova: beim Zauber aus der Nähe der Lair Guards gehen.", "Blast Nova: move away from the Lair Guards when they cast it.", ["onyxian-lair-guard"], phase(2)),
            step("note", [], "Fireball: verteilt stehen, das Ziel geht aus der Gruppe.", "Fireball: stand spread, the target leaves the group.", [], phase(2)),
            step("note", [], "Deep Breath: nicht in der Bahn quer durch den Raum vor ihr stehen.", "Deep Breath: do not stand in the band across the room in front of her.", [], phase(2)),
            step("buff", [], "Bellowing Roar: Fear Ward auf den Maintank, Tremor Totem, Berserker Rage.", "Bellowing Roar: Fear Ward on the main tank, Tremor Totem, Berserker Rage.", [], phase(3)),
            step("note", [], "Lava: nicht auf den Rissen im Boden stehen.", "Lava: do not stand on the cracks in the floor.", [], phase(3)),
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
