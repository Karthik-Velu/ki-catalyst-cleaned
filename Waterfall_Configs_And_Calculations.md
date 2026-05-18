# Waterfall Configs & Calculations

Engine: `src/structuring.jsx → runWaterfallEngine(cfg)`.
Per-period simulation, one month per iteration. Source-authoritative.

---

## 1. Configs — what each field sets

### 1.1 Pool
| Field | Type | Sets |
|---|---|---|
| `pool.outstandingM` | M (KES) | Starting `poolBalanceM` and `poolInitial` |
| `pool.eclRate` | % p.a. | Starting `effectiveEclRate`; reused for replenishment ECL |
| `pool.wacAnnual` | % p.a. | Pool yield → `schedInt` |
| `pool.tenorMonthsAvg` | months | Amortising `schedPr` divisor |
| `pool.loans` | count | Base for `per_loan` expenses |

### 1.2 Tranches (`tranches[]`)
| Field | Type | Sets |
|---|---|---|
| `sizePct` | % | `initialM = pool.outstandingM × sizePct / 100` |
| `couponPa` | % p.a. | `sr/mz/jr_interest` formula |
| `tenorMonths` | months | Amortising `sr/mz/jr_principal` divisor; Bullet maturity month |
| `repayment` | `Bullet` / `Amortising` | Bullet pays full notional at `tenorMonths`; Amortising pays linearly across remaining periods |
| `retained` | bool | If true: tranche excluded from `externalNotesM` (month-0 cash advance drops by `initialM`); tranche cashflows fold into originator stream |

### 1.3 Junior form (`juniorForm`)
Single 4-state selector on the junior tranche row. Effects: §5.
- `Subordinated Note` — junior is a real note (sold or retained per `tranche.retained`)
- `Cash FD` — always retained; originator posts FD cash at month 0
- `First-Loss Guarantee` — always retained; no upfront cash, contingent only

### 1.4 OC, EIS, Reserve
| Field | Sets |
|---|---|
| `ocPct` | OC cushion as % of pool. Not issued as a note. Sizing-only input. |
| `ocTrigger` | OC ratio threshold to activate cash trap |
| `eisEnabled` | If false: `reserve_topup` and `eis_strip` steps return 0 |
| `eisRate` | % p.a. — drives `eis_strip` gross |
| `eisTreatment` | `Trap into reserve account` / `Release to originator periodically` |
| `initialReservePct` | % of pool funded into reserve at deal close. Defaults to `reserveFloor`. Real cash outflow at month 0. |
| `reserveFloor` | % of pool. Floor defended by `reserve_topup` |
| `cashTrap.reserveCapPct` | % of pool. Cap for `cash_trap` fills (Trap / Both). Not enforced by `eis_strip`. |

### 1.5 Cash trap (`cashTrap`)
| Field | Sets |
|---|---|
| `behaviour` | `Trap to reserve until cured` / `Accelerate senior amortisation` / `Both` |
| `cureOcRatio` | OC ratio that, sustained for `curePeriods`, releases the trap. Default 1.20 |
| `curePeriods` | Consecutive periods required for cure. Default 2 |
| `cumLossTriggerPct` | Kill-switch: when `cumLossesM / poolInitial × 100 ≥` this, force amortising mode for the rest of the deal (one-way) |

### 1.6 Structure mode
| Field | Sets |
|---|---|
| `structureMode` | `static` / `revolving` |
| `revolvingStart`, `revolvingEnd` | Months bracketing the revolving window |
| `replenishmentMode` | `pct_principal` / `fixed` |
| `replenishmentPct` | Cap as % of `schedPr` (when `pct_principal`) |
| `replenishmentFixed` | Flat M / period (when `fixed`) |
| `eligibilityRules` | Filter rule tree. Drives `eligibilityFactor` ∈ [0.70, 1.00] — see §6 |

### 1.7 Conventions (`conventions`)
| Field | Sets |
|---|---|
| `paymentFrequency` | `Monthly` / `Quarterly` / `Annual`. Engine accrues monthly; tranches pay only when `m % payEveryNMonths == 0`. `payEveryNMonths = 12 / paymentsPerYear` |
| `dayCount` | `Act/365` → factor 1.0; `Act/360` and `30/360` → factor 365/360 ≈ 1.0139. Multiplied into the monthly yield. |
| `collectionLagDays` | `lagMonths = ceil(lagDays / 30)`. Collections from period `t` arrive in period `t + lagMonths`. |
| `firstPaymentDate` | Informational only — not consumed by the engine. |

