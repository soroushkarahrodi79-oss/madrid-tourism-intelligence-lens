#!/usr/bin/env node
/**
 * Scheduled refresh of the committed source snapshots (T05).
 *
 *     REGISTRY -> RUN THE EXISTING BUILDER -> COMPARE IGNORING CLOCKS
 *         -> WRITE retrieved_at ONLY -> VALIDATE -> WRITE A REVIEWABLE REPORT
 *
 * This script ORCHESTRATES. It does not fetch, parse or interpret any source:
 * every figure still comes from the builder the registry already names for that
 * source (`scripts/build_*.py`), unchanged. If a builder is wrong, this script
 * is wrong in exactly the same way, which is the point: there is no second
 * ingestion path to drift from the first.
 *
 * What it deliberately does NOT do
 * --------------------------------
 * 1. It never pushes, commits, merges or deploys. It leaves a dirty working
 *    tree and a report; the workflow that calls it opens a DRAFT pull request
 *    and a human reviews the diff. Merging is publication in this project.
 * 2. It never rewrites a guardrail. `expected_source_totals`,
 *    `expected_counts`, `reference_date` and every other pinned number stay as
 *    they are even when the new snapshot contradicts them. A contradiction is
 *    REPORTED as a line a human must edit, because those pins exist precisely
 *    to make a change visible, and a script that updates its own alarm is not
 *    an alarm. The single registry field this script writes is `retrieved_at`,
 *    which is a clock, not a claim about the data.
 * 3. It never invents freshness. `retrieved_at` is copied from the artifact's
 *    own sidecar (`retrieved_at`, or `generated_at` where the builder names it
 *    that), never from this process's clock.
 *
 * Timestamp-only churn
 * --------------------
 * Every builder stamps its retrieval clock into the sidecar, so re-running one
 * always produces a different file even when the publisher changed nothing.
 * Comparing the artifacts with those clock fields removed is what separates
 * "the source changed" from "we looked again", and it is what keeps a monthly
 * cron from opening twelve empty pull requests a year.
 *
 * Schema change
 * -------------
 * A builder that meets a shape it does not recognise fails loudly by design
 * (an unseen licence TIPO, a series that left its statistical operation, a
 * missing column). That non-zero exit is surfaced here with the tail of its
 * output and makes this script exit non-zero, so the run is red and the report
 * says which source and why.
 *
 * Usage
 * -----
 *     node scripts/refresh_sources.mjs                      # all refreshable sources
 *     node scripts/refresh_sources.mjs --only hotel_demand
 *     node scripts/refresh_sources.mjs --dry-run            # build, compare, restore
 *     node scripts/refresh_sources.mjs --report refresh-report.md
 *     node scripts/refresh_sources.mjs --changed-paths-out refresh-paths.txt
 *     node scripts/refresh_sources.mjs --list
 *
 * Exit codes: 0 all good; 1 a builder failed, deployment validation failed, or
 * a pinned registry value is contradicted; 2 a usage or environment problem.
 *
 * Environment: REFRESH_SOURCES_PYTHON overrides the interpreter (default
 * `python3`; `python` on Windows runners, and a stub when testing this
 * orchestrator without network access).
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// The sources this script is allowed to re-run, and why each one is safe to
// automate. A source absent from this table is NOT refreshed, whatever the
// registry says, so adding one is a reviewed decision rather than a side effect
// of editing JSON.
//
// Admission rules (T05): a public HTTPS route, no credential, no HTML scraping,
// a builder that fails closed on shape change, and a committed artifact the
// deployment gate already verifies.
const REFRESHABLE = [
  {
    id: "hotel_demand",
    why:
      "INE Tempus3 JSON API, series pinned by code with their statistical operation verified. " +
      "No key, no scraping, no third-party Python dependency.",
    pythonDeps: [],
    // The sidecar field that carries the retrieval clock for this source.
    retrievedAtField: "retrieved_at",
    // Pinned registry values this script checks against the new snapshot and
    // reports, never rewrites.
    pins: [{ field: "reference_date", observe: observeHotelDemandReferenceDate }],
  },
  {
    id: "vut_licences",
    why:
      "datos.madrid.es / geoportal.madrid.es static XLSX + SHP downloads over HTTPS, CC BY 4.0, " +
      "no credential. Needs shapely and pyproj at build time (reprojection and barrio containment).",
    pythonDeps: ["shapely", "pyproj"],
    retrievedAtField: "retrieved_at",
    pins: [
      { field: "expected_source_totals.licences", observe: (a) => a?.counts?.licences ?? null },
      { field: "expected_source_totals.units", observe: (a) => a?.counts?.vut_units ?? null },
    ],
  },
  {
    id: "urban_licences",
    why:
      "datos.madrid.es CKAN catalogue API plus the published CSV register, standard-library HTTP, " +
      "no credential. Resolves against the COMMITTED callejero crosswalk, which this run does not " +
      "refresh, so the locations are as fresh as that crosswalk and no fresher.",
    pythonDeps: [],
    retrievedAtField: "generated_at",
    // The sidecar hashes the whole artifact, including its generated_at clock.
    // Compare the artifact itself after clock stripping and avoid treating the
    // derived sidecar hash as a second content change.
    ignoreDerivedArtifactFingerprint: true,
    pins: [],
  },
];

// Keys whose value is a clock rather than evidence. Removed from both sides
// before an artifact is compared, at any depth.
const CLOCK_KEYS = new Set(["retrieved_at", "generated_at"]);

function observeHotelDemandReferenceDate(artifact) {
  const observations = Array.isArray(artifact?.observations) ? artifact.observations : [];
  const periods = observations.map((entry) => entry?.period).filter((p) => typeof p === "string");
  if (!periods.length) return null;
  // ISO months sort lexicographically, so the maximum string is the latest month.
  return periods.reduce((latest, period) => (period > latest ? period : latest));
}

function stripClocks(value) {
  if (Array.isArray(value)) return value.map(stripClocks);
  if (value && typeof value === "object") {
    const out = {};
    for (const [key, entry] of Object.entries(value)) {
      if (CLOCK_KEYS.has(key)) continue;
      out[key] = stripClocks(entry);
    }
    return out;
  }
  return value;
}

export function stripDerivedArtifactFingerprint(value) {
  const comparable = stripClocks(value);
  if (comparable?.fingerprint?.scope === "canonical JSON of the artifact object") {
    delete comparable.fingerprint.value;
  }
  return comparable;
}

function readJsonOrNull(absolute) {
  try {
    return JSON.parse(fs.readFileSync(absolute, "utf8"));
  } catch {
    return null;
  }
}

function comparableOf(absolute, ignoreDerivedArtifactFingerprint = false) {
  const parsed = readJsonOrNull(absolute);
  if (parsed === null) return null;
  const comparable = ignoreDerivedArtifactFingerprint
    ? stripDerivedArtifactFingerprint(parsed)
    : stripClocks(parsed);
  return JSON.stringify(comparable);
}

function getByPath(object, dotted) {
  return dotted.split(".").reduce((node, key) => (node == null ? undefined : node[key]), object);
}

/**
 * Replace one source's `retrieved_at` IN THE REGISTRY TEXT.
 *
 * Re-serialising the parsed registry would be a far shorter function and a much
 * worse change: `JSON.stringify` rewrites `-3.0` as `-3`, expands the inline
 * arrays the file keeps on one line, and turns a one-line refresh into a
 * thousand-line diff nobody can review. So the edit is textual and surgical,
 * scoped to the window between this source's `"id"` and the next one, and it
 * refuses to guess: zero or several matches return null and are reported.
 */
