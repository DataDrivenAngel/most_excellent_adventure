// Translate touch gestures into the same actions used by the keyboard.
export function setupTouch(press, release) {
  const stick = document.getElementById("stick");
  const knob = stick.firstElementChild;
  const axes = { x: 0, z: 0 };
  function move(event) {
    const rect = stick.getBoundingClientRect();
    const x = event.clientX - rect.x - rect.width / 2;
    const z = event.clientY - rect.y - rect.height / 2;
    const scale = Math.max(32, Math.hypot(x, z));
    axes.x = x / scale;
    axes.z = z / scale;
    knob.style.transform = `translate(${axes.x * 32}px,${axes.z * 32}px)`;
  }
  stick.onpointerdown = (e) => {
    stick.setPointerCapture(e.pointerId);
    move(e);
  };
  stick.onpointermove = (e) => {
    if (stick.hasPointerCapture(e.pointerId)) move(e);
  };
  stick.onlostpointercapture = () => {
    axes.x = axes.z = 0;
    knob.style.transform = "";
  };

  const buttons = document.querySelectorAll("#actions button");
  for (const button of buttons) {
    let held;
    button.onpointerdown = (e) => {
      button.setPointerCapture(e.pointerId);
      held = button.dataset.code;
      press(held);
    };
    button.onlostpointercapture = () => release(held);
  }
  const layouts = {
    deck: [
      ["Space", "Jump"],
      ["KeyE", "Helm"],
      ["KeyF", "Grapple"],
    ],
    flight: [
      ["Space", "Rise"],
      ["KeyQ", "Sink"],
      ["KeyE", "Leave helm"],
    ],
    rope: [
      ["KeyQ", "Reel in"],
      ["KeyE", "Let out"],
      ["KeyF", "Release"],
    ],
  };
  let current;
  // grappleLabel names what the grapple button does now (Grapple, Switch or
  // Release), so the rope layout's button is not stuck on "Release".
  function show(mode, grappleLabel) {
    if (mode !== current) {
      current = mode;
      buttons.forEach((button, i) => {
        const [key, label] = layouts[mode][i];
        button.dataset.code = key;
        button.textContent = label;
      });
    }
    for (const button of buttons) {
      if (grappleLabel && button.dataset.code === "KeyF" && button.textContent !== grappleLabel)
        button.textContent = grappleLabel;
    }
  }
  return { axes, show };
}
