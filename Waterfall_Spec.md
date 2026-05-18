# Waterfall Spec

Engine: `src/structuring.jsx → runWaterfallEngine(cfg)`.
Per-period simulation. One month per iteration. Source-authoritative.

---

## 1. Inputs

### Pool
| Field | Type | Effect |
|---|---|---|
| `pool.outstandingM` | M (KES) | Starting `poolBalance` |
| `pool.eclRate` | % p.a. | Starting `effectiveEclRate` |
| `pool.wacAnnual` | % p.a. | Drives `schedInt` |
| `pool.tenorMonthsAvg` | months | Drives amortising `schedPr` |

### Tranches (`tranches[]`)
| Field | Type | Effect |
|---|---|---|
| `sizePct` | % | `initialM = pool × sizePct/100` |
| `couponPa` | % p.a. | Drives `sr/mz/jr_interest` |
| `tenorMonths` | months | Drives amortising `sr/mz/jr_principal` |
| `repayment` | `Bullet` / `Amortising` | Bullet pays full at `tenor`; otherwise linear |
| `retained` | bool | If true: month-0 cash advance drops by `initialM`; tranche cashflows fold into originator stream |

### Junior form
Set on the junior tranche row. Four states: `Sold (Sub Note)`, `Retained · Sub Note`, `Retained · Cash FD`, `Retained · FLG`. Effect: see §6.

### OC, EIS, Reserve
| Field | Effect |
|---|---|
| `ocPct` | OC cushion as % of pool. Not issued as a note. |
| `ocTrigger` | OC ratio threshold to activate cash trap |
| `eisEnabled` | If false: `reserve_topup` and `eis_strip` steps return 0 |
| `eisRate` | % p.a. — drives `eis_strip` amount |
| `eisTreatment` | `Trap into reserve account` / `Release to originator periodically` |
| `initialReservePct` | % of pool funded into reserve at deal close. Reduces originator month-0 cashflow. Defaults to `reserveFloor`. |
| `reserveFloor` | % of pool. Floor defended by `reserve_topup` step |
| `cashTrap.reserveCapPct` | % of pool. Cap for `cash_trap` and `eis_strip` fills |

### Cash trap
| Field | Effect |
|---|---|
| `cashTrap.behaviour` | `Trap to reserve until cured` / `Accelerate senior amortisation` / `Both` |
| `cashTrap.cureOcRatio` | OC ratio that, sustained for `curePeriods`, releases the trap |
| `cashTrap.curePeriods` | Consecutive periods required for cure |
| `cashTrap.cumLossTriggerPct` | Once `cumLosses / poolInitial × 100 ≥ this`, force amortising for the rest of the deal |

### Structure mode
| Field | Effect |
|---|---|
| `structureMode` | `static` / `revolving` |
| `revolvingStart`, `revolvingEnd` | Months bracketing the revolving window |
| `replenishMode` | `pct_principal` / `fixed` |
| `replenishPct` | Cap as % of `schedPr` (when `pct_principal`) |
| `replenishFixed` | Flat M / period (when `fixed`) |
| `eligibilityRules` | Filter rule tree. Counts active conditions → `eligibilityFactor` ∈ [0.70, 1.00] |

### Conventions
| Field | Effect |
|---|---|
| `paymentFrequency` | `Monthly` / `Quarterly` / `Annual`. Engine accrues monthly, pays only on cycle months. |
| `dayCount` | `Act/365` (factor 1.0) / `Act/360` (factor 365/360) / `30/360` (factor 1.0) — multiplies monthly rate |
| `collectionLagDays` | `lagMonths = ceil(lagDays/30)`. Collections from period t arrive in period t+lagMonths. |

### Expenses (`expenses[]`)
Each line has `basis` and `rate`. Summed in the `expenses` step.

