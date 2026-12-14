# Most Excellent Adventure

[Play Skylark](https://datadrivenangel.github.io/most_excellent_adventure/) in a WebGL 2 browser. This single-player test range runs entirely on the client.

- Move with WASD and jump with Space. Press Space again in the air for one extra jump. Try jumping from the right rail to the small green-topped island. Landing on the deck or any of the four green-topped islands restores your extra jump. Drag to orbit your character. Press V to switch between third and first person. Click the scene for free mouse look, then click again to toggle the grapple. Escape releases the cursor.
- Aim at the ship or a green-topped island within 24 m. Press F when the dot turns mint to grapple that surface. Otherwise F targets the highlighted spar. Click a ring directly to attach or switch sides mid-swing. Use Q to reel in or E to pay out. Steer across the rope with WASD to build speed. Press F to release and carry your momentum into the next jump. Try stepping off the rail before catching yourself.
- Explore three larger islands with rolling ridges and irregular cliffs beyond the practice island. Look for a pair of old watch stations with brass diamonds. Walk close to read their inscriptions. Press E while standing untethered on deck to take the helm. W/S thrust forward or reverse, A/D steer, Space climbs and Q descends. Press E again to walk on the coasting ship.
- The ship collides with the four green-topped islands. Approach slowly, reverse away from cliffs or climb over them. Distant islands remain scenery.
- At the helm, try flying through three golden rings. Follow the turn and altitude hints above the ship. The course is optional and starts over on reset.
- Press M to mute or restore wind noise. Enable reduced motion in your device settings to disable camera roll, landing dip and speed zoom. Press R to reset the scene and Escape to pause. Falling too far returns you to the ship.
- On touchscreens, drag to look, move with the left stick, and use the buttons on the right to jump, grapple, reel or fly.

## Development

Serve the root with `python3 -m http.server 4173` and open http://localhost:4173/. The static files are the release. No build or package install is needed to play.

Use Node 22+ and run `npm ci`, then `npm run check` for Biome and headless physics tests. Smoke test jumping, catching a fall, releasing and resetting before pushing. GitHub Pages publishes the root of main. Verify the public URL after deployment. Revert the offending commit to roll back.

- `src/sim.js` advances the world by one fixed tick using plain inputs and Three's vector math.
- `src/game.js` handles the browser, camera and drawing. The ship and sky are procedural meshes.
- `vendor/` contains Three.js 0.180.0 from its npm build and Outfit from Google Fonts, with licenses.

[Development plan](plans/20261214.md)
