import assert from "node:assert/strict";
import test from "node:test";
import { groundAt, islands } from "../src/terrain.js";
import { islandAt } from "./.helpers/helm-loss.js";

// The helm-loss files name the island a pilot lands on with islandAt. It must
// agree with the terrain's own groundAt wherever an island could reach, so it
// follows the island shape if terrain.js changes it. No two islands' reach
// squares overlap, so a point with ground in island i's square is over island i.

const SPACING = 0.75; // m between sample points
// m: unequal offsets keep the samples off the sector lines, the diagonals included.
// known: groundAt reads no ground at some points exactly on a sector line of an island's top, for example (1.25, 12.25) on the practice island
const OFFSET_X = 0.123;
const OFFSET_Z = 0.371;
const REACH = 1.3; // radii: past any island's rim

test("islandAt agrees with groundAt over every island's reach", () => {
  for (const [i, land] of islands.entries()) {
    const half = land.r * REACH;
    let over = 0;
    let off = 0;
    for (let dx = -half + OFFSET_X; dx <= half; dx += SPACING) {
      for (let dz = -half + OFFSET_Z; dz <= half; dz += SPACING) {
        const x = land.x + dx;
        const z = land.z + dz;
        const want = groundAt(x, z) === null ? -1 : i;
        assert.equal(islandAt({ x, z }), want, `island ${i} at (${x}, ${z})`);
        if (want === i) over++;
        else off++;
      }
    }
    assert.ok(over > 0 && off > 0, `fixture: island ${i} has samples on and off its top`);
  }
});