function replaceRetrievedAt(text, sourceId, value) {
  const idMarker = `"id": ${JSON.stringify(sourceId)}`;
  const start = text.indexOf(idMarker);
  if (start === -1) return null;
  const next = text.indexOf('"id": "', start + idMarker.length);
  const end = next === -1 ? text.length : next;
  const window = text.slice(start, end);
  const pattern = /"retrieved_at": (?:"[^"]*"|null)/g;
  const matches = window.match(pattern);
  if (!matches || matches.length !== 1) return null;
  const replaced = window.replace(pattern, `"retrieved_at": ${JSON.stringify(value)}`);
  return `${text.slice(0, start)}${replaced}${text.slice(end)}`;
}

function parseArgs(argv) {
  const options = {
    only: null,
    dryRun: false,
    list: false,
    skipValidate: false,
    report: null,
    changedPathsOut: null,
    dataDir: "data",
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--only" || arg === "--source") {
      options.only = String(argv[++i] ?? "")
        .split(",")
        .map((id) => id.trim())
        .filter(Boolean);
    } else if (arg === "--dry-run") options.dryRun = true;
    else if (arg === "--list") options.list = true;
    else if (arg === "--skip-validate") options.skipValidate = true;
    else if (arg === "--report") options.report = String(argv[++i] ?? "");
    else if (arg === "--changed-paths-out") options.changedPathsOut = String(argv[++i] ?? "");
    else if (arg === "--data-dir") options.dataDir = String(argv[++i] ?? "data");
    else {
      console.error(`[refresh] unknown argument: ${arg}`);
      return null;
    }
  }
  return options;
}

