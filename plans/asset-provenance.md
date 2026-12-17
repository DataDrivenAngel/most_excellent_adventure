# Asset provenance

Source, version, license and SHA-256 for every third-party or owner-supplied
asset vendored in this repo. Owned by the CCO (Records); the art brief and the
doc-ownership table name this file as the single provenance log. Do not fork a
second copy under `docs/`.

Checksums below were computed from the files at dev tip `d4377bb`. Update the
row and the checksum whenever an asset file changes.

## Vendoring rules

- **Vendor, don't hotlink.** Third-party assets are committed under `vendor/`
  (or beside their use) and served from this repo. No runtime CDN or external
  fetch, so the build is reproducible and offline-capable.
- **Keep the license with the asset.** Each third-party asset ships its license
  text in the repo (`vendor/Outfit-LICENSE.txt`, `vendor/Three-LICENSE.txt`),
  and this log records the SPDX license and a checksum.
- **Reserved Font Name (OFL).** The Outfit license reserves the name "Outfit".
  Any modified or subset build must be renamed and must not use the reserved
  name; the vendored file is the unmodified upstream build, so the name stands.
- **Owner-supplied art needs a recorded license.** Any image added to the repo
  must have its author and license recorded here before a public deploy; assets
  of unconfirmed origin are replaced or removed.

## Fonts

### Outfit (variable)

| Field | Value |
| --- | --- |
| Files | `vendor/Outfit.woff2`, `vendor/Outfit-LICENSE.txt` |
| Typeface | Outfit (variable weight axis) |
| Upstream | `fonts/variable/Outfit[wght].woff2` at commit `902773808eb372f70fb34e8946dd1ffe604efc79` on `Outfitio/Outfit-Fonts` `main` (now archived) |
| License | SIL Open Font License 1.1 (`vendor/Outfit-LICENSE.txt`), notice "Copyright 2021 The Outfit Project Authors" |
| SHA-256 `Outfit.woff2` | `D7340C446921781ADFCF7C8FBFFAB32867904CAA14CF6170533F5A58E2051E1B` |
| SHA-256 `Outfit-LICENSE.txt` | `C676351BF8576B9ABA743CD5EAA8C0E7EE0D51F805D720447B4DF4DDB6A2E416` |

Notes:
- The vendored file is the ~59%-smaller variable WOFF2 (45,064 bytes, `wOF2`
  magic), from the same upstream commit and directory as the TTF it replaced.
  This is not the Outfit 1.1 release, which ships a different, smaller TTF and no
  variable WOFF2. `.gitattributes` marks `*.woff2 binary`.
- **Replaced file:** `vendor/Outfit.ttf` (110,884 bytes, SHA-256
  `FC7287273E66929776E2BA54F144FE699080BEC29F61BF649D70D871468AEADE`), reported
  byte-identical to the upstream variable TTF at the same commit. Removed from
  the tree by the WOFF2 swap.
- The font is vendored but **not yet referenced** by any `@font-face`, HTML or
  CSS. Wiring it into the page is a separate change, and that change (not this
  swap) is what needs a browser/play check.
- Open: the exact upstream download URL and release tag are not yet recorded;
  upstream checksum cross-check still outstanding ("per the Creative Director").

## Libraries

### three.js 0.180.0

| Field | Value |
| --- | --- |
| Files | `vendor/three.core.min.js`, `vendor/three.module.min.js`, `vendor/Three-LICENSE.txt` |
| Version | 0.180.0 (npm `three@0.180.0`) |
| Source | Built from the published npm package |
| License | MIT (`vendor/Three-LICENSE.txt`) |
| SHA-256 `three.core.min.js` | `61BA0DF005B05991361D040D8FF670E1AADFD0CE7AEEBD1FDB0725957A8957DE` |
| SHA-256 `three.module.min.js` | `E2B5EE6BCCD38FD6D8A2428546B83C5F2426D84B152EF82BE8055556E3B40EB6` |
| SHA-256 `Three-LICENSE.txt` | `BFE119EA4FD413F5F7CA3FCD63ADB0C4A073ED39DAA2FE7D3E6B769E21272601` |

Note: CI (`.github/workflows/check.yml`) verifies the vendored three.js files
match the installed `three@0.180.0` package on every push and pull request.

## Images

### Airship / meadow / sunleaf SVGs

| Field | Value |
| --- | --- |
| Files | `src/airship.svg`, `src/meadow.svg`, `src/sunleaf.svg` |
| Added by | Will Angel, 2026-12-14 (commits `cebe085`, `b0d68ab`) |
| Author / origin | **Owner to confirm** — files carry no generator, author or license metadata |
| License | **Owner to confirm** — no license file for these assets exists in the repo |
| Used in | Shipped UI: `index.html` favicon + title icons (`sunleaf.svg`, `airship.svg`), `style.css` background (`meadow.svg`) |
| SHA-256 `airship.svg` | `87C41B6DF4974AF5DD4F5E54ED5B39589FE78D6FD59B3F80311A88347E4C9F63` |
| SHA-256 `meadow.svg` | `96712D29A1105CE446B6BBF173C8A10B68F27BF02989CD445BBC24FBA05BB30A` |
| SHA-256 `sunleaf.svg` | `210CCD947A819BE2F1A5E38C4521B215DCCB7A201254759991D19491FA23D745` |

**Action required before any `main`/Pages deploy:** Will (repo owner) confirms
authorship and license for the three SVGs and adds a license file, or they are
replaced. These are not unused vendored assets — they ship in the UI (favicon,
title icons, CSS background), so replacing them means a UI change, not just a
delete. Unconfirmed third-party art must not ship publicly.

## Open items

1. Will confirms SVG authorship + license and adds a license file (or replace/remove).
2. Record the exact Outfit upstream download URL and release tag.
3. Cross-check the Outfit and three.js checksums against the upstream releases
   (currently computed only from the vendored files).

Done: the TTF→WOFF2 swap landed; the Outfit row above now describes the WOFF2.
