# Spacewalk

Spacewalk visualizes the 3D structure of chromatin captured by super-resolution microscopy, alongside the 1D genomic tracks (IGV) and 2D contact maps (Juicebox) that describe the same locus.

This glossary is the project's canonical vocabulary. It defines *what terms mean*, not how anything works — for mechanism, see `development-notes/`.

## Language

### The data

**Ensemble**:
A collection of traces loaded from a single `.sw` or **CNDB** file — the unit of "what is currently loaded."
_Avoid_: dataset (Juicebox uses `dataset` for a Hi-C map, which is a different thing)

**Ensemble group**:
A named subset within an ensemble file; one group is current at a time, selected by its key. In a **CNDB** file each chain, one **replica**'s model of one chromosome, is an ensemble group.

**Default ensemble group**:
The group an ensemble opens to when no key is named: the first group of a `.sw` file, and the lowest replica of the first chromosome in a **CNDB** file. Only the Viewer that opened the file knows it; a Room names it once a Viewer has reported it (spacewalk-mcp ADR 0007).

**Trace**:
One measured 3D path through the genome — a single observation of the structure. An ensemble holds many.
_Avoid_: model, structure (the 3D structure is what gets *rendered*, not a trace)

**Genomic extent**:
One discrete genomic region of a trace, with a genomic span in base pairs and a slice of the ramp. The ordered list of them is the ensemble's spine; a position in that list is an **index**.
_Avoid_: bin (a Hi-C map concept), locus (that's the whole span)
_Accepted shorthand_: region, window

**Gap**:
A stretch of the genomic span with no genomic extent — data absent, or a defect deliberately ignored. Gaps exist only in base-pair space; the ramp is laid out by index, so every interpolant lands in a region. A **ball** is still drawn at a gap, undersized; a **stick** bridges straight across it.

**Locus**:
The genomic span the current ensemble group covers, as a whole. In a `.sw` ensemble it is usually the span of the whole ensemble; in a **CNDB** ensemble it is one chromosome, and stepping to another chromosome's group changes it.

**`.sw`**:
Spacewalk's own HDF5 file format, and the one it is built around.

**CNDB**:
The Nucleome Data Bank format (`.cndb`, HDF5), used by ENCODE for simulated ("physical modeling") ensembles. Spacewalk reads it alongside `.sw`. Its frames are traces; each is a single point per genomic extent, never a point cloud. Live contact and distance maps are not made for a CNDB ensemble.

**Replica**:
One independent simulation run in a **CNDB** ensemble. A replica holds one chain per chromosome, so a CNDB ensemble group is one replica's chain for one chromosome.

**Physical-modeling annotation**:
ENCODE's record for one simulated sample, of annotation type "physical modeling". It holds three files: the CNDB ensemble, its simulated contact map, and the subcompartment BED the simulation was driven by. The CNDB is the reason Spacewalk reads it; the other two are its **companions**, which a person may or may not want alongside. In the full app IGV and Juicebox always follow the locus Spacewalk is on, so the companions follow it too. Where the viewers are otherwise independent, as in geenee, the companions are the one exception: only while they are shown beside their own CNDB does Spacewalk drive the locus, and IGV and Juicebox, with everything they show, follow its chromosome. Nowhere else there are the viewers required to share a locus.
_Avoid_: set, bundle, triple, annotation (alone — a BED track is an annotation too)

**Companion offer**:
The question put to a person right after they load a CNDB whose companions are known: load them, or not. Accepting loads all of them; there is no picking one. It is made only for a load the person started, never when a session is restored. The full app makes it with its own controls; in geenee the agent makes it in conversation. Nothing on a Viewer page makes it. A CNDB with no known companions gets no offer.
_Avoid_: prompt, popup (name the mechanism, not the meaning)

**Load companions automatically**:
A person's standing choice to skip the companion offer and have the companions loaded every time. It belongs to one person in one browser: it is never part of a session, never carried by a Share URL, and is not a viewer setting. It can be turned off as readily as it was turned on.
_Avoid_: default (overloaded), preference (alone)

**Ensemble catalog**:
The list of hosted ensembles a person can pick from by name without knowing a URL, arranged in **catalog sections**. It is one list, shared by the full app and by any agent driving a Viewer. It holds real datasets as well as demonstrations, so it is not a list of examples.
_Avoid_: example ensembles, trace list, Load From List (that names the menu item that opens it)

**Catalog section**:
One named part of the ensemble catalog, grouping ensembles that share an origin, such as ENCODE's CNDB ensembles or the point clouds.
_Avoid_: group (an ensemble group is a different thing), folder

### Coordinates

**Interpolant**:
A continuous coordinate in `[0,1]` along the ramp (equivalently, along the ribbon curve). The shared first language of every input: producers speak interpolants, and the discrete index is a *projection down* from one.

**Quantization**:
Deriving a discrete index from a continuous interpolant. The governing conceit of navigation in Spacewalk: **navigation is continuous, the data is discrete.**

### Rendering the structure

**Render style**:
Which of the three mutually exclusive ways the 3D structure is drawn: **ball-and-stick**, **ribbon**, or **point cloud**. Exactly one is active. Point cloud is dictated by the ensemble, not chosen: a point-cloud ensemble is always drawn as a point cloud, and the user chooses between ball-and-stick and ribbon only for a trace ensemble.
_Avoid_: mode, view type

**Visualization**:
The object that draws the 3D structure in one render style. The **active visualization** is the one for the current render style — the single place the render-style switch lives.
_Avoid_: viz (fine in conversation, not in identifiers or issue titles)

**Ball**:
The sphere drawn at one genomic extent's 3D location — a measured position. One per index, gaps included; a ball at a gap is drawn deliberately undersized, marking data that is absent rather than a location that was measured.

**Stick**:
The cylinder drawn between two consecutive *present* extents. A stick asserts connectivity along the molecule, not distance, and bridges gaps — it may span an absent extent, joining the two locations on either side. Sticks can be hidden without ceasing to exist.

**Radius step**:
Ball and stick radii are chosen from a fixed ladder of discrete values; the control moves an index along the ladder and the radius itself is never named by the user. The same conceit as **quantization** — continuous intent, discrete realization.

**Material provider**:
The source of color for the 3D structure: given an interpolant, it yields a color. The **color-ramp material provider** colors by genomic position; the **track material provider** colors by the features of one or more tracks, blended. In the full app those are the tracks checked in IGV.

**Track coloring**:
Coloring the 3D structure from the features of a track, in place of the color ramp. In the full app a person turns it on by ticking the checkbox Spacewalk adds beside each track in its IGV panel, and may tick several, which are blended. The IGV viewer in geenee has no such checkbox: there a person asks for it in conversation and the agent turns it on, for one track at a time. In geenee it names a track file, not a track shown in a viewer: removing that track from IGV leaves the coloring in place. It ends when it is turned off, when a color ramp is picked, or when another ensemble loads; in geenee, coloring from a second track replaces the first. Part of the structure appearance.
_Avoid_: BED painting, subcompartment coloring (those name one case of it)

### Highlighting

**Selection**:
The single shared highlight state — a list of `{ index, interpolant }` entries. Every input writes it; every surface renders it. One state, many writers, one renderer per surface.
In a Room it has two parts: the **local** selection, which this page's producers write, and the **remote** selection, another Viewer's highlight relayed through the Room (spacewalk-mcp ADR 0006). The local one is drawn while it isn't empty; otherwise the remote one is. Only the local one is sent out.

**Surface**:
Something that reflects the selection. There are two: the **navigator strip** (the band on the color ramp) and the **3D structure**.

**Producer**:
An input that converts a pointer position into selection entries and writes them. There are four: the navigator ramp, the IGV pointer, the Juicebox crosshairs, and the 3D raycast picker. The picker picks balls only, so it produces nothing in ribbon or point cloud. Every producer is a pointer under direct user interaction: highlighting exists to link a gesture in genomic space to the corresponding place in 3D space, and nothing that is not a user's pointer writes the selection. A remote highlight is another person's pointer, relayed: it fills the remote selection and is not a producer on this page.
_Avoid_: source, input (as nouns for this role)

**Driver / receiver**:
A participant that *writes* the selection is a driver; one that *reflects* it is a receiver. The relationship is deliberately asymmetric — the navigator is the only participant that is both.

**Highlight**:
What lights up at a discrete index — the strip band, the lit ball, the point-cloud subset. Always quantized to a whole genomic extent.

**Locator**:
A continuous position marker that tracks the raw pointer, not a discrete region: the ribbon **bead** and the IGV cursor guide line. Distinct from a highlight, and never called one — the bead glides where the highlight steps.

**Genomic navigator**:
The color-ramp strip that both drives highlighting (on hover) and renders it (as a band).
_Avoid_: color ramp (that's the gradient the navigator draws), ruler

### The 2D maps

**Hi-C map**:
A static, externally measured contact map, rendered by Juicebox's own tile pipeline.

**Live contact map**:
A contact map computed on demand from the loaded ensemble's traces, rendered by Spacewalk.

**Live distance map**:
A distance matrix computed on demand from the same traces, rendered by Spacewalk. Derived alongside the live contact map, never separately.

**Simulated contact map**:
A contact map computed from an ensemble's traces ahead of time, by whoever made the ensemble, and published beside it as a `.hic` file; Juicebox renders it. It is not measured, so it is not a Hi-C map, and it is not computed by Spacewalk, so it is not a live contact map. Its use is to set it beside the measured Hi-C map of the same sample. ENCODE labels it "fold over change matrix".
_Avoid_: Hi-C map, in-silico Hi-C (ENCODE's step name, not a term here)

### Linkage

**Port**:
A named boundary where data crosses between the 3D viewer and a companion viewer (IGV, Juicebox), defined by the shape of what crosses, not by who is on the other side. There are three: a 1D signal over genomic positions comes **in** (feeds the track material provider); a contact matrix goes **out** (becomes a live contact map); a genomic selection, in base pairs, goes **in and out** (highlight sync). A port may be unconnected — the viewer is whole without it.
_Avoid_: link, bridge, integration (as nouns for this boundary)

### Persistence

**Session**:
The restorable state of the app — loaded ensemble, render style, structure appearance, camera, tracks, checked material-provider tracks.

**Structure appearance**:
How the 3D structure is drawn, as distinct from the furniture around it: ball and stick radius steps, whether sticks show, point size and transparency, color ramp, track coloring, circular genome. Part of the session, unlike the viewer settings. The shape of its session block is in `development-notes/spacewalk-mcp/session-format.md`.
_Avoid_: render settings, viewer settings (those are the furniture)

**Viewer settings**:
The appearance of the scene's furniture — background color, axes, ground plane, and the reference ruler's visibility and color. Kept beside the session, never in it. Where there are several viewers on one shared scene, the viewer settings are shared too: everyone sees the same picture. The ruler's on-screen placement is *not* a viewer setting — it belongs to one window, like whether an overlay is open.
_Avoid_: preferences (they are a fact about the scene, not about a person)

**Hand change**:
A change a person makes at the viewer's own controls, as opposed to one the viewer is told to make. On a viewer page attached to a Room (`spacewalk-mcp`; see its `GLOSSARY.md`) each one is proposed to the Room, which alone applies it. The camera is the exception: the viewer's `CameraLightingRig` owns the pose, and a person's camera moves are relayed to other viewers, not proposed (`spacewalk-mcp` ADR 0005).
_Avoid_: user edit, local change

**Snapshot URL**:
A viewer-page URL that shows one frozen view with no Room (`spacewalk-mcp`'s live shared scene; see its `GLOSSARY.md`): a `spacewalkSessionURL` session parameter beside a `viewerSettings` parameter, both session strings. The `spacewalk-mcp` Worker writes one for `get_shareable_url`. See `development-notes/spacewalk-mcp/session-format.md`.

**Share URL**:
The link the Share modal hands out: a Spacewalk launch URL carrying the session as session parameters, so whoever opens it gets the same session. Usually shortened to a `t.3dg.io` link; shortened or not, it is the same Share URL — shortening is delivery, not a different thing. Unlike a Snapshot URL, it restores a whole session rather than showing one frozen view.
_Avoid_: short link, tiny URL (those name the delivery, not the link)

**Session string** vs **session parameter**:
A *session string* is the payload — `blob:<BGZip>`, `data:<BGZip>`, or `data:application/gzip;base64,…`. A *session parameter* is a query parameter carrying one; a Spacewalk launch URL composes three of them, `spacewalkSessionURL`, `sessionURL` (igv) and `session` (juicebox), and every value is written **raw**. The session string is the contract Spacewalk shares with juicebox — both apps read the same payload set, and neither owes the other its query string, so a whole URL is not portable between them. `uncompressSessionURL` reads strings for that reason, and refuses a session **URL** by name: juicebox fetches one and sniffs the document, Spacewalk does not and is not gaining the arm. See juicebox.js `docs/adr/0011-session-string-is-the-cross-host-contract.md` and `src/sessionURLCodec.test.js`, which runs juicebox's own fixture corpus against this decoder.
