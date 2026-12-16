# Art Direction Brief: Open-Sky Skyship Game

Status: draft v0.2. Docs only, no assets produced. Owner: Creative Director.

Assumptions: This brief was first drafted from the CEO audit (vanilla JS + Three.js 0.180, no build step, GitHub Pages, modular hull and block shipbuilding, procedural terrain, ruins, sky and wind, grapple traversal). Colors were later checked against `src/` (section 12). Budgets, materials and shader support still need Chief Architect and Lead Engineer confirmation.

## 1. Goal

Give the game a visual identity that is recognizably its own, readable at a glance on a browser canvas, and cheap enough to render procedurally. The art must support three player experiences: building a ship, sailing it through wind, and swinging or climbing around ruins and floating terrain.

## 2. Legal and originality guardrails

These apply to every contributor, human or agent.

- Do not use, trace, recolor, or "inspire from" any specific Worlds Adrift or Lost Skies asset, logo, UI layout, ship silhouette, island shape, or color script.
- Do not use the names "Worlds Adrift", "Lost Skies", "Bossa", or their in-game terms for our content.
- Genre conventions are free to use: floating islands, airships, sails, wind. The specific combination of shapes, palette, and motifs below is what makes the identity ours.
- Reference-gathering is allowed for study only. Reference images are never stored in the repo or used as texture input.
- Every external asset (font, texture, sound, model) needs a license entry in `plans/asset-provenance.md` (see section 9) before it is committed. Default to CC0 or self-made.
- If a design choice feels close to a competitor, change it and note the change in the provenance log.

## 3. Identity pillars

1. **Weathered craft.** Ships look repaired, patched, and lived in. Mismatched panels are a feature because the player builds from modular blocks.
2. **Readable wind.** Wind is the core mechanic, so the visual language carries it: sail billow, pennants, ribbon streaks, cloud shear.
3. **Quiet vastness.** Large calm space with small bright points of interest (lanterns, ruin lights, other ships).
4. **Chunky and legible.** Shapes read at 20 px. Low-poly, flat-shaded, with few textures. This suits Three.js on the web and the block-based building.

## 4. Visual style

**Rendering approach:** low-poly flat or lightly faceted shading, one directional sun plus hemisphere fill, and soft atmospheric depth fog. Few or no image textures. Surface variety comes from vertex colors and small procedural noise, which keeps the repo asset-light and avoids licensing risk.

**Shape language**
- Ships: wide, low hulls with a pronounced keel and upswept bow. Sail panels are simple quads or lateral-sail shapes that billow with wind. Hull blocks have beveled edges so the modular seams read as plank joints.
- Terrain: terraced, stacked-slab floating rocks with hanging roots and moss. Avoid the teardrop floating-island silhouette. Prefer broad shelves and layered strata with rope and chain bridges.
- Ruins: tall, thin spires and ring-shaped arches. These are the main landmarks and the grapple targets. Today they are warm sand stone with teal patina and gold trim. A cyan inlay glow is a **proposal**, not current art (see section 12).

**Signature motif:** the **ring**. Ruin arches, ship compass rings, helm wheels, and the HUD wind dial all share a circular, notched ring shape. This is our recurring mark for UI, ruins, and the logo.

## 5. Color

The palette is authored as **time-of-day presets** (keyframes for the Phase 12 day cycle), not one fixed look (CEO ruling). Two presets are defined now:

- **Daylight** is the gameplay default today. Head of Product ruled that Milestone 1 depends on judging distance, docking speed and lift limits by eye, and the roadmap asks that the starter ship and its feel stay intact. It matches the current src/ colors.
- **Dusk** is the hero preset for marketing shots (CEO ruling). It is not active in gameplay until Phase 12.

The CEO and Head of Product rulings differ on dusk's role. This brief reconciles them as above: Daylight for play, Dusk for marketing, both as presets. Either can overrule.

### 5.0 Lighting-invariant tokens

These must stay legible in **every** preset, including Daylight, Dusk and future keyframes. They are never tinted or dimmed by the time-of-day grade and are checked against each preset's sky and fog colors.

- Bow heading marker
- Stern lantern
- Interactive cyan `#53FFD8` (placement preview, and ruin glow if approved)
- Invalid / danger `#FF5641`

Acceptance check for any new preset: each token keeps a contrast ratio of at least 3:1 against the sky and fog colors it sits in front of, at the distances where it must be read.

### 5a. Daylight baseline (matches `src/` today)

