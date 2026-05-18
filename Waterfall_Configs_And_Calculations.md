---
title: "Waterfall Configs & Calculations"
subtitle: "Structuring engine reference — business + investment team"
date: "May 2026"
---

# 1. Purpose and scope

This document explains how the Securitisation Structuring engine on the ki Catalyst platform calculates the deal waterfall. It is the source of truth for:

- What every configurable field on the Structuring screen represents in business terms.
- What each waterfall step computes and where the cash goes.
- How key mechanics (junior first-loss, cash trap, reserve, replenishment) interact.

Audience: business, investment, structuring, and risk teams reviewing the engine logic before sign-off. Engineers should treat `src/structuring.jsx → runWaterfallEngine` as the source code; this document is the plain-English specification of that code.

The engine simulates the deal **monthly from close (month 0) to maturity**. Each period it computes pool collections, absorbs losses against junior capital, walks an ordered priority list to pay each waterfall step, and updates balances for the next period. Two engines exist on the platform — this document covers the **Securitisation waterfall engine** only. The Term Loan engine is a separate construct (no SPV, no tranches, no waterfall) and is documented elsewhere.

---

# 2. Inputs — what each config field represents

## 2.1 Pool inputs

These fields describe the underlying loan book being securitised. They come from the canonical `loan_master` and `loan_performance` tables produced by Module 1 (Data Ingestion), filtered to the loans selected during Pool Construction.

### `pool.outstandingM` — pool size at close (M KES)

**Definition.** The aggregate principal outstanding across all loans included in the pool at deal close. Computed as the sum of `outstanding_balance` for every loan that survived the Pool Construction filters and was tagged for inclusion.

**What is included.**

- All performing loans that pass the eligibility filters set during Pool Construction.
- Loans that contribute to over-collateralisation (OC). **OC is not a separate group of loans** — it is the structural cushion of pool value above the total issued notes. If `pool.outstandingM = 2,420 M` and total notes issued sum to 2,130 M, the OC cushion is the implicit 290 M (12% of pool) drawn from the same set of loans.

**What is excluded.**

- Loans excluded by Pool Construction filters (over-DPD, ineligible product, exposure breach, missing required fields).
- Defaulted or written-off loans.
- PII fields are not in this figure — only principal outstanding.

**Where the engine uses it.**

- Seeds `poolBalanceM` (the running pool balance, updated every period) and `poolInitial` (a constant reference for all percentage-of-pool calculations).
- Drives every percentage-of-pool calculation: reserve floor and cap, kill-switch trigger denominator, `pct_pool_pa` expense base.
- Sets the absolute size of every tranche via `initialM = pool.outstandingM × sizePct / 100`.

### `pool.eclRate` — expected credit loss rate (% p.a.)

**Definition.** The annualised Expected Credit Loss rate on the pool, as a percentage of outstanding pool balance per year. Sourced from the ECL model in Module 2 (Risk Profile → ECL outputs). Represents `PD × LGD × EAD`, aggregated and annualised across the pool.

**Where the engine uses it.**

- Seeds `effectiveEclRate` — the running monthly ECL the engine applies to compute losses each period.
- Used as the base ECL for replenishment loans during the revolving window: `newReplEcl = pool.eclRate × eligibilityFactor`. See §6.

**Important.** This is an **expected** loss rate, not realised. Scenario overlays apply `lossMult` on top to stress it (e.g. 1.5× = 50% more losses than expected).

### `pool.wacAnnual` — pool weighted-average coupon (% p.a.)

**Definition.** The principal-weighted average of interest rates across the underlying loans, annualised. Reflects what the borrowers are contractually charged on average.

**Where the engine uses it.** Drives scheduled interest collections from the pool:

```
schedInt = poolBalanceM × (pool.wacAnnual / 100 / 12) × dayCountFactor × wacFactor
```

The implicit "natural spread" available for the SPV waterfall is `WAC − weighted investor coupon − expense rate − losses`.

**Important.** WAC is **gross** — not net of losses. The engine subtracts losses separately each period.

### `pool.tenorMonthsAvg` — pool weighted-average remaining tenor (months)

**Definition.** Principal-weighted average of remaining tenor across all loans in the pool at close.

**Where the engine uses it.** Drives the amortising scheduled principal: `schedPr = poolBalanceM / monthsLeft`, where `monthsLeft = max(1, tenorMonthsAvg − m + 1)`. Used only in amortising mode (revolving mode uses a fixed 4% pool turnover assumption).

**Simplification.** This is a pool-level approximation. A production engine would consume loan-level repayment schedules from `loan_performance` for period-accurate principal.

### `pool.loans` — loan count

**Definition.** Number of loans in the pool.

**Where the engine uses it.** Base for `per_loan` expense calculations only. Example: a per-loan trustee fee of 250 KES against 8,500 loans contributes 2.125 M / period.

---

## 2.2 Tranche inputs (`tranches[]`)

Each row of the tranche table is one note in the capital stack. A typical capital stack has Senior + Mezzanine + Junior tranches plus an implicit OC cushion.

### `sizePct` — tranche size (% of pool)

**Definition.** Tranche initial notional as a percentage of `pool.outstandingM` at close.

**Example sizing.** Senior 75%, Mezzanine 8%, Junior 5%, OC 12% (notes total 88% of pool; OC is the implicit 12% cushion).

**Where the engine uses it.** Sets `initialM = pool.outstandingM × sizePct / 100`. The running balance `notionalM` starts equal to `initialM` and decreases as principal is paid down.

