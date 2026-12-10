# How a request travels in geenee

A plain-language account of how the parts of geenee talk to each other, written while working out spacewalk#179 ("color the ensemble from a track"). Accurate as of 2026-12-10.

The question behind it: in a conversation, isn't "map the BED track onto Spacewalk" just Claude chaining operations that already exist? Sometimes it is. This note explains how to tell, and why this case isn't one of them.

## The cast

| Part | What it is | Where it runs |
|---|---|---|
| **The conversation** | Claude or ChatGPT: the model, plus the Host app around it | Anthropic's or OpenAI's servers |
| **geenee** | One Connector (MCP server) that serves the tools of all three viewers. It holds none of them itself: it forwards each call (geenee ADR 0001) | Cloudflare Worker |
| **The three Upstreams** | `igv-bot-mcp`, `juicebot-mcp`, `spacewalk-mcp`: each the MCP server for one viewer | Three Cloudflare Workers |
| **Rooms** | Each Upstream keeps a Room per conversation. For Spacewalk, the Room is a Durable Object that holds the viewer state and is the authority on it (spacewalk-mcp ADR 0001) | Inside each Upstream |
| **The Workspace** | geenee's one web page beside the conversation. It frames the three Viewer pages and shows one at a time (geenee ADR 0002) | The person's browser |
| **Viewer pages** | igv.js, juicebox.js and the Spacewalk Viewer, each in its own frame, each connected by WebSocket to its *own* Room | The person's browser |

## The picture

```
                      the conversation (Claude)
                                 │  tool calls: names + short arguments
                                 ▼  replies: text
                               geenee
                 ┌───────────────┼────────────────┐
                 ▼               ▼                ▼
          igv-bot-mcp      juicebot-mcp      spacewalk-mcp        (Workers)
            Room              Room              Room
                 │ WebSocket     │ WebSocket       │ WebSocket
                 ▼               ▼                 ▼
            igv Viewer     Juicebox Viewer   Spacewalk Viewer      (frames in
                                                                    the Workspace)
```

The important thing is the lines that are **missing**. Nothing connects igv to Spacewalk sideways, either between the Rooms or between the frames. Each column is sealed off from the others. The conversation at the top is the only thing that touches all three.

## One tool call, step by step

Take "set the render style to ribbon":

1. The model picks `spacewalk_set_render_style` from geenee's tool list and calls it with `{ room, style: "ribbon" }`.
2. geenee strips the `spacewalk_` prefix and forwards the call to `spacewalk-mcp`.
3. The Worker turns the call into a **proposal**, `{ type: 'set-render-style', style }`, and hands it to the Room.
4. The Room checks it (it refuses ribbon for a point cloud, for example), applies it to the viewer state and gives the state a new version.
5. The Room broadcasts the new state over WebSocket to every connected Spacewalk Viewer.
6. The Viewer realizes it: it redraws as a ribbon and reports back.
7. The reply travels back up as **text**, and the model reads it.

Every Spacewalk tool works like this. The list of proposals the Room accepts is fixed, in `remote/src/protocol.ts`: load an ensemble, select a group or trace, set the render style, step a radius, set the structure appearance or viewer settings, adjust the background, load a session. **A tool can ask a viewer to do only what one of those proposals describes.**

## The one channel between viewers is the model, and it carries words, not data

When geenee loads a CNDB with its companions, this is what happens:

1. `spacewalk_load_ensemble(url)`: the Spacewalk column loads the CNDB.
2. The model offers the companions, finds them with `juicebox_search_encode`, and gets their URLs back as text.
3. `igv_load_tracks(bedURL)` and `juicebox_load_map(hicURL)`: the other two columns load them.
4. Each turn, `spacewalk_read_viewer_state` tells the model "chr7". The model then calls `igv_go_to_locus("chr7")` and `juicebox_goto_locus("chr7")`.

No code links these steps. The companion offer and the following of the chromosome are both just **instruction text** in geenee (`CNDB_COMPANIONS` in `geenee/src/instructions.ts`). That's what you get for free: the model strings existing tools together, passing short values between them (a URL, a chromosome name, a locus).

This works because each value is short and every tool in the chain already exists.

## Why "map the BED onto Spacewalk" isn't free

Try writing it as a chain of existing tools:

- On the Spacewalk side, there is no tool or proposal that means "color the beads from this track". The Viewer page imports no igv code (`src/viewer.test.js` enforces this), and it can't read a BED file.
- On the igv side, no tool hands the track's features back. igv tools change what igv shows; they don't export its data.
- The model would have to move the data itself: thousands of features, shaded per genomic extent of the current chromosome, and redone whenever the chromosome changes. The model doesn't know the extents, and the conversation is the wrong place for that many numbers anyway.

So no chain of existing tools does it. The coloring isn't a new *arrangement* of capabilities. It's a capability the Spacewalk Viewer doesn't have yet. In the full app it exists only because the IGV panel and Spacewalk share one page, and `TrackMaterialProvider` reaches straight into the igv track object.

## Three ways it could work

**A. Spacewalk reads the file.** The model passes only the BED's URL, a short value like any other. The Viewer fetches and parses the BED and shades the beads.
- Spacewalk: a small BED reader, plus a material provider that feeds plain features to `shadeExtents` (already free of igv).
- spacewalk-mcp: a field in the viewer state for the coloring, proposals to turn it on and off, and the Room's reducer and reply text. Then a release of `@aidenlab/spacewalk-remote` and a pin bump in Spacewalk (spacewalk-mcp ADR 0003).
- geenee: one line of instruction text offering the coloring once companions load. No code; the tool appears in geenee automatically.
- The columns stay sealed off from each other.

**B. The model carries the colors.** A tool would accept colors per bead. This is cheap to build and poor to use, for the reasons above: too much data, extents the model doesn't know, and the work redone on every chromosome change.

**C. igv hands its features to Spacewalk.** This needs a new sideways wire between two columns: a channel in the Workspace, or between two Upstreams. It's the "connecting viewers" work in spacewalk#169, and it revises geenee ADR 0002. It's the only way that scales to bigWig and other formats Spacewalk can't read, and it's the most work.

## Is A a "simple matter of exposing a method"?

Mostly, yes, but the method has to be exposed at **every** layer of the Spacewalk column, not only in the Viewer:

1. **Viewer:** the BED reader and the material provider. This is the only part that does genomics.
2. **Protocol + Room:** the Room is the authority, so a Viewer may not change itself on a tool's behalf. The new state has to exist in the Room, in the session, and on the wire. That's what makes a Room share it and a session save it.
3. **Tool:** the MCP tool and its reply text.
4. **Instruction text:** when the model should offer it.

None of these is large. They cross two repositories and an npm release, and that spread makes the work feel bigger than it is.

## Rule of thumb

> If the request can be written as a sequence of existing tool calls, with only short values (URLs, names, loci) passing between them, it's free: instruction text at most.
> If it needs a viewer to do something it can't do yet, or data to move from one viewer to another, it's engineering, in that viewer's whole column.