function runBuilder(source, outDir) {
  const python = process.env.REFRESH_SOURCES_PYTHON || "python3";
  const started = Date.now();
  const result = spawnSync(python, [source.builder, "--out-dir", outDir], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    timeout: 25 * 60 * 1000,
  });
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  return {
    code: result.status === null ? 1 : result.status,
    signal: result.signal ?? null,
    error: result.error ? result.error.message : null,
    output,
    seconds: Math.round((Date.now() - started) / 1000),
  };
}

function tail(text, lines = 25) {
  const rows = String(text ?? "").replace(/\s+$/, "").split(/\r?\n/);
  return rows.slice(-lines).join("\n");
}

function main(argv) {
  const options = parseArgs(argv);
  if (!options) return 2;

  const registryPath = path.join(REPO_ROOT, options.dataDir, "source_registry.json");
  let registryText;
  try {
    registryText = fs.readFileSync(registryPath, "utf8");
  } catch (error) {
    console.error(`[refresh] cannot read ${registryPath}: ${error.message}`);
    return 2;
  }
  const registry = JSON.parse(registryText);
  let registryDirty = false;
  const sources = Array.isArray(registry.sources) ? registry.sources : [];

  const selected = [];
  for (const entry of REFRESHABLE) {
    if (options.only && !options.only.includes(entry.id)) continue;
    const source = sources.find((candidate) => candidate?.id === entry.id);
    if (!source) {
      console.error(`[refresh] ${entry.id}: not present in the registry; refusing to guess its builder`);
      return 2;
    }
    if (!source.builder || !source.artifact || !source.meta_artifact) {
      console.error(`[refresh] ${entry.id}: the registry does not name builder, artifact and meta_artifact`);
      return 2;
    }
    if (source.rebuilt_at_deploy === true) {
      console.error(`[refresh] ${entry.id}: rebuilt at deploy time; a scheduled refresh would be meaningless`);
      return 2;
    }
    selected.push({ ...entry, ...source, builder: source.builder, registryEntry: source });
  }

  if (options.only) {
    const unknown = options.only.filter((id) => !REFRESHABLE.some((entry) => entry.id === id));
    if (unknown.length) {
      console.error(
        `[refresh] not refreshable: ${unknown.join(", ")}. Refreshable: ${REFRESHABLE.map((e) => e.id).join(", ")}`
      );
      return 2;
    }
  }

  if (options.list) {
    for (const entry of selected) {
      console.log(`${entry.id}\t${entry.builder}\t${entry.artifact}`);
      console.log(`  why automatable: ${entry.why}`);
      console.log(`  python deps: ${entry.pythonDeps.length ? entry.pythonDeps.join(" ") : "(standard library only)"}`);
    }
    return 0;
  }

  const results = [];
  let failed = false;

  for (const entry of selected) {
    const artifactAbs = path.join(REPO_ROOT, options.dataDir, entry.artifact);
    const metaAbs = path.join(REPO_ROOT, options.dataDir, entry.meta_artifact);
    const outDir = path.join(options.dataDir, path.dirname(entry.artifact));

    // Keep the committed bytes so a timestamp-only rebuild, a dry run or a
    // failed build leaves the working tree exactly as it was found.
    const backup = [artifactAbs, metaAbs].map((file) => ({
      file,
      existed: fs.existsSync(file),
      bytes: fs.existsSync(file) ? fs.readFileSync(file) : null,
    }));
    const beforeArtifact = comparableOf(artifactAbs);
    const beforeMeta = comparableOf(metaAbs, entry.ignoreDerivedArtifactFingerprint);

    console.log(`[refresh] ${entry.id}: running ${entry.builder}`);
    const run = runBuilder(entry, outDir);

    const result = {
      id: entry.id,
      displayName: entry.display_name ?? entry.id,
      builder: entry.builder,
      artifact: entry.artifact,
      license: entry.license ?? null,
      authority: entry.authority ?? null,
      datasetUrl: entry.dataset_url ?? null,
      updateFrequency: entry.update_frequency ?? null,
      seconds: run.seconds,
      state: "unchanged",
      detail: "",
      output: tail(run.output),
      pinConflicts: [],
      retrievedAt: { from: entry.registryEntry.retrieved_at ?? null, to: null },
    };

    if (run.code !== 0 || run.error) {
      result.state = "failed";
      result.detail =
        run.error ??
        (run.signal ? `killed by ${run.signal} (timeout is 25 minutes)` : `builder exited ${run.code}`);
      failed = true;
      for (const item of backup) {
        if (item.existed) fs.writeFileSync(item.file, item.bytes);
      }
      results.push(result);
      console.error(`[refresh] ${entry.id}: FAILED — ${result.detail}`);
      continue;
    }

    const afterArtifact = comparableOf(artifactAbs);
    const afterMeta = comparableOf(metaAbs, entry.ignoreDerivedArtifactFingerprint);
    const dataChanged = afterArtifact !== beforeArtifact || afterMeta !== beforeMeta;

    if (!dataChanged) {
      result.state = "unchanged";
      result.detail = "the publisher's content is byte-identical once retrieval clocks are ignored";
      for (const item of backup) {
        if (item.existed) fs.writeFileSync(item.file, item.bytes);
      }
      results.push(result);
      console.log(`[refresh] ${entry.id}: unchanged (clocks only) — committed files restored`);
      continue;
    }

    // Content changed. Read the sidecar's own clock and report every pinned
    // registry value the new snapshot contradicts.
    const newMeta = readJsonOrNull(metaAbs) ?? {};
    const newArtifact = readJsonOrNull(artifactAbs) ?? {};
    const observedClock = newMeta[entry.retrievedAtField] ?? getByPath(newMeta, `source.${entry.retrievedAtField}`);
    result.retrievedAt.to = typeof observedClock === "string" ? observedClock : null;

    for (const pin of entry.pins) {
      const pinned = getByPath(entry.registryEntry, pin.field);
      if (pinned === undefined || pinned === null) continue;
      const observed = pin.observe(newArtifact, newMeta);
      if (observed !== null && observed !== undefined && String(observed) !== String(pinned)) {
        result.pinConflicts.push({ field: pin.field, pinned, observed });
      }
    }

    if (options.dryRun) {
      result.state = "changed (dry run, not written)";
      for (const item of backup) {
        if (item.existed) fs.writeFileSync(item.file, item.bytes);
      }
    } else {
      result.state = "changed";
      if (result.retrievedAt.to && result.retrievedAt.to !== result.retrievedAt.from) {
        const rewritten = replaceRetrievedAt(registryText, entry.id, result.retrievedAt.to);
        if (rewritten === null) {
          result.pinConflicts.push({
            field: "retrieved_at",
            pinned: result.retrievedAt.from,
            observed: `${result.retrievedAt.to} (no se pudo localizar una única línea retrieved_at de ${entry.id}; edítala a mano)`,
          });
        } else {
          registryText = rewritten;
          registryDirty = true;
        }
      } else if (!result.retrievedAt.to) {
        result.pinConflicts.push({
          field: "retrieved_at",
          pinned: result.retrievedAt.from,
          observed: `absent from ${entry.meta_artifact} (${entry.retrievedAtField})`,
        });
      }
    }

    if (result.pinConflicts.length) failed = true;
    results.push(result);
    console.log(`[refresh] ${entry.id}: content changed (${result.pinConflicts.length} pinned value(s) contradicted)`);
  }

  const changed = results.filter((entry) => entry.state === "changed");
  if (registryDirty && !options.dryRun) {
    fs.writeFileSync(registryPath, registryText);
    console.log(`[refresh] wrote retrieved_at for ${changed.map((entry) => entry.id).join(", ")}`);
  }

  // Deployment validation. It is the same gate the Pages deployment runs, so a
  // refreshed artifact that would degrade the site is caught here instead of at
  // publication time.
  let validation = null;
  if (!options.skipValidate) {
    const run = spawnSync(process.execPath, ["scripts/validate_deployment.mjs", "--data-dir", options.dataDir], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });
    validation = {
      code: run.status === null ? 1 : run.status,
      output: `${run.stdout ?? ""}${run.stderr ?? ""}`,
    };
    if (validation.code !== 0) failed = true;
    console.log(`[refresh] validate_deployment.mjs exited ${validation.code}`);
  }

  // The exact paths a caller may commit. Written as a list rather than left to
  // `git add -- data`, because the deployment prebuild overwrites
  // data/pedestrian_activity.json, which is a committed "no evidence" stub: a
  // blanket add would quietly commit a deployment snapshot into a refresh.
  if (options.changedPathsOut) {
    const paths = [];
    for (const entry of changed) {
      const source = selected.find((candidate) => candidate.id === entry.id);
      paths.push(path.posix.join(options.dataDir, source.artifact));
      paths.push(path.posix.join(options.dataDir, source.meta_artifact));
    }
    if (registryDirty) paths.push(path.posix.join(options.dataDir, "source_registry.json"));
    fs.writeFileSync(
      path.resolve(REPO_ROOT, options.changedPathsOut),
      paths.length ? `${paths.join("\n")}\n` : ""
    );
    console.log(`[refresh] ${paths.length} path(s) listed in ${options.changedPathsOut}`);
  }

  const report = buildReport({ results, validation, options, failed });
  if (options.report) {
    fs.writeFileSync(path.resolve(REPO_ROOT, options.report), report);
    console.log(`[refresh] report written to ${options.report}`);
  }
  // The report always reaches the log too, and on failure it goes to stderr.
  // The first real run (2026-11-30) showed why: the report held the only copy
  // of the builder's error, the workflow had put it in the run summary alone,
  // and the run log — the one place a failure is read from — said nothing but
  // "builder exited 1". A diagnosis that lives in exactly one place that the
  // caller may not print is not a diagnosis.
  if (failed) console.error(`\n${report}`);
  else if (!options.report) console.log(`\n${report}`);

  return failed ? 1 : 0;
}

