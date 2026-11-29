# Draft consultation to the OSMF Licensing Working Group (NOT SENT)

Status: draft prepared on 2026-11-29 for the project owner. Do not send it without the owner's approval.
Contact route: the OSMF Licensing Working Group's published contact. Check the current route at
https://osmfoundation.org/wiki/Licensing_Working_Group before sending.

---

**Subject:** Classification under ODbL 1.0 of per-address network distances and aggregate statistics combined with CC BY 4.0 municipal data

Dear members of the Licensing Working Group,

We maintain *Madrid Urban Evidence Lens*, an open-source (MIT) static web application published from a public GitHub repository. We would like your view on how ODbL 1.0 applies to five kinds of output, so that we publish only what we are entitled to publish and meet the attribution and share-alike duties. We have read the Community Guidelines (Produced Work, Collective Database, Substantial, Trivial Transformations, Attribution). We understand that your answer is guidance, not legal advice.

**Method.**

1. We retrieve OSM `way[highway]` data for one neighbourhood plus a 1.6 km buffer with an Overpass *attic* query at a fixed date (`[date:"2026-11-16T17:20:19Z"]`).
2. We filter it into a walking graph.
3. On that graph we compute, for every official address point of the City of Madrid (municipal street register, CC BY 4.0), the shortest-path distance to the nearest municipal basic sports facility (municipal register, CC BY 4.0).
4. Address points and facilities are not OSM data; only the graph and the distances depend on OSM.

**Questions.**

1. **Per-address distance table.** This is a CSV with one row per official address point, about 2,650 rows for one neighbourhood. Each row has: the municipal address id and address, the official coordinates, the id of the nearest facility, the straight-line distance, and the network distance computed over the OSM graph. No OSM ids or geometry. Is this a Produced Work, or a Derivative Database (or the OSM-derived part of a Collective Database)? Does the answer change because each row joins a non-OSM record with an OSM-derived value?
2. **Aggregate statistics.** Counts per neighbourhood and threshold, for example "465 of 2,374 address points within 500 m by straight line are not within 500 m by the network". No coordinates, ids or per-record values. We read these as Produced Works. Is that correct? For ODbL 4.6, is publishing the exact attic query, the state date and our open-source builder a sufficient "method of making the alterations", or must the extracts themselves be offered (we intend to archive them on Zenodo under ODbL 1.0)?
3. **Derived networks.** If we later publish the filtered walking graph (nodes, edges, lengths) as separate files so a browser can compute distances, we assume this is a Derivative Database that must be offered under ODbL 1.0. Can such files sit in an MIT-licensed repository, if each carries its own ODbL 1.0 notice and attribution?
4. **Reproducible dossiers.** A user can export a JSON "dossier" from the app. It contains either aggregate counts for one neighbourhood, or the record of one address point with its network distance, together with method metadata and fingerprints. Is a single-record export a Produced Work?
5. **Combination with CC BY 4.0 data.** If the answer to question 1 is "Derivative Database", can a database that contains CC BY 4.0 municipal records be distributed under ODbL 1.0? Or must the municipal part be kept independent (Collective Database) and the OSM-derived values published separately?

**Current handling, pending your answer.**

- The per-address table from an earlier pilot has been withdrawn from our website deployment. It remains in the public Git history.
- New per-address results are kept local.
- Only aggregate statistics are published, with "© OpenStreetMap contributors" linked to /copyright.
- The extract for one neighbourhood is archived on Zenodo under ODbL 1.0 (DOI 10.5281/zenodo.24288645).

Thank you for your time.

---

*Owner's note: name, affiliation and contact details are to be added by the sender. No personal data is included in this draft.*
