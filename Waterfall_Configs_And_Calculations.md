# Waterfall Configs & Calculations

Reference doc for the structuring engine: every configurable field, every
formula, every conditional branch. Authoritative — the engine in
`src/structuring.jsx → runWaterfallEngine` is the source; this note explains it
in plain English.

Pair with: `Structuring_Engine_Gaps_Plan.md` (the gap-closure history) and
CLAUDE.md Structuring section (the conventions index).

---

## 1. Engine inputs at a glance

Per-period engine state is computed from these configured inputs (set on the
Securitisation Structure screen, M2-C1 + M2-C2):

| Group | Field | Default | What it controls |
|---|---|---|---|
| **Pool** | `pool.outstandingM` | from approved pool | Starting pool balance |
| | `pool.eclRate` | from approved pool | Starting annual ECL rate |
| | `pool.wacAnnual` | from approved pool | Pool weighted-average coupon |
| | `pool.tenorMonthsAvg` | from approved pool | Average remaining tenor |
| **Tranches** | `tranches[].sizePct` | 75 / 8 / 5 | % of pool issued as that tranche |
| | `tranches[].couponPa` | 14 / 18 / 22 | Coupon rate p.a. |
| | `tranches[].tenorMonths` | 24 / 24 / 30 | Tenor of the tranche |
| | `tranches[].repayment` | Amortising / Bullet | Principal repayment profile |
| | `tranches[].retained` | false | Originator retains the tranche (cashflows fold into originator IRR; cash advance drops by retained notional) |
| **Junior form** | inline 4-option selector on junior row | Subordinated Note | Sub Note / Cash FD / FLG (see §6) |
| **OC** | `ocPct` | 12 | Over-collateralisation % (pure cushion, not issued) |
| | `ocTrigger` | 1.10 | OC ratio threshold below which cash trap activates |
| **Reserve** | `reserveFloor` | 1 % | Minimum reserve balance (defended by `reserve_topup`) |
| | `cashTrap.reserveCapPct` | 5 % | Maximum reserve balance (cap for `cash_trap` and `eis_strip`) |
| **EIS** | `eisEnabled` | true | Whether `eis_strip` waterfall step runs |
| | `eisRate` | 2 % | Carve-out rate p.a. |
| | `eisTreatment` | Trap into reserve | Trap → reserve, OR Release → originator |
| **Cash trap** | `cashTrap.behaviour` | Trap to reserve until cured | Trap / Accelerate senior / Both |
| | `cashTrap.cureOcRatio` | 1.20 | OC ratio at which trap cures |
| | `cashTrap.curePeriods` | 2 | Consecutive periods cure must hold |
| | `cashTrap.cumLossTriggerPct` | 8 % | Kill-switch — force amortising when cum losses exceed this |
| **Structure mode** | `structureMode` | revolving | static OR revolving |
| | `revolvingStart` / `revolvingEnd` | 1 / 18 | Months of revolving window |
| | `replenishMode` | pct_principal | pct_principal OR fixed |
| | `replenishPct` | 100 | Cap as % of schedPr |
| | `replenishFixed` | 0 | Fixed M / period (when fixed) |
| | `eligibilityRules` | (filter rule tree) | Drives replenishment pool quality factor |
| **Conventions** | `paymentFrequency` | Monthly | Monthly / Quarterly / Annual — gates which months pay |
| | `dayCount` | Act/365 | Act/365 / Act/360 / 30/360 — multiplier on monthly fraction |
| | `collectionLagDays` | 5 | Days between borrower payment and SPV cash availability |
| | `firstPaymentDate` | 2026-07-15 | Currently informational |
| **Expenses** | `expenses[]` | trustee, servicer, audit, etc. | Per-line basis: fixed / pct_pool_pa / pct_collections / pct_notes_pa / per_loan |
| **Waterfall priority** | `priorityRev[]` / `priorityAmort[]` | (default lists) | Ordered list of waterfall steps with `enabled` flag |
| **Scenario overlays** | `lossMult` | 1.0 | Multiplier on monthly ECL |
| | `cprPct` | 0 | Annual constant prepayment rate |
| | `haircutBps` | 0 | Reduces pool WAC by this many bps |
| | `timing` | Uniform | Uniform / Front / Back loss timing |
| | `timingPivotMonth` | 12 | Front/Back pivot month |
| | `shockMonth` / `shockPct` | null / 0 | One-off loss shock |

