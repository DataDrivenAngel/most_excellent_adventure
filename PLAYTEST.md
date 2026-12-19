# Playtest guide

A short, ordered run through everything the ship can now do. It is written for
Hector to judge the feel by playing, not to prove the code compiles. Work down
the list in order: each step builds on the one before.

The controls below are the real keys from `src/game.js`. A feature is done when
it is fun here, not when its tests pass.

## Start

Serve the repository root and open it in a WebGL 2 browser:

```
python3 -m http.server 4173 --bind 127.0.0.1
```

Open http://localhost:4173/. You begin standing on the deck of the starter ship.

## Controls at a glance

| Key | On foot | At the helm |
|---|---|---|
| W A S D | Move | Thrust forward/reverse, steer |
| Shift | Sprint on a deck or an island (hold) | — |
| Space | Jump, air jump, or let go of the rope | Climb |
| Right click / F | Grapple, switch to a new target, or let go | — |
| Left click | With free mouse look on: reel in while on a rope (hold) | — |
| Q / E | Reel in / pay out the rope | Descend (Q) |
| E | Take the helm (on deck, untethered) | Leave the helm |
| C | Climb a ladder or pull up a deck ledge | — |
| G | — | Moor / cast off at a dock or an island's shore (thrust or lift also casts off) |
| H | Repair the part under the reticle while moored at a dock | Repair the part under the reticle while moored at a dock |
| `[` / `]` | — | Sail trim down / up |
| T | — | Reef: full -> half -> storm -> full |
| `-` / `=` | — | Altitude hold down / up 5 m |
| 0 | — | Altitude hold off |
| V | Switch third / first person | — |
| B | Open the Shipyard (build and refit) | Open the Shipyard |
| R | Reset the scene | Reset the scene |
| M | Mute / restore wind noise | Mute / restore wind noise |
| Escape | Pause / release the cursor | Pause |

Mouse: drag to orbit. Left click the scene for free mouse look. Right click
grapples with or without free mouse look. With free mouse look on, left click
reels in while on a rope; without it, a left click turns free mouse look on.
Clicking a ring marker with the mouse acts like clicking the scene behind it;
only a touch or pen tap grapples the marker's ring, and a key press on a
marker does nothing.
On a touchscreen, use the left stick to move and the buttons on the right.

The grapple works as a toggle: a press grapples and the next press lets go. A
Hold mode (the rope lasts while the button is held) is built but has no setting
on screen yet.

## 1. Move and traverse

- **W A S D** to walk the deck, **Space** to jump. Press **Space** again at the
  top of a jump for a second jump. Look for: the double jump only fires once in
  the air and resets when you land on the deck or an island.
- Hold **Shift** while you walk. Look for: a faster run on the deck and on an
  island, the same speed relative to a moving deck, and a jump out of a sprint
  that carries the speed. Shift does nothing in the air or on a rope. There is
  no stamina.
- Walk to the right rail and jump across to the small green-topped island. Look
  for: landing restores the air jump.
- **V** switches between third and first person. Look for: the camera pulls in
  behind the character and does not clip through the hull.

## 2. Grapple and swing

- Aim at a ship spar or a green-topped island within 24 m. **Right click** (or
  press **F**) when the reticle turns ready. Look for: a small dark blue hook
  shoots from your hand to the target with the grapple cord flying out behind
  it, lands in under a fifth of a second, and the cord then hangs as before
  while you swing from it.
- A grapple ring is picked only while the reticle is on it (within 8 degrees).
  Look for: aiming beside a ring grapples the surface you aim at, not the ring.
- With free mouse look on, **hold left click** (or **Q**) to reel in; **E**
  pays out. Look for: the footer shows **Left click / Q** only while free mouse
  look is on.
- Steer across the rope with **W A S D**, on an island anchor and on a ring of
  a coasting ship. Look for: steering adds a gentle swing, not a launch; a long
  pump settles instead of growing without end; forward and aft feel the same
  on a moving ship.
- Touch: on a rope, aim at a new target. Look for: the grapple button reads
  **Switch**, and **Release** when aimed at nothing.
- While on a rope, aim at a different target and right click. Look for: the
  rope moves straight to the new target with no release in between. The footer
  says **Switch**. Right click while aiming at nothing (or the same anchor) lets
  go; the footer says **Release**.
- Watch the hook in a browser (no test can judge how it looks): a short shot
  (2 to 3 m) and a long shot (near 24 m), each in first and third person (**V**).
  Look for: the hook leaves the glove (first person) or the hand (third
  person), the grapple cord stays tied to it in flight, and it lands on the
  target and stays there. Judge whether the step from the taut cord in flight
  to its settled sag reads as one motion. Switch to a new target while the hook
  is still in the air. Look for: the hook flies again from the hand to the new
  target. Grapple a ring on the ship while it moves. Look for: the hook lands on the
  ring and stays on it.