### 1.8 Expenses (`expenses[]`)
Each line `{ basis, rate }`. Summed in the `expenses` step.

| Basis | Per-period amount |
|---|---|
| `fixed_per_period` | `rate` |
| `pct_pool_pa` | `poolBalanceM × rate / 100 / 12` |
| `pct_collections` | `netColl × rate / 100` |
| `pct_notes_pa` | `currentNotes × rate / 100 / 12` where `currentNotes = Σ trancheState[i].notionalM` for `type != Junior` OR `juniorForm == Subordinated Note` |
| `per_loan` | `pool.loans × rate / 1_000_000` |

### 1.9 Priority lists (`priorityRevolving`, `priorityAmortising`)
Ordered array of `{ id, enabled }`. Step IDs:
`expenses`, `sr_interest`, `mz_interest`, `sr_principal`, `mz_principal`, `jr_principal`, `reserve_topup`, `replenishment`, `cash_trap`, `eis_strip`, `residual`.

Order constraints enforced at the drop handler — see §7.

### 1.10 Scenario overlays
| Field | Sets |
|---|---|
| `lossMult` | Multiplies `periodEclRate`. 1.5× = 50% more losses |
| `cprPct` | `monthlyCPR = 1 − (1 − cprPct/100)^(1/12)`. Applied to `poolBalanceM` each period as prepay |
| `haircutBps` | `wacFactor = 1 − bps/10000`; multiplied into pool monthly yield. Positive = stress (yield cut) |
| `timing` | `Uniform` / `Front` / `Back`. See §8 |
| `timingPivotMonth` | Pivot month for Front/Back. Default 12 |
| `shockMonth`, `shockPct` | One-off: at `m == shockMonth`, add `poolBalanceM × shockPct / 100` to that period's losses |

---

## 2. Per-period algorithm

For each month `m` from 1 to `min(600, max(tranches.tenorMonths) + 6)`:

```
1. Kill-switch
   if !cumLossKillSwitchHit and (cumLossesM / poolInitial × 100) ≥ cumLossTriggerPct:
       cumLossKillSwitchHit = true   // one-way; no reset

2. Mode resolution
   isRevolving = !cumLossKillSwitchHit
              and structureMode == 'revolving'
              and revolvingStart ≤ m ≤ revolvingEnd
   order = isRevolving ? priorityRevolving : priorityAmortising

3. Gross collections (before loss absorption)
   monthsLeft    = max(1, pool.tenorMonthsAvg − m + 1)
   monthlyYield  = (pool.wacAnnual / 100 / 12) × wacFactor × dayCountFactor
   schedInt      = poolBalanceM × monthlyYield
   schedPr       = isRevolving ? poolBalanceM × 0.04 : poolBalanceM / monthsLeft
   timingF       = 1.0 (Uniform)
                 | Front: m ≤ pivot → 1.6, m > pivot → 0.4
                 | Back:  m ≤ pivot → 0.4, m > pivot → 1.6
   periodEclRate = (effectiveEclRate / 100) / 12 × lossMult
   lossesM       = poolBalanceM × periodEclRate × timingF
                 + (m == shockMonth ? poolBalanceM × shockPct / 100 : 0)
   prepayM       = poolBalanceM × monthlyCPR

4. Junior first-loss absorption (§5)
   Cash FD : juniorFD   −= min(lossesM, juniorFD)
   FLG     : flgBuffer  −= min(lossesM, flgBuffer)
             flgCalledM += absorbed
             originatorCashflows.push({ month: m, amount: −absorbed })
   Sub Note: juniorTr.notionalM −= min(lossesM, juniorTr.notionalM)

5. Net collections (after lag)
   grossThisM = max(0, schedInt + schedPr + prepayM − lossesM)
   collQueue.push(grossThisM)
   netColl    = lagMonths == 0 ? grossThisM
                                : (m > lagMonths ? collQueue[m − 1 − lagMonths] : 0)
   cumLossesM += lossesM

6. Walk priority list top-down
   cash = netColl
   for step in order where step.enabled:
       due       = formula for step.id (§3)
       paid      = min(due, cash)
       shortfall = max(0, due − paid)
       cash     -= paid
       route paid (§3)

7. Update balances
   remainingAfter = max(0, poolBalanceM − schedPr − prepayM − lossesM)
   poolBalanceM   = remainingAfter + replenish   // replenish set by step 6
   if replenish > 0 and poolBalanceM > 0:
       newReplEcl       = pool.eclRate × eligibilityFactor
       effectiveEclRate = (remainingAfter × effectiveEclRate
                          + replenish × newReplEcl) / poolBalanceM

8. OC ratio (used by cash trap next period)
   ocRatio = (sr + mz) > 0 ? poolBalanceM / (sr + mz) : null

9. periods.push({ ... })
   Break early if every trancheState[i].notionalM < 0.01 and m > 12.
```