| Role | Hex | Use |
|---|---|---|
| Sun light | `#FFE7BB` | directional light |
| Sky fill | `#D5EDFF` | hemisphere sky |
| Ground bounce | `#FFDBC5` | hemisphere ground |
| Hull timber | `#814328` | wood blocks (existing oak) |
| Brass | `#FFBD58` | fittings, trim |
| Hull teal | `#156677` | panels, keel accents |
| Sail red | `#D43525` | sail panels |
| Sail orange | `#F65329` | sail panels |
| Sail canvas | `#FFE9BB` | sails, tintable by player |
| Interactive cyan | `#53FFD8` | see rule below |
| Invalid / danger | `#FF5641` | invalid placement, damage, warnings |

Terrain and environment tokens, taken from `src/sky.js`, `src/meadow.js` and `src/ruins.js`:

| Role | Hex | Source |
|---|---|---|
| Fog | `#E0EDF2` | `FogExp2` in `sky.js` |
| Island rock | `#85665B`, `#60515B`, `#926855`, `#564560` | `sky.js` |
| Island underside | `#2FA0AA`, `#287C81` | `sky.js` |
| Meadow grass | `#81B462`, `#94BF69`, `#6CA956`, `#B2C94E` | `sky.js`, `meadow.js` |
| Ruin stone | `#BFA782`, `#938A72`, `#D4BD97` | `ruins.js` |
| Ruin patina | `#26736C` | `ruins.js` |
| Ruin gold | `#FFB63E` | `ruins.js` |
| Pilot scarf | `#FF5535` | `pilot.js` |

**Cyan rule (decision: Head of Product):** cyan means "interactive or valid", and it is used for both the placement preview and the ruin glow. It is never used for decoration. Player-built hull parts do not use it except as transient valid-placement feedback.

**Code changes:** none from this brief. Changing colors in `src/` is a later stream after Milestone 1, with a before-and-after screenshot for review.

### 5b. Dusk preset (marketing hero; gameplay use from Phase 12)

Warm sky over cool depth.

| Role | Hex |
|---|---|
| Deep sky | `#1E2A4A` |
| Haze | `#E8B9A0` |
| Cloud light | `#F6E7D4` |
| Stone | `#6E7380` |
| Moss | `#5F7F4F` |

The interactive cyan stays `#53FFD8` at dusk (lighting-invariant, see 5.0). The earlier `#7FE3D0` is dropped.
## 6. Ship and character readability

- Every ship shows its direction at a distance with a bright bow marker and a stern lantern.
- Damage is shown by color and geometry (darkened panels, missing blocks, smoke particles), not by health bars alone.
- Player avatar: simple capsule-and-limb figure with a scarf or cord that streams in wind. The pilot already has an orange-red scarf (`#FF5535`). Make it stream in wind so it doubles as a wind indicator on foot. No detailed faces in the first phases.

## 7. UI and typography

- HUD is minimal and diegetic where possible: wind dial on the helm, altitude and speed on a ring gauge.
- Style: thin ring lines, warm off-white text, brass accents, flat fills.
- Font: use **Outfit**, already vendored at `vendor/Outfit.ttf` with `vendor/Outfit-LICENSE.txt` (SIL OFL 1.1). No new font is added. Any future font follows the same vendoring pattern plus a provenance entry.
- Contrast must meet WCAG AA for text on both sky and fog backgrounds.

## 8. Performance and feasibility constraints

To be confirmed with engineering:
- Budget: target a stable frame rate on mid-range laptop integrated GPUs. Per-ship budgets are in the table below (Chief Architect, `docs/boundaries.md`).
- No post-processing in v1 except cheap fog. Bloom for ruin glow is an optional later setting.
- Sail billow and wind ribbons should be driven by sim data on the CPU or a small vertex shader, with no extra render targets.
- Visual state must never feed back into the deterministic sim (`src/sim.js`). Rendering reads sim state only.

Architect guidance (accepted):
- Budgets below are **provisional** targets from the Architect's measured baseline. Art must fit inside them.

Measured baseline (Chief Architect):

| Craft | Parts | Triangles | Main draws | With shadow pass |
|---|---:|---:|---:|---:|
| Starter | 4 | 7,048 | 9 | 17 |
| Skiff | 23 | 5,449 | 25 | 50 |
| Raft | 37 | 7,993 | 39 | 78 |
| Lookout | 46 | 9,805 | 48 | 96 |

