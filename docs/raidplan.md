# Raidplan

Endnutzer-Sicht: siehe [guide-web-admin.md#raidplan](guide-web-admin.md#raidplan).

The raid plan of an event — an own one, or a Raid-Helper event whose plan the orga switched on (see
"Raid-Helper-Events"): **one plan per event, one board per boss** — the room map as the background, player
tokens placed freely on it, target rows with the players assigned to them, and a note. It sits next to the
Google raidsheet (`fillSetup`, `eventSheetStore`), which stays unchanged and independent. The design canvas it
follows is the "Raidplan" artifact (Boards, Editor, Sheet view).

The details are split by topic; code comments that cite `docs/raidplan.md, "<section>"` find the section in
the table below.

| File | What it covers | Sections |
|---|---|---|
| [raidplan/model.md](raidplan/model.md) | where the code lives, the stored plan, the Besetzung, the assignments, the Standard of an event, permissions, Raid-Helper events, the test raid and the tests | Where it lives; Data model; The Besetzung and the raid type; Assignments ("Einteilungen"); The Standard of an event (#524); Permissions; Test raid (dev); Tests; Raid-Helper-Events (feature/raidplan-12) |
| [raidplan/catalog.md](raidplan/catalog.md) | the mob and spell catalog, raid plan templates, tactic profiles and the tactic steps of a section | Catalog: mobs and spells; Raid plan templates; Tactic profiles; Bibliothek je Server (#945); Tactic ("Taktik", feature/raidplan-8) |
| [raidplan/editor.md](raidplan/editor.md) | the board editor: layout, pickers, rows and references, multi-selection and the rounds of editor work | Layout, flyout pickers, cards, chips (Sept 2026); Editor; Round 3 (Sept 2026): modal pickers, layout v2, multi-select, Standard, classes, roster dialog; Round 4 (Sept 2026): reference space, classes, groups, zoom, views; Count and round robin of class references (feature/raidplan-6b); Round 7 (feature/raidplan-7): the row dialog "Variante B" and the row container; Follow-up (feature/raidplan-2); Follow-up 4; Follow-up 5; Follow-up 6; Unsaved changes stand out (plan and template editor); Round 13 (feature/raidplan-13): one mob of several, the zoom as in the sheet, options of a multi-selection |
| [raidplan/board.md](raidplan/board.md) | room maps, map upload, auto placement, facing arrows, role groups, names on the map and the section bar | Room maps; Map upload size (proxy limit); Map on / off per section and "Allgemein" first; Auto placement from the tank rows (feature/raidplan-9); Auto tokens of every task row (#498); Facing arrow per icon and role group placeholders (feature/raidplan-10); Round 11 (feature/raidplan-11): width, role groups for "Meine Aufgaben", a turned role group; Names on the map (feature/raidplan-14); Role groups: turned, names inside, symbol size, label outside (feature/raidplan-16); Role group areas: calm or arc (#559, section 2); Section bar and boss icons (feature/raidplan-16, part 3); Layer order ("Ebenen") across all kinds |
| [raidplan/sharing.md](raidplan/sharing.md) | the read view of the assignments and the public read view `/p/<token>` | The read view of the assignments; Read view (`/p/<token>`); The plan follows the raid (#534); Live updates and the section in the address (#555); "All assignments" never cuts a name (feature/raidplan-16, part 2) |
| [raidplan/models.md](raidplan/models.md) | model sprites for the 3D stage (#1188, stage 2): boss and add models from the WoW Forever client, the render script, camera and foot point contract, store, upload and public delivery | Keys; Camera and foot point; The script; Store and routes; Bandalar and the treant; Tests |
| [raidplan/abilities.md](raidplan/abilities.md) | boss abilities and tools (Frost Trap) on the board in their true size in yards: data and generator, scale, palette and insert, sizing with the yard badge and the inspector, server cleaning, scenes | Data; Scale; Palette and insert; Sizing; Server; Scenes; Tests |
| [raidplan/stage3d.md](raidplan/stage3d.md) | the oblique view of the board (#1188, stage 1): projection and inverse, depth order, figures and sprites, the switch top/oblique, the read view with scenes per step, the unsaved strip | Projection; Depth; Figures; Views and switch; Read view; Unsaved strip; Tests |
| [raidplan/export.md](raidplan/export.md) | one section as a JSON file: export without players, import with checks and warnings, map embed, rights and routes | Where; File format; Export; Import; Rights and routes; Code and tests |
| [raidplan/animation.md](raidplan/animation.md) | animations of a section: scenes of frames on a timeline model, playing (`boardAt`), the player in the sheet and at tactic steps, the editor's view "Animation" with ways and loops, the dev demo (epic #709) | Decisions; Data model; Playing; In the sheet; In the editor; Dev demo; Tests |
