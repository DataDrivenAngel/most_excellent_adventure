# Sky games research

[Development roadmap](20261214.md) · [Backlog](backlog.md)

**Purpose** — Record what earlier floating-island games did well and badly, so we can choose mechanics deliberately. We build original systems. We copy no code, assets, text, names or tuning values from these games.

Researched December 2026 from public store pages, press and fan sites. Fan wiki and forum claims are player reports, not developer statements.

## Sources

| Project | Owner and status | What it is | Licence and provenance |
| --- | --- | --- | --- |
| Worlds Adrift | Bossa Studios. Early access July 2017, shut down 26 July 2019 ([Wikipedia](https://en.wikipedia.org/wiki/Worlds_Adrift)) | Unity MMO sandbox on Improbable's SpatialOS | Proprietary. All game content belongs to Bossa. |
| Lost Skies | Bossa Studios with Humble Games. Early access April 2025, 1.0 on 17 September 2025 ([Gematsu](https://www.gematsu.com/2025/08/lost-skies-launches-september-17)) | Co-op survival for 1 to 6 players ([Gematsu](https://www.gematsu.com/games/lost-skies)) | Proprietary. |
| Worlds Adrift Reborn | Community, [GitHub](https://github.com/WAReborn/WorldsAdriftReborn) | BepInEx client mod, C++ SpatialOS SDK replacement, C# login and ENet game servers | MIT per the Revival credits. It patches Bossa's client and needs the original game files. |
| Worlds Adrift Revival | Fan project, [worldsadrift.live](https://worldsadrift.live/) | Hosted server built on Reborn. Says ships, flight, docking, crafting and salvage work. | States no connection to Bossa. Players download the game with their own Steam account. |

## Mechanics worth adapting

Each row names the idea, not an implementation. Our version must come from our own design and tests.

| Idea | Seen in | Our roadmap | Product view |
| --- | --- | --- | --- |
| Part placement and mass change handling, speed and fuel use. Crew position matters too. | Worlds Adrift ([Wikipedia](https://en.wikipedia.org/wiki/Worlds_Adrift)) | Phases 2, 3, 5. CG, thrust lever arms and damage already ship. | Our strongest overlap and our core loop. Keep it measurable. |
| One lift component with a fixed capacity, upgraded with found parts. Players report a base of about 1000 kg. | Worlds Adrift ([fan wiki](https://worldsadrift.fandom.com/wiki/Atlas_Sky_Core)) | Phase 2 lift module and lift budget | Adopt the rule "lift has a limit you can see". Pick our own numbers and our own name. |
| Free part placement. Balance durability, agility and firepower. | Lost Skies ([Steam](https://store.steampowered.com/app/1931180)) | Phase 1 grid builder | We already have it. Drop firepower for now. |
| Physics grapple, glider and wingsuit traversal | Both | Phase 7 grapple ships. No glider. | Defer the glider until after the two-browser voyage. |
| Salvage wrecks and learn blueprints in ruins | Both | Phase 10 | Keep it in Phase 10. |
| Player-made islands shared through an island creator | Both | Phase 13 | Keep it late, with server-side geometry checks. |
| Storm walls that gate regions | Worlds Adrift ([fan wiki](https://worldsadrift.fandom.com/wiki/Update_30)) | Phase 12 storm routes | Keep it in Phase 12. Announce danger with visible wind cues. |

Wind sailing with apparent wind, trim, reefing and tacking (Phase 4) is not described in either game's store or press text. It may be our clearest difference. Confirm this before we claim it publicly.

## Lessons to avoid

- **Hosting we cannot control.** Bossa said Worlds Adrift could not run without SpatialOS or be self-hosted ([Steam forum, Bossa staff](https://steamcommunity.com/app/322780/discussions/0/1644290458825780832/)). Keep our server a plain Node.js and `ws` process that anyone can run (Phase 8). Measure operating cost per session (Phase 14).
- **Losing progress.** Lost Skies players report losing items on death or when the game closes ([review](https://steamcommunity.com/app/1931180/reviews/), [forum](https://steamcommunity.com/app/1931180/discussions/0/599652366068752725/)). Phase 11 already requires that a restart preserves ship and cargo without duplicates. Keep that test.
- **No map.** The same forum thread asks for a map. Phase 10's navigation journal and a heading readout (Phase 3) cover this.
- **Empty islands.** One Steam reviewer calls the islands very empty. Make the few islands we have purposeful before we add more.
- **Grapple auto-lock that overrides aim.** A controller player reports locking onto targets far from the crosshair ([forum](https://steamcommunity.com/app/1931180/discussions/0/686365261725583974/)). Our `targeting.js` takes a ring only inside an 8 degree aim cone, with no hysteresis. Check that a target close to the crosshair always wins, including on touch.
- **Missing the shared world.** Some players say they miss Worlds Adrift's persistent MMO feel in a co-op game ([forum](https://steamcommunity.com/app/1931180/discussions/0/599650352796600693/)). Our Phases 9 to 13 aim at a small shared world. Prove two crews first.
- **Ambition without revenue.** Bossa says Lost Skies has made no money ([Massively OP](https://massivelyop.com/2026/09/02/bossa-studios-unveils-new-chaotic-co-op-game-while-admitting-lost-skies-has-not-made-any-money/)). Small playable steps protect us from the same cost curve.

## Provenance rules

1. Do not use code, decompiled code, protocol schemas or generated files from Worlds Adrift, Lost Skies or Worlds Adrift Reborn. Reborn's MIT code targets Bossa's client interfaces and has no use in a browser JavaScript game.
2. Do not use screenshots, models, textures, audio, lore text or wiki text from these games as source material.
3. Do not reuse their tuning numbers. Derive mass, lift and thrust from our own tests.
4. Avoid their terms in names and UI: Atlas, Sky Core, Shipmax, Founders, Haven, Worlds Adrift, Lost Skies. A repository search on 14 December 2026 found none of these.
5. Record the source and licence of any external code or asset in the commit that adds it, as `vendor/` does for Three.js and Outfit.

## Open questions for the owner

- The repository has no `LICENSE` file. Choose one before outside contributions arrive.
- Phase 0 asks for the Breakout source revision. Record Breakout's licence in the same note, even though both repositories have the same owner.
