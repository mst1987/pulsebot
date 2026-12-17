# Raid plan: the oblique view (#1188, stage 1)

The board can be shown from above (as before) or **oblique**: the floor is tilted back by 45°, zones, lines and
marks lie flat on it, and figures stand up from their floor point like billboards. It is one fixed view — no
rotating, no free camera. The base formation of a section is the board; every tactic step can carry a scene that
plays on it. The design follows variant A of the "Bühne" canvas.

## Projection

All maths lives in `src/web-client/src/lib/raidplan/board/stage3d.ts` (Vitest: `__tests__/stage3d.test.ts`).

- **Tilt:** `TILT_DEG = 45`, `TILT_C = cos 45° ≈ 0.707`. The canvas (`.rp-canvas`, reference width `REF_W = 700`)
  is scaled `scale(s, s * c)`: the floor keeps its width and is squashed in depth. Until 17.12.2026 it was 55°
  (0.574): the map kept only 57 % of its height and read as a thin strip. Everything else (CSS via `--rp-tiltc` /
  `--rp-tk`, clicks, grips) follows `TILT_C`, so the angle is this one constant. The model sprites stay rendered
  from 35° (`scripts/forever-models/raster.js` `ELEVATION`), seen a little flatter than the floor; to match
  exactly, set `ELEVATION = 90 - TILT_DEG`, render again and upload.
- **Headroom:** `HEADROOM = 0` — the frame is exactly the squashed floor (`tiltAspect(ar) = ar / c`), so there is
  no dead strip above the far edge; a figure there may reach over the frame's top edge. The maths stays generic in
  the headroom. So that this overhang stays visible, the unzoomed tilted board clips only its sides and bottom
  (`.rp-board.is-tilt:not(.is-zoomed)`: `overflow: visible` + `clip-path: inset(-50% 0 0 0)`); a sprite figure renders
  no portrait `<img>` underneath (mobs without a portrait file would 404).
- **Forward and back:** `projectFloor` maps a floor point to the screen, `unprojectFloor` back. Every input (drag,
  click, rubber band, rotation handle) goes through `toBoardPoint`, which reads the canvas' bounding rect — so
  the same code path serves both views. `floorDelta` stretches a screen `dy` by `1 / c` for rotations.
- **Standing things:** a standing child is counter-scaled with `scale: 1 var(--rp-tk)` (`--rp-tk = 1 / c`), so
  discs, sprites, names, path points and selection labels are upright and not squashed.

## Depth

A figure further back never draws over a front one: `standZ(y, layerZ)` sorts by the floor `y` first and by the
layer order ("Ebenen") only within the same depth row (`20000 + round(y * 399) * 200 + min(199, layerZ / 8)`, at
most `99999`). Flat things (zones, lines, marks) keep their layer order below every figure. A dragged figure
(`100005`), the highlighted one (`100006`) and the overlays (path points, selection label, effects, `100007`)
lie on top.

## Figures

`figureOf` decides per icon:

- **Players** (class/spec icons) are discs lifted by half their size over a floor shadow, with a stick to the
  floor point. Raid plan role = spec, no fallback.
- **Bosses and adds** show the **model sprite** when one exists for their key (`boss-<encounterId>`,
  `mob-<npcId>`, see [models.md](models.md)); the picture of the view direction `spriteDir(facing)` is drawn with
  its foot on the floor point. Without a model they show their portrait on a stand.
- **Size of a sprite (proposal):** the icon size counts as 2 yards; `modelPxPerYard` estimates the pixels per yard
  from the sprite frame and the model height, so a boss towers over a player disc.
- **Damped height (proposal):** `shownHeight(realYd, boss)` draws a model true to scale up to `FIGURE_TRUE_YD = 4`
  yards and above it approaches `FIGURE_MAX_YD = 8` softly (`4 + 4 · (1 − e^(−(h − 4) / 6))`); a boss is lifted by
  `FIGURE_BOSS = 1.15` first. A taller model always stays taller, but a 72 yd titan no longer covers the map. Examples:
  Bandalar 3.9 → 4.3, treant 3.3 → 3.3, Arrax 12.2 → 7.3, Gloomlurker 18 → 7.8, Nythus 71.6 → 8.
- **Oblique sizes (proposal):** `tiltSizeFactor` shrinks player discs to `TILT_DISC = 0.66` of their top-view size
  and enlarges boss/add figures by `TILT_FIGURE = 1.16`; flat things keep their size. Names are measured on the
  unscaled size, so they stay legible.
- **Contrast of sprites:** a model sprite gets a thin dark contour (`--rp-sprite-edge`) and a dark ground shadow
  (`--rp-sprite-shadow`), so small adds (treants) stand out from a green floor; no coloured glow.
