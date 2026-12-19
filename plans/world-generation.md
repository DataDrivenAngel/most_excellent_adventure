# World generation

Status: design for roadmap section 12, "Expand the sky". The first step adds a
pure, headless layout generator (`src/worldgen.js`), the generated island
shape (`src/worldshape.js`) and their tests. Nothing in the running game uses
them yet. The wiring step connects them to terrain queries and rendering.

## Why

The whole world today is four hand-placed islands and two docks in
`src/terrain.js`. The 21 small islands drawn by `src/sky.js` are backdrop
pictures that move with the ship: they have no ground, no cliffs and no grapple
surface, and the player cannot reach them. The owner wants a world that goes on
and that is the same for everyone who plays it.

## 1. The cell grid

- The world is a grid of square cells, `CELL_SIZE` = 96 m on a side.
- A world position maps to a cell with `cx = Math.floor(x / 96)` and
  `cz = Math.floor(z / 96)`. Cell `(cx, cz)` covers `[96 cx, 96 cx + 96)` on
  each axis.
- A cell holds at most one generated island. A cell is empty with probability
  0.25 (`FILL` = 0.75), which opens longer crossings.
- Valid cell indices are integers in `[-2^20, 2^20 - 1]`. So the world spans
  x and z in `[-100,663,296, 100,663,296)` m. Inside that range `96 cx` is an
  exact integer and every cell index fits a 32-bit integer without wrapping.
- `x / 96` is correctly rounded, so a position just below a cell edge never
  rounds up into the next cell: that would need the spacing of doubles near
  `96 k` to be less than half the spacing near `k`, and multiplying by
  96 = 1.5 x 2^6 never shrinks it that much. A test checks the double just
  below each of several edges. One harmless exception: a negative x within
  about 2e-322 m of zero underflows to -0 and lands in cell 0, not -1. No
  island comes within 8.5 m of a cell edge, so no query result changes.

## 2. The random source

- No `Math.random`, no clock. Every number comes from
  `hash32(seed, cx, cz, index)`, built from the MurmurHash3 32-bit finaliser
  `fmix32`, which uses only `^`, `>>>` and `Math.imul`. With
  `fold(h, v) = fmix32(((h ^ v) + 0x9e3779b9) >>> 0)`:
  `h = 0`, then for each of `cx`, `cz`, `index` with its own key `k`,
  `h = fold(h, fmix32((v ^ k) >>> 0))`; last, `hash32 = fold(h, seed)`.
- Why this order: the first hash started from `fmix32(seed)` and XORed the raw
  `cx` into it. Then the seed `s'` with `fmix32(s') = fmix32(s) ^ d` gave the
  world of `s` with columns `cx` and `cx ^ d` swapped, cell for cell: every
  world shared one table of columns with about 2^20 sibling seeds. Now each
  coordinate passes through its own keyed bijection before it meets the
  state, so a fixed change of one input cannot be undone by a fixed change of
  another; the pairs of inputs that do collide are scattered, not a pattern.
  The seed comes last, so seeds `s` and `s ^ d` relate draws whose inner
  hashes differ by `d`, which are unrelated cells. The keys differ, so
  swapping `cx` and `cz` also changes the hash. A test checks three kinds of
  sibling seed (`fmix32` inverse, `s ^ d`, `s + d`, for d = 1, 2 and 64)
  against the world with columns, rows or draw indices moved: no draw is
  equal, and cells agree on presence and size no more than for unrelated
  seeds (bound 20 %; measured at most 13.8 %, unrelated 10.9 %).
- `index` names the draw: 0 presence, 1 radius, 2 x offset, 3 z offset,
  4 height, 5 outline phase.
- A draw becomes a fraction `u = hash32(...) / 2^32` in `[0, 1)`. The division
  by a power of two is exact.
