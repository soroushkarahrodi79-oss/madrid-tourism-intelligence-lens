// Preload for the transport-classification integration test: replaces global
// fetch so scripts/build_runtime_poi.mjs runs offline, and answers the BiciMAD
// URL with ONE chosen failure mode (TRANSPORT_STUB). Every other source answers
// 503, which the builder already tolerates per layer; CRTM is answered by the
// same mock service the reconciliation test uses, so the build completes.
import { makeCrtmRouter } from "./crtm_mock_service.mjs";

const mode = process.env.TRANSPORT_STUB ?? "connection_failed";
const router = makeCrtmRouter({ metro: { hooks: {} }, cercanias: { hooks: {} } });

function bikeAnswer() {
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
    default:
      throw new Error(`unknown TRANSPORT_STUB mode: ${mode}`);
  }
}

globalThis.fetch = async (url) => {
  const target = String(url);
  if (target.includes("estacionesbicimad")) return bikeAnswer();
  const body = await router.route(target);
  if (body === null) return new Response("unavailable", { status: 503 });
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
};
