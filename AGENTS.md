# Spacewalk — Agent Guide

## Agent skills

### Issue tracker

Issues and PRDs live in GitHub Issues on `aidenlab/spacewalk`, driven via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five canonical triage roles, using their default label strings. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `CONTEXT.md` at the root plus `docs/adr/`, alongside the pre-existing `development-notes/` store. See `docs/agents/domain.md`.

## spacewalk-mcp

The production Viewer page (`viewer.html`) is built by `aidenlab/spacewalk-mcp` from the Spacewalk commit named in that repo's `viewer.pin`. A change here reaches production only after the pin moves there. This repo depends on spacewalk-mcp only through the version of `@aidenlab/spacewalk-remote` in `package.json`. What to do in each repo: https://github.com/aidenlab/spacewalk-mcp/blob/main/docs/when-spacewalk-changes.html