After the loop: Cash FD release, retained-tranche fold-in, servicer distribution — see §9.

---

## 3. Waterfall step formulas

For each enabled step, the engine computes `due`, sets `paid = min(due, cash)`, decrements `cash`, then routes `paid`.

### `expenses`
```
due = sum over expenses[] using basis (§1.8)
route: cumServicerM += paid
```

### `sr_interest`, `mz_interest`
```
if m % payEveryNMonths != 0: due = 0
else: due = trancheNotional × (couponPa / 100) × dayCountFactor × (payEveryNMonths / 12)
route: tranche.cumIntPaidM += paid
       tranche.cumIntShortM += shortfall
       if paid > 0: tranche.cashflowsM.push({ month: m, amount: paid })
```

### `sr_principal`, `mz_principal`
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
       if paid > 0: tranche.cashflowsM.push({ month: m, amount: paid })
```

### `jr_principal`
```
if juniorForm != 'Subordinated Note': due = 0
else: same formula as sr/mz_principal
route: same as sr/mz_principal
```
Cash FD and FLG juniors pay no junior coupon or principal.

### `reserve_topup`
```
if !eisEnabled: due = 0
target = poolInitial × reserveFloor / 100
due    = max(0, target − reserveM)
route: reserveM += paid
```

### `replenishment`
```
if !isRevolving: due = 0
if replenishmentMode == 'fixed': due = replenishmentFixed
else: due = schedPr × replenishmentPct / 100
route: replenish = paid   // added to poolBalanceM in algorithm step 7
```

### `cash_trap`
Activation/cure state, updated when this step runs:
```
sr = Σ senior notional, mz = Σ mezz notional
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

Due / route (only when `trapActive`):
```
cap = poolInitial × cashTrap.reserveCapPct / 100

behaviour == 'Trap to reserve until cured':
    due  = min(cash, max(0, cap − reserveM))
    route: reserveM += paid

behaviour == 'Accelerate senior amortisation':
    due  = cash
    route: reduce = min(paid, senior.notionalM)
           senior.notionalM   -= reduce
           senior.cumPrPaidM  += reduce
           srAccelM           += reduce
           if reduce > 0: senior.cashflowsM.push({ month: m, amount: reduce })

behaviour == 'Both':
    due  = cash
    route: toReserve = min(paid, max(0, cap − reserveM))
           reserveM += toReserve
           toSenior = paid − toReserve
           apply toSenior to senior.notionalM via 'Accelerate' routing

if paid > 0: trapEvents += 1
```

### `eis_strip`
```
if !eisEnabled: due = 0
stripGross = poolBalanceM × eisRate / 100 / 12
due        = max(0, stripGross − lossesM)

route by eisTreatment:
  'Release to originator periodically':
      cumOriginatorM += paid
      originatorCashflows.push({ month: m, amount: paid })
  'Trap into reserve account':
      reserveM += paid     // no cap enforcement here — reserve can exceed cap

cumEisM += paid
```

### `residual`
```
due  = cash
route: cumOriginatorM += paid
       if paid > 0: originatorCashflows.push({ month: m, amount: paid })
```

---

## 4. Reserve account

One physical balance `reserveM`. Funded at deal close; filled by three steps; floor and cap configured.

### Initialisation (month 0)
```
initialFundingPct = (initialReservePct != null) ? initialReservePct : (reserveFloor || 0)
reserveM          = poolInitial × initialFundingPct / 100
originatorCashflows[0].amount −= reserveM   // real cash outflow
```

### Bounds
- **Floor** = `reserveFloor × poolInitial / 100` — defended by `reserve_topup`
- **Cap** = `cashTrap.reserveCapPct × poolInitial / 100` — enforced by `cash_trap` (Trap, Both). NOT enforced by `eis_strip` Trap routing.

