# Live contact maps for CNDB ensembles

Spacewalk does not build live contact or distance maps for CNDB ensembles.
A `.cndb` file opens and renders in 3D, but the live-map panels show
`CNDBDatasource.liveMapsUnavailableReason` instead of a map.

## Why this is out of scope

The coordinates are too big. One chr1 chain in an ENCODE CNDB file is
9,999 frames × 4,980 beads, about 600 MB of coordinates, and a file holds
hundreds of chains. A live map is built in the browser from every trace in
the ensemble, so a CNDB chain would have to be reduced to a subsample of
frames before a map could be made.

Choosing that subsample is not a mechanical decision. It depends on whether
consecutive frames are steps of one simulation trajectory or independent
samples, which the files do not say. That answer would also change what the
trace slider means for CNDB. Rather than guess, Spacewalk leaves live maps
off for CNDB.

The gate is in place and needs no further work: a datasource that cannot
make live maps returns a `liveMapsUnavailableReason`, and
`LiveContactMapService` presents it instead of computing. See
`development-notes/cndb.md`.

## What would reopen this

A clear answer on how CNDB frames relate to each other, plus a subsampling
scheme small enough to build maps in the browser.

## Prior requests

- #159: "Live maps for CNDB ensembles"