- Why every engine gives the same numbers: ECMAScript defines `^`, `>>>`,
  `Math.imul`, `Math.floor`, `Math.min` and `Math.max` exactly, and defines
  `+`, `-`, `*` and `/` as
  IEEE 754 double operations with round-to-nearest. The generator uses only
  these, the constant `Math.PI`, numeric literals and comparisons. Powers of
  two are written as literals (`0x100000` for 2^20, `0x100000000` for 2^32),
  because the standard leaves `**` implementation-approximated. It uses no
  `Math.sqrt`, `Math.hypot` or `Math.pow`. Distance tests compare squared
  distances.
- A test in `test/worldgen.test.js` scans `worldgen.js` and `worldshape.js`
  with comments removed (a `//` inside a string is not a comment). It fails on:
  - `**`;
  - any `Math` not followed by `.` and one of `PI`, `SQRT1_2`, `floor`,
    `round`, `min`, `max` or `imul`, so destructuring `Math`, `Math[...]`, an
    alias and `Math . sin` across lines are all caught;
  - `Date`, `performance`, `crypto`, `process`, `globalThis`, `Reflect`,
    `eval`, `Function` and `require`.
  It also pins the imports: none for `worldgen.js`, only `./worldgen.js` for
  `worldshape.js`, and no dynamic `import()`, bare import or `export ... from`.
  A second test runs the scan over each of these ways round it.
- Known limit of the scan: code built from strings at run time and reached
  without any banned name, for example through an object's `constructor`
  property, is out of its reach. Review has to catch that.
- `Math.sin`, `Math.cos`, `Math.atan2`, `Math.hypot`, `Math.exp` and `Math.pow`
  are "implementation-approximated" in the language standard. They can differ
  between engines. So the layout numbers (`x`, `y`, `z`, `r`, `phase`) never
  depend on them.
- Known risk for the wiring step: `island()` in `terrain.js` builds the outline,
  relief and cliff base with `Math.sin` and `Math.cos`, and `groundAt` uses
  `Math.atan2` to pick a sector. A browser and a server may then build ground
  that differs in the last bits, and a contact test near an edge may flip.
  Mitigation: the generated `phase` is already a whole multiple of `PI / 16` (1
  to 31 steps). With 32 sectors, every outline angle (`3a + phase`, `7a -
  phase`, `a + phase`) is then a multiple of `PI / 16`, so the wiring step can
  read those sines and cosines from a fixed 32-entry table written as literals.
  The wiring step must also replace the relief term `sin(0.32 dx) cos(0.27 dz)`,
  the base term `sin(26 i + phase)` and the `atan2` sector pick for generated
  islands, for example with hash-driven relief and a comparison-based sector
  test. The four authored islands keep `island()` unchanged so the golden traces
  do not move. Until then, netcode must treat ground built from sine and cosine
  as "same within tolerance", as `docs/netcode-handoff.md` already says.
- `src/worldshape.js` builds this mitigation for generated islands: see
  section 11.

## 3. Islands never overlap

- An island's footprint is the circle of radius `FOOTPRINT r`, with
  `FOOTPRINT` = 1.26, the largest outline factor in `island()`
  (`1 + 0.17 + 0.09`). Cliffs sit inside the rim, so nothing reaches further.
- `SHIP_GAP` = 16 m is the clear air kept between two islands. The widest hull
  the builder allows is 11 sockets (1 m each) across, so a 16 m gap leaves
  2.5 m a side.
- Each island keeps a margin to every edge of its own cell:
  `m(r) = FOOTPRINT r + SHIP_GAP / 2 + 0.5`. The extra 0.5 m absorbs rounding.
  The centre is `96 cx + m + u (96 - 2 m)`, and the same for z.
- Proof without looking at neighbours: two islands in different cells differ
  by at least one cell on some axis, say x. On that axis each footprint plus
  `SHIP_GAP / 2` stays at least 0.5 m inside its own cell, and the two cells do
  not overlap. So `|xA - xB| >= FOOTPRINT rA + FOOTPRINT rB + SHIP_GAP + 1`,
  and the centre distance is at least `|xA - xB|`. Hence
  `distance - FOOTPRINT (rA + rB) - SHIP_GAP >= 1 > 0`.
