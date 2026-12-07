# CNDB test URLs

**Status:** Reference

ENCODE's CNDB ensembles, ready to paste into a browser while the dev server runs
(`npm run dev`). All are GRCh38, from the same lab and pipeline, and opened straight
from S3. The `encodeproject.org/.../@@download/` links are WAF-blocked from localhost
(#155), so use these S3 links.

Two ways to load:

- **Address bar:** paste a whole `http://localhost:5173/?file=…` URL below.
- **File → Load URL:** paste only the part after `?file=`. Load URL takes a file
  URL, not a Spacewalk page URL.

All 56 of ENCODE's CNDB files are also in **File → Load From List**, in the
`ENCODE CNDB — physical modeling` section (see
`cloudflare-storage/cloudflare-storage-howto.md`).

## Files

**ENCFF841VHH: PC-3, 139.65 GB.** The reference file for #157: 439 chains
(`replica2_chr13` is missing from the file), 9,999 frames each, 4,980 beads on chr1.

http://localhost:5173/?file=https://encode-public.s3.amazonaws.com/2023/02/17/a6006ef4-9ee3-4c1f-a8f9-008496605cb8/ENCFF841VHH.cndb

**ENCFF950RQA: CD8-positive alpha-beta T cell, 139.93 GB.** The largest. All 440
chains; opened in about 7 s.

http://localhost:5173/?file=https://encode-public.s3.amazonaws.com/2023/02/16/dc94cd86-ffda-41e4-a8a7-7175cc4697cf/ENCFF950RQA.cndb

**ENCFF577IVZ: Calu3, 66.57 GB.** The smallest, and partial: its Header says 440
chains but it holds 139. It took about 4.5 minutes to open (2026-12-03), so it is the
slow-open stress case.

http://localhost:5173/?file=https://encode-public.s3.amazonaws.com/2023/02/08/c2160dc9-039a-40bc-9470-85a3e1eda7e4/ENCFF577IVZ.cndb

**Typical files, about 134–139 GB:**

- K562, ENCFF026DPP: http://localhost:5173/?file=https://encode-public.s3.amazonaws.com/2023/02/15/3cd853f0-50ed-4285-9bc4-2b75d97da6b9/ENCFF026DPP.cndb
- IMR-90, ENCFF424UDW: http://localhost:5173/?file=https://encode-public.s3.amazonaws.com/2023/02/17/2de6ba3d-eb7a-4c4f-9d03-41cf0e00df93/ENCFF424UDW.cndb
- HepG2, ENCFF183LPD: http://localhost:5173/?file=https://encode-public.s3.amazonaws.com/2023/02/17/b2b65321-dbdf-493c-821b-399c3de42298/ENCFF183LPD.cndb

## Opening at a group and trace

Add `ensembleGroupKey` and `traceKey`, the parameters a session or share URL
restores. `traceKey` counts from 0, so `traceKey=5` shows as "6 of 9,999".

- `replica3_chr7`, trace 6:
  http://localhost:5173/?file=https://encode-public.s3.amazonaws.com/2023/02/17/a6006ef4-9ee3-4c1f-a8f9-008496605cb8/ENCFF841VHH.cndb&ensembleGroupKey=replica3_chr7&traceKey=5
- `replica12_chr22`, trace 5,000:
  http://localhost:5173/?file=https://encode-public.s3.amazonaws.com/2023/02/17/a6006ef4-9ee3-4c1f-a8f9-008496605cb8/ENCFF841VHH.cndb&ensembleGroupKey=replica12_chr22&traceKey=4999

## Opening with a genome (#160)

Add `genome`. GRC names are translated; an unknown name falls back to hg38 and warns.

- `GRCh38` → hg38, no warning:
  http://localhost:5173/?file=https://encode-public.s3.amazonaws.com/2023/02/17/a6006ef4-9ee3-4c1f-a8f9-008496605cb8/ENCFF841VHH.cndb&genome=GRCh38
- `mm10` → mm10 (wrong for this file; it checks the genome is taken):
  http://localhost:5173/?file=https://encode-public.s3.amazonaws.com/2023/02/17/a6006ef4-9ee3-4c1f-a8f9-008496605cb8/ENCFF841VHH.cndb&genome=mm10
- `foo` → hg38, warns that `foo` is unrecognized:
  http://localhost:5173/?file=https://encode-public.s3.amazonaws.com/2023/02/17/a6006ef4-9ee3-4c1f-a8f9-008496605cb8/ENCFF841VHH.cndb&genome=foo

## Finding more

All 56 of ENCODE's CNDB files, with sizes and S3 locations:

```sh
curl -s -H "Accept: application/json" "https://www.encodeproject.org/search/?type=File&file_format=cndb&limit=all&field=accession&field=file_size&field=s3_uri&field=biosample_ontology.term_name"
```

To turn an `s3_uri` into a URL, replace `s3://encode-public/` with
`https://encode-public.s3.amazonaws.com/`.
