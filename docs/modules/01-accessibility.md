# Accessibility Module

## Scope

This module will publish a **physical road-network accessibility baseline** for
Tabias. It is not an estimate of humanitarian access, security access, or aid
delivery. Those require dated operational-constraint and verified assistance
data in separate products.

## Intended first indicator

For each canonical Tabia boundary, calculate and retain separately:

- distance to the nearest primary/secondary road;
- network travel time to a defined road-access point or market/service hub;
- the road-network revision, class mapping, travel-speed assumptions, and
  connectivity/coverage quality flags.

No unexplained combined score will be published. Any categorisation must be a
documented presentation threshold, accompanied by the underlying distance or
time value.

## Preconditions

The selected Tigray road dataset must be available to the local ETL container
and have an approved source/revision, CRS, road class mapping, topology review,
and license. The currently checked-in map references historical road layers,
but their source files are not mounted in the current local development volume;
no accessibility calculation has therefore been run.

## Pipeline contract

`road-input validation → topology/connectivity QA → graph construction →
Tabia calculation → quality review → versioned artifact → MapServer/API/UI`

The n8n workflow will schedule or manually trigger the controlled ETL job and
record provenance; it will not infer road speeds, repair topology, or treat
missing roads as proof of inaccessibility.
