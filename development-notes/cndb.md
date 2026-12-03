# CNDB

**Status:** Current

How Spacewalk reads CNDB (Nucleome Data Bank) files: ENCODE's simulated ("physical
modeling") ensembles from the Onuchic lab. Shipped in #157 (PR #162) under the #156
umbrella. CNDB was read until 2026-05-27 (#38) and then removed; this is the version
rebuilt on the current architecture. Test URLs: [cndb-test-urls.md](cndb-test-urls.md).

## The file

A `.cndb` is HDF5. As ENCODE writes it:

```
/Header                      attrs: version, info, title, author, date, chains, …
                             (no genome, no chromosome)
/replica<N>_chr<C>/          one chain; ENCODE: 20 replicas × chr1–22
    genomic_position         int64, flat start,end pairs, one pair per bead (1, 50001, 50001, 100001, …)
    spatial_position/1..N    float32, flat x,y,z per bead; one dataset per frame (ENCODE: 9,999)
    loops, time, types       not read
```

## How it maps onto Spacewalk

| CNDB | Spacewalk |
|---|---|
| file | **ensemble** |
| chain `replica<N>_chr<C>` | **ensemble group**, keyed by the chain name unchanged |
| frame `spatial_position/<k>` | **trace** `k-1` (frames count from 1, traces from 0) |
| `genomic_position` pair | **genomic extent**, laid out evenly along the ramp by index, as for `.sw` |
| `_chr<C>` in the chain name | the locus chromosome. The Header's `chromosome` is used only if the name has none |
| Header `genome` | the assembly; **hg38** with a console warning when absent or unknown |

Every CNDB trace is single-point (ball-and-stick or ribbon), never a point cloud.
Because the group key is the chain name and the trace key is the zero-based index,
sessions and share URLs carry CNDB exactly as they carry `.sw`. The session format
did not change.

## Where it lives

```
src/datasource/
├── CNDBDatasource.js   # HDF5 reading; same duck-typed surface as SWBDatasource
├── cndb.js             # pure bookkeeping: chromosome from chain name,
│                       #   genomic_position → genomic extents, frame name for trace index
└── cndb.test.js
```

- **Routing:** `EnsembleManager.loadURL` routes by extension: `sw` → `SWBDatasource`,
  `cndb` → `CNDBDatasource`. Any other extension throws. Every entry point goes through
  it: Load URL, Load From List, local file, Dropbox, `?file=`, session restore, the
  Viewer page and the Room.
- **Drag-and-drop:** the gate in `src/app.js` accepts `.sw` and `.cndb`.
- **Picker:** `load()` fills the ensemble-group picker with a direct
  `updateEnsembleGroupSelect` call, as `SWBDatasource` does.
- **Opening:** `load()` preflights a remote URL with `probe()` and opens with 64 KB
  pages (`fetchSize: 65536`). ENCODE's `_index` is tens of MB.

## Decisions that still hold

- **A separate datasource, not an adapter.** Making CNDB look like `.sw` would tie it to
  HDF5 paths and dtypes that `SWBDatasource` and hic-straw read deep inside. Every format
  difference stays in `CNDBDatasource.js`. The cost is that its open/probe block repeats
  `SWBDatasource`'s.
- **No live contact or distance maps.** A datasource that can't make them returns a
  `liveMapsUnavailableReason`; `SWBDatasource` leaves it undefined.
  `LiveContactMapService` reads it through `EnsembleManager` and presents it instead of
  computing. Nothing checks the datasource's class. Open question: are the frames
  independent samples or steps of one trajectory (#159)?
- **hg38 fallback.** ENCODE's CNDB files are GRCh38 and name no genome.
  `resolveGenomeAssembly(genome, fallback)` takes the fallback from the caller; `.sw`
  keeps hg19.
- **Single-point only.** The old point-cloud variant (`genomic_position` as a group of
  per-frame datasets) was not ported; no known file uses it.
- **"Replica" is a domain term** (decided in #158 triage): one independent simulation
  run, holding one chain per chromosome. See **Replica** in `CONTEXT.md`.

## Known quirks

- **ENCFF841VHH** has 439 chains, not 440: `replica2_chr13` is missing from the file.
- **ENCFF577IVZ** is partial: its Header says 440 chains but it holds 139. It took about
  4.5 minutes to open, against about 7–12 s for a complete file. If more files open this
  slowly, that is the case for a per-chain index beside the file (named in #156, not
  filed).
- **Picker order:** the default group is the file's first key, and the picker's sort
  may put another first. The sort also puts `chrX`/`chrY` ahead of `chr1`. Both are
  shared with `.sw`.
- **`encodeproject.org/.../@@download/` links** are WAF-blocked from localhost and
  likely from Netlify previews (#155). The S3 location works from any origin.

## Deferred

- #158 Two-level chromosome → replica picker. UI only: the session format is unchanged,
  since the group key (the chain name) already names both.
- #159 Live maps for CNDB ensembles.
- #160 Open with the genome the caller names (geenee knows the assembly from ENCODE metadata).
- #161 spacewalk-mcp / geenee: `load_ensemble` accepts `.cndb`.
