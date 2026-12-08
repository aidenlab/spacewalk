# CNDB companion offer

**Status:** Implemented on `feat/cndb-companion-offer` — #175

When a person loads an ENCODE CNDB in the full app, Spacewalk offers to load its
**companions** too: the subcompartment BED and the simulated contact map (`.hic`) from
the same **physical-modeling annotation**. Geenee already does this in conversation;
this brings the same offer into the app as a panel. Terms are defined in `CONTEXT.md`:
**Physical-modeling annotation**, **Companion offer**, **Load companions automatically**,
**Simulated contact map**. Background on CNDB reading is in [cndb.md](cndb.md).

Decided in a grilling session on 2026-12-08.

## Behaviour

### When the offer is made

- **Only after a fresh load the person started.** That means Load URL, Load From List,
  local file, Dropbox, drag-and-drop, `?file=` and the `spacewalk-load` postMessage
  (swtool). It also means a CNDB whose companions are known.
- **Never** on session restore or a Share URL, because they already carry their own
  tracks and map. Never on a change of ensemble group (same sample). Never on the Viewer
  page or in a Room, which have no IGV or Juicebox; there geenee's agent makes the offer.
- **No companions, no offer.** No "none found" message.
- **Already showing → no offer.** If Juicebox already shows this CNDB's simulated map
  *and* IGV already shows its BED, nothing is offered. If either one is missing, the offer
  is made again, and accepting loads only what is missing.

### The panel

```
Companions available — A673 (ENCSR…)
  • Subcompartments (BED)          → IGV and Juicebox
  • Simulated contact map (.hic)   → Juicebox
  This replaces the contact map in Juicebox.     ← only when a map is loaded
  ☐ Always load companions
                                   [Not now] [Load]
```

- **All or nothing.** There is no picking one companion.
- **The checkbox only counts together with *Load*.** Ticking it and pressing *Not now*
  changes nothing.

### Accepting

1. The simulated contact map loads into Juicebox, replacing any map there.
2. The BED loads into Juicebox (it needs a map to hang tracks on) and into IGV.

Each failure goes through `presentResourceError` on its own and does not stop the
others.

### Load companions automatically

- A personal setting stored per browser under **its own `localStorage` key**. It is not
  in `spacewalk-settings`, because it is not a viewer setting. It is never written into
  a session or a Share URL.
- It is turned on by the panel's checkbox (with *Load*), or by a **"Load companions
  automatically"** checkbox in the settings dropdown (`#spacewalk-settings-dropdown`).
  The same checkbox turns it off.
- While it is on, the companions load with no panel, and a brief **non-blocking notice**
  says what loaded, so the person knows why IGV and Juicebox changed.

### What does not change

- **Locus following.** In the full app, IGV and Juicebox already follow every ensemble
  and group load (`IGVPanel.followEnsemble`, `JuiceboxPanel.receiveEvent`), so the
  companions follow the CNDB's chromosome with no new code.
- **No automatic removal.** Companions stay after another ensemble loads; the person
  removes them. The next CNDB's companions replace the map anyway.
- **Geenee and spacewalk-mcp.** Unchanged. Geenee keeps its live
  `juicebox_search_encode` path. The new manifest fields are additive, so agents reading
  the **ensemble catalog** ignore them. Switching geenee to the manifest would be a later
  issue.

## Where companions come from

The **Load From List manifest is the only source.** ENCODE's JSON API is not queried at
runtime. On 2026-12-08, `files/ENCFF841VHH/?format=json` answered with the WAF captcha
(405, `x-amzn-waf-action: captcha`) for the Origins `spacewalk.aidenlab.org`, `localhost`
and a Netlify preview. CORS is `*`; the WAF is the obstacle. That was a curl probe with a
browser User-Agent, not a real browser, but it is enough to rule out relying on it. It
also contradicts [encode-waf-dev-proxy.md](encode-waf-dev-proxy.md)'s claim that
`aidenlab.org` is allowlisted, at least for the JSON API.

### Manifest shape

Each entry in the ENCODE section gains fields. `name` and `url` are unchanged:

