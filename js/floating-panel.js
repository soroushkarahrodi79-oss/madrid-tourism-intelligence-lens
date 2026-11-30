// A floating research card that can be moved and minimised (Network Evidence and
// Network Reach). Presentation only: where it sits and whether it is minimised are
// kept for the browser session, never in a link or export, and never touch the
// analysis it shows. The look is css/app.css `.net-ev`.

const icon = (path) => `<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="${path}"/></svg>`;
const ICON = {
  move: icon("M7 5h.01M13 5h.01M7 10h.01M13 10h.01M7 15h.01M13 15h.01"),
  reset: icon("M4.5 8a6 6 0 1 1 .3 4.8M4 4v4.5h4.5"),
  minimise: icon("M5 10h10"),
  restore: icon("M5 10h10M10 5v10"),
  close: icon("M5 5l10 10M15 5L5 15"),
};
const KEY_STEP = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

// options: storageKey, ids { move, reset, minimise, close }, labels() ->
// { move, resetPos, minimise, restore, close }, map (Leaflet), clampPosition(pos, node), isDesktop().
export function createFloatingPanel(panel, { storageKey, ids, labels, map, clampPosition, isDesktop }) {
  const ui = { minimised: false, pos: null, drag: null };
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey) || "null");
    ui.minimised = saved?.minimised === true;
    if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) ui.pos = { x: saved.x, y: saved.y };
  } catch (_) { /* storage is optional; the default placement applies */ }
  const save = () => {
    try { sessionStorage.setItem(storageKey, JSON.stringify({ minimised: ui.minimised, ...(ui.pos || {}) })); } catch (_) { /* optional */ }
  };

  // The default (bottom) placement sits above what it must not cover: the map credit
  // on desktop; on a phone, once minimised, the analysis sheet.
  function liftPx() {
    const blocker = isDesktop() ? map.getContainer().querySelector(".leaflet-control-attribution")
      : ui.minimised ? document.getElementById("analysisPanel") : null;
    const r = blocker?.getBoundingClientRect();
    if (!r?.height || r.top >= window.innerHeight || (isDesktop() && r.top < window.innerHeight / 2)) return 0;
    return Math.min(Math.ceil(window.innerHeight - r.top), Math.round(window.innerHeight * 0.65));
  }

  // A chosen position applies to the desktop layout only; it is clamped for display
  // but kept as the preference, so it comes back if the window grows again.
  function apply() {
    panel.dataset.mode = ui.minimised ? "minimised" : "expanded";
    const toggle = panel.querySelector(`#${ids.minimise}`);
    if (toggle) {
      const label = ui.minimised ? labels().restore : labels().minimise;
      if (toggle.title !== label) {
        toggle.setAttribute("aria-label", label);
        toggle.title = label;
        toggle.innerHTML = ui.minimised ? ICON.restore : ICON.minimise;
      }
      toggle.setAttribute("aria-expanded", String(!ui.minimised));
    }
    const reset = panel.querySelector(`#${ids.reset}`);
    if (reset) reset.hidden = !(ui.pos && isDesktop());
    if (panel.hidden) return;
    panel.style.setProperty("--net-ev-lift", `${liftPx()}px`);
    if (ui.pos && isDesktop()) {
      panel.dataset.placed = "true";
      panel.style.left = `${ui.pos.x}px`;
      panel.style.top = `${ui.pos.y}px`;
      const fit = clampPosition(ui.pos, panel);
      panel.style.left = `${fit.x}px`;
      panel.style.top = `${fit.y}px`;
    } else {
      delete panel.dataset.placed;
      panel.style.removeProperty("left");
      panel.style.removeProperty("top");
    }
  }

  function setMinimised(value) {
    ui.minimised = Boolean(value);
    save();
    apply();
  }

  function resetPosition() {
    ui.pos = null;
    save();
    apply();
    panel.querySelector(`#${ids.minimise}`)?.focus({ preventScroll: true });
  }

  function moveByKey(event) {
    const step = KEY_STEP[event.key];
    if (!step || !isDesktop()) return;
    event.preventDefault();
    const rect = panel.getBoundingClientRect();
    const size = event.shiftKey ? 64 : 16;
    ui.pos = clampPosition({ x: rect.left + step[0] * size, y: rect.top + step[1] * size }, panel);
    save();
    apply();
  }

  // Drag by the header (desktop only). The panel is outside the Leaflet container and
  // the pointer is captured on it, so the map never pans; the capture is on the panel
  // because the header is rebuilt by every render.
  panel.addEventListener("pointerdown", (event) => {
    if (!isDesktop() || (event.pointerType === "mouse" && event.button !== 0)) return;
    if (!event.target.closest(".net-ev-head") || event.target.closest("button:not(.net-ev-move), input, select, textarea, a, label")) return;
    const rect = panel.getBoundingClientRect();
    ui.drag = { id: event.pointerId, dx: event.clientX - rect.left, dy: event.clientY - rect.top, from: ui.pos };
    panel.setPointerCapture(event.pointerId);
    panel.dataset.dragging = "true";
    event.preventDefault();
    event.target.closest(".net-ev-move")?.focus({ preventScroll: true });
  });
  panel.addEventListener("pointermove", (event) => {
    if (!ui.drag || event.pointerId !== ui.drag.id) return;
    ui.pos = clampPosition({ x: event.clientX - ui.drag.dx, y: event.clientY - ui.drag.dy }, panel);
    apply();
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    panel.addEventListener(type, (event) => {
      const drag = ui.drag;
      if (!drag || event.pointerId !== drag.id) return;
      ui.drag = null;
      delete panel.dataset.dragging;
      if (type === "pointercancel") ui.pos = drag.from; else save();
      apply();
    });
  }
  // Content that grows or a resized window must not push it off screen.
  const resized = new ResizeObserver(() => { if (!ui.drag) apply(); });
  for (const node of [panel, document.getElementById("analysisPanel")]) if (node) resized.observe(node);
  window.addEventListener("resize", apply);

  function head({ titleId, title, summary, onClose }) {
    const words = labels();
    const button = (id, cls, label, glyph, onClick) => {
      const node = document.createElement("button");
      node.type = "button";
      node.id = id;
      node.className = `net-ev-iconbtn ${cls}`;
      node.setAttribute("aria-label", label);
      node.title = label;
      node.innerHTML = glyph;
      if (onClick) node.addEventListener("click", onClick);
      return node;
    };
    const root = document.createElement("div");
    root.className = "net-ev-head";
    const move = button(ids.move, "net-ev-move", words.move, ICON.move);
    move.addEventListener("keydown", moveByKey);
    const text = document.createElement("div");
    text.className = "net-ev-head-text";
    const h2 = document.createElement("h2");
    h2.id = titleId;
    h2.className = "net-ev-title";
    h2.textContent = title;
    const sub = document.createElement("p");
    sub.className = "net-ev-summary";
    sub.textContent = summary;
    text.append(h2, sub);
    root.append(
      move, text,
      button(ids.reset, "net-ev-reset", words.resetPos, ICON.reset, resetPosition),
      button(ids.minimise, "net-ev-min", "", ICON.minimise, () => setMinimised(!ui.minimised)),
      button(ids.close, "net-ev-close", words.close, ICON.close, onClose),
    );
    return root;
  }

  return {
    get minimised() { return ui.minimised; },
    get position() { return ui.pos ? { ...ui.pos } : null; },
    setMinimised,
    apply,
    head,
  };
}