| Basis | Per-period amount |
|---|---|
| `fixed_per_period` | `rate` |
| `pct_pool_pa` | `poolBalance × rate/100 / 12` |
| `pct_collections` | `netColl × rate/100` |
| `pct_notes_pa` | `initialNotes × rate/100 / 12` |
| `per_loan` | `pool.loans × rate / 1_000_000` |

`initialNotes` excludes junior unless `juniorForm == 'Subordinated Note'`.

### Priority lists (`priorityRev[]`, `priorityAmort[]`)
Ordered array of `{ id, enabled }`. Step IDs: `expenses`, `sr_interest`, `mz_interest`, `sr_principal`, `mz_principal`, `jr_principal`, `reserve_topup`, `replenishment`, `cash_trap`, `eis_strip`, `residual`.

Constraints enforced at the drop handler (§9). Toggle-off allowed.

### Scenario overlays
| Field | Effect |
|---|---|
| `lossMult` | Multiplies `effectiveEclRate` |
| `cprPct` | `monthlyCPR = 1 − (1 − cprPct/100)^(1/12)`; applied to `poolBalance` as prepay |
| `haircutBps` | `wacFactor = 1 − bps/10000`; multiplies pool WAC |
| `timing` | `Uniform` / `Front` / `Back`. See §11. |
| `timingPivotMonth` | Pivot month for Front/Back |
| `shockMonth`, `shockPct` | One-off: adds `poolBalance × shockPct/100` to losses at `shockMonth` |

---

## 2. Per-period algorithm

For each month `m` in `1 … tenor + 6`:

```
1. Kill-switch check
   if cumLosses / poolInitial × 100 ≥ cumLossTriggerPct:
       cumLossKillSwitchHit = true

2. Mode resolution
   isRevolving = !cumLossKillSwitchHit
              and structureMode == 'revolving'
              and revolvingStart ≤ m ≤ revolvingEnd
   order = isRevolving ? priorityRev : priorityAmort

3. Collections (gross)
   timingFactor = 
       Uniform → 1.0
       Front and m ≤ timingPivotMonth → 1.6
       Front and m  > timingPivotMonth → 0.4
       Back  and m ≤ timingPivotMonth → 0.4
       Back  and m  > timingPivotMonth → 1.6
   periodEclRate = effectiveEclRate / 12 × lossMult
   losses        = poolBalance × periodEclRate × timingFactor
                 + (m == shockMonth ? poolBalance × shockPct/100 : 0)
   schedInt      = poolBalance × wacAnnual × wacFactor × dayCountFactor / 12
   schedPr       = isRevolving ? poolBalance × 0.04 : poolBalance / monthsLeft
   prepay        = poolBalance × monthlyCPR

4. Junior first-loss absorption (§6)
   - Sub Note: junior.notionalM -= min(losses, junior.notionalM)
   - Cash FD : juniorFD          -= min(losses, juniorFD)
   - FLG     : flgBuffer         -= min(losses, flgBuffer)
               originatorCashflows.push({ month: m, amount: -drawn })

5. Net collections (after lag)
   grossColl = max(0, schedInt + schedPr + prepay - losses)
   netColl   = lagMonths > 0 ? grossColl from period (m - lagMonths) : grossColl

6. Walk priority list top-down
   runningCash = netColl
   for step in order where step.enabled:
       due       = formula for step.id (§3)
       paid      = min(due, runningCash)
       shortfall = due - paid
       runningCash -= paid
       route paid (§3)

7. Update balances
   poolBalance -= (schedPr + prepay + losses)
   poolBalance += replenish (if isRevolving and replenishment step ran)
   if replenish > 0:
       effectiveEclRate = blend(
           remaining × effectiveEclRate,
           replenish × pool.eclRate × eligibilityFactor
       )
   trancheNotional -= principal paid per tranche
   reserveM        += reserve_topup paid
                   + cash_trap paid (Trap or Both mode)
                   + eis_strip paid (Trap treatment)

8. OC ratio for next period
   ocRatio = poolBalance / (srNotional + mzNotional)

9. Append to periods[] for output
```

---

## 3. Waterfall step formulas

