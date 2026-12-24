# Most Excellent Adventure

[Play Skylark](https://datadrivenangel.github.io/most_excellent_adventure/) in a WebGL 2 browser. Solo play runs entirely on the client.

This branch also supports **Multiplayer** for private voyages. To test locally, run `npm ci` and `npm run signal` alongside the static server described below. Open two tabs at the same game URL. Host a voyage in one, then enter its code in the other. Join a ship or start another crew. [Setup, networking and browser tests](docs/voyages.md)

- Move with WASD, hold Shift to sprint and jump with Space. Press Space again in the air for one extra jump. Try jumping from the right rail to the small green-topped island. Landing on the deck or any of the four green-topped islands restores your extra jump. Drag to orbit your character. Press V to switch between third and first person. Click the scene for free mouse look. Escape releases the cursor.
- Aim at the ship or a green-topped island within 24 m. Right click (or press F) when the dot turns mint to grapple that surface. A ring is grappled only while the dot is on it. Right click a new target mid-swing to switch to it. With free mouse look on, hold left click (or Q) to reel in; press E to pay out. Steer across the rope with WASD to swing. Press Space, F or right click to release and keep your momentum. Each grapple restores one air jump. Try stepping off the rail before catching yourself.
- Explore three larger islands with rolling ridges and irregular cliffs beyond the practice island. Look for a pair of old watch stations with brass diamonds. Walk close to read their inscriptions. Press E while standing untethered on deck to take the helm. The ship starts moored at the home dock: press G, or give thrust (W/S) or lift (Space/Q), to cast off. Keys already held when the ship moored cast off only after you let go. W/S thrust forward or reverse, A/D steer, Space climbs and Q descends. Press = or - to set an altitude hold 5 m higher or lower, and 0 to switch it off. Space and Q still fly by hand while a hold is set, and the hold stays where you let go. Press E again to walk on the coasting ship.
- The hull, engine pods and mast collide with the cliffs, tops and undersides of the four green islands. Slide along a cliff, reverse away or climb over it. Distant islands remain scenery.
- Press B or tap **Shipyard** while at the helm or standing untethered on deck. Flight pauses for a refit. Try twin Racing engines for speed, Light engines for faster climbing and turning, or Empty to remove a pod. Unequal thrust pulls the bow toward the weaker side. Apply keeps the changes for this run. Cancel discards them.
- Open **B → Build deck**. The bow points up. Select a green + to extend the deck or a plank to remove it. Apply to walk on the new tiles. Keep every tile connected and step off a tile before removing it.
- Choose **Upper · 2 m** and click a green + to fit a Raised deck with its own posts. Add adjacent Deck tiles or Beams. For a separate support, choose Pillar and then place a floor on its gold mark. Select Pillar again to remove a post. Focus fades the other level, Together shows the complete ship and Exploded separates the decks. Red warnings show loose parts on either level.
- Try **Presets → Lookout** to board a two-level raft. Walk up the stairs on the left or the ramp on the right. Press **C** or tap **Climb** by the ladder to go up or down. Drop through the square hatch to return to Main.
- To add access, build the upper landing first. Choose Stairs, Ramp or Ladder and tap a green arrow. It points uphill to the landing. Turn sets the preferred direction when several landings fit. A ramp needs a second clear square behind it. Open hatch adds a framed opening.
- Use Turn for a sloped panel and face its arrow away from the supporting edge. New hull starts with a keel. Add a helm and mast on the main level and fit engine pods next to beams. Leave a clear socket behind each propeller. The white dot shows the center of mass. Apply to board at the helm. Try Presets → Skiff or Raft for two complete designs. Undo and Redo step through the draft. Cancel leaves the flying ship unchanged.
- **CG height** measures the center of mass relative to Main. High loads make the ship lean farther into turns and take longer to settle. Move weight down if the readout turns red.
- Open **Designs** in the refit screen to save a complete draft under a name. Select a saved ship and preview it before applying. Saves stay in this browser on this device. They store the layout, not damage or position. Reset keeps saved designs.
- Impacts above 3 m/s damage the struck part. Hull damage adds drag, mast damage slows steering and engine damage cuts thrust. A part you placed in the Shipyard breaks away at zero health and falls. If the hull itself reaches zero, the ship falls out of the sky and comes back repaired, moored at the last dock you moored at. Open **Shipyard**, choose Repair all for free, then Apply. R restores the starter ship.
- Press M or tap the taskbar speaker to mute or restore wind noise. Enable reduced motion in your device settings to disable camera roll, landing dip and speed zoom. Press R to reset the scene and Escape to pause. Falling too far returns you to the ship.
- On touchscreens, drag to look, move with the left stick, and use the buttons on the right to jump, grapple, reel or take the helm. At the helm, a Moor / Cast off button shows when the ship can moor or is moored, and the stick's thrust or the Rise / Sink buttons also cast off.

## Development

Serve the root with `python3 -m http.server 4173 --bind 127.0.0.1` and open http://localhost:4173/. The static files are the release. No build or package install is needed to play.

Use Node 22+ and run `npm ci`, then `npm run check` for Biome and headless physics tests. Smoke test jumping, catching a fall, releasing and resetting before pushing. GitHub Pages publishes the root of main. Verify the public URL after deployment. Revert the offending commit to roll back.

- `src/sim.js` advances the world by one fixed tick using plain inputs and Three's vector math.
- `src/game.js` handles the browser, camera and drawing. The ship and sky are procedural meshes.
- `vendor/` contains Three.js 0.180.0 from its npm build and Outfit (variable WOFF2) from the upstream Outfit-Fonts repository, with licenses.

[Development plan](plans/20261214.md)

## Project docs

- [Playtest guide](PLAYTEST.md) — an ordered run through everything the ship can do.
- [Vision](docs/vision.md) — what we are building and what done looks like.
- [Architecture](docs/architecture.md) — the module map and the simulation/render split.
- [Development boundaries](docs/boundaries.md) — data contracts, concurrent ownership and the independent-clone scheme.
- [Physics and testing](docs/physics-and-testing.md) — determinism rules and how to run the checks.
- [Physics ADR](docs/adr/0001-physics-engine.md) — the staged Rapier decision and migration plan.
- [Git flow](docs/git-flow.md) — branches, worktrees, review and the rule that `main` is human-only.