---

## 2. Per-period algorithm

For each month `m` from 1 to `min(48, tenor + 6)` (cap removed in Chunk 1):

```
1. Evaluate kill-switch
   if (cumLosses / poolInitial × 100) ≥ cumLossTriggerPct → cumLossKillSwitchHit = true

2. Determine mode for this period
   isRevolving = !cumLossKillSwitchHit
              && structureMode == revolving
              && revolvingStart ≤ m ≤ revolvingEnd
   order = isRevolving ? priorityRev : priorityAmort

3. Compute collections (before loss absorption)
   schedInt = poolBalance × (WAC × dayCountFactor × (1 - haircutBps/10000)) / 12
   schedPr  = isRevolving ? poolBalance × 0.04 : poolBalance / monthsLeft
   timingFactor = 
       if timing == 'Front' && m ≤ timingPivotMonth: 1.6
       if timing == 'Front' && m >  timingPivotMonth: 0.4
       if timing == 'Back'  && m ≤ timingPivotMonth: 0.4
       if timing == 'Back'  && m >  timingPivotMonth: 1.6
       else: 1.0
   periodEclRate = effectiveEclRate / 12 × lossMult
   losses   = poolBalance × periodEclRate × timingFactor
              + (shockMonth == m ? poolBalance × shockPct/100 : 0)
   prepay   = poolBalance × monthlyCPR  (where monthlyCPR derived from cprPct)

4. Apply junior first-loss absorption (junior form specific — see §6)
   - Sub Note: jrTr.notionalM reduces by min(losses, jrTr.notionalM)
   - Cash FD: juniorFD reduces by min(losses, juniorFD)
   - FLG: flgBuffer reduces; each drain emits negative originator cashflow

5. Compute net collections available to the waterfall
   grossColl    = max(0, schedInt + schedPr + prepay - losses)
   netColl      = collectionLagDays > 0 ? grossColl_from_period(m - lagMonths) : grossColl

6. Walk the priority list top-down
   runningCash = netColl
   for each enabled step in order:
       amountDue = formula for that step (see §3)
       paid      = min(amountDue, runningCash)
       shortfall = amountDue - paid
       runningCash -= paid
       (route paid into the appropriate accumulator — reserve, tranche notional, originator stream, etc.)

7. Update balances
   poolBalance     -= (schedPr + prepay + losses) ; then += replenish (if any)
   if replenish > 0: effectiveEclRate = blend(remaining × current, replenish × current × eligibilityFactor)
   trancheNotional -= principal paid for each tranche
   reserve         += (reserve_topup paid) + (cash_trap paid in Trap mode) + (eis_strip paid in Trap mode)

8. Compute OC ratio for next period
   srNotional + mzNotional = sum of senior + mezz outstanding
   ocRatio = poolBalance / (srNotional + mzNotional)
```

---

## 3. Waterfall step formulas

The priority list is just an ordered set of these step IDs. The engine
evaluates each step's `amountDue` using these formulas. `paid = min(due,
runningCash)`.

### `expenses`
```
sum over expenses[]:
  basis = 'fixed_per_period':    rate
  basis = 'pct_pool_pa':         poolBalance × rate/100/12
  basis = 'pct_collections':     netColl × rate/100
  basis = 'pct_notes_pa':        initialNotes × rate/100/12
  basis = 'per_loan':            pool.loans × rate / 1_000_000
```
`initialNotes` excludes junior unless `juniorForm == 'Subordinated Note'`.

### `sr_interest` / `mz_interest`
```
trancheNotional × couponPa / 12 × dayCountFactor
```
Paid only on cycle months when `paymentFrequency != Monthly`. Day count factor:
- Act/365 → 1.0
- Act/360 → 365/360 ≈ 1.0139
- 30/360 → 1.0 (in monthly model, equivalent to Act/365)

### `sr_principal` / `mz_principal`
```
if (repayment == 'Bullet'):
    return m == tenor ? notional : 0
return notional / max(1, tenor - (m - 1))
```

### `jr_principal`
```
if (juniorForm != 'Subordinated Note'): return 0
same formula as sr/mz_principal
```
Only Sub Note junior gets cash-pay treatment. Cash FD and FLG don't pay a
junior coupon or principal — see §6.

### `reserve_topup`
```
if (!eisEnabled): return 0
target = poolInitial × reserveFloor / 100
return max(0, target − reserveBalance)
```

### `replenishment`
```
if (!isRevolving): return 0
if (replenishMode == 'fixed'): return replenishFixed
return schedPr × replenishPct / 100
```
Paid cash is added to `poolBalance` for next period. Quality-adjusted via
`eligibilityFactor` (§7).

### `cash_trap`
```
ocRatio = poolBalance / (srNotional + mzNotional)
if (ocRatio < ocTrigger):
    trapActive = true

