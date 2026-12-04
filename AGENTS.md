# Spacewalk — Agent Guide

## Agent skills

### Issue tracker

Issues and PRDs live in GitHub Issues on `aidenlab/spacewalk`, driven via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five canonical triage roles, using their default label strings. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `CONTEXT.md` at the root plus `docs/adr/`, alongside the pre-existing `development-notes/` store. See `docs/agents/domain.md`.

## spacewalk-mcp

This repo feeds `aidenlab/spacewalk-mcp`: production's Viewer page (`viewer.html`) is built from the Spacewalk commit that repo pins. A change here reaches production only after `../spacewalk-mcp/scripts/ship.sh` runs. What to do in each repo, including the npm publish of `@aidenlab/spacewalk-remote`: https://github.com/aidenlab/spacewalk-mcp/blob/main/SHIPPING.md
