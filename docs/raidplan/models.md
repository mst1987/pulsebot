# Raid plan: model sprites (#1188, stage 2)

The coming 3D stage of the raid plan shows bosses and adds as figures. They are not real-time 3D models but
pre-rendered sprites: the camera of the stage is fixed, so every creature needs one picture per view direction.
The pictures come from the models of the installed WoW Forever client, rendered offline by a script without a
runtime dependency, and reach the server through an upload by a Super-Admin. **Blizzard's files and the sprites
made from them never go into the repo** — they live under `data/` (git-ignored).

## Keys

One sprite set per key:

| Key | For | Example |
|---|---|---|
| `boss-<encounterId>` | the boss of a board; the encounter id is the Warcraft Logs encounter of the board | `boss-3337` (Bandalar) |
| `mob-<npcId>` | a catalog mob or an add; the NPC id is the one the catalog names in its comments (`raidplanCatalogDefaults.js`) | `mob-249823` (treant) |
| `display-<id>` | a bare CreatureDisplayInfo id, for trying a model out | `display-150` |

Ids are positive integers of up to nine digits (`/^(?:boss|mob|display)-[1-9]\d{0,8}$/`).

## Camera and foot point

- **Projection:** orthographic, the camera 35° above the horizontal, looking north.
- **Directions:** 8, file `<dir>.png`. `0` = the figure faces the viewer (south); every further direction turns it
  45° clockwise seen from above: `1` south-west, `2` west (faces screen left), `3` north-west, `4` back to the
  viewer, `5` north-east, `6` east (faces screen right), `7` south-east. For a facing angle `a` in degrees
  (0 = south, clockwise), `dir = round(a / 45) mod 8`.
- **Frame:** all 8 pictures of a key share one frame: `size.height` = 256 px including 2 px padding, `size.width`
  even and just wide enough for the widest direction. RGBA, transparent background, 2× supersampled.
- **Foot point:** the model origin (between the feet, on the ground) lies at `foot.x`, `foot.y` in pixels from
  the top left corner. `foot.x` is always `size.width / 2`. **`foot.y` is not the bottom edge:** at 35° the part
  of the ground footprint in front of the origin projects below it, so the stage anchors a sprite at `foot`, not
  at its bottom centre (Bandalar: 224×256, foot 112 / 217.1; treant: 204×256, foot 102 / 195.6).
- **Floating and hanging models:** the frame always contains the origin. A model drawn wholly above its origin (a
  wisp) gets empty space down to the foot point, one wholly below it empty space up to it, so `foot` never lies
  outside the picture.
- **Size:** `height` in yards (model units × display scale × model scale) and `pxPerYard` let the stage scale
  sprites against each other and against the room map.

`meta.json` carries all of it, plus where the sprite comes from: `key, name, npc, encounter, display,
displaySource, standIn, model { id, fdid }, textures, skippedBatches, pose, scale, height, dirs, elevation, projection,
size { width, height }, foot { x, y }, pxPerYard, build`.

## The script

`npm run forever:models -- (--encounter <id> | --npc <id> | --display <id>) [--display <id>] [--out <folder>]
[--client <WoW folder>] [--product wowf] [--flavor _forever_] [--build <version>] [--height 256] [--pose ready|stand|bind]`
(`scripts/forever-models/build.js`). Output: `<out>/<key>/0.png … 7.png` and `meta.json`, by default under
`data/cache/forever-models/out/`. The script never writes into the live folder `data/raidplan-models/`; sets get
there only through the upload (below). `--height` takes 32–4096 px. Before writing, the script checks `meta.json`
with the store's `parseMeta` and stops with the values if the server would refuse it — nothing is written then.

The chain: encounter → NPC (`scripts/forever-models/creatures.js`) → display id (from `creatures.js` or
`--display`) → wago.tools `CreatureDisplayInfo.csv` (ModelID, scale, skin textures) → `CreatureModelData.csv`
(M2 FileDataID, ModelScale) → `.m2` + `.skin` + BLP textures from the client's CASC (only read, the client may
run) → software rasterizer (`raster.js`). The CSVs are cached in `data/cache/forever-models/`.

- `m2.js` reads vertices, textures, materials and texture combos of the `.m2` (chunked `MD21` or bare `MD20`) and
  triangles, submeshes and batches of the `.skin`. Of every geoset group only its lowest variant is drawn. A
  `.skin` that names a vertex the `.m2` does not have, a submesh beyond the index list (the start index carries a
  `level` × 65536 above 16 bits) or a batch with an unknown submesh stops the script with a message.