### `expenses`
```
due = sum over expenses[] using basis (see Inputs §1)
route: cumServicerM += paid (distributed to originator at end)
```

### `sr_interest`, `mz_interest`
```
due = trancheNotional × couponPa / 12 × dayCountFactor
gate: paid only when m % paymentCycleMonths == 0
route: tranche.cumIntPaidM += paid
       tranche.cashflowsM.push({ month: m, amount: paid })
       if shortfall > 0: tranche.cumIntShortM += shortfall
```

### `sr_principal`, `mz_principal`
```
if repayment == 'Bullet':
    due = (m == tenor) ? notionalM : 0
else:
    due = notionalM / max(1, tenorMonths - (m - 1))
gate: paid only when m % paymentCycleMonths == 0
route: tranche.notionalM -= paid
       tranche.cumPrPaidM += paid
       tranche.cashflowsM.push({ month: m, amount: paid })
       if shortfall > 0: tranche.cumPrShortM += shortfall
```

### `jr_principal`
```
if juniorForm != 'Subordinated Note': due = 0
else: same formula as sr/mz_principal
route: same as sr/mz_principal
```

### `reserve_topup`
```
if !eisEnabled: due = 0
target = poolInitial × reserveFloor / 100
due = max(0, target - reserveM)
route: reserveM += paid
```

### `replenishment`
```
if !isRevolving: due = 0
if replenishMode == 'fixed': due = replenishFixed
else: due = schedPr × replenishPct / 100
route: replenish = paid (added to poolBalance in step 7)
```

### `cash_trap`
Activation:
```
if ocRatio < ocTrigger:
    trapActive = true
    cureStreak = 0
elif trapActive:
    if ocRatio ≥ cureOcRatio: cureStreak += 1 else cureStreak = 0
    if cureStreak ≥ curePeriods:
        trapActive = false
        cureStreak = 0
```

Due / route (only when `trapActive`):
```
cap = poolInitial × reserveCapPct / 100

behaviour = 'Trap to reserve until cured':
    due = min(runningCash, max(0, cap - reserveM))
    route: reserveM += paid

behaviour = 'Accelerate senior amortisation':
    due = runningCash
    route: senior.notionalM -= min(paid, senior.notionalM)
           senior.cumPrPaidM += paid
           senior.cashflowsM.push({ month: m, amount: paid })

behaviour = 'Both':
    due = runningCash
    routeFirst:  reserveM += min(paid, max(0, cap - reserveM))
    routeRest:   senior.notionalM -= remainder

When trap fires: trapEvents += 1
```

### `eis_strip`
```
if !eisEnabled: due = 0
gross = poolBalance × eisRate / 100 / 12
due   = max(0, gross - losses)

route depending on eisTreatment:
  'Trap into reserve account':
       reserveM += paid (up to cap, excess to originator)
  'Release to originator periodically':
       originatorCashflows.push({ month: m, amount: paid })
       cumOriginatorM += paid
```

### `residual`
```
due = runningCash
route: originatorCashflows.push({ month: m, amount: paid })
       cumOriginatorM += paid
```

---

## 4. Reserve account

One physical account `reserveM`.

Initialisation (Option A):
```
initialFundingPct = initialReservePct ?? reserveFloor
reserveM = poolInitial × initialFundingPct / 100
originatorCashflows[0].amount -= reserveM   // real outflow at close
```

Bounds:
- `reserveFloor × poolInitial` — defended by `reserve_topup`
- `cashTrap.reserveCapPct × poolInitial` — cap for `cash_trap` and `eis_strip` fills

Filling steps: `reserve_topup`, `cash_trap` (Trap mode), `eis_strip` (Trap treatment).

Releases (implicit):
- `cash_trap` and `eis_strip` paid amounts above cap → originator
- Deal end: residual `reserveM` included in originator final cashflow

---

## 5. Cash trap mechanic

Activates: `ocRatio < ocTrigger`.
Cures: `ocRatio ≥ cureOcRatio` for `curePeriods` consecutive periods.

