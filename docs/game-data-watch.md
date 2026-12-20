# Spieldaten-Wächter

Prüft jeden Morgen, ob sich Spieldaten geändert haben, auf denen EventHelper aufbaut (Hotfixes, Sim-Version,
BiS-Guides), und postet einen Bericht in einen Admin-Kanal – jeden Tag, auch wenn nichts Neues dabei ist. Der
Bericht sagt nur, **wo** jemand nachsehen sollte; er ändert keine Daten. Die Daten selbst zieht ein Mensch (oder
eine Claude-Routine) per PR nach, mit dem Label `spieldaten`.

## Quellen (`src/services/gameData/gameDataSources.js`)

| Quelle | Was | Abgleich |
|---|---|---|
| `forever-hotfixes` | Blizzards laufender Hotfix-Artikel für WoW Forever (`news/24315281`) | Abschnitte je Datum, Zeilen mit Kategorie-Etiketten |
| `classic-hotfixes` | Hotfix-Artikel für Classic (`news/24315749`), **nur der Burning-Crusade-Teil** | wie oben |
| `wowsims` | GitHub `releases/latest` von `wowsims/tbc-new` | gegen `BIS_VERSION` der erzeugten BiS-Daten |
| `wowhead-bis` | `dateModified` der vier Heiler-BiS-Hubs auf Wowhead | gegen das Abrufdatum unserer Wowhead-Daten; nicht lesbar = `unchecked` |
| `data-prs` | offene PRs dieses Repos mit dem Label `spieldaten` | nur gezählt und verlinkt, ändert `quiet` nicht |

Alle Quellen sind öffentlich (GitHub-API ohne Anmeldung); es wird kein Zugangsschlüssel gelesen. Wirft eine
Quelle, steht sie im Bericht mit `status: "error"` und dem Grund, die anderen laufen weiter. Eine Hotfix-Seite
ohne erkennbaren Abschnitt gilt als Fehler (die Seite hat sich vermutlich umgebaut), nicht als „nichts Neues“.

Der Parser (`hotfixParser.js`) liest die Artikel-HTML: Datumsüberschriften, darunter Kategorie-Absätze
(„Raids“, „Alchemy“, Bossname …) und Aufzählungen. Jede Zeile trägt die Kette ihrer Etiketten.

## Zuordnung zu Bereichen (`keywordIndex.js`)

Jede Zeile wird per Stichwort (ohne Groß-/Kleinschreibung, an Wortgrenzen) den Bereichen zugeordnet, die sie
betreffen könnte: `raidplan`, `raidprep`, `gearfinder`, `enchants`, `phase`, `logcheck`, `tbc`. Die Wörter
kommen soweit möglich aus unseren eigenen Daten (Bosse und Raids aus `gameVersions/forever.js` und
`tbcContent`, Boss-Fähigkeiten aus `raidplanAbilities.json`, Consumables, Totems, Buffs), dazu wenige allgemeine
Wörter je Bereich. Boss-Fähigkeiten zählen nur unter einer Raid-Kategorie, weil viele wie Klassenzauber heißen.
Zeilen ohne Bereich zählen als `otherCount`, ohne Text.

## Lauf (`gameDataRun.js`)

- Ein unbekannter Datumsabschnitt ist ganz neu. Ändert sich der Hash eines bekannten Abschnitts, kommen nur die
  Zeilen mit neuem Hash in den Bericht (Blizzard ergänzt Tage nachträglich).
- **Erster Lauf je Quelle:** alles wird als gesehen gemerkt, die letzten **14 Tage** stehen trotzdem im Bericht.
- Abschnitte älter als 180 Tage werden weder gemerkt noch berichtet.
- `wowsims` und `wowhead-bis` melden `changed` einmal je neuem Stand, danach `ok` mit dem Unterschied im Detail.
- `quiet` = keine Quelle mit `changed` oder `error`.
- Läuft schon ein Lauf, wirft ein zweiter `BusyError` (`code: "busy"`, die API antwortet 409).

## Zeitplan (`gameDataJob.js`)

Täglich ab **07:00 Europe/Berlin**, eingehängt in `src/web/http/jobs.js` als `gameDataWatch`, **nur auf der
Live-Instanz** (`isLiveInstance`). Der Job schaut regelmäßig, ob `lastRun` vor dem heutigen 07:00 liegt – ein
Neustart läuft also weder doppelt noch lässt er den Tag aus, und ein „Jetzt prüfen“ nach 07:00 zählt als Lauf des
Tages. Auf Dev-Instanzen gibt es nur „Jetzt prüfen“.

## Discord-Post (`gameDataCard.js`)

Eine Karte im Kanal aus der Einstellung `gameDataChannelId` (Konfig-Store), jeden Tag: neue Zeilen je Bereich
(höchstens drei je Bereich, lange Zeilen gekürzt, Rest als „… und n weitere“), Stand der Quellen, Knöpfe „Im Web
öffnen“ (`/system/spieldaten`) und bis zu vier offene Daten-PRs. Ohne Neues heißt die Karte „Keine neuen
Spieldaten-Änderungen“ und zeigt nur den Stand der Quellen. Ist kein Kanal
gesetzt, wird nicht gepostet; der Bericht steht trotzdem im Store. Orga-Text, daher Deutsch.

## Store

`data/game-data-watch.json` (`src/stores/settings/gameDataWatchStore.js`): `{ seen, reports, lastRun }` –
`seen` je Quelle (Abschnitts- und Zeilen-Hashes, gesehene Versionen), die letzten **30** Berichte, Zeit des
letzten Laufs. Löschen = der nächste Lauf ist wieder ein erster Lauf (14 Tage).

Form eines Berichts:

```
{ id, at, trigger: "schedule"|"manual", quiet,
  sources: [{ id, status: "ok"|"changed"|"error"|"unchecked", detail, url }],
  items:   [{ source, date, title, url, areas: [{ area, lines }], otherCount }],
  versions:[{ source: "wowsims", ours, latest, url }],
  openPrs: [{ number, title, url }] }
```

## API (`src/web/apiRoutes/system/gameData.js`)

Nur Super-Admins (`adminOnly`, `full`); POST und PUT mit CSRF.

| Route | Antwort |
|---|---|
| `GET /api/system/game-data` | `{ lastRun, nextRun, channelId, schedule: "07:00 Europe/Berlin", reports }` |
| `POST /api/system/game-data/run` | wie GET nach einem Lauf mit `trigger: "manual"`; läuft schon einer: 409 `busy` |
| `PUT /api/system/game-data/settings` | Body `{ channelId: string\|null }`; `null`/`""` leert, sonst Snowflake, sonst 400 `invalid_channel`; Antwort wie GET |

`nextRun` ist UTC-ISO, auf Dev `null`; `channelId` ist `null`, wenn keiner gesetzt ist. Der PUT prüft nur das
Format, nicht ob der Bot den Kanal sieht.

## Tests

`test/services/gameData/*.test.js` (Parser gegen `test/fixtures/gameData/forever-hotfixes.html`, Wortgrenzen,
erster Lauf, Hash-Änderung, Quellenfehler, Doppellauf, Karte mit Kürzung und „Nichts Neues“, Zeitplan),
`test/stores/settings/gameDataWatchStore.test.js`, `test/web/apiRoutes/system/gameData.test.js` (Rechte, CSRF,
409, Einstellung), `test/web/http/jobs.test.js`.
