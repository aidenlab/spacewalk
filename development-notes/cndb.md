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
| Header `genome` | the assembly, if Spacewalk recognizes it; else the **caller's genome** (see below); else **hg38** with a console warning |

Every CNDB trace is single-point (ball-and-stick or ribbon), never a point cloud.
Because the group key is the chain name and the trace key is the zero-based index,
sessions and share URLs carry CNDB exactly as they carry `.sw`. The session format
gained one field, `genome` (#164).

## Where it lives

```
src/datasource/
├── CNDBDatasource.js   # HDF5 reading; same duck-typed surface as SWBDatasource
├── cndb.js             # pure bookkeeping: chromosome from chain name,
│                       #   genomic_position → genomic extents, frame name for trace index,
│                       #   and the picker's replica catalog, default group and label
└── cndb.test.js
```

- **Routing:** `EnsembleManager.loadURL` routes by extension: `sw` → `SWBDatasource`,
  `cndb` → `CNDBDatasource`. Any other extension throws. Every entry point goes through
  it: Load URL, Load From List, local file, Dropbox, `?file=`, session restore, the
  Viewer page and the Room.
- **Drag-and-drop:** the gate in `src/app.js` accepts `.sw` and `.cndb`.
- **Caller's genome (#160):** a launch can name the assembly, since the Header
  names none: `?file=…&genome=GRCh38`, or `genome` in the `spacewalk-load`
  postMessage payload `{ bytes, filename, genome? }`. Callers pass ENCODE's
  assembly name unchanged (a file's `assembly`, from
  `https://www.encodeproject.org/files/<ENCFF…>/?format=json`). It threads
  `ingestEnsemblePath` → `loadURL` → `CNDBDatasource.load`; `SWBDatasource`
  never sees it. `resolveGenomeAssembly(header.genome, 'hg38', genome)` takes, in
  order: a header genome Spacewalk recognizes, the caller's genome, hg38. An
  unknown caller genome falls back to hg38 with a warning that names it.
  Not carried: Load URL, Load From List, local file, Dropbox, drag-and-drop
  and the Room open on hg38.
- **Sessions keep the genome (#164):** `spacewalkToJSON` writes the resolved
  `ensembleManager.genomeAssembly` as `spacewalk.genome`, and
  `restoreSpacewalkSession` passes it back as the caller's genome, so a shared
  CNDB reopens on the genome it opened with, and IGV agrees. A session written
  before #164 has no `genome` and opens on hg38 as before. The Room builds its own
  block from Room state, which names no genome; it opens on hg38 until
  spacewalk-mcp carries one.
- **GRC names:** `resolveGenomeAssembly` maps `GRCh38` → `hg38` and `GRCh37` →
  `hg19`, ignoring case, before checking the bundled genome list, for every load
  path and every format. Other names (ENCODE gives `hg19`, `mm10` as UCSC IDs)
  pass through.
- **Picker (#158):** two dropdowns, **Chromosome** then **Replica**, in place of the
  flat select. `load()` builds a *replica catalog* from the chain names
  (`replicaCatalogFromEnsembleGroupKeys`: chromosomes in natural order, chr1…chr22,
  X, Y, then the rest; each with only the replicas the file holds) and hands it to
  `updateReplicaPicker` in `spacewalkFileLoadWidgetServices.js`. Every change loads
  at once and the modal stays open; a chromosome change keeps the replica if that
  chromosome has it, else takes its lowest. The selects are disabled while a group
  loads. `updateWithEnsembleGroupKey` calls `setReplicaPickerCurrentGroup`, so the
  dropdowns follow a change from anywhere (the Room too). The picker only splits the
  key for display: the key stays the raw chain name everywhere it is stored or
  passed. If any chain is not named `replica<N>_chr<C>`, the catalog is undefined
  and CNDB falls back to the flat select and the file's first key, as `.sw` does.
- **Default group:** a load that names no group opens the lowest replica of the
  first chromosome in natural order, not the file's first key.
- **Info panel:** `chr7 · replica 3` (`ensembleGroupLabel`).
- **Every load refills the picker**, one group or many, in both datasources, so a
  later file never inherits the previous file's groups.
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
  computing. Nothing checks the datasource's class. Not supported: the coordinates
  are too big to map in the browser without subsampling frames (#159, closed; see
  `.out-of-scope/cndb-live-contact-maps.md`).
- **hg38 fallback.** ENCODE's CNDB files are GRCh38 and name no genome.
  `resolveGenomeAssembly(genome, fallback, callerGenome)` takes the fallback from
  the datasource; `.sw` keeps hg19.
- **Spacewalk translates GRC names** (decided in #160 triage), so callers such as
  geenee pass ENCODE's assembly name unchanged. Only GRCh38/GRCh37; no general
  alias table.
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
- **Flat `.sw` picker order:** the default group is the file's first key, and the
  flat sort puts `chrX`/`chrY` ahead of `chr1`. CNDB no longer uses it.
- **`encodeproject.org/.../@@download/` links** are WAF-blocked from localhost and
  likely from Netlify previews (#155). The S3 location works from any origin.

## Deferred

- #161 spacewalk-mcp / geenee: `load_ensemble` accepts `.cndb`.
- The Room names no genome: `drawEnsemble` builds its block from Room state, so a
  non-hg38 CNDB opens on hg38 there. Needs a genome in spacewalk-mcp's Room state
  first (not filed).