Behaviour modes — see `cash_trap` step formula in §3.

Cumulative loss kill-switch:
```
if cumLosses / poolInitial × 100 ≥ cumLossTriggerPct:
    cumLossKillSwitchHit = true   // one-way
    isRevolving = false from this period onwards
```

---

## 6. Junior form

`juniorTrNotional = juniorTr.initialM`

### `Subordinated Note`
- Included in `initialNotes` (expense base when basis = `pct_notes_pa`)
- `jr_principal` waterfall step active
- Losses absorbed: `juniorTr.notionalM -= min(losses, juniorTr.notionalM)`
- Originator month-0 cashflow: `externalNotesM - poolInitial - 0`
- If `retained = true`: month-0 cashflow further reduces by `juniorTrNotional`; tranche cashflows fold into originator stream

### `Cash FD` (always retained)
- Excluded from `initialNotes`
- `jr_principal` returns 0
- Originator month-0 cashflow: `externalNotesM - poolInitial - juniorTrNotional`
- Losses absorbed: `juniorFD -= min(losses, juniorFD)`
- Deal end: `originatorCashflows.push({ month: last, amount: juniorFD })`

### `First-Loss Guarantee` (always retained)
- Excluded from `initialNotes`
- `jr_principal` returns 0
- Originator month-0 cashflow: `externalNotesM - poolInitial - 0` (no upfront)
- Losses absorbed: `flgBuffer -= min(losses, flgBuffer)`; each absorption pushes `{ month: m, amount: -drawn }` to originator stream
- Deal end: no release

`externalNotesM = sum of trancheState[i].initialM where !retained AND (type != Junior OR juniorForm == Sub Note)`

---

## 7. Eligibility factor

```
count  = active conditions in eligibilityRules (rule-tree)
factor = 1.0 - min(0.30, count × 0.03)
```

| Count | Factor |
|---|---|
| 0 | 1.00 |
| 3 | 0.91 |
| 5 | 0.85 |
| 8+ | 0.76 (cap) |

Applied to replenishment ECL:
```
when replenish > 0 and poolBalance > 0:
    newReplEcl       = pool.eclRate × eligibilityFactor
    remainingAfter   = poolBalance - replenish
    effectiveEclRate = (remainingAfter × effectiveEclRate + replenish × newReplEcl) / poolBalance
```

`effectiveEclRate` drifts downward over the revolving period as tighter rules → lower replenishment ECL. Subsequent periods compute losses from `effectiveEclRate`.

---

## 8. EIS strip

Formula in `eis_strip` step (§3). Routing depends on `eisTreatment`.

Conceptual note: EIS does not change total originator economics — the natural excess spread (WAC − weighted investor coupon − expenses) is captured either via residual (EIS disabled) or via the strip (EIS enabled). Setting EIS rate above natural spread does not yield more cash; the strip is capped by available cash and net of period losses.

---

## 9. Priority constraints

Drag-drop reorders blocked at the drop handler if any of these pairs is violated. `A → B` means A must come before B.

| Pair |
|---|
| `expenses → sr_interest, mz_interest, sr_principal, mz_principal, jr_principal, residual` |
| `sr_interest → mz_interest, sr_principal, jr_principal, residual` |
| `mz_interest → mz_principal, jr_principal, residual` |
| `sr_principal → mz_principal, jr_principal, residual` |
| `mz_principal → jr_principal, residual` |
| `jr_principal → residual` |
| `cash_trap → eis_strip, residual` |
| `eis_strip → residual` |
| `reserve_topup → residual` |
| `replenishment → residual` |

Toggle-off always allowed.

---

## 10. Outputs

`runWaterfallEngine` returns:

