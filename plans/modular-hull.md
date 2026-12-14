# Modular hull construction

[Development roadmap](20261214.md) · [Play Skylark](https://datadrivenangel.github.io/most_excellent_adventure/)

**Goal** — Build a narrow skiff and a broad raft from a bare keel. Walk on both, fly them with the same engines, scrape a cliff and reopen each design with its parts in the same places.

**First playable change** — Open **B** or the wrench, snap one deck tile to the side of Skylark and apply. Walk onto it while the ship banks. Remove it from a safe position and walk off the same edge. The player should fall.

This is a proposed implementation sequence for roadmap phase 1 and the parts of phases 2, 3, 5 and 6 that depend on hull geometry. Keep free parts, paused refits and a working starter ship. Docks, wind propulsion, crafting, multiplayer and pieces breaking loose in flight stay in the [main roadmap](20261214.md).

## What changes in the client

| Current assumption | Construction needs |
| --- | --- |
| [Ship model](../src/ship.js) builds one hull mesh with two removable pods. | Build visible sections from the same part placements used by the simulation. Keep the starter silhouette, deck seams and brass trim. |
| [Refit](../src/refit.js) edits a copy of four named parts. | Keep preview, Apply, Cancel and Repair all. Add a part palette, selectable sockets and an orbiting inspection camera. |
| [Flight and walking](../src/sim.js) use fixed deck bounds, two spar positions and a fixed respawn point. | Query the actual deck underfoot. Locate helm, spawn and grapple anchors relative to their supporting parts. |
| [Island contact](../src/contact.js) checks predefined spheres within 8 m of the ship origin. | Build collision shapes and a conservative search radius from the complete hull. A long bow must register a strike before the keel reaches the cliff. |
| [Handling](../src/parts.js) assumes 800 kg before engines and compares port and starboard thrust. | Sum installed mass once and derive turning force from each engine's position and thrust. Keep the current starter as a reference. |

## Build rules

- Use ship-local coordinates in meters. Positive X points toward the bow, positive Y points up and positive Z points to starboard. A moving or banked ship must show the same sockets as a level ship.
- Start with one-meter square deck tiles. Use a half-meter grid to align the keel with tile seams. Store placements in integer grid units with quarter turns around Y. Give angled panels their slope in the part definition. Store any smaller socket offsets there too.
- Give each installed part a stable ID. Keep type, occupied cells, socket positions, compatible connections, mass, walkable faces and collision shapes in a shared catalog. Distinguish two copies of the same type by ID.
- A blueprint records its format version, keel ID and placements. Each placement records its ID, type, grid position and rotation. Derive connections from matching sockets. Keep damage, velocity, crew position and camera state outside the design file. Preserve health by ID when editing the active ship.
- Make the keel the root. Every valid structure has at least one path from every part to that root. Face contact alone does not count. A part can survive removal of one support if another valid path remains.
- Let a draft be incomplete. Before Apply, check the full design for overlaps, incompatible sockets, disconnected parts, island intersections and safe footing. Highlight the affected pieces and give a specific reason. Cancel must leave the live ship untouched.

## Playable commits

Each checkbox is a candidate commit. Keep the starter and **R** working after each one. Ship only the controls that have working behavior behind them.

### 1. Extend the starter deck

- [ ] Represent the starter as a fixed core with two clear side sockets. Derive its current walking surface, colliders and mass from that definition. Preserve the two engine bays.
- [ ] Add one optional tile at a known socket. Render the tile, make it walkable and grappleable, include it in island collisions and add its mass to the refit preview. Let the player remove it.
- [ ] Allow either side and adjacent free edges. Show a translucent preview and mark invalid placements with both a symbol and a reason. Provide tap controls as well as mouse controls.
- [ ] Refuse to remove the occupied tile or place a tile inside terrain. Apply valid edits together, preserving ship pose, velocity, player support and damage on unchanged parts.

**Pass when** the first playable change works on both sides. A tile at the outer edge can strike an island and take damage. After removal it cannot support the player, block the ship or catch a grapple.

### 2. Assemble a frame

- [ ] Add **New hull** inside the draft. Start with one protected keel. Keep the new design in preview until launch support ships in step 3. Cancel returns to the current ship. Keep a starter preset available.
- [ ] Place end-to-end keel sections, crossbeams and deck tiles. Rotate the preview in quarter turns and show the occupied area before placement.
- [ ] Allow beams at different heights and fit angled panels along exposed edges. Mark which faces support walking. A lower deck must remain accessible under an upper deck.
- [ ] Select and remove pieces. Recompute connectivity after each edit. Highlight unsupported sections and let the player reconnect them or undo the cut.
- [ ] Add undo and redo for placement, rotation and removal. Restore IDs and connections exactly. A fresh edit after undo clears redo.

**Pass when** a player can make a straight deck, widen it with crossbeams, leave a deliberate hatch and build a raised section. In a simulation test, walking across a seam is smooth. Stepping into the hatch reaches the lower surface or open air.

### 3. Launch and refit a custom hull

- [ ] Snap a helm and the existing mast with its sail and spar hooks to compatible supports. Derive the pilot position, attachment points and a clear respawn tile. Require a helm and safe spawn before launching a new design. Place the player at that spawn when replacing the whole ship.
- [ ] Add engine sockets to structural beams. Reuse Cruise, Racing and Light pods. Show thrust direction and clearance. Support a centered engine, an offset engine and additional mirrored pairs. Warn about zero thrust while preserving the option to refit.
- [ ] Sum mass from the catalog. Show the center of mass and calculate yaw from each thrust lever arm. Distributing mass farther from the center should slow turning. Keep the keel in place during a refit.
- [ ] Generate contact shapes from installed parts. Attribute impact damage by ID, keep health on surviving pieces, and make Repair all work on the whole craft. Removing a pod must remove its thrust, geometry and collision shape together.
- [ ] Use the supporting deck face for passenger motion, takeoff and landing. Check the highest surface crossed from above during a step. Carry the player through a turn without snapping across a gap.
- [ ] Resolve grapple hits to a part ID and a local point. Retain the existing range and release behavior. Clear stale anchors when a design is replaced.

**Pass when** both hulls can fly, bank, land, reverse away from a cliff and be repaired. A centered engine drives straight, an offset engine turns the craft and equal mirrored engines cancel that turn.

### 4. Save and reopen designs

- [ ] Save named, versioned blueprints in browser storage. Offer a preview before replacing the active draft. Keep **R** as a starter reset that preserves saved designs.
- [ ] Validate loaded data with the same rules used by Apply. Reject duplicate IDs, unknown types, missing roots, invalid rotations and unsupported versions. Keep the current ship usable if storage fails.
- [ ] Save a skiff and a raft. Reload the page, reopen each design and compare placements, connections, mass, deck footprint and collision bounds. Regenerate derived data on load.

**Pass when** both designs survive a browser restart. A malformed save cannot replace the live craft or erase the other design.

## Repeatable checks

Use the same material, helm, mast and two Cruise engines for both test builds. These are proposed comparison fixtures.

| Build | Layout | Expected observation |
| --- | --- | --- |
| Starter | Unmodified Skylark | 1,000 kg, 8 m/s² nominal acceleration, 4 m/s target climb rate and no steering bias. |
| Skiff | Seven tiles long, two across, centered keel under the seam | Less mass than the raft and faster acceleration under identical input. |
| Raft | Seven tiles long, four across, supported by crossbeams | More walking room. An outer tile hits a cliff on a path the skiff clears. |

Run `npm run check` for every commit. Add deterministic tests beside [the existing tests](../test/) for each new rule. From the same clear starting pose, run 180 ticks of full forward thrust, 60 ticks of full right steering with no thrust and 120 ticks of coasting at 60 Hz. Compare displacement, heading, part health and passenger position. Repeat with mirrored engine placement to check the direction of the turn.

Before publishing, try the changed flow in a desktop browser and a touch layout. Check preview, cancel, apply, jump, grapple, helm, repair and reset. Verify the published demo after each release. If a change breaks the starter, revert that commit before continuing.
