import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import {
  loadAllLayers, parseCrtmStations, crtmStationQuery, parseBiciMadCsv,
  parseBiciMadGeoJson,
  parseMadridOpenData, unionInfoCatalogues, officialRecordId, MADRID_INFO_CATALOGUES,
  contentFingerprint, registerEditionIdentity,
} from "../js/data.js";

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
  const repeatedBase = parseBiciMadCsv(biciCsv(ok, ok));
  assert.equal(repeatedBase.points.length, 1, "repeated base rows collapse to one physical station");
  assert.equal(repeatedBase.report.duplicateBaseRows, 1);
  assert.throws(() => parseBiciMadCsv(biciCsv(ok, ok.replace("40.4164", "40.4300"))), /conflicting station records/);
  assert.throws(() => parseBiciMadCsv(biciCsv(ok.replace(";1;23", ";;23"))), /Number/);
  assert.throws(() => parseBiciMadCsv(biciCsv(ok.replace("False", "maybe"))), /No Available/);
  assert.throws(() => parseBiciMadCsv(biciCsv(ok + ";x")), /columns/);
});

test("parseBiciMadCsv: excludes publisher-inactive legacy identifiers but rejects them on active rows", () => {
  const retired = "0;Alcalá;-3.70 40.42;508-old - Alcalá;False;508-old;0;0";
  const { points, report } = parseBiciMadCsv(biciCsv(retired));
  assert.deepEqual(points, []);
  assert.deepEqual(report.excluded, [{ row: 2, number: "508-old", reason: "inactive" }]);
  assert.throws(() => parseBiciMadCsv(biciCsv(retired.replace(/^0;/, "1;"))), /invalid station Number on row 2/);
  assert.throws(() => parseBiciMadCsv(biciCsv(retired.replace(/^0;/, "unknown;"))), /unknown Activate code on row 2/);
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

test("parseBiciMadCsv: rejects malformed quoting and duplicate normalized header fields", () => {
  const ok = "1;Sol;-3.7054 40.4164;1 - Sol;False;1;23;0";
  assert.throws(() => parseBiciMadCsv(biciCsv(ok.replace("Sol;", '"Sol;'))), /quoting/);
  assert.throws(() => parseBiciMadCsv(biciCsv(ok.replace("1 - Sol", '1 - "Sol"'))), /quoting/);
  assert.throws(() => parseBiciMadCsv(biciCsv(ok.replace("Sol;", '"Sol"x;'))), /quoting/);
  const header = "Activate;Address;PosicionSTR;Name;NoAvailable;Number;TotalBases;IT_VIRTUAL";
  for (const bad of [
    header + ";Number",
    header.replace("TotalBases", "Number"),
  ]) {
    assert.throws(() => parseBiciMadCsv(bad + "\r\n" + ok), /duplicate normalized fields/, bad);
  }
  assert.equal(parseBiciMadCsv(header.replace("Name", "name") + "\r\n" + ok).points.length, 1,
    "header normalization accepts casing changes without weakening the required field set");
  assert.equal(parseBiciMadCsv(header + ";Extra\r\n" + ok + ";catalogue note").points.length, 1,
    "publisher additions remain parseable when the structural fields stay intact");
});

test("parseBiciMadCsv: catalogued EMT schema keeps anchors and station state, excludes retired/planned records", () => {
  const header = "IdStation;Activate;Address;PosicionSTR;Posicion;Name;No Available;number;TotalBases;State;POINT_X;POINT_Y";
  const rows = [
    "S-1;1;Sol;-3.7035 40.4169;POINT (-3.7035 40.4169);Sol;0;1;27;IN_SERVICE;-3.7035;40.4169",
    "S-2;1;Atocha;-3.689 40.406;POINT (-3.689 40.406);Atocha;1;2;31;MAINTENANCE;-3.689;40.406",
    "S-3;1;Retired;-3.69 40.41;POINT (-3.69 40.41);Retired;0;3;0;END_OF_LIFE;-3.69;40.41",
    "S-4;1;Planned;-3.69 40.41;POINT (-3.69 40.41);Planned;0;4;0;PLANNED;-3.69;40.41",
  ];
  const { points, report } = parseBiciMadCsv([header, ...rows].join("\n"));
  assert.deepEqual(points.map((point) => point.stationNumber), ["1", "2"]);
  assert.equal(points[0].anchorCount, 27);
  assert.equal(points[1].publisherNoAvailable, true);
  assert.equal(points[1].sourceState, "MAINTENANCE");
  assert.deepEqual(report.excluded.map((row) => row.reason), ["inactive", "inactive"]);
});

test("parseBiciMadGeoJson: current EMT feature geometry remains WGS84 and station identity is preserved", () => {
  const { points } = parseBiciMadGeoJson({
    type: "FeatureCollection",
    features: [{
      type: "Feature",
      geometry: { type: "Point", coordinates: [-3.7035, 40.4169] },
      properties: { Number: "8012", Name: "Virtual station", State: "IN_SERVICE", TotalBases: "12", IT_VIRTUAL: "1" },
    }],
  });
  assert.equal(points.length, 1);
  assert.equal(points[0].stationNumber, "8012");
  assert.deepEqual([points[0].lat, points[0].lon], [40.4169, -3.7035]);
  assert.equal(points[0].anchorCount, 12);
  assert.equal(points[0].isVirtual, true);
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

// The two catalogues publish DIFFERENT records at the same position, and share
// one record at different positions. A union keyed on a position in `@graph`
// satisfies neither: it deletes a real tourist office that happens to sit where
// another catalogue also has a record, and it keeps the shared record twice.
// This is the real shape of the two catalogues on 6 December 2026: 206577's
// first record is Plaza Mayor (7805), and the record it shares with 201105
// (178759) is its ninth.
test("loadAllLayers: different records at the same position both survive the union", async () => {
  const realFetch = global.fetch;
  const byUrl = {
    "201105": infoGraph(["178759", "Barajas T4", 40.4519, -3.5860]),
    "206577": infoGraph(
      ["7805", "Centro de Turismo Plaza Mayor", 40.4158, -3.7074],
      ["3344", "Faro de Moncloa", 40.4352, -3.7196],
      ["178759", "Barajas T4", 40.4519, -3.5860],
    ),
  };
  global.fetch = async (url) => {
    const key = Object.keys(byUrl).find((k) => String(url).includes(k));
    if (!key) throw new Error("simulated network failure");
    return { ok: true, json: async () => byUrl[key] };
  };
  try {
    const { points } = await loadAllLayers({ museum: [], info: [], stay: [] });
    const info = points.filter((p) => p.type === "info");
    assert.deepEqual(info.map((p) => p.recordId).sort(), ["178759", "3344", "7805"]);
    assert.ok(info.some((p) => p.name === "Centro de Turismo Plaza Mayor"),
      "a real tourist office must not be deleted for sharing an index with another catalogue's record");
    // The record BOTH catalogues publish appears once, under the first
    // catalogue's attribution, not once per catalogue.
    const shared = info.filter((p) => p.recordId === "178759");
    assert.equal(shared.length, 1);
    assert.equal(shared[0].catalogue, "201105");
  } finally {
    global.fetch = realFetch;
  }
});

test("a record the publisher gives no id is never deduplicated against another", async () => {
  const realFetch = global.fetch;
  const anonymous = (title, lat, lon) => ({ title, location: { latitude: lat, longitude: lon } });
  const byUrl = {
    "201105": { "@graph": [anonymous("Sin identificador A", 40.4100, -3.7000)] },
    "206577": { "@graph": [anonymous("Sin identificador B", 40.4200, -3.7100)] },
  };
  global.fetch = async (url) => {
    const key = Object.keys(byUrl).find((k) => String(url).includes(k));
    if (!key) throw new Error("simulated network failure");
    return { ok: true, json: async () => byUrl[key] };
  };
  try {
    const info = (await loadAllLayers({ museum: [], info: [], stay: [] })).points.filter((p) => p.type === "info");
    assert.equal(info.length, 2, "an absent identity is not evidence of sameness");
    assert.deepEqual(info.map((p) => p.recordId), [null, null]);
    assert.equal(new Set(info.map((p) => p.id)).size, 2, "each keeps a key scoped to its own catalogue");
  } finally {
    global.fetch = realFetch;
  }
});

test("the official record id is the catalogue's own, never a position", () => {
  assert.equal(officialRecordId({ id: "178759" }), "178759");
  assert.equal(officialRecordId({ id: " 7805 " }), "7805");
  assert.equal(officialRecordId({ id: "" }), null);
  assert.equal(officialRecordId({}), null);
  assert.equal(officialRecordId(null), null);
});

test("the builder and the browser fallback parse one catalogue into the same universe", () => {
  // Semantic parity: the same bytes must yield the same records, the same
  // official identities and the same attribution on both paths. Only the
  // provenance marker differs, which is the point of the marker.
  const graph = infoGraph(
    ["178759", "Barajas T4", 40.4519, -3.5860],
    ["7805", "Plaza Mayor", 40.4158, -3.7074],
  );
  const published = parseMadridOpenData(graph, "info", "published", "201105");
  const live = parseMadridOpenData(graph, "info", "live", "201105");

  assert.deepEqual(published.map((p) => p.recordId), live.map((p) => p.recordId));
  assert.deepEqual(published.map((p) => p.name), live.map((p) => p.name));
  assert.deepEqual(published.map((p) => p.operator), live.map((p) => p.operator));
  assert.deepEqual(published.map((p) => p.id), ["info-published-178759", "info-published-7805"]);
  assert.deepEqual(live.map((p) => p.id), ["info-live-178759", "info-live-7805"]);

  // And the union helper is the same function, so both reach the same universe.
  const other = parseMadridOpenData(infoGraph(["7805", "Plaza Mayor", 40.4158, -3.7074]), "info", "published", "206577");
  assert.deepEqual(
    unionInfoCatalogues([published, other]).map((p) => p.recordId).sort(),
    ["178759", "7805"],
  );
});

test("both callers union the same two catalogues, in the same order", () => {
  assert.deepEqual(MADRID_INFO_CATALOGUES.map((c) => c.id), ["201105", "206577"]);
  const data = fs.readFileSync(new URL("../js/data.js", import.meta.url), "utf8");
  // The fallback resolves each catalogue's URL from the one source table.
  assert.match(data, /LIVE_SOURCES\[catalogue\.urlKey\]/);
});

test("the deployment builder declares both catalogues and unions them on the record id", () => {
  const builder = fs.readFileSync(new URL("../scripts/build_runtime_poi.mjs", import.meta.url), "utf8");
  assert.match(builder, /206577-0-oficinas-turismo/);
  // The catalogues and the union come from js/data.js, so the published artefact
  // and the browser fallback can never disagree about which records exist.
  assert.match(builder, /lensData\.MADRID_INFO_CATALOGUES/);
  assert.match(builder, /lensData\.unionInfoCatalogues\(perCatalogue\)/);
  assert.doesNotMatch(builder, /byId\.set\(point\.id, point\)/, "no second, drifting union implementation");
  // The floor is applied to the union, which is the universe the layer claims.
  assert.match(builder, /points\.length < infoFloor/);
  // Every member catalogue is validated on its own, so one bad catalogue fails closed.
  assert.match(builder, /function validatedInfoCatalogue\(catalogue, data\)/);
});

// -------------------------------------------------- accommodation composition
// #290 review point 4: the card that shows an accommodation count must be able
// to say which subset of the register it is showing, and from which source
// editions, without inferring either from the deployment date.
test("loadAllLayers: the accommodation composition is carried only when the loaded layer is the published artefact", async () => {
  const realFetch = global.fetch;
  global.fetch = async () => { throw new Error("simulated network failure"); };
  const composition = { published: 1027, candidates: 1187, unresolved: 160, register_retrieved_at: "2026-12-06T22:06:29Z", callejero_edition: "2026-11-29" };
  const runtimePOI = {
    layers: { stay: [{ id: "r1", name: "Registered hotel", lat: 40.41, lon: -3.7, stayKind: "hotel" }] },
    status: { stay: { ok: true, count: 1, composition } },
  };
  try {
    const published = await loadAllLayers(snapshotPOI, runtimePOI);
    assert.equal(published.layerStatus.stays, "published");
    assert.deepEqual(published.composition.stay, composition);

    // No published accommodation layer: the browser read the committed
    // crosswalk itself, which carries no metadata file, so nothing is stated.
    const unpublished = await loadAllLayers(snapshotPOI, { layers: {}, status: {} });
    assert.notEqual(unpublished.layerStatus.stays, "published");
    assert.equal(unpublished.composition.stay, null);
  } finally {
    global.fetch = realFetch;
  }
});

test("the accommodation card states the subset and the source dates, and never the deployment date", async () => {
  const app = fs.readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  assert.match(app, /stayComposition = composition\?\.stay \?\? null/);
  // The published foot carries the subset; it does not say "deployment
  // snapshot" when the artefact states its composition.
  assert.match(app, /publishedFoot: stayCompositionFoot\(\)/);
  assert.match(app, /of \$\{licenceNumber\(c\.candidates\)\} registered establishments/);
  // The zeros statement the review asked for, verbatim in the note.
  assert.match(app, /a zero of the subset drawn here, not demonstrated absence of accommodation in the territory/);
  // Two distinct source dates, neither of them the deployment date.
  assert.match(app, /callejero edition of \$\{edition\}/);
  assert.match(app, /publisher declares no edition date/);
});

// #290: the identity a live read of the committed crosswalk states about itself.
// A session saved against one edition and restored against another must not be
// told the two are the same evidence, and two reads of the SAME edition must not
// be told they differ.
test("the register edition identity names the contract AND the contents", () => {
  const edition = {
    contract_version: "1.0.0",
    counts: { resolved: 2 },
    records: [
      { signatura: "AM-1", state: "RESOLVED", denominacion: "Hotel A", lat: 40.41, lon: -3.70 },
      { signatura: "AM-2", state: "RESOLVED", denominacion: "Hotel B", lat: 40.42, lon: -3.69 },
    ],
  };
  const same = JSON.parse(JSON.stringify(edition));
  const second = JSON.parse(JSON.stringify(edition));
  second.records[1].denominacion = "Hotel B (second edition)";

  assert.equal(registerEditionIdentity(edition), registerEditionIdentity(same),
    "the same edition read twice is the same evidence: no clock, no per-read value");
  assert.match(registerEditionIdentity(edition), /^1\.0\.0\+fp[0-9a-f]{14}$/);
  assert.notEqual(registerEditionIdentity(edition), registerEditionIdentity(second),
    "two editions that both declare 1.0.0 are NOT the same evidence");
  assert.equal(registerEditionIdentity(edition).startsWith("1.0.0+"), true,
    "the declared contract stays readable in the identity");
  assert.equal(registerEditionIdentity(null), null);
  assert.match(registerEditionIdentity({ records: [] }), /^fp[0-9a-f]{14}$/,
    "a file with no declared contract is still identified by its contents");
  assert.notEqual(contentFingerprint(edition), contentFingerprint(second));
});

test("the edition fingerprint is declared as a content identifier, not as authenticity", () => {
  const source = fs.readFileSync(new URL("../js/data.js", import.meta.url), "utf8");
  assert.match(source, /NON-CRYPTOGRAPHIC content identifier/);
  assert.match(source, /It is NOT a SHA-256 and it is NOT an authenticity guarantee/);
  // 14 hex characters, not 64: it cannot be mistaken for a SHA-256 digest.
  assert.equal(contentFingerprint({ a: 1 }).length, 14);
  assert.match(contentFingerprint({ a: 1 }), /^[0-9a-f]{14}$/);
});

test("a live accommodation read reports the edition identity, never the page's clock", async () => {
  const realFetch = global.fetch;
  const register = {
    contract_version: "1.0.0",
    records: [{ signatura: "AM-1", state: "RESOLVED", denominacion: "Hotel A", lat: 40.41, lon: -3.70, stay_kind: "hotel" }],
  };
  global.fetch = async (url) => {
    if (String(url).includes("madrid_registered_establishments")) {
      return { ok: true, json: async () => register };
    }
    throw new Error("simulated network failure");
  };
  try {
    const first = await loadAllLayers({ museum: [], info: [] });
    const second = await loadAllLayers({ museum: [], info: [] });
    assert.equal(first.layerStatus.stays, "live");
    assert.equal(first.sourceVersions.stay, registerEditionIdentity(register));
    assert.equal(first.sourceVersions.stay, second.sourceVersions.stay,
      "two reads of the same committed file state the same source version");
    assert.doesNotMatch(String(first.sourceVersions.stay), /\d{4}-\d{2}-\d{2}T/,
      "the identity is not a retrieval timestamp");
  } finally {
    global.fetch = realFetch;
  }
});

test("a read that did not resolve the register live states no stay source version", async () => {
  const realFetch = global.fetch;
  global.fetch = async () => { throw new Error("simulated network failure"); };
  try {
    const { layerStatus, sourceVersions } = await loadAllLayers({ museum: [], info: [], stay: [{ id: "s1", name: "Snapshot stay", lat: 40.41, lon: -3.69 }] });
    assert.equal(layerStatus.stays, "snapshot");
    assert.equal(sourceVersions.stay, null, "only a live read of the crosswalk can state its edition");
  } finally {
    global.fetch = realFetch;
  }
});
