// Re-derive an exported Network Evidence dossier from the local artifact.
//   node scripts/network_dossier_verify.mjs <dossier.json> [artifact.json]
// Exit 0 when the artifact's SHA-256 matches the dossier's and every count in the
// dossier is what js/network-evidence.js computes from that artifact.
import { createHash } from "node:crypto";
import fs from "node:fs";
import { AGGREGATE_DOSSIER_SCHEMA, verifyAggregateDossier, verifyNetworkDossier } from "../js/network-evidence.js";

const [dossierPath, artifactArg] = process.argv.slice(2);
if (!dossierPath) {
  console.error("usage: node scripts/network_dossier_verify.mjs <dossier.json> [artifact.json]");
  process.exit(2);
}
const dossier = JSON.parse(fs.readFileSync(dossierPath, "utf8"));
const artifactPath = artifactArg || dossier.verification.artifacts[0].path;
const bytes = fs.readFileSync(artifactPath);
const sha = createHash("sha256").update(bytes).digest("hex");
const verify = dossier.schema === AGGREGATE_DOSSIER_SCHEMA ? verifyAggregateDossier : verifyNetworkDossier;
const result = verify(dossier, JSON.parse(bytes.toString("utf8")), sha);
console.log(JSON.stringify({ artifact: artifactPath, sha256: sha, ...result }, null, 2));
process.exit(result.ok ? 0 : 1);