Provisional targets:
- Normal craft, up to 150 parts: at most 30,000 triangles, 24 main draws, 48 including shadows.
- Phase 14 stress craft, 500 parts: at most 100,000 triangles, 32 main draws, 64 including shadows.
- Structural blocks average at most 200 triangles. Helm and sail may exceed this as hero modules.

Implications for art: new block art is judged by triangle count first. Detail comes from vertex colors and silhouette, not extra geometry. Current ships already exceed the draw target for normal craft because each installed part clones its own mesh and material. The planned fix is `InstancedMesh` batching by geometry, material family and render mode, with instance matrices for transforms, instance colors for material and health tint, and `instanceId` mapped back to stable part IDs. Preview ghosts and unique animated modules stay separate. Instancing must not change blueprints, collision, part IDs or simulation order. That is an engineering stream, not an art task.
- Instancing repeated hull-block geometry is acceptable, but per-block damage and state visualization must still work (for example per-instance color or attribute data) and must read from sim state only, never write to it.
- Fonts are **vendored**, never loaded from a CDN, for availability, privacy and supply-chain control. This is the repo convention (CEO ruling). Provenance records source, license and SHA-256 checksum.
- Color constants cannot be aligned with `src/` until the repo is available to this workspace.

## 9. Provenance and process

- Keep `plans/asset-provenance.md` (owned by the CCO) listing every asset with source, license, author, and date.
- Palette and motif changes go through a short entry in the decisions log.
- Review gate: anything that adds an external asset needs review by someone other than the contributor. Vendored fonts follow the existing `vendor/` pattern and need no separate security review (CEO ruling).

## 10. Milestones for art

| When | Deliverable |
|---|---|
| Now (docs) | This brief, palette tokens, ring-motif sketch spec |
| With Phase 4 sail thrust | Sail billow and wind ribbon visuals, bow and stern markers |
| With first 2-browser voyage | Ship tint set, player scarf, readable remote-player ships |
| After the voyage milestone | Ruin glow pass, terrain strata pass, day/night study |

## 11. Open questions

1. ~~Working title?~~ Working wordmark is **Skylark**, provisional and pending Hector. Lockup is swappable (section 13).
2. ~~Dusk as permanent look?~~ Resolved: neither is permanent. Time-of-day presets, Daylight for play, Dusk for marketing (section 5).
3. ~~Align with in-repo colors?~~ Done in section 12 (read-only check).
4. ~~CDN or bundled font?~~ Resolved: vendored, Outfit (section 7).

## 12. Alignment with existing code (read-only check against the Product clone at commit `cb34ea3`)

Colors already in `src/blocks.js`, `src/game.js` and `src/hands.js`:
- Wood: oak `0x814328`, `0x684135`, `0x663725`. Matches the "Hull timber" token (`#8A5A3B`) closely enough to keep.
- Brass and gold: `0xffbd58`, `0xffcb54`, `0xe8a455`. Warmer and brighter than "Patch brass" (`#C9983F`). Adopt `#FFBD58` as the brass token.
- Teal-blue panels and keel: `0x156677`, `0x276679`, `0x18465a`. Already a hull accent. Add it to the palette as "Hull teal" (`#156677`).
- Sail reds and oranges: `0xd43525`, `0xf65329`, `0xffe9bb`. Add "Sail red" (`#D43525`) and "Sail orange" (`#F65329`) alongside canvas.
- Lighting: sun `0xffe7bb`, hemisphere sky `0xd5edff` over ground `0xffdbc5`. The scene is currently bright and warm-daylit, not dusk. Daylight is the gameplay default and Dusk a marketing and Phase 12 preset (section 5).

Resolved conflict: the valid-placement preview uses `0x53ffd8` (teal-cyan), which is nearly the ruin-glow color I reserved for ancient and interactable things. Either move the placement preview to a different hue, or accept the shared cyan as "interactable" language. Decision: shared, and cyan means "interactive or valid" (see 5a).

I did not edit any repo files. Name check: none of the names flagged in `sky-games-research.md` (Atlas, Sky Core, Shipmax, Founders, Haven) appear in this brief. Keep them out of UI text and future art docs.

Other color sources already in the repo: `style.css` defines `--ink #101828`, `--face #d0d2d2`, `--navy #08087e` and `--teal #006961` for UI. `src/airship.svg`, `src/meadow.svg` and `src/sunleaf.svg` use greens, teals and oranges (for example `#13a56b`, `#08706d`, `#f38f1c`, `#ff7346`). UI and illustration colors are not yet reconciled with the in-world palette. That is a follow-up after Milestone 1.

## 13. Naming and wordmark

