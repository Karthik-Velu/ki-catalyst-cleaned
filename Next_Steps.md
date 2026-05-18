# Next Steps — Structuring Engine & Beyond

Living doc capturing what's done, what's queued, and what's worth doing next.
Companion to `Structuring_Engine_Gaps_Plan.md` (history) and
`Waterfall_Configs_And_Calculations.{md,html}` (engine reference).

---

## Where we are

Six chunks of the structuring gap-closure plan shipped (PRs #48–57 plus
follow-ups #58–62). The engine now drives every UI configuration field — no
theatrical inputs. Reserve account redesigned in Option A so initial funding
is explicit at deal close. Methodology flowchart is fully config-aware.

The prototype is in a state where **the design doc should be rewritten by
lifting from the engine source**, rather than the other way around.

---

## Immediate next steps (this week)

### 1. Loan-level cashflow consumption

> **Why**: today the engine uses pool-level shortcuts
> (`poolBalance / monthsLeft`) instead of consuming actual loan schedules.
> Real-deal cashflows are lumpy — heavy maturity months, gaps in between.
> Without lumpiness the cashflow chart looks unrealistically smooth.

**Scope**: wire the engine to consume `loan_master` + `loan_performance`
for the active pool. Synthesise per-loan schedules if real data not yet
available. Aggregate to per-period cashflows.

**Effort**: Medium (2–3 days). Touches `runWaterfallEngine` collection
calculation but the rest of the engine is unchanged.

**Demo value**: High. Cashflow chart finally looks like a real deal.

### 2. Reserve drawdown to cover shortfalls

> **Why**: today when senior interest is short, we just record the shortfall
> as a credit event. Real deals draw down the reserve before declaring a
> miss. Without this, the reserve is sized but never used — its value
> doesn't show up in the engine output.

**Scope**: in each waterfall step, if `paid < due` and `reserve > 0`, draw
the minimum of (remaining shortfall, reserve balance) from the reserve to
plug the gap. Track `reserveDrawdowns` per period.

**Effort**: Small (1 day). Single inner-loop change in the step walker.

**Demo value**: Very high. Now the reserve actively defends senior — under
stress scenarios you see the reserve fluctuate around the floor as it
absorbs hits and refills.

### 3. ECL methodology consumes Vintage Curves output

> **Why**: today period-level losses are `poolBalance × ECL/12 × timing`
> using a static portfolio ECL. The right behaviour is to consume the
> vintage-curve output from M2-A5 — different cohorts have different
> month-on-book loss profiles.

**Scope**: Add a step in the engine that, instead of uniform monthly ECL,
reads the cohort's months-on-book loss curve and applies the per-MOB loss
rate. Requires Vintage Curves to expose curve data as a queryable structure
(not just for display).

**Effort**: Medium-Large (3–5 days). Includes Vintage Curves data shape
work.

**Demo value**: High for credibility — losses now follow the actual
modelled curve shape.

---

## Near-term roadmap (this month)

### 4. Dynamic reserve floor (% of current pool)

> Real deals often scale the floor down as the pool amortises — 1 % of
> current outstanding rather than 1 % of initial. As pool shrinks, excess
> reserve releases to originator each period.

**Effort**: Small (4 hours). Engine change + one UI toggle.

### 5. Reserve step-down dates

> Some deals have explicit step-down dates: at month 12, floor drops from
> 1.0 % to 0.5 %; at month 24, drops to 0.25 %. Provides analyst-driven
> release schedule.

**Effort**: Medium. Need a step-down table editor on the Reserve config.

### 6. Separate interest reserve vs principal reserve

> Two reserves with different floors / caps / purposes. Common in larger
> rated deals.

**Effort**: Medium. Engine refactor to track two `reserveM` accounts.

### 7. Liquidity facility (vs pre-funded reserve)

> Bank line that can be drawn instead of an upfront cash reserve. Cheaper
> for the originator but adds third-party dependency.

**Effort**: Medium-Large. New entity in the deal config, draw/repay
mechanics in the engine.

### 8. Loan-level loss timing

> Today, the Front/Back loss-timing curve is portfolio-wide. Real
> loan-level model: each loan has a vulnerability score from M2-A4
> Transition Matrix, and losses concentrate on the high-vulnerability tail.

**Effort**: Medium. Requires the prior loan-level cashflow work
(item #1) to be in place.

---

## Strategic items (next quarter)

### 9. Module 2 design doc rewrite

The current design doc lags the prototype. Rewrite it to lift directly from
`runWaterfallEngine`, `runTermLoanEngine`, and the `Waterfall_Configs_And_Calculations.md` reference.

Major sections that need filling in the existing doc:
- Waterfall mechanics (currently "Logic will be added after grooming")
- ECL methodology (currently one-line stub)
- Pool construction (no rule-tree, no draft pools, no Suggest Knockouts)
- Missing screens (M2-A3p, M2-A3r, M2-A6, M2-A7)
- Tranche structure JSON schema (currently a typeless blob)

**Effort**: Large. 1–2 weeks of doc work.

### 10. Knapsack-DP pool optimiser (v2)

Current Suggest Knockouts uses greedy. Knapsack-DP is the right next step
— deterministic, near-optimal, still explainable to a credit committee.

**Effort**: Medium. Algorithm + UI to show "best frontier" of pool size vs
ECL trade-off.

### 11. Multi-objective optimiser (v3, only if needed)

Simulated annealing or genetic algorithms when multiple objectives are in
play (ECL + concentration HHI + WA tenure variance).

**Effort**: Large. Defer until v1 is in production and clients ask.

### 12. Production analytics consumption

Currently the engine generates everything in-memory in the browser. For
production:
- Move heavy computation to a Python service (Athena queries for DPD /
  vintage)
- Pre-signed URL pattern for results
- Engine becomes a UI orchestrator + computation client

**Effort**: Large. Module 2 design doc work covers this.

### 13. Covenant monitoring (Module 7 / ki Monitor)

Out of scope for Module 2 prototype. But the structuring decisions made
here (ACR floor, OC trigger, cum loss trigger, cure conditions) define the
covenants that Module 7 will monitor in production. Worth scoping the
handoff data shape.

**Effort**: Medium (handoff spec only).

---

## Quality-of-life items (whenever)

### 14. Engine unit tests

The engine has zero automated tests today. As we add more features (loan-
level, dynamic floor, etc.) the regression surface grows. Should add a small
suite that pins:
- Deal closes with expected month-0 originator cashflow
- Severe stress produces expected senior shortfall pattern
- Cash trap activates / cures at expected periods
- Cum loss kill-switch fires when expected

**Effort**: Medium (1 day to wire jest, ~3–5 days of test coverage).

### 15. Term Loan flowchart

Securitisation has a flowchart now (`WaterfallFlowchart`). Term Loan
doesn't — the page just shows a per-period table. A similar
config-driven diagram would help analysts understand charge type, ACR
breach actions, and prepay penalty interactions visually.

**Effort**: Small-Medium. Copy the WaterfallFlowchart pattern, adapt
for Term Loan.

### 16. Compare-scenarios export

The Compare Scenarios view shows 2–4 scenarios side by side. Add a "Copy
to clipboard as markdown" / "Export to Excel" so analysts can paste into
deal memos.

**Effort**: Small (half day).

### 17. Sensitivity heatmap

A 2D grid showing tranche IRR across two stress dimensions (e.g. loss
multiplier × CPR rate). Visual sensitivity analysis. Bigger than
break-even but smaller than full Monte Carlo.

**Effort**: Medium (1–2 days).

---

## Suggested sequencing

Three-phase plan:

**Phase 1 (week 1–2): Realism + reserve drawdown**
- Item #2 (Reserve drawdown) — quick win
- Item #1 (Loan-level cashflows) — high demo value
- Item #14 (Engine unit tests) — regression safety net before bigger changes

**Phase 2 (week 3–4): Vintage integration + analytics polish**
- Item #3 (ECL methodology from Vintage Curves)
- Item #8 (Loan-level loss timing — builds on #1 and #3)
- Item #15 (Term Loan flowchart)
- Item #16 (Compare export)

**Phase 3 (month 2+): Design doc rewrite + production handoff**
- Item #9 (Module 2 design doc)
- Item #12 (Production analytics consumption planning)
- Item #13 (Covenant handoff spec to Module 7)
- Item #4 (Dynamic floor) and #5 (Step-down dates) if requested

Defer #6, #7, #10, #11, #17 to v2 unless a client deal specifically requires.

---

## How to use this doc

When picking what to work on next, check this list. Items are roughly
sorted by impact-per-effort within each section.

Anything marked **Demo value: High** is a candidate for early-iteration
sessions with the founder. Anything marked **Effort: Small** is good
between-meetings work.

If a stakeholder asks "what's left?", point them at sections 1–3
(immediate) and 4–8 (near-term). Strategic items 9–13 require alignment
across product, tech, and credit teams.
