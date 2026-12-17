import { catalog } from "./hull.js";

// HUD text for an island strike, read from the plain fields ship.impact carries,
// so it works after the struck part has broken away. A type with no catalog
// entry (the starter's hull and mast) shows the part id.
export function impactLabel(impact, parts) {
  const name = Object.hasOwn(catalog, impact.type) ? catalog[impact.type].name : impact.part;
  const state = Object.hasOwn(parts, impact.part) ? `${impact.health}%` : "lost";
  return `Island contact · ${name} ${state}`;
}
