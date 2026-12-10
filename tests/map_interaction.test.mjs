import assert from "node:assert/strict";
import { test } from "node:test";
import modes from "../js/modes.js";

const { mapInteractionCapabilities, resolveMapTool } = modes;
const capabilities = (overrides = {}) => mapInteractionCapabilities({
  mode: "COMPARE", scope: "LENS", lensBEnabled: true, historical: false, polygon: false, ...overrides,
});

test("lens tools follow the workspace scope, historical mode and selected geometry", () => {
  assert.deepEqual(capabilities(), { lens: true, compare: true, move: true });
  assert.deepEqual(capabilities({ mode: "PLACE" }), { lens: true, compare: false, move: true });
  assert.deepEqual(capabilities({ lensBEnabled: false }), { lens: true, compare: false, move: true });
  assert.deepEqual(capabilities({ polygon: true }), { lens: true, compare: true, move: false });
  for (const context of [{ mode: "CITY" }, { scope: "AMBITO" }, { historical: true }]) {
    assert.deepEqual(capabilities(context), { lens: false, compare: false, move: false });
  }
});

test("one map tool owns a gesture and inadmissible operations return to Explore", () => {
  const tool = (requested, sketch, context) =>
    resolveMapTool({ requested, sketch, capabilities: capabilities(context) });
  assert.equal(tool("move", false), "move");
  assert.equal(tool("move", false, { polygon: true }), "explore");
  assert.equal(tool("move", false, { historical: true }), "explore");
  assert.equal(tool("pan", false, { mode: "CITY" }), "pan");
  assert.equal(tool("explore", true, { polygon: true }), "sketch");
  assert.equal(tool("explore", true, { scope: "AMBITO" }), "explore");
});