- The margin needs `96 > 2 m(22) = 72.44`, which holds for the largest radius
  (22 m).

## 4. Every island can be landed on

- The flight band is `ALTITUDE_FLOOR` -12 m to `ALTITUDE_CEILING` 12 m
  (`src/sim.js`). The deck stands at the ship's origin height.
- The starter ship has no lift pods, so `fly` applies no lift limit and it
  climbs at 4 m/s. A headless run of `sim.js` held at the ceiling for 1,000 s
  (60,000 ticks) keeps the ship's y between 11.5196 and 12.4793 m through the
  hover bob. Held at the floor it stays between -12.4804 and -11.5207 m. (The
  first 20 s alone give the narrower 11.536 to 12.475 m and -12.464 to
  -11.525 m.) So the deck can be held level with any height in
  `[-11.5, 11.5]` at every moment. `test/world-reach.test.js` pins these
  limits. The generator uses
  `[DECK_LOW, DECK_HIGH]` = `[-11, 11]`, which leaves 0.5 m spare.
- The top surface of an island with a non-zero phase lies between
  `y - 0.32 r` and `y + 0.22 r`. These bounds come from the `rise` term in
  `island()`: `|0.13 sin cos| <= 0.13`, `|0.09 t sin| <= 0.09`, and
  `-0.1 t^2` lies in `[-0.1, 0]`.
- So the generator picks `y` in `[DECK_LOW + 0.32 r, DECK_HIGH - 0.22 r]`.
  Every point of every generated island top then lies in `[-11, 11]`, where
  the starter ship can put its deck level with it. The player's jump
  (7.5 m/s against 16 m/s^2, about 1.76 m) is spare, not counted.
- A pod build within its lift limit flies the same band. An overloaded build
  cannot hold altitude anywhere. That is a limit of the build, not of the world.
- `test/worldgen.test.js` checks this against the real sim: it flies the
  starter ship to both ends of the band and compares with `DECK_LOW` and
  `DECK_HIGH`. It also checks the rise and footprint factors against the four
  authored islands' vertices.

## 5. The authored home region

- The four islands and two docks in `terrain.js` stay exactly as they are.
  `worldgen.js` keeps a copy of their five numbers in `AUTHORED` (ids `home:0`
  to `home:3`, each marked `authored: true`), and a test checks it against
  `islands`.
- Reserved space is a frozen table, `RESERVED`, of zones: rectangles of cells
  where nothing is generated, each with its own authored islands. Today it has
  one entry, the home zone: the four cells with `cx` and `cz` in `{-1, 0}`,
  the square `[-96, 96)` on both axes. An authored landmark later is one more
  entry in the table; the generator code does not change. A test adds a
  second zone to a scratch copy of the module and checks that generated
  islands vanish there and nowhere else.
- One query path: `cellIslands` on a reserved cell returns the authored
  islands whose centre lies in that cell, so `islandsNear` returns authored and
  generated islands together and callers need no second path for the home
  islands. An authored footprint may cross into a neighbouring cell of its
  zone (home:1 reaches x = 20.5 m, in cell 0, from a centre in cell -1), so a
  query that touches a zone scans the whole zone. A test checks that every
  authored footprint lies inside its zone.
- The authored footprints span x from -32.5 to 61.9 m and z from -79.5 to
  47.4 m. The closest is 16.5 m from the square's edge (the big island's south
  rim). A generated footprint stays at least 8.5 m outside the square, so the
  gap to any authored island is at least 25 m, more than `SHIP_GAP`.
- A dock approach is the circle of 40 m around each dock. A starter ship at
  its top speed of 11 m/s coasts 18.8 m to a stop: more than `v / drag`
  (15 m at drag 0.72 /s), because the drive decays at 2.8 /s after thrust is
  released. `test/world-reach.test.js` pins it. So 40 m leaves room to turn.
  Both approach circles lie inside x from -39 to 70 m and z from -37 to 46 m.
  That is at least 26 m inside the square, so no generated island comes within
  34.5 m of an approach.
