// Confirmed Lens geometry comparison. This model supplies the table, focused
// reading and session transcript. It never uses an equivalent radius.
const SpatialComparison = (() => {
  const lens = typeof module !== "undefined" && module.exports ? require("./lens.js") : {
    geometryAreaKm2, geometriesOverlap, lensSegmentsTouch, pointInPolygonRing,
  };
  const existing = typeof module !== "undefined" && module.exports ? require("./radial-halo.js") : {
    buildCountPairState, activityState, utciState,
  };
  const VERSION = "lens-spatial-comparison/2.0";
  const SIDES = ["A", "B"];
  const sourceIds = Object.freeze({
    tourism: ["museum", "info"], museum: ["museum"], info: ["info"], stays: ["stay"],
    mobility: ["bike", "rail"], pedestrian: ["pedestrian"], utci: ["hati"],
  });
  const municipalityBoundaries = new WeakMap();
  const polygonProfiles = new WeakMap();

  function municipalBoundary(geometry) {
    if (!municipalityBoundaries.has(geometry)) {
      const polygons = geometry.type === "MultiPolygon" ? geometry.coordinates : [geometry.coordinates];
      const boundary = polygons.flatMap((polygon) => polygon.flatMap((ring) => {
        const vertices = ring.map(([lon, lat]) => ({ lon, lat }));
        return vertices.slice(1).map((b, i) => {
          const a = vertices[i];
          return { a, b, west: Math.min(a.lon, b.lon), east: Math.max(a.lon, b.lon),
            south: Math.min(a.lat, b.lat), north: Math.max(a.lat, b.lat) };
        });
      }));
      municipalityBoundaries.set(geometry, boundary);
    }
    return municipalityBoundaries.get(geometry);
  }

  function polygonCoverage(ring, geography) {
    const boundary = geography.featureById("municipality", "28079")?.geometry;
    if (!boundary) return "coverage-unavailable";
    const inside = ring.map((v) => geography.municipalityContains(v.lon, v.lat));
    if (inside.includes(true) && inside.includes(false)) return "partial-coverage";
    const west = Math.min(...ring.map((v) => v.lon));
    const east = Math.max(...ring.map((v) => v.lon));
    const south = Math.min(...ring.map((v) => v.lat));
    const north = Math.max(...ring.map((v) => v.lat));
    for (const edge of municipalBoundary(boundary)) {
      if (edge.west > east || edge.east < west || edge.south > north || edge.north < south) continue;
      // A boundary entirely inside the window (such as a hole) also disqualifies it.
      if (lens.pointInPolygonRing(edge.a.lon, edge.a.lat, ring) ||
          ring.some((a, i) => lens.lensSegmentsTouch(a, ring[(i + 1) % ring.length], edge.a, edge.b))) {
        return "partial-coverage";
      }
    }
    return inside[0] ? "covered" : "outside-coverage";
  }

  function areaProfile(geometry, geography) {
    const isPolygon = geometry?.kind === "POLYGON";
    const cached = isPolygon && polygonProfiles.get(geometry);
    if (cached && cached.geography === geography) return cached.profile;
    const areaKm2 = lens.geometryAreaKm2(geometry);
    let coverage = "invalid-geometry";
    if (Number.isFinite(areaKm2) && areaKm2 > 0) {
      if (!geography) coverage = "coverage-unavailable";
      else if (isPolygon) coverage = polygonCoverage(geometry.ring, geography);
      else {
        const result = geography.municipalityContainsCircle(geometry.center.lon, geometry.center.lat, geometry.radiusM);
        // Gate J may say 'outside' from the centre alone. A circle with an
        // outside centre can still cross Madrid; use the indexed boundary check.
        const intersects = result.state === "outside" && geography.municipalityIntersectsCircle(
          geometry.center.lon, geometry.center.lat, geometry.radiusM);
        coverage = result.eligible ? "covered" : result.state === "outside" && !intersects ? "outside-coverage"
          : result.state === "unavailable" ? "coverage-unavailable" : "partial-coverage";
      }
    }
    const profile = Object.freeze({ kind: geometry?.kind ?? null, areaKm2, coverage });
    if (isPolygon) polygonProfiles.set(geometry, { geography, profile });
    return profile;
  }

  function sameGeometry(a, b) {
    if (!a || !b || a.kind !== b.kind) return false;
    const equal = (p, q) => p.lat === q.lat && p.lon === q.lon;
    if (a.kind === "CIRCLE") return equal(a.center, b.center) && a.radiusM === b.radiusM;
    const size = a.ring.length;
    if (size !== b.ring.length) return false;
    const offset = b.ring.findIndex((v) => equal(v, a.ring[0]));
    return offset >= 0 && [1, -1].some((direction) =>
      a.ring.every((v, i) => equal(v, b.ring[(offset + direction * i + size) % size])));
  }

  function countRow(id, sides, areas, equalAreas, normalize) {
    const status = sides.A.sourceState;
    const state = existing.buildCountPairState(sides.A, sides.B);
    const values = { A: state.aRawValue, B: state.bRawValue };
    const sourceReason = state.id === "extraction-withheld" ? "extraction-bounds"
      : state.id === "unavailable" ? "unavailable"
      : !state.comparable ? "source-incompatible" : status === "snapshot" ? "partial-source" : null;
    const coverages = SIDES.map((side) => areas[side].coverage);
    const invalidGeometry = coverages.includes("invalid-geometry") ? "invalid-geometry" : null;
    const coverageReason = coverages.find((value) => value !== "covered");
    const small = SIDES.some((side) => areas[side].areaKm2 < 1e-6);
    // Mobility has its own extraction guard. Domain coverage for normalized
    // POI/catalogue records is independent from that rectangle.
    const reason = invalidGeometry || sourceReason || (normalize && coverageReason) || (normalize && small ? "small-area" : null);
    const canNormalize = normalize && !reason;
    const evidence = Object.fromEntries(SIDES.map((side) => {
      const coverage = areas[side].coverage;
      const outside = normalize && coverage === "outside-coverage";
      const invalid = coverage === "invalid-geometry";
      const raw = values[side];
      const value = invalid || (outside && raw === 0) ? null : raw;
      const code = state[`state${side}`];
      const sideStatus = invalid ? coverage : code === "WITHHELD_EXTRACTION" ? "extraction-bounds"
        : value == null && !outside ? "unavailable"
        : sides[side].sourceState === "snapshot" && !outside ? "partial-source"
        : normalize && coverage !== "covered" ? coverage
        : value === 0 ? "zero" : sides[side].sourceState;
      return [side, { value, density: canNormalize ? value / areas[side].areaKm2 : null,
        status: sideStatus, sourceState: sides[side].sourceState, extraction: sides[side].extraction?.state ?? null }];
    }));
    const rawReason = invalidGeometry || sourceReason || (normalize && coverageReason) || (!equalAreas ? "different-areas" : null);
    const rawDelta = rawReason ? null : state.delta;
    const densityDelta = canNormalize ? evidence.B.density - evidence.A.density : null;
    return {
      id, unit: id === "mobility" ? "nodes" : id === "stays" ? "catalogue-records" : "records",
      sides: evidence, rawDelta, rawReason, densityDelta,
      delta: canNormalize ? densityDelta : rawDelta,
      basis: canNormalize ? "density" : rawDelta != null ? "count" : null,
      reason: canNormalize || rawDelta != null ? null : reason || rawReason,
    };
  }

  function sampledRow(id, inputs, areas) {
    const pedestrian = id === "pedestrian";
    const { A, B, enabled, sourceState, period = null } = inputs;
    const state = pedestrian
      ? existing.activityState({ enabled, sourceState, a: A, b: B, periodKey: period })
      : existing.utciState({ enabled, timestepA: period, timestepB: period, a: A, b: B });
    const datesMatch = !pedestrian || Boolean(A?.dateMin && A.dateMax && A.dateMin === B?.dateMin && A.dateMax === B?.dateMax);
    const invalid = SIDES.some((side) => areas[side].coverage === "invalid-geometry");
    const delta = !invalid && state.comparable && datesMatch ? state.delta : null;
    const reason = delta != null ? null : invalid ? "invalid-geometry" : state.id === "off" ? "off"
      : state.id === "unavailable" ? "unavailable"
        : state.id === "no-evidence" ? "no-sample" : "different-periods";
    const sides = Object.fromEntries(SIDES.map((side) => {
      const stats = inputs[side];
      const value = state[side === "A" ? "aValue" : "bValue"];
      const measured = pedestrian ? stats?.meanObserved : stats?.mean;
      // The period gate may withhold the delta without erasing a valid side mean.
      const sideInvalid = areas[side].coverage === "invalid-geometry";
      const shown = sideInvalid ? null
        : value ?? (enabled && sourceState !== "unavailable" && Number.isFinite(measured) ? measured : null);
      const sideStatus = shown != null ? (pedestrian ? sourceState : "model-derived")
        : sideInvalid ? "invalid-geometry" : state.id === "off" ? "off" : state.id === "unavailable" ? "unavailable" : "no-sample";
      return [side, {
        value: shown,
        status: sideStatus,
        samples: shown != null ? (pedestrian ? stats.stationCount : stats.count) : null,
        observations: shown != null && pedestrian ? stats.observationCount : null,
        dateMin: pedestrian ? stats?.dateMin ?? null : null, dateMax: pedestrian ? stats?.dateMax ?? null : null,
      }];
    }));
    return { id, unit: pedestrian ? "passages/hour" : "°C", sides, period, delta,
      basis: delta != null ? (pedestrian ? "observed-mean" : "temperature") : null, reason };
  }

  function build({ geometries, areas, counts, pedestrian, utci, filters }) {
    const valid = SIDES.every((side) => Number.isFinite(areas[side].areaKm2) && areas[side].areaKm2 > 0);
    const minimumArea = Math.min(areas.A.areaKm2, areas.B.areaKm2);
    const equalAreas = valid && Math.abs(areas.B.areaKm2 - areas.A.areaKm2) <= 1e-6 * Math.min(1, minimumArea);
    const overlap = !valid ? "invalid-geometry" : sameGeometry(geometries.A, geometries.B) ? "coincident"
      : lens.geometriesOverlap(geometries.A, geometries.B) ? "contact-or-overlap" : "disjoint";
    const rows = Object.entries(counts).map(([id, sides]) => countRow(id, sides, areas, equalAreas, id !== "mobility"));
    rows.push(sampledRow("pedestrian", pedestrian, areas), sampledRow("utci", utci, areas));
    return { methodology: VERSION, areas, equalAreas, overlap, filters,
      rows: Object.fromEntries(rows.map((row) => [row.id, { ...row, sourceIds: sourceIds[row.id] }])) };
  }

  return Object.freeze({ areaProfile, build });
})();

if (typeof module !== "undefined" && module.exports) module.exports = SpatialComparison;
