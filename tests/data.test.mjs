import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import { loadAllLayers, parseCrtmStations, crtmStationQuery, parseBiciMadCsv } from "../js/data.js";

const snapshotPOI = {
  museum: [{ id: "m1", name: "Test Museum", lat: 40.41, lon: -3.69 }],
  info: [],
  stay: [{ id: "s1", name: "Test Hotel", lat: 40.41, lon: -3.69 }],
  // no "bike" key: mirrors the real data/snapshot_poi.json, which carries no
  // BiciMAD fallback because exact station coordinates could not be verified
  // against the official EMT Madrid dataset.
};

test("loadAllLayers: falls back to 'unavailable' (never invented points) for a layer with no snapshot", async () => {
  const realFetch = global.fetch;
  global.fetch = async () => {
    throw new Error("simulated network failure");
  };
  try {
    const { points, layerStatus } = await loadAllLayers(snapshotPOI);
    assert.equal(layerStatus.bikes, "unavailable");
    assert.equal(layerStatus.rail, "unavailable");
    assert.equal(points.some((p) => p.type === "bike"), false);
    assert.equal(points.some((p) => p.type === "rail"), false);
  } finally {
    global.fetch = realFetch;
  }
});

test("loadAllLayers: falls back to a labelled 'snapshot' for a layer that has curated fallback data", async () => {
  const realFetch = global.fetch;
  global.fetch = async () => {
    throw new Error("simulated network failure");
  };
  try {
    const { points, layerStatus } = await loadAllLayers(snapshotPOI);
    assert.equal(layerStatus.museums, "snapshot");
    const museumPoints = points.filter((p) => p.type === "museum");
    assert.equal(museumPoints.length, 1);
    assert.equal(museumPoints[0].provenance, "snapshot");
  } finally {
    global.fetch = realFetch;
  }
});

test("loadAllLayers: an empty snapshot array for a defined layer (e.g. no tourist info curated) is also 'unavailable', not a fabricated zero-with-live badge", async () => {
  const realFetch = global.fetch;
  global.fetch = async () => {
    throw new Error("simulated network failure");
  };
  try {
    const { layerStatus } = await loadAllLayers(snapshotPOI);
    assert.equal(layerStatus.info, "unavailable");
  } finally {
    global.fetch = realFetch;
  }
});


test("loadAllLayers: deployment snapshot is preferred over the small curated fallback when live fetch fails", async () => {
  const realFetch = global.fetch;
  global.fetch = async () => {
    throw new Error("simulated network failure");
  };
  const runtimePOI = {
    layers: {
      museum: [
        { id: "pm1", name: "Published Museum 1", lat: 40.41, lon: -3.69 },
        { id: "pm2", name: "Published Museum 2", lat: 40.42, lon: -3.70 },
      ],
      bike: [{ id: "pb1", name: "Published BiciMAD", lat: 40.41, lon: -3.69 }],
      rail: [{ id: "pr1", name: "Sol", mode: "metro", lat: 40.4169, lon: -3.7035 }],
    },
  };
  try {
    const { points, layerStatus } = await loadAllLayers(snapshotPOI, runtimePOI);
    assert.equal(layerStatus.museums, "published");
    assert.equal(layerStatus.bikes, "published");
    assert.equal(layerStatus.rail, "published");
    assert.equal(points.filter((p) => p.type === "museum").length, 2);
    assert.equal(points.find((p) => p.type === "bike").provenance, "published");
  } finally {
    global.fetch = realFetch;
  }
});


test("loadAllLayers: packaged deployment/snapshot data returns immediately without calling third-party fetch", async () => {
  const realFetch = global.fetch;
  let fetchCalls = 0;
  global.fetch = async () => {
    fetchCalls += 1;
    throw new Error("fetch should not be needed when packaged data exists");
  };

  const runtimePOI = {
    layers: {
      museum: [{ id: "pm1", name: "Published Museum", lat: 40.41, lon: -3.69 }],
      info: [{ id: "pi1", name: "Published Info", lat: 40.41, lon: -3.69 }],
      bike: [{ id: "pb1", name: "Published BiciMAD", lat: 40.41, lon: -3.69 }],
      rail: [{ id: "pr1", name: "Sol", mode: "metro", lat: 40.4169, lon: -3.7035 }],
    },
  };

  try {
    const { points, layerStatus } = await loadAllLayers(snapshotPOI, runtimePOI);
    assert.equal(fetchCalls, 0);
    assert.equal(layerStatus.museums, "published");
    assert.equal(layerStatus.info, "published");
    assert.equal(layerStatus.bikes, "published");
    assert.equal(layerStatus.rail, "published");
    assert.equal(layerStatus.stays, "snapshot");
    assert.equal(points.some((p) => p.type === "museum"), true);
    assert.equal(points.some((p) => p.type === "bike"), true);
    assert.equal(points.some((p) => p.type === "rail"), true);
    assert.equal(points.some((p) => p.type === "stay"), true);
  } finally {
    global.fetch = realFetch;
  }
});


