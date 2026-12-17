# World generation

Status: design for roadmap section 12, "Expand the sky". Job 1 adds a pure,
headless layout generator (`src/worldgen.js`) and its tests. Nothing in the
running game uses it yet. Job 2 wires it into terrain queries and rendering.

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
  `hash32(seed, cx, cz, index)`. It chains the MurmurHash3 32-bit finaliser
  (`fmix32`) over the four inputs:
  `h = fmix32(seed)`, then for each of `cx`, `cz`, `index`:
  `h = fmix32(((h ^ v) + 0x9e3779b9) >>> 0)`.
  `fmix32` uses only `^`, `>>>` and `Math.imul`.
- `index` names the draw: 0 presence, 1 radius, 2 x offset, 3 z offset,
  4 height, 5 outline phase.
- A draw becomes a fraction `u = hash32(...) / 2^32` in `[0, 1)`. The division
  by a power of two is exact.
- Why every engine gives the same numbers: ECMAScript defines `^`, `>>>`,
  `Math.imul`, `Math.floor`, `Math.min` and `Math.max` exactly, and defines
  `+`, `-`, `*` and `/` as
  IEEE 754 double operations with round-to-nearest. The generator uses only
  these, the constant `Math.PI`, and comparisons. It uses no `Math.sqrt`,
  `Math.hypot`, `Math.pow` or `**`. Distance tests compare squared distances.
- `Math.sin`, `Math.cos`, `Math.atan2`, `Math.hypot`, `Math.exp` and `Math.pow`
  are "implementation-approximated" in the language standard. They can differ
  between engines. So the layout numbers (`x`, `y`, `z`, `r`, `phase`) never
  depend on them.
- Known risk for job 2: `island()` in `terrain.js` builds the outline, relief
  and cliff base with `Math.sin` and `Math.cos`, and `groundAt` uses
  `Math.atan2` to pick a sector. A browser and a server may then build ground
  that differs in the last bits, and a contact test near an edge may flip.
  Mitigation: the generated `phase` is already a whole multiple of `PI / 16`
  (1 to 31 steps). With 32 sectors, every outline angle (`3a + phase`,
  `7a - phase`, `a + phase`) is then a multiple of `PI / 16`, so job 2 can read
  those sines and cosines from a fixed 32-entry table written as literals.
  Job 2 must also replace the relief term `sin(0.32 dx) cos(0.27 dz)`, the base
  term `sin(26 i + phase)` and the `atan2` sector pick for generated islands,
  for example with hash-driven relief and a comparison-based sector test. The
  four authored islands keep `island()` unchanged so the golden traces do not
  move. Until then, netcode must treat ground built from sine and cosine as
  "same within tolerance", as `docs/netcode-handoff.md` already says.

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
  climbs at 4 m/s. A headless run of `sim.js` held at the ceiling keeps the
  ship's y between 11.536 and 12.475 m through the hover bob. Held at the floor
  it stays between -12.464 and -11.525 m. So the deck can be held level with
  any height in `[-11.5, 11.5]` at every moment. The generator uses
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
  `worldgen.js` keeps a copy of their five numbers in a table (ids `home:0` to
  `home:3`), and a test checks it against `islands`.
- The home zone is the four cells with `cx` and `cz` in `{-1, 0}`: the square
  `[-96, 96)` on both axes. Nothing is generated there.
- The authored footprints span x from -32.5 to 61.9 m and z from -79.5 to
  47.4 m. The closest is 16.5 m from the square's edge (the big island's south
  rim). A generated footprint stays at least 8.5 m outside the square, so the
  gap to any authored island is at least 25 m, more than `SHIP_GAP`.
- A dock approach is the circle of 40 m around each dock. A starter ship at
  its top speed of 11 m/s coasts to a stop in about 15 m (`v / drag`,
  drag 0.72 /s), so 40 m leaves room to turn. Both approach circles lie inside
  x from -39 to 70 m and z from -37 to 46 m. That is at least 26 m inside the
  square, so no generated island comes within 34.5 m of an approach.

## 6. What goes into state later

- Job 2 adds `state.world = { seed }`. The seed is an integer in
  `[0, 2^32 - 1]`. Nothing derived from it goes into state: islands are a pure
  function of the seed and the position.
- Two machines with the same seed and the same `worldgen.js` build the same
  layout, bit for bit. The pinned golden test fails if the hash or the layout
  changes, because such a change moves every saved world.
