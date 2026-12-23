import { assemble } from "../blueprint.js";

self.onmessage = ({ data: { job, layout } }) => {
  let parts = null;
  try {
    parts = assemble(layout);
  } catch {
    /* Invalid drafts never enter the world. */
  }
  self.postMessage({ job, parts });
};
