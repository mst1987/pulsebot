# Spieldaten-Wächter

Prüft jeden Morgen, ob sich Spieldaten geändert haben, auf denen EventHelper aufbaut (Hotfixes, Sim-Version,
BiS-Guides), und postet einen Bericht in einen Admin-Kanal – jeden Tag, auch wenn nichts Neues dabei ist. Der
Bericht sagt nur, **wo** jemand nachsehen sollte; er ändert keine Daten. Die Daten selbst zieht ein Mensch (oder
eine Claude-Routine) per PR nach, mit dem Label `spieldaten`.

## Quellen (`src/services/gameData/gameDataSources.js`)

| Quelle | Was | Abgleich |
|---|---|---|
| `forever-hotfixes` | Blizzards laufender Hotfix-Artikel für WoW Forever (`news/24315281`) | Abschnitte je Datum, Zeilen mit Kategorie-Etiketten |
| `classic-hotfixes` | Wowhead-Blue-Tracker für TBC als RSS (`wowhead.com/tbc/blue-tracker?rss`) | neue Einträge seit dem letzten Lauf (per guid), nur relevante Titel |
| `wowsims` | GitHub `releases/latest` von `wowsims/tbc-new` | gegen `BIS_VERSION` der erzeugten BiS-Daten |
| `wowhead-bis` | `dateModified` der vier Heiler-BiS-Hubs auf Wowhead | gegen das Abrufdatum unserer Wowhead-Daten; nicht lesbar = `unchecked` |
| `data-prs` | offene PRs dieses Repos mit dem Label `spieldaten` | nur gezählt und verlinkt, ändert `quiet` nicht |

Alle Quellen sind öffentlich (GitHub-API ohne Anmeldung); es wird kein Zugangsschlüssel gelesen. Die Quellen
werden gleichzeitig abgefragt (`Promise.allSettled`), das Ergebnis steht trotzdem in der festen Reihenfolge von
`SOURCE_IDS`. Wirft eine Quelle, steht sie im Bericht mit `status: "error"` und dem Grund, die anderen laufen
weiter. Eine Hotfix-Seite ohne erkennbaren Abschnitt gilt als Fehler (die Seite hat sich vermutlich umgebaut),
nicht als „nichts Neues“.

**TBC über den Blue Tracker:** Für TBC Anniversary gibt es keinen festen Blizzard-Hotfix-Artikel (der früher
eingetragene `news/24315749` ist ein Retail-Artikel). Stattdessen liest `blueTrackerFeed.js` den RSS-Feed des
Wowhead-Blue-Trackers für TBC: je Eintrag guid, Link, Titel, Tag des `pubDate` (in der Zeitzone des Posts) und
die Kurzbeschreibung ohne Wowheads „By … on …“. Gemeldet werden nur neue guids mit relevantem Titel (Hotfix,
Burning Crusade, Anniversary, Sunwell, Phase, Patch Notes, Class Changes), außer Shop-Posts (Titel mit „Save“,
„Sale“, „%“, „Bundle(s)“ oder „Pack(s)“, die nicht zugleich „Hotfix“ oder „Patch Notes“ nennen); andere neue
Einträge werden nur gezählt. Gleicher Titel am selben Tag (US- und EU-Post) erscheint einmal. Die Links werden nicht verfolgt. Jeder
Eintrag gilt als TBC (Bereich `tbc`) und läuft mit Titel und Beschreibung zusätzlich durch den Stichwort-Abgleich.
Ein Feed ohne Einträge ist ein Fehler (Aufbau geändert?). Fixture: `test/fixtures/gameData/tbc-blue-tracker.xml`
(echter Feed, auf vier Einträge gekürzt). Der Forever-Feed (`wowhead.com/forever/blue-tracker?rss`) hat dieselbe
Form und wäre eine mögliche Zusatzquelle.

**Wowhead nur grob:** `dateModified` eines Guide-Hubs ändert sich auch bei Textkorrekturen, Bildern oder
Kommentar-Umbauten. `changed` heißt dort nur „mal ansehen“, nicht „BiS-Liste geändert“.

Der Parser (`hotfixParser.js`) liest die Artikel-HTML: Datumsüberschriften, darunter Kategorie-Absätze
(„Raids“, „Alchemy“, Bossname …) und Aufzählungen. Jede Zeile trägt die Kette ihrer Etiketten.

## Zuordnung zu Bereichen (`keywordIndex.js`)