- **Selected and picked sprites look alike:** the map's selection and the animation editor's pick (`.rp-lit`) both
  give the sprite a thin accent contour; no ring round its invisible icon box, and oblique a picked object keeps its
  depth (`--rp-zi`) instead of jumping over the frame. The editor's label over the picked actors
  (`.rp-anim-sellabel`) keeps its screen size at any zoom (`1 / --rp-k`, oblique also the squeeze).
- **Area labels keep their screen size:** the upright label of an area (`.rp-zoneplate`, e.g. "Frostfalle") undoes
  the zoom like the grips, so a high zoom no longer blows it up; its width cap is the area's width on screen, at
  least 60px. Names of figures and free texts still scale with the map (their size is the plan's).
- **Size of a boss/add:** the size grip, the inspector's percent and the context menu's steps work oblique too
  (`setObjectSize` for icons and the tank rows' mobs, saved as `size` / `autoStyle.size`); oblique the size scales
  the sprite times the damped height, from above the portrait. An object hidden on the base board (a treant that
  only appears in an animation) is not on the map; it is sized in the animation (`scale`) or shown first.
- **Focus ring:** the animation's focus ring (animation.md, "Focus") lies flat on the floor (only the zoom is undone,
  not the tilt), just under the standing figures.
- **Boss name plate:** in the oblique view the name of a boss/add sits as `.rp-figname` above the figure, outside
  `.rp-stack` on its own layer — players never cover it.
- **Name rule (top and oblique view alike, user wish):** a player name shows only for the own player ("ich"), for
  the players linked to the focused task (`linkedUsers`), on hover, for a single selected token and for the
  animation's focus (`is-fewnames`). A multi-selection shows names only on hover. The view option "Alle Namen zeigen"
  (`ViewPrefs.tiltNames`, default off) shows them all again, in the editor and the read view alike; "Namen anzeigen"
  off hides every name as before.
- **Names make way (both views):** `placeLabels` (`lib/raidplan/board/nameLabels.ts`) starts every plate above its
  disc and else tries below, right and left; it takes the first side that hits neither a boss/add figure, another
  figure, a zone plate, a group badge (`badgeRect`, the raider's own included) nor an earlier name. With no free
  side the name shows only on hover. Order: own player, single selection, focus, linked by a task, the rest. Hover
  is pure CSS and not part of the placement, so a hovered name may briefly lie over a boss. In the editor the
  corner grips of a multi-selection are obstacles too.
- **Name layer:** a placed name is not part of its disc but its own element (`.rp-rplate`, `data-plate`) at the
  end of `.rp-stack` with z-index 100004 — above every disc (the own one 100003), below only a dragged (100005) or
  hovered (100006) disc and the controls outside the stack. In a dense pack no disc covers a name. A hover-only
  name stays inside its disc.
- **Upright labels:** zone names ("Frostfalle") stand upright as `.rp-zoneplate` at the zone's corner, above the
  figures; "n ausgewählt" stands upright under the selection box.
- **Clicks through a model:** a sprite's box is mostly see-through. In the editor a press on `.rp-sprite` looks
  under the pointer (`objectThroughFigure` over `document.elementsFromPoint`); if a slot, token, mark, icon, auto
  mob or text lies below, the press is sent to it again as a fresh `pointerdown`, so its own handler selects,
  focuses and grabs it (Shift/Ctrl multi-select works behind a boss). Zones and lines never take the press, and
  of two overlapping models the front one keeps it.

Models come from `GET /api/raidplan/models` through `useRaidplanModels` (fetched once, cached); a failed fetch is
tried again every 30 seconds while a board is shown (`RETRY_MS`), the board draws discs meanwhile. The board loads
them in the top view too: the portraits below use the sprites as a fallback.

## Portraits and the palette

`FigurePortrait` draws a boss or mob key (`boss:<id>`, `mob:<npc>`) wherever no sprite stands: in the palette and in
the top view. `portraitSources` lists, in order, the portrait file (`/bosses/<id>.jpg`, `/mobs/<npc>.png`) and the
crop of the model's front sprite (`/rp-model/<key>/0.png`, class `rp-portrait-crop`, `object-position: 50% 18%` —
proposal); each picture that fails hands over to the next, then the caller's fallback (spell icon or the enemy
symbol). Most Forever mobs have no portrait file, so the crop is their usual picture.

