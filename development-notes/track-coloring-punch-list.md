# Track coloring in geenee: punch list

Coloring the ensemble from a track (for example, a CNDB's subcompartment BED) in geenee, driven by the conversation. The decisions are in `CONTEXT.md` (**Track coloring**) and `docs/adr/0001-track-coloring-names-a-file-that-spacewalk-reads-itself.md`. For how the parts talk, see `development-notes/spacewalk-mcp/how-a-request-travels-in-geenee.md`. Created 2026-12-10. Delete this file once #179 and its companion issues ship.

Blocking is recorded as GitHub issue dependencies, so each issue's "Blocked by" panel is the live gate.

| # | Ticket | Repo | What | Blocked by | Label |
|---|---|---|---|---|---|
| 1 | [spacewalk-mcp#82](https://github.com/aidenlab/spacewalk-mcp/issues/82) | spacewalk-mcp | Viewer state field `structureAppearance.trackColoring`, the `set-` and `clear-track-coloring` proposals, the `set_track_coloring` and `clear_track_coloring` tools, `read_viewer_state`. **Then release `@aidenlab/spacewalk-remote`.** | none | ready-for-agent |
| 2 | [spacewalk#179](https://github.com/aidenlab/spacewalk/issues/179) | spacewalk | BED/bedGraph reader, the igv-free coloring core split from `TrackMaterialProvider`, the Viewer applying track coloring, the session-format doc. **Then bump the remote pin.** | 1 | ready-for-agent |
| 3 | [spacewalk-mcp#83](https://github.com/aidenlab/spacewalk-mcp/issues/83) | spacewalk-mcp | `load_session` follows a full-app session's checked IGV track to its URL. | 1 | ready-for-agent |
| 4 | [geenee#109](https://github.com/aidenlab/geenee/issues/109) | geenee | Instruction text: offer track coloring once the companions load; clear it on a failed draw. | 1, 2 | ready-for-agent |
| 5 | [spacewalk#180](https://github.com/aidenlab/spacewalk/issues/180) | spacewalk | The full app restores track coloring from a session. **Parked:** nothing produces such a session yet. | 2 | needs-triage |
| 6 | [spacewalk#169](https://github.com/aidenlab/spacewalk/issues/169) | spacewalk | Connect igv and Spacewalk for formats Spacewalk can't read (bigWig). Needs an RFC and a geenee ADR first. | none | none (later) |

## Order

1 → 2 → 4 is the critical path to the feature working in geenee. 3 can run alongside 2 once 1's remote is released. 5 and 6 wait until something needs them.

## Shipping, per spacewalk-mcp `SHIPPING.md`

- [ ] **#82 merged.** Release `@aidenlab/spacewalk-remote`. Deploy the Worker to dev (`scripts/deploy-dev.sh worker`).
- [ ] **#179 merged,** with the pin bumped. Deploy the Viewer to dev (`scripts/deploy-dev.sh viewer`).
- [ ] **#83 merged.** Deploy the Worker to dev.
- [ ] **geenee#109 merged.** Deploy geenee to dev.
- [ ] **Acceptance check** in geenee dev: steps 1–5 of #179.
- [ ] **Release to production:** `scripts/ship.sh` moves `viewer.pin`, then geenee production.
