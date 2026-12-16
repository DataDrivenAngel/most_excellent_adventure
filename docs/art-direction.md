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
- Every external asset (font, texture, sound, model) needs a license entry in `ASSET_PROVENANCE` (see section 9) before it is committed. Default to CC0 or self-made.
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
- Ruins: tall, thin spires and ring-shaped arches with glowing inlay lines. These are the main landmarks and the grapple targets.

**Signature motif:** the **ring**. Ruin arches, ship compass rings, helm wheels, and the HUD wind dial all share a circular, notched ring shape. This is our recurring mark for UI, ruins, and the logo.

## 5. Color

Baseline is the **current bright daylight look** (decision: Head of Product). Milestone 1 depends on players judging distance, docking speed and lift limits by eye, and the roadmap asks that the starter ship and its feel stay intact. The dusk palette is kept as a Phase 12 time-of-day variant.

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

Terrain tokens (moss, stone) are not yet checked against `src/`. They stay provisional.

**Cyan rule (decision: Head of Product):** cyan means "interactive or valid", and it is used for both the placement preview and the ruin glow. It is never used for decoration. Player-built hull parts do not use it except as transient valid-placement feedback.

**Code changes:** none from this brief. Changing colors in `src/` is a later stream after Milestone 1, with a before-and-after screenshot for review.

### 5b. Dusk variant (deferred to Phase 12 day cycle)

Warm sky over cool depth. Not active, not a change of direction.

| Role | Hex |
|---|---|
| Deep sky | `#1E2A4A` |
| Haze | `#E8B9A0` |
| Cloud light | `#F6E7D4` |
| Stone | `#6E7380` |
| Moss | `#5F7F4F` |

Ruin glow reads as `#7FE3D0` at dusk, the same cyan meaning at lower brightness.
## 6. Ship and character readability

- Every ship shows its direction at a distance with a bright bow marker and a stern lantern.
- Damage is shown by color and geometry (darkened panels, missing blocks, smoke particles), not by health bars alone.
- Player avatar: simple capsule-and-limb figure with a scarf or cord that streams in wind. The scarf doubles as a wind indicator on foot. No detailed faces in the first phases.

## 7. UI and typography

- HUD is minimal and diegetic where possible: wind dial on the helm, altitude and speed on a ring gauge.
- Style: thin ring lines, warm off-white text, brass accents, flat fills.
- Font: choose an OFL-licensed typeface (candidates to evaluate: Barlow, Spectral, Cormorant). Provenance entry required. Final pick is a decision for the Head of Product and me together.
- Contrast must meet WCAG AA for text on both sky and fog backgrounds.

## 8. Performance and feasibility constraints

To be confirmed with engineering:
- Budget: target a stable frame rate on mid-range laptop integrated GPUs. Propose a per-ship cap on triangles and draw calls, using instancing for repeated hull blocks.
- No post-processing in v1 except cheap fog. Bloom for ruin glow is an optional later setting.
- Sail billow and wind ribbons should be driven by sim data on the CPU or a small vertex shader, with no extra render targets.
- Visual state must never feed back into the deterministic sim (`src/sim.js`). Rendering reads sim state only.

Architect guidance (accepted):
- All triangle and draw-call budgets above are **provisional**. Baseline them on representative low-, mid-, and high-complexity ships before fixing limits.
- Instancing repeated hull-block geometry is acceptable, but per-block damage and state visualization must still work (for example per-instance color or attribute data) and must read from sim state only, never write to it.
- Fonts are **bundled**, not loaded from a CDN, for availability, privacy, and supply-chain control. Provenance records font version, source, license, and checksum.
- Color constants cannot be aligned with `src/` until the repo is available to this workspace.

## 9. Provenance and process

- Create `docs/asset-provenance.md` (CCO to own; file not yet created) listing every asset with source, license, author, and date.
- Palette and motif changes go through a short entry in the decisions log.
- Review gate: anything that adds an external asset needs review by someone other than the contributor, with the Security Director consulted for third-party font or CDN loading.

## 10. Milestones for art

| When | Deliverable |
|---|---|
| Now (docs) | This brief, palette tokens, ring-motif sketch spec |
| With Phase 4 sail thrust | Sail billow and wind ribbon visuals, bow and stern markers |
| With first 2-browser voyage | Ship tint set, player scarf, readable remote-player ships |
| After the voyage milestone | Ruin glow pass, terrain strata pass, day/night study |

## 11. Open questions

1. What is the game's working title? The logo and wordmark depend on it.
2. ~~Dusk as permanent look?~~ Resolved (Head of Product): bright daylight is the baseline, dusk is a Phase 12 variant. CEO or Hector may overrule.
3. ~~Align with in-repo colors?~~ Done in section 12 (read-only check).
4. ~~CDN or bundled font?~~ Resolved: bundle an OFL font (Chief Architect). Security Director may still review the final choice.

## 12. Alignment with existing code (read-only check against the Product clone at commit `cb34ea3`)

Colors already in `src/blocks.js`, `src/game.js` and `src/hands.js`:
- Wood: oak `0x814328`, `0x684135`, `0x663725`. Matches the "Hull timber" token (`#8A5A3B`) closely enough to keep.
- Brass and gold: `0xffbd58`, `0xffcb54`, `0xe8a455`. Warmer and brighter than "Patch brass" (`#C9983F`). Adopt `#FFBD58` as the brass token.
- Teal-blue panels and keel: `0x156677`, `0x276679`, `0x18465a`. Already a hull accent. Add it to the palette as "Hull teal" (`#156677`).
- Sail reds and oranges: `0xd43525`, `0xf65329`, `0xffe9bb`. Add "Sail red" (`#D43525`) and "Sail orange" (`#F65329`) alongside canvas.
- Lighting: sun `0xffe7bb`, hemisphere sky `0xd5edff` over ground `0xffdbc5`. The scene is currently bright and warm-daylit, not dusk. Decision: keep daylight as the baseline. Dusk moves to section 5b as a Phase 12 variant.

Resolved conflict: the valid-placement preview uses `0x53ffd8` (teal-cyan), which is nearly the ruin-glow color I reserved for ancient and interactable things. Either move the placement preview to a different hue, or accept the shared cyan as "interactable" language. Decision: shared, and cyan means "interactive or valid" (see 5a).

I did not edit any repo files. Name check: none of the names flagged in `sky-games-research.md` (Atlas, Sky Core, Shipmax, Founders, Haven) appear in this brief. Keep them out of UI text and future art docs.
