# CNDB support — parity pass

**Status:** Proposal
**Umbrella issue:** #156 (this pass: #157)

Spacewalk read CNDB files until 2026-05-27 (`5d13913`, PR #38). This RFC brings
that back onto the current architecture with the smallest blast radius we can get.
The last commit that read CNDB is `4515d12`; the old code is
`js/datasource/CNDBDatasource.js` and `CNDBParser.js` there.

Background on the two formats, measured on ENCODE's ENCFF841VHH: the feasibility
report *CNDB in Spacewalk* (2026-12-02).

## What changes

| Where | Change |
|---|---|
| `src/datasource/CNDBDatasource.js` (new) | Reads CNDB natively. Same duck-typed surface as `SWBDatasource`: `load(path, ensembleGroupKey)`, `dispose`, `updateWithEnsembleGroupKey`, `getVertexListCount`, `createTrace(i)`, `currentGenomicExtentList`, `locus`, `isPointCloud` (always `false`), `currentEnsembleGroupKey`. Ported from the probe. |
| Pure helpers beside it, with unit tests | Chromosome from a `replica<N>_chr<C>` group name; integer `genomic_position` rows → genomic extents; one-based frame names `1..N` ↔ zero-based trace index. |
| `src/ensembleManager.js` `loadURL` | One `'cndb'` branch next to `'sw'`. |
| `src/app.js` drag-and-drop gate | Accepts `.cndb` as well as `.sw`. |
| `src/juicebox/liveContactMapService.js` | Skips the live contact and distance maps for a CNDB ensemble and says so in a short notice. Asked of the datasource, not by `instanceof`. |
| `CONTEXT.md` | **Ensemble**, **Ensemble group**, **`.sw`** amended; **CNDB** added. |

Nothing else moves: `SWBDatasource`, hic-straw, the session format and the
ensemble-group picker are unchanged.

## Decisions

1. **Parity, not the ENCODE-scale work.** CNDB on `main` works as it did on the
   probe: URL load, drag-and-drop, group switching, trace stepping. The rest is
   follow-up issues.
2. **A separate datasource, not an adapter.** Making CNDB look like `.sw` would tie
   it to HDF5 paths and dtypes that `SWBDatasource` and hic-straw read deep
   inside. A datasource of its own keeps every format difference in one file.
3. **A CNDB chain is an ensemble group.** Each `replica<N>_chr<C>` group goes into
   the existing ensemble-group picker as is (440 entries for ENCFF841VHH). The
   key round-trips through sessions and share URLs unchanged. The picker is
   filled by a direct call (`updateEnsembleGroupSelect`), not the old
   `DidLoadCNDBFile` event. "Replica" does not become a domain term yet.
4. **Single-point only.** The old point-cloud CNDB variant (`genomic_position`
   as a group of per-frame datasets) is not ported; no known file uses it.
5. **Live contact and distance maps are off for CNDB.** The port is left
   unconnected; the glossary already allows that.
6. **hg38 when the file names no genome**, with a console warning. ENCODE's CNDB
   files are GRCh38; the old code fell back to hg19.
7. **ENCODE download links are out of scope.** `encodeproject.org/.../@@download/`
   is blocked from localhost (WAF 405) and likely from Netlify previews (#155).
   The S3 location (`encode-public.s3.amazonaws.com/...`) works from any origin.
8. **Opening cost is acceptable.** ENCFF841VHH (139.65 GB, 25.6 MB `_index`)
   opened and switched groups acceptably on the probe; no per-chain index needed.

## Deferred

- #158 Two-level replica × chromosome picker (touches the session format).
- #159 Live maps from a subsample of frames — first ask the authors whether frames are
  one trajectory or independent samples.
- Per-chain index beside the file, if opening cost bites on other files (not filed).
- #160 Genome passed in by the caller (geenee knows the assembly from ENCODE metadata).
- #161 spacewalk-mcp / geenee: `load_ensemble` accepts `.cndb`.

## Done when

- ENCFF841VHH opens from its S3 URL and by drag-and-drop, on hg38.
- Switching groups and stepping traces work; a session or share URL reopens the
  same group and trace.
- No live map is computed for a CNDB ensemble, and the user is told why.
- A `.sw` file behaves exactly as before.
- The helper unit tests pass.
