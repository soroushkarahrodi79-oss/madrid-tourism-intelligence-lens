// Two points that resolved to "no ámbito" while detached polygon parts were
// encoded as holes. Exercised through the runtime's own containment.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { AMBITO_STATE, ambitoContaining, createPlanningIndex } from "../js/planning-ambito.js";

const read = (name) => JSON.parse(readFileSync(new URL(`../data/planning/${name}`, import.meta.url), "utf8"));
const index = createPlanningIndex({ geometry: read("madrid_ambitos.geojson"), state: read("madrid_ambito_state.json") });

for (const [code, lon, lat] of [
  ["API.19.01", -3.613239, 40.396586],
  ["API.02.14", -3.683005, 40.389786],
]) {
  test(`a point in a detached part of ${code} resolves to it`, () => {
    const result = ambitoContaining({ lon, lat }, index);
    assert.equal(result.state, AMBITO_STATE.RESOLVED);
    assert.equal(result.ambitoCode, code);
  });
}
