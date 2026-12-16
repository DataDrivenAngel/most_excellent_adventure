// Remaining-lift readout for a builder draft. Pure, no DOM and no three.js, so
// `node --test` can cover it. It bridges three already-tested modules: lift.js
// (capacity/weight maths), hull.js (which parts are on the draft) and parts.js
// (stats -> total mass). The builder renders the returned numbers; the numbers
// live here so they stay unit-testable.
import { pieces } from "./hull.js";
import { LIFT, liftCapacity, loadWeight, remainingLift, withinLiftLimit } from "./lift.js";
import { stats } from "./parts.js";

// The lift pods installed on a draft, as { type, health } records that
// lift.liftCapacity understands. A type is a lift pod when lift.js rates it, so
// this stays in step with LIFT without re-listing the pod names here.
export function liftPods(parts) {
  return pieces(parts)
    .map(([, p]) => p)
    .filter((p) => Object.hasOwn(LIFT, p.type))
    .map((p) => ({ type: p.type, health: p.health }));
}

// Remaining-lift summary for a draft: installed capacity and the ship's loaded
// weight (both in newtons), the spare force, and whether the pods hold the load.
// Weight uses parts.stats, which already folds in cargo-crate contents, so adding
// cargo to a crate lowers `remaining` exactly as it will in flight.
export function liftStatus(parts) {
  const capacity = liftCapacity(liftPods(parts));
  const weight = loadWeight(stats(parts).mass);
  return {
    capacity,
    weight,
    remaining: remainingLift(capacity, weight),
    within: withinLiftLimit(capacity, weight),
  };
}