- Let go with **Space**, **F** or right click. Look for: you keep your momentum.
- Jump, air jump, grapple, then let go. Look for: one more air jump is
  available after each grapple, and only one.

## 3. Climb ladders and ledges

- Board the two-level preset (open **B -> Presets -> Lookout** and apply, or
  build a raised deck). Stand by a ladder and press **C**. Look for: the
  character climbs up or down the rungs.
- Jump up against the edge of a higher deck tile and press **C**. Look for: the
  character grabs the lip and pulls up onto the tile (the ledge climb), distinct
  from the ladder.

## 4. Build: metal, lift pods and cargo

Press **B** on deck to open the Shipyard, then the **Build** tab.

- **Metal panel.** Set the material selector beside the piece picker to
  **Metal**, choose **Sloped panel**, and tap a green **+** on the grid. Turn the
  slope to face away from the supporting edge. Look for: the panel reads a higher
  mass than wood, and it renders as shiny steel.
- **Lift pods.** Choose **Lift pod** or **Light lift pod** and place it on a deck
  edge. Look for: the remaining-lift readout changes. It reads
  `Lift ... kN - Load ... kN - Spare ... kN`, and turns red as `Over by ... kN`
  when the pods cannot hold the ship.
- **Cargo crate.** Choose **Cargo crate**. A **Crate contents** panel appears;
  set a quantity of Ore, Timber or Water, then place the crate. Look for: the
  load in the lift readout rises as you add cargo, and a bad or blank quantity
  snaps back to a whole number.

Apply to keep the changes, Cancel to discard them.

## 5. Fly: lift, descent and energy

- Take the helm with **E** (stand untethered on deck first). **W / S** thrust,
  **A / D** steer, **Space** climbs and **Q** descends. Look for: the ship answers
  the helm; the HUD line shows speed, heading and vertical speed.
- **Altitude hold:** press **=** to raise the hold altitude and **-** to lower
  it, in 5 m steps from where the ship is. Look for: the HUD reads `hold 5 m` (or
  the set height) and the ship settles toward it hands-off. The flight band is
  -12 m to 12 m, so the hold stops at 12 m.
- **Override the hold:** with a hold set, hold **Space** or **Q**. Look for: the
  HUD reads `hold manual` and the ship climbs or sinks at the normal rate, past
  the old hold height. Let go and look for: the HUD shows the new height and the
  ship stays there instead of returning. Press **0** and look for `hold off`.
  A **=** or **-** pressed while Space or Q is still held is replaced by the
  hand-flown altitude on the next tick, so press it after letting go.
- **Energy:** fit a **Power store**, a **Fuel tank** and a **Generator** in the
  Shipyard, then fly. Look for: the **Power** and **Fuel** gauges at the top left
  appear, Power drops as you thrust, and the generator burns Fuel to recharge it.
  With an empty store the engines go dead.
- Overload the lift (heavy cargo, too few pods) and look for: the ship sinks and
  neither the climb command nor an altitude hold can stop it.

## 6. Sail: wind, trim, reef and leeway

A steady breeze blows across the range, so the sail is live at the helm with the
engines idle.

- **Windsock:** watch the yellow sock on the mast. It shows the apparent wind at
  the mast. Look for: moored, it points downwind and stretches with the wind
  strength. It keeps pointing downwind as the ship turns. Two small effects may
  be hard to see at sailing speed: running downwind it hangs about 5% limper,
  and beating it swings about 3 degrees further aft.
- **Downwind run:** steer so the bow points the way the sock points, then ease
  the sheet with **]**. Look for: the ship accelerates most when running dead
  downwind.
- **Trim and reef:** nudge the sail with **[** / **]** and cycle the reef with
  **T** (full -> half -> storm -> full). Look for: the HUD `trim` and `reef`
  values change and the drive responds.
- **Leeway and the buoy:** turn across the wind onto a beam reach. Look for: the
  HUD `leeway` shows a sideways drift angle, and `VMG` shows the speed made good
  toward the red buoy (positive closes on it). The buoy is a red and white
  banded float with a thin staff, a red ball on top and a pale gold balloon
  holding it up. Fit a **Fin** in the Shipyard and look for: less leeway for the
  same reach.

## 7. Dock and moor

