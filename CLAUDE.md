# Project conventions for Claude Code

## Git workflow
- After pushing a feature branch and opening a PR, **always merge it into `main` immediately** without asking for confirmation. Vercel production deploys from `main`, so the user expects edits to land there as soon as they're committed.
- Default branch for PRs: `main`.
- Create PRs as ready-for-review (not draft).