- `dockLanding(dock)` in `terrain.js` sets a player down on ground with 1.5 m
  of island top all around. Both docks belong to authored islands, which
  generation never touches, so both keep their landing for every seed. A test
  checks that both landings exist and that no generated island reaches them.
  Generated islands have no docks yet; section 12 says how a later dock gets a
  landing.

## 6. What goes into state later

- The wiring step adds `state.world = { seed }`. The seed is an integer in
  `[0, 2^32 - 1]`. Nothing derived from it goes into state: islands are a pure
  function of the seed and the position.
- Two machines with the same seed and the same `worldgen.js` build the same
  layout, bit for bit. The pinned golden test fails if the hash or the layout
  changes, because such a change moves every saved world.
- What a server would need (design input for the wiring step, for William, not
  built now): pick the seed once when it creates a world, outside `step`; save
  it with the world; send it to each client on join, with a build version so
  client and server run the same generator; validate any seed it loads (integer,
  range); run collision from the same descriptors; never accept island geometry
  or island positions from a client.

## 7. Variety that matters for play

Figures are from 5 seeds over 14,400 cells each.

- Size: `r = 5 + 17 u^2` m, so small islands are common and big ones rare
  (median 9.2 m, largest 22 m).
- Height: `y` spreads over the band from section 4. Small islands get a wider
  band than big ones.
- Outline: 31 shapes (phase steps 1 to 31).
- Gaps, measured rim to rim to the nearest neighbour: smallest 17.3 m,
  median 50.7 m, 90 % below 73 m, largest 151 m.
  `test/world-reach.test.js` pins these over the same cells.
- What a gap means depends on the build. The starter ship has no power store,
  so its engines never run out; it cruises at 11 m/s. A sail ship in the steady
  6 m/s wind needs no fuel. A powered build runs dry. Measured on the example
  hull at full thrust from rest in still air, far from every island, in a
  straight line (`test/world-reach.test.js`):

  | Build | Engines die | Distance when they die | Distance with the coast |
  | --- | --- | --- | --- |
  | 1 power store, 1 generator, 1 fuel tank | 6.77 s | 41.7 m | 52.8 m |
  | 2 of each, mirrored about the keel | 12.35 s | 71.9 m | 81.1 m |

  Three single parts cannot sit symmetrically off the keel, so the one-of-each
  build pulls to one side; its run steers against the yaw, as a player would.
  The mirrored build flies straight with no steering.
- Route planning uses the distance at which the engines die, because a coast
  depends on the wind and on whether the pilot must turn. With it, 28.0 % of
  nearest gaps are crossable on one of each, 60.9 % need two of each, and
  11.1 % need more fuel or the wind. Counting the coast would make the first
  share larger; the test pins only the conservative split.
- No biomes, resources or storms: those are later roadmap lines.

## 8. Costs

`islandsNear` scans every cell that the query circle's bounding square
touches, then keeps islands whose footprint reaches the circle. Measured in
Node 24 over 2,000 queries:

| Radius | Cells scanned | Islands returned | Time per call |
| --- | --- | --- | --- |
| 50 m | 4.2 | 1.1 | 1.6 µs |
| 150 m (the fog hides almost all beyond this) | 17.0 | 6.8 | 3.2 µs |
| 300 m (far silhouettes) | 52.6 | 25.2 | 11.5 µs |

The times were measured with the first hash. The current hash runs seven
`fmix32` per draw instead of four: 28 ns against 24 ns per `hash32` call,
measured side by side in Node 24.

- Today `groundAt` and `ceilingAt` scan every island. That is fine for four
  but grows with the world.
- Once wired, a point query needs only its own cell, because a footprint (and
  the `1.3 r` bounding test in `groundAt`, at most 0.9 m wider) lies inside its
  cell. So a query costs one cell (6 hash draws), or the cells of the zone when
  the point is in a reserved zone, and the triangle tests of one sector.