Ruling (CEO): the working wordmark is **Skylark**, the name players see today ("Play Skylark" in the README and UI). "Most Excellent Adventure" is the repo and project codename. The final title is provisional and pending Hector. No other art is gated on it.

- The lockup is **swappable**. It is built from three independent parts: a wordmark (Outfit-based text), the ring mark, and an optional descriptor line. Replacing the wordmark text must not require redrawing the ring mark or the layout.
- Wordmark text lives in one place (a single SVG text or token) so a new title is a one-line change.
- Spacing, minimum size and clear space are defined relative to the ring mark's diameter, not to the letters.
- Must work in one color on light and dark backgrounds.
- Names flagged as to-avoid in `plans/sky-games-research.md` stay out of all UI text and art docs.
## 14. Render-layer invariant

Rendering and art are **read-only on simulation state**. Nothing in the render layer may write to or feed back into `src/sim.js`. Visual effects (damage color, billow, wind ribbons, time-of-day grading) read sim state and derive everything else locally. Per-block damage visualization with instancing must follow the same rule. The Chief Architect is recording this in `docs/boundaries.md`.
## 12b. Palette reconciliation (full scan of `src/` and `style.css`, base `bbb80fc`)

Files scanned for hex literals: `src/sky.js`, `meadow.js`, `ruins.js`, `ship.js`, `hull.js`, `blocks.js`, `pilot.js`, `wind.js`, `hands.js`, `game.js`, `style.css` and the three SVGs. `terrain.js` and `parts.js` contain no color literals.

Findings against the earlier ten tokens:

1. **Stone and moss tokens were wrong.** The world uses plum-brown island rock, teal undersides, bright meadow greens and warm sand ruin stone, not cool grey stone and muted moss. Section 5a now carries the real values. The old `#6E7380` and `#5F7F4F` remain only in the dusk preset, to be regraded when Phase 12 starts.
2. **Brass is not one color.** Code uses `#FFAD37` (ship), `#FFBD58` (blocks), `#FFBC5F` (pilot) and `#FFB63E` (ruins). All sit in one family. Keep `#FFBD58` as the token and treat the others as acceptable variants. No code change.
3. **Red collision.** Sail red (`#E63622` in `ship.js` and `wind.js`, `#D43525` in `blocks.js`) is close to the danger color (`#FF5641` placement invalid, `#CD471C` low health, `#A52B11` loose levels). Players could read a red sail as a warning. Recommendation after Milestone 1: keep danger red for UI and damage only, and move player-tintable sails toward orange or canvas by default.
4. **Cyan is already in the HUD.** The ready reticle uses `#66FFCE` (`style.css`) and the placement preview uses `#53FFD8` (`blocks.js`). They are nearly the same mint-cyan. Both fit the "interactive or valid" rule. Recommendation: consolidate on `#53FFD8` later.
5. **Hull colors in `hull.js`:** cruise `#12506A`, racing `#D84427`, light `#41B89A`. The light hull's mint-green is close to the cyan family. It should stay distinguishable from interactive cyan, for example by keeping it darker and less saturated. Racing red also falls under finding 3.
6. **Ruin glow does not exist yet.** `ruins.js` has no emissive or cyan. It uses patina `#26736C` and gold `#FFB63E`. Adding a cyan inlay is a design proposal that needs sign-off, since it changes the ruins' look.
7. **Stern lantern exists.** `ship.js` has a lamp (`#FFEB90`) and a point light (`#FFB05A`). The bow heading marker does not appear to exist.
8. **UI chrome is a separate system.** `style.css` is Windows-95-style grey with navy `#08087E` and teal `#006961`. It is a deliberate look. The art brief does not restyle it in Milestone 1.
9. **No shared palette module exists.** The Chief Architect confirms colors are embedded per file, with only `style.css` sharing UI tokens, and an interactable cyan also appears as `#56E7EB` in `airship.svg`. The tokens in this brief describe existing semantic families, not a canonical palette. A shared palette migration is separate work, after Milestone 1.
10. **Fog and sky are light and cool** (`#E0EDF2`, `#D5EDFF`). This shapes the Dusk preset, which must keep the lighting-invariant tokens readable against it.

No repo source files were changed.

Per docs/boundaries.md (Chief Architect, 3ffb847): meshes, materials, lighting, particles, camera state, visibility and frame rate cannot mutate or feed values back into src/sim.js. Any gameplay effect that depends on light or visibility must first become explicit headless simulation data, so day-cycle lighting and stealth-style mechanics need a sim-side representation before art can show them.
