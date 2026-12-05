# OSMF LWG consultation — ready to send (NOT SENT)

Status: final owner-approved wording prepared 2026-12-05. No message has been sent and no reply has been received. The [OSMF Licensing Working Group](https://osmfoundation.org/wiki/Licensing_Working_Group) publishes `legal-questions@osmfoundation.org` for data-use and licensing questions. This request is for guidance, not a request for endorsement or legal representation.

---

**To:** legal-questions@osmfoundation.org

**Subject:** ODbL 1.0 questions on a published walking graph, linked query outputs, and an existing CSV

Dear members of the Licensing Working Group,

I develop *Madrid Urban Evidence Lens*, a static public web application and public GitHub repository. I would appreciate guidance on the application of ODbL 1.0 to the specific facts below. I understand that your response would be guidance and not legal advice.

**Relevant materials**

- Public application: https://soroushkarahrodi79-oss.github.io/madrid-tourism-intelligence-lens/
- Published San Isidro walking graph (`barrio-113-graph.json`): https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/blob/main/data/network/reach/network/barrio-113-graph.json
- Graph licence and attribution notice: https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/blob/main/data/network/reach/network/LICENSE.md
- Historical pilot CSV (`origin_facility_distances.csv`): https://github.com/soroushkarahrodi79-oss/madrid-tourism-intelligence-lens/blob/main/research/network_accessibility_pilot/results/origin_facility_distances.csv
- ODbL 1.0 text: https://opendatacommons.org/licenses/odbl/1-0/

The graph is filtered from a dated OpenStreetMap extract, contains projected node coordinates and edge pairs without OSM IDs or tags, and is published as a separate ODbL 1.0 database with attribution, provenance, source extract, and a reproducible build method. Its original software repository is MIT-licensed; the repository states that third-party data are excluded from that software licence. The source extracts are archived under ODbL at [Zenodo 10.5281/zenodo.24288645](https://doi.org/10.5281/zenodo.24288645) and [10.5281/zenodo.24664797](https://doi.org/10.5281/zenodo.24664797).

A separate City of Madrid sports-facility file is licensed CC BY 4.0. The browser reads it separately from the graph and combines the files only while answering a query. Attribution is displayed in the application. Network Reach and Dynamic Network Compare are public. They display modelled distances, reachable graph segments, shared or unique network geometry, and facility counts for user-selected origins. No combined result record is exported or saved by these functions.

Urban What-If is prepared but disabled. It would compare one fixed origin and graph with and without one hypothetical municipal facility, displaying threshold counts, distances, and differences in the browser. It has no export, shareable scenario URL, server-side join, or saved result.

The historical CSV contains approximately 2,651 rows linking municipal address points and facilities to straight-line and OSM-network distances. Its Pages URL returns 404 because it is excluded from the Pages artifact, but it remains available in the public Git repository and Git history. We have not removed it or rewritten history.

**Questions not answered for these facts by the published OSMF guidelines**

We have reviewed the OSMF Produced Work, attribution, and community guidelines. They explain general distinctions and obligations, but do not classify this particular graph representation, per-address table, or repeatable browser-query outputs. We are not asking OSMF to decide facts outside its remit; we seek guidance on how to apply those published principles to these concrete details.

1. Given the graph's filtering and representation, is the graph a Derivative Database of OSM? If so, does publishing the exact graph file under ODbL with the source, build method, notices, and access satisfy the relevant obligations in §§4.2, 4.4, and 4.6? Is it acceptable for this separately licensed data file to be hosted in a repository whose original software is MIT-licensed, where the repository excludes third-party data from that software licence?
2. How would you classify the historical per-address CSV: a Produced Work, a Derivative Database, or content in a Collective Database? Does linking municipal address/facility records to OSM-derived distances affect that classification? Given that the file remains accessible in the public repository and Git history, what handling would you recommend for this existing distribution?
3. For the on-screen outputs of Network Reach and Dynamic Network Compare, and the proposed Urban What-If outputs, are the displayed measurements and geometries Produced Works or Derivative Database content? Does repeatability of browser queries, or a temporary in-memory association of OSM-derived distances with the separately licensed municipal data, change the analysis? If an output is a Produced Work, is the separately downloadable ODbL graph and visible attribution/link sufficient? If an output is a Derivative Database, what machine-readable offer or separation would be appropriate?

We have kept Urban What-If and all result exports disabled while these questions remain open. We have not removed the historical CSV from Git, rewritten history, or changed any licence. We will not treat the mere sending of this question as resolving the uncertainty; we will await and assess any response separately.

Thank you for your guidance.

Kind regards,

Soroush Karahrodi
Developer, Madrid Urban Evidence Lens
