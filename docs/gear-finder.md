# Gear Finder (WoW Forever)

Der Gear Finder zeigt einem Raider, welche Items seine Klasse in WoW Forever tragen kann, und vergleicht sie mit
dem, was sein Charakter gerade trägt. Begonnen mit Krieger (Schutz); weitere Klassen kommen über `CLASSES` in
`src/services/characters/gearFinder.js`.

Der Weg der Daten: **Generator** (lokal, liest den Spielclient) → **Upload** durch einen Super-Admin →
`data/forever-items.json` auf dem Server → **Lese-API** für die Web-Seite.

## Quellen

- **DB2-Tabellen von wago.tools** zum Client-Build (CSV): `Item`, `ItemSparse` (auch deDE), `ItemEffect`,
  `ItemXItemEffect`, die Appearance-Tabellen, die Formel-Tabellen (`RandPropPoints`, Rüstung, Waffenschaden) und die
  Spell-Tabellen für die Effekt-Texte — die Liste steht in `CSV_TABLES` (`scripts/forever-items/tables.js`).
- **Hotfix-Cache des Clients** `<WoW>/_forever_/Cache/ADB/enUS/DBCache.bin` (und `deDE/DBCache.bin` für deutsche
  Namen): Forever ändert Items per Hotfix, die nur dort stehen. Der Client wird **nur gelesen**.
- **Icon-Namen** aus der wowdev-Community-Listfile (Datei-ID → Name).
- **Verworfen:** Blizzard-API, ForeverDB und Wowhead — alle drei kennen den Forever-Stand nicht verlässlich.

## Generator (`npm run forever:items`)

`scripts/forever-items/build.js [--client <ADB-Ordner>] [--out <datei>] [--build <version>]`. Ohne `--build` leitet
er den Build aus dem Hotfix-Cache ab (`sources.resolveBuild`). Downloads landen in `data/cache/forever-items/` (git-ignoriert), das Ergebnis
standardmäßig in `data/cache/forever-items/items-forever.json` (rund 13 000 Items, etwa 4 MB).

**Die Item-Datei kommt nie ins Repo** (das Repo ist öffentlich); die Tests nutzen eine Handvoll Items als
Fixture. Bausteine: `adb.js` (DBCache.bin lesen), `csv.js`/`tables.js` (Tabellen laden), `formulas.js`/`arith.js`
(Werte je Item-Level), `effects.js`/`spellText.js` (Effekte und ihr Text), `statNames.js`, `icons.js`,
`assemble.js` (Datei zusammensetzen, rein), `sources.js` (Downloads).

### Format 3

```js
{ format: 3, game: "WoW Forever", build: "1.60.1.71309",
  items: [{ id, name: { en, de }, slot, inv, cls, sub, ilvl, q, reqLevel, icon, iconId, classes, set,
            stats, armor, weapon, effects: [{ cat, value, unit, proc, conditional, asStat, text: { en, de } }] }] }
```

Nur Rüstung (`cls` 4) und Waffen (`cls` 2) mit Ausrüstungsplatz. `classes` ist die `AllowableClass`-Maske
(-1 oder 0 = alle), `de` ist `null`, wenn der Cache keinen deutschen Namen kennt.

## Raid-Ladebildschirme (`npm run forever:raidart`)

`scripts/forever-raidart/build.js [--client <WoW-Ordner>] [--product wowf] [--flavor _forever_] [--out <ordner>]`
holt die Ladebildschirme der Forever-Raids aus dem installierten Client und schreibt
`data/cache/forever-raidart/<instanceId>.jpg` (höchstens 1280 px breit, unter 900 KB). **Die Bilder gehören Blizzard
und kommen nie ins Repo**; der Client wird nur gelesen und darf dabei laufen.

- **Kette:** wago.tools `Map.csv` zum Client-Build (Map → `LoadingScreenID`, Download-Cache wie beim Item-Generator)
  → `LoadingScreens.db2` (FileDataID 1266541) aus dem CASC des Clients → Bild-FileDataID (`MainImageFileDataID`,
  sonst die alten Wide-/Narrow-Felder) → BLP2 → durchsichtige Balken abschneiden → JPEG (eigener Encoder, keine
  Abhängigkeit).