- Texture types 11–13 take their file from the display's `TextureVariationFileDataID_0..2`.
- Materials with blend mode above 2 (additive glows, modulated shadows) are left out (`skippedBatches`); alpha
  key and alpha blend are drawn with an alpha test at 0.5.
- The NPC → display link is server data. The client knows it only for NPCs it has met (`creaturecache.wdb`), so
  a display nobody could prove stays `null` in `creatures.js` and the script asks for `--display`. A display given
  next to `--npc`/`--encounter` keeps the key and sets `standIn: true`.

## Stand pose

The vertices of an `.m2` are stored in the bind pose: T-pose bodies, wings spread, some creatures lying flat. Before
rendering, `build.js` (`--pose stand`; the default `ready` takes the combat stance first, see "Worn items and combat
pose") puts the skeleton into the first frame of the stand animation and skins the vertices (`pose.js`). This is the first step towards animations (#1191): the same bone chain, evaluated
at later timestamps, moves the model.

- **Sequence:** `AnimationData` id 0 ("Stand") with the lowest variant; without it the first of ReadyUnarmed,
  Ready1H, Ready2H, Ready2HL (25–28, `STAND_FALLBACK`). Walk, death or spell cycles are never used.
- **Keyframes:** a sequence with flag `0x20` keeps them in the `.m2` (all 44 sets so far, also the HD night elf
  body 921844). Otherwise they sit in an external `.anim` (`AFID` chunk: id, variant, FileDataID; Legion+ files
  wrap them in an `AFM2` chunk) at the same offsets. Global loops always come from the `.m2`.
- **Bones:** `parent × T(pivot) × T(translation) × R(rotation) × S(scale) × T(−pivot)`, parents first. Rotations
  are packed quaternions (int16, `v < 0 ? v + 32768 : v − 32767`, ÷ 32767). A track without keyframes for the
  sequence keeps the bind value.
- **Skinning:** up to four bones per vertex, weights in 1/255; positions and normals are blended, normals
  renormalised. A vertex without any weight stays in the bind pose.
- **Bind pose stays** (logged, `meta.pose: "bind"`) when the model has no stand sequence, its skeleton sits in a
  `.skel` file (`SKID`, not read yet), the `.anim` is missing, or the M2 is listed in `BIND_POSE_MODELS`.
- **Rule `BIND_POSE_MODELS`:** a model is only posed when the before/after contact sheet shows it at least as good
  as in the bind pose; a model that gets worse is listed there with its reason. Empty since 2026-12-17: the only
  entry so far, M2 586057 (Old Gloomlurker, Foglurker, Mist-Forgotten Horror), poses cleanly since the animated
  transparency is evaluated (next point).
- **Animated transparency:** the client fades parts of a model in and out per animation. A skin batch points at an
  `M2Color` (alpha track, header field at 72, 40 bytes each) and through the texture weight lookup (144) at an
  `M2TextureWeight` (88, 20 bytes); their product at the first frame of the pose sequence is the batch's alpha
  (`pose.batchAlpha`, a track without keyframes counts as 1). Batches at alpha 0 are not drawn
  (`pose.hiddenBatches`, log `Pose: n von m Teilen sind in dieser Animation unsichtbar`). The bind pose has no
  sequence and draws everything. Example: the Gloomlurker M2 keeps loose seaweed in 4 of its 8 batches, which lie
  on the ground in "Stand" and sit at alpha 0 there.
- `meta.pose` names the result: `"bind"`, `"stand <id>.<variant>"` or `"ready <id>.<variant>"`.

## Upload to an instance

**In the web (the way to prod):** Systemstatus → Uploads → "Modell-Figuren" (full admins only, the System page). The
button "Ordner hochladen" picks a folder — the script's output folder with many `<key>/` folders, or one of them.
The browser checks every folder like the script (`lib/system/modelUpload.ts`, a port of `parseMeta` and the size
limits) and sends per folder the PNGs `0..dirs-1` first and `meta.json` last through the upload route below, with
the session of the signed-in admin — no cookie leaves the browser. Unlike the script, a broken folder is
skipped and listed while the others still go up; a folder stops at its first refused file. The table lists the
models with the first picture, the height in yards and the number of directions (sortable), each with a delete
button behind a confirmation. Code: `pages/system/RaidplanModelsSection.tsx` (lazy), `api/system/raidplanModels.ts`;
after an upload or delete the shared model list of the stage is reset (`raidplanModelsCache.ts`).

**By script:** `npm run forever:models:upload -- --url <base> [--key <key>] [--dir <folder>] [--cookie <sid value>]`
(`scripts/forever-models/upload.js`). It takes one set (`--key boss-3337`) or every model folder under `--dir`
(default `data/cache/forever-models/out/`), checks all of them first (all PNGs `0..dirs-1` there, sizes, `meta.json`
by `parseMeta`) and sends nothing if one is broken. Per set the PNGs go first and `meta.json` last, so the list
names a set only once it is complete.

- **Local dev instance:** start it with `DEV_AUTO_LOGIN=1` (docs/worktrees.md), then
  `npm run forever:models:upload -- --url http://localhost:3010`. The script reads the dev session and its CSRF
  token from `GET /api/session`; no cookie is needed.
- **Any other instance (prod):** sign in as a Super-Admin in the browser, copy the value of the `sid` cookie
  (developer tools → Application → Cookies) and pass it as `--cookie <value>` (`sid=<value>` works too). The
  script sends it only to `--url` and never prints or stores it. Never commit it, never paste it into an issue or
  a chat; sign out afterwards if it went anywhere else.
- The account must be a full admin (`user.isAdmin`), else the script stops before the first upload. Server errors
  come back as `<key>/<file>: <status> <code>: <message>`.

## Store and routes

- **Store** `src/stores/raidplan/raidplanModelStore.js`, folder `data/raidplan-models/` (docs/data-storage.md).
  PNGs up to 512 KB (checked by signature), `meta.json` up to 16 KB and checked (height 0.01–500 yd, dirs 1–8,
  size 1–4096 px, foot inside the frame). Writes through a temp file; `v` of a key is the newest mtime and always
  grows. A PNG upload keeps the stored meta.
- **List (public):** `GET /api/raidplan/models` → `{ models: { [key]: { v, height, dirs, size, foot } } }`. Only
  keys with a valid `meta.json` are listed.
- **Pictures (public):** `GET /rp-model/<key>/<dir>.png?v=<v>`, `image/png`, cached a week; `v` busts the cache
  after a new upload. A missing picture answers 404; a path of another shape falls through to the SPA, like
  `/rp-map/`.
- **Upload (Super-Admins):** `POST /api/raidplan/models/upload?key=<key>&file=<0-7.png|meta.json>`, the raw file
  as body, with CSRF. 400 for an invalid key, file name or content, 413 above the size limit.
- **Delete (Super-Admins):** `POST /api/raidplan/models/delete` with `{ key }` → `{ ok, removed }`.
- Upload and delete sit on paths of their own: `auth: "none"` opens a path for every method (`apiAccess.js`), so
  an admin POST must never share the path of the public list.
- **Mapping:** a boss board uses `boss-<encounterId>`, a catalog mob `mob-<npcId>`. The catalog keeps NPC ids
  only in comments so far; the stage needs them as data before it can look up mobs.

## Encounter creatures of WoW Forever

`creatures.js` lists the bosses and adds of the three Forever raids (Onyxia, Hyjal Summit, Barrow Deeps) as of
2026-12-16: 21 encounters and 48 NPCs.

- **Displays:** they come from the model viewer of Wowhead's `forever-ptr` NPC pages (`/forever/` answers 403).
  That is the only source for displays: the client caches do not hold the raid NPCs, and foreverdb has no NPC
  data.
- **`checked: true`:** NPC id and name agree with a second source (guide, `SpellEffect` summon or the zone
  list). Examples:
  - Bandalar 249790 → display 136071;
  - the treant of "Force of Nature" 249823 (`SpellEffect` of spell 1250350) → display 136080.
- **Left out:** Raging Rumbler (267629, display 171), Ravus (259905, 105317) and Darlissa (259906, 2834). Their
  displays look like placeholders.
- **Without a display:** Umbrinoth, the totems of Elder Tangleclaw, the ice elementals of Chillhowl and the
  Time-Lost Battalion soldiers.
- **Primary model:** an encounter with several bosses shows one of them under `boss-<encounter>`, the others as
  `mob-<npc>`:

  | Encounter | Primary boss |
  |---|---|
  | Time-Lost Battalion | Vaelorian |
  | Council of Thorns | Elder Sendariel |
  | The Wild King | 256466 |
  | Khalith | Khalith |

## Humanoid NPCs

Vaelorian, Sylvestris, Anara, Minderel, Tracker Stillwind, Sendariel, Del'lynar and their night elf adds are no
creature models: their display points at a player-race body (`CreatureDisplayInfo.ExtendedDisplayInfoID` ≠ 0).
`humanoid.js` reads what the client puts on that body; `build.js` loads its tables (wago CSVs, same build) only
for such a display.

- **Body texture:** `CreatureDisplayInfoExtra` brings a baked texture for M2 texture type 1 (skin, face, hair on
  the scalp, worn cloth and armour in one image). `HDBakeMaterialResourcesID` (512×256) fits the current HD
  models; `BakeMaterialResourcesID` (256×256) is the fallback. Material → file through `TextureFileData`.
- **Other textures:** hair mesh (type 6), eyes (19) and the rest come from the customisation materials. The
  texture layout of the race model (`ChrRaceXChrModel` → `ChrModel.CharComponentTextureLayoutID`) maps each
  type to a texture target (`ChrModelTextureLayer`, lowest layer); the chosen material for that target names
  the texture. The cape (type 2) is `ModelMaterialResourcesID_0` of the cape item.
- **Customisation:** `CreatureDisplayInfoOption` lists the chosen `ChrCustomizationChoice`s; their
  `ChrCustomizationElement`s set geosets (`ChrCustomizationGeoset`: group `GeosetType`, variant `GeosetID`,
  0 hides the group) and materials. An element bound to another choice (`RelatedChrCustomizationChoiceID`, e.g.
  the hair texture of one hair colour) counts only when that choice is taken.
- **Gear:** `NPCModelItemSlotDisplayInfo` (`NpcModelID` = extra id, `ItemSlot` 0-based: 0 head, 1 shoulder,
  2 shirt, 3 chest, 4 belt, 5 legs, 6 feet, 7 wrist, 8 hands, 9 tabard, 10 cape) → `ItemDisplayInfo`. Its
  `GeosetGroup_<i>` picks variant 1 + value of the matching body group (`ITEM_GEOSETS`); the chest goes last and
  wins robe and sleeves over trousers and shirt.
- **Geosets:** exactly one variant per group: body 0, hair style 1, the first variant of every other group,
  then customisation, then gear. Drawing every geoset at once gives the grey "all hair styles and beards" body.

Limits:

- **Attached models:** helmets, shoulders and belt buckles are drawn (next section); weapons are not.
- **Pose:** since the stand pose (above) the female HD bodies no longer stand in a T-pose; arms hang down.
- **Fragmented Soul** (256819) uses the old night elf model without an extra row and without texture variants:
  it stays white.

## Worn items and combat pose

`attach.js` (pure: rows in, choices out) and `build.js` hang the item models of a humanoid NPC on its body and put
the figures into a combat stance. Checked 2026-12-17 against all 44 sets with before/after contact sheets.

- **Attachment points:** `m2.js` reads the `M2Attachment` list of the `.m2` (`MD20` offset 240: count, offset;
  40 bytes each: id u32, bone u16, unknown u16, position vec3). The transform of a point is
  `boneMatrix × T(position)` with the same posed bone matrices as the body, so the parts follow the pose; in the
  bind pose only `T(position)`. Ids (wowdev "M2#Attachments"): 1 right hand, 2 left hand, 5 right shoulder,
  6 left shoulder, 11 helm, 53 belt buckle.
- **Which items:** `NPCModelItemSlotDisplayInfo` → `ItemDisplayInfo`. Helm (slot 0): both `ModelResourcesID_0/1`
  at point 11. Shoulders (slot 1): resource 0 at 6 (left), resource 1 at 5 (right); an empty resource 1 takes
  resource 0 again. Belt (slot 4): resource 0 at 53. Capes stay geoset group 15 plus texture type 2 (above).
- **Model per race and sex:** `ModelFileData` lists the files of a model resource, `ComponentModelFileData` says
  for which race (`RaceID`, 0 = any), gender (`GenderIndex` 0/1, 2/3 = any) and side (`PositionIndex`) a file is.
  Exact race and gender win over "any". `PositionIndex` 0 is the left shoulder: 77 of 79 shoulder M2s with index 0
  lie at +Y on average, the side of point 6.
- **Texture:** `ModelMaterialResourcesID_<n>` → `TextureFileData` (plain textures, `UsageType` 0, first) →
  `ComponentTextureFileData` by race and gender, drawn as M2 texture type 2 of the item model.
- **Helm hides hair and ears:** `HelmetGeosetVis_0` (male) or `_1` (female) of the helm → `HelmetGeosetData` rows of
  that id and race → `HideGeosetGroup`. A hidden group falls back to its default variant (`G01`, hair `1`) when the
  model has it, else it is left out. Proof for the sex column: female display 136065 only sets `_1`, male display
  136167 only `_0`. The field `Field_10_0_0_46047_003` (32 or -1) is unnamed and ignored.
- **Combat pose (`--pose ready`, default):** the first frame of `AnimationData` 25 (ReadyUnarmed), else Stand (0),
  else Ready1H, Ready2H, Ready2HL (`POSE_ORDER`). The ids are backed by the `Fallback` column of `AnimationData`
  (25 → 0, 26 → 25, 27 → 25, 28 → 27, 29 ReadyBow → 0). ReadyUnarmed because no weapon is known (below).
- **Robes stay in Stand:** a humanoid whose gear sets geoset group 13 (robe 1302, `humanoid.wearsRobe`) is built in
  "Stand". The robe is weighted to both legs and stretches into a wide, flat skirt in the spread-legged stance
  (contact sheets of Anara, 3487, 250079, 250083, 250085, 256477); the log says `Pose: Robe - bleibt bei Stand`.
- **Rule `STAND_POSE_MODELS`:** like `BIND_POSE_MODELS`, by M2 FileDataID with a reason: a creature model that
  looks worse in its ready stance (lifting off, bending, restless outline) stays in "Stand". Listed: M2 586057
  (Old Gloomlurker, Foglurker, Mist-Forgotten Horror), whose ReadyUnarmed spreads the long arms and claws wide; in
  "Stand" they hang at the body (wanted 2026-12-17).
- **Weapons are not drawn:** the client data does not name them. `NPCModelItemSlotDisplayInfo` only has the slots
  0–10 (armour, cape) and `CreatureDisplayInfoExtra` has no weapon fields; a creature's weapons are server data
  (its equipment template), visible on Wowhead but not in the client tables. Guessing them is not allowed, so the
  hands stay empty and the pose stays ReadyUnarmed.
- **Not evaluated:** `ComponentModelFileData.RaceBitSelection`; the files are chosen by race and gender only. An
  item without a fitting file is left out with a note in the log (`Anbauteil: …`).

Known limits of the renderer:

- **Three NPCs fail:** Wild Spirit 256654 and Crushing Waters 268428 have no visible height, and the Boulder
  263934 has height 0.
- **Very large heights:** some models report very large heights (Nythus 36.4 yd, Onyxia 24.3 yd in the stand
  pose; 71.6 and 35.7 yd in the bind pose with spread wings). The stage caps the shown height (`stage3d.ts`).

## Tests

- `test/scripts/forever-models/`: the parser against hand-built `MD20`/`MD21` and `.skin` buffers, the
  rasterizer with a unit cube (directions, frame, foot point, alpha test, downsampling), the build steps without
  client or network, the `meta.json` contract with the store (cube on the ground and floating through
  `renderAll` → `metaFor` → `parseMeta`), and `upload.test.js` with a mocked `fetch` (login, headers, order,
  error texts, cookie and CSRF token never in the output). `humanoid.test.js` runs the humanoid chain on
  hand-built table rows (chosen elements, geoset variants, gear order, texture targets, HD bake first).
  `pose.test.js` covers the pure math of the stand pose: unpacking quaternions, the bone matrix chain (pivot,
  parent, scale), skinning a vertex with several weights, picking the stand sequence and reading keyframes inline
  and from an `.anim`; `build.test.js` checks `standPose` (inline, `.anim`, the bind-pose reasons, ready before
  stand and `STAND_POSE_MODELS`), `poseKind` (robes stay in stand), `mergeMeshes` and `meta.pose`.
  `attach.test.js` covers the worn items on hand-built rows: sequence order, the model and texture per race, sex
  and shoulder side, which item goes to which point, the helm's hidden geoset groups and the attachment transform;
  `m2.test.js` reads attachment points (and a header too short for them).
- `test/stores/raidplan/raidplanModelStore.test.js`, `test/web/apiRoutes/raidplan/raidplanModels.test.js`, the
  `rp-model` cases of `pageRoutes.test.js` and `serverRoutes.test.js`.