test("parseCrtmStations: preserves mode, station name, lines and WGS84 point geometry", () => {
  const data = {
    features: [
      {
        geometry: { coordinates: [-3.7035, 40.4169] },
        properties: {
          IDESTACION: "M-001",
          DENOMINACION: "Sol",
          LINEAS: "1, 2, 3",
        },
      },
    ],
  };
  const points = parseCrtmStations(data, "metro");
  assert.equal(points.length, 1);
  assert.equal(points[0].type, "rail");
  assert.equal(points[0].mode, "metro");
  assert.equal(points[0].name, "Sol");
  assert.equal(points[0].lines, "1, 2, 3");
  assert.equal(points[0].lat, 40.4169);
  assert.equal(points[0].lon, -3.7035);
});

test("CRTM query is bounded to the municipal rectangle and requests WGS84 GeoJSON", () => {
  const url = crtmStationQuery("https://example.test/query");
  assert.match(url, /geometry=-3\.889%2C40\.312%2C-3\.518%2C40\.644/);
  assert.match(url, /inSR=4326/);
  assert.match(url, /outSR=4326/);
  assert.match(url, /f=geojson/);
});

const biciCsv = (...rows) => "\uFEFF" + ["Activate;Address;PosicionSTR;Name;NoAvailable;Number;TotalBases;IT_VIRTUAL", ...rows].join("\r\n") + "\r\n";

test("parseBiciMadCsv: reads lon/lat order, keeps NoAvailable and virtual nodes, records every exclusion", () => {
  const { points, report } = parseBiciMadCsv(biciCsv(
    "1;Sol;-3.7054 40.4164;1 - Sol;True;1;23;0",
    "1;V;-3.6923 40.4204;8012 - Virtual;False;8012;40;1",
    "1;A;-3.70 40.42;106A - A;False;106A;24;0",
    "1;C;;96 - Sin posicion;False;96;27;0",
    "1;S;40.42 -3.70;97 - Swapped;False;97;27;0",
    "0;I;-3.70 40.42;98 - Inactive;False;98;27;0",
    ";;;;;;;"
  ), "published");
  assert.deepEqual(points.map((p) => p.id), ["bike-published-1", "bike-published-8012", "bike-published-106A"]);
  assert.deepEqual([points[0].lat, points[0].lon], [40.4164, -3.7054]);
  assert.deepEqual(report.excluded.map((e) => e.reason), ["invalid_coordinates", "invalid_coordinates", "inactive", "blank_row"]);
  assert.equal(report.sourceRows, 7);
  assert.equal(report.unavailableAtRetrieval, 1);
  assert.equal(report.virtualStations, 1);
});

test("parseBiciMadCsv: fails closed on schema, identifier and state drift", () => {
  const ok = "1;Sol;-3.7054 40.4164;1 - Sol;False;1;23;0";
  assert.throws(() => parseBiciMadCsv("<html>404</html>"), /header/);
  assert.throws(() => parseBiciMadCsv(biciCsv(ok, ok)), /duplicate/);
  assert.throws(() => parseBiciMadCsv(biciCsv(ok.replace(";1;23", ";;23"))), /Number/);
  assert.throws(() => parseBiciMadCsv(biciCsv(ok.replace("False", "maybe"))), /state code/);
  assert.throws(() => parseBiciMadCsv(biciCsv(ok + ";x")), /columns/);
});

test("parseBiciMadCsv: quoted fields keep delimiters, line breaks and escaped quotes", () => {
  const { points, report } = parseBiciMadCsv(biciCsv(
    '1;"Calle A; 3\r\nbajo";-3.7054 40.4164;"1 - Sol; ""Norte""";False;1;23;0',
    '1;"\tPlaza";"-3.70 40.42";2 - Plaza;False;2;24;"0"'
  ));
  assert.deepEqual(points.map((p) => p.name), ['1 - Sol; "Norte"', "2 - Plaza"]);
  assert.deepEqual([points[1].lat, points[1].lon], [40.42, -3.7]);
  assert.equal(report.sourceRows, 2);
  assert.deepEqual(report.excluded, []);
});

test("parseBiciMadCsv: rejects malformed quoting and any header other than the exact column set", () => {
  const ok = "1;Sol;-3.7054 40.4164;1 - Sol;False;1;23;0";
  assert.throws(() => parseBiciMadCsv(biciCsv(ok.replace("Sol;", '"Sol;'))), /quoting/);
  assert.throws(() => parseBiciMadCsv(biciCsv(ok.replace("1 - Sol", '1 - "Sol"'))), /quoting/);
  assert.throws(() => parseBiciMadCsv(biciCsv(ok.replace("Sol;", '"Sol"x;'))), /quoting/);
  const header = "Activate;Address;PosicionSTR;Name;NoAvailable;Number;TotalBases;IT_VIRTUAL";
  for (const bad of [
    header + ";Number",
    header.replace("TotalBases", "Number"),
    header + ";Extra",
    header.replace(";TotalBases", ""),
    header.replace("Name", "name"),
  ]) {
    assert.throws(() => parseBiciMadCsv(bad + "\r\n" + ok), /header/, bad);
  }
});