### `couponPa` — coupon rate (% p.a.)

**Definition.** Coupon payable to noteholders, annualised. Drives the `sr_interest` and `mz_interest` waterfall steps.

**Important note on Junior coupon.** The engine has a `jr_principal` step but **no `jr_interest` step**. Junior coupon is configured for display but is **not paid as a separate waterfall line**. The originator receives junior's economic return implicitly through the `residual` step (excess cash after all other obligations). This is a known simplification — see Appendix A.

### `tenorMonths` — tranche maturity

**Definition.** Months from close to final maturity. Drives both the amortising or bullet schedule and the interest payment schedule.

### `repayment` — repayment type

- **Amortising.** Tranche pays principal in equal periodic chunks: `notionalM / max(1, periodsRemaining)`. With Monthly payment frequency this is straight-line; with Quarterly or Annual the chunks are larger but less frequent.
- **Bullet.** Tranche pays nothing until `tenorMonths`, then pays full remaining notional in a single shot. Interest accrues normally throughout.

### `retained` — originator retains the tranche

**Definition.** Boolean. True if the originator holds this tranche on its own balance sheet rather than selling it to external investors.

**Impact on cashflows.**

- Month 0: cash advance from external investors excludes this tranche. Originator effectively self-funds the retained slice (their month-0 outflow is larger because they're not getting that cash from investors).
- Each period: this tranche's coupon and principal payments fold into the originator's cashflow stream rather than leaving the SPV.

---

## 2.3 Junior form (`juniorForm`) — the most consequential structural choice

A single 4-state selector on the Junior tranche row that **fundamentally alters the waterfall mechanics and originator cashflow profile**. The four forms answer the question "how does the originator (or external investor) absorb first-loss?" — each has a different cashflow structure.

### Side-by-side comparison

| Aspect | Sold Sub Note | Retained Sub Note | Cash FD | First-Loss Guarantee (FLG) |
|---|---|---|---|---|
| Issued as a real note | Yes | Yes | No | No |
| Who bears first-loss | External Sub Note investor | Originator (via reduced Sub Note repayment) | Originator (via pre-funded FD) | Originator (via post-loss calls) |
| Month-0 cash advance to originator | Notes incl. junior | Notes excl. junior | Notes excl. junior, minus FD posted | Notes excl. junior |
| Counts in `currentNotes` (expense base) | Yes | Yes | No | No |
| `jr_principal` step active | Yes | Yes | No | No |
| Loss absorption mechanism | `juniorTr.notionalM` writes down | `juniorTr.notionalM` writes down | `juniorFD` account drains | `flgBuffer` drains |
| Cashflow signal to originator on loss | None | Lower residual | None during deal | Negative cashflow each period (FLG call) |
| End-of-deal release to originator | None | None | Remaining `juniorFD` | None |
| Maximum loss exposure for originator | 0 (sold) | Junior notional | Junior notional | Junior notional |
| Originator NPV impact (positive cost of funds) | Best (no junior exposure) | Middle | Worst (cash out early, refund late) | Better than Cash FD (pay-as-you-go) |
| Contingent balance-sheet liability post-close | No | No | No (cash already posted) | Yes (until losses exhaust buffer) |

### 1. Sold Subordinated Note

The junior tranche is a real note sold to an external investor.

- **Waterfall behaviour.** `jr_principal` is active; when paid, cash leaves the SPV and goes to the external junior holder.
- **Loss absorption.** Junior note balance writes down by losses. The external investor receives less principal back.
- **Originator economics.** No upfront FD; receives full external notes proceeds (incl. junior); no junior cashflow during or after the deal. Originator's return is the residual line only.

### 2. Retained Subordinated Note

Same structural treatment as Sold Sub Note except: (a) month-0 cash advance excludes junior notional (originator self-funds), and (b) all junior cashflows fold back into the originator's stream.

- **Waterfall behaviour.** `jr_principal` is active. Junior payments leave the SPV but return to the originator's books because they own the note.
- **Loss absorption.** Junior note balance writes down by losses. Originator gets back less junior principal.
- **Originator economics.** Self-funds junior at close (negative month-0); receives junior principal as the deal amortises (positive each period); bears the first-loss directly via the reduced junior principal repayment.

### 3. Cash FD

Junior is **not issued as a note**. Instead the originator posts cash equal to the junior tranche notional into a fixed-deposit account at deal close.

- **Waterfall behaviour.**
  - The `jr_principal` step returns 0 (no junior principal in the waterfall at all).
  - Junior is excluded from `currentNotes`, so it does not inflate `pct_notes_pa` expense calcs.
  - Each period, before the waterfall runs, losses are absorbed against the `juniorFD` account: `juniorFD -= min(lossesM, juniorFD)`.
  - At deal end, the unused `juniorFD` balance is released back to the originator as a final cashflow.
- **Originator economics.**
  - Month 0: cash outflow = `externalNotesM − poolInitial − fdPostedM − initialReserveM`. The `fdPostedM` term equals the junior tranche notional.
  - During the deal: standard residual line.
  - Deal end: receives `juniorFD` remaining = `juniorTrNotional − total losses absorbed by FD` (floored at 0).
- **Effect on the waterfall.** Because Cash FD takes losses out of the SPV's loss chain via a parallel account, the cash side of the SPV sees the same level of losses (the engine still subtracts the full loss from `grossCollectionThisMonth`). The economic effect is realised through the originator getting a partial FD refund at deal end. See Appendix A for the cash-mechanics simplification.

### 4. First-Loss Guarantee (FLG)

Junior is **neither issued as a note nor pre-funded**. The originator provides the SPV with a contingent guarantee — they pay losses to the SPV as they occur, up to a maximum equal to junior notional.

- **Waterfall behaviour.**
  - The `jr_principal` step returns 0.
  - Junior is excluded from `currentNotes`.
  - Each period, losses are absorbed against `flgBuffer`. For each amount `absorbed`:
    - `flgBuffer -= absorbed`
    - `flgCalledM += absorbed` (cumulative tracker)
    - A **negative entry** is pushed to the originator cashflow stream: `{ month: m, amount: −absorbed }`. This represents the FLG call: the originator pays this cash into the SPV that period.
  - No release at deal end (the buffer was contingent capacity, never funded upfront).
- **Originator economics.**
  - Month 0: no FD outflow. Smallest month-0 negative position.
  - During the deal: each period of losses produces a negative cashflow equal to the absorbed amount, capped cumulatively at junior notional.
  - Deal end: no release.
- **Effect on the waterfall.** Like Cash FD, the SPV's cash side still sees losses (engine subtracts full loss from collections). The FLG call mechanism is realised entirely through originator-side cashflow injections, not through the SPV cash.

### Business takeaways

1. **Only Sold Sub Note moves first-loss away from the originator.** The other three forms all keep first-loss on the originator's economic exposure — they differ only in the **timing and mechanism**.
2. **Cash FD vs Retained Sub Note vs FLG all cap the originator's loss exposure at junior notional**, but the **cashflow timing differs sharply**:
   - **Cash FD**: large outflow at month 0, refund at deal end. Highest cost under positive discount rate.
   - **Retained Sub Note**: junior principal returns as the deal amortises. Middle.
   - **FLG**: zero outflow at month 0, pay-as-you-go losses. Lowest NPV cost under positive discount rate; carries an off-balance-sheet contingent obligation.
3. **The engine pays no junior coupon under any form.** The natural junior coupon flows out via residual. If you're pitching a Sold Sub Note investor, the engine's modelled return for them is principal-only — communicate this clearly or accept the modelled return understates their economics.

---

## 2.4 OC, EIS, Reserve

### `ocPct` — over-collateralisation cushion (%)

**Definition.** OC sizing as a percentage of pool, by convention `100% − Σ tranche sizePct`. Default 12%.

**Important.** This is a **display field only** — the engine does **not** read `ocPct` directly. Once tranche `sizePct` values are set, the OC cushion is implicit and the engine computes the OC ratio dynamically each period: `ocRatio = poolBalanceM / (seniorOutstanding + mezzOutstanding)`. If tranche sizes don't add up consistently with `ocPct`, the engine still runs — the OC ratio just reflects the actual tranche-vs-pool numbers.

### `ocTrigger` — cash trap activation threshold (ratio)

**Definition.** OC ratio below which the cash trap activates. Default 1.10 — i.e. when pool falls to less than 1.10× outstanding senior+mezz notional, divert cash to protect senior.

**Use.** Evaluated each period at the `cash_trap` step. See §5.

### `eisEnabled` — EIS master toggle

**Definition.** When false, the `reserve_topup` and `eis_strip` waterfall steps both return 0. When true, both run normally.

### `eisRate` — Excess Interest Strip rate (% p.a.)

**Definition.** Annualised carve-out rate applied to the pool to produce a per-period EIS amount. Typically sized to match the natural deal spread (`WAC − weighted investor coupon − expense rate`).

**Use.** Drives the EIS strip due amount:

```
stripGross = poolBalanceM × eisRate / 100 / 12
due = max(0, stripGross − lossesM)
```

The strip absorbs a thin first layer of losses (period's `lossesM`) before paying anything out.

**Important.** EIS does **not create new economics**. The natural excess spread is already captured by the originator via residual when EIS is disabled. EIS only changes the **timing and routing** of that spread. Setting EIS rate above natural spread does not yield more cash; the strip is capped by available cash and net of period losses.

### `eisTreatment` — where strip cash goes

Two options:

- **Trap into reserve account.** Strip routes to reserve each period. Builds protection; cash reaches originator only via residual or deal-end mechanics.
- **Release to originator periodically.** Strip flows directly to the originator each period. Smoother originator profile; less protective.

### `initialReservePct` — initial reserve funding (% of pool)

**Definition.** Percentage of pool funded into the reserve account at deal close. **Real cash outflow** from originator at month 0. Defaults to `reserveFloor` if not explicitly set.

**Use.** Sets the starting reserve: `reserveM = pool.outstandingM × initialReservePct / 100`. Subtracted from originator's month-0 cash position via `originatorCashflows[0].amount -= initialReserveM`.

### `reserveFloor` — minimum reserve (% of pool)

**Definition.** Minimum reserve balance, as a percentage of initial pool. Defended each period by the `reserve_topup` step: if reserve is below floor, this step diverts collections to restore it.

### `cashTrap.reserveCapPct` — maximum reserve (% of pool)

**Definition.** Maximum reserve balance as a percentage of initial pool. Acts as a hard cap for `cash_trap` (Trap or Both behaviour). **The `eis_strip` step in Trap mode does NOT enforce this cap** — see Appendix A.

---

## 2.5 Cash trap (`cashTrap`)

### `behaviour` — where trapped cash routes

Three modes:

- **Trap to reserve until cured.** (Default.) Diverts cash into the reserve up to the cap. Once cap is reached, additional trapped cash flows out via residual.
- **Accelerate senior amortisation.** All trapped cash pays down senior principal directly. Senior tranche WAL shortens. OC ratio recovers more aggressively because the denominator shrinks.
- **Both.** Fills the reserve first up to cap, then applies the remainder to senior principal acceleration.

### `cureOcRatio` — trap-release OC threshold (ratio)

**Definition.** OC ratio that, sustained for `curePeriods`, releases the trap. Default 1.20.

The gap between `ocTrigger` (1.10) and `cureOcRatio` (1.20) creates hysteresis — the trap doesn't release immediately when OC briefly touches the trigger.

### `curePeriods` — consecutive periods required for cure

**Definition.** Default 2. Prevents the trap from releasing on a one-period OC blip.

### `cumLossTriggerPct` — kill-switch (%)

**Definition.** Cumulative loss percentage at which the engine forces amortising mode for the rest of the deal. Replenishment stops; deal winds down. Default 8% of initial pool.

**One-way switch.** Once tripped, does not reset even if losses stabilise.

---

## 2.6 Structure mode

### `structureMode` — `static` or `revolving`

- **Static.** Amortises from period 1. Pool only shrinks.
- **Revolving.** During the revolving window, scheduled principal collections are reinvested into new pool loans rather than passing through to noteholders. Senior/mezz balances stay flat; OC and reserve build via cash trap and EIS strip.

### `revolvingStart`, `revolvingEnd` — window months

Bracket the revolving window. Typical: months 1 through 18. Outside this window, the amortising priority list applies.

### `replenishmentMode`, `replenishmentPct`, `replenishmentFixed`

Caps on per-period replenishment cash:

- **`pct_principal`** mode: `cap = schedPr × replenishmentPct / 100`. Caps replenishment as a percentage of scheduled principal.
- **`fixed`** mode: `cap = replenishmentFixed`. Flat M/period cap.

### `eligibilityRules` — replenishment quality filter

Filter rule tree (same structure as the analytics-side filter bar) defining the criteria new loans must meet to be eligible for replenishment. Tighter rules → lower-ECL replenishment pool → effective ECL drifts down over the revolving window. Driven by `computeEligibilityFactor` — see §6.

---

## 2.7 Conventions

### `paymentFrequency` — `Monthly` / `Quarterly` / `Annual`

How often tranches actually pay interest and principal. The engine **accrues monthly** in all cases but pays only on cycle months: `m % payEveryNMonths == 0`, where `payEveryNMonths = 12 / paymentsPerYear` (1 for Monthly, 3 for Quarterly, 12 for Annual).

Between cycle months, the tranche-level `due` returns 0 but the underlying notional continues to accrue interest internally.

### `dayCount` — accrual convention

- **Act/365** → factor 1.0
- **Act/360** → factor 365/360 ≈ 1.0139
- **30/360** → factor 1.0 (in a monthly model, equivalent to Act/365)

Multiplied into both pool yield (`schedInt`) and tranche coupon (`sr/mz_interest`).

### `collectionLagDays` — borrower-to-SPV cash lag (days)

Real-world delay between borrower payment and SPV cash availability. Engine converts to whole months: `lagMonths = ceil(lagDays / 30)`. Collections from period `t` arrive in period `t + lagMonths`. The first `lagMonths` periods of the deal have zero cash to walk through the waterfall.

### `firstPaymentDate`

Date of first investor payment. Informational only — not consumed by the engine.

---

## 2.8 Expenses (`expenses[]`)

Each expense line is a `{ basis, rate }` pair. The `expenses` step sums all enabled lines per period.

| Basis | Per-period formula | Typical use |
|---|---|---|
| `fixed_per_period` | `rate` | Trustee retainer, audit fee per cycle |
| `pct_pool_pa` | `poolBalanceM × rate / 100 / 12` | Servicing fee at X% of pool p.a. |
| `pct_collections` | `netColl × rate / 100` | Collection fee as % of cash collected |
| `pct_notes_pa` | `currentNotes × rate / 100 / 12` | Rating agency fee, paying agent fee |
| `per_loan` | `pool.loans × rate / 1,000,000` | Per-loan trustee fee scaled to loan count |

`currentNotes` = sum of `trancheState[i].notionalM` for tranches where `type != Junior` OR `juniorForm == Subordinated Note`. The engine uses **current** outstanding notional (not initial), so `pct_notes_pa` expenses decrease as notes amortise.

---

## 2.9 Priority lists (`priorityRevolving`, `priorityAmortising`)

Two ordered lists, one for revolving and one for amortising mode. Each entry is `{ id, enabled }`. The engine picks the appropriate list each period based on `isRevolving`.

Standard step IDs in typical order:

1. **`expenses`** — SPV operating costs (trustee, servicer, audit, rating agency)
2. **`sr_interest`** — senior coupon
3. **`mz_interest`** — mezzanine coupon
4. **`sr_principal`** — senior principal (amortising) or bullet at maturity
5. **`mz_principal`** — mezzanine principal
6. **`jr_principal`** — junior principal (only when juniorForm == Sub Note)
7. **`reserve_topup`** — restore reserve toward floor
8. **`replenishment`** — buy new loans (revolving mode only)
9. **`cash_trap`** — divert cash when OC < trigger
10. **`eis_strip`** — excess interest carve-out
11. **`residual`** — everything left over → originator

Order constraints enforced at the UI drop handler:

| Constraint |
|---|
| `expenses` must precede every payment step |
| Senior interest before Mezz interest before Junior principal |
| Senior principal before Mezz principal before Junior principal |
| Interest before principal within the same tranche |
| `cash_trap` before `eis_strip` before `residual` |
| `reserve_topup` and `replenishment` before `residual` |
| `residual` must be the very last line |

Toggle-off (disabling a step) is always allowed.

---

## 2.10 Scenario overlays

Modifiers applied on top of the base config to run stress and sensitivity scenarios.

| Field | Effect |
|---|---|
| `lossMult` | Multiplies the periodic ECL rate. 1.5× = 50% more losses than the base expectation |
| `cprPct` | Annualised constant prepayment rate. Converted to monthly: `1 − (1 − cpr/100)^(1/12)`. Reduces pool balance each period |
| `haircutBps` | Reduces pool WAC by N basis points. Positive = yield cut (stress); 100 bps = 1% lower yield |
| `timing` | Loss timing profile across deal life. `Uniform` / `Front` / `Back` |
| `timingPivotMonth` | Pivot month for Front/Back timing. Default 12 |
| `shockMonth`, `shockPct` | One-off loss injection: at month N, add `poolBalance × shockPct/100` to that period's losses |

Pre-built scenarios: Base / Mild / Severe. Custom scenarios are deal-scoped and named.

---

# 3. Per-period algorithm

For each month `m` from 1 to `min(600, max(tranches.tenorMonths) + 6)`:

```
1. Kill-switch evaluation
   if !cumLossKillSwitchHit
      and cumLossesM / poolInitial × 100 ≥ cumLossTriggerPct:
       cumLossKillSwitchHit = true   (one-way; no reset)

2. Mode resolution
   isRevolving = !cumLossKillSwitchHit
              and structureMode == 'revolving'
              and revolvingStart ≤ m ≤ revolvingEnd
   order = isRevolving ? priorityRevolving : priorityAmortising

3. Gross pool cashflows (before loss absorption)
   monthsLeft    = max(1, pool.tenorMonthsAvg − m + 1)
   monthlyYield  = (pool.wacAnnual / 100 / 12) × wacFactor × dayCountFactor
   schedInt      = poolBalanceM × monthlyYield
   schedPr       = isRevolving ? poolBalanceM × 0.04 : poolBalanceM / monthsLeft
   timingF       = 1.0 (Uniform) | 1.6 or 0.4 per Front/Back rules
   periodEclRate = (effectiveEclRate / 100) / 12 × lossMult
   lossesM       = poolBalanceM × periodEclRate × timingF
                 + (m == shockMonth ? poolBalanceM × shockPct / 100 : 0)
   prepayM       = poolBalanceM × monthlyCPR

4. Junior first-loss absorption (depends on juniorForm)
   Cash FD : juniorFD   -= min(lossesM, juniorFD)
   FLG     : flgBuffer  -= min(lossesM, flgBuffer)
             flgCalledM += absorbed
             originatorCashflows.push({ month: m, amount: -absorbed })
   Sub Note: juniorTr.notionalM -= min(lossesM, juniorTr.notionalM)

5. Net cash available to waterfall (after lag)
   grossThisM = max(0, schedInt + schedPr + prepayM − lossesM)
   collQueue.push(grossThisM)
   netColl    = lagMonths == 0 ? grossThisM
                                : (m > lagMonths ? collQueue[m − 1 − lagMonths] : 0)
   cumLossesM += lossesM

6. Walk the priority list top-down
   cash = netColl
   for step in order where step.enabled:
       due       = formula for step.id (see §4)
       paid      = min(due, cash)
       shortfall = max(0, due − paid)
       cash     -= paid
       route paid (see §4)

7. Update balances for next period
   remainingAfter = max(0, poolBalanceM − schedPr − prepayM − lossesM)
   poolBalanceM   = remainingAfter + replenish
   if replenish > 0 and poolBalanceM > 0:
       newReplEcl       = pool.eclRate × eligibilityFactor
       effectiveEclRate = (remainingAfter × effectiveEclRate
                          + replenish × newReplEcl) / poolBalanceM

8. OC ratio for next-period trap evaluation
   ocRatio = (sr + mz) > 0 ? poolBalanceM / (sr + mz) : null

9. Record period state to periods[]
   Break early if every tranche's notionalM < 0.01 and m > 12
```

After the loop:

- **Cash FD**: residual `juniorFD` released to originator as a final cashflow.
- **Every retained tranche** (except junior in non-Sub Note forms): fold all tranche cashflows into the originator stream.
- **Servicer distribution**: `cumServicerM` distributed uniformly across deal life into originator stream.

---

# 4. Waterfall step formulas

For each enabled step in the priority list: compute `due`, set `paid = min(due, cash)`, decrement `cash`, route `paid` per the step's rule. Unmet `due − paid` is recorded as `shortfall` on that tranche / step.

## `expenses`

```
due = sum over expenses[] using basis (see §2.8)
route: cumServicerM += paid
```

Treated as paid to the servicer / trustee. Folded back into the originator's cashflows at deal end (uniform monthly distribution). This reflects the typical securitisation structure where the originator IS the servicer.

## `sr_interest` / `mz_interest`

```
if m % payEveryNMonths != 0: due = 0
else: due = trancheNotional × couponPa/100 × dayCountFactor × payEveryNMonths/12
route: tranche.cumIntPaidM += paid
       tranche.cumIntShortM += shortfall
       if paid > 0: append { month: m, amount: paid } to tranche.cashflowsM
```

Coupon accrues monthly internally but only pays on cycle months. Shortfalls are tracked but **do not roll forward** — there is no deferred-interest account in this engine.

## `sr_principal` / `mz_principal`

```
if repayment == 'Bullet':
    due = (m == tenorMonths) ? notionalM : 0
else:
    if m % payEveryNMonths != 0: due = 0
    else:
        periodsRemaining = max(1, ceil((tenorMonths − (m − payEveryNMonths)) / payEveryNMonths))
        due = notionalM / periodsRemaining
route: tranche.notionalM = max(0, notionalM − paid)
       tranche.cumPrPaidM += paid
       tranche.cumPrShortM += shortfall
       if paid > 0: append cashflow
```

## `jr_principal`

```
if juniorForm != 'Subordinated Note': due = 0
else: same formula as sr/mz_principal
```

Only Sub Note junior pays through this step. Cash FD and FLG juniors absorb losses through their own state variables and never draw on the waterfall.

## `reserve_topup`

```
if !eisEnabled: due = 0
target = poolInitial × reserveFloor / 100
due    = max(0, target − reserveM)
route: reserveM += paid
```

Restores reserve to floor when it has been drawn down. Disabled when EIS is off.

## `replenishment`

```
if !isRevolving: due = 0
if replenishmentMode == 'fixed': due = replenishmentFixed
else: due = schedPr × replenishmentPct / 100
route: replenish = paid   (added to poolBalanceM in algorithm step 7)
```

Active only during the revolving window and only when the kill-switch hasn't fired. The cash paid here is used to buy new loans into the pool, growing `poolBalanceM` for the next period. The quality of those new loans is governed by eligibility (see §6).

## `cash_trap`

See §5 for the full state machine. Activation: `ocRatio < ocTrigger`. Routing depends on `behaviour`.

## `eis_strip`

```
if !eisEnabled: due = 0
stripGross = poolBalanceM × eisRate / 100 / 12
due        = max(0, stripGross − lossesM)
route by eisTreatment:
  'Release to originator periodically':
      originatorCashflows.push({ month: m, amount: paid })
      cumOriginatorM += paid
  'Trap into reserve account':
      reserveM += paid   (no cap enforcement here)
cumEisM += paid
```

The strip absorbs a thin first layer of losses before paying out. In Trap mode the EIS strip can drive `reserveM` above the configured cap — see Appendix A.

## `residual`

```
due  = cash    (whatever remains)
route: cumOriginatorM += paid
       if paid > 0: originatorCashflows.push({ month: m, amount: paid })
```

The catch-all. Whatever cash remains after every other enabled step has been paid goes to the originator. This line captures both the natural excess spread AND the deferred junior return (since the engine has no `jr_interest` step).

---

# 5. Cash trap state machine

Cash trap protects senior when the OC cushion erodes. Once activated, it diverts cash that would otherwise reach subordinate steps (residual, EIS Release, junior payments) into either the reserve or senior principal.

## State variables

- `trapActive` (boolean) — whether currently trapped
- `cureStreak` (integer) — consecutive periods of OC ≥ cure threshold

## Activation and cure

Evaluated each period before computing `due` for the `cash_trap` step:

```
sr = Σ senior outstanding, mz = Σ mezz outstanding
oc = (sr + mz) > 0 ? poolBalanceM / (sr + mz) : 999

if oc < ocTrigger:
    trapActive = true
    cureStreak = 0
elif trapActive:
    if oc ≥ cureOcRatio: cureStreak += 1
    else:                 cureStreak = 0
    if cureStreak ≥ curePeriods:
        trapActive = false
        cureStreak = 0
```

Once `oc < ocTrigger`, the trap activates immediately. To release, OC must hold at ≥ `cureOcRatio` for `curePeriods` consecutive periods — a hysteresis gap that prevents oscillation.

## Routing per behaviour

When `trapActive`:

**Trap to reserve until cured.**

```
cap  = poolInitial × reserveCapPct / 100
due  = min(cash, max(0, cap − reserveM))
route: reserveM += paid
```

**Accelerate senior amortisation.**

```
due = cash
route: reduce = min(paid, senior.notionalM)
       senior.notionalM   -= reduce
       senior.cumPrPaidM  += reduce
       srAccelM           += reduce
       if reduce > 0: append cashflow to senior
```

**Both.**

```
due = cash
toReserve = min(paid, max(0, cap − reserveM))
reserveM += toReserve
toSenior = paid − toReserve
apply toSenior to senior.notionalM via 'Accelerate' routing
```

Each period the trap fires non-zero, `trapEvents += 1`. Viability flags deals where `trapEvents > 6` as marginal.

## Cumulative-loss kill-switch

Separate from cash trap, evaluated at the top of every period:

```
if !cumLossKillSwitchHit
   and cumLossesM / poolInitial × 100 ≥ cumLossTriggerPct:
    cumLossKillSwitchHit = true   (one-way)
```

Once triggered: `isRevolving` becomes false for the rest of the deal; replenishment stops; amortising priority list applies. The deal winds down once losses cross the trigger.

---

# 6. Eligibility-driven replenishment quality

During the revolving window, scheduled principal collections are reinvested in new loans. The quality of those new loans is governed by `eligibilityRules`.

## Eligibility factor

```
count  = total active conditions across eligibilityRules
factor = 1.0 − min(0.30, count × 0.03)
```

| Active conditions | Factor | Effect on replenishment ECL |
|---|---|---|
| 0 | 1.00 | Same ECL as original pool |
| 3 | 0.91 | ~9% lower ECL |
| 5 | 0.85 | ~15% lower ECL |
| 8+ | 0.76 | ~24% lower ECL (capped) |

Each active condition tightens the replenishment ECL by 3 percentage points, capped at 30%. The intent: tighter eligibility rules force the new loans to be better-quality than the original pool average.

## ECL drift

The engine maintains `effectiveEclRate` — the running ECL applied to the pool each month. At close, `effectiveEclRate = pool.eclRate`. When replenishment runs:

```
newReplEcl       = pool.eclRate × eligibilityFactor
effectiveEclRate = (remainingAfter × effectiveEclRate
                   + replenish × newReplEcl) / poolBalanceM
```

A weighted blend of the remaining pool's running ECL and the incoming replenishment's ECL. Each subsequent loss calculation uses `effectiveEclRate`, so the pool's effective loss rate **drifts downward** over the revolving window when eligibility rules are tightened — visible as improved senior coverage and higher originator IRR in the analyst's output.

---

# 7. Reserve account mechanics

One physical balance `reserveM`. Three steps fill it; floor and cap configure its bounds; one initialisation at deal close.

## Initialisation (month 0)

```
initialFundingPct = initialReservePct ?? reserveFloor
reserveM = poolInitial × initialFundingPct / 100
originatorCashflows[0].amount -= reserveM   (real cash outflow)
```

## Bounds

- **Floor** = `reserveFloor × poolInitial / 100`. Defended by `reserve_topup`.
- **Cap** = `cashTrap.reserveCapPct × poolInitial / 100`. Enforced by `cash_trap` (Trap, Both). Not enforced by `eis_strip` Trap routing — see Appendix A.

## Fillers

| Step | Mode | Target |
|---|---|---|
| `reserve_topup` | Always when `eisEnabled` | Restore to floor |
| `cash_trap` (Trap or Both behaviour) | During trap event | Fill toward cap |
| `eis_strip` (Trap treatment) | Each period EIS pays | Unlimited (no cap check) |

## Releases

The engine does **not** auto-release residual reserve to the originator at deal end. The balance simply remains at end-of-deal — see Appendix A.

Implicit releases happen only during `cash_trap` Trap routing: cash refused into the reserve (because it's at cap) flows through residual instead.

---

# 8. Originator cashflow stream

The originator's complete cashflow stream is the basis for originator IRR and NPV. It is constructed during and after the engine loop.

| Source | Timing | Amount |
|---|---|---|
| Initial entry | Month 0 | `externalNotesM − poolInitial − fdPostedM − initialReserveM` |
| Residual line | Each period | `residual.paid` |
| EIS strip in Release mode | Each period | `strip.paid` |
| FLG calls (junior == FLG only) | Each period buffer drains | `−flgAbsorbedM` |
| Retained tranches | Each period | Tranche coupon + principal for that month, for every `tranche.retained == true` (except junior in non-Sub Note forms) |
| Servicer distribution | Each period | `cumServicerM / periods.length` (uniform) |
| Cash FD residual (junior == Cash FD only) | Last period | `juniorFD` remaining |

Where:

- `externalNotesM` = sum of non-retained tranche notionals, with junior included only when `juniorForm == Subordinated Note`
- `fdPostedM` = `juniorTrNotional` if Cash FD, else 0
- `initialReserveM` = `poolInitial × initialFundingPct / 100`

```
originatorIRR = computeIRR(originatorCashflows)
originatorNPV = computeNPV(originatorCashflows, costOfFundsPa)
```

---

# 9. Engine outputs

`runWaterfallEngine(cfg)` returns the following structured outputs.

| Field | Meaning |
|---|---|
| `periods[]` | Per-month state: pool balance, collections, losses, OC ratio, reserve, tranche outstandings, per-step due/paid/shortfall, residual paid, shortfall flag |
| `tranches[]` | Per-tranche outputs: initial/final notional, cum interest paid + short, cum principal paid + short, cashflow stream, IRR, worst shortfall month |
| `originatorCashflows[]` | Full originator stream (§8) |
| `originatorIRR` | IRR of the originator stream |
| `cumLossesM` | Total losses across the deal |
| `cumOriginatorM` | Cumulative cash to originator (note: includes servicer distribution and FLG sign convention) |
| `cumServicerM` | Total servicer fees |
| `trapEvents` | Number of periods the cash trap fired |
| `juniorFDRemainingM` | Cash FD residual at deal end (null for non-FD forms) |
| `flgBufferRemainingM`, `flgCalledM` | FLG state (null/0 for non-FLG forms) |
| `cumEisM` | Total EIS strip paid across the deal |
| `srAccelM` | Senior principal accelerated via cash trap |
| `cumLossKillSwitchHit` | Whether the kill-switch fired |
| `eligibilityFactor` | Final eligibility-driven quality factor |
| `finalPoolEclRate` | Final `effectiveEclRate` |

## Break-even analysis

`runBreakeven(baseCfg, trancheType, baseEngine)` — binary search on `lossMult` to find the smallest stress multiple at which the named tranche's IRR turns non-positive.

```
lo = 1.0, hi = 10.0
for 20 iterations (or until hi − lo < 0.05):
    mid = (lo + hi) / 2
    rerun engine with lossMult = mid
    if tranche IRR is null or ≤ 0: hi = mid
    else:                            lo = mid
return (lo + hi) / 2
```

Output reads: "Senior breaks at 3.2× base ECL". Uses the full base configuration — not simplified defaults — so the result reflects the actual structure.

## NPV and IRR helpers

```
computeNPV(cashflows, annualRate):
    monthlyRate = annualRate / 100 / 12
    return Σ cf.amount / (1 + monthlyRate)^cf.month   (month=0 not discounted)

computeIRR(cashflows):
    Newton-Raphson on annualised rate, with time t = cf.month / 12
```

## Viability tests

Per scenario, six binary tests:

| Test | Pass criterion |
|---|---|
| Senior interest never short | `senior.cumIntShortM < 0.01` |
| Senior principal repaid by maturity | `senior.finalM < 0.5` |
| Senior break-even ≥ 2× base ECL | `breakeven(Senior) ≥ 2.0` |
| Senior realised yield ≥ target | `senior.irr ≥ senior.couponPa/100 − 0.001` |
| Originator residual positive | `cumOriginatorM > 0` |
| Cash trap events ≤ 6 | `trapEvents ≤ 6` |

Verdict:

- All 6 pass → **Viable**
- Senior tests (1–4) all pass, others fail → **Marginal**
- Any senior test fails → **Not viable**

"Lock structure for Deal Note" is enabled only when the Base scenario verdict is **Viable**.

---

# Appendix A — Engine simplifications and known gaps

The current engine is a prototype optimised for end-to-end deal validation. Several behaviours diverge from production-grade securitisation accounting. Business team should review these and flag whether each is acceptable for prototype use or must be closed before live deals.

1. **No `jr_interest` step.** Junior coupon is configured but never paid as a separate waterfall line. Junior return flows out via `residual` only. For an external Sub Note investor, the engine's modelled return understates their actual economics — they receive principal back but their coupon is implicit in residual which goes to the originator.

2. **`ocPct` not consumed by engine.** Purely a display field. The OC ratio is computed dynamically from pool and tranche outstandings. Sizing inconsistency between `ocPct` and `100 − Σ sizePct` does not error — the engine runs with whatever was configured.

3. **EIS Trap routing does not enforce the reserve cap.** When `eisTreatment == 'Trap into reserve account'`, the strip is added to reserve unconditionally — can drive `reserveM` above the configured cap. The other two reserve fillers (`reserve_topup`, `cash_trap` in Trap/Both modes) respect their bounds.

4. **Residual reserve not auto-released at deal end.** The reserve balance at the end of the deal simply remains — no terminal release back to the originator. Production should release residual reserve as a final originator cashflow.

5. **Cash FD / FLG / Sub Note loss absorption does not reduce period cash collections.** Losses are subtracted from `grossCollectionThisMonth` in full, regardless of junior form. The first-loss mechanism (FD drain, FLG call, junior write-down) is accounted for separately via state variables and originator cashflow injections. This produces the correct **cumulative** originator economics but does not reflect real-world cash mechanics in a Cash FD structure (where the FD account would absorb losses BEFORE they hit the SPV's cash side).

6. **Pool collections are pool-level, not loan-level.** Engine uses `poolBalance × 0.04` for revolving and `poolBalance / monthsLeft` for amortising. A production engine should consume `loan_master` and `loan_performance` for true loan-level scheduled cashflows.

7. **ECL is uniform across periods.** With overlay-able Front/Back timing, but loan-level vintage-driven loss curves are not yet plumbed in. Module 2's Vintage Curves output should feed this in production.

8. **Servicer cashflows uniformly distributed.** `cumServicerM` is folded back to the originator as `cumServicerM / periods.length` per period. Acceptable for IRR; not period-accurate.

9. **Day count is a simple monthly scalar.** Real Act/360 vs 30/360 distinctions matter only sub-monthly; the engine approximates.

10. **Replenished loans inherit pool weighted-average characteristics**, adjusted by the eligibility factor. A production engine should generate replenished loans from filter results in a population sense.

11. **Interest shortfalls do not roll forward.** Unpaid coupon in a period is recorded in `cumIntShortM` but does not accrue further interest or rank ahead in subsequent periods. Production may require a deferred-interest mechanism.

12. **No deal-end optional redemption / clean-up call.** The engine runs to scheduled maturity (or until all tranches are paid down). No 10% clean-up call modelling.

---

# Appendix B — Code map

For engineers reviewing or extending the engine.

| Concept | Location in `src/structuring.jsx` |
|---|---|
| Per-period engine loop | `runWaterfallEngine` |
| Step formulas | `due(id)` switch inside engine |
| Junior form state | `juniorFD`, `flgBuffer`, `flgCalledM`, `isSubNote`, `isCashFD`, `isFLG` |
| Cash trap state | `trapActive`, `cureStreak`, `cureOcRatio`, `cureRequired`, `cumLossKillSwitchHit` |
| Eligibility | `computeEligibilityFactor()`, `effectiveEclRate` |
| Conventions | `dayCountFactor`, `payEveryNMonths`, `lagMonths`, `collQueue` |
| Break-even | `runBreakeven` |
| NPV / IRR | `computeNPV`, `computeIRR` |
| Methodology flowchart | `WaterfallFlowchart` component |
