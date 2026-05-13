# Phase 1 Scope and Feedback

> **Note:** This document is a **prototype spec** for the dev / engineering team. The prototype demonstrates the intended product behaviour; no production development has happened yet against this scope.

---

## Key feedback — the business team

The team is fully aligned on product direction. Two specific items feed into Phase 1:

1. **Vintage curves — additional analysis is required.**
   In practice, additional vintage-curve analysis is performed that the prototype does not yet specify. Product to connect with **[analytics SME]** to capture the missing analyses and fold them into the Vintage Curves module spec.

2. **Pool construction — pre-defined pool flow** ([business stakeholder]).
   The lender does not always have the liberty to construct a pool from scratch. Often the pool is supplied to the lender and the lender's job is to optimise it by **swapping out roughly 10–20 %** of the loans. This is now in Phase 1 scope inside Pool Construction:
   - Mode selector at the start of Pool Construction with two modes: **Construct** (recommended) and **Review pre-defined pool**.
   - Review mode flags risk at the **segment level** (Product × DPD band) by ECL rate, with segment-level swap as the primary action and loan-level swap as secondary fine-tuning.
   - Optimizer suggests segment swaps within a configurable budget, with projected pool ECL improvement.
   - CSV export of the full swap list (removed / replaced-by-segment / replaced-with-loan), to be sent back to the originator.

---

## Phase 1 — Two key goals

### Goal 1 · Build the platform and validate it on two existing deals

Build the platform per scope — **Loan Tape Analytics → Pool Construction → Structuring** — and use it to run two **existing** securitisation transactions end-to-end as the platform's validation harness:

- **Apollo** — risk-ranked **well** and analytics were **easy** to perform.
- **Mophones** — risk-ranked **poorly** and analytics were **very difficult** to perform.

**Why these two:** Apollo and Mophones span the two ends of the spectrum. If the platform can reproduce the analysis on both, we have evidence it handles both the clean and the messy cases without an analyst falling back to offline work.

**Apollo and Mophones are not live deals.** They are historical transactions being re-run through the platform purely to validate it. Once both deals are reproduced end-to-end with no offline analyst work, the platform clears the validation gate and we onboard the first **live** transaction for evaluation.

#### Module scope

- **Loan Tape Analytics** — tape ingest, DPD methodology, book segmentation, transition matrix, vintage curves, ki score, LGD configuration, ECL computation.
- **Pool Construction** — both modes: construct from scratch (filter engine + optimizer) and review pre-defined pool (segment-level ECL flags + swap workflow).
- **Structuring** — tranche definition, waterfall, economics, deal note.

### Goal 2 · Sandbox for client signup

Stand up a sandbox environment for prospective clients — banks and fund houses — to play with the platform during signup / evaluation:

1. **Curated datasets — 3 to 4 portfolios**
   - Span African securitisation transactions plus a few Indian transactions, to bring diversity into the dataset library.
   - Diverse enough across tenure, asset class and originator profile that funders with different mandates each find a portfolio they would actually evaluate. Not all short-dated. Not only agri.
   - User picks one curated dataset to preload, then carries the full analysis forward against that data.

2. **At least one upload-and-map path**
   - User uploads their own loan data.
   - Map uploaded columns to the canonical schema.
   - Continue analysis end-to-end against the mapped dataset, same as the curated datasets.

---

## Working conventions for the dev team

### Canonical database is the single source of truth
- Every data point shown anywhere in the product must reference a field that exists in the canonical schema.
- Any new derived field requires **explicit approval** from product. Once approved it lives in the **feature-generation module** with a documented formula / logic.
- No ad-hoc fields introduced inside UI components.

### Delivery hygiene
- Default PR base branch: `main`. PRs are opened ready-for-review (not draft).
- Each milestone is demoed against **Apollo** or **Mophones** data, not synthetic-only data, so the validation gate is exercised continuously.