// Madrid Destino's portal migration (2026-12-01) killed the published
// accommodation XML route. The deployment then declares the layer unavailable,
// and what the browser does next is what the reader sees: six curated sample
// hotels counted as a "partial" figure would be a plausible-looking number
// where the publisher served nothing.
test("loadAllLayers: a layer the deployment DECLARED unavailable abstains instead of falling back", async () => {
  const realFetch = global.fetch;
  const requested = [];
  global.fetch = async (url) => {
    requested.push(String(url));
    throw new Error("simulated network failure");
  };
  const runtimePOI = {
    layers: { stay: [] },
    status: { stay: { ok: false, count: 0, error: "root=html", source: "Madrid Destino / esmadrid.com" } },
  };
  try {
    const { points, layerStatus } = await loadAllLayers(snapshotPOI, runtimePOI);
    assert.equal(layerStatus.stays, "unavailable");
    assert.equal(points.filter((p) => p.type === "stay").length, 0);
    assert.ok(
      !requested.some((url) => /overpass/i.test(url)),
      "a declared absence must not trigger the OpenStreetMap fallback query either"
    );
  } finally {
    global.fetch = realFetch;
  }
});

test("loadAllLayers: an artefact that says nothing about a layer still uses the curated fallback", async () => {
  // Silence is not a declaration: an older artefact without a status block must
  // keep the existing behaviour, or every published deployment before this
  // change would start abstaining.
  const realFetch = global.fetch;
  global.fetch = async () => {
    throw new Error("simulated network failure");
  };
  try {
    const { layerStatus } = await loadAllLayers(snapshotPOI, { layers: {}, status: {} });
    assert.equal(layerStatus.stays, "snapshot");
  } finally {
    global.fetch = realFetch;
  }
});

// --- #290: tourist information is a deduplicated union of two catalogues ------

const infoGraph = (...records) => ({
  "@graph": records.map(([id, title, lat, lon]) => ({ id, title, location: { latitude: lat, longitude: lon } })),
});

test("loadAllLayers: the info layer unions BOTH municipal catalogues and deduplicates on the record id", async () => {
  const realFetch = global.fetch;
  // 201105 collapsed to one record; 206577 publishes three, INCLUDING that one.
  const byUrl = {
    "201105": infoGraph(["178759", "Barajas T4", 40.4519, -3.5860]),
    "206577": infoGraph(
      ["178759", "Barajas T4", 40.4519, -3.5860],
      ["7805", "Centro de Turismo Plaza Mayor", 40.4158, -3.7074],
      ["11209095", "Centro de Turismo de Sol. Comunidad de Madrid", 40.4166, -3.7028],
    ),
  };
  global.fetch = async (url) => {
    const key = Object.keys(byUrl).find((k) => String(url).includes(k));
    if (!key) throw new Error("simulated network failure");
    return { ok: true, json: async () => byUrl[key] };
  };
  try {
    const { points, layerStatus } = await loadAllLayers({ museum: [], info: [], stay: [] });
    const info = points.filter((p) => p.type === "info");
    assert.equal(layerStatus.info, "live");
    assert.equal(info.length, 3, "the union, not the larger catalogue copied over the smaller one");
    assert.equal(new Set(info.map((p) => p.id)).size, 3, "no record is published twice");
    assert.ok(info.some((p) => p.name === "Centro de Turismo de Sol. Comunidad de Madrid"),
      "offices run by other administrations are part of the declared universe");
  } finally {
    global.fetch = realFetch;
  }
});

test("loadAllLayers: one broken info catalogue fails the layer closed, it is never silently dropped", async () => {
  const realFetch = global.fetch;
  global.fetch = async (url) => {
    if (String(url).includes("206577")) throw new Error("simulated catalogue outage");
    if (String(url).includes("201105")) return { ok: true, json: async () => infoGraph(["178759", "Barajas T4", 40.4519, -3.586]) };
    throw new Error("simulated network failure");
  };
  try {
    const { points, layerStatus } = await loadAllLayers({ museum: [], info: [], stay: [] });
    assert.equal(layerStatus.info, "unavailable");
    assert.equal(points.some((p) => p.type === "info"), false, "a partial universe is never published as the layer");
  } finally {
    global.fetch = realFetch;
  }
});

test("the deployment builder declares both catalogues and unions them on the record id", () => {
  const builder = fs.readFileSync(new URL("../scripts/build_runtime_poi.mjs", import.meta.url), "utf8");
  assert.match(builder, /206577-0-oficinas-turismo/);
  assert.match(builder, /const INFO_CATALOGUES = \[/);
  assert.match(builder, /if \(!byId\.has\(point\.id\)\) byId\.set\(point\.id, point\);/);
  // The floor is applied to the union, which is the universe the layer claims.
  assert.match(builder, /points\.length < infoFloor/);
  // Every member catalogue is validated on its own, so one bad catalogue fails closed.
  assert.match(builder, /function validatedInfoCatalogue\(catalogue, data\)/);
});
