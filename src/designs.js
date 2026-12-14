import { library } from "./blueprint.js";

export function designs(readDraft, preview) {
  const name = document.getElementById("designName");
  const saved = document.getElementById("saved");
  const message = document.getElementById("saveStatus");
  const save = document.getElementById("saveDesign");
  const load = document.getElementById("loadDesign");
  function attempt(fn) {
    try {
      fn(library(window.localStorage));
    } catch (error) {
      message.textContent =
        error instanceof DOMException
          ? "Browser storage unavailable or full. You can still fly."
          : error instanceof SyntaxError
            ? "Unreadable design. Choose another."
            : error.message;
    }
  }
  function label() {
    const exists = Array.from(saved.options).some((o) => o.value === name.value.trim());
    save.textContent = exists ? "Update saved design" : "Save draft";
    save.disabled = !name.value.trim();
  }
  function list(store) {
    const names = store.names();
    saved.replaceChildren(...names.map((n) => new Option(n, n)));
    if (!names.length) saved.add(new Option("No saved designs", ""));
    load.disabled = saved.disabled = !names.length;
    label();
  }
  name.oninput = label;
  save.onclick = () =>
    attempt((store) => {
      const title = name.value.trim();
      store.save(title, readDraft());
      list(store);
      saved.value = title;
      message.textContent = `Saved “${title}” on this device.`;
    });
  load.onclick = () =>
    attempt((store) => {
      const draft = store.load(saved.value);
      preview(draft);
      name.value = saved.value;
      label();
      message.textContent = "Preview loaded. Apply to board or Cancel to keep your ship.";
    });
  return () => {
    name.value = "";
    message.textContent = "Designs stay in this browser. Reset keeps your saved ships.";
    attempt(list);
  };
}
