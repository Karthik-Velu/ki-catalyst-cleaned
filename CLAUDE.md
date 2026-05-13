# Project conventions for Claude Code

## Git workflow
- After pushing a feature branch and opening a PR, **always merge it into `main` immediately** without asking for confirmation. Vercel production deploys from `main`, so the user expects edits to land there as soon as they're committed.
- Default branch for PRs: `main`.
- Create PRs as ready-for-review (not draft).

## Data conventions
- A canonical database is the single source of truth for every data point shown in the product. Any UI surface must reference fields that exist in the canonical schema.
- Additional derived fields require **explicit approval** from the user and must be implemented in the feature-generation module with a clear, documented formula / logic for how the variable is derived.
- Do not introduce new fields ad-hoc inside UI components.

## Phase 1 scope (summary)

**Goal 1 — Platform for live deals.** Loan Tape Analytics → Pool Construction → Structuring, validated by running **Apollo** and **Mophones** end-to-end with no offline analyst work. This is the gate before onboarding any new live transaction.

**Goal 2 — Sandbox for client onboarding.** For prospective institutional clients:
1. 3–4 curated datasets spanning African + a few Indian securitisation transactions, diverse enough (tenure, asset class) that different funder profiles find a portfolio worth evaluating.
2. At least one upload-and-map path so users can bring their own data into the sandbox and continue analysis.

**Key feedback in scope:**
- Vintage curves need additional analysis the platform does not cover today — product to connect with [analytics SME].
- Pool Construction must support a pre-defined pool flow where the pool is supplied and the lender optimises by swapping out ~10–20 % ([business stakeholder]). Implemented as Review mode + segment-level swap workflow.

Full doc: `Phase_1_Scope_and_Feedback.md`.