| Field | Meaning |
|---|---|
| `periods[]` | Per-period state: `poolBalanceM`, `collectionsM`, `lossesM`, `ocRatio`, `reserveM`, `srNotionalM`, `mzNotionalM`, `jrNotionalM`, `steps{}`, `residualM`, `trapped`, `hasShortfall`, `srShortfall`, `mzShortfall`, `poolEclRate` |
| `tranches[]` | `name`, `type`, `initialM`, `finalM`, `cumIntPaidM`, `cumPrPaidM`, `cumIntShortM`, `cumPrShortM`, `cashflowsM[]`, `retained`, `irr`, `worstShortMonth` |
| `originatorCashflows[]` | `{ month, amount }` stream including month-0 net, residual, EIS-Release, retained tranche cashflows, FLG calls, Cash FD release |
| `originatorIRR` | `computeIRR(originatorCashflows)` |
| `cumLossesM` | Total losses across deal |
| `cumOriginatorM` | Total originator cash |
| `cumServicerM` | Total servicer fees |
| `trapEvents` | Periods where `cash_trap` activated |
| `juniorFDRemainingM` | Cash FD residual at end (Cash FD only) |
| `flgBufferRemainingM`, `flgCalledM` | FLG state (FLG only) |
| `cumEisM` | Total EIS strip paid |
| `srAccelM` | Senior principal accelerated via cash trap |
| `cumLossKillSwitchHit` | Whether kill-switch fired |
| `eligibilityFactor` | Computed factor |
| `finalPoolEclRate` | Final `effectiveEclRate` |

---

## 11. Scenario overlay specifics

### Loss timing curves

```
Uniform: timingFactor = 1.0
Front:   m ≤ pivot → 1.6, m > pivot → 0.4
Back:    m ≤ pivot → 0.4, m > pivot → 1.6
```

Multiplies monthly loss amount.

### CPR

```
monthlyCPR = 1 - (1 - cprPct/100)^(1/12)
prepay = poolBalance × monthlyCPR
```

Applied each period before waterfall.

### Yield haircut

```
wacFactor = 1 - haircutBps/10000
```

Multiplied into `schedInt` formula. Positive bps = stress (yield cut).

### Shock

Single-period injection. `m == shockMonth → losses += poolBalance × shockPct/100`.

---

## 12. Break-even

`runBreakeven(baseCfg, trancheType, baseEngine)`:

```
if baseEngine.tranche.irr is null: return null
if baseEngine.tranche.irr ≤ 0: return 1.0

lo = 1.0, hi = 10.0
for i in 0 … 19:
    mid    = (lo + hi) / 2
    result = runWaterfallEngine({ ...baseCfg, lossMult: mid })
    irr    = result.tranches[trancheType].irr
    if irr is null or irr ≤ 0: hi = mid
    else: lo = mid
    if hi - lo < 0.05: break

return (lo + hi) / 2
```

Uses the full base config — expenses, priority, cash trap, eligibility — not simplified defaults.

---

## 13. NPV

```
computeNPV(cashflows, annualRate):
    monthlyRate = annualRate / 100 / 12
    return sum over cashflows: cf.amount / (1 + monthlyRate)^cf.month
```

`originatorNPV = computeNPV(originatorCashflows, costOfFundsPa)`.
No upfront add-back; month-0 entry already nets pool transfer, note proceeds, FD posted, and reserve funded.

---

## 14. Viability tests (per scenario)

| Test | Pass criterion |
|---|---|
| Senior interest never short | `tranche.cumIntShortM < 0.01` |
| Senior principal repaid by maturity | `tranche.finalM < 0.5` |
| Senior break-even ≥ 2× | `breakeven(Senior).mult ≥ 2.0` |
| Senior realised yield ≥ target | `senior.irr ≥ senior.couponPa/100 - 0.001` |
| Originator residual positive | `cumOriginatorM > 0` |
| Cash trap events ≤ 6 | `trapEvents ≤ 6` |

Verdict:
- All 6 pass → `Viable`
- Senior tests (1–4) all pass, others fail → `Marginal`
- Any senior test fails → `Not viable`

Lock button enabled only when Base scenario = `Viable`.