- Ship contact needs at most 4 cells (a hull is at most about 16 m across).
- Building island geometry is the real cost. The wiring step should build it
  once when an island comes into range and cache it behind the same functions.
  Section 11 gives the measured cost and the cache to use.

## 9. What the wiring step has to change

- `src/sim.js`: add `world: { seed }` to `createState`; pass the world to
  ground, ceiling and dock queries. `moor()` and `mooringCheck` share one
  check that finds the nearest dock in the fixed `docks` list and reports
  its index there, and the moor prompt in `src/game.js` reads
  `mooringCheck`. Docks on generated islands need that check to search docks
  near the ship. With no dock in reach, the same check tries a shore of the
  fixed `islands` list (`shoreAnchors` in `src/mooring-layout.js`), so shores
  of generated islands need it to search islands near the ship as well.
- `src/terrain.js`: route `groundAt` and `ceilingAt` by cell: the authored
  islands as now, generated ones through `shapeGroundAt` and `shapeCeilingAt`
  from a shape cache. Built in `src/worldshape.js`: the generated geometry and
  both queries. Still to do: the cache and the routing.
- One table, one source: `terrain.js` builds its `islands` from `AUTHORED` (or
  from the zones of `RESERVED`) instead of its own literal list, so the
  authored numbers exist once. Not done in the first step on purpose; the wiring
  step does it with the golden traces as the check.
- `src/contact.js`: replace the fixed `solids` list with solids of the islands
  near the ship. Built in `src/worldshape.js`: `shapeTriangles` gives the
  closed, outward body that a solid needs. Still to do: the bounds and the
  per-tick choice of nearby solids.
- `src/terrain.js` docks: `dockLanding(dock)` looks for ground on
  `islands[dock.island]` by index. A dock on a generated island needs the
  island by id and the shape ground query instead.
- `src/contact.js` dock sensor: the dock point is a contact sensor that never
  pushes the hull out. It reads the fixed `docks` list; docks on generated
  islands would need it to read docks near the ship.
- `src/mooring-layout.js`: `postFor(dock)` finds a dock's lamp spot 1 m
  inside the rim of `islands[dock.island]`, from that island's `cliffs`, with
  its foot on `groundAt`. `dockPost`, `mooringLine` and `src/mooring-view.js`
  index the fixed `docks` list for a dock berth. A shore berth's rope ends at
  an anchor on `groundAt` at its saved point, and `shoreAnchors` and `overTop`
  read the rims of the fixed `islands` list. A dock on a generated island
  needs the rim from its shape (`rings[RINGS - 1]`) and the ground under the
  lamp and the anchor from `shapeGroundAt`.
- `src/refit.js`: tests a draft hull with `collide` over `solids`, so it
  must see the same nearby solids as `contact.js`.
- `src/ruins.js`: sets each ruin's stones on `groundAt`, so a change to the
  ground routing changes where they stand; check their heights do not move.
- `src/grapple-candidates.js`: sight lines and surface targets against nearby
  solids instead of the fixed list.
- `src/debris.js`: land debris through the same position queries.
- `src/sky.js`: remove the 21 backdrop pictures in the same change that draws
  generated islands, with cheap far meshes beyond the detail radius. The rule:
  never show an island that is not real. `shapeTriangles` is the mesh source.
- `src/game.js`: stream island meshes around the ship and unload distant ones.
- `src/meadow.js`, `src/playground.js`, `src/diagnostics.js`: they read
  `islands`; keep them on the authored four or move them to `islandsNear`.
- Tests: contact and grapple over generated islands (ground and ceiling over a
  shape are tested in `test/worldshape.test.js`); golden traces must not move,
  because the home region is unchanged.
- Docs: `docs/netcode-handoff.md` (the `world.seed` field),
  `docs/architecture.md` and `docs/boundaries.md`.

## 10. The layout module

`src/worldgen.js` has no imports and no module state, and builds no geometry.