if (trapActive):
    cap = poolInitial × reserveCapPct / 100
    behaviour controls routing — see §5
else:
    return 0
```
Cure logic — see §5.

### `eis_strip`
```
if (!eisEnabled): return 0
gross = poolBalance × eisRate / 100 / 12
return max(0, gross - periodLosses)
```
Paid amount routes per `eisTreatment`:
- "Trap into reserve account" → adds to reserve up to cap; excess to originator
- "Release to originator periodically" → flows directly to originator

### `residual`
```
return runningCash  // everything left at this point goes to originator
```

---

## 4. Reserve account semantics

There is **one physical reserve account** (`reserveM` in the engine). Two
configured bounds — floor and cap — and three filling steps.

```
┌─ Cap (reserveCapPct × poolInitial) ─────── ceiling for cash_trap and eis_strip
│
│  ← cash_trap (Trap mode) fills toward cap
│  ← eis_strip (Trap treatment) fills toward cap
│
├─ Floor (reserveFloor × poolInitial) ────── target maintained by reserve_topup
│
│  ← reserve_topup keeps reserve ≥ floor by diverting collections
│
└─ 0
```

Releases from reserve happen implicitly when:
- Reserve balance > cap → excess flows to originator (in Trap mode) or to senior
  accel (in Both mode)
- Deal end → residual reserve becomes part of final originator cashflow

In Chunk 2 the reserve floor and cap are exposed as separate config fields
even though they share one physical account. They're bounds on the same value.

---

## 5. Cash trap mechanic

Activates when `OC ratio < OC trigger`. Once active, stays active until cured.

### Three behaviours

**1. Trap to reserve until cured** (default)
- Trapped cash → reserve up to cap
- Reserve cap reached: trap is essentially full, extra cash flows to residual

**2. Accelerate senior amortisation**
- Trapped cash → senior principal pay-down (early)
- Senior notional shrinks faster, OC ratio recovers more directly
- Senior WAL shortens

**3. Both**
- First: fill reserve to cap
- Then: accelerate senior with the remainder

### Cure logic (closed-loop)

State variables maintained across periods:
- `trapActive` (boolean)
- `cureStreak` (integer)

```
Each period:
  if (ocRatio < ocTrigger):
      trapActive = true
      cureStreak = 0
  elif trapActive:
      if (ocRatio ≥ cureOcRatio): cureStreak += 1
      else: cureStreak = 0
      if (cureStreak ≥ curePeriods):
          trapActive = false
          cureStreak = 0

if trapActive: apply trap behaviour (above)
else: no diversion this period
```

The cure requires `OC ≥ cureOcRatio` for `curePeriods` consecutive periods.
Default `cureOcRatio = 1.20`, `curePeriods = 2`.

### Cumulative loss kill-switch

Separate from the cash trap. Once `cumLosses / poolInitial × 100 ≥
cashTrap.cumLossTriggerPct`:
- `cumLossKillSwitchHit = true`
- Engine forces `isRevolving = false` for the rest of the deal
- Replenishment stops
- Amortising priority list runs

One-way switch — does not reset.

---

## 6. Junior form mechanics (three distinct cashflow profiles)

The Junior tranche row has an inline 4-option selector on the **Retention**
column:
- Sold (Sub Note)
- Retained · Sub Note
- Retained · Cash FD
- Retained · First-Loss Guarantee

Cash FD and FLG are always-retained by definition (originator is the
funder/guarantor — no external party would post non-yielding cash or grant a
free guarantee).

### Subordinated Note

The junior tranche is a real note. Treated like any other tranche in the
waterfall:
- Counts toward `initialNotes` for `pct_notes_pa` expense base
- `jr_principal` step active in the priority list
- Junior coupon flows out via the waterfall each period
- Losses write down the junior note balance (first-loss absorption)

Originator economics:
- If junior **retained**: month-0 cash advance reduced by junior notional; periodic junior coupon + principal flow into originator IRR
- If junior **sold**: junior cashflows belong to the external investor; originator gets only residual

### Cash FD

Originator posts a fixed deposit at month 0 equal to junior tranche notional.

State variable: `juniorFD` (starts at `juniorTrancheNotional`).

```
Month 0:
  originator cash advance -= juniorTrancheNotional   // FD posted