### Fillers
- `reserve_topup` — fills toward floor; gated by `eisEnabled`
- `cash_trap` (Trap / Both) — fills toward cap; remainder (Both) accelerates senior
- `eis_strip` (Trap treatment) — adds to reserve unconditionally

### Releases
Reserve is NOT auto-released to the originator at deal end by the current engine. Implicit releases above cap occur only during `cash_trap` Trap routing (cash refused into reserve flows through residual instead).

---

## 5. Junior form mechanics

Let `juniorTrNotional = juniorTr.initialM`.

### Subordinated Note (`juniorForm == 'Subordinated Note'`)
- Counts toward `currentNotes` for `pct_notes_pa` expense basis
- `jr_principal` step active
- First-loss: `juniorTr.notionalM −= min(lossesM, juniorTr.notionalM)`
- Month-0 originator cash: `externalNotesM − poolInitial − initialReserveM`
- If `juniorTr.retained = true`: junior excluded from `externalNotesM`; junior interest + principal cashflows fold into originator stream

### Cash FD (`juniorForm == 'Cash FD'`, always retained)
- Excluded from `currentNotes` (expense base)
- `jr_principal` returns 0
- Month 0: originator posts `juniorTrNotional` as FD (`fdPostedM = juniorTrNotional`); month-0 cashflow includes `− fdPostedM`
- State variable: `juniorFD` starts at `juniorTrNotional`
- First-loss: `juniorFD −= min(lossesM, juniorFD)`
- Deal end: `originatorCashflows.push({ month: lastM, amount: juniorFD })` — residual FD released

### First-Loss Guarantee (`juniorForm == 'First-Loss Guarantee'`, always retained)
- Excluded from `currentNotes` (expense base)
- `jr_principal` returns 0
- Month 0: no outflow (contingent only)
- State variables: `flgBuffer` starts at `juniorTrNotional`, `flgCalledM = 0`
- First-loss: `flgBuffer −= min(lossesM, flgBuffer)`; for each absorption:
  - `flgCalledM += absorbed`
  - `originatorCashflows.push({ month: m, amount: −absorbed })`  — FLG call
- Deal end: no release for unused buffer

### `externalNotesM`
```
externalNotesM = Σ trancheState[i].initialM
                 where !retained AND (type != Junior OR juniorForm == 'Subordinated Note')
```

---

## 6. Eligibility factor

```
count  = Σ over eligibilityRules: conditions with non-empty value
factor = 1.0 − min(0.30, count × 0.03)
```

| Conditions | Factor |
|---|---|
| 0 | 1.00 |
| 3 | 0.91 |
| 5 | 0.85 |
| 8+ | 0.76 (cap) |

Applied to replenishment ECL (algorithm step 7):
```
when replenish > 0 and poolBalanceM > 0:
    newReplEcl       = pool.eclRate × eligibilityFactor
    effectiveEclRate = (remainingAfter × effectiveEclRate
                       + replenish × newReplEcl) / poolBalanceM
```

`effectiveEclRate` drifts each revolving period as lower-ECL replenishment loans blend in. Subsequent loss calculations use `effectiveEclRate`, not the static `pool.eclRate`.

---

## 7. Priority constraints (drag-drop)

`A → B` means A must come before B. Drop blocked if any pair below is violated.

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

## 8. Scenario overlay detail

### Loss timing
```
Uniform: timingF = 1.0
Front:   m ≤ timingPivotMonth → 1.6, m > pivot → 0.4
Back:    m ≤ timingPivotMonth → 0.4, m > pivot → 1.6
```
Multiplies the period's loss amount.

### CPR
```
monthlyCPR = 1 − (1 − cprPct/100)^(1/12)
prepayM    = poolBalanceM × monthlyCPR
```

### Yield haircut
```
wacFactor = 1 − haircutBps / 10000     // multiplied into monthlyYield
```

### Shock
```
if m == shockMonth: lossesM += poolBalanceM × shockPct / 100
```

---

## 9. Originator cashflow stream

Constructed during and after the engine loop.

