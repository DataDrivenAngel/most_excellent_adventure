# Modular hull construction

[Development roadmap](20261214.md) · [Play Skylark](https://datadrivenangel.github.io/most_excellent_adventure/)

**Goal** — Build a narrow skiff and a broad raft from a bare keel. Walk on both, fly them with the same engines, scrape a cliff and reopen each design with its parts in the same places.

**First playable change** — Press **B** or tap **Shipyard**, snap one deck tile to the side of Skylark and apply. Walk onto it while the ship banks. Remove it from a safe position and walk off the same edge. The player should fall.

## Playable release

Open **B → Build deck → Presets** for the Skiff and Raft, or select **New hull**. For a simple powered craft, leave the center keel in place. Fit a mast one square forward and a helm one square aft. Add a beam behind the helm and a Cruise pod behind the beam. Extend the sides with deck tiles. Choose **Apply**, then **E** to pilot.

| Feature | Commit | Main code |
| --- | --- | --- |
| Walkable extensions | [7a786bf](https://github.com/DataDrivenAngel/most_excellent_adventure/commit/7a786bffa64e0ef18c3f59b70934b3772fe9bbb7) | [Deck support](../src/hull.js), [contact](../src/contact.js) |
| Frame editing | [e3fd3db](https://github.com/DataDrivenAngel/most_excellent_adventure/commit/e3fd3db8e9ca3adc5104e7a367faa8d0132a57c6) | [Grid](../src/builder.js), [meshes](../src/blocks.js), [refit history](../src/refit.js) |
| Powered custom hulls | [4c60194](https://github.com/DataDrivenAngel/most_excellent_adventure/commit/4c601947180abc5793ec77af49b251b0ebdd55c5) | [Handling](../src/parts.js), [simulation](../src/sim.js) |
| Named local saves | [1b23194](https://github.com/DataDrivenAngel/most_excellent_adventure/commit/1b23194df61a84bd47433279ead3161c6f2c5b95) | [Blueprint validation](../src/blueprint.js), [Designs tab](../src/designs.js) |

The editor uses an 11 × 11 grid with a main deck and an upper deck 2 m higher. Whole-meter spacing puts the keel down the centerline of each preset. Installed engines face forward. The mast provides grapple points. Docks, wind propulsion, crafting, multiplayer and pieces breaking loose in flight stay in the [main roadmap](20261214.md).

## Upper decks

Choose **Build deck → Upper · 2 m**. A green + places a Raised deck with posts on a clear floor. The tool then switches to Deck to extend the platform. For a separate support, fit a Pillar and place a Deck or Beam over the gold mark. Select Pillar again to edit the support independently. Focus fades the other deck and Exploded separates the decks for inspection. These views leave physics and saved coordinates unchanged.

For access, choose Stairs, Ramp or Ladder. Green arrows point uphill into the landing. Turn sets the preferred direction when more than one fits. A ramp spans two squares. An Open hatch leaves an opening through the floor. The editor reserves the space needed by the rig and checks the base and landing of each access piece. If a connection breaks, check both level buttons for counts.

Try **Presets → Lookout**. Walk up the port stairs, down the starboard ramp, and press **C** or tap **Climb** beside either end of the ladder. Drop through the hatch. Check the CG height before adding more weight upstairs. The higher the center of mass, the farther the ship banks under steering and the longer it takes to settle. The roll model limits this effect so the ship can recover.

[Upper deck tests](../test/upper.test.js) cover supports, rig clearance, saved designs, access directions, traversal, headroom and roll recovery. Check desktop and touch placement on the starter ship, then save, reload and fly Lookout.

## Build rules

- Use ship-local coordinates in meters. Positive X points toward the bow, positive Y points up and positive Z points to starboard. A moving or banked ship must show the same sockets as a level ship.
- Start with one-meter square deck tiles. Use one-meter spacing between socket centers. Store placements in integer grid units with quarter turns around Y. Give angled panels their slope in the part definition. Store any smaller socket offsets there too.
- Give each installed part a stable ID. Use the cell coordinates as the ID. The part catalog and socket rules live in `hull.js`. The collision shapes live in `contact.js`. Distinguish two copies of the same type by ID.
- A blueprint records its format version, keel ID and placements. Each placement records its ID, type, grid position and rotation. Derive connections from matching sockets. Keep damage, velocity, crew position and camera state outside the design file. Preserve health by ID when editing the active ship.
- Make the keel the root. Every valid structure has at least one path from every part to that root. Face contact alone does not count. A part can survive removal of one support if another valid path remains.
- Let a draft be incomplete. Before Apply, check the full design for overlaps, incompatible sockets, disconnected parts, island intersections and safe footing. Highlight the affected pieces and give a specific reason. Cancel must leave the live ship untouched.

## Playable commits

The four releases below preserve the starter and **R**. Use the acceptance checks after changing any of these features.

### 1. Extend the starter deck

- [x] Keep the starter core, walking surface, collision shapes and two engine bays. Expose clear sockets on both sides.
- [x] Add one optional tile at a known socket. Render the tile, make it walkable and grappleable, include it in island collisions and add its mass to the refit preview. Let the player remove it.
- [x] Allow either side and adjacent free edges. Show translucent hover previews, mark open sockets with a plus and explain blocked placements. Provide tap controls as well as mouse controls.
- [x] Block removal of the occupied tile and check added parts against island surfaces. Apply valid edits together, preserving ship pose, velocity, player support and damage on unchanged parts.

**Pass when** the first playable change works on both sides. A tile at the outer edge can strike an island and take damage. After removal it cannot support the player, block the ship or catch a grapple.

### 2. Assemble a frame

- [x] Add **New hull** inside the draft. Start with one protected keel. Keep incomplete designs in preview. Cancel returns to the current ship. Keep a starter preset available.
- [x] Place end-to-end keel sections, crossbeams and deck tiles. Rotate the preview in quarter turns and show the occupied area before placement.
- [x] Allow beams at different heights and fit angled panels along exposed edges. Mark which faces support walking. A lower deck must remain accessible under an upper deck.
- [x] Select and remove pieces. Recompute connectivity after each edit. Highlight unsupported sections and let the player reconnect them or undo the cut.
- [x] Add undo and redo for placement and removal, including the orientation of each placed part. Restore IDs and connections exactly. A fresh edit after undo clears redo.

**Pass when** a player can make a straight deck, widen it with crossbeams, leave a deliberate hatch and build a raised section. In a simulation test, walking across a seam is smooth. Stepping into the hatch reaches the lower surface or open air.

### 3. Launch and refit a custom hull

- [x] Snap a helm and a mast with a sail and spar hooks to compatible supports. Derive the pilot position, attachment points and a clear respawn tile. Require a helm and safe spawn before launching a new design. Place the player at that spawn when replacing the whole ship.
- [x] Add engine sockets to structural beams. Reuse Cruise, Racing and Light pods. Show thrust direction and clearance. Support a centered engine, an offset engine and additional mirrored pairs. Warn about zero thrust while preserving the option to refit.
- [x] Sum mass from the catalog. Show the center of mass and calculate yaw from each thrust lever arm. Distributing mass farther from the center should slow turning. Keep the keel in place during a refit.
- [x] Generate contact shapes from installed parts. Attribute impact damage by ID, keep health on surviving pieces, and make Repair all work on the whole craft. Removing a pod must remove its thrust, geometry and collision shape together.
- [x] Use the supporting deck face for passenger motion, takeoff and landing. Check the highest surface crossed from above during a step. Carry the player through a turn without snapping across a gap.
- [x] Resolve grapple hits to a part ID and a local point. Retain the existing range and release behavior. Clear stale anchors when a design is replaced.

**Pass when** both hulls can fly, bank, land, reverse away from a cliff and be repaired. A centered engine drives straight, an offset engine turns the craft and equal mirrored engines cancel that turn.

### 4. Save and reopen designs

- [x] Save named, versioned blueprints in browser storage. Preview a saved ship in the draft before applying it. Undo restores the previous draft. Keep **R** as a starter reset that preserves saved designs.
- [x] Validate loaded data with the same rules used by Apply. Reject duplicate IDs, unknown types, missing roots, invalid rotations and unsupported versions. Keep the current ship usable if storage fails.
- [x] Save a skiff and a raft. Reload the page, reopen each design and compare placements, connections, mass, deck footprint and collision bounds. Regenerate derived data on load.

**Pass when** both designs survive a browser restart. A malformed save cannot replace the live craft or erase the other design.

## Repeatable checks

Use the same material, helm, mast and two Cruise engines for both test builds. The [flight comparison](../test/hull.test.js) and [restored hull checks](../test/blueprint.test.js) use these fixtures.

| Build | Layout | Expected observation |
| --- | --- | --- |
| Starter | Unmodified Skylark | 1,000 kg, 8 m/s² nominal acceleration, 4 m/s target climb rate and no steering bias. |
| Skiff | Seven tiles long, three across, centered keel | 1,045 kg. Travels 29.4 m forward in the six-second trial. |
| Raft | Seven tiles long, five across, supported by crossbeams | 1,405 kg. Travels 21.9 m forward. The wider hull touches a cliff where the skiff clears it. |

Run `npm run check` for every commit. Add deterministic tests beside [the existing tests](../test/) for each new rule. From the same clear starting pose, run 180 ticks of full forward thrust, 60 ticks of full right steering with no thrust and 120 ticks of coasting at 60 Hz. Compare displacement, heading, part health and passenger position. Repeat with mirrored engine placement to check the direction of the turn.

Before publishing, try the changed flow in a desktop browser and a touch layout. Check preview, cancel, apply, jump, grapple, helm, repair and reset. Verify the published demo after each release. If a change breaks the starter, revert that commit before continuing.
