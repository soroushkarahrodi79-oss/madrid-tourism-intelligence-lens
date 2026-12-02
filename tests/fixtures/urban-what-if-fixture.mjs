import { fromUtm30 } from "../../js/network-reach.js";

const x0 = 437965.54;
const y0 = 4471200.92;
const world = (dx, dy) => fromUtm30(x0 + dx, y0 + dy);
export const origin = { lon: -3.730904, lat: 40.389096 };

export function point(dx, dy) {
  const [lon, lat] = world(dx, dy);
  return { lon, lat };
}

export function fixture({ far = false } = {}) {
  const identity = { area_id: "BARRIO:113", crs: "EPSG:25830" };
  const makeFacility = (id, x, y) => ({ id, title: "Synthetic " + id, x: x0 + x, y: y0 + y });
  return {
    baseline: { id: "synthetic-what-if", data_kind: "SYNTHETIC_TEST", scope: "BARRIO:113", certified_horizon_m: 800 },
    graphDocument: {
      ...identity, schema: "network-reach-graph/1", unit: "cm", origin_m: [x0, y0],
      nodes: [0, 0, 100000, 0, 10000, 0, 5000, 12000, 10000, 12000],
      edges: [0, 2, 2, 1, 3, 4], osm: { state_date: "2026-01-01" },
    },
    facilityDocument: {
      ...identity, schema: "network-reach-facilities/1", category: "IDB_200215", source: {},
      facilities: far ? [makeFacility("distant", 850, 5)] : [
        makeFacility("one", 295, 5), makeFacility("two", 495, 5), makeFacility("three", 795, 5),
        makeFacility("off-network", 50, 80), makeFacility("other-component", 75, 120),
      ],
    },
    area: { type: "Feature", properties: { geography_level: "barrio", official_id: "113" }, geometry: {
      type: "Polygon",
      coordinates: [[world(-200, -300), world(1200, -300), world(1200, 300), world(-200, 300), world(-200, -300)]],
    } },
  };
}
