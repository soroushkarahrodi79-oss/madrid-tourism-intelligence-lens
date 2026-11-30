# Network Reach - distribution package

Two independent databases that are never merged into one file:

| Folder | Content | Licence |
|---|---|---|
| `network/` | walking graph derived only from OpenStreetMap | ODbL 1.0 |
| `municipal/` | sports facility access points from Madrid open data | CC BY 4.0 |

The application joins them in the user's browser at run time. Verify with `sha256sum -c SHA256SUMS`.
Keeping the two files apart is a design choice, not a legal guarantee: no legal review
has certified this reading of the licences (docs/NETWORK_REACH_V1.md, section 7).
