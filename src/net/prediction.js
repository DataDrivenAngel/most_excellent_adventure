import { Vector3 } from "../../vendor/three.core.min.js";
import {
  DT,
  deckLocal,
  deckWorld,
  movePassenger,
  passengerStart,
  sanitizeCommand,
  step,
} from "../sim.js";
import { act } from "./commands.js";
import { revivePlayer, reviveShip } from "./snapshot.js";

// Never mutate the replicated parts when replaying predicted collisions.
function copyState({ time, ship, player, piloting }) {
  const s = reviveShip(structuredClone(ship));
  const p = revivePlayer(structuredClone(player), s);
  return { time, ship: s, player: p, piloting };
}
function onDeck(state) {
  return state.player.grounded && !state.player.onIsland && !state.piloting;
}
function advance(state, input) {
  if (state.piloting) {
    step(state, input.generation === state.ship.generation ? input : {});
    return;
  }
  const { ship } = state;
  const start = passengerStart(state);
  state.time += DT;
  ship.pos.addScaledVector(ship.vel, DT);
  ship.yaw += ship.turn * DT;
  ship.bank += ship.rollRate * DT;
  movePassenger(state, sanitizeCommand(input), start, false);
}

export function prediction() {
  let state,
    history = [],
    offset = new Vector3(),
    error = 0;
  const pending = new Map();
  function anticipate(action) {
    if (!state) return;
    const ship = state.ship;
    const world = { time: state.time, ships: new Map([[ship.id, ship]]) };
    if (action.kind === "drop" || (action.kind === "hook" && action.target === ship.id)) {
      act(world, state.player, action);
      pending.set(action.id, action);
    }
  }
  function confirm(base, ack, tick) {
    const old = state;
    state = copyState(base);
    history = history.filter((s) => s.seq > ack);
    if (history.length >= 120 || old?.ship.id !== state.ship.id) history = [];
    for (const [id, action] of pending) {
      if (action.applied <= tick) pending.delete(id);
      else if (action.ship === state.ship.id) anticipate(action);
    }
    for (const input of history) advance(state, input);
    offset.setScalar(0);
    if (old && old.ship.id === state.ship.id && old.piloting === state.piloting) {
      if (onDeck(old) && onDeck(state)) {
        offset
          .copy(deckLocal(old.ship, old.player.pos))
          .sub(deckLocal(state.ship, state.player.pos));
      } else if (!onDeck(old) && !onDeck(state)) offset.copy(old.player.pos).sub(state.player.pos);
      error = offset.length();
      if (error > 1.5) offset.setScalar(0);
    }
  }
  function input(s) {
    history.push(s);
    if (history.length > 120) history.shift();
    if (state) advance(state, s);
  }
  function render(ship) {
    if (!state) return;
    const player = revivePlayer(state.player, state.ship);
    if (!state.piloting && player.grounded && !player.onIsland) {
      player.pos.copy(deckWorld(ship, deckLocal(state.ship, player.pos).add(offset)));
    } else player.pos.add(offset);
    offset.multiplyScalar(0.83);
    return { ...state, ship: state.piloting ? state.ship : ship, player };
  }
  return {
    anticipate,
    stall() {
      pending.clear();
      history.length = 0;
      offset.setScalar(0);
      state = undefined;
    },
    result(m) {
      const a = pending.get(m.id);
      if (a) a.applied = m.tick;
    },
    confirm,
    input,
    render,
    get state() {
      return state;
    },
    get error() {
      return error;
    },
  };
}