- `cellOf(x, z)` returns `{ cx, cz }`, or `null` when either coordinate is not
  a finite number inside the world.
- `cellIslands(seed, cx, cz)` returns descriptors
  `{ id, x, y, z, r, phase, authored }`: the five numbers `island()` takes, an
  id and whether the island is authored. A reserved cell gives the authored
  islands centred in it, in table order (home cell (0, 0) gives `home:0` and
  `home:3`); any other cell gives `[]` or one generated island with id
  `cell:<cx>:<cz>` and `authored: false`. Invalid arguments return `[]`.
- `islandsNear(seed, x, z, radius)` returns every island whose footprint
  reaches the circle, authored and generated alike, by cell, `cz` ascending,
  then `cx` ascending, and in `cellIslands` order within a cell. Invalid
  arguments return `[]`. `radius` must be a finite number from 0 to 1000 m,
  which caps one call at 22 cells a side, plus the rest of any reserved zone
  it touches (484 cells, or 529 at most with today's 2-by-2 home zone).
- `hash32(seed, cx, cz, index)` is the one hash (section 2); `worldshape.js`
  imports it. Any arguments are accepted: a non-number counts as 0 and a
  number as its 32-bit integer, so nothing throws or runs caller code.
- `cellMargin(r)` returns the margin of section 3. An `r` outside the radius
  band, from 5 to 22 m, or not a number, gets the margin of the largest
  island, 36.22 m. A margin is therefore always from 14.8 to 36.22 m.
- Every exported function is total: no argument makes it throw, run the
  caller's code, or return NaN or another non-finite number. Both test files
  feed every exported function the same junk list and walk each result.
- Every call returns fresh objects, so a caller that changes a result cannot
  change a later one.

## 11. The generated island shape

`src/worldshape.js` builds the body of a generated island and answers ground
and ceiling queries on it. It imports only `worldgen.js`. Nothing in the game
uses it yet.

### Data

`islandShape(descriptor)` takes a descriptor from `cellIslands` and returns
plain data, or `null` for a malformed descriptor:

```
{ id, x, y, z, r, rings, lip, base, tip }
```

- `(x, y, z)` is the top centre. Every point is an `[x, y, z]` array.
- `rings[j][i]`: the top vertex of ring `j` (0 innermost, 5 the rim) on sector
  ray `i` (0 to 31), at angle `i PI / 16`.
- `lip[i]` and `base[i]`: the cliff vertices under rim vertex `i`.
- `tip`: the lowest point, under the centre.
- `shapeTriangles(shape)` returns the 512 faces of the closed body. Per sector
  there are 11 top faces, 2 rim-to-lip wall faces, then 3 underside faces. The
  points are fresh copies of the shape's, shared by the faces of one call, so
  changing a face never changes the shape. A malformed shape gives `[]`.
- A shape is about 15 KB as JSON. Over 54,114 islands (5 seeds, 120 by 120
  cells round the origin), the median is 15,218 bytes and the largest 16,060
  bytes. It survives a JSON round trip unchanged, and the faces of a
  round-tripped shape give the same volume to the last bit.

A descriptor is malformed unless it is an object with these fields:

- a string `id`;
- finite `x` and `z` inside the world;
- `y` from -11 to 11;
- `r` from 5 to 22;
- `phase` equal to `PHASE_STEP` times a whole number of steps from 1 to 31.

The four authored islands are not generated, so `islandShape` returns `null`
for them. They keep `island()` in `terrain.js`.

### Bit-exact on every engine

- The module uses only `+`, `-`, `*`, `/`, `Math.floor`, `Math.round`,
  `Math.SQRT1_2`, `>>>`, `&`, `hash32`, comparisons and literals. The scan of
  section 2 checks it.
- Sines come from `SINE`, a frozen 32-entry table of `sin(n PI / 16)`. The
  quarter wave (n = 0 to 8) is written as literals. They are the exact closed
  forms (nested square roots of 2), evaluated to 60 digits with Python's
  `decimal` module, then rounded to the nearest double. The n = 4 entry is the
  language constant `Math.SQRT1_2`, which is the same double. The other
  entries come from the quarter wave by exact symmetry. A test checks every
  entry against `Math.sin` to 1e-15. The n = 1 entry differs from
  `Math.sin(Math.PI / 16)` in V8 by one unit in the last place, which is the
  reason for the table.
- Two fresh Node processes build the same bytes, and two pinned SHA-256
  digests catch any change to the shape.

### Outline, relief and cliffs

- The outline is the same formula as `island()`:
  `r t (1 + 0.17 sin(3a + phase) + 0.09 cos(7a - phase))`, read from the
  table. A test compares it with `island()`'s formula in `Math.sin` to 1e-9.
- The relief replaces `island()`'s `0.13 sin(0.32 dx) cos(0.27 dz)`, which
  depends on the position. It is a hashed swell,
  `0.125 t (u sin(a + p1) + (1 - u) sin(2a + p2))`. The hash of the snapped
  centre position picks `u` in `[0, 1)` and `p1` and `p2` as whole table
  steps. The tilt `0.09 t sin(a + phase)` and the dome `-0.1 t^2` are as in
  `island()`.
- The cliffs are as in `island()`: the lip 0.46 m below the rim, the base at
  0.84 of the rim offset, and the tip 1.24 r below the centre. The base depth
  is `0.55 +- 0.12` of r, drawn from the hash per sector, where `island()` uses
  `sin(26 i + phase)`.
- Bounds, tested over 1,504 islands near the origin (5 seeds), 239 islands in
  the four corner blocks of the world (4 by 4 cells each, coordinates about
  1e8 m) and four extreme descriptors (r 5 and 22 at both ends of the height
  band, phase steps 1, 28 and 31):
  - every vertex lies within `1.26 r + 1e-6 m` of the centre in x-z. The outline
    reaches 1.26 r exactly at phase step 28, sector 4. Rounding adds to it, and
    grows with the distance from the origin. Measured over 6,003 islands near
    the origin, the excess is at most 1.6e-13 m. Over 1,454 islands far out, it
    is at most 1.0e-8 m, about one unit in the last place of a 1e8 m coordinate.
    That sample is 8-by-8 blocks at the four corners and the middle of two
    edges. The cell margin's 0.5 m covers this.
  - every top vertex lies within `[y - 0.32 r, y + 0.22 r]`. The measured
    range over 6,011 islands is -0.315 r to +0.115 r.

### Walkability

- The sim does not limit slope: a walker on an island snaps to `groundAt` at
  any slope. The design limit is therefore a choice: no top facet steeper
  than 40 degrees. That is under the common 45-degree game default, and under
  the authored islands, whose steepest top facets are 46.3, 46.6 and
  49.1 degrees.
- The steepest generated top facet over 6,011 islands (5 seeds, 1,600 cells
  each) is 37.6 degrees. A two- and three-lobe swell reached 41.3 degrees,
  which is why the swell uses one and two lobes. The test asserts the 40-degree
  limit over 1,504 islands plus the extremes.
- Every generated top has ground 1.5 m all round its centre, the room that
  `dockLanding` needs. The closest the rim comes to the centre is about
  `0.74 r cos(PI / 32)`, which is 3.69 m at r = 5.

### Ground and ceiling queries

- `shapeGroundAt(shape, x, z)` gives the top height, and
  `shapeCeilingAt(shape, x, z)` the underside height. Both return `null` off
  the body and for bad arguments. They never throw and never return NaN or
  another non-finite number.
- A query skips points beyond 1.3 r, as `groundAt` does. Then it picks the
  sector by comparing cross products with the table's ray directions (no
  `atan2`). It searches that sector and its two neighbours, in that order,
  and returns the first face that holds the point.