```json
{
  "name": "A673 — ENCFF837YND",
  "url": "https://encode-public.s3.amazonaws.com/…/ENCFF837YND.cndb",
  "annotation": "ENCSR…",
  "biosample": "A673",
  "companions": {
    "bed": "https://encode-public.s3.amazonaws.com/…/ENCFF….bed.gz",
    "hic": "https://encode-public.s3.amazonaws.com/…/ENCFF….hic"
  }
}
```

Use S3 URLs throughout, never `@@download` (#155).

### Matching a load to an entry

Spacewalk takes the `ENCFF…` accession from the loaded URL or the File's name and looks
it up among the manifest's entries that carry `companions`. This covers a pasted S3 or
encodeproject URL and a downloaded `ENCFF….cndb` dropped on the page, not just loads
from the list. The manifest is fetched when it is needed (it is `no-cache` on R2) and
kept for the session.

## Implementation notes

- **Hook point.** As built, the hook is `App.loadFreshEnsemble`, not
  `ingestEnsemblePath`: it ingests, then calls `CompanionOffer.afterFreshLoad`. The
  four fresh-load paths call it (the file loaders in `uiBootstrapper.js`, drag-and-drop
  and the postMessage in `app.js`, `?file=` through `SessionBootstrapper`). Session
  restore, Rooms and group changes still call the ingestion controller directly, so
  "no offer" is the default and needs no flag. The ingestion controller belongs to the
  viewer, which imports nothing of IGV or Juicebox, so the Viewer page cannot reach
  the offer.
- **The URL.** `SpacewalkGlobals.url` is the remote path and is `undefined` for a local
  File. The file name has to be threaded in for drag-and-drop and local loads.
- **Loading.** `JuiceboxPanel.loadHicFile(url, name)` for the map. BED into IGV is
  `IGVPanel.loadTrackList([config])`. BED into Juicebox is new for Spacewalk: juicebox.js
  `browser.loadTracks(configs)`, called after the map has loaded.
- **"Already showing" check.** Compare the Juicebox dataset URL and the IGV track URLs
  with the entry's companion URLs.
- **Dialog.** No yes/no dialog exists yet. Build it on a Bootstrap modal, as
  `modal-utils.js` `configureModal` does, in the restrained style of the other modals.
- **Code.** `src/companions/`: `companionCatalog.js` (pure: entry match and load plan,
  tested), `companionOffer.js` (panel, loads, notice), `loadCompanionsAutomatically.js`
  (the setting, key `spacewalk-load-companions-automatically`). The manifest fetch is
  shared with Load From List in `src/loadFromListManifest.js`. The offer waits for
  `IGVPanel.pendingEnsembleFollow`, because a genome swap removes IGV's tracks.
  Juicebox keeps its tracks when a new map loads, so its BED is added only when it is
  not there already.
- **Testing.** The manifest-entry match (accession from URL or filename → entry) is
  invisible bookkeeping and worth a unit test beside `cndb.test.js`. The panel and the
  loads are checked by eye.

## The manifest

Regenerated on 2026-12-08. All 56 ENCODE entries in the repo copy carry
`annotation`, `biosample` and `companions`. Each of ENCODE's 56 physical-modeling
annotations holds exactly one `cndb`, one `bed` (`bed bed9`, "genome subcompartments")
and one `hic`, all GRCh38, all with S3 URIs. The companion S3 URLs answer a ranged GET
from the Origin `spacewalk.aidenlab.org` with `206` and `Access-Control-Allow-Origin: *`.
The generator in
[cloudflare-storage/cloudflare-storage-howto.md](cloudflare-storage/cloudflare-storage-howto.md)
("The ENCODE CNDB section") now builds the companion fields from ENCODE's annotations,
and it reproduces the committed manifest.

**Human step:** upload it to R2 with `--cache-control no-cache`, as in
[how-to-add-ensembles-to-load-from-list.html](how-to-add-ensembles-to-load-from-list.html).
The fields are additive, so the live app and agents are unaffected until the offer ships.