Jede Zeile wird per Stichwort (ohne Groß-/Kleinschreibung, an Wortgrenzen) den Bereichen zugeordnet, die sie
betreffen könnte: `raidplan`, `raidprep`, `gearfinder`, `enchants`, `phase`, `logcheck`, `tbc`. Die Wörter
kommen soweit möglich aus unseren eigenen Daten (Bosse und Raids aus `gameVersions/forever.js` und
`tbcContent`, Boss-Fähigkeiten aus `raidplanAbilities.json`, Consumables, Totems, Buffs), dazu wenige allgemeine
Wörter je Bereich. Boss-Fähigkeiten zählen nur unter einer Raid-Kategorie, weil viele wie Klassenzauber heißen.
Bossnamen von Forever kommen aus `bosses`, `finalBossNames` und `bossHints`. Zeilen ohne Bereich zählen als
`otherCount`, ohne Text.

Ausgefiltert wird Rauschen, das sonst jeden Tag Treffer bringt: Entwickler-Notizen, Dungeon- und Quest-Zeilen
sowie Geister-/Teleport-Zeilen ohne Boss (`raidplan`), Herstellungs- und Händlerdetails wie „requires“, Reagenzien,
Rezepte, Verkaufspreis, BoP (`raidprep`, `enchants`), Formeln und Entzaubern (`enchants`), „weapon damage“
(`gearfinder`). Wirkdauer-Änderungen von Elixieren und Fläschchen zählen weiter. Der Test „keywordIndex on the
Forever fixture“ hält Ober- und Untergrenzen je Bereich und Pflicht-Treffer fest.

## Lauf (`gameDataRun.js`)

- Gemerkt wird je Datum: Stehen zwei Blöcke unter demselben Datum, zählen sie als ein Tag (Zeilen zusammen, Hash
  aus beiden).
- Ein unbekannter Datumsabschnitt ist ganz neu. Ändert sich der Hash eines bekannten Abschnitts, kommen nur die
  Zeilen mit neuem Hash in den Bericht (Blizzard ergänzt Tage nachträglich).
- **Erster Lauf je Quelle:** alles wird als gesehen gemerkt, die letzten **14 Tage** stehen trotzdem im Bericht.
- Abschnitte älter als 180 Tage werden weder gemerkt noch berichtet.
- Feed-Quellen (`classic-hotfixes`) merken sich die guids der letzten 180 Tage; erster Lauf wie oben (14 Tage).
- `wowsims` und `wowhead-bis` melden `changed` einmal je neuem Stand, danach `ok` mit dem Unterschied im Detail.
- `quiet` = keine Quelle mit `changed` oder `error`.
- Läuft schon ein Lauf, wirft ein zweiter `BusyError` (`code: "busy"`, die API antwortet 409).

## Zeitplan (`gameDataJob.js`)

Täglich ab **07:00 Europe/Berlin**, eingehängt in `src/web/http/jobs.js` als `gameDataWatch`, **nur auf der
Live-Instanz** (`isLiveInstance`). Der Job schaut regelmäßig, ob `lastRun` vor dem heutigen 07:00 liegt – ein
Neustart läuft also weder doppelt noch lässt er den Tag aus, und ein „Jetzt prüfen“ nach 07:00 zählt als Lauf des
Tages. Auf Dev-Instanzen gibt es nur „Jetzt prüfen“.

**Nachposten:** Jeder Bericht trägt `posted` (`true` angekommen, `null` kein Kanal gesetzt, `false` Post
fehlgeschlagen). Ist der neueste Bericht `posted: false` und jünger als 24 Stunden, postet ihn der nächste Tick
nach (`postPending`), etwa wenn der Bot um 07:00 noch nicht eingeloggt war. Ältere Berichte und solche ohne
das Feld bleiben in Ruhe.

## Discord-Post (`gameDataCard.js`)

Eine Karte im Kanal aus der Einstellung `gameDataChannelId` (Konfig-Store, nur Voll-Admins dürfen sie ändern),
jeden Tag. Aufbau, damit nichts Wichtiges dem Längenlimit zum Opfer fällt:

1. **Stand der Quellen zuerst** (eigenes Budget), Fehler also immer sichtbar. Fällt eine Quelle aus, ist die
   Karte gelb (`warn`) und der Titel nennt sie („Spieldaten-Prüfung: Quelle ausgefallen (…)“).
