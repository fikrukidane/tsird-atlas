# TSIRD publication standard

Apply this policy to Atlas, Drought Intelligence, Rainfall Trends, Priority, Scenario and future analytical modules.

Publish technically checked experimental analyses for public scrutiny while scientific review continues. Display **Public review – Experimental** and explain what remains uncertain. Invite viewers to challenge data, methods, boundaries and interpretations with specific observations. Distinguish a measured anomaly from a trend and a descriptive estimate from a supported finding. Never represent public availability as scientific approval or use review status to override evidence exclusions, privacy, licensing or technical safeguards.

Provide an accessible feedback action and label public comments as public. Offer copyable place, time, dataset and build context when available. Do not transmit automatically. Ask for no sensitive information. Triage feedback against retained evidence before making changes. Record corrections in the release notes. Include status, source, version and limitations in charts and downloads.

Before each release verify data integrity, provenance, public-only routes, feedback, mobile and desktop behavior, rollback and production health. Keep internal controls, operational workflows and unpublished data private. Review designations do not authorize future deployments or scoring changes.

## Rainfall release

The initial publication is a fixed 1991–2026 CHIRPS v3 final Kiremt snapshot. The study-area mean is descriptive. Scientific approval is pending. The 45 JSON files contain the overview and 44 profile groups for 2,799 records. No raw source archive, runner or live DEV link is published. Feedback goes to the existing Atlas introduction comment form after the visitor reviews and submits it.

For updates, run scripts/export-public-review.py in the verified Trends analysis image with the reviewed snapshot and analytics mounted read-only and a fresh /out directory. Update the pinned evidence key, review the exported fields and generate the per-file SHA-256 manifest. Stage evidence outside Git, verify every checksum, update the immutable mount and frontend path together, and test the allowlist and exports. Production is intentionally independent of automatic DEV refreshes. Keep the previous image pins and Compose overlay for rollback.
