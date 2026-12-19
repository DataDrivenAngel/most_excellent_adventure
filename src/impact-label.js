import { catalog, healthOf } from "./hull.js";

// HUD text for a strike, read from the plain fields ship.impact carries, so it
// works after the struck part has broken away. A dock strike carries the dock's
// index in impact.dock; anything else reads as island contact. A type with no
// catalog entry (the starter's hull and mast) shows the part id.
export function impactLabel(impact, parts) {
  const name = Object.hasOwn(catalog, impact.type) ? catalog[impact.type].name : impact.part;
  const state = Object.hasOwn(parts, impact.part) ? `${healthOf(impact)}%` : "lost";
  const what = Number.isInteger(impact.dock) ? "Dock" : "Island";
  return `${what} contact · ${name} ${state}`;
}
