# Raid plan: export and import of a section

One boss section of a plan or a template as a JSON file: plan a section locally (or in one plan), load it into
another plan or template and fine-tune it there. A file is a template, never a lineup: players do not travel.
Entry point: [raidplan.md](../raidplan.md).

## Where

- **Plan** (Raidplan tab of a raid): the menu "Mehr" of the section bar has "Abschnitt exportieren" and
  "Abschnitt importieren". Readers of the plan see the menu with the export only.
- **Template editor** (Raidplan-Vorlagen): the same two entries in the "Mehr" menu of the section.
- Texts DE and EN in `i18n/locales/{de,en}/raidBoard.json`, block `transfer`; the client part is
  `components/raidplan/editor/SectionTransfer.tsx` (`useSectionTransfer`).

## File format

```json
{ "format": "eventhelper-raidplan-section", "v": 1, "gameVersion": "tbc", "instanceId": "…", "bossKey": "…",
  "bossName": "…", "exportedAt": "2026-12-16T…", "board": { … },
  "map": null }
```

- `board`: objects, zones, lines, texts, mobs, view settings, the animations (scenes) and the tactic of the
  section — what the save's cleaner keeps.
- `map`: `null` (the standard map of the boss), `{ kind: "embedded", mime, dataUrl }` for an uploaded map of
  its own up to 3 MB (the map store's `LIMITS.mapBytes`, the same limit in both directions), or `{ kind: "reference", source, key }` for a catalog map.
- The file name is `raidplan-<boss>-<date>.json`; the whole file may be 8 MB at most.

## Export

- Sends the **saved** state of the section. With unsaved changes the menu entry says so in its second line.
- **Players are removed:** a role slot keeps its place and loses its player; a hand-placed player token becomes a
  role slot of his role on this boss (the next free number); a token without a role is dropped. `user:`
  references of rows and steps point at the slot the player became, or are dropped. What an animation did with a
  removed object goes with it.
- An own map above 3 MB (`LIMITS.mapBytes`) is left out (the dialog says so); the standard map is never embedded.
- The tactic profile (`profileId`) of the section travels along.

## Import

- The file replaces the open section after a confirmation. It lands in the editor as **one undoable change** and
  is **not saved** — the usual unsaved strip shows it. An embedded map is uploaded right away through the map
  route (not undoable); the confirmation says so.
- The server trusts nothing: JSON, `format` and `v` are checked, the board goes through the save's cleaner with
  no players allowed, the boss reference `b:<key>` follows the target section.
- **Limits first:** every list of the board (objects, rows, steps, animations with their frames, changes and
  loops) is checked against the store's limits before anything else; a file above one is refused as a whole
  (400 `invalid`, "Höchstens N … je Boss."), so a huge file cannot keep the server busy.
- **Tactic profile:** `profileId` is kept when the target knows the profile — a profile of the target's server
  or a shipped one of its game version (`def:<bossKey>`), as a plan save keeps it. Otherwise it is dropped and
  listed (`profile:<id>`). A template keeps no profile (its store drops it), so there it is always listed.
- **Dropped references** are listed once each, the first 50 by name; `droppedMore` counts the rest.
- **Another boss or game version** is allowed, with a warning in the confirmation. **TBC and Forever stay
  apart:** catalog references are checked against the target's version; unknown ones (also those of the other
  version) are dropped and listed by name.
- An embedded map that the map store would refuse (above its 3 MB limit, `LIMITS.mapBytes`) is not taken over:
  warning `map_too_large`, the section keeps its map.
- **The map does not travel with the file (proxy limit):** the reverse proxy on prod answers every body above
  1 MB with a 413 before the bot sees it (docs/deployment.md), and a map as base64 is a third bigger than the
  picture — a file with a map of 800 KB already failed. The client (`splitEmbeddedMap`) therefore sends the
  file with `map: null`, checks the map itself the way the server would (data URL of PNG / JPEG / WebP, at most
  3 MB, else `map_invalid` / `map_too_large`) and after the confirmation uploads it through the map route,
  which shrinks it under 900 KB (`prepareMapFile`). A file without an embedded map is sent as it is. The server
  still checks an embedded map when one is sent (e.g. by `curl`).
- **Rows still show players after an import into a raid:** a row with a class list and a count ("Jäger ×2"
  for Misdirection) is filled from the raid's setup when the plan is shown (`expandClassRefs`, #525), even with
  `assignees: []` in the file. That is the normal automatic assignment of a raid, not left-over state; the file
  itself carries no players.
- The import toast ("… importiert. Prüfen und speichern.") replaces the one of an earlier import and closes when
  the import is undone.

## Rights and routes

| Route | Right |
|---|---|
| `GET /api/raidplan/section/export?event=<id>&boss=<key>` | raidplan read (or the orga of the raid) |
| `GET /api/raidplan/templates/section/export?id=<tpl>&boss=<key>[&guildId=]` | raidplan read, the library's server |
| `POST /api/raidplan/section/import?event=<id>&boss=<key>` | raidplan write on the plan (or the orga), CSRF, not archived |
| `POST /api/raidplan/templates/section/import?id=<tpl>&boss=<key>&libraryGuildId=` | raidplan write, CSRF |

The import body is the file itself, read raw up to 8 MB (413 `too_large` above). The answer is
`{ board, warnings, droppedRefs, droppedMore, map, source }` or 400 `invalid`.

## Code and tests

- `src/services/raidplan/raidplanSectionExport.js` (`buildExport`, `readImport`, `LIMITS`), pure apart from the
  catalog lookups; `test/services/raidplan/raidplanSectionExport.test.js`.
- `src/web/apiRoutes/raidplan/raidplanSection.js`; route tests over the real router in
  `test/web/apiRoutes/raidplan/raidplanSection.test.js`.
- Client: `SectionTransfer.tsx` with `__tests__/SectionTransfer.test.tsx`; `RaidplanTab.post.test.tsx` covers the
  menu for readers and writers. The template editor has no entry test of its own.