2. **Neue Zeilen je Bereich**, jeder Bereich mit festem Budget: höchstens drei Zeilen, Zeilen über 140 Zeichen
   gekürzt, Rest als „… und n weitere“. `raidplan` zeigt keine Einzelzeilen, sondern je Instanz die Bosse mit
   Anzahl („Hyjal Summit: Anara Chillwind 6, Sylvestris 3“). Die Namen faltet `raidNames.js` auf unsere aus
   `forever.js`: führendes „The“ und Klammerzusätze zählen nicht („The Barrow Deeps“ = „Barrow Deeps“), Kurzformen
   werden zum vollen Bossnamen („Kathris“ → „Kathris the Haunted“), Apostrophe werden gerade, und der Boss bestimmt
   die Instanz (Onyxia unter „Hyjal Summit“ landet bei „Onyxia's Lair“). Unbekannte Namen bleiben, wie sie sind.
3. Knöpfe „Im Web öffnen“ (`/system/spieldaten`) und bis zu vier offene Daten-PRs.

Blizzards Text wird für Discord-Markdown maskiert (`escapeMarkdown`), damit Sterne, Unterstriche, Überschriften
oder Links aus dem Artikel nicht als Formatierung wirken. Ohne Neues heißt die Karte „Keine neuen
Spieldaten-Änderungen“ und zeigt nur den Stand der Quellen. Ist kein Kanal gesetzt, wird nicht gepostet; der
Bericht steht trotzdem im Store. Orga-Text, daher Deutsch.

## Claude-Routine (Daten nachziehen)

Der Wächter meldet nur. Die Daten zieht eine Claude-Routine in der Cloud nach: täglich **06:00 Europe/Berlin**,
also vor dem Bot-Bericht. Sie liest die Hotfix-Artikel, arbeitet betroffene Spieldaten ein (Raidplan-Katalog,
Consumables, Gear-Daten …) und öffnet dafür PRs mit dem Label **`spieldaten`**. Der Bot-Bericht um 07:00 listet
diese PRs (`data-prs`), Mergen bleibt Sache eines Menschen.

Wie weit die Routine gekommen ist, steht in `src/config/data/gameDataProcessed.json`: je Quelle das letzte
eingearbeitete Datum (`"forever-hotfixes": "2026-12-18"`). Die Routine liest es zu Beginn, arbeitet nur neuere
Abschnitte bzw. Einträge ab und setzt es im selben PR weiter. Die Datei liegt im Docker-Image; der Bot zeigt den
Stand als „eingearbeitet bis TT.MM.JJJJ“ im Quellenblock der Karte und liefert ihn als `processedThrough` im
Bericht und in der GET-Antwort (nur Quellen-IDs mit einem Datum `YYYY-MM-DD`, andere Schlüssel wie `note` fallen
weg). Er gilt erst nach dem Deploy des PRs.

## Store

`data/game-data-watch.json` (`src/stores/settings/gameDataWatchStore.js`): `{ seen, reports, lastRun }` –
`seen` je Quelle (Abschnitts- und Zeilen-Hashes, gesehene Versionen), die letzten **30** Berichte, Zeit des
letzten Laufs. Löschen = der nächste Lauf ist wieder ein erster Lauf (14 Tage).

Form eines Berichts (`id` = `gd-` plus Zeitpunkt des Laufs in UTC als `YYYYMMDDhhmmss`, z. B.
`gd-20261220060012`):

```
{ id, at, trigger: "schedule"|"manual", quiet, posted: true|false|null,
  sources: [{ id, status: "ok"|"changed"|"error"|"unchecked", detail, url }],
  items:   [{ source, date, title, url, description?, otherCount,   // description nur bei Feed-Einträgen
              areas: [{ area, lines, groups? }] }],   // groups nur bei raidplan:
                                                      // [{ raid, count, bosses: [{ boss, count }] }]
  versions:[{ source: "wowsims", ours, latest, url }],
  openPrs: [{ number, title, url }],
  processedThrough: { "forever-hotfixes": "2026-12-18", … } }
```

## API (`src/web/apiRoutes/system/gameData.js`)

Nur Super-Admins (`adminOnly`, `full`); POST und PUT mit CSRF.

| Route | Antwort |
|---|---|
| `GET /api/system/game-data` | `{ lastRun, nextRun, channelId, schedule: "07:00 Europe/Berlin", processedThrough, reports }` |
| `POST /api/system/game-data/run` | wie GET nach einem Lauf mit `trigger: "manual"`; läuft schon einer: 409 `busy` |
| `PUT /api/system/game-data/settings` | Body `{ channelId: string\|null }`; `null`/`""` leert, sonst Snowflake, sonst 400 `invalid_channel`; Antwort wie GET |

`nextRun` ist UTC-ISO, auf Dev `null`; `channelId` ist `null`, wenn keiner gesetzt ist. Der PUT prüft nur das
Format, nicht ob der Bot den Kanal sieht.

## Tests

`test/services/gameData/*.test.js` (Parser gegen `test/fixtures/gameData/forever-hotfixes.html`, Feed gegen
`tbc-blue-tracker.xml`, Wortgrenzen,
erster Lauf, Hash-Änderung, Quellenfehler, Doppellauf, Karte mit Kürzung und „Nichts Neues“, Zeitplan),
`test/stores/settings/gameDataWatchStore.test.js`, `test/web/apiRoutes/system/gameData.test.js` (Rechte, CSRF,
409, Einstellung), `test/web/http/jobs.test.js`.
