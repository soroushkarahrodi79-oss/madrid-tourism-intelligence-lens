// Pure mobility-mode filtering helpers. No DOM/Leaflet dependency.
//
// Metro and Cercanías are two different networks, run by two different
// operators, published as two separate CRTM feature services. The rail layer
// carries both, and each station states which network it belongs to in its own
// `mode`. These helpers let the interface represent and count one network
// independently of the other, WITHOUT ever mixing them into a single figure or
// inventing a mode for a station that does not declare one.

const RAIL_MODES = ["metro", "cercanias"];

function filterPoiPointsByRailMode(points, railMode = "all") {
  if (!railMode || railMode === "all") return points;
  return points.filter((p) => p.type !== "rail" || p.mode === railMode);
}

// Counts per declared mode. A rail point with no mode is counted under no mode:
// it is never assigned to one, and never silently dropped from the "all" view.
function countRailModes(points) {
  const counts = new Map(RAIL_MODES.map((mode) => [mode, 0]));
  for (const point of points || []) {
    if (point?.type !== "rail") continue;
    if (!counts.has(point.mode)) continue;
    counts.set(point.mode, counts.get(point.mode) + 1);
  }
  return counts;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { RAIL_MODES, filterPoiPointsByRailMode, countRailModes };
}