- **Leave the dock:** the game starts moored at the home dock. Take the helm
  (**E**). Look for: the guide reads **G · Cast off (or throttle up)**. On touch
  it reads **Throttle up to cast off**, and a **Cast off** button shows above the
  action pad. Press **G**, or give thrust (**W** / **S**) or lift (**Space** /
  **Q**). Look for: the status no longer reads **Moored** and the ship flies.
  Steering with **A** / **D** alone keeps the ship moored. On touch the stick
  has two axes: any drag with real up or down travel is thrust and casts off.
- **Return to a dock:** sail slowly up to a dock (one sits east of the practice
  island). Look for: within about three dock radii (12 m) the guide says why a
  moor would fail: **Too fast to moor · S brakes** (touch: **pull back to
  brake**), **Too high to moor**, **Too low to moor** or **Closer to moor**.
  Hold **S** (or pull the touch stick back) to brake below 3 m/s. Pressing **G** while too fast does nothing; a
  fast approach costs health only if the hull touches the dock point (see
  **Dock strike** below). When the moor would succeed it reads
  **G · Moor**, and on touch a **Moor** button shows. Press **G** (or the
  button). Look for: the status reads **Moored** and the ship holds its berth
  against the wind. Keys still held from the approach do not cast off: the
  guide reads **G · Cast off** (touch: **Let go, then throttle up to cast
  off**) until you let go, then throttle casts off again. While you sail out
  of the berth you just left, the guide gives no reason a moor would fail
  until you are about half a second clear of that dock's berth circle;
  **G · Moor** still shows if you slow down inside it. Turn back toward
  that dock and the reasons show again (for example **Too fast to moor**).
- **Find a dock:** look for a small glowing lamp on the ground of the island
  next to each dock, and a thin gold berth circle in the air that marks where
  to stop. No pole stands on the island. Look for: while moored, the berth
  circle is gone and a sagging rope runs from the hull down to a small dark
  anchor on the island's top, 1 m inside the edge at the point nearest the
  ship. Its shank tilts with the ground, so both its ends rest on it; the rope
  and the anchor disappear the moment you cast off.
- **Build while moored:** with the ship moored at a dock, press **B**. Look
  for: the Shipyard opens even though you are not standing on deck, because the
  mooring holds the ship. Repair and the Shipyard need a dock: moored at a
  shore, **B** opens the Shipyard only from the deck and **H** repairs nothing.
- Press **G** again to cast off, then sail to the **destination dock** east of
  the far island (around x 30, z 6) and moor there. Look for: a clean run across
  open air using the buoy VMG readout to track your progress.
- **Too fast:** come into a dock above 3 m/s and press **G** several times.
  Look for: the ship does not moor and takes no damage from the key presses.
- **Moor at a shore:** away from the docks, slow below 3 m/s with the hull
  alongside an island's edge (within about 6 m of the rim, a hull's width) and
  no more than 4 m above or below its top. The practice island next to the
  spawn dock works: drift a few metres sideways out of the dock's berth
  circle, along the island's edge. Look for: the guide reads **G · Moor at
  the shore** (touch: **Moor at the shore**). Press **G**. Look for: the ship
  holds against the wind, and a rope runs from the nearest rail to an anchor
  lying on the ground 1 m inside the edge. The rope stays above the ground up
  to the anchor, where it rests, and bends over the edge when the ship lies
  low, even below the island's top. There is no pole or berth circle there, and
  the trial clock stops without a result. Cast off (G or throttle): the
  anchor goes with the rope, and no trial starts until you leave a dock.
- **Check in a browser (the headless tests cannot):** the anchor reads as an
  anchor and its crown points away from the ship; on a slope the shank tilts
  with the ground (up to about 46 degrees at the steepest berths) and both its
  ends rest on it, within 0.04 m (its middle can bridge a dip by up to
  0.07 m); the stock and the flukes do not roll, so on a slope across the
  shank one end of the stock or one fluke tip can sit up to 0.2 m in or above
  the ground; the rope meets the anchor's ring end; the lamp is easy to spot
  from the berth and across the island; no rope shows inside the rock when the
  hull lies below the top. Then check these five:
  1. At the start, moored at the home dock (dock 0), look at the anchor and
     the lamp.
  2. Press **G** to cast off. Look for: the rope and the anchor go.
  3. Moor at a shore of the large island that the destination dock belongs to
     (island 3, centred near x 30, z 26), away from the dock. Look for: no
     part of the anchor's crown sunk into the ground.
  4. Moor at the destination dock (dock 1) well off the centre of its berth
     circle. Look for: no part of the anchor's crown floating above the
     ground.
  5. Press **H**, then **B**, moored at a dock and then at a shore. Look for:
     at the dock, **H** repairs and **B** opens the Shipyard; at the shore,
     **H** repairs nothing and **B** opens the Shipyard only from the deck.

  Known limits: the anchor is not dropped (it appears when you moor), neither
  the anchor nor the lamp has a collider, and the lamp sits on the ground, its
  lowest corner on it, so at the destination dock its opposite corner is
  about 0.17 m into the slope.