- **Verschlüsselung:** neue Zeilen und Bilder sind mit TACT-Schlüsseln verschlüsselt. Die Schlüssel kommen aus dem
  Client selbst (`TactKey.db2`/`TactKeyLookup.db2` plus Hotfix-Cache `<flavor>/Cache/ADB/enUS/DBCache.bin`); fehlt
  einer, nennt das Skript seinen Namen.
- **Zuordnung** in `INSTANCES`: `forever-barrow` → Map 3052, `forever-hyjal` → Map 2981, `forever-ony` → Map 249.
  Forever hat keine eigene Onyxia-Map, dort kommt der klassische Ladebildschirm (512×512).
- Bausteine: `casc.js` (Build-Info, Encoding, Root, Index, Daten), `blte.js` + `salsa20.js`, `db2.js` (WDC5),
  `tactKeys.js`, `blp.js`, `image.js`, `jpeg.js`.

## Upload (System, nur Super-Admins)

- `GET /api/system/forever-items` → `{ present, count, build, uploadedAt, uploadedBy }`.
- `POST /api/system/forever-items` (CSRF), Rumpf = die Datei (`apiRoutes/system/foreverItems.js`), **gzip-gepackt**
  (`Content-Type: application/gzip` oder `Content-Encoding: gzip`; der Client packt mit
  `CompressionStream("gzip")`) höchstens **1 MB** gepackt und **8 MB** entpackt, ungepackt höchstens 8 MB.
  Format 3 packt auf rund 570 KB (4 MB roh), passt also ohne Kürzen. Entpackt wird mit `maxOutputLength`, eine
  Zip-Bombe bricht beim Limit ab. Zu groß → 413 `too_large` (der Rumpf wird bis 32 MB gelesen und verworfen, damit
  die Antwort ankommt), kaputtes gzip → 400 `bad_gzip`. Geprüft: `format` 3, mehr als 1000 Items, je Item `id`,
  `name.en`, `slot`, `cls`, `sub`, `ilvl`, `q`. Antwort `{ ok, count, build, uploadedAt }`, sonst 400 mit
  `bad_json`, `bad_format`, `too_few` oder `bad_item` („Item Nr. N: …“) — dann bleibt der alte Stand.
- Gespeichert atomar in `data/forever-items.json` (`stores/loot/foreverItemsStore.js`):
  `{ format, build, game, uploadedAt, uploadedBy, count, items }`. Eine Datei in einem anderen Format gilt als
  nicht vorhanden.
- **Prod-Proxy:** nginx lässt ohne eigene Regel nur 1 MB durch (docs/deployment.md). Der gepackte Upload bleibt
  darunter, eine Server-Änderung ist nicht nötig.

## Lese-API (Vertrag mit dem Web-Client)

Beide Routen: Bereich `signup`, `scope: "all"` (Begründung in docs/permissions.md), Antwort im üblichen
`{ data }`-Umschlag. Der vollständige Vertrag steht oben in `src/web/apiRoutes/roster/gearFinder.js`.

- `GET /api/gearfinder/items?class=warrior` → `{ build, uploadedAt, items }`, nur was die Klasse tragen kann
  (Krieger: Stoff, Leder, Kette, Platte, Schilde, Umhänge, Hals, Ringe, Schmuck und alle erlernbaren Waffenarten;
  keine Relikte, Zauberstäbe, Angeln, „In der Schildhand“-Items; ab Qualität 2; keine Hemden und Wappenröcke; die
  Klassenmaske des Items zählt). Quelle der Krieger-Liste: wago.tools Build 1.60.1.71309 (`SkillRaceClassInfo`,
  `SkillLine`) und der Forever-Guide von Warcraft Tavern; Platte ab Stufe 40 und Stangenwaffen ab Stufe 20 filtert die
  Liste nicht, jedes Item hat ohnehin `reqLevel`. Ohne Upload 200 `{ build: null, uploadedAt: null, items: [] }`. ETag +
  `Cache-Control: private, no-cache`, passendes `If-None-Match` → 304. Der Rumpf geht br-/gzip-gepackt raus, einmal je Upload, Klasse und Kodierung
  gepackt und gemerkt (`compression.install` lässt Antworten mit eigenem `Content-Encoding` durch). Andere Klasse →
  400 `bad_class`.
  Die Liste je Upload und Klasse wird einmal berechnet und gehalten.