- What a server would need (job 2 design input for William, not built now):
  pick the seed once when it creates a world, outside `step`; save it with the
  world; send it to each client on join, with a build version so client and
  server run the same generator; validate any seed it loads (integer, range);
  run collision from the same descriptors; never accept island geometry or
  island positions from a client.

## 7. Variety that matters for play

Figures are from 5 seeds over 14,400 cells each.

- Size: `r = 5 + 17 u^2` m, so small islands are common and big ones rare
  (median 9.2 m, largest 22 m).
- Height: `y` spreads over the band from section 4. Small islands get a wider
  band than big ones.
- Outline: 31 shapes (phase steps 1 to 31).
- Gaps, measured rim to rim to the nearest neighbour: smallest 17.5 m,
  median 50.6 m, 90 % below 73 m, largest 154 m.
- What a gap means depends on the build. The starter ship has no power store,
  so its engines never run out; it cruises at 11 m/s. A sail ship in the steady
  6 m/s wind needs no fuel. A powered build runs dry. With one power store, one
  generator and one fuel tank on the example hull, full thrust from rest in
  still air goes 48 m before the engines die (6.75 s). With two of each it goes
  79 m.
- So 43 % of nearest gaps are crossable on one tank, 51 % need two, and 5.5 %
  need more fuel or the wind.
- No biomes, resources or storms: those are later roadmap lines.

## 8. Costs

`islandsNear` scans every cell that the query circle's bounding square
touches, then keeps islands whose footprint reaches the circle. Measured in
Node 24 over 2,000 queries:

| Radius | Cells scanned | Islands returned | Time per call |
| --- | --- | --- | --- |
| 50 m | 4.2 | 1.0 | 1.6 µs |
| 150 m (the fog hides almost all beyond this) | 17.0 | 6.9 | 3.2 µs |
| 300 m (far silhouettes) | 52.6 | 25.5 | 11.5 µs |

- Today `groundAt` and `ceilingAt` scan every island. That is fine for four
  but grows with the world.
- In job 2 a point query needs only its own cell, because a footprint (and the
  `1.3 r` bounding test in `groundAt`, at most 0.9 m wider) lies inside its
  cell. So a query costs one cell (6 hash draws), the authored table when the
  point is inside the home square, and the triangle tests of one sector.
- Ship contact needs at most 4 cells (a hull is at most about 16 m across).
- Building island geometry is the real cost. Job 2 should build it once when
  an island comes into range and cache it behind the same functions.

## 9. What job 2 has to change

- `src/sim.js`: add `world: { seed }` to `createState`; pass the world to
  ground, ceiling and dock queries.
- `src/terrain.js`: build geometry for generated descriptors with the
  table-based outline; `groundAt` and `ceilingAt` by cell; a geometry cache.
- `src/contact.js`: replace the fixed `solids` list with solids of the islands
  near the ship.
- `src/grapple-candidates.js`: sight lines and surface targets against nearby
  solids instead of the fixed list.
- `src/debris.js`: land debris through the same position queries.
- `src/sky.js`: remove the 21 backdrop pictures; draw generated islands, with
  cheap far meshes beyond the detail radius.
- `src/game.js`: stream island meshes around the ship and unload distant ones.
- `src/meadow.js`, `src/playground.js`, `src/diagnostics.js`: they read
  `islands`; keep them on the authored four or move them to `islandsNear`.
- Tests: ground, ceiling, contact and grapple over generated islands; golden
  traces must not move, because the home region is unchanged.
- Docs: `docs/netcode-handoff.md` (the `world.seed` field), `docs/architecture.md`
  and `docs/boundaries.md`.

## 10. The job 1 module

`src/worldgen.js` has no imports and no module state, and builds no geometry.

- `cellOf(x, z)` returns `{ cx, cz }`, or `null` when either coordinate is not
  a finite number inside the world.
- `cellIslands(seed, cx, cz)` returns `[]` or one descriptor
  `{ id, x, y, z, r, phase }`, the five numbers `island()` takes plus an id
  `cell:<cx>:<cz>`. Home cells and invalid arguments return `[]`.
- `islandsNear(seed, x, z, radius)` returns every island whose footprint
  reaches the circle: the authored islands in reach first (ids `home:0` to
  `home:3`, table order), then generated islands by cell, `cz` ascending, then
  `cx` ascending. Invalid arguments return `[]`. `radius` must be a finite
  number from 0 to 1000 m, which caps one call at 484 cells.
- Every call returns fresh objects, so a caller that changes a result cannot
  change a later one.