- **No shore over a top:** hover a few metres over an island's top, away from
  the docks, slow. Look for: no **G · Moor at the shore**; the guide reads
  **Closer to moor** only near a dock. Fly out until the ship's middle is past
  the edge: the shore is offered again.
- **Dock strike:** fly through a dock point fast, without pressing **G**. Look
  for: one strike on the part that hit it. The contact guide reads "Dock
  contact", then the part's name and its health ("lost" if it broke away). Fly
  past with the dock beside an engine: the engine takes the strike. A harder hit
  later in the same pass can lower that part's health again; that is still one
  strike. Staying in contact or brushing the dock again before you leave its
  berth adds no more damage unless it is harder than the first. Casting off from
  a berth and leaving under full power takes none, also when you moored with
  **W** held, let go and then throttled out. (The strike point is the dock point
  itself, a 1 m sensor; the lamp and the anchor have no collider.)

## 8. Damage, repair and breakaway

- Fly or sail the hull into a cliff above about 3 m/s. Look for: the struck part
  takes damage. Hull damage adds drag, mast damage slows steering, engine damage
  cuts thrust. The contact guide reads "Island contact", then the part's name
  and its health after the strike.
- **Per-part health:** open **B -> Build** and hover the grid. Look for: each
  placed part shows its own health percentage.
- **Repair:** open **B -> Shipyard**, choose **Repair all** (free) and Apply, or
  press **R** to restore the starter ship. Look for: health returns to 100%.
- **Breakaway:** keep ramming a placed part (not the fixed core) until its health
  reaches zero. Look for: the section detaches and falls away as a tumbling box
  that keeps the hull's speed, and a rope anchored to that part releases so you
  fly free rather than staying tied to a vanished point. The contact guide reads
  `lost` for that part, for example `Island contact · Deck lost`. A piece that
  falls onto an island lies flat on the ground and disappears about 20 s after
  it broke off. A piece that falls past every island disappears once it is
  well below the lowest island. Debris passes through the ship and the player
  and does no damage; that is intended.
- **Helm loss:** on a custom hull, break the helm tile while at the helm. Look
  for: you leave the helm and stand on the nearest dock's island, near the dock,
  and you stay there and can walk. The ship carries on without you. Walk off
  the island's edge: you fall, then stand again on the landing of the dock
  nearest your ship.
- **Hull lost:** ram the practice island again and again until the hull reaches
  0%. Look for: the guide reads "Hull lost · sinking", you are put off the helm
  and cannot take it, and thrust, steering, lift, trim and reef do nothing. The
  ship falls out of the sky and you ride it down on the deck; jump or grapple
  off if you want to. A few seconds later the ship is back in the berth of the
  last dock you moored at (a shore berth does not count), moored, with every
  part at 100%. The guide reads "Recovered at the dock · ship repaired" for
  3 s. You are not at the helm, and
  keys held through the fall do not cast off. Take the helm (**E**) and throttle
  up, or press **G**, to fly off and do it again: it works every time. The
  return to the dock is a stopgap.

## Known limits

- **Mooring rope on rough ground:** the rope bends over the island's edge and
  keeps just above the ground, but it is drawn as ten straight pieces, so over
  a ridge of the island's top one piece can dip up to about 5 cm into it. A
  hull whose every rail point is tucked under the island's edge would still
  draw its rope through the rock; no tested berth does that. That is expected
  for now.
- **Hints after a shore cast-off:** leaving a shore berth, the guide reads
  **Too fast to moor** as soon as you pass 3 m/s. Only a dock berth holds the
  hints back while you leave.
- **Shore berth beside a dock:** a shore berth opens no dock contact episode,
  so casting off from a shore just outside a dock's berth and sailing out
  through the dock can strike it and cost health. That is expected for now.
- **Grapple pull before the hook lands:** the grapple rope pulls from the
  moment you grapple, up to about a quarter of a second before the hook is
  seen to land. The hook's flight is drawn only; the sim ties the grapple rope
  at once, and a slow frame steps up to 0.1 s before the shot is drawn.

## When something feels wrong

Note the step, the keys you pressed and what you expected. Sailing feel (leeway
on a reach, running dead downwind), lift and descent feel, and the in-browser
builder rendering are the parts most worth a careful human judgement.
