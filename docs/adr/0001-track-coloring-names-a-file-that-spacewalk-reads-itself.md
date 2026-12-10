# Track coloring names a file that Spacewalk reads itself

On a Viewer page there is no IGV, so in geenee the ensemble can be colored from a track only if the features reach Spacewalk somehow. We decided that track coloring names the track file, by URL and name, and that the Viewer fetches and parses it itself (plain-text BED and bedGraph, gzipped or not). The agent passes only the URL, which it already holds from the companion search. The viewers stay unconnected (geenee ADR 0002 stands), and a Room shares the coloring and a session saves it like the rest of the structure appearance.

## Considered Options

- **igv passes its features to Spacewalk** through a new channel between the viewers. Rejected for now: it revises geenee ADR 0002 and touches the igv Upstream. It is still the route for formats Spacewalk cannot read, such as bigWig (spacewalk#169).
- **The model carries the colors** through a tool that takes a color per bead. Rejected: thousands of values would pass through the conversation, the model does not know the ensemble's genomic extents, and every chromosome change would mean doing it again.

## Consequences

- Spacewalk carries its own small BED reader beside igv's. The color math is shared: the full app and the Viewer feed the same igv-free core, so the same track gives the same colors in both.
- Sessions store a track URL. Changing this decision later means migrating those sessions.
- A full-app session stores coloring as a pointer to a checked IGV track. Loading one into geenee follows the pointer into the session's IGV part to find the URL.
