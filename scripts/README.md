# scripts/

Einmal- und Wartungs-Scripts neben dem Bot. Keines läuft zur Laufzeit des Bots; alle werden aus dem
Projekt-Root gestartet (`npm run <alias>` oder `node scripts/<datei>.js`), weil sie `.env` / `.env.dev`
relativ zum Arbeitsverzeichnis lesen. Aufruf und Optionen stehen jeweils im Kopfkommentar des Scripts.

Generierte Daten landen als JSON in `src/config/generated/` (welches Modul sie liest:
`src/config/generated/README.md`). Generierte Dateien nie von Hand ändern, sondern das Script erneut laufen
lassen.

| Script | Zweck | Ausgabe | npm-Alias | Test |
|---|---|---|---|---|
| `agent-overview.js` | Übersicht der laufenden Agenten je Worktree: Änderungen, Testinstanz, PR, was zu prüfen ist | Terminal; `--html` schreibt `eventhelper-agent-overview.html` ins Temp-Verzeichnis, `--serve` eine lokale Seite | `agents` | ja |
| `backup/list.js` | Die lokalen Schnappschüsse, neuester zuerst, mit Zeit, Grund, Größe und Kennzahlen aus dem Manifest (`--json`); Namen für `backup:restore` (docs/backup.md „Wiederherstellen“) | Terminal; Exit 0/2 | `backup:list` | ja (`test/scripts/backupList.test.js`) |
| `backup/restore.js` | Spielt einen Schnappschuss nach `DATA_DIR` zurück: prüft sha256 und JSON, verweigert bei laufendem Bot (`--force`), legt vorher einen `pre-restore`-Schnappschuss an (`<name\|latest\|pfad> [--dry-run] [--only <relpfad>]... [--prune] [--json]`); Runbook in docs/backup.md | `DATA_DIR`, `$BACKUP_DIR/snapshots/<name>-pre-restore/`; Exit 0/1/2/3/4 (fertig/Fehler/Argumente/gesperrt/Bot läuft) | `backup:restore` | ja (`test/scripts/backupRestore.test.js`) |
| `backup/restore-test.js` | Die Wiederherstellungsprobe von Hand (`[--json]`), dieselbe Logik wie der wöchentliche Job: neuester Schnappschuss geprüft, in `$BACKUP_DIR/.restore-test-<id>/` zurückgespielt, von jedem Store gelesen, Kennzahlen gegen Manifest und Live-Stand, danach gelöscht; läuft neben dem Bot (docs/backup.md „Wiederherstellungsprobe“) | `$BACKUP_DIR/status/restore-test.json`; Exit 0/1/2 (bestanden/durchgefallen/Argumente) | `backup:restore-test` | ja (`test/scripts/backupRestoreTest.test.js`) |
| `backup/offsite.sh` | Nächtliche verschlüsselte Kopie außer Haus (restic nach Cloudflare R2) samt Server-Konfiguration; läuft als systemd-Timer (`backup/systemd/`) auf dem Server, nicht aus dem Projekt-Root; `--dry-run` schreibt nichts (`docs/backup.md`) | `$BACKUP_DIR/status/offsite.json` | – | ja (`test/scripts/backupOffsite.test.js`, nur unter Linux) |
| `backup/snapshot.js` | Ein Schnappschuss von `DATA_DIR` ohne laufenden Bot (`--reason manual\|deploy\|pre-restore [--from <sha>] [--to <sha>] [--json]`), dieselbe Logik wie der stündliche Job; für den Deploy (#695) und das Wiederherstellen (#693), siehe docs/data-storage.md | `$BACKUP_DIR/snapshots/<name>/`, `status/snapshot.json`; Exit 0/1/2/3 (fertig/Fehler/Argumente/gesperrt) | `backup:snapshot` | ja (`test/scripts/backupSnapshot.test.js`) |
| `build-cla-data.js` | CLA-Referenzdaten (Enchant-Blacklist, Sockel, Schattenresistenz, Consumables) aus `data-sources/cla/` und dem git-ignorierten `clasp clone` der Apps-Script-Quelle | `claData.json` | `data:cla` | nein |
| `build-rpb-data.js` | RPB-Referenzdaten (Konfig-Sheet, Validierung, Spell-Haste, Spell-Icons) aus `data-sources/rpb/` | `rpbData.json` (fehlende Icons fragt es bei Wowhead nach und merkt sie in `data-sources/rpb/spell-icons.json`) | `data:rpb` | nein |
| `build-raidplan-abilities.js` | Boss-Fähigkeiten der Forever-Encounter und Spieler-Werkzeuge (Frostfalle) für die Raidplan-Palette aus `data-sources/raidplan/`; nur bestätigte Einträge, `confirmedBy` wird zu `sources`, Forever und TBC getrennt (docs/raidplan/abilities.md) | `raidplanAbilities.json` | `data:abilities` | ja (`test/scripts/buildRaidplanAbilities.test.js`) |
| `check-main-clean.js` | Meldet alles, was den Haupt-Checkout verschmutzt; auch vom Stop-Hook benutzt | Zeilen + Exit-Code 1, still bei sauberem Stand | `check:main` | ja (`test/claude-hooks/`) |
| `fetch-boss-icons.js` | Boss-Icons von Warcraft Logs (TBC und WoW Forever) für die Boss-Tabs der Report-Seite und den Raidplan (braucht `WARCRAFTLOGS_API_KEY`) | `src/web-client/public/bosses/*.jpg`, `bossIcons.json` | `data:icons` | nein |
| `fetch-spec-icons.js` | Spec- und Klassen-Icons (wow.zamimg.com, dieselben wie die Spec-Emojis) für das gezeichnete Setup-Bild; vorhandene bleiben ohne `--force` | `assets/specs/*.jpg` | `data:spec-icons` | nein (dass jedes Icon da ist: `test/utils/image/specIcons.test.js`) |
| `fetch-mob-icons.js` | Portraits und Platzhalter-Icons für die Mobs des Raidplan-Katalogs | `src/web-client/public/mobs/*.png`, `mobIcons.json` | `data:icons` | nein (PNG-Codec: ja) |
| `fetch-tbc-loot.js` | Loot-Tabelle Item → Raid/Boss aus AtlasLootClassic | `tbcRaidLoot.json` (gelesen von `tbcContent.js`) | `data:loot` | nein |
| `fetch-tbc-loot-names.js` | Name, Icon und Qualität jedes Items der Loot-Tabelle (nach `fetch-tbc-loot.js`) | `tbcLootNames.json` | `data:loot` | nein |
| `fetch-wowhead-bis.js` | Heiler-BiS-Listen aus den Wowhead-Guides | `wowhead/bisSets.json` | `bis:refresh` | ja |
| `fetch-wowsimcli.js` | Lädt das `wowsimcli`-Binary für die Loot-Council-Simulation (optional) | `bin/`, danach `WOWSIMCLI_PATH` setzen | `setup:wowsimcli` | Versionsabgleich in `test/utils/wowsims/engine.test.js` |
| `fetch-wowsims-data.js` | Item-DB, BiS-Sets und Rotationen aus WoWSims-TBC | `wowsims/items.json`, `wowsims/bisSets.json`, `wowsims/apls/*.json` | `bis:refresh` | Versionsabgleich in `test/utils/wowsims/engine.test.js` |
| `forever-items/build.js` | Item-Datei des Gear Finders (WoW Forever, Format 3): DB2-Tabellen von wago.tools plus Hotfix-Cache des Clients (nur gelesen), Icons aus der wowdev-Listfile (`[--client <ADB-Ordner>] [--out <datei>] [--build <version>]`); die Datei lädt ein Super-Admin im Web hoch (docs/gear-finder.md) | `data/cache/forever-items/items-forever.json` (git-ignoriert, nie committen), Download-Cache daneben | `forever:items` | ja (`test/scripts/forever-items/`) |
| `forever-models/build.js` | Modell-Sprites für die Raidplan-Bühne (WoW Forever): M2 + Skin + BLP aus dem installierten Client (nur gelesen), eigener Software-Rasterizer, 8 Richtungen, Kamera 35° orthografisch (`--npc <id> \| --display <id> \| --encounter <id> [--out <ordner>] [--height <32-4096 px>]`); Vertrag in docs/raidplan/models.md | `data/cache/forever-models/out/<key>/<0-7>.png` + `meta.json` (git-ignoriert, nie committen; nie direkt in `data/raidplan-models/`), Tabellen-Cache `data/cache/forever-models/` | `forever:models` | ja (`test/scripts/forever-models/`) |
| `forever-models/upload.js` | Lädt Modell-Sets aus `data/cache/forever-models/out/` (einen mit `--key` oder alle) über die Admin-API in eine Instanz, PNGs zuerst, `meta.json` zuletzt (`--url <basis> [--key <key>] [--dir <ordner>] [--cookie <sid-Wert>]`); lokal reicht `DEV_AUTO_LOGIN=1`, sonst das `sid`-Cookie einer Super-Admin-Sitzung (wird nie ausgegeben); docs/raidplan/models.md | `data/raidplan-models/` der Zielinstanz | `forever:models:upload` | ja (`test/scripts/forever-models/upload.test.js`) |
| `forever-raidart/build.js` | Ladebildschirme der Forever-Raids (Barrow, Hyjal, Onyxia) aus dem CASC des installierten Clients (nur gelesen; TACT-Schlüssel aus dem Client), Map-Zuordnung aus wago.tools `Map.csv` (`[--client <WoW-Ordner>] [--product wowf] [--flavor _forever_] [--out <ordner>]`); docs/gear-finder.md „Raid-Ladebildschirme“ | `data/cache/forever-raidart/<instanceId>.jpg` (git-ignoriert, nie committen; max. 1280 px breit, unter 900 KB) | `forever:raidart` | ja (`test/scripts/forever-raidart/`) |
| `get-drive-token.js` | Einmalig: Google-OAuth-Refresh-Token für die Drive-Kopie holen | Token im Terminal, von Hand in `.env` / `.env.dev` eintragen | – | nein |
| `import-raidhelper-history.js` | Migration: Raid-Helper-Anmeldungen als Spec-Historie importieren; wird mit dem Raid-Helper-Ausstieg gelöscht (`docs/raidhelper-retirement.md`) | `data/settings/spec-history.json` | – | ja |
| `move-files.js` | Verschiebt Dateien oder Ordner nach einem Mapping (`<mapping.json> [--mirror-tests] [--dry]`) und schreibt alle Pfade mit: relative Importe, `jest.mock`/`vi.mock`, Markdown-Links, volle Repo-Pfade, eindeutige Pfad-Enden; zum Teilen voller Ordner (Wächter `test/docs/folderSize.test.js`) | verschobene und angepasste Dateien, nichts gestaged | `move` | ja (`test/scripts/moveFiles.test.js`) |
| `register-commands.js` | Slash-Commands bei Discord registrieren (sammelt die `data` der Befehlsmodule über den Loader); `--print-hash` registriert nichts und gibt nur den Hash der Registrierung aus, mit dem `deploy.sh` entscheidet, ob registriert werden muss | Discord-API | `register`, `register:global`, `register:clear`, `register:dev` | ja |
| `render-role-swords.js` | Nahkampf-Icon als gekreuzte Schwerter aus den Rollen-Kacheln | `assets/emojis/eh_r<stil>_swords.png` | – | nein |
| `render-ui-emojis.js` | Die flachen UI-Icons der Event-Nachricht zeichnen (eingecheckt) | `assets/emojis/eh_ui_<name>.png` | `emojis:render` | ja (Icon-Liste, `test/services/discord/appEmojis.test.js`) |
| `seed-loot-raid.js` | Nur Dev: „Kara Loot Test“ – 50 Anmeldungen auf 5 parallele Raids, Vorschlag und gespeicherte Loot-Daten (Softres/BiS/Spec aus den lokalen Spieldaten, kein API-Aufruf) für „Loot verteilen“ (#1037) | Stores unter `data/` der Instanz, `data/settings/setup-loot.json` | – | ja |
| `seed-test-raid.js` | Nur Dev: kompletter Testraid mit 25 Anmeldungen, Setup und Raidplan-Vorlage | Stores unter `data/` der Instanz | `dev:seed` | ja |
| `sync-app-emojis.js` | Fehlende App-Emojis hochladen (macht der Bot beim Start auch) | Discord-API | `emojis:sync` (`-- --dry-run` listet nur) | ja |
| `lib/png.js` | Kleiner PNG-Codec für `fetch-mob-icons.js` | – | – | ja |
| `lib/generatedJson.js` | Schreibt die generierten JSON-Dateien mit lesbarem Diff (kurze Zeilen bleiben einzeilig) | – | – | ja |
| `lib/commandsHash.js` | Deterministischer sha256 über Command-Definitionen und Ziel-Server (für `register-commands.js --print-hash`, docs/deployment.md) | – | – | ja |

## data-sources/

Eingaben der Generatoren, keine Laufzeitdaten: `data-sources/cla/` für `build-cla-data.js`,
`data-sources/rpb/` für `build-rpb-data.js` (CSV-Exporte der CLA-/RPB-Sheets, Herkunft in den READMEs dort),
`data-sources/raidplan/` für `build-raidplan-abilities.js` (recherchierte Boss-Fähigkeiten mit Belegen je Eintrag).
Die Apps-Script-Klone (`data-sources/*/appsscript/`) sind git-ignoriert.
`data-sources/game-data-processed.json` ist der Arbeitsstand der täglichen Claude-Routine: je Hotfix-Quelle das
letzte eingearbeitete Datum (docs/game-data-watch.md, „Claude-Routine“); der Bot liest die Datei nicht.
