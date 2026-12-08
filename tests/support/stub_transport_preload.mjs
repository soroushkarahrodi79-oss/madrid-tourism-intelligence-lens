// Preload for the transport-classification integration test: replaces global
// fetch so scripts/build_runtime_poi.mjs runs offline, and answers the BiciMAD
// URL with ONE chosen failure mode (TRANSPORT_STUB). Every other source answers
// 503, which the builder already tolerates per layer; CRTM is answered by the
// same mock service the reconciliation test uses, so the build completes.
import { makeCrtmRouter } from "./crtm_mock_service.mjs";

const mode = process.env.TRANSPORT_STUB ?? "connection_failed";
const router = makeCrtmRouter({ metro: { n: 138, hooks: {} }, cercanias: { n: 20, hooks: {} } });

function bikeAnswer(target) {
  switch (mode) {
    case "connection_failed":
      // What Node's fetch really throws for an unreachable host.
      throw Object.assign(new TypeError("fetch failed"), { cause: { message: "connect ETIMEDOUT" } });
    case "dns":
      throw Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error("getaddrinfo ENOTFOUND datos.emtmadrid.es"), { code: "ENOTFOUND" }) });
    case "timeout":
      throw Object.assign(new Error("This operation was aborted"), { name: "AbortError" });
    case "http_503":
      return new Response("unavailable", { status: 503 });
    case "http_404":
      return new Response("not found", { status: 404 });
    case "http_429":
      return new Response("rate limited", { status: 429 });
    case "http_403":
      return new Response("forbidden", { status: 403 });
    case "corrupt_csv":
      // The publisher answered with something that is not the station CSV.
      return new Response("<html><body>maintenance</body></html>", { status: 200, headers: { "content-type": "text/html" } });
    case "ok": {
      // The real column contract, in the publisher's own order.
      const header = "Activate;Address;PosicionSTR;Name;NoAvailable;Number;TotalBases;IT_VIRTUAL";
      const rows = Array.from({ length: 300 }, (_, i) =>
        `1;Calle ${i};-3.70 40.42;Station ${i};False;${i + 1};24;0`);
      return new Response([header, ...rows].join("\n"), { status: 200, headers: { "content-type": "text/csv" } });
    }
    case "metro_failure":
    case "cercanias_failure":
      return bikeAnswer("current_schema");
    case "current_schema": {
      const header = "IdStation;Activate;Address;PosicionSTR;Posicion;Name;No Available;number;TotalBases;State;POINT_X;POINT_Y";
      const rows = Array.from({ length: 300 }, (_, i) =>
        `ID-${i};1;Calle ${i};-3.70 40.42;POINT (-3.70 40.42);Station ${i};0;${i + 1};24;IN_SERVICE;-3.70;40.42`);
      return new Response([header, ...rows].join("\n"), { status: 200, headers: { "content-type": "text/csv" } });
    }
    case "first_route_503":
      if (target.includes("bikestationbicimad_csv.csv")) return new Response("unavailable", { status: 503 });
      if (target.includes("bikestationbicimad_geojson.json")) {
        const features = Array.from({ length: 300 }, (_, i) => ({
          type: "Feature", geometry: { type: "Point", coordinates: [-3.70, 40.42] },
          properties: { Number: String(i + 1), Name: `Station ${i + 1}`, Activate: "1", State: "IN_SERVICE", TotalBases: "24" },
        }));
        return new Response(JSON.stringify({ type: "FeatureCollection", features }), { status: 200, headers: { "content-type": "application/geo+json" } });
      }
      return new Response("unavailable", { status: 503 });
    default:
      throw new Error(`unknown TRANSPORT_STUB mode: ${mode}`);
  }
}

globalThis.fetch = async (url) => {
  const target = String(url);
  if (/datos\.emtmadrid\.es|208327-2-transporte-bicicletas/.test(target)) return bikeAnswer(target);
  if (mode === "metro_failure" && target.includes("M4_Red")) {
    throw Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error("connect ETIMEDOUT"), { code: "ETIMEDOUT" }) });
  }
  if (mode === "cercanias_failure" && target.includes("M5_Red")) {
    throw Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error("connect ETIMEDOUT"), { code: "ETIMEDOUT" }) });
  }
  const body = await router.route(target);
  if (body === null) return new Response("unavailable", { status: 503 });
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
};