- Inclusive edge rule: a point on an edge or a vertex is inside the face. Each
  edge test is evaluated with the edge's two ends in a fixed order, so the two
  faces that share an edge get exactly opposite values. Rounding therefore
  cannot put a point outside both faces.
- Tests sample every seam ray at 1 mm steps, every vertex and the centre, for
  the smallest and largest islands and one generated island. No sample falls
  through. Points on each rim chord, nudged 1e-9 r inward, count as ground;
  nudged 1e-6 r outward, they do not. A grid of points matches a brute-force
  scan of every face.
- Known limit: the fixed-order rule is a guarantee by construction, but the
  tests cannot show that it is needed. With a naive edge test, 4.1 million
  points on shared edges showed no gap. A mutant without the rule passes the
  tests.
- Every shape function accepts any argument, including a shape that comes
  from a save or a snapshot. `shapeTriangles`, `shapeGroundAt` and
  `shapeCeilingAt` first copy the shape, reading each field once:
  - `x`, `y`, `z` and `r` must be numbers and finite;
  - `rings` must hold 6 rings, and each ring, `lip` and `base` 32 points;
  - every point, `tip` included, must be an array of three finite numbers.
  Anything else gives `null`, or `[]` for the faces. Values are checked by
  type before any arithmetic, so a query never coerces a caller's object or
  runs its `valueOf`. A getter or a Proxy that throws counts as malformed.
