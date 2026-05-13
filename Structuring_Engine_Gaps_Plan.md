# Structuring Engine — Gap Closure Plan

This document captures the chunked plan to close the gaps between the
structuring prototype's UI and the actual waterfall / term-loan engines.
The goal is for each visible configuration to **visibly change a number
downstream** so the prototype demonstrates the Jira functionality
faithfully.

Reference Jira tickets — Epic **RI-37 Structuring & Cashflow**:
* RI-86 — M2-C1 Tranche Configuration
* RI-87 — M2-C2 Waterfall Mechanics, Computation & Projected Cashflow
* RI-88 — M2-C3 Deal Economics & Scenario Analysis
* RI-92 — M2-C7 Term Loan Structure, Economics & Scenario
* RI-101 — M2-E1 Deal Initiation Gate

Engine implementations in `src/structuring.jsx`:
* `runWaterfallEngine(cfg)` — line 56
* `runTermLoanEngine(cfg)` — line 249

---

## Chunk 1 — Bug fixes + cheap hookups (S)

* Yield-haircut sign fix (engine line 81 — `+` → `−`; flip preset signs)
* Senior / Mezz / Junior Retained toggle wired end-to-end (originator
  cash advance drops by retained notional; retained tranche cashflows
  fold into originator stream). Retention applies to any tranche level
  — senior, mezz, and junior — matching real-world risk-retention
  practice.
* Remove Target Rating column from tranche table (cosmetic; never read
  by engine; clutters the UI)
* Payment frequency Monthly / Quarterly / Annual actually drives when
  tranches pay
* Day count convention (Act/365, Act/360, 30/360) actually scales monthly
  interest accrual
* Remove 48-month engine cap (line 85)
* First payment date + Collection lag (days) shift cashflow timing

## Chunk 2 — EIS strip, Junior forms, Cash trap behaviour (M)

* EIS rate becomes a real waterfall line (new `eis_strip` step)
* EIS treatment (Trap vs Release) changes when originator gets the strip
* Cash FD junior — separate FD account that absorbs losses first;
  released at deal end if not consumed
* First-Loss Guarantee junior — synthetic loss buffer with no upfront
  funding, contingent loss at deal end
* Cash trap behaviour Accelerate-senior — diverts trapped cash to senior
  principal pay-down
* Cash trap behaviour Both — first fills reserve, then accelerates senior
* Cumulative loss trigger — forces amortising priority above threshold

## Chunk 3 — Eligibility rules + loan-level cashflows (M)

* Synthesise per-loan tenor distribution at deal start; lumpy cashflows
  from individual loan maturities
* Loan-level loss timing (vulnerability-weighted)
* Eligibility rules drive replenishment pool profile during revolving
* "Pool composition over time" chart

## Chunk 4 — Break-even, Viability verdict, Originator NPV (M)

* `runBreakeven(cfg, tranche)` — binary search on lossMult until tranche
  IRR ≤ 0
* Break-even table per tranche (IRR · break-even loss rate · ECL
  multiple)
* 6-test viability verdict panel (senior interest never short, principal
  repaid, break-even ≥ 2×, realised yield ≥ target, originator residual
  positive, cash-trap events ≤ threshold)
* Originator NPV @ cost of funds
* Lock-only-when-Viable gate

## Chunk 5 — Compare scenarios + richer tranche metrics (S–M)

* Compare scenarios side-by-side view (2–4 columns)
* WAL per tranche
* Modified duration per tranche
* Cash-on-cash per tranche
* Configurable Front/Back timing pivot (today hard-coded at month 12)

## Chunk 6 — Term Loan parity (M)

* Charge type Fixed (pool locked at close) vs Floating (refreshes against
  eligibility rules)
* ACR breach action — Cash sweep (diverts pool cash to early loan
  paydown)
* ACR breach action — Borrower top-up (pool balance increases)
* ACR breach action — Default trigger (engine stops after curePeriod
  consecutive breaches)
* Origination fee reduces month-0 lender cashflow
* Prepayment penalty applied when CPR > 0
* Cost-of-funds NPV
* Day count / frequency hookups (same pattern as Chunk 1)
* 4-test viability verdict for Term Loan

---

## Suggested phasing

| Phase | Days | Chunks | Headline |
|---|---|---|---|
| 1 | 1–2 | 1 + 2 | "Every config moves a number; junior architecture is real" |
| 2 | 1   | 4     | "Decision tool, not just a calculator" |
| 3 | 1–2 | 3 + 6 | "Engine has real fidelity" |
| 4 | 1   | 5     | "Defendable to credit committee" |