Each period:
  fdAbsorbed = min(periodLosses, juniorFD)
  juniorFD -= fdAbsorbed
  losses passed through to senior/mezz OC erosion: periodLosses - fdAbsorbed

Deal end:
  if (juniorFD > 0): originator receives juniorFD  // residual FD released
```

No periodic coupon. No `jr_principal` payments.

### First-Loss Guarantee

No upfront cash from originator — contingent obligation only.

State variable: `flgBuffer` (starts at `juniorTrancheNotional`).

```
Month 0:
  no change to originator cash advance   // no FD posted

Each period:
  flgAbsorbed = min(periodLosses, flgBuffer)
  flgBuffer -= flgAbsorbed
  if (flgAbsorbed > 0):
      originatorCashflows.push({ month: m, amount: -flgAbsorbed })   // FLG call
  losses passed through: periodLosses - flgAbsorbed

Deal end:
  no release for unused capacity (it was contingent, never funded)
```

FLG gives the originator the best day-1 cash position but the worst contingent
profile — if losses exceed the buffer, multiple stress periods can drive
originator cashflow deeply negative.

---

## 7. Eligibility-driven replenishment quality

When `structureMode == revolving` and the `replenishment` step pays cash, those
proceeds buy "new" loans into the pool. The quality of those new loans is
controlled by `eligibilityRules`.

`computeEligibilityFactor(rules)`:
```
count active conditions across the rule tree
factor = 1.0 - min(0.30, count × 0.03)
       so:
         0 conditions → 1.00 (replenishment same quality as original pool)
         3 conditions → 0.91 (~9% lower ECL on replenishment)
         8+ conditions → 0.76 (~24% lower ECL; capped at 30%)
```

State variable: `effectiveEclRate` — drifts each period as replenishment blends
in lower-ECL loans.

```
remainingAfter = poolBalance - schedPr - prepay - losses
poolBalance    = remainingAfter + replenish

if (replenish > 0 && poolBalance > 0):
    newReplEcl = pool.eclRate × eligibilityFactor
    effectiveEclRate = (remainingAfter × effectiveEclRate + replenish × newReplEcl)
                       / poolBalance
```

Every subsequent period's loss calc uses `effectiveEclRate`, not the static
`pool.eclRate`. So tightening eligibility rules in the UI visibly reduces
losses during the revolving window — better senior coverage, higher
originator IRR.

---

## 8. EIS strip mechanics

EIS = Excess Interest Strip — a dedicated carve-out of pool yield, structured
as a waterfall step rather than implicit residual.

### Important conceptual note

The natural excess spread (Pool WAC − weighted investor coupon − expenses) is
already captured by the originator via the `residual` line at the bottom of
the waterfall. Enabling EIS does **not create new economics** — it changes the
**timing and mechanism**:

- EIS disabled: all excess flows out lumpy via residual at end of waterfall
- EIS enabled + Trap: defined-rate strip goes to reserve (builds protection)
- EIS enabled + Release: defined-rate strip flows to originator periodically

### Formula (per period)

```
gross = poolBalance × eisRate / 100 / 12
strip = max(0, gross - periodLosses)
```

The strip is netted against period losses — if losses exceed the gross strip,
EIS pays zero that period (it absorbs a thin first layer of losses before
flowing).

### Routing (per `eisTreatment`)

```
Trap:    paid_strip → reserve (up to cap, then to originator)
Release: paid_strip → originator (directly, every period)
```

The UI's "suggested" rate is `WAC - weighted investor coupon` — i.e. the
natural spread. Setting EIS rate higher doesn't yield more cash; setting it
lower means more natural excess flows through residual normally.

---

## 9. Waterfall priority order — structural constraints

The drag-drop priority list is constrained to real-world deal seniority.
Illegal moves are blocked with an inline error banner.

Rules enforced at the drop handler:

| Constraint |
|---|
| `expenses` before every payment step |
| `sr_interest` before `mz_interest` before `jr_principal` |
| `sr_principal` before `mz_principal` before `jr_principal` |
| Interest before principal within the same tranche |
| `cash_trap` before `eis_strip` before `residual` |
| `reserve_topup` before `residual` |
| `replenishment` before `residual` |
| `residual` is the very last line |

Toggle-off (disabling a step) is always allowed. Reorders that don't violate
any pair (e.g. reserve_topup ↔ replenishment) are accepted.

---

## 10. Term Loan engine (`runTermLoanEngine`)

The Term Loan flow runs a much simpler engine — no SPV, no tranches, no
waterfall — just one loan against the pool as collateral.

### Configs

| Field | Effect |
|---|---|
| `loanAmountM` | Principal advanced to borrower |
| `couponPa` | Interest rate on the loan |
| `tenorMonths` | Loan tenor |
| `repaymentType` | Equal P+I / Equal principal+interest / Bullet |
| `acrFloor` | Minimum Asset Cover Ratio = pool / loan outstanding |
| `acrBreachAction` | Cash sweep / Top-up / Default trigger |
| `curePeriodDays` | Consecutive breach periods before default trigger fires |
| `originationFee` | % of loan amount, deducted at disbursement |
| `prepaymentPenalty` | % of prepay amount, paid to lender |
| `dayCount` | Same as securitisation |
| `repaymentFrequency` | Monthly / Quarterly / Bullet |
| `chargeType` | Fixed (pool locked) / Floating (replenishes against rules) |
| `costOfFundsPa` | Used for NPV |
| `eligibilityRules` | When charge type = Floating, drives replenishment quality |

### Per-period algorithm

```
1. Compute loan obligation
   if Bullet:        interest = balance × rate; principal = (m == tenor) ? balance : 0
   if Equal P+I:     EMI = loanAmount × r × (1+r)^n / ((1+r)^n - 1)
                     interest = balance × r; principal = EMI - interest
   if Equal pr+int:  principal = loanAmount / tenor; interest = balance × rate