| When | Amount pushed |
|---|---|
| Month 0 (initial) | `externalNotesM − poolInitial − fdPostedM − initialReserveM` |
| Period m, `residual` step | `residual.paid` (if > 0) |
| Period m, `eis_strip` step in `Release` mode | `strip.paid` |
| Period m, FLG drain | `−flgAbsorbedM` |
| Each period (servicer distribution) | `cumServicerM / periods.length` |
| Last period (Cash FD only, if `juniorFD > 0`) | `juniorFD` |
| Period m, retained tranche cashflows | tranche interest + principal for that month, for every `tranche.retained` where `type != Junior` OR `juniorForm == Subordinated Note` |

```
originatorIRR = computeIRR(originatorCashflows)
```

---

## 10. Break-even

`runBreakeven(baseCfg, trancheType, baseEngine)`:
```
baseTr = baseEngine.tranches.find(type == trancheType)
if baseTr.irr == null: return null
if baseTr.irr ≤ 0:     return 1.0

lo = 1.0, hi = 10.0
for i in 0..19:
    mid    = (lo + hi) / 2
    result = runWaterfallEngine({ ...baseCfg, lossMult: mid })
    irr    = result.tranches[trancheType].irr
    if irr == null or irr ≤ 0: hi = mid
    else:                       lo = mid
    if hi − lo < 0.05: break
return round((lo + hi) / 2, 2)
```
Output: loss multiplier at which tranche IRR hits zero. Uses the full base config.

---

## 11. NPV and IRR

```
computeNPV(cashflows, annualRate):
    monthlyRate = annualRate / 100 / 12
    return Σ cf.amount / (1 + monthlyRate)^cf.month     // month=0 not discounted

computeIRR(cashflows):
    Newton-Raphson on annualised rate; period units = cf.month / 12
    Returns null if non-convergent or extreme negative
```

`originatorNPV = computeNPV(originatorCashflows, costOfFundsPa)`.
Month-0 entry already nets pool transfer, external notes proceeds, FD posted, reserve funded — no upfront add-back required.

---

## 12. Viability tests (per scenario)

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
- Senior tests (1–4) pass, others fail → **Marginal**
- Any senior test fails → **Not viable**

Lock-structure button enabled only when Base scenario = Viable.

---

## 13. Engine outputs

`runWaterfallEngine(cfg)` returns:

| Field | Meaning |
|---|---|
| `periods[]` | `{ month, isRevolving, poolBalanceM, collectionsM, lossesM, ocRatio, reserveM, srNotionalM, mzNotionalM, jrNotionalM, steps{ id → { due, paid, shortfall } }, residualM, trapped, hasShortfall, srShortfall, mzShortfall, poolEclRate }` |
| `tranches[]` | `{ name, type, initialM, finalM, cumIntPaidM, cumPrPaidM, cumIntShortM, cumPrShortM, cashflowsM[], retained, irr, worstShortMonth }` |
| `originatorCashflows[]` | Stream defined in §9 |
| `originatorIRR` | `computeIRR(originatorCashflows)` |
| `cumLossesM` | Total losses across deal |
| `cumOriginatorM` | Total originator cash (cumulative count, not always == Σ originatorCashflows due to FLG sign and servicer distribution) |
| `cumServicerM` | Total servicer fees |
| `trapEvents` | Periods where `cash_trap` fired |
| `juniorFDRemainingM` | Cash FD residual at end (null for non-FD forms) |
| `flgBufferRemainingM`, `flgCalledM` | FLG state (null/0 for non-FLG forms) |
| `cumEisM` | Total EIS strip paid |
| `srAccelM` | Senior principal accelerated via cash trap |
| `cumLossKillSwitchHit` | Whether kill-switch fired |
| `eligibilityFactor` | Computed factor (§6) |
| `finalPoolEclRate` | Final `effectiveEclRate` |

---

## 14. Code map

| Concept | Location in `src/structuring.jsx` |
|---|---|
| Per-period loop | `runWaterfallEngine` |
| Step formulas | `due(id)` switch inside engine |
| Junior form state | `juniorFD`, `flgBuffer`, `flgCalledM`, `isSubNote`, `isCashFD`, `isFLG` |
| Cash trap state | `trapActive`, `cureStreak`, `cureOcRatio`, `cureRequired`, `cumLossKillSwitchHit` |
| Eligibility | `computeEligibilityFactor()`, `effectiveEclRate` |
| Conventions | `dayCountFactor`, `payEveryNMonths`, `lagMonths`, `collQueue` |
| Break-even | `runBreakeven` |
| NPV / IRR | `computeNPV`, `computeIRR` |
| Flowchart visualisation | `WaterfallFlowchart` component |
