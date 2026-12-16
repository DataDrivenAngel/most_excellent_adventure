# Asset provenance

Every external or third-party asset in this repo has an entry here before it is committed. Default to CC0, SIL OFL or self-made. Reference images used for study are never stored in the repo.

Fields: file, what it is, source, license, version, SHA-256, added in commit, reviewed by.

## Third-party assets

| File | What | Source | License | Version | SHA-256 | Added |
|---|---|---|---|---|---|---|
| `vendor/Outfit.ttf` | UI typeface | Outfit Project Authors, https://github.com/Outfitio/Outfit-Fonts (fetched from Google Fonts per CEO audit) | SIL OFL 1.1, `vendor/Outfit-LICENSE.txt` | not recorded in file | `FC7287273E66929776E2BA54F144FE699080BEC29F61BF649D70D871468AEADE` | `6120711` |
| `vendor/three.module.min.js` | Three.js ES module | https://github.com/mrdoob/three.js | MIT, `vendor/Three-LICENSE.txt` | 0.180.0 per `package.json` | `E2B5EE6BCCD38FD6D8A2428546B83C5F2426D84B152EF82BE8055556E3B40EB6` | `6120711` |
| `vendor/three.core.min.js` | Three.js core | same | MIT | 0.180.0 per `package.json` | `61BA0DF005B05991361D040D8FF670E1AADFD0CE7AEEBD1FDB0725957A8957DE` | `6120711` |

## Project-made assets (author recorded as repo owner, to be confirmed)

| File | What | Status |
|---|---|---|
| `src/airship.svg`, `src/meadow.svg`, `src/sunleaf.svg` | Illustrations | Origin not documented in the repo. Repo owner to confirm they are original. |
| Procedural meshes in `src/blocks.js` | Ship and part geometry | Generated in code, original. |

## Rules

- No Worlds Adrift or Lost Skies assets, logos, names or derived shapes.
- A new entry needs a reviewer other than the contributor.
- Fonts and libraries are vendored, never loaded from a CDN.
- Record the SHA-256 with `Get-FileHash <file> -Algorithm SHA256` (PowerShell) or `shasum -a 256 <file>`.

## Open items

- Confirm the origin and license of the three SVG files.
- Record the exact Outfit release version the file came from.