- `islandShape` reads each descriptor field once in the same way, so a
  getter cannot pass the check with one value and build with another.
- A triangle weight or height that overflows (huge but finite coordinates)
  counts as outside, so a result is always `null` or a finite number.
- A valid shape gives the same bits as before these checks: the pinned
  digests (`73f2da70...` for the first island of seed 20261217) did not move.

### Costs

Measured in Node 24 on a loaded machine (CPU load about 48 % at the time),
with the first hash and before the queries checked whole shapes. Each figure
is the median of 9 runs over 298 islands. Only `islandShape` calls the hash,
36 times per island, so the current hash adds about 0.15 µs to it (36 calls
at 4 ns more each):

| Operation | Time |
| --- | --- |
| `islandShape` | 18.0 µs |
| `shapeTriangles` | 13.6 µs |
| `shapeGroundAt` (400 points per island, on and off the top) | 1.13 µs |
| `shapeCeilingAt` | 0.50 µs |

- The checked copy makes each query and `shapeTriangles` dearer. Measured
  against the unchecked code, interleaved, in three runs at 100 % CPU load (278
  islands, median of 9): `shapeGroundAt` costs 3.4 to 3.6 times as much,
  `shapeCeilingAt` 4.9 to 6.2 times, and `shapeTriangles` 1.5 to 4.5 times.
  `islandShape` stays within the noise (0.5 to 1.2 times). The absolute times
  need a run on an idle machine.
- Cache: key `seed:id`, or `id` alone while a world has one seed (an id is
  unique for a seed). A query circle of 300 m held at most 36 islands over
  100,000 sample positions (5 seeds, 20,000 points each within 5 km of the
  origin). A cache of 64 shapes, evicting the least recently
  used, keeps every island in view plus a margin, at about 1 MB as JSON.
- A shape is a pure function of its descriptor, so a cache never needs to be
  in state or replicated.

## 12. Props and docks on generated islands (later)

Trees, ruins and docks can be placed from the same hash without new state.
Draw with `hash32` under new draw indices from the island's shape key, so
existing shapes do not move. A prop picks a top vertex (ring 1 to 4, a hashed
sector) and stands on `shapeGroundAt` there. A dock picks a hashed sector,
sits just outside the rim on that ray at the island's top height, and points
its berth outward. Its landing is the centre of the island, which always has
1.5 m of ground all round (section 11). Its mooring post stands 1 m inside
the rim segment nearest the dock, as `postFor` does for the authored docks;
a test checks that every segment of a generated rim has ground there for a
post's whole foot. A dock also needs its approach circle
clear of the neighbouring cells, so docks should go only on islands whose cell
margin leaves 40 m. None of this is built.