2. Pool evolves (Fixed): losses + prepay + scheduled amortisation reduce poolBalance
   Pool evolves (Floating): same + replenish against eligibility rules

3. Compute ACR at period end
   acr = poolBalance / loanBalance

4. Detect breach
   if acr < acrFloor:
       acrBreaches += 1
       consecutiveBreaches += 1
       apply breach action:
           Cash sweep: sweepExtraM = min(poolBalance - acrFloor×loan, poolBalance)
                       → diverted to loan paydown
           Top-up:     borrowerTopUpM = max(0, acrFloor×loan - poolBalance)
                       → pool restored
           Default:    if consecutiveBreaches ≥ curePeriodDays/30:
                           defaultTriggered = true; lender recovers pool collateral

5. Lender receives this period
   interest + (principal + sweepExtra) + prepayPenalty
   on default: + min(loanOutstanding, poolBalance) as recovery
```

### Outputs

- `lenderIRR` = computeIRR(lender cashflows)
- `lenderNPV` = computeNPV(lender cashflows, costOfFundsPa)
- `acrBreaches` count
- `worstACR` minimum across all periods
- `defaultTriggered` + `defaultMonth`
- `cumPrepayPenaltyM`
- `eligibilityFactor` + `finalPoolEclRate` (floating only)

---

## 11. Break-even analysis

`runBreakeven(baseCfg, trancheType, baseEngine)` — binary search on `lossMult`.

```
lo = 1.0, hi = 10.0
for i in 0..19:
    mid = (lo + hi) / 2
    result = runWaterfallEngine({ ...baseCfg, lossMult: mid })
    tr = result.tranches.find(t => t.type == trancheType)
    if tr.irr <= 0: hi = mid   // broke; search lower
    else:           lo = mid   // still positive; search higher
    if hi - lo < 0.05: break

return (lo + hi) / 2
```

Output is the loss-multiplier at which the tranche IRR hits zero. Reads as
"Senior breaks at 3.2× base ECL".

Uses the **full** engine config (expenses, priority order, cash trap,
revolving, eligibility), not simplified defaults — so the break-even reflects
the analyst's actual structure.

---

## 12. Originator NPV

```
computeNPV(cashflows, annualRate):
    monthlyRate = annualRate / 100 / 12
    return Σ ( cf.amount / (1 + monthlyRate)^cf.month )
