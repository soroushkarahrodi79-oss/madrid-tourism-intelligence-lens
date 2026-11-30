#!/usr/bin/env node
// WHY THIS EXISTS. A deployment that publishes with warnings exits green and
// says nothing to a person: the only trace was a line buried in the build log
// and a field inside data/deployment_manifest.json on the published site. The
// pedestrian-counter layer therefore went missing in public repeatedly without
// anyone being told. This step turns that silence into a GitHub Actions job
// summary, which is the one surface a person actually sees next to a green run.
//
// IT REPORTS, IT NEVER BLOCKS. Whether a degraded source may ship is decided by
// scripts/validate_deployment.mjs against data/source_registry.json; this script
// must not add a second, divergent opinion, so it always exits 0 and only reads.
// It adds no network request and no new secret or channel.

import fs from "node:fs";
import path from "node:path";

const MANIFEST_PATH = path.join("data", "deployment_manifest.json");
const PEDESTRIAN_PATH = path.join("data", "pedestrian_activity.json");

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function bullets(title, items) {
  if (!items.length) return "";
  return `### ${title}\n\n${items.map((item) => `- ${item}`).join("\n")}\n\n`;
}

const manifest = readJson(MANIFEST_PATH);
const pedestrian = readJson(PEDESTRIAN_PATH);

const validation = manifest?.validation ?? {};
const errors = Array.isArray(validation.errors) ? validation.errors.map(String) : [];
const warnings = Array.isArray(validation.warnings) ? validation.warnings.map(String) : [];
const buildState = manifest?.build_state ?? "unknown";

// A ROUTE THAT FAILED IS A FACT EVEN WHEN ANOTHER ROUTE RESCUED THE RUN. When
// the CSV fallback succeeds, the layer is available, the validator raises no
// warning and the portal's refusal of the API route would otherwise be reported
// nowhere at all. The builder keeps it in the artifact; this reads it back.
const retrievalErrors = Array.isArray(pedestrian?.source?.retrievalErrors)
  ? pedestrian.source.retrievalErrors.map(String)
  : [];
const degradedRoutes = retrievalErrors.map(
  (detail) => `Permanent pedestrian counters: a retrieval route failed (${detail})`
);

const notable = buildState !== "pass" || errors.length > 0 || warnings.length > 0 || degradedRoutes.length > 0;

let summary = "";
if (!manifest) {
  summary =
    `## Deployment evidence: no manifest\n\n` +
    `\`${MANIFEST_PATH}\` is missing or unparseable, so this run cannot be audited from its summary.\n\n`;
} else if (notable) {
  summary =
    `## Deployment evidence: ${buildState} with notices\n\n` +
    `Commit \`${String(manifest.commit ?? "unknown").slice(0, 12)}\` · ` +
    `${errors.length} error(s), ${warnings.length} warning(s), ${degradedRoutes.length} degraded route(s).\n\n` +
    bullets("Errors", errors) +
    bullets("Warnings", warnings) +
    bullets("Degraded source routes (not blocking)", degradedRoutes) +
    `Full record: \`${MANIFEST_PATH}\`, published with the site.\n\n`;
} else {
  summary = `## Deployment evidence: clean\n\nNo errors, warnings or degraded source routes in this build.\n\n`;
}

process.stdout.write(summary);

const summaryFile = process.env.GITHUB_STEP_SUMMARY;
if (summaryFile) {
  try {
    fs.appendFileSync(summaryFile, summary, "utf8");
  } catch (error) {
    // Reporting must never be the reason a deployment fails.
    process.stdout.write(`[deployment-warnings] could not write the job summary: ${error}\n`);
  }
}

process.exit(0);
