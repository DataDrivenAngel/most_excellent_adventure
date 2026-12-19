// Input sanitizers for the builder UI boundary. Pure, no DOM and no three.js, so
// `node --test` can cover them. The UI reads raw <select> and field values that may
// be stale, empty or hand-edited; these coerce each one before it reaches the model,
// so a bad value can never select an unknown material or feed a negative/NaN count.
import { materials } from "./hull.js";

// A material id the model recognises. An unknown, empty or non-string value falls
// back to "wood", the default that leaves a part's mass and durability unchanged.
export function cleanMaterial(value) {
  return Object.hasOwn(materials, value) ? value : "wood";
}

// A finite, non-negative quantity. A missing, negative, NaN or non-finite value
// becomes 0 so a bad count cannot subtract mass or poison a total. A valid number
// (or a numeric string from a DOM field) comes back as a Number.
export function cleanQty(value) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}