function buildReport({ results, validation, options, failed }) {
  const lines = [];
  const changed = results.filter((entry) => entry.state.startsWith("changed"));
  const unchanged = results.filter((entry) => entry.state === "unchanged");
  const broken = results.filter((entry) => entry.state === "failed");
  const conflicts = results.filter((entry) => entry.pinConflicts.length);

  lines.push("## Actualización programada de fuentes");
  lines.push("");
  lines.push(
    `Ejecutado por \`scripts/refresh_sources.mjs\`${options.dryRun ? " en modo `--dry-run` (nada escrito)" : ""}. ` +
      "Este informe lo escribe el orquestador; no interpreta ninguna cifra."
  );
  lines.push("");
  lines.push(
    `**Resultado:** ${broken.length} fuente(s) con fallo, ${changed.length} con contenido nuevo, ` +
      `${unchanged.length} sin cambios, ${conflicts.length} con valores fijados contradichos.`
  );
  lines.push("");

  lines.push("| Fuente | Estado | Builder | Tiempo | Licencia (según el registro) |");
  lines.push("|---|---|---|---|---|");
  for (const entry of results) {
    lines.push(
      `| ${entry.id} | ${entry.state} | \`${entry.builder}\` | ${entry.seconds}s | ${entry.license ?? "—"} |`
    );
  }
  lines.push("");

  if (broken.length) {
    lines.push("### Fallos (posible cambio de esquema en origen)");
    lines.push("");
    lines.push(
      "Un builder de este proyecto falla cerrado: si la fuente cambia de forma (una columna que " +
        "desaparece, un `TIPO` de licencia no previsto, una serie que cambia de operación estadística), " +
        "aborta en vez de publicar un número plausible y equivocado. Eso es lo que ha pasado aquí. " +
        "Los archivos comprometidos se han restaurado tal cual estaban."
    );
    for (const entry of broken) {
      lines.push("");
      lines.push(`#### ${entry.id} — ${entry.detail}`);
      lines.push("");
      lines.push("```");
      lines.push(entry.output || "(sin salida)");
      lines.push("```");
    }
    lines.push("");
  }

  if (conflicts.length) {
    lines.push("### Valores fijados que hay que editar a mano");
    lines.push("");
    lines.push(
      "Estos números del registro son guardarraíles: existen para que un cambio de la fuente sea " +
        "visible en una revisión. El orquestador NO los reescribe, a propósito. Si el diff de datos es " +
        "correcto, actualiza estas líneas de `data/source_registry.json` en esta misma PR."
    );
    lines.push("");
    lines.push("| Fuente | Campo | Registro | Observado en el artefacto nuevo |");
    lines.push("|---|---|---|---|");
    for (const entry of conflicts) {
      for (const conflict of entry.pinConflicts) {
        lines.push(`| ${entry.id} | \`${conflict.field}\` | ${conflict.pinned} | ${conflict.observed} |`);
      }
    }
    lines.push("");
  }

  if (changed.length) {
    lines.push("### Fuentes con contenido nuevo");
    lines.push("");
    for (const entry of changed) {
      lines.push(`- **${entry.id}** (${entry.displayName}). Cadencia declarada: ${entry.updateFrequency ?? "—"}.`);
      lines.push(
        `  \`retrieved_at\`: ${entry.retrievedAt.from ?? "—"} → ${entry.retrievedAt.to ?? "sin escribir"}. ` +
          `Fuente: ${entry.authority ?? "—"}${entry.datasetUrl ? ` (${entry.datasetUrl})` : ""}.`
      );
    }
    lines.push("");
  }

  if (unchanged.length) {
    lines.push("### Sin cambios");
    lines.push("");
    lines.push(
      `Ignorando los relojes de descarga, estas fuentes publican hoy exactamente lo mismo: ` +
        `${unchanged.map((entry) => entry.id).join(", ")}. Sus archivos comprometidos no se han tocado.`
    );
    lines.push("");
  }

  lines.push("### Validación del despliegue");
  lines.push("");
  if (!validation) {
    lines.push("No ejecutada (`--skip-validate`).");
  } else {
    lines.push(`\`node scripts/validate_deployment.mjs\` salió con código **${validation.code}**.`);
    lines.push("");
    lines.push("```");
    lines.push(tail(validation.output, 60) || "(sin salida)");
    lines.push("```");
  }
  lines.push("");

  lines.push("### Qué revisar antes de fusionar");
  lines.push("");
  lines.push(
    "1. El diff de datos: que los cambios sean plausibles para la cadencia de la fuente (un mes más " +
      "en una serie mensual, no media serie reescrita).\n" +
      "2. Los techos de interpretación no cambian porque los números cambien: nada de lo que dice el " +
      "registro sobre lo que una cifra NO permite concluir se toca aquí.\n" +
      "3. Los valores fijados de la tabla de arriba, si hay alguno.\n" +
      "4. Fusionar esta PR publica: `main` despliega a GitHub Pages."
  );
  lines.push("");
  lines.push(
    `_Informe generado automáticamente. Estado final: ${failed ? "requiere intervención" : "limpio"}._`
  );
  return `${lines.join("\n")}\n`;
}

if (process.argv[1] && path.basename(process.argv[1]) === "refresh_sources.mjs") {
  process.exit(main(process.argv.slice(2)));
}

export { REFRESHABLE, stripClocks, observeHotelDemandReferenceDate, replaceRetrievedAt, buildReport };