- `GET /api/profile/gearfinder/equipped?character=<profileKey>` → `{ character, sheet, equipped: [{ slot, hand?, itemId,
  enchant }] }` für einen **eigenen** Charakter aus „Mein Profil“; `slot` ist der Item-Slot (`twohand`, `onehand`,
  `shield` …), `hand` nur an den Waffenplätzen (`main`, `off`, `ranged`), weil eine Einhandwaffe in beiden Händen
  stecken kann; die Ausrüstung kommt aus der Forever-Armory wie
  beim Gearcheck (`services/characters/characterArmory.js`). Ein Charakter einer anderen Version → 400
  `not_forever`; ohne Charakter 404 `no_character`, unbekannter Schlüssel 404 `unknown_character`. Ohne
  `character` gilt der erste Charakter der Hauptversion (`pickCharacter`, wie beim Gearcheck).
  `wowheadPath` (`"forever"`, leer bei abgeschalteten Wowhead-Links) gehört ebenfalls zur Antwort. Damit verlinkt der
  Client die Item-Namen auf Wowhead, und `power.js` zeigt dort den Spiel-Tooltip.

## Phase: nur erhältliche Items

Forever öffnet die Classic-Raids nach und nach. In Phase 1 (ab 09.12.2026) sind Barrow Deeps, Hyjal Summit (Forever),
Onyxia und die Dungeons offen. MC, BWL, ZG, AQ20, AQ40 und Naxxramas sind noch zu.

- **Item-Listen:** `src/config/data/foreverClosedSources.json` enthält die Item-IDs je Gruppe.
  - **Raids:** `mc`, `bwl`, `zg`, `aq20`, `aq40`, `naxx`. Darin stehen Boss- und Trash-Drops, Token-, Quest- und
    Münzbelohnungen, Questketten wie Donnerzorn, Atiesh oder Nefarians Kopf und Herstellbares aus raid-eigenem
    Material (Lava-/Feuerkern, Kernleder, Obsidiansplitter).
  - **Weitere Gruppen:** `worldboss` (Kazzak, Smaragddrachen), `aqwar` (AQ-Kriegseinsatz, Brut von Nozdormu) und
    `pvprank` (Rang 12–14).
  - **Nicht im Spiel:** `unused` sind Platzhalter wie „[PH]“ oder „UNUSED“, Aschenbringer und Classic-Items, für die
    Wowhead Classic gar keine Quelle kennt (kein Drop, keine Quest, kein Rezept, kein Händler), z. B. 23058 oder
    21587. Sie fehlen in der API immer.
  - **Recherche:** am 08.12.2026 gegen Wowhead Classic (der Forever-Bereich antwortet Skripten mit 403) und die
    Forever-Clienttabellen (`CollectableSourceInfo`).
  - **Warum nicht aus dem Client:** Die Client-Daten ordnen nur etwa 2 % der Items einem Raid zu, ein Encounter
    Journal hat der Forever-Client nicht.
  - **Onyxia:** Ihre Beute (T2-Helme) steht in keiner Liste, denn Onyxia ist offen.
- **Phase:** `closedSources` in `src/config/gameVersions/forever.js`, dort mit Belegen.
  - In Phase 1 sind alle Gruppen zu außer `pvprank`, denn die Ehrenränge sind live.
  - Öffnet etwas, wird es dort ausgetragen. Ein neuer Upload ist dafür nicht nötig.
- **API:** Ein Item aus geschlossenem Inhalt trägt `closed: "<gruppe>"`. Weil das ETag am Inhalt hängt, bekommt der
  Browser nach einem Phasenwechsel die neue Liste.
- **Client:**
  - Der Vergleich schlägt solche Items nie als Upgrade vor, auch nicht als Partner für die andere Hand.
  - Die Suche blendet sie aus. Mit dem Schalter „Noch nicht erhältlich“ erscheinen sie mit dem Hinweis
    „<Quelle>, noch geschlossen“ und ihrem Gewinn.
- **Offen:**
  - Die Beute von Barrow Deeps, Hyjal (Forever) und Onyxia (Forever) ist erst nach dem Start belegt.
  - Für Forever-eigene IDs ab 100000 fand die Recherche keine Quelle, sie gelten als offen (z. B. 284587
    Knöchelschlitzer).
  - Sichtbar bleiben die T0.5-Quests, deren Forever-Status unbelegt ist.