**Palette "Encounter":** this boss, then the mobs of the section (`sectionMobs`: the catalog's adds of this boss, on a
trash section the instance's trash, the mobs added by hand), then enemy and boss position. The other bosses of the
plan fold away below in a `<details>` ("2 andere Bosse", closed). A mob inserts the same object as the crosshair of
`MobsBar` (`mobInsertSpec`): `mob:<npc>` when the catalog mob has an NPC id (`npc`) **and** a model exists, else its
spell icon as before — so it stands as its model sprite in the oblique view. The catalog field `npc` is set in
`raidplanCatalogDefaults.js` for the Forever mobs; an admin override keeps it (the admin form does not edit it).

**Abilities:** the palette's subgroups "Fähigkeiten" and "Werkzeuge" and the areas they make (docs/raidplan/abilities.md) lie flat
on the floor like every zone; a cone's wedge tilts with it. The yard badge of a selected area (`.rp-zone-yd`) keeps its
screen size and stands upright like `.rp-zoneplate` (`--rp-tk`).

## Views and switch

`TiltSwitch` ("Oben | Schräg") is a two-button group with tooltips; `useTilt(key, fallback)` keeps the choice in
`localStorage`:

| Where | Default | Key |
|---|---|---|
| Editor (map and "Animation") | oblique | `eh-rp-tilt-editor` |
| Read view `/p/<token>` | oblique | `eh-rp-tilt-read` |

Both start oblique, boards without a map too; an own choice is kept, and it is stored only on a real switch.
Everything (dragging, sizes, facing, the animation view with ways and loops) works in both views. The template
thumbnails stay top view.

**WYSIWYG:** the editor and the read view draw the same board the same way. Before, the read view multiplied a size
cap (`tiltCap`, 1240 px) into the object scale whenever the picture was cut, so on frames wider than 1240 px discs
and models shrank against the floor (measured at 2000 px: disc .0157 instead of .0214 of the board width, sprite
.0658 instead of .0927), and the fill zoom of narrow stages existed only in the read view. Now the oblique board is
at most `TILT_MAX_W = 1600` px wide in both (`boardMaxW`), the picture stops growing instead of the objects
shrinking, and the fill zoom applies in the editor, the animation editor and the read view alike. A saved view
remembers its centre together with `ky`.

## Read view

On `/p/<token>` the board shows the base formation oblique, the steps stay on the right. The play button of a
step (`ReadSteps`) plays its scene; 1.5 seconds after the end (`BACK_TO_BASE_MS`) the board returns to the base
formation. A scene picked in the player bar or opened with "Animation" stays open.

**Beat caption:** a section with animations shows the beat caption ("Takt 2 von 4" and its text) and the
"Animation" button over the stage's top. Their row (`captionRow`, `CAPTION_H`) is kept free: `tiltLayout` adds the
room for the figures on the back edge (`TILT_TOP_SHARE`) below it, and a filled stage (`is-capped`) starts its frame
under it. The picture is a little smaller for that; sections without animations keep the whole stage.

**Narrow stage (phone):** the oblique picture is very flat, on a phone it would take a thin band of the stage with
discs of about 8 px. When the fitted picture is lower than 45 % of the stage (`tiltFrame`, `TILT_FILL_MIN`), the
board frame takes the whole stage (`PlanBoard` prop `frameAspect`) and the view knows the picture's height share
`ky` (`useBoardView({ ky })`; `clampView`, `centerOn`, `centerOf`, `visibleRect` and the mini map take it): the picture
can never be pushed out of its band, and zoomed far enough it fills the frame. The section then opens zoomed so the
picture is 2.5 times the frame's width wide (`fillZoom(TILT_FILL)`, at most 400 %; from the width alone, so the editor with
its splitter height and the read view start alike on the same phone), centred on the saved view's centre, else
on the boss of the tank rows, else the middle; a saved view with more zoom keeps its zoom. Pan, zoom and "Einpassen"
work as usual; a resize only re-clamps the view. The editor and the animation editor do the same (WYSIWYG above); the
top view is unchanged. The thresholds are proposals.

## Unsaved strip

"Ungespeicherte Änderungen" used to be a row above the map and pushed the map down by about 44 px — in the middle
of a drag. It is now an overlay hanging under the sticky toolbar over the map's top right edge
(`.rp-unsaved` in `tactic.css`); the map never moves.

## Tests

- Vitest: `lib/raidplan/board/__tests__/stage3d.test.ts` (projection and inverse, depth order, direction choice,
  figure choice, aspect, damped height, portrait sources); `nameLabels` tests; `FigurePortrait.test.tsx`,
  `editor/__tests__/Palette.test.tsx` (encounter order, other bosses, inserted object).
- Jest conventions: `test/web-client/conventions/raidplan/` (namespace `rp-`/`is-`, the frame aspect).
