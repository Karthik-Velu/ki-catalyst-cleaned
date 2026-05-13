# Phase 1 Scope and Feedback

## Phase 1 — Two key goals

### Goal 1 · Platform to close two live deals end-to-end

Build the platform per scope — **Loan Tape Analytics → Pool Construction → Structuring** — and run two distinct securitisation transactions through it end-to-end:

- **Apollo**
- **Mophones**

**Reason:** explicitly validate that the platform is capable of producing every piece of analysis required to close these deals, with the analyst no longer needing to do any offline analysis. This is the key validation gate before onboarding a new live transaction for evaluation on the platform.

### Goal 2 · Sandbox environment to onboard new clients

Create a sandbox for prospective clients — banks and fund houses — to play with the platform during the signup / evaluation process.

1. **Curated datasets — 3 to 4 portfolios**
   - Cover a spread of African securitisation transactions plus a few Indian transactions (diversity).
   - Diverse enough that different funder profiles see a portfolio they'd actually evaluate — i.e. **not** all short-dated, **not** only agri.
   - User picks a curated dataset to preload and carries the full analysis forward from there.

2. **At least one upload path**
   - User can upload their own data, map it to the canonical schema, and continue analysis inside the sandbox.

---

## Key feedback — the business team

1. **Vintage curves** — additional analysis is performed in practice that the platform doesn't cover today. Product to connect with **[analytics SME]** and take this forward.

2. **Pool construction — pre-defined pool flow** ([business stakeholder])
   The lender doesn't always have the liberty to construct a pool from scratch. Often the pool is supplied to the lender and the lender's job is to optimise it by **swapping out roughly 10–20 % of the pool**. This is now in scope for Pool Construction (Review mode + segment-level swap workflow is the first cut).

The team was otherwise fully aligned on the product direction.