```

The cashflow stream starts with month-0 entry = `externalNotes - pool - fdPosted`
(net of pool transferred, note proceeds, and any Cash FD posted). No upfront
add-back — the stream already nets everything.

Positive NPV at the originator's cost of funds = deal creates value above
their funding hurdle. Negative = deal destroys value vs alternative use of
capital.

---

## 13. Scenario overlays

Applied as modifiers to the base engine config:

| Overlay | Effect |
|---|---|
| `lossMult` | Multiplies monthly ECL rate. 1.5× = 50% more losses |
| `cprPct` | Annual CPR → monthly = `1 - (1 - cpr/100)^(1/12)` → applied to pool each period |
| `haircutBps` | Reduces pool WAC by this many bps. Positive = stress (yield cut) |
| `timing` (Uniform/Front/Back) | Multiplies monthly losses by 1.6 before pivot vs 0.4 after (Front), inverse (Back), or 1.0 (Uniform) |
| `timingPivotMonth` | Month where Front/Back profile flips. Default 12 |
| `shockMonth` + `shockPct` | One-off injection of `poolBalance × shockPct/100` losses at the specified month |

Pre-built scenarios: Base / Mild / Severe with conventional preset values.
Custom scenarios are deal-scoped, unlimited, named.

---

## 14. Viability verdict

Six binary tests run per scenario:

| Test | Pass criterion |
|---|---|
| Senior interest never short | `cumIntShortM < 0.01` |
| Senior principal repaid by maturity | `finalM < 0.5` |
| Senior break-even ≥ 2× base ECL | `breakEven.Senior.mult ≥ 2.0` |
| Senior realised yield ≥ target | `senior.irr ≥ senior.couponPa - 0.001` |
| Originator residual positive | `cumOriginatorM > 0` |
| Cash trap events ≤ 6 | `trapEvents ≤ 6` |

Verdict:
- All 6 pass → **✅ Viable**
- Any non-senior test fails (5, 6) → **⚠ Marginal**
- Any senior test fails (1–4) → **❌ Not viable**

"Lock structure for Deal Note" button is enabled only when Base scenario =
Viable.

---

## 15. Originator economics summary

```
Total originator cashflow stream =
  - month 0: externalNotesM - poolOutstandingM - fdPostedM     (initial)
  + each period: residual_paid                                  (from waterfall residual)
  + each period: eis_strip in Release mode                      (EIS direct)
  + each period: retained tranches' coupon + principal          (per tranche.retained)
  + each period: -flgAbsorbed (when FLG drained)               (negative — FLG calls)
  + deal end:    juniorFD remaining (Cash FD residual release)
  + each period: servicer fees                                  (cumServicerM / monthsCount uniformly distributed)
```

Originator IRR = `computeIRR(originatorCashflows)`.
Originator NPV = `computeNPV(originatorCashflows, costOfFundsPa)`.

---

## 16. Implementation references

| Concept | Code location |
|---|---|
| Per-period loop | `src/structuring.jsx → runWaterfallEngine` |
| Step formulas | inside the `due(id)` switch in the engine |
| Junior form state | `juniorFD`, `flgBuffer`, `flgCalledM`, `cumLossKillSwitchHit` |
| Cure logic | `trapActive`, `cureStreak`, `cureOcRatio`, `curePeriods` |
| Eligibility | `computeEligibilityFactor()`, `effectiveEclRate` |
| Term Loan engine | `src/structuring.jsx → runTermLoanEngine` |
| Break-even | `src/structuring.jsx → runBreakeven` |
| NPV / IRR | `computeNPV`, `computeIRR` helpers |
| Flowchart visualisation | `src/structuring.jsx → WaterfallFlowchart` component |

---

## 17. Open dependencies / known simplifications

These are areas where the prototype runs but the engine takes shortcuts.
Production should address them:

- **Pool collections are pool-level**, not loan-level. Engine uses
  `poolBalance / monthsLeft` for amortising and `poolBalance × 0.04` for
  revolving. Real implementation should consume `loan_master` /
  `loan_performance` for true loan-level schedules.
- **ECL is uniform across periods** (with overlay-able Front/Back timing).
  Loan-level vintage-driven loss curves not yet plumbed in — Vintage Curves
  output (M2-A5) should feed this.
- **Servicer cashflows uniformly distributed** to originator across deal
  life, not period-accurate. Acceptable for IRR; not for true cashflow
  schedule.
- **Day count uses 365/360 factor** in a monthly model. Real Act/360 vs 30/360
  distinctions matter only sub-monthly.
- **Replenished loans inherit pool's WA characteristics**, adjusted by
  eligibility factor. Real model should generate replenished loans from
  filter results in a population sense.
