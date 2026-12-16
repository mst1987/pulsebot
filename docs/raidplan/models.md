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
  at its bottom centre (Bandalar: 228×256, foot 114 / 214.5; treant: 204×256, foot 102 / 195.6).
- **Floating and hanging models:** the frame always contains the origin. A model drawn wholly above its origin (a
  wisp) gets empty space down to the foot point, one wholly below it empty space up to it, so `foot` never lies
  outside the picture.
- **Size:** `height` in yards (model units × display scale × model scale) and `pxPerYard` let the stage scale
  sprites against each other and against the room map.

`meta.json` carries all of it, plus where the sprite comes from: `key, name, npc, encounter, display,
displaySource, standIn, model { id, fdid }, textures, skippedBatches, scale, height, dirs, elevation, projection,
size { width, height }, foot { x, y }, pxPerYard, build`.

## The script

`npm run forever:models -- (--encounter <id> | --npc <id> | --display <id>) [--display <id>] [--out <folder>]
[--client <WoW folder>] [--product wowf] [--flavor _forever_] [--build <version>] [--height 256]`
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

## Upload to an instance

**In the web (the way to prod):** Systemstatus → "Modell-Figuren" (full admins only, the System page). The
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

## Bandalar and the treant

| What | Id | Source |
|---|---|---|
| Bandalar, Summit Guardian (Hyjal Summit, Forever) | encounter 3337, NPC 249790 | Warcraft Logs zone of Hyjal Summit (Forever); Wowhead Forever search and tooltip |
| Bandalar's display | unbelegt | no `creaturecache.wdb` entry, no open source |
| Treant of "Force of Nature" | NPC 249823 | `SpellEffect.csv` of spell 1250350 (Effect 28 SUMMON, MiscValue 249823), wago.tools build 1.60.1.71427; cast through spell 1250320 |
| The treant's display | unbelegt | no `creaturecache.wdb` entry |
| Suffused Treant (Hyjal trash) | NPC 247016, display 130229 | local enUS `creaturecache.wdb` of the Forever client |

The rendered sets are stand-ins until the real displays are proven:

- `boss-3337`: display 150 → model 25 → M2 124670 (`keeperofthegrove.m2`), a keeper of the grove like the boss.
- `mob-249823`: display 130229 of the Suffused Treant → model 141 → M2 123756 (`ent.m2`), scale 0.65.

The treant is not in the catalog; the stage adds it once it lists adds.

## Tests

- `test/scripts/forever-models/`: the parser against hand-built `MD20`/`MD21` and `.skin` buffers, the
  rasterizer with a unit cube (directions, frame, foot point, alpha test, downsampling), the build steps without
  client or network, the `meta.json` contract with the store (cube on the ground and floating through
  `renderAll` → `metaFor` → `parseMeta`), and `upload.test.js` with a mocked `fetch` (login, headers, order,
  error texts, cookie and CSRF token never in the output).
- `test/stores/raidplan/raidplanModelStore.test.js`, `test/web/apiRoutes/raidplan/raidplanModels.test.js`, the
  `rp-model` cases of `pageRoutes.test.js` and `serverRoutes.test.js`.
