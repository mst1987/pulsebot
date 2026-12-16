# Raid plan: the oblique view (#1188, stage 1)

The board can be shown from above (as before) or **oblique**: the floor is tilted back by 55°, zones, lines and
marks lie flat on it, and figures stand up from their floor point like billboards. It is one fixed view — no
rotating, no free camera. The base formation of a section is the board; every tactic step can carry a scene that
plays on it. The design follows variant A of the "Bühne" canvas.

## Projection

All maths lives in `src/web-client/src/lib/raidplan/board/stage3d.ts` (Vitest: `__tests__/stage3d.test.ts`).

- **Tilt:** `TILT_DEG = 55`, `TILT_C = cos 55° ≈ 0.574`. The canvas (`.rp-canvas`, reference width `REF_W = 700`)
  is scaled `scale(s, s * c)`: the floor keeps its width and is squashed in depth.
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
- **Oblique sizes (proposal):** `tiltSizeFactor` shrinks player discs to `TILT_DISC = 0.66` of their top-view size
  and enlarges boss/add figures by `TILT_FIGURE = 1.16`; flat things keep their size. Names are measured on the
  unscaled size, so they stay legible.
- **Contrast of sprites:** a model sprite gets a thin dark contour (`--rp-sprite-edge`) and a dark ground shadow
  (`--rp-sprite-shadow`), so small adds (treants) stand out from a green floor; no coloured glow.
- **Focus ring:** the animation's focus ring (animation.md, "Focus") lies flat on the floor (only the zoom is undone,
  not the tilt), just under the standing figures.
- **Boss name plate:** in the oblique view the name of a boss/add sits as `.rp-figname` above the figure, outside
  `.rp-stack` on its own layer — players never cover it.
- **Few names:** oblique, player names only show on hover, for the selected token, for "me" in the read view and
  for highlighted tokens (`is-fewnames`). The view option "Alle Namen zeigen" (`ViewPrefs.tiltNames`, default off)
  shows them all again; "Namen anzeigen" off hides every name as before.
- **Clicks through a model:** a sprite's box is mostly see-through. In the editor a press on `.rp-sprite` looks
  under the pointer (`objectThroughFigure` over `document.elementsFromPoint`); if a slot, token, mark, icon, auto
  mob or text lies below, the press is sent to it again as a fresh `pointerdown`, so its own handler selects,
  focuses and grabs it (Shift/Ctrl multi-select works behind a boss). Zones and lines never take the press, and
  of two overlapping models the front one keeps it.

Models come from `GET /api/raidplan/models` through `useRaidplanModels` (fetched once, cached); a failed fetch is
tried again every 30 seconds while a board is shown (`RETRY_MS`), the board draws discs meanwhile.

## Views and switch

`TiltSwitch` ("Oben | Schräg") is a two-button group with tooltips; `useTilt(key, fallback)` keeps the choice in
`localStorage`:

| Where | Default | Key |
|---|---|---|
| Editor (map and "Animation") | top | `eh-rp-tilt-editor` |
| Read view `/p/<token>` | oblique | `eh-rp-tilt-read` |

The editor starts in the top view because placing is exacter there; everything (dragging, sizes, facing, the
animation view with ways and loops) also works oblique. The template thumbnails stay top view.

## Read view

On `/p/<token>` the board shows the base formation oblique, the steps stay on the right. The play button of a
step (`ReadSteps`) plays its scene; 1.5 seconds after the end (`BACK_TO_BASE_MS`) the board returns to the base
formation. A scene picked in the player bar or opened with "Animation" stays open.

**Narrow stage (phone):** the oblique picture is very flat, on a phone it would take a thin band of the stage with
discs of about 8 px. When the fitted picture is lower than 45 % of the stage (`tiltFrame`, `TILT_FILL_MIN`), the
board frame takes the whole stage (`PlanBoard` prop `frameAspect`) and the view knows the picture's height share
`ky` (`useBoardView({ ky })`; `clampView`, `centerOn`, `centerOf`, `visibleRect` and the mini map take it): the picture
can never be pushed out of its band, and zoomed far enough it fills the frame. The section then opens zoomed so the
picture is 70 % of the stage high (`fillZoom(ky, TILT_FILL)`, at most 400 %), centred on the saved view's centre, else
on the boss of the tank rows, else the middle; a saved view with more zoom keeps its zoom. Pan, zoom and "Einpassen"
work as usual; a resize only re-clamps the view. Top view and editor are unchanged. The thresholds are proposals.

## Unsaved strip

"Ungespeicherte Änderungen" used to be a row above the map and pushed the map down by about 44 px — in the middle
of a drag. It is now an overlay hanging under the sticky toolbar over the map's top right edge
(`.rp-unsaved` in `tactic.css`); the map never moves.

## Tests

- Vitest: `lib/raidplan/board/__tests__/stage3d.test.ts` (projection and inverse, depth order, direction choice,
  figure choice, aspect).
- Jest conventions: `test/web-client/conventions/raidplan/` (namespace `rp-`/`is-`, the frame aspect).
