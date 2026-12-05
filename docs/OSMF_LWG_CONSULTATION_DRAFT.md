# Draft consultation to the OSMF Licensing Working Group (NOT SENT)

Status: revised 2026-12-05 for owner review. The OSM-derived walking graph is public. Network Reach and Dynamic Network Compare are public; Urban What-If remains disabled. No message has been sent. The [OSMF Licensing Working Group](https://osmfoundation.org/wiki/Licensing_Working_Group) lists `legal-questions@osmfoundation.org` for data-use and licensing questions.

---

**To:** `legal-questions@osmfoundation.org`

**Subject:** ODbL classification of a published walking graph, derived outputs, and browser queries

Dear members of the Licensing Working Group,

We maintain *Madrid Urban Evidence Lens*, a static web application and public GitHub repository. We would appreciate your guidance on the ODbL 1.0 classification and obligations for the specific uses below. We understand that this is guidance from OSMF, not legal advice.

**Relevant facts**

- We publish a filtered pedestrian graph for San Isidro, derived only from a dated OpenStreetMap extract. The JSON contains projected node coordinates and edge pairs, with no OSM IDs or tags. It is offered as a separate ODbL 1.0 file in the public repository and on GitHub Pages, with attribution, licence, provenance and a reproducible build method. The underlying OSM extracts are archived under ODbL at [10.5281/zenodo.24288645](https://doi.org/10.5281/zenodo.24288645) and [10.5281/zenodo.24664797](https://doi.org/10.5281/zenodo.24664797). The repository's original code is MIT; its README excludes third-party data from that licence.
- A separate City of Madrid sports-facility file is licensed CC BY 4.0. The browser reads it separately from the graph and combines them only during a query. Attribution is shown in the interface. The graph itself is downloadable; result exports are disabled.
- Network Reach lets a user select one origin and displays reachable graph segments and municipal facilities with modelled distances. Dynamic Network Compare is also public: it compares two origins on the same graph and displays shared/unique network geometry and facility counts. Neither feature exports a combined result record.
- Urban What-If is prepared but disabled. It would compare one fixed origin and graph with and without one hypothetical municipal facility, showing threshold counts, distances and differences in the browser. It has no export, shareable scenario URL, server-side join or saved result.
- A historical pilot CSV has about 2,651 rows, each linking an official municipal address point and facility to straight-line and OSM-network distances. Its Pages URL now returns 404, but the file remains accessible in the public repository and Git history.

**Questions**

1. Does the filtered graph itself qualify as a Derivative Database, and does offering the exact graph file under ODbL 1.0—alongside its source extract, build method and notices—satisfy the relevant public-use, notice and access-to-derivative-database requirements in §§4.2, 4.4 and 4.6? May that separate data file remain in a repository whose original software is MIT-licensed?
2. How should the per-address CSV be classified: Produced Work, Derivative Database, or part of a Collective Database? Does linking municipal address/facility records to OSM-derived distances change the analysis? Given that the file remains in the public repository and its history, what compliant handling would you recommend for that existing distribution?
3. For the on-screen outputs in public Network Reach and Dynamic Network Compare, and the proposed Urban What-If outputs, are the displayed measurements and geometries Produced Works or Derivative Database content? Does the ability to repeat browser queries, or the temporary in-memory association of OSM-derived distances with CC BY 4.0 municipal facilities, change that classification? If these are Produced Works, is offering the exact graph separately under ODbL with visible attribution and a link sufficient; if a result is a Derivative Database, what machine-readable offer or separation would be needed?

We have kept the Urban What-If beta and all result exports disabled while these questions remain open. We have not removed the historical CSV from Git or changed any licence. Thank you for your guidance.

Kind regards,

[Name and affiliation]
