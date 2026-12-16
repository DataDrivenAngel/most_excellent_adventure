// Cargo-mass math for skyships. Pure functions, no browser, no three.js, no wall
// clock, so the whole thing runs under `node --test`. The caller hands this module
// plain crate records and it returns masses in kilograms. Excess cargo mass is what
// later makes a loaded hull descend.
//
// shortcut: cargo crate not yet a hull.js catalog part nor an inventory UI;
// sim/builder wiring is a follow-up once src/sim.js and src/game.js unlock.

// Item type -> unit mass in kg. A later slice sources these from the part catalog.
export const ITEMS = {
  ore: 40,
  timber: 18,
  crate_empty_tare: 12,
  water: 10,
};

// A non-negative, finite quantity. A missing, negative or NaN qty counts as 0 so a
// bad inventory record cannot subtract mass or poison the total.
function cleanQty(qty) {
  return Number.isFinite(qty) && qty > 0 ? qty : 0;
}

// Loaded mass of one crate in kg: its empty tare plus the mass of its contents.
// `contents` is an array of { item, qty }; an unrecognised item contributes 0.
export function crateMass(contents, tare = ITEMS.crate_empty_tare) {
  let total = tare;
  for (const entry of contents) {
    // hasOwn so a client-supplied `item` of "constructor"/"__proto__" etc.
    // cannot resolve to an inherited Object.prototype member and poison the
    // total; only own, known items contribute mass.
    const unit = Object.hasOwn(ITEMS, entry.item) ? ITEMS[entry.item] : undefined;
    if (unit === undefined) continue; // not a known cargo item
    total += unit * cleanQty(entry.qty);
  }
  return total;
}

// Combined loaded mass of several crates in kg. `crates` is an array of
// { contents, tare }; each crate's tare defaults to the empty-crate tare.
export function totalCargoMass(crates) {
  let total = 0;
  for (const c of crates) {
    total += crateMass(c.contents, c.tare);
  }
  return total;
}

// True when a crate's loaded mass fits within the allowance, i.e. mass meets or is
// below maxKg. The over-limit gate a loading check uses.
export function crateWithinCapacity(contents, maxKg, tare = ITEMS.crate_empty_tare) {
  return crateMass(contents, tare) <= maxKg;
}
